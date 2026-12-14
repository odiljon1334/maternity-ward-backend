import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DateUtil } from '../common/utils/date.util';
import {
  isAwaitingCheckIn,
  shiftStartAt,
} from '../common/utils/shift-timing.util';
import * as ExcelJS from 'exceljs';
import { addSignatureBlock } from '../common/utils/excel-signature.util';
import { ReportsService } from '../reports/reports.service';

export const MINISTRY_EXPORT_TYPES = [
  'attendance',
  'no-photo',
  'active',
  'departments',
  'absent',
] as const;
export type MinistryExportType = (typeof MINISTRY_EXPORT_TYPES)[number];
export type MinistryExportPeriod = 'week' | 'month' | 'year';

const PRESENT_STATUSES = ['PRESENT', 'LATE', 'LATE_EARLY', 'EARLY_LEAVE'];

// ─── RESPONSE TYPES ───────────────────────────────────────────────────────────

export interface HospitalSummary {
  id: string;
  name: string;
  code: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
  isBlocked: boolean;

  // Rahbar (dasturda DIRECTOR roli — kasalxonada odatda bosh vrach)
  headDoctor: { name: string; phone: string | null } | null;
  departmentsCount: number;
  terminalsCount: number;
  lastCheckInAt: Date | null; // bugungi so'nggi check-in (terminal ishlayotganini ko'rsatadi)

  // Hodimlar
  totalEmployees: number;

  // Bugungi davomat
  todayPresent: number;
  todayAbsent: number; // smenasi boshlangan, lekin kelmaganlar
  todayWaiting: number; // smenasi hali boshlanmagan (kutilmoqda)
  todayNoSchedule: number; // bugun grafigi yo'q xodimlar
  todayIncomplete: number;
  todayLate: number;
  todayOnBreak: number; // hozir tushlik/coffeeda
  attendanceRate: number; // % kelganlar / hozirgacha kelishi kerak bo'lganlar

  // Maosh (joriy oy)
  expectedMonthlySalary: number; // baseSalary lari yig'indisi
  approvedMonthlySalary: number; // tasdiqlangan payroll netSalary yig'indisi
  monthlyFines: number; // bu oy shtraflar (deductionlar yig'indisi)
}

export interface MinistryOverview {
  // Umumiy ko'rsatkichlar (barcha kasalxonalar)
  totalHospitals: number;
  activeHospitals: number;
  totalEmployees: number;
  todayPresent: number;
  todayAbsent: number;
  todayWaiting: number;
  todayNoSchedule: number;
  todayIncomplete: number;
  todayLate: number;
  attendanceRate: number;
  expectedMonthlySalary: number;
  approvedMonthlySalary: number;
  totalMonthlyFines: number;

  // Har bir kasalxona uchun alohida
  hospitals: HospitalSummary[];

  asOf: string; // so'rov yuborilgan vaqt
}

export interface AbsentEmployee {
  hospitalId: string;
  hospitalName: string;
  employeeId: string;
  fullName: string;
  department: string;
  position: string;
  phone: string | null;
  expectedCheckIn: Date | null;
  awaiting: boolean; // smenasi hali boshlanmagan
  photoUrl: string | null;
}

export interface PayrollSummary {
  month: number;
  year: number;
  hospitals: Array<{
    hospitalId: string;
    hospitalName: string;
    employeeCount: number;
    totalBaseSalary: number;
    totalNetSalary: number;
    totalDeductions: number;
    totalBonuses: number;
    paidCount: number;
    approvedCount: number;
    draftCount: number;
  }>;
  totals: {
    totalBaseSalary: number;
    totalNetSalary: number;
    totalDeductions: number;
    totalBonuses: number;
  };
}

/**
 * Bugungi WORKING grafiklarni "kelmadi" va "kutilmoqda"ga ajratadi.
 * Smenasi (+ kechikishga ruxsat) hali boshlanmagan xodim kelmagan emas.
 */
export function splitDue(
  schedules: Array<{
    employeeId: string;
    status: string;
    expectedStartAt: Date | null;
    shift: { startTime: string; graceMinutes?: number | null } | null;
  }>,
  arrivedIds: Set<string>,
  workDate: Date,
  now: Date,
): { absent: number; waiting: number } {
  let absent = 0;
  let waiting = 0;
  for (const s of schedules) {
    if (s.status !== 'WORKING' || arrivedIds.has(s.employeeId)) continue;
    if (isAwaitingCheckIn(workDate, s.shift, now, s.expectedStartAt)) waiting++;
    else absent++;
  }
  return { absent, waiting };
}

// ─── SERVICE ──────────────────────────────────────────────────────────────────

@Injectable()
export class MinistryService {
  constructor(
    private readonly prisma: PrismaService,
    // ixtiyoriy: eski testlar MinistryService(prisma) bilan quradi
    private readonly reports?: ReportsService,
  ) {}

  // ──────────────────────────────────────────────────────────────────────────────
  // Umumiy ko'rinish — barcha kasalxonalar statistikasi
  // ──────────────────────────────────────────────────────────────────────────────

