import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  GenerateScheduleDto,
  BulkGenerateScheduleDto,
  BulkManualScheduleDto,
  SchedulePattern,
} from './dto/generate-schedule.dto';
import { DateUtil } from '../common/utils/date.util';
import { calcAutoLunch } from '../common/utils/shift.util';
import { Prisma, ShiftType, ScheduleStatus } from '@prisma/client';
import { buildUzbekSearchVariants } from '../common/utils/uzbek-search.util';
import { isLeaveWrittenSchedule } from '../leave/leave.service';
import { PushService } from '../push/push.service';
import { TelegramService } from '../telegram/telegram.service';
import { bt } from '../telegram/i18n';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import isoWeek from 'dayjs/plugin/isoWeek';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(isoWeek);

const TZ = process.env.TIMEZONE || 'Asia/Tashkent';

/** Oldingi oydan nusxa olinganda ko'chadigan holatlar: faqat ish/dam naqshi */
const ROLLOVER_STATUSES: ScheduleStatus[] = [
  ScheduleStatus.WORKING,
  ScheduleStatus.DAY_OFF,
];

/** Xodim uchun kun o'zgardimi: holat yoki (ish kunida) smena boshqa bo'ldi */
const dayChanged = (
  old: { status: ScheduleStatus; shiftId: string | null },
  next: { status?: ScheduleStatus; shiftId?: string | null },
) => {
  const status = next.status ?? old.status;
  return (
    status !== old.status ||
    (status === 'WORKING' &&
      next.shiftId !== undefined &&
      next.shiftId !== old.shiftId)
  );
};

type MonthlyScheduleFilter = 'all' | 'with' | 'without';

interface MonthlyScheduleListFilters {
  departmentId?: string;
  search?: string;
  scheduleFilter?: MonthlyScheduleFilter;
}

@Injectable()
export class SchedulesService {
  private readonly logger = new Logger(SchedulesService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly push?: PushService,
    private readonly telegram?: TelegramService,
  ) {}

  /**
   * Oldin qo'yilgan kun o'zgarsa xodimga xabar. O'tgan kunlar va yangi
   * yaratilgan grafik uchun xabar yo'q. Xato bo'lsa grafik saqlanib qolaveradi.
   */
  private async notifyChanged(employeeId: string, dates: Date[]) {
    if (!this.push) return;
    const today = DateUtil.startOfDay(new Date());
    const days = dates.filter((d) => d >= today);
    if (!days.length) return;
    try {
      const employee = await this.prisma.employee.findUnique({
        where: { id: employeeId },
        select: {
          firedAt: true,
          userId: true,
          telegramChatId: true,
          telegramReminders: true,
          schedules: {
            where: { date: days[0] },
            select: {
              status: true,
              shift: { select: { startTime: true, endTime: true } },
            },
          },
        },
      });
      if (!employee || employee.firedAt) return;

      const row = days.length === 1 ? employee.schedules[0] : undefined;
      const day = dayjs(days[0]).tz(TZ).format('DD.MM.YYYY');
      const time = row?.shift
        ? `${row.shift.startTime}–${row.shift.endTime}`
        : '';
      let body = `Grafigingizda ${days.length} kun o'zgardi. Tekshirib ko'ring`;
      let text = () => bt('sg.many', { n: days.length });
      if (row?.status === 'WORKING' && time) {
        body = `${day} — ish kuni, ${time}`;
        text = () => bt('sg.work', { day, time });
      } else if (row?.status === 'DAY_OFF') {
        body = `${day} — dam olish kuni`;
        text = () => bt('sg.off', { day });
      }

      if (employee.telegramChatId && employee.telegramReminders) {
        await this.telegram?.sendPersonal(
          employee.telegramChatId,
          () => bt('sg.title') + text(),
        );
      }
      if (employee.userId) {
        await this.push.notifyScheduleChanged(
          employee.userId,
          body,
          days.length === 1 ? day : 'many',
        );
      }
    } catch (e: any) {
      this.logger.warn(`Schedule change notify failed: ${e?.message ?? e}`);
    }
  }