  async getOverview(date?: string): Promise<MinistryOverview> {
    const today = date
      ? DateUtil.startOfDay(date)
      : DateUtil.startOfDay(new Date());

    const hospitals = await this.prisma.hospital.findMany({
      orderBy: { name: 'asc' },
    });

    // Barcha kasalxonalar uchun parallel statistika so'rovi
    const summaries = await Promise.all(
      hospitals.map((h) => this.buildHospitalSummary(h, today)),
    );

    // Umumiy ko'rsatkichlar
    const totals = summaries.reduce(
      (acc, h) => {
        acc.totalEmployees += h.totalEmployees;
        acc.todayPresent += h.todayPresent;
        acc.todayAbsent += h.todayAbsent;
        acc.todayWaiting += h.todayWaiting;
        acc.todayNoSchedule += h.todayNoSchedule;
        acc.todayIncomplete += h.todayIncomplete;
        acc.todayLate += h.todayLate;
        acc.expectedMonthlySalary += h.expectedMonthlySalary;
        acc.approvedMonthlySalary += h.approvedMonthlySalary;
        acc.totalMonthlyFines += h.monthlyFines;
        return acc;
      },
      {
        totalEmployees: 0,
        todayPresent: 0,
        todayAbsent: 0,
        todayWaiting: 0,
        todayNoSchedule: 0,
        todayIncomplete: 0,
        todayLate: 0,
        expectedMonthlySalary: 0,
        approvedMonthlySalary: 0,
        totalMonthlyFines: 0,
      },
    );

    const total =
      totals.todayPresent + totals.todayAbsent + totals.todayIncomplete;
    const attendanceRate =
      total > 0 ? Math.round((totals.todayPresent / total) * 100) : 0;

    return {
      totalHospitals: hospitals.length,
      activeHospitals: hospitals.filter((h) => h.isActive && !h.isBlocked)
        .length,
      ...totals,
      attendanceRate,
      hospitals: summaries,
      asOf: new Date().toISOString(),
    };
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // Bitta kasalxona uchun to'liq statistika
  // ──────────────────────────────────────────────────────────────────────────────

  async getHospitalDetail(hospitalId: string, date?: string) {
    const today = date
      ? DateUtil.startOfDay(date)
      : DateUtil.startOfDay(new Date());
    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    const hospital = await this.prisma.hospital.findUniqueOrThrow({
      where: { id: hospitalId },
    });

    const [summary, absentList, departmentStats, recentAttendance, topLate] =
      await Promise.all([
        this.buildHospitalSummary(hospital, today),
        this.getAbsentEmployees(today, hospitalId),
        this.getDepartmentBreakdown(hospitalId, today),
        this.prisma.attendanceRecord.findMany({
          where: { workDate: today, employee: { hospitalId } },
          include: {
            employee: {
              include: { department: true, position: true },
            },
          },
          orderBy: { checkIn: 'desc' },
          take: 50,
        }),
        this.getTopLateThisMonth(hospitalId, month, year, 10),
      ]);

    return {
      hospital,
      summary,
      absentList,
      departmentStats,
      recentAttendance: recentAttendance.map((r) => ({
        id: r.id,
        employeeId: r.employeeId,
        fullName: r.employee.fullName,
        photoUrl: (r.employee as any).photoUrl ?? null,
        department: r.employee.department.name,
        position: r.employee.position.name,
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        lunchOut: r.lunchOut,
        lunchIn: r.lunchIn,
        coffeeOut: (r as any).coffeeOut ?? null,
        coffeeIn: (r as any).coffeeIn ?? null,
        status: r.status,
        lateMinutes: r.lateMinutes,
      })),
      topLate,
    };
  }

  /**
   * Xodim kartasi (vazirlik uchun, faqat o'qish): asosiy ma'lumot, bugungi smena,
   * oy boshidan statistika va oxirgi 14 kunlik davomat. PINFL/maosh qaytarilmaydi.
   */
  async getEmployeeProfile(employeeId: string, date?: string) {
    const day = DateUtil.startOfDay(date ?? new Date());
    const d = DateUtil.toTz(day);
    const monthStart = DateUtil.startOfMonth(d.year(), d.month() + 1);
    const stripFrom = DateUtil.startOfDay(d.subtract(13, 'day'));
    const from = stripFrom < monthStart ? stripFrom : monthStart;
    const key = (x: Date) => DateUtil.toTz(x).format('YYYY-MM-DD');

    const [emp, records, schedules, last] = await Promise.all([
      this.prisma.employee.findUniqueOrThrow({
        where: { id: employeeId },
        select: {
          id: true,
          fullName: true,
          photoUrl: true,
          phone: true,
          employeeNo: true,
          hiredAt: true,
          firedAt: true,
          department: { select: { name: true } },
          position: { select: { name: true } },
          hospital: { select: { id: true, name: true, code: true } },
        },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { employeeId, workDate: { gte: from, lte: day } },
        select: {
          workDate: true,
          status: true,
          checkIn: true,
          checkOut: true,
          lateMinutes: true,
        },
      }),
      this.prisma.schedule.findMany({
        where: { employeeId, date: { gte: from, lte: day } },
        select: {
          date: true,
          status: true,
          expectedStartAt: true,
          shift: {
            select: {
              name: true,
              startTime: true,
              endTime: true,
              graceMinutes: true,
            },
          },
        },
      }),
      this.prisma.attendanceRecord.findFirst({
        where: { employeeId, checkIn: { not: null } },
        orderBy: { checkIn: 'desc' },
        select: { checkIn: true },
      }),
    ]);

    const rec = new Map(records.map((r) => [key(r.workDate), r]));
    const sch = new Map(schedules.map((r) => [key(r.date), r]));
    const present = (k: string) =>
      PRESENT_STATUSES.includes(rec.get(k)?.status as any);

    const monthRecs = records.filter((r) => r.workDate >= monthStart);
    const monthWork = schedules.filter(
      (r) => r.date >= monthStart && r.status === 'WORKING',
    );
    const todayKey = key(day);
    const todaySch = sch.get(todayKey);

    return {
      ...emp,
      lastCheckInAt: last?.checkIn ?? null,
      today: {
        status: rec.get(todayKey)?.status ?? null,
        checkIn: rec.get(todayKey)?.checkIn ?? null,
        shift:
          todaySch?.status === 'WORKING' && todaySch.shift
            ? {
                name: todaySch.shift.name,
                start: shiftStartAt(
                  day,
                  todaySch.shift,
                  todaySch.expectedStartAt,
                ),
                endTime: todaySch.shift.endTime,
              }
            : null,
        dayOff: !!todaySch && todaySch.status !== 'WORKING',
      },
      month: {
        workDays: monthWork.length,
        present: monthRecs.filter((r) => present(key(r.workDate))).length,
        late: monthRecs.filter((r) => (r.lateMinutes ?? 0) > 0).length,
        lateMinutes: monthRecs.reduce((a, r) => a + (r.lateMinutes ?? 0), 0),
        // bugun hali tugamagan — faqat o'tgan ish kunlari
        absent: monthWork.filter(
          (r) => key(r.date) !== todayKey && !present(key(r.date)),
        ).length,
      },
      days: Array.from({ length: 14 }, (_, i) => {
        const k = d.subtract(13 - i, 'day').format('YYYY-MM-DD');
        const r = rec.get(k);
        return {
          date: k,
          schedule: sch.get(k)?.status ?? null,
          status: r?.status ?? null,
          checkIn: r?.checkIn ?? null,
          checkOut: r?.checkOut ?? null,
          lateMinutes: r?.lateMinutes ?? 0,
        };
      }),
    };
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // Bugun kelmagan xodimlar (barcha yoki bitta kasalxona)
  // ──────────────────────────────────────────────────────────────────────────────

  async getAbsentToday(
    hospitalId?: string,
    date?: string,
  ): Promise<AbsentEmployee[]> {
    const today = date
      ? DateUtil.startOfDay(date)
      : DateUtil.startOfDay(new Date());
    return this.getAbsentEmployees(today, hospitalId);
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // Oylik maosh xulosasi
  // ──────────────────────────────────────────────────────────────────────────────

  async getPayrollSummary(
    month: number,
    year: number,
  ): Promise<PayrollSummary> {
    const hospitals = await this.prisma.hospital.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });

    const hospitalStats = await Promise.all(
      hospitals.map(async (h) => {
        const [payrolls, employees] = await Promise.all([
          this.prisma.payrollRecord.findMany({
            where: { employee: { hospitalId: h.id }, month, year },
            select: {
              status: true,
              baseSalary: true,
              netSalary: true,
              absenceDeduction: true,
              lateDeduction: true,
              earlyLeaveDeduction: true,
              manualDeduction: true,
              manualBonus: true,
              overtimeBonus: true,
              contractualKpiBonus: true,
              oneTimeAward: true,
              disciplinaryFine: true,
              otherLawfulDeduction: true,
              advancePaid: true,
              advanceApplied: true,
            },
          }),
          this.prisma.employee.count({
            where: { hospitalId: h.id, firedAt: null },
          }),
        ]);

        const totalBaseSalary = payrolls.reduce(
          (s, p) => s + Number(p.baseSalary),
          0,
        );
        const totalNetSalary = payrolls.reduce(
          (s, p) => s + Number(p.netSalary),
          0,
        );
        const totalDeductions = payrolls.reduce(
          (s, p) =>
            s +
            Number(p.absenceDeduction) +
            Number(p.earlyLeaveDeduction) +
            Number(p.manualDeduction) +
            Number(p.disciplinaryFine) +
            Number(p.otherLawfulDeduction) +
            Number(p.advanceApplied),
          0,
        );
        const totalBonuses = payrolls.reduce(
          (s, p) =>
            s +
            Number(p.manualBonus) +
            Number(p.overtimeBonus) +
            Number(p.contractualKpiBonus) +
            Number(p.oneTimeAward),
          0,
        );

        return {
          hospitalId: h.id,
          hospitalName: h.name,
          employeeCount: employees,
          totalBaseSalary,
          totalNetSalary,
          totalDeductions,
          totalBonuses,
          paidCount: payrolls.filter((p) => p.status === 'PAID').length,
          approvedCount: payrolls.filter((p) => p.status === 'APPROVED').length,
          draftCount: payrolls.filter((p) => p.status === 'DRAFT').length,
        };
      }),
    );

    const totals = hospitalStats.reduce(
      (acc, h) => {
        acc.totalBaseSalary += h.totalBaseSalary;
        acc.totalNetSalary += h.totalNetSalary;
        acc.totalDeductions += h.totalDeductions;
        acc.totalBonuses += h.totalBonuses;
        return acc;
      },
      {
        totalBaseSalary: 0,
        totalNetSalary: 0,
        totalDeductions: 0,
        totalBonuses: 0,
      },
    );

    return { month, year, hospitals: hospitalStats, totals };
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // Excel eksport (faqat o'qish — DBga hech narsa yozmaydi)
  // ──────────────────────────────────────────────────────────────────────────────

  async exportHospitalExcel(
    hospitalId: string,
    type: MinistryExportType,
    period: MinistryExportPeriod,
    date?: string,
  ): Promise<{ buffer: ExcelJS.Buffer; filename: string }> {
    const hospital = await this.prisma.hospital.findUniqueOrThrow({
      where: { id: hospitalId },
    });
    const anchor = DateUtil.toTz(date ?? new Date());
    // hafta — oxirgi 7 kun (dushanba ertalab ham bo'sh chiqmasin); oy/yil — kalendar
    const from = DateUtil.startOfDay(
      period === 'week' ? anchor.subtract(6, 'day') : anchor.startOf(period),
    );
    const periodEnd = DateUtil.startOfDay(
      period === 'week' ? anchor : anchor.endOf(period),
    );
    const todayStart = DateUtil.startOfDay(new Date());
    const to = periodEnd > todayStart ? todayStart : periodEnd; // kelajak kunlar hisobga kirmaydi
    const fmt = (d: Date) => DateUtil.toTz(d).format('DD.MM.YYYY');
    const range = `${fmt(from)} – ${fmt(to)}`;
    const day = DateUtil.startOfDay(anchor);

    const employees = await this.prisma.employee.findMany({
      where: { hospitalId, firedAt: null },
      include: {
        department: { select: { name: true } },
        position: { select: { name: true } },
      },
      orderBy: [{ department: { name: 'asc' } }, { fullName: 'asc' }],
    });
    const base = (e: (typeof employees)[0]) => [
      e.fullName,
      e.department.name,
      e.position.name,
    ];

    let title: string;
    let columns: Array<[string, number]>;
    let rows: Array<Array<string | number>>;

    if (type === 'no-photo' || type === 'active') {
      const list =
        type === 'no-photo' ? employees.filter((e) => !e.photoUrl) : employees;
      title =
        type === 'no-photo'
          ? `RASMI YO'Q XODIMLAR — ${fmt(todayStart)}`
          : `AKTIV XODIMLAR RO'YXATI — ${fmt(todayStart)}`;
      columns = [
        ['F.I.Sh.', 34],
        ["Bo'lim", 24],
        ['Lavozim', 24],
        ['Telefon', 16],
        ...(type === 'active'
          ? ([['Rasm', 8]] as Array<[string, number]>)
          : []),
      ];
      rows = list.map((e) => [
        ...base(e),
        e.phone ?? '',
        ...(type === 'active' ? [e.photoUrl ? 'bor' : "yo'q"] : []),
      ]);
    } else if (type === 'absent') {
      const list = (await this.getAbsentEmployees(day, hospitalId)).filter(
        (a) => !a.awaiting,
      );
      title = `KELMAGAN XODIMLAR — ${fmt(day)}`;
      columns = [
        ['F.I.Sh.', 34],
        ["Bo'lim", 24],
        ['Lavozim', 24],
        ['Telefon', 16],
        ['Kutilgan vaqt', 13],
      ];
      rows = list.map((a) => [
        a.fullName,
        a.department,
        a.position,
        a.phone ?? '',
        a.expectedCheckIn
          ? DateUtil.toTz(a.expectedCheckIn).format('HH:mm')
          : '',
      ]);
    } else {
      // attendance | departments — davr bo'yicha yig'ma
      const [byStatus, workDays] = await Promise.all([
        this.prisma.attendanceRecord.groupBy({
          by: ['employeeId', 'status'],
          where: {
            workDate: { gte: from, lte: to },
            employee: { hospitalId, firedAt: null },
          },
          _count: { _all: true },
          _sum: { lateMinutes: true },
        }),
        this.prisma.schedule.groupBy({
          by: ['employeeId'],
          where: {
            date: { gte: from, lte: to },
            status: 'WORKING',
            employee: { hospitalId, firedAt: null },
          },
          _count: { _all: true },
        }),
      ]);
      const st = new Map<
        string,
        {
          work: number;
          came: number;
          absent: number;
          late: number;
          lateMin: number;
          early: number;
        }
      >();
      const get = (id: string) => {
        if (!st.has(id))
          st.set(id, {
            work: 0,
            came: 0,
            absent: 0,
            late: 0,
            lateMin: 0,
            early: 0,
          });
        return st.get(id)!;
      };
      for (const w of workDays) get(w.employeeId).work = w._count._all;
      for (const g of byStatus) {
        const x = get(g.employeeId);
        const n = g._count._all;
        if (PRESENT_STATUSES.includes(g.status)) x.came += n;
        if (g.status === 'ABSENT') x.absent += n;
        if (g.status === 'LATE' || g.status === 'LATE_EARLY') x.late += n;
        if (g.status === 'EARLY_LEAVE' || g.status === 'LATE_EARLY')
          x.early += n;
        x.lateMin += g._sum.lateMinutes ?? 0;
      }
      const rate = (came: number, absent: number) =>
        came + absent ? Math.round((came / (came + absent)) * 100) : 0;

      if (type === 'attendance') {
        title = `DAVOMAT HISOBOTI — ${range}`;
        columns = [
          ['F.I.Sh.', 34],
          ["Bo'lim", 22],
          ['Lavozim', 22],
          ['Ish kunlari (grafik)', 12],
          ['Keldi', 9],
          ['Kelmadi', 9],
          ['Kechikdi (marta)', 11],
          ['Kechikish (daq)', 11],
          ['Erta ketdi', 9],
          ['Davomat %', 10],
        ];
        rows = employees.map((e) => {
          const x = get(e.id);
          return [
            ...base(e),
            x.work,
            x.came,
            x.absent,
            x.late,
            x.lateMin,
            x.early,
            rate(x.came, x.absent),
          ];
        });
      } else {
        const dep = new Map<string, number[]>(); // [xodim, ish kuni, keldi, kelmadi, kechikdi]
        for (const e of employees) {
          const x = get(e.id);
          const d = dep.get(e.department.name) ?? [0, 0, 0, 0, 0];
          [1, x.work, x.came, x.absent, x.late].forEach((v, i) => (d[i] += v));
          dep.set(e.department.name, d);
        }
        title = `BO'LIMLAR BO'YICHA DAVOMAT — ${range}`;
        columns = [
          ["Bo'lim", 34],
          ['Xodimlar', 10],
          ['Ish kunlari (grafik)', 12],
          ['Keldi', 9],
          ['Kelmadi', 9],
          ['Kechikdi', 9],
          ['Davomat %', 10],
        ];
        rows = [...dep].map(([name, d]) => [name, ...d, rate(d[2], d[3])]);
      }
    }

    const buffer = await this.buildSheet(hospital.name, title, columns, rows, {
      title: 'Bosh vrach',
      name: (await this.headDoctor(hospitalId))?.name ?? '',
    });
    const stamp = DateUtil.toTz(from).format('YYYY-MM-DD');
    return {
      buffer,
      filename: `${hospital.code}-${type}-${type === 'attendance' || type === 'departments' ? period + '-' : ''}${stamp}.xlsx`,
    };
  }

  /** Sarlavha (muassasa nomi), jadval va direktor imzosi/muhr joyi bilan varaq */
  /** Barcha muassasalar bo'yicha oylik maosh xulosasi (Maosh xulosasi jadvali) */
  async exportPayrollSummaryExcel(month: number, year: number) {
    const p = await this.getPayrollSummary(month, year);
    const mm = `${String(month).padStart(2, '0')}.${year}`;
    const H = p.hospitals;
    const sum = (
      k: 'employeeCount' | 'paidCount' | 'approvedCount' | 'draftCount',
    ) => H.reduce((a, h) => a + h[k], 0);
    const buffer = await this.buildSheet(
      'Barcha muassasalar',
      `OYLIK MAOSH XULOSASI — ${mm}`,
      [
        ['Muassasa', 36],
        ['Xodimlar', 10],
        ['Asosiy maosh', 16],
        ["Sof to'lov", 16],
        ['Bonuslar', 14],
        ['Ushlanmalar', 14],
        ["To'langan", 10],
        ['Tasdiqlangan', 12],
        ['Qoralama', 10],
      ],
      H.map((h) => [
        h.hospitalName,
        h.employeeCount,
        Math.round(h.totalBaseSalary),
        Math.round(h.totalNetSalary),
        Math.round(h.totalBonuses),
        Math.round(h.totalDeductions),
        h.paidCount,
        h.approvedCount,
        h.draftCount,
      ]),
      { title: "Mas'ul shaxs", name: '' },
      [
        'JAMI',
        sum('employeeCount'),
        Math.round(p.totals.totalBaseSalary),
        Math.round(p.totals.totalNetSalary),
        Math.round(p.totals.totalBonuses),
        Math.round(p.totals.totalDeductions),
        sum('paidCount'),
        sum('approvedCount'),
        sum('draftCount'),
      ],
    );
    return {
      buffer,
      filename: `maosh-xulosa-${year}-${String(month).padStart(2, '0')}.xlsx`,
    };
  }

  /** Bitta muassasa: har bir xodim maoshi (mavjud hisobot, DBga yozmaydi) + imzo */
  async exportHospitalPayrollExcel(
    hospitalId: string,
    month: number,
    year: number,
  ) {
    const hospital = await this.prisma.hospital.findUniqueOrThrow({
      where: { id: hospitalId },
    });
    const buffer = await this.reports!.generatePayrollExcel({
      month,
      year,
      hospitalId,
      frame: {
        orgName: hospital.name,
        signerTitle: 'Bosh vrach',
        signerName: (await this.headDoctor(hospitalId))?.name ?? '',
      },
    });
    return {
      buffer,
      filename: `${hospital.code}-maosh-${year}-${String(month).padStart(2, '0')}.xlsx`,
    };
  }

  /** Muassasa rahbari (DIRECTOR roli — kasalxonada bosh vrach): F.I.Sh. va telefon */
  private async headDoctor(
    hospitalId: string,
  ): Promise<{ name: string; phone: string | null } | null> {
    const d = await this.prisma.user.findFirst({
      where: { hospitalId, role: 'DIRECTOR' },
      orderBy: { createdAt: 'desc' },
      select: {
        fullName: true,
        phone: true,
        employee: { select: { fullName: true, phone: true } },
      },
    });
    const name = d?.fullName || d?.employee?.fullName;
    return name
      ? { name, phone: d?.phone || d?.employee?.phone || null }
      : null;
  }

  /** Sarlavha (katta harflarda), jadval, ixtiyoriy jami qatori va imzo/muhr bloki */
  private buildSheet(
    header: string,
    title: string,
    columns: Array<[string, number]>,
    rows: Array<Array<string | number>>,
    signer: { title: string; name: string },
    footer?: Array<string | number>,
  ): Promise<ExcelJS.Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'StaffPlusPRO';
    const ws = wb.addWorksheet('Hisobot', {
      pageSetup: {
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });
    const n = columns.length + 1; // + № ustuni
    const border: Partial<ExcelJS.Borders> = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    };

    ws.mergeCells(1, 1, 1, n);
    const h = ws.getCell(1, 1);
    h.value = header.toLocaleUpperCase('uz');
    h.font = { bold: true, size: 18 };
    h.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    ws.getRow(1).height = 46;

    ws.mergeCells(2, 1, 2, n);
    const t = ws.getCell(2, 1);
    t.value = title;
    t.font = { bold: true, size: 12 };
    t.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 24;

    const head = ws.getRow(4);
    [['№', 5] as [string, number], ...columns].forEach(([label, width], i) => {
      const c = head.getCell(i + 1);
      c.value = label;
      c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F766E' },
      };
      c.alignment = {
        horizontal: 'center',
        vertical: 'middle',
        wrapText: true,
      };
      c.border = border;
      ws.getColumn(i + 1).width = width;
    });
    head.height = 32;

    rows.forEach((r, k) => {
      const row = ws.getRow(5 + k);
      [k + 1, ...r].forEach((v, i) => {
        const c = row.getCell(i + 1);
        c.value = v;
        c.border = border;
        c.alignment = {
          horizontal: typeof v === 'number' ? 'center' : 'left',
          vertical: 'middle',
        };
      });
    });
    if (!rows.length) {
      ws.mergeCells(5, 1, 5, n);
      ws.getCell(5, 1).value = "Ma'lumot yo'q";
      ws.getCell(5, 1).alignment = { horizontal: 'center' };
    }

    if (footer) {
      const row = ws.getRow(5 + rows.length);
      ['', ...footer].forEach((v, i) => {
        const c = row.getCell(i + 1);
        c.value = v;
        c.font = { bold: true };
        c.border = border;
        c.alignment = { horizontal: typeof v === 'number' ? 'center' : 'left' };
      });
    }
    addSignatureBlock(
      ws,
      5 + Math.max(rows.length, 1) + (footer ? 3 : 2),
      n,
      signer.title,
      signer.name,
    );

    return wb.xlsx.writeBuffer() as Promise<ExcelJS.Buffer>;
  }

  // ──────────────────────────────────────────────────────────────────────────────
  // PRIVATE HELPERS
  // ──────────────────────────────────────────────────────────────────────────────

  /**
   * Bitta kasalxona uchun HospitalSummary quradi.
   * Barcha so'rovlar parallel bajariladi.
   */
  private async buildHospitalSummary(
    hospital: {
      id: string;
      name: string;
      code: string;
      address: string | null;
      phone: string | null;
      isActive: boolean;
      isBlocked: boolean;
    },
    today: Date,
  ): Promise<HospitalSummary> {
    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    const [
      totalEmployees,
      presentCount,
      lateCount,
      onBreakCount,
      schedules,
      expectedSalary,
      approvedPayroll,
      monthlyFinesAgg,
      incompleteCount,
      arrived,
      head,
      departmentsCount,
      terminalsCount,
      lastCheckIn,
    ] = await Promise.all([
      // Jami aktiv xodimlar
      this.prisma.employee.count({
        where: { hospitalId: hospital.id, firedAt: null },
      }),

      // Bugun kelganlar (PRESENT | LATE | LATE_EARLY | EARLY_LEAVE)
      this.prisma.attendanceRecord.count({
        where: {
          workDate: today,
          status: { in: ['PRESENT', 'LATE', 'LATE_EARLY', 'EARLY_LEAVE'] },
          employee: { hospitalId: hospital.id },
        },
      }),

      // Bugun kechikkanlar
      this.prisma.attendanceRecord.count({
        where: {
          workDate: today,
          status: { in: ['LATE', 'LATE_EARLY'] },
          employee: { hospitalId: hospital.id },
        },
      }),

      // Hozir tushlik/coffeeda (lunchOut bor, lunchIn yo'q)
      this.prisma.attendanceRecord.count({
        where: {
          workDate: today,
          lunchOut: { not: null },
          lunchIn: null,
          employee: { hospitalId: hospital.id },
        },
      }),

      // Bugungi grafiklar (smena boshlanish vaqti bilan)
      this.prisma.schedule.findMany({
        where: {
          date: today,
          employee: { hospitalId: hospital.id, firedAt: null },
        },
        select: {
          employeeId: true,
          status: true,
          expectedStartAt: true,
          shift: { select: { startTime: true, graceMinutes: true } },
        },
      }),

      // Kutilgan oylik — aktiv xodimlar baseSalary yig'indisi
      this.prisma.employee.aggregate({
        where: { hospitalId: hospital.id, firedAt: null },
        _sum: { baseSalary: true },
      }),

      // Tasdiqlangan/to'langan oylik
      this.prisma.payrollRecord.aggregate({
        where: {
          employee: { hospitalId: hospital.id },
          month,
          year,
          status: { in: ['APPROVED', 'PAID'] },
        },
        _sum: { netSalary: true },
      }),

      // Bu oy shtraflar (barcha deductionlar yig'indisi)
      this.prisma.payrollRecord.aggregate({
        where: {
          employee: { hospitalId: hospital.id },
          month,
          year,
        },
        _sum: {
          absenceDeduction: true,
          lateDeduction: true,
          earlyLeaveDeduction: true,
          manualDeduction: true,
          disciplinaryFine: true,
          otherLawfulDeduction: true,
          advancePaid: true,
          advanceApplied: true,
        },
      }),
      this.prisma.attendanceRecord.count({
        where: {
          workDate: today,
          status: 'INCOMPLETE',
          employee: { hospitalId: hospital.id },
        },
      }),
      // Bugun kelgan/qayd qilinganlar (ABSENT emas)
      this.prisma.attendanceRecord.findMany({
        where: {
          workDate: today,
          status: { not: 'ABSENT' },
          employee: { hospitalId: hospital.id },
        },
        select: { employeeId: true },
      }),
      this.headDoctor(hospital.id),
      this.prisma.department.count({ where: { hospitalId: hospital.id } }),
      this.prisma.hikTerminal.count({
        where: { hospitalId: hospital.id, isActive: true },
      }),
      this.prisma.attendanceRecord.aggregate({
        where: { workDate: today, employee: { hospitalId: hospital.id } },
        _max: { checkIn: true },
      }),
    ]);

    const { absent: todayAbsent, waiting: todayWaiting } = splitDue(
      schedules,
      new Set(arrived.map((r) => r.employeeId)),
      today,
      now,
    );
    // Grafiksiz: bugun uchun hech qanday grafik yozuvi yo'q aktiv xodimlar
    const todayNoSchedule = Math.max(0, totalEmployees - schedules.length);
    // Maxraj — faqat hozirgacha kelishi kerak bo'lganlar (kutilayotganlar emas)
    const total = presentCount + todayAbsent + incompleteCount;
    const attendanceRate =
      total > 0 ? Math.round((presentCount / total) * 100) : 0;

    const monthlyFines =
      Number(monthlyFinesAgg._sum.absenceDeduction ?? 0) +
      Number(monthlyFinesAgg._sum.earlyLeaveDeduction ?? 0) +
      Number(monthlyFinesAgg._sum.manualDeduction ?? 0) +
      Number(monthlyFinesAgg._sum.disciplinaryFine ?? 0) +
      Number(monthlyFinesAgg._sum.otherLawfulDeduction ?? 0) +
      Number(monthlyFinesAgg._sum.advanceApplied ?? 0);

    return {
      id: hospital.id,
      name: hospital.name,
      code: hospital.code,
      address: hospital.address,
      phone: hospital.phone,
      isActive: hospital.isActive,
      isBlocked: hospital.isBlocked,
      headDoctor: head,
      departmentsCount,
      terminalsCount,
      lastCheckInAt: lastCheckIn._max.checkIn ?? null,
      totalEmployees,
      todayPresent: presentCount,
      todayAbsent,
      todayWaiting,
      todayNoSchedule,
      todayIncomplete: incompleteCount,
      todayLate: lateCount,
      todayOnBreak: onBreakCount,
      attendanceRate,
      expectedMonthlySalary: Number(expectedSalary._sum.baseSalary ?? 0),
      approvedMonthlySalary: Number(approvedPayroll._sum.netSalary ?? 0),
      monthlyFines,
    };
  }