  // ──────────────────────────────────────────
  // GET my schedule (current user's employee)
  // ──────────────────────────────────────────
  async getMySchedule(userId: string, month: number, year: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true },
    });
    if (!user?.employee) {
      throw new NotFoundException(
        'Bu foydalanuvchi uchun xodim profili topilmadi',
      );
    }
    return this.getEmployeeSchedule(user.employee.id, month, year);
  }

  // ──────────────────────────────────────────
  // GET schedules for employee by month
  // ──────────────────────────────────────────
  async getEmployeeSchedule(
    employeeId: string,
    month: number,
    year: number,
    hospitalId?: string | null,
  ) {
    const start = DateUtil.startOfMonth(year, month);
    const end = DateUtil.endOfMonth(year, month);

    return this.prisma.schedule.findMany({
      where: {
        employeeId,
        date: { gte: start, lte: end },
        ...(hospitalId && { employee: { hospitalId } }),
      },
      include: {
        shift: true,
        attendance: true,
      },
      orderBy: { date: 'asc' },
    });
  }

  // ──────────────────────────────────────────
  // GET all employees schedules for a day
  // ──────────────────────────────────────────
  async getDailySchedule(date: string, hospitalId?: string | null) {
    const day = DateUtil.startOfDay(date);
    return this.prisma.schedule.findMany({
      where: {
        date: day,
        status: { in: ['WORKING'] },
        ...(hospitalId && { employee: { hospitalId } }),
      },
      include: {
        employee: { include: { department: true, position: true } },
        shift: true,
        attendance: true,
      },
      orderBy: [{ shift: { type: 'asc' } }, { employee: { fullName: 'asc' } }],
    });
  }

  // ──────────────────────────────────────────
  // GET monthly schedules (all employees)
  // ──────────────────────────────────────────
  async getMonthlySchedules(
    month: number,
    year: number,
    hospitalId?: string | null,
  ) {
    const start = DateUtil.startOfMonth(year, month);
    const end = DateUtil.endOfMonth(year, month);

    return this.prisma.schedule.findMany({
      where: {
        date: { gte: start, lte: end },
        ...(hospitalId && { employee: { hospitalId } }),
      },
      include: {
        shift: true,
        employee: { include: { department: true, position: true } },
      },
      orderBy: [{ employee: { fullName: 'asc' } }, { date: 'asc' }],
    });
  }

  // ──────────────────────────────────────────
  // STATISTICS for Cards (Jami, Grafikli, Grafiksiz, Kunduzgi/Tungi)
  // ──────────────────────────────────────────
  async getScheduleStatistics(
    month: number,
    year: number,
    hospitalId?: string | null,
  ) {
    const start = DateUtil.startOfMonth(year, month);
    const end = DateUtil.endOfMonth(year, month);

    const empWhere: any = { firedAt: null };
    if (hospitalId) empWhere.hospitalId = hospitalId;

    // 1. Shu kasalxonadagi barcha faol xodimlar ID lari
    const activeEmployees = await this.prisma.employee.findMany({
      where: empWhere,
      select: { id: true },
    });
    const activeEmpIds = new Set(activeEmployees.map((e) => e.id));
    const totalEmployees = activeEmpIds.size;

    // 2. Shu oydagi BARCHA grafik yozuvlari (WORKING, DAY_OFF, VACATION, ...)
    //    ⚠️ Ilgari faqat WORKING olinardi — shuning uchun butun oy ta'tilda
    //    bo'lgan yoki faqat dam olish kunlari belgilangan xodim "Grafiksiz"
    //    deb sanalardi. Grafigi bor = kamida bitta yozuvi bor.
    const schedulesInMonth = await this.prisma.schedule.findMany({
      where: {
        date: { gte: start, lte: end },
        employeeId: { in: [...activeEmpIds] }, // Faqat shu kasalxona xodimlari
      },
      select: {
        employeeId: true,
        status: true,
        shift: { select: { type: true } },
      },
    });

    // 3. Unikal xodimlar va smenalar sonini hisoblash
    const uniqueEmployeesWithSchedule = new Set<string>();
    let daytimeCount = 0;
    let nighttimeCount = 0;

    for (const s of schedulesInMonth) {
      uniqueEmployeesWithSchedule.add(s.employeeId);

      // Smena soni faqat haqiqiy ish kunlari bo'yicha
      if (s.status !== 'WORKING') continue;
      if (s.shift?.type === 'DAYTIME') daytimeCount++;
      if (s.shift?.type === 'NIGHTTIME') nighttimeCount++;
    }

    const withScheduleCount = uniqueEmployeesWithSchedule.size;
    const withoutScheduleCount = Math.max(
      0,
      totalEmployees - withScheduleCount,
    );

    return {
      totalEmployees,
      withSchedule: withScheduleCount,
      withoutSchedule: withoutScheduleCount,
      daytime: daytimeCount,
      nighttime: nighttimeCount,
    };
  }

  // ──────────────────────────────────────────
  // PAGINATED monthly schedules for Infinite Scroll
  // ──────────────────────────────────────────
  async getMonthlySchedulesPaginated(
    month: number,
    year: number,
    page: number = 1,
    limit: number = 20,
    hospitalId?: string | null,
    filters: MonthlyScheduleListFilters = {},
  ) {
    const start = DateUtil.startOfMonth(year, month);
    const end = DateUtil.endOfMonth(year, month);
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const skip = (safePage - 1) * safeLimit;

    const empWhere: Prisma.EmployeeWhereInput = { firedAt: null };
    if (hospitalId) empWhere.hospitalId = hospitalId;
    if (filters.departmentId) empWhere.departmentId = filters.departmentId;

    const search = filters.search?.trim();
    if (search) {
      const nameVariants = buildUzbekSearchVariants(search);
      empWhere.OR = [
        ...nameVariants.map((variant) => ({
          fullName: { contains: variant, mode: Prisma.QueryMode.insensitive },
        })),
        {
          employeeNo: { contains: search, mode: Prisma.QueryMode.insensitive },
        },
        { phone: { contains: search, mode: Prisma.QueryMode.insensitive } },
      ];
    }

    if (filters.scheduleFilter === 'with') {
      empWhere.schedules = { some: { date: { gte: start, lte: end } } };
    } else if (filters.scheduleFilter === 'without') {
      empWhere.schedules = { none: { date: { gte: start, lte: end } } };
    }

    // Faqat shu sahifa uchun kerakli xodimlarni olamiz (Pagination)
    const employees = await this.prisma.employee.findMany({
      where: empWhere,
      include: { department: true, position: true },
      orderBy: { fullName: 'asc' },
      skip,
      take: safeLimit,
    });

    const employeeIds = employees.map((e) => e.id);

    // Shu xodimlarning shu oydagi grafiklarini tortamiz
    const schedules = await this.prisma.schedule.findMany({
      where: {
        employeeId: { in: employeeIds },
        date: { gte: start, lte: end },
      },
      include: {
        shift: true,
      },
      orderBy: { date: 'asc' },
    });

    // Xodimlarga grafiklarini moslab biriktiramiz
    const data = employees.map((emp) => ({
      ...emp,
      schedules: schedules.filter((s) => s.employeeId === emp.id),
    }));

    // Jami sahifalar sonini aniqlash uchun
    const totalCount = await this.prisma.employee.count({ where: empWhere });

    return {
      data,
      meta: {
        total: totalCount,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(totalCount / safeLimit),
      },
    };
  }

  // ──────────────────────────────────────────
  // PRIVATE: bitta xodimning grafik yozuvlarini bulk saqlash
  // ──────────────────────────────────────────

  /**
   * Bir xodim uchun grafik yozuvlarini minimal so'rov bilan saqlaydi.
   *
   * Ketma-ket `findUnique` + `create`/`update` o'rniga:
   *   1 ta SELECT  → mavjud yozuvlar
   *   1 ta createMany → yangilari
   *   N ta updateMany → bir xil (shiftId, status) juftliklari guruhlanadi
   *
   * O'zgarmagan yozuvlarga umuman tegilmaydi.
   */
  private async applyScheduleEntries(
    employeeId: string,
    entries: Array<{
      date: Date;
      shiftId?: string | null;
      status?: ScheduleStatus;
      note?: string | null;
    }>,
  ): Promise<{ created: number; updated: number }> {
    if (!entries.length) return { created: 0, updated: 0 };

    const existingList = await this.prisma.schedule.findMany({
      where: { employeeId, date: { in: entries.map((e) => e.date) } },
      select: {
        id: true,
        date: true,
        shiftId: true,
        status: true,
        note: true,
        sourcePlanId: true,
      },
    });

    const existingByTime = new Map(
      existingList.map((s) => [s.date.getTime(), s]),
    );

    const toCreate: Array<{
      employeeId: string;
      date: Date;
      shiftId?: string | null;
      status?: ScheduleStatus;
      note?: string | null;
    }> = [];

    const changedDates: Date[] = [];
    // Bir xil qiymatga ega yozuvlarni bitta updateMany ga birlashtiramiz
    const updateGroups = new Map<
      string,
      { data: Record<string, unknown>; ids: string[] }
    >();

    for (const entry of entries) {
      const existing = existingByTime.get(entry.date.getTime());

      if (!existing) {
        toCreate.push({
          employeeId,
          date: entry.date,
          ...(entry.shiftId !== undefined && { shiftId: entry.shiftId }),
          ...(entry.status !== undefined && { status: entry.status }),
          ...(entry.note !== undefined && { note: entry.note }),
        });
        continue;
      }

      // Faqat haqiqatan o'zgargan maydonlarni yig'amiz
      const data: Record<string, unknown> = {};
      if (entry.shiftId !== undefined && entry.shiftId !== existing.shiftId) {
        data.shiftId = entry.shiftId;
      }
      if (entry.status !== undefined && entry.status !== existing.status) {
        data.status = entry.status;
      }
      if (entry.note !== undefined && entry.note !== existing.note) {
        data.note = entry.note;
      }
      if (Object.keys(data).length === 0) continue; // o'zgarish yo'q — DB ga tegmaymiz
      // Smena/holat qo'lda o'zgarsa, birjadagi kech tasdiq vaqti endi amal qilmaydi
      if ('shiftId' in data || 'status' in data) data.expectedStartAt = null;

      if (existing.sourcePlanId) {
        throw new BadRequestException(
          'Tasdiqlangan post rejasidan kelgan grafikni bu yerdan o‘zgartirib bo‘lmaydi. Post rejasidagi o‘zgarish jarayonidan foydalaning.',
        );
      }

      if (dayChanged(existing, entry)) changedDates.push(entry.date);

      const key = JSON.stringify(data);
      const group = updateGroups.get(key);
      if (group) group.ids.push(existing.id);
      else updateGroups.set(key, { data, ids: [existing.id] });
    }

    let created = 0;
    if (toCreate.length) {
      const res = await this.prisma.schedule.createMany({
        data: toCreate as any,
        skipDuplicates: true,
      });
      created = res.count;
    }

    let updated = 0;
    for (const group of updateGroups.values()) {
      const res = await this.prisma.schedule.updateMany({
        where: { id: { in: group.ids } },
        data: group.data as any,
      });
      updated += res.count;
    }
    void this.notifyChanged(employeeId, changedDates);

    return { created, updated };
  }

  // ──────────────────────────────────────────
  // GENERATE schedule by pattern
  // ──────────────────────────────────────────
  /**
   * Smena shu muassasaga tegishli ekanini tekshiradi. Boshqa muassasaning
   * (yoki mavjud bo'lmagan) smena ID'si bilan grafik yozilmasligi kerak.
   */
  private async ownShift(shiftId: string, hospitalId: string | null) {
    const shift = await this.prisma.shiftTemplate.findUnique({
      where: { id: shiftId },
    });
    if (!shift || !hospitalId || shift.hospitalId !== hospitalId) {
      throw new BadRequestException(
        'Smena topilmadi yoki boshqa muassasaga tegishli',
      );
    }
    return shift;
  }

  /** Bir nechta smena ID'si — barchasi berilgan muassasalardan biriga tegishli */
  private async assertShiftsBelong(
    shiftIds: Array<string | null | undefined>,
    hospitalIds: Array<string | null>,
  ) {
    const ids = Array.from(new Set(shiftIds.filter((x): x is string => !!x)));
    if (!ids.length) return;
    const hospitals = Array.from(new Set(hospitalIds));
    // Smena bitta muassasaniki — xodimlar turli muassasadan bo'lsa u
    // hammasiga to'g'ri kelmaydi
    if (hospitals.length !== 1 || !hospitals[0]) {
      throw new BadRequestException(
        "Smena tanlanganda xodimlar bitta muassasadan bo'lishi kerak",
      );
    }
    const found = await this.prisma.shiftTemplate.count({
      where: { id: { in: ids }, hospitalId: hospitals[0] },
    });
    if (found !== ids.length) {
      throw new BadRequestException(
        'Smena topilmadi yoki boshqa muassasaga tegishli',
      );
    }
  }

  async generate(dto: GenerateScheduleDto, hospitalId?: string) {
    const { employeeId, month, year, pattern, customWeeks, shiftId } = dto;
    // FIXED_DAY/FIXED_NIGHT uchun startsWith shart emas; rotating uchun default DAYTIME
    const startsWith: ShiftType = dto.startsWith ?? 'DAYTIME';
    // Default: Dushanba–Juma (1–5). 0=Yak, 1=Du, 2=Se, 3=Ch, 4=Pa, 5=Sha, 6=Yak
    const workDaysSet = new Set(dto.workDays ?? [1, 2, 3, 4, 5]);

    // Verify employee exists
    const emp = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });
    if (!emp) throw new NotFoundException('Hodim topilmadi');
    if (hospitalId && emp.hospitalId !== hospitalId) {
      throw new ForbiddenException('Bu xodim boshqa muassasaga tegishli');
    }

    // Get shift templates (with auto-seed fallback)
    let [dayShift, nightShift] = await Promise.all([
      // Faqat xodimning o'z muassasasi smenalari — boshqa muassasaning
      // smenasiga "global fallback" qilinmaydi (yo'q bo'lsa quyida yaratiladi)
      emp.hospitalId
        ? this.prisma.shiftTemplate.findFirst({
            where: { hospitalId: emp.hospitalId, type: 'DAYTIME' },
          })
        : null,
      emp.hospitalId
        ? this.prisma.shiftTemplate.findFirst({
            where: { hospitalId: emp.hospitalId, type: 'NIGHTTIME' },
          })
        : null,
    ]);

    if (!dayShift || !nightShift) {
      if (!emp.hospitalId) {
        throw new BadRequestException(
          "Xodimga kasalxona biriktirilmagan. Avval xodim ma'lumotlarini to'ldiring.",
        );
      }
      // Auto-seed default shifts for this hospital so user doesn't need to go to Settings first
      const seedDefaults = [
        {
          name: 'Kunduzgi smen',
          type: 'DAYTIME' as ShiftType,
          startTime: '08:00',
          endTime: '20:00',
          isOvernight: false,
          durationH: 12,
          graceMinutes: 15,
        },
        {
          name: 'Kechki smen',
          type: 'NIGHTTIME' as ShiftType,
          startTime: '20:00',
          endTime: '08:00',
          isOvernight: true,
          durationH: 12,
          graceMinutes: 15,
        },
      ];
      for (const s of seedDefaults) {
        await this.prisma.shiftTemplate.upsert({
          where: {
            hospitalId_name: { hospitalId: emp.hospitalId, name: s.name },
          },
          update: s,
          create: { ...s, hospitalId: emp.hospitalId },
        });
      }
      // Re-fetch after auto-seed
      [dayShift, nightShift] = await Promise.all([
        this.prisma.shiftTemplate.findFirst({
          where: { hospitalId: emp.hospitalId, type: 'DAYTIME' },
        }),
        this.prisma.shiftTemplate.findFirst({
          where: { hospitalId: emp.hospitalId, type: 'NIGHTTIME' },
        }),
      ]);
      if (!dayShift || !nightShift) {
        throw new BadRequestException(
          "Smenlar yaratib bo'lmadi. Sozlamalar > Smenlar bo'limiga o'ting.",
        );
      }
    }

    // Bitta xodim uchun aniq shift berilgan bo'lsa — uni ishlatamiz
    if (shiftId) {
      const specific = await this.ownShift(shiftId, emp.hospitalId);
      if (specific.type === 'DAYTIME') dayShift = specific;
      else nightShift = specific;
    }
    // Bulk generate'dan kelgan aniq shift IDlar (custom vaqt)
    if (dto.dayShiftId) {
      dayShift = await this.ownShift(dto.dayShiftId, emp.hospitalId);
    }
    if (dto.nightShiftId) {
      nightShift = await this.ownShift(dto.nightShiftId, emp.hospitalId);
    }

    // Generate dates for the month
    const start = dayjs
      .tz(`${year}-${String(month).padStart(2, '0')}-01`, TZ)
      .startOf('month');
    const end = start.endOf('month');
    const entries: { date: Date; shiftId: string; status: ScheduleStatus }[] =
      [];

    let current = start;
    while (current.isBefore(end) || current.isSame(end, 'day')) {
      const dayOfWeek = current.day(); // 0=Sun, 1=Mon...6=Sat

      if (!workDaysSet.has(dayOfWeek)) {
        // Dam olish kuni
        entries.push({
          date: current.toDate(),
          shiftId: dayShift.id,
          status: 'DAY_OFF',
        });
      } else {
        const weekOfMonth = this.getWeekOfMonth(current);
        const shiftType = this.resolveShiftForWeek(
          weekOfMonth,
          pattern,
          startsWith,
          customWeeks,
        );
        const shift = shiftType === 'DAYTIME' ? dayShift : nightShift;
        entries.push({
          date: current.toDate(),
          shiftId: shift.id,
          status: 'WORKING',
        });
      }
      current = current.add(1, 'day');
    }

    // ── Bulk upsert ───────────────────────────────────────────────────────────
    // ⚠️ Ilgari har bir kun uchun alohida findUnique + create/update bajarilardi:
    //    1 xodim × 30 kun = ~60 ta ketma-ket so'rov, bulk'da 349 xodim = ~20 000.
    //    Endi: 1 ta SELECT + 1 ta createMany + guruhlangan updateMany.
    const { created, updated } = await this.applyScheduleEntries(
      employeeId,
      entries.map((e) => ({
        date: DateUtil.startOfDay(e.date),
        shiftId: e.shiftId,
        status: e.status,
      })),
    );

    return {
      message: `Grafik yaratildi: ${created} yangi, ${updated} yangilandi`,
      total: entries.length,
      created,
      updated,
    };
  }

  // ──────────────────────────────────────────
  // BULK GENERATE for multiple employees
  // ──────────────────────────────────────────
  async bulkGenerate(
    dto: BulkGenerateScheduleDto & { hospitalId?: string | null },
  ) {
    // Bo'lim yoki kasalxona bo'yicha hodimlarni topish
    let employeeIds = dto.employeeIds ?? [];
    if (!employeeIds.length) {
      const empWhere: any = { firedAt: null };
      if (dto.departmentId) empWhere.departmentId = dto.departmentId;
      if (dto.hospitalId) empWhere.hospitalId = dto.hospitalId;
      if (!dto.departmentId && !dto.hospitalId) {
        throw new BadRequestException(
          'employeeIds, departmentId yoki hospitalId kerak',
        );
      }
      const emps = await this.prisma.employee.findMany({
        where: empWhere,
        select: { id: true },
      });
      employeeIds = emps.map((e) => e.id);
    }

    const results = [];
    for (const empId of employeeIds) {
      try {
        // hospitalId albatta uzatiladi: employeeIds yo'li orqali boshqa
        // muassasa xodimiga grafik yozib bo'lmaydi (generate tekshiradi)
        const result = await this.generate(
          {
            employeeId: empId,
            month: dto.month,
            year: dto.year,
            pattern: dto.pattern,
            startsWith: dto.startsWith,
            workDays: dto.workDays,
            dayShiftId: dto.dayShiftId,
            nightShiftId: dto.nightShiftId,
          },
          dto.hospitalId ?? undefined,
        );
        results.push({ employeeId: empId, ...result });
      } catch (e) {
        results.push({
          employeeId: empId,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    return results;
  }

  // ──────────────────────────────────────────
  // BULK MANUAL schedule
  // ──────────────────────────────────────────
  async bulkManual(dto: BulkManualScheduleDto, hospitalId?: string) {
    const { employeeId, employeeIds, entries } = dto;

    // Bitta xodim ham, ro'yxat ham qabul qilinadi
    const ids = employeeIds?.length
      ? Array.from(new Set(employeeIds))
      : employeeId
        ? [employeeId]
        : [];

    if (!ids.length) {
      throw new BadRequestException('employeeId yoki employeeIds kerak');
    }

    const found = await this.prisma.employee.findMany({
      where: { id: { in: ids }, ...(hospitalId ? { hospitalId } : {}) },
      select: { id: true, hospitalId: true },
    });
    if (found.length !== ids.length) {
      throw new ForbiddenException(
        "Ro'yxatdagi xodimlardan biri boshqa muassasaga tegishli",
      );
    }
    for (const e of entries) {
      if (
        e.status !== undefined &&
        !Object.values(ScheduleStatus).includes(e.status as ScheduleStatus)
      ) {
        throw new BadRequestException(`Noto'g'ri holat: ${e.status}`);
      }
    }
    await this.assertShiftsBelong(
      entries.map((e) => e.shiftId),
      found.map((e) => e.hospitalId),
    );
    const validIds = new Set(found.map((e) => e.id));

    // Sanalarni bir marta normalizatsiya qilamiz — har xodim uchun qayta emas
    const normalized = entries.map((entry) => ({
      date: DateUtil.startOfDay(entry.date),
      ...(entry.shiftId !== undefined && { shiftId: entry.shiftId }),
      ...(entry.status !== undefined && {
        status: entry.status as ScheduleStatus,
      }),
      ...(entry.note !== undefined && { note: entry.note }),
    }));

    let created = 0;
    let updated = 0;
    const skipped: string[] = [];

    for (const id of ids) {
      if (!validIds.has(id)) {
        skipped.push(id);
        continue;
      }
      const res = await this.applyScheduleEntries(id, normalized);
      created += res.created;
      updated += res.updated;
    }

    return {
      created,
      updated,
      employees: ids.length - skipped.length,
      ...(skipped.length && { skipped }),
    };
  }

  // ──────────────────────────────────────────
  // UPDATE single schedule entry
  // ──────────────────────────────────────────
  async updateEntry(
    id: string,
    data: {
      shiftId?: string | null;
      status?: ScheduleStatus;
      note?: string | null;
    },
    hospitalId?: string | null,
  ) {
    const entry = await this.prisma.schedule.findFirst({
      where: { id, ...(hospitalId && { employee: { hospitalId } }) },
      include: { employee: { select: { hospitalId: true } } },
    });
    if (!entry) throw new NotFoundException('Grafik yozuvi topilmadi');
    if (entry.sourcePlanId) {
      throw new BadRequestException(
        'Tasdiqlangan post rejasidan kelgan grafikni bu yerdan o‘zgartirib bo‘lmaydi. Post rejasidagi o‘zgarish jarayonidan foydalaning.',
      );
    }
    // Body DTO'siz keladi — faqat ruxsat etilgan maydonlar olinadi
    // (employeeId/date/sourcePlanId kabi maydonlarni o'zgartirib bo'lmaydi)
    const patch: {
      shiftId?: string | null;
      status?: ScheduleStatus;
      note?: string | null;
      expectedStartAt?: null;
    } = {};
    if (data?.shiftId !== undefined) {
      if (data.shiftId === null || data.shiftId === '') {
        patch.shiftId = null;
      } else {
        await this.ownShift(String(data.shiftId), entry.employee.hospitalId);
        patch.shiftId = String(data.shiftId);
      }
    }
    if (data?.status !== undefined) {
      if (!Object.values(ScheduleStatus).includes(data.status)) {
        throw new BadRequestException(`Noto'g'ri holat: ${data.status}`);
      }
      patch.status = data.status;
    }
    if (data?.note !== undefined) {
      patch.note = data.note === null ? null : String(data.note).slice(0, 500);
    }
    if (!Object.keys(patch).length) {
      throw new BadRequestException("O'zgartirish uchun maydon yuborilmadi");
    }
    // Smena/holat qo'lda o'zgarsa, birjadagi kech tasdiq vaqti endi amal qilmaydi
    if (patch.shiftId !== undefined || patch.status !== undefined) {
      patch.expectedStartAt = null;
    }
    const updated = await this.prisma.schedule.update({
      where: { id },
      data: patch,
    });
    if (dayChanged(entry, patch)) {
      void this.notifyChanged(entry.employeeId, [entry.date]);
    }
    return updated;
  }

  // ──────────────────────────────────────────
  // ROLLOVER: copy schedules to next month
  // ──────────────────────────────────────────
  /**
   * fromMonth/Year dagi grafiklarni toMonth/Year ga ko'chiradi — FAQAT
   * foydalanuvchi "Oldingi oydan nusxa olish" tugmasini bosganda (avtomatik
   * ko'chirish olib tashlangan).
   *
   * - Faqat ish va dam olish kunlari naqshi ko'chadi. Ta'til, kasallik,
   *   tug'ruq ta'tili, malaka oshirish, bayram va boshqa yo'qliklar
   *   ko'chmaydi: ular yangi oyda ham bo'lsa, faqat tasdiqlangan ta'til
   *   so'rovidan yoziladi. Aks holda ishlanmagan kunlar "haqli ta'til" bo'lib
   *   qolardi.
   * - Har bir kun uchun toMonth dagi hafta-nomer + hafta-kuni bo'yicha
   *   fromMonth dan mos yozuv olinadi; u ta'til bo'lgan bo'lsa — shu hafta
   *   kunining boshqa haftalardagi odatiy holati.
   * - toMonth da grafigi bor xodimlar o'tkazib yuboriladi (faqat ta'til
   *   yozuvlari bo'lsa — qolgan kunlar to'ldiriladi, ta'til saqlanadi).
   * - Post rejali muassasalarda ishlamaydi: u yerda har oy yangi post reja.
   * - Ishdan bo'shagan xodimlar ko'chirilmaydi.
   */
  async rolloverMonth(
    fromMonth: number,
    fromYear: number,
    toMonth: number,
    toYear: number,
    hospitalId?: string | null,
  ) {
    if (hospitalId) {
      const hospital = await this.prisma.hospital.findUnique({
        where: { id: hospitalId },
        select: { schedulePlanningMode: true },
      });
      if (hospital?.schedulePlanningMode === 'POST_COVERAGE') {
        throw new BadRequestException(
          'Post rejali muassasada grafik har oy post rejadan yangidan tuziladi — oldingi oydan nusxa olinmaydi',
        );
      }
    }

    const fromStart = DateUtil.startOfMonth(fromYear, fromMonth);
    const fromEnd = DateUtil.endOfMonth(fromYear, fromMonth);
    const toStart = DateUtil.startOfMonth(toYear, toMonth);
    const toEnd = DateUtil.endOfMonth(toYear, toMonth);
    const employeeScope = {
      firedAt: null,
      hospital: { schedulePlanningMode: 'STANDARD' as const },
      ...(hospitalId && { hospitalId }),
    };

    // fromMonth da ish/dam olish naqshi bor xodimlar
    const withSchedule = await this.prisma.schedule.findMany({
      where: {
        date: { gte: fromStart, lte: fromEnd },
        status: { in: ROLLOVER_STATUSES },
        employee: employeeScope,
      },
      select: { employeeId: true },
      distinct: ['employeeId'],
    });
    const employeeIds = withSchedule.map((s) => s.employeeId);
    if (!employeeIds.length) return { rolled: 0, skipped: 0, total: 0 };

    // toMonth da allaqachon grafigi borlar (faqat ta'til yozuvlari hisobga olinmaydi)
    const existingTo = await this.prisma.schedule.findMany({
      where: {
        date: { gte: toStart, lte: toEnd },
        employeeId: { in: employeeIds },
      },
      select: { employeeId: true, status: true, note: true },
    });
    const alreadyHasIds = new Set(
      existingTo
        .filter((row) => !isLeaveWrittenSchedule(row))
        .map((row) => row.employeeId),
    );
    const toProcessIds = employeeIds.filter((id) => !alreadyHasIds.has(id));

    if (!toProcessIds.length) {
      return {
        rolled: 0,
        skipped: alreadyHasIds.size,
        total: employeeIds.length,
        message: 'Barcha xodimlar uchun grafik allaqachon mavjud',
      };
    }

    const fromSchedules = await this.prisma.schedule.findMany({
      where: {
        date: { gte: fromStart, lte: fromEnd },
        employeeId: { in: toProcessIds },
        status: { in: ROLLOVER_STATUSES },
      },
    });

    // employeeId → Map<"hafta_weekday" → { shiftId, status }>
    const empMap = new Map<
      string,
      Map<string, { shiftId: string | null; status: ScheduleStatus }>
    >();
    for (const s of fromSchedules) {
      const d = dayjs.tz(s.date, TZ);
      const key = `${Math.floor((d.date() - 1) / 7)}_${d.day()}`;
      if (!empMap.has(s.employeeId)) empMap.set(s.employeeId, new Map());
      empMap
        .get(s.employeeId)!
        .set(key, { shiftId: s.shiftId, status: s.status });
    }

    const rows: Prisma.ScheduleCreateManyInput[] = [];
    let rolled = 0;
    for (const empId of toProcessIds) {
      const dayMap = empMap.get(empId);
      if (!dayMap) continue;

      let cur = dayjs
        .tz(`${toYear}-${String(toMonth).padStart(2, '0')}-01`, TZ)
        .startOf('month');
      const end = cur.endOf('month');
      while (cur.isBefore(end) || cur.isSame(end, 'day')) {
        const week = Math.floor((cur.date() - 1) / 7);
        const dow = cur.day();
        // Shu hafta kunining eng yaqin haftadagi odatiy holati (o'sha kuni
        // ta'til bo'lgan yoki oy uzunroq bo'lsa)
        let entry = dayMap.get(`${week}_${dow}`);
        for (let distance = 1; !entry && distance <= 5; distance++) {
          entry =
            dayMap.get(`${week - distance}_${dow}`) ??
            dayMap.get(`${week + distance}_${dow}`);
        }
        if (entry) {
          rows.push({
            employeeId: empId,
            date: DateUtil.startOfDay(cur.toDate()),
            shiftId: entry.shiftId,
            status: entry.status,
          });
        }
        cur = cur.add(1, 'day');
      }
      rolled++;
    }

    // Mavjud kunlar (tasdiqlangan ta'til) ustidan yozilmaydi
    if (rows.length) {
      await this.prisma.schedule.createMany({
        data: rows,
        skipDuplicates: true,
      });
    }

    return {
      rolled,
      skipped: alreadyHasIds.size,
      total: employeeIds.length,
      message: `${rolled} ta xodim grafigi ${toMonth}/${toYear} oyiga ko'chirildi (ta'til va kasallik kunlari ko'chirilmadi)`,
    };
  }

  // ──────────────────────────────────────────
  // HELPER: resolve week of month (0-indexed)
  // ──────────────────────────────────────────
  private getWeekOfMonth(date: Dayjs): number {
    const dayOfMonth = date.date();
    return Math.floor((dayOfMonth - 1) / 7);
  }

  // ──────────────────────────────────────────
  // XLSX IMPORT — ism bo'yicha grafik yaratish
  // ──────────────────────────────────────────
  /**
   * XLSX/CSV fayldan hodimlar grafigini import qiladi.
   * Fayl formati (har bir qator = 1 xodim):
   *   Col0: Ism familya
   *   Col1: Jinsi (ixtiyoriy)
   *   Col2: Lavozim (ixtiyoriy)
   *   Col3: Qo'shimcha (ixtiyoriy)
   *   Col4: Telefon (ixtiyoriy)
   *   Col5..N: "HH:MM  HH:MM" yoki bo'sh (Dushanba→Yakshanba)
   *
   * Agar 5 ustun bo'lsa: Du–Ju (5 kunlik)
   * Agar 7 ustun bo'lsa: Du–Yak (7 kunlik) — Shanba/Yakshanba ham belgilanadi
   */
  async importXlsx(
    fileBuffer: Buffer,
    month: number,
    year: number,
    hospitalId: string | null,
  ) {
    const ExcelJS = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fileBuffer as any);

    const ws = wb.worksheets.find((s) => s.rowCount > 0);
    if (!ws)
      throw new BadRequestException("Fayl bo'sh yoki noto'g'ri formatda");

    // ── 1. Barcha hodimlarni yuklash ──────────────────────────────────────────
    const empWhere: any = { firedAt: null };
    if (hospitalId) empWhere.hospitalId = hospitalId;
    const allEmployees = await this.prisma.employee.findMany({
      where: empWhere,
      select: { id: true, fullName: true, hospitalId: true },
    });

    const normalizeEmpName = (n: string) =>
      n
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[ёъь]/g, '')
        .replace(/ғ/g, 'g')
        .replace(/қ/g, 'q')
        .replace(/ҳ/g, 'h')
        .replace(/ў/g, 'u')
        .replace(/ш/g, 'sh')
        .replace(/ч/g, 'ch');

    const empIndex = new Map<string, string>(); // normalizedName → id
    for (const e of allEmployees)
      empIndex.set(normalizeEmpName(e.fullName), e.id);

    // ── 2. Yordamchi funksiyalar ───────────────────────────────────────────────
    const parseTime = (
      raw: string | null,
    ): { start: string; end: string } | null => {
      if (!raw) return null;
      const cleaned = raw
        .toString()
        .trim()
        .replace(/[–—]/g, '-')
        .replace(/-/g, ' ')
        .replace(/\s+/g, ' ');
      const m = cleaned.match(/(\d{1,2}:\d{2})\s+(\d{1,2}:\d{2})/);
      if (!m) return null;
      const pad = (t: string) =>
        t
          .split(':')
          .map((p) => p.padStart(2, '0'))
          .join(':');
      return { start: pad(m[1]), end: pad(m[2]) };
    };

    const dayOfWeekMap5 = [1, 2, 3, 4, 5];
    const dayOfWeekMap7 = [1, 2, 3, 4, 5, 6, 0];

    // ── 3. Satrlani parse qilish ───────────────────────────────────────────────
    const rows: any[][] = [];
    ws.eachRow((row) => {
      rows.push((row.values as any[]).slice(1));
    });

    interface ParsedRow {
      empId: string;
      timeCols: (string | null)[];
      dowMap: number[];
    }
    const parsedRows: ParsedRow[] = [];
    const unmatched: string[] = [];

    for (const cols of rows) {
      const rawName = cols[0];
      if (!rawName) continue;
      const nameStr = rawName.toString().trim();
      if (!nameStr) continue;

      const normName = normalizeEmpName(nameStr);
      let resolvedEmpId = empIndex.get(normName);
      if (!resolvedEmpId) {
        // Qisman moslik — first word
        const fw = normName.split(' ')[0];
        const match = [...empIndex.entries()].find(
          ([k]) => k.split(' ')[0] === fw,
        );
        if (match) resolvedEmpId = match[1];
        else {
          unmatched.push(nameStr);
          continue;
        }
      }

      const timeCols = cols
        .slice(5)
        .map((v: any) => (v != null ? v.toString() : null));
      const nonNull = timeCols.filter((v: string | null) => v !== null);
      const dowMap = nonNull.length >= 7 ? dayOfWeekMap7 : dayOfWeekMap5;
      parsedRows.push({ empId: resolvedEmpId, timeCols, dowMap });
    }

    // ── 4. Unikal shift vaqtlarini oldindan yaratish ──────────────────────────
    const shiftCache = new Map<string, string>();
    const uniqueShiftKeys = new Set<string>();
    for (const row of parsedRows) {
      for (const raw of row.timeCols) {
        const p = parseTime(raw);
        if (p) uniqueShiftKeys.add(`${p.start}|${p.end}`);
      }
    }

    for (const key of uniqueShiftKeys) {
      const [startTime, endTime] = key.split('|');
      const [sh] = startTime.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);
      const isOvernight =
        eh * 60 + em <
        Number(startTime.split(':')[0]) * 60 + Number(startTime.split(':')[1]);
      let mins = eh * 60 + em - (sh * 60 + Number(startTime.split(':')[1]));
      if (mins <= 0) mins += 24 * 60;
      const type: ShiftType = isOvernight || sh >= 18 ? 'NIGHTTIME' : 'DAYTIME';
      const existing = await this.prisma.shiftTemplate.findFirst({
        where: { startTime, endTime, ...(hospitalId && { hospitalId }) },
      });
      if (existing) {
        shiftCache.set(key, existing.id);
        continue;
      }
      const name = `${type === 'DAYTIME' ? 'Kunduzgi' : 'Kechki'} ${startTime}–${endTime}`;
      const { lunchStart, lunchEnd } = calcAutoLunch(
        startTime,
        endTime,
        isOvernight,
      );
      const created = await this.prisma.shiftTemplate.create({
        data: {
          name,
          type,
          startTime,
          endTime,
          isOvernight,
          durationH: Math.round(mins / 60),
          graceMinutes: 15,
          hospitalId,
          lunchStart,
          lunchEnd,
        },
      });
      shiftCache.set(key, created.id);
    }

    // Default shift (DAY_OFF satrlar uchun)
    const defaultShift = await this.prisma.shiftTemplate.findFirst({
      where: { type: 'DAYTIME', ...(hospitalId && { hospitalId }) },
    });

    // ── 5. Oy kunlari ──────────────────────────────────────────────────────────
    const monthStart = dayjs(`${year}-${String(month).padStart(2, '0')}-01`);
    const daysInMonth = monthStart.daysInMonth();
    const dateDowMap: Array<{ dateStr: string; dow: number; date: Date }> = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = monthStart.date(d);
      dateDowMap.push({
        dateStr: dt.format('YYYY-MM-DD'),
        dow: dt.day(),
        date: dt.toDate(),
      });
    }

    // ── 6. Mavjud schedulelarni BITTA so'rovda olish ──────────────────────────
    const mStart = DateUtil.startOfMonth(year, month);
    const mEnd = DateUtil.endOfMonth(year, month);
    const empIds = [...new Set(parsedRows.map((r) => r.empId))];
    const existing = await this.prisma.schedule.findMany({
      where: { date: { gte: mStart, lte: mEnd }, employeeId: { in: empIds } },
      select: {
        id: true,
        employeeId: true,
        date: true,
        status: true,
        shiftId: true,
      },
    });
    const existingMap = new Map<string, (typeof existing)[number]>();
    const changedDates = new Map<string, Date[]>();
    for (const s of existing) {
      existingMap.set(
        `${s.employeeId}:${dayjs(s.date).format('YYYY-MM-DD')}`,
        s,
      );
    }

    // ── 7. Create / Update ro'yxatlarini tuzish ───────────────────────────────
    const toCreate: Array<{
      employeeId: string;
      date: Date;
      shiftId: string;
      status: ScheduleStatus;
    }> = [];
    const toUpdate: Array<{
      id: string;
      shiftId?: string;
      status: ScheduleStatus;
    }> = [];
    let skipped = 0;

    for (const row of parsedRows) {
      for (const { dateStr, dow, date } of dateDowMap) {
        const colIdx = row.dowMap.indexOf(dow);
        const rawTime = colIdx >= 0 ? row.timeCols[colIdx] : null;
        const parsed = parseTime(rawTime);

        let shiftId: string | undefined;
        let status: ScheduleStatus = 'DAY_OFF';

        if (parsed) {
          shiftId = shiftCache.get(`${parsed.start}|${parsed.end}`);
          status = 'WORKING';
        }

        const dateStart = DateUtil.startOfDay(date);
        const old = existingMap.get(`${row.empId}:${dateStr}`);

        if (old) {
          if (dayChanged(old, { status, shiftId })) {
            const dates = changedDates.get(row.empId) ?? [];
            changedDates.set(row.empId, [...dates, old.date]);
          }
          toUpdate.push({
            id: old.id,
            ...(shiftId && { shiftId }),
            status,
          });
        } else {
          const sid = shiftId ?? defaultShift?.id;
          if (!sid) {
            skipped++;
            continue;
          }
          toCreate.push({
            employeeId: row.empId,
            date: dateStart,
            shiftId: sid,
            status,
          });
        }
      }
    }

    // ── 8. Bulk DB operatsiyalari ─────────────────────────────────────────────
    let created = 0;
    if (toCreate.length) {
      const res = await this.prisma.schedule.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
      created = res.count;
    }

    const CHUNK = 200;
    for (let i = 0; i < toUpdate.length; i += CHUNK) {
      const chunk = toUpdate.slice(i, i + CHUNK);
      await this.prisma.$transaction(
        chunk.map((u) =>
          this.prisma.schedule.update({
            where: { id: u.id },
            data: {
              shiftId: u.shiftId,
              status: u.status,
              expectedStartAt: null,
            },
          }),
        ),
      );
    }

    // Navbat bilan: yuzlab xodimga bir vaqtda yuborilmaydi
    void (async () => {
      for (const [empId, dates] of changedDates) {
        await this.notifyChanged(empId, dates);
      }
    })();

    const updated = toUpdate.length;
    this.logger.log(
      `importXlsx: ${created} yangi, ${updated} yangilandi, ${skipped} o'tkazib yuborildi, ${unmatched.length} topilmadi`,
    );

    const employeesCount = parsedRows.length;
    return {
      created,
      updated,
      skipped,
      unmatched,
      employeesCount,
      message: `Import yakunlandi: ${employeesCount} hodim, ${created + updated} grafik yozuvi (${created} yangi, ${updated} yangilandi)${unmatched.length ? `, ${unmatched.length} ta topilmadi` : ''}`,
    };
  }

  private resolveShiftForWeek(
    week: number, // 0-indexed week of month
    pattern: SchedulePattern,
    startsWith: ShiftType,
    customWeeks?: ShiftType[],
  ): ShiftType {
    // O'zgarmas smenlar
    if (pattern === SchedulePattern.FIXED_DAY) return 'DAYTIME';
    if (pattern === SchedulePattern.FIXED_NIGHT) return 'NIGHTTIME';

    const other: ShiftType = startsWith === 'DAYTIME' ? 'NIGHTTIME' : 'DAYTIME';

    if (pattern === SchedulePattern.CUSTOM && customWeeks) {
      return customWeeks[week] || startsWith;
    }

    const patterns: Record<string, ShiftType[]> = {
      [SchedulePattern.TWO_TWO]: [startsWith, startsWith, other, other],
      [SchedulePattern.ONE_ONE]: [startsWith, other, startsWith, other],
      [SchedulePattern.THREE_ONE]: [startsWith, startsWith, startsWith, other],
      [SchedulePattern.CUSTOM]: [
        startsWith,
        startsWith,
        startsWith,
        startsWith,
      ],
    };

    const seq = patterns[pattern] ?? [startsWith];
    return seq[week % seq.length];
  }
}