  /** Bugun rejada bor, lekin kelmagan xodimlar ro'yxati */
  private async getAbsentEmployees(
    today: Date,
    hospitalId?: string,
  ): Promise<AbsentEmployee[]> {
    const empFilter: any = { firedAt: null };
    if (hospitalId) empFilter.hospitalId = hospitalId;
    const now = new Date();

    // Bugun kelgan xodimlar IDlari
    const presentIds = await this.prisma.attendanceRecord.findMany({
      where: {
        workDate: today,
        status: { in: ['PRESENT', 'LATE', 'LATE_EARLY', 'EARLY_LEAVE'] },
        employee: empFilter,
      },
      select: { employeeId: true },
    });
    const presentSet = new Set(presentIds.map((r) => r.employeeId));

    // Bugun rejada bor, lekin kelmaganlari
    const scheduled = await this.prisma.schedule.findMany({
      where: {
        date: today,
        status: 'WORKING',
        employeeId: { notIn: [...presentSet] },
        employee: empFilter,
      },
      include: {
        shift: true,
        employee: {
          include: {
            department: true,
            position: true,
            hospital: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { employee: { fullName: 'asc' } },
    });

    return scheduled.map((sch) => ({
      hospitalId: sch.employee.hospital.id,
      hospitalName: sch.employee.hospital.name,
      employeeId: sch.employee.id,
      fullName: sch.employee.fullName,
      department: sch.employee.department.name,
      position: sch.employee.position.name,
      phone: sch.employee.phone,
      expectedCheckIn: sch.shift
        ? shiftStartAt(today, sch.shift, sch.expectedStartAt)
        : null,
      awaiting: isAwaitingCheckIn(today, sch.shift, now, sch.expectedStartAt),
      photoUrl: sch.employee.photoUrl,
    }));
  }

  /** Bo'limlar bo'yicha bugungi davomat */
  private async getDepartmentBreakdown(hospitalId: string, today: Date) {
    const departments = await this.prisma.department.findMany({
      where: { hospitalId },
      include: {
        employees: {
          where: { firedAt: null },
          select: {
            id: true,
            attendances: {
              where: { workDate: today },
              select: { status: true },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return departments.map((dept) => {
      const records = dept.employees.flatMap((e) => e.attendances);
      const present = records.filter((r) =>
        ['PRESENT', 'LATE', 'EARLY_LEAVE', 'LATE_EARLY'].includes(r.status),
      ).length;
      const absent = records.filter((r) => r.status === 'ABSENT').length;
      const late = records.filter((r) =>
        ['LATE', 'LATE_EARLY'].includes(r.status),
      ).length;
      const total = present + absent;
      return {
        id: dept.id,
        name: dept.name,
        employeeCount: dept.employees.length,
        present,
        absent,
        late,
        attendanceRate: total > 0 ? Math.round((present / total) * 100) : 0,
      };
    });
  }

  /** Bu oy eng ko'p kechikkan xodimlar */
  private async getTopLateThisMonth(
    hospitalId: string,
    month: number,
    year: number,
    limit: number,
  ) {
    const start = DateUtil.startOfMonth(year, month);
    const end = DateUtil.endOfMonth(year, month);

    const grouped = await this.prisma.attendanceRecord.groupBy({
      by: ['employeeId'],
      where: {
        workDate: { gte: start, lte: end },
        lateMinutes: { gt: 0 },
        employee: { hospitalId },
      },
      _sum: { lateMinutes: true },
      _count: { employeeId: true },
      orderBy: { _sum: { lateMinutes: 'desc' } },
      take: limit,
    });

    if (!grouped.length) return [];

    const employees = await this.prisma.employee.findMany({
      where: { id: { in: grouped.map((g) => g.employeeId) } },
      include: { department: true, position: true },
    });

    return grouped.map((g) => {
      const emp = employees.find((e) => e.id === g.employeeId);
      return {
        employeeId: g.employeeId,
        fullName: emp?.fullName ?? '—',
        department: emp?.department?.name ?? '—',
        position: emp?.position?.name ?? null,
        photoUrl: emp?.photoUrl ?? null,
        lateCount: g._count.employeeId,
        totalLateMin: g._sum.lateMinutes ?? 0,
      };
    });
  }
}
