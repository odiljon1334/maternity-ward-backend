import { Injectable, Logger } from '@nestjs/common';
import { CronLock } from '../common/utils/cron-lock';
import { Cron } from '@nestjs/schedule';
import { AttendanceService } from '../attendance/attendance.service';
import { TelegramService } from '../telegram/telegram.service';
import { SchedulesService } from '../schedules/schedules.service';
import { PrismaService } from '../prisma/prisma.service';
import { DateUtil } from '../common/utils/date.util';
import {
  REMINDER_DAYS_BEFORE,
  collectMissingSchedules,
  daysUntilNextMonth,
  missingScheduleMessage,
} from '../schedules/schedule-reminders';
import { LeaveService } from '../leave/leave.service';
import { PushService } from '../push/push.service';
import { PaymentsService, currentPeriod } from '../payments/payments.service';
import { HikvisionService } from '../hikvision/hikvision.service';
import { FaceMatchMonitorService } from '../face-match/face-match-monitor.service';
import { FaceRecheckService } from '../face-match/face-recheck.service';
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { bt } from '../telegram/i18n';
dayjs.extend(utc);
dayjs.extend(timezone);
/** Ish boshlanishidan necha daqiqa oldin eslatiladi */
export const CHECKIN_REMINDER_MIN = 30;

const TZ = process.env.TIMEZONE || 'Asia/Tashkent';

@Injectable()
export class CronService {
  private readonly logger = new Logger(CronService.name);

  constructor(
    private readonly attendanceService: AttendanceService,
    private readonly telegramService: TelegramService,
    private readonly schedulesService: SchedulesService,
    private readonly prisma: PrismaService,
    private readonly leaveService: LeaveService,
    private readonly pushService: PushService,
    private readonly paymentsService: PaymentsService,
    private readonly hikvisionService: HikvisionService,
    private readonly faceMatchMonitorService: FaceMatchMonitorService,
    private readonly faceRecheckService: FaceRecheckService,
  ) {}

  /** Face Match strict rejimda mobil check-in uchun kritik dependency. */
  @Cron('* * * * *', { timeZone: TZ })
  @CronLock('cron.monitorFaceMatch', 55_000)
  async monitorFaceMatch() {
    try {
      await this.faceMatchMonitorService.check();
    } catch (err) {
      this.logger.error(
        `Face Match monitoring o'tkazib yuborildi: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Check-in paytida yuzi tekshirilmay qolgan (xizmat ishlamagan, profil
   * rasmi yo'q) yozuvlarni har 5 daqiqada qayta tekshiradi.
   */
  @Cron('*/5 * * * *', { timeZone: TZ })
  @CronLock('cron.recheckDeferredFaces', 270_000)
  async recheckDeferredFaces() {
    try {
      await this.faceRecheckService.run();
    } catch (err) {
      this.logger.error(
        `Yuzni qayta tekshirish o'tkazib yuborildi: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Har 2 daqiqada Hikvision gateway'dagi aniq devIndex holatini tekshiradi.
   * Terminal uzluksiz TERMINAL_OFFLINE_THRESHOLD_MINUTES davomida offline
   * bo'lsa bir marta ogohlantiradi; qayta online bo'lganda tiklanganini aytadi.
   * Gatewayning o'zi javob bermasa hech bir terminal holati o'zgartirilmaydi.
   */
  @Cron('*/2 * * * *', { timeZone: TZ })
  @CronLock('cron.monitorTerminalConnectivity', 110_000)
  async monitorTerminalConnectivity() {
    const configuredThreshold = Number(
      process.env.TERMINAL_OFFLINE_THRESHOLD_MINUTES ?? 5,
    );
    const thresholdMinutes = Number.isFinite(configuredThreshold)
      ? Math.max(2, configuredThreshold)
      : 5;

    try {
      const statusMap = await this.hikvisionService.getTerminalStatusSnapshot();
      const terminals = await this.prisma.hikTerminal.findMany({
        where: { isActive: true },
        include: { hospital: { select: { name: true } } },
      });
      const now = new Date();
      const alertCutoff = new Date(now.getTime() - thresholdMinutes * 60_000);

      for (const terminal of terminals) {
        const rawStatus = statusMap[terminal.devIndex];
        if (!rawStatus) {
          this.logger.warn(
            `Terminal gateway ro'yxatida topilmadi: ${terminal.name} (${terminal.devIndex})`,
          );
          continue;
        }

        const isOnline = rawStatus.toLowerCase() === 'online';
        if (isOnline) {
          // Uzilish davridagi o'tishlar terminal jurnalidan keyinroq yuklanadi
          // (TerminalOpsService.runPendingBackfills). 2 daqiqa zaxira — uzilish
          // aniqlanishidan oldingi kech skanlar ham qamraladi; oldin
          // yuklanmagan oyna bo'lsa eng erta boshlanishi saqlanadi.
          const gapStart = terminal.offlineSince
            ? new Date(terminal.offlineSince.getTime() - 2 * 60_000)
            : null;
          const backfillFrom =
            gapStart &&
            terminal.backfillFrom &&
            terminal.backfillFrom < gapStart
              ? terminal.backfillFrom
              : gapStart;
          const recovered = await this.prisma.hikTerminal.updateMany({
            where: { id: terminal.id, offlineSince: { not: null } },
            data: {
              lastSeenAt: now,
              offlineSince: null,
              lastOfflineAlertAt: null,
              ...(backfillFrom ? { backfillFrom, backfillUntil: now } : {}),
            },
          });

          if (recovered.count === 0) {
            await this.prisma.hikTerminal.update({
              where: { id: terminal.id },
              data: { lastSeenAt: now },
            });
          } else if (terminal.lastOfflineAlertAt) {
            await Promise.allSettled([
              this.pushService.notifyTerminalConnectivity(
                terminal.hospitalId,
                terminal.id,
                terminal.name,
                true,
              ),
              this.telegramService.notifyTerminalConnectivity(
                terminal.hospitalId,
                terminal.hospital.name,
                terminal.name,
                true,
              ),
            ]);
            this.logger.log(`Terminal qayta online: ${terminal.name}`);
          }
          continue;
        }

        if (!terminal.offlineSince) {
          await this.prisma.hikTerminal.updateMany({
            where: { id: terminal.id, offlineSince: null },
            data: { offlineSince: now },
          });
          continue;
        }

        if (
          terminal.offlineSince <= alertCutoff &&
          !terminal.lastOfflineAlertAt
        ) {
          // Bir vaqtning o'zida ikki backend ishlasa ham faqat bittasi xabar
          // yuborishi uchun avval atomik ravishda alertni "egallab" olamiz.
          const claimed = await this.prisma.hikTerminal.updateMany({
            where: {
              id: terminal.id,
              offlineSince: { lte: alertCutoff },
              lastOfflineAlertAt: null,
            },
            data: { lastOfflineAlertAt: now },
          });
          if (claimed.count === 0) continue;

          await Promise.allSettled([
            this.pushService.notifyTerminalConnectivity(
              terminal.hospitalId,
              terminal.id,
              terminal.name,
              false,
            ),
            this.telegramService.notifyTerminalConnectivity(
              terminal.hospitalId,
              terminal.hospital.name,
              terminal.name,
              false,
            ),
          ]);
          this.logger.warn(
            `Terminal ${thresholdMinutes} daqiqadan beri offline: ${terminal.name}`,
          );
        }
      }
    } catch (err) {
      this.logger.error(
        `Terminal monitoring o'tkazib yuborildi: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Har kuni kechqurun 21:00 da — kelmagan hodimlarni ABSENT deb belgilaydi
   * Night shift hodimlar bundan mustasno (ular 20:00 da kelishi kerak)
   */
  @Cron('0 21 * * *', { timeZone: process.env.TIMEZONE || 'Asia/Tashkent' })
  @CronLock('cron.markAbsentDaily', 30 * 60_000)
  async markAbsentDaily() {
    this.logger.log('Running daily absent marker...');
    try {
      const result = await this.attendanceService.markAbsentForToday();
      this.logger.log(`Absent marked: ${result.marked} employees`);
    } catch (err) {
      this.logger.error('markAbsentDaily failed:', err);
    }
  }

  /**
   * Har kuni 10:00 da (ish kunlari) — kech kelganlar va hali kelmagan hodimlar
   * Faqat kunduzgi smen uchun (night shift 20:00 da keladi)
   */
  @Cron('0 10 * * 1-6', { timeZone: process.env.TIMEZONE || 'Asia/Tashkent' })
  @CronLock('cron.lateArrivalAlert', 30 * 60_000)
  async lateArrivalAlert() {
    this.logger.log('Sending late arrival alert...');
    try {
      const today = DateUtil.startOfDay(new Date());
      const todayStr = new Date().toISOString().slice(0, 10);

      const subs = await this.prisma.telegramSubscription.findMany({
        where: { isActive: true, hospitalId: { not: null } },
      });
      const hospitalIds = [
        ...new Set(subs.map((s) => s.hospitalId).filter(Boolean)),
      ] as string[];

      for (const hospitalId of hospitalIds) {
        const hospital = await this.prisma.hospital.findUnique({
          where: { id: hospitalId },
        });
        if (!hospital || hospital.isBlocked) continue;

        const hospitalSubs = subs.filter((s) => s.hospitalId === hospitalId);
        if (!hospitalSubs.length) continue;

        // Bugun kunduzgi smenda ishlashi kerak bo'lgan hodimlar + ularning davomati
        const schedules = await this.prisma.schedule.findMany({
          where: {
            date: today,
            status: 'WORKING',
            employee: { hospitalId },
            shift: { type: 'DAYTIME' },
          },
          include: {
            employee: { include: { department: true } },
            shift: true,
            attendance: true,
          },
        });

        if (!schedules.length) continue;

        const late = schedules.filter(
          (s) =>
            s.attendance?.status === 'LATE' ||
            s.attendance?.status === 'LATE_EARLY',
        );
        const absent = schedules.filter(
          (s) => !s.attendance || s.attendance.status === 'ABSENT',
        );
        const incomplete = schedules.filter(
          (s) => s.attendance?.status === 'INCOMPLETE',
        );
        const onTime =
          schedules.length - late.length - absent.length - incomplete.length;

        // Hamma keldi — qisqa xabar
        if (
          late.length === 0 &&
          absent.length === 0 &&
          incomplete.length === 0
        ) {
          // har bir chat uchun uning tilida yasaladi
          const render = (): string => {
            const msg =
              bt('cr.1', { todayStr }) +
              bt('cr.2', { length: schedules.length });
            return msg;
          };

          for (const sub of hospitalSubs) {
            try {
              await this.telegramService.sendToChat(sub.chatId, render);
            } catch {
              /* skip */
            }
          }
          continue;
        }

        // har bir chat uchun uning tilida yasaladi
        const render = (): string => {
          let msg = bt('cr.3', { todayStr });
          if (incomplete.length)
            msg += bt('cr.4', { length: incomplete.length });

          if (late.length > 0) {
            msg += bt('cr.5', { length: late.length });
            msg += late
              .slice(0, 10)
              .map((s) =>
                bt('cr.6', {
                  fullName: s.employee.fullName,
                  lateMinutes: s.attendance!.lateMinutes,
                }),
              )
              .join('\n');
            if (late.length > 10) msg += bt('cr.7', { v1: late.length - 10 });
            msg += '\n\n';
          }

          if (absent.length > 0) {
            msg += bt('cr.8', { length: absent.length });
            msg += absent
              .slice(0, 10)
              .map(
                (s) =>
                  `  • ${s.employee.fullName} (${s.employee.department?.name ?? ''})`,
              )
              .join('\n');
            if (absent.length > 10)
              msg += bt('cr.7', { v1: absent.length - 10 });
            msg += '\n\n';
          }

          msg +=
            bt('cr.9', { length: schedules.length }) +
            bt('cr.10', {
              onTime,
              length: late.length,
              length1: absent.length,
            });
          return msg;
        };

        for (const sub of hospitalSubs) {
          try {
            await this.telegramService.sendToChat(sub.chatId, render);
          } catch {
            /* skip */
          }
        }
      }
    } catch (err) {
      this.logger.error('lateArrivalAlert failed:', err);
    }
  }

  /**
   * Har kuni ertalab 08:30 da — bugun ish kuni bo'lgan hodimlar ro'yxati
   * Telegram orqali direktorga yuboriladi
   */
  @Cron('30 8 * * 1-6', { timeZone: process.env.TIMEZONE || 'Asia/Tashkent' })
  @CronLock('cron.morningReport', 30 * 60_000)
  async morningReport() {
    this.logger.log('Sending morning report...');
    try {
      const today = new Date().toISOString().slice(0, 10);

      // Faqat hospitalId bor subscriberlarni olish (null = ulanmagan = skip)
      const subs = await this.prisma.telegramSubscription.findMany({
        where: { isActive: true, hospitalId: { not: null } },
      });
      const hospitalIds = [
        ...new Set(subs.map((s) => s.hospitalId).filter(Boolean)),
      ] as string[];

      for (const hospitalId of hospitalIds) {
        const hospital = await this.prisma.hospital.findUnique({
          where: { id: hospitalId },
        });
        if (!hospital || hospital.isBlocked) continue;

        const hospitalSubs = subs.filter((s) => s.hospitalId === hospitalId);
        if (!hospitalSubs.length) continue;

        const schedules = await this.prisma.schedule.findMany({
          where: {
            date: DateUtil.startOfDay(new Date()),
            status: 'WORKING',
            employee: { hospitalId }, // doim filter qilamiz
          },
          include: { employee: { include: { department: true } }, shift: true },
        });

        if (!schedules.length) continue;

        const dayShift = schedules.filter((s) => s.shift?.type === 'DAYTIME');
        const nightShift = schedules.filter(
          (s) => s.shift?.type === 'NIGHTTIME',
        );
        const other = schedules.filter(
          (s) =>
            !s.shift ||
            (s.shift.type !== 'DAYTIME' && s.shift.type !== 'NIGHTTIME'),
        );

        // har bir chat uchun uning tilida yasaladi
        const render = (): string => {
          let msg =
            bt('cr.11', { today }) +
            `🏥 <b>${hospital.name}</b>\n\n` +
            bt('cr.12', { length: dayShift.length }) +
            dayShift
              .slice(0, 15)
              .map((s) => `  • ${s.employee.fullName}`)
              .join('\n') +
            (dayShift.length > 15
              ? bt('cr.7', { v1: dayShift.length - 15 })
              : '') +
            bt('cr.13', { length: nightShift.length });

          if (nightShift.length > 0) {
            msg +=
              '\n' +
              nightShift
                .slice(0, 10)
                .map((s) => `  • ${s.employee.fullName}`)
                .join('\n');
            if (nightShift.length > 10)
              msg += bt('cr.7', { v1: nightShift.length - 10 });
          }

          if (other.length > 0) {
            msg += bt('cr.14', { length: other.length });
            msg += other
              .slice(0, 5)
              .map((s) => `  • ${s.employee.fullName}`)
              .join('\n');
          }

          msg += bt('cr.15', { length: schedules.length });
          return msg;
        };

        for (const sub of hospitalSubs) {
          try {
            await this.telegramService.sendToChat(sub.chatId, render);
          } catch {
            /* skip */
          }
        }
      }
    } catch (err) {
      this.logger.error('morningReport failed:', err);
    }
  }

  /**
   * Har 5 daqiqada — smenasi 30 daqiqa ichida boshlanadigan va hali kelmagan
   * xodimlarga shaxsiy Telegram eslatmasi. Tungi smena (masalan 20:00) ham
   * shu kunning grafigi orqali ushlanadi. `EmployeeReminderLog` unique kaliti
   * bir kunda bir martadan ko'p yuborilmasligini kafolatlaydi.
   */
  @Cron('*/5 * * * *', { timeZone: TZ })
  @CronLock('cron.checkinReminderCron', 270_000)
  async checkinReminderCron() {
    try {
      await this.sendCheckinReminders(new Date());
    } catch (err) {
      this.logger.error('checkinReminderCron failed:', err);
    }
  }

  /** Test qilish uchun alohida: `now` beriladi */
  async sendCheckinReminders(nowDate: Date, windowMin = CHECKIN_REMINDER_MIN) {
    const now = dayjs.tz(nowDate, TZ);
    const today = DateUtil.startOfDay(now.toDate());
    // Ertangi grafik ham olinadi: 00:30 da boshlanadigan smena eslatmasi 00:00 dan oldin ketadi
    const until = now.add(2, 'day').startOf('day').toDate();

    const schedules = await this.prisma.schedule.findMany({
      where: {
        date: { gte: today, lt: until },
        status: 'WORKING',
        shiftId: { not: null },
        employee: {
          firedAt: null,
          telegramChatId: { not: null },
          telegramReminders: true,
        },
      },
      include: {
        shift: true,
        employee: {
          select: {
            id: true,
            fullName: true,
            telegramChatId: true,
            telegramReminders: true,
            userId: true,
          },
        },
      },
    });

    let sent = 0;
    for (const sch of schedules) {
      if (!sch.shift) continue;
      const startAt = DateUtil.buildDateTime(sch.date, sch.shift.startTime);
      const minutesLeft = Math.round(
        (startAt.getTime() - now.valueOf()) / 60_000,
      );
      if (minutesLeft <= 0 || minutesLeft > windowMin) continue;

      const already = await this.prisma.attendanceRecord.findFirst({
        where: {
          employeeId: sch.employeeId,
          workDate: sch.date,
          checkIn: { not: null },
        },
        select: { id: true },
      });
      if (already) continue;

      // Avval "band qilamiz" — boshqa nusxa bilan poyga bo'lsa faqat bittasi o'tadi
      const claim = await this.prisma.employeeReminderLog.createMany({
        data: [
          {
            employeeId: sch.employeeId,
            kind: 'CHECKIN_SOON',
            workDate: sch.date,
          },
        ],
        skipDuplicates: true,
      });
      if (!claim.count) continue;

      let ok = false;
      try {
        ok = await this.telegramService.sendCheckinReminder(sch.employee, {
          start: sch.shift.startTime,
          shiftName: sch.shift.name,
          minutesLeft,
        });
      } catch (error) {
        this.logger.warn(
          `Check-in eslatmasi yuborilmadi: ${sch.employeeId} (${error instanceof Error ? error.message : String(error)})`,
        );
      }
      if (!ok) {
        // Claim faqat muvaffaqiyatli yuborilgan eslatma uchun tarix bo'lib
        // qoladi. Telegram vaqtincha ishlamasa keyingi cron qayta urinadi.
        await this.prisma.employeeReminderLog.deleteMany({
          where: {
            employeeId: sch.employeeId,
            kind: 'CHECKIN_SOON',
            workDate: sch.date,
          },
        });
      }
      if (ok) sent++;
    }
    if (sent) this.logger.log(`Check-in eslatmalari yuborildi: ${sent}`);
    return sent;
  }

  /**
   * Har 5 daqiqada — ish soati tugagan lekin check-out qilmagan xodimlarni tekshiradi
   */
  @Cron('*/5 * * * *', { timeZone: TZ })
  @CronLock('cron.checkoutReminderCron', 270_000)
  async checkoutReminderCron() {
    try {
      const now = dayjs.tz(new Date(), TZ);
      const todayStart = now.startOf('day').toDate();

      // Check-in qilgan lekin check-out qilmagan va ish vaqti tugagan xodimlar
      const records = await this.prisma.attendanceRecord.findMany({
        where: {
          workDate: { gte: todayStart },
          checkIn: { not: null },
          checkOut: null,
          expectedCheckOut: { lte: now.toDate() },
          status: { not: 'ABSENT' },
        },
        include: {
          employee: {
            include: {
              user: true,
            },
          },
        },
      });

      for (const record of records) {
        const userId = record.employee.user?.id;
        if (!userId) continue;

        // Faqat bir marta yuborish uchun — 5 dan 10 daqiqa oralig'ida
        const minutesOverdue = now.diff(
          dayjs(record.expectedCheckOut),
          'minute',
        );
        if (minutesOverdue < 5 || minutesOverdue > 10) continue;

        await this.pushService.notifyCheckoutReminder(userId, record.id);

        // Shaxsiy Telegram (bir marta)
        if (
          record.employee.telegramChatId &&
          record.employee.telegramReminders
        ) {
          const claim = await this.prisma.employeeReminderLog.createMany({
            data: [
              {
                employeeId: record.employeeId,
                kind: 'CHECKOUT_DUE',
                workDate: record.workDate,
              },
            ],
            skipDuplicates: true,
          });
          if (claim.count && record.expectedCheckOut) {
            let ok = false;
            try {
              ok = await this.telegramService.sendCheckoutDue(
                record.employee,
                dayjs(record.expectedCheckOut).tz(TZ).format('HH:mm'),
              );
            } catch (error) {
              this.logger.warn(
                `Check-out eslatmasi yuborilmadi: ${record.employeeId} (${error instanceof Error ? error.message : String(error)})`,
              );
            }
            if (!ok) {
              await this.prisma.employeeReminderLog.deleteMany({
                where: {
                  employeeId: record.employeeId,
                  kind: 'CHECKOUT_DUE',
                  workDate: record.workDate,
                },
              });
            }
          }
        }

        this.logger.log(
          `Checkout reminder sent to: ${record.employee.fullName}`,
        );
      }
    } catch (err) {
      this.logger.error('checkoutReminderCron failed:', err);
    }
  }

  /**
   * 23:50 da check-out qilinmagan kunduzgi smenalarni grafik tugash vaqtida
   * avtomatik yopadi va muassasa direktorini ogohlantiradi.
   */
  @Cron('50 23 * * *', { timeZone: TZ })
  @CronLock('cron.autoCloseMissingCheckoutsCron', 30 * 60_000)
  async autoCloseMissingCheckoutsCron() {
    try {
      const closed = await this.attendanceService.autoCloseMissingCheckouts();

      for (const record of closed) {
        await Promise.allSettled([
          this.pushService.notifyMissedCheckout(
            record.hospitalId,
            record.employeeId,
            record.employeeName,
            record.recordId,
            record.expectedCheckOut,
          ),
          this.telegramService.notifyMissedCheckout(
            record.hospitalId,
            record.employeeName,
            record.expectedCheckOut,
          ),
        ]);

        this.logger.warn(
          `AUTO CHECK_OUT: ${record.employeeName} — ${dayjs(record.expectedCheckOut).tz(TZ).format('HH:mm')}`,
        );
      }
    } catch (err) {
      this.logger.error(
        `autoCloseMissingCheckoutsCron failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Har oyning 25-sanasida, ertalab 09:00'da — qarzdor shifoxonalarning
   * direktorlariga Telegram orqali to'lov eslatmasi (FAZA 5, 2-bosqich,
   * 2026-09-19). Oyiga faqat BIR MARTA yuboriladi — `Hospital.
   * lastPaymentReminderPeriod` joriy oyga teng bo'lsa, o'sha shifoxona
   * o'tkazib yuboriladi (qayta ishga tushirilsa ham spam bo'lmaydi).
   */
  /** Har kuni 03:30 — muddati o'tgan (24 soat) ochiq Telegram invoyslari yopiladi */
  @Cron('30 3 * * *', { timeZone: TZ })
  @CronLock('cron.expireInvoicesCron', 30 * 60_000)
  async expireInvoicesCron() {
    try {
      const expired = await this.paymentsService.expireStaleInvoices();
      if (expired) this.logger.log(`Eskirgan invoyslar yopildi: ${expired}`);
    } catch (e) {
      this.logger.warn(
        `Invoyslarni yopib bo'lmadi: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  @Cron('0 9 25 * *', { timeZone: TZ })
  @CronLock('cron.paymentReminderCron', 30 * 60_000)
  async paymentReminderCron() {
    try {
      const period = currentPeriod();
      const debtors = await this.paymentsService.getDebtorsReport(6);
      const overdue = debtors.filter((d) => d.consecutiveUnpaidMonths > 0);

      for (const hospital of overdue) {
        const alreadyReminded = await this.prisma.hospital.findUnique({
          where: { id: hospital.id },
          select: { lastPaymentReminderPeriod: true },
        });
        if (alreadyReminded?.lastPaymentReminderPeriod === period) continue;

        await this.telegramService.notifyPaymentReminder(hospital, {
          consecutiveUnpaidMonths: hospital.consecutiveUnpaidMonths,
          totalDebt: hospital.totalDebt,
        });
        await this.paymentsService.markPaymentReminderSent(hospital.id, period);

        this.logger.log(
          `Payment reminder sent to: ${hospital.name} (${hospital.consecutiveUnpaidMonths} oy, ${hospital.totalDebt} so'm)`,
        );
      }
    } catch (err) {
      this.logger.error('paymentReminderCron failed:', err);
    }
  }

  /**
   * Har dushanba 09:00 da — o'tgan hafta hisoboti
   */
  @Cron('0 9 * * 1', { timeZone: process.env.TIMEZONE || 'Asia/Tashkent' })
  @CronLock('cron.weeklyReport', 30 * 60_000)
  async weeklyReport() {
    this.logger.log('Sending weekly report via Telegram...');
    try {
      const lastWeekStart = new Date();
      lastWeekStart.setDate(lastWeekStart.getDate() - 7);
      const weekStartDate = DateUtil.startOfWeek(lastWeekStart);

      // Per-hospital yuborish
      const subs = await this.prisma.telegramSubscription.findMany({
        where: { isActive: true, hospitalId: { not: null } },
      });
      const hospitalIds = [
        ...new Set(subs.map((s) => s.hospitalId).filter(Boolean)),
      ] as string[];

      for (const hospitalId of hospitalIds) {
        const hospital = await this.prisma.hospital.findUnique({
          where: { id: hospitalId },
        });
        if (!hospital || hospital.isBlocked) continue;

        const hospitalSubs = subs.filter((s) => s.hospitalId === hospitalId);
        if (!hospitalSubs.length) continue;

        const stats = await this.prisma.weeklyAttendanceStat.findMany({
          where: { weekStart: weekStartDate, employee: { hospitalId } },
          include: { employee: { include: { department: true } } },
          orderBy: { totalLateMin: 'desc' },
        });

        // har bir chat uchun uning tilida yasaladi
        const render = (): string => {
          let msg: string;

          if (!stats.length) {
            msg = bt('cr.16', { name: hospital.name });
          } else {
            const totalLate = stats.reduce((s, r) => s + r.totalLateMin, 0);
            const totalAbsent = stats.reduce((s, r) => s + r.daysAbsent, 0);
            const problemEmployees = stats
              .filter((s) => s.totalLateMin > 30 || s.daysAbsent > 0)
              .slice(0, 8)
              .map((s) =>
                bt('cr.17', {
                  fullName: s.employee.fullName,
                  totalLateMin: s.totalLateMin,
                  daysAbsent: s.daysAbsent,
                }),
              )
              .join('\n');

            msg =
              bt('cr.18', { name: hospital.name }) +
              bt('cr.19', { length: stats.length }) +
              bt('cr.20', { totalLate }) +
              bt('cr.21', { totalAbsent }) +
              (problemEmployees
                ? bt('cr.22', { v1: problemEmployees })
                : bt('cr.23'));
          }
          return msg;
        };

        for (const sub of hospitalSubs) {
          try {
            await this.telegramService.sendToChat(sub.chatId, render);
          } catch {
            /* skip */
          }
        }
      }
    } catch (err) {
      this.logger.error('weeklyReport failed:', err);
    }
  }

  /**
   * Har oyning 1-kuni 09:00 da — oylik statistika
   */
  @Cron('0 9 1 * *', { timeZone: process.env.TIMEZONE || 'Asia/Tashkent' })
  @CronLock('cron.monthlyReport', 30 * 60_000)
  async monthlyReport() {
    this.logger.log('Sending monthly report via Telegram...');
    try {
      // ⚠️ setMonth(-1) oyning 29–31-sanalarida o'tgan oy o'rniga joriy oyni
      // berardi (31-mart → "31-fevral" → 3-mart). Oyning 1-kuni ishlagani
      // uchun hozir zarar yo'q edi, lekin xavfsiz usul bilan hisoblaymiz.
      const now = new Date();
      const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const month = prevMonth.getMonth() + 1;
      const year = prevMonth.getFullYear();

      const monthNames = () => [
        '',
        bt('cr.24'),
        bt('cr.25'),
        bt('cr.26'),
        bt('cr.27'),
        bt('cr.28'),
        bt('cr.29'),
        bt('cr.30'),
        bt('cr.31'),
        bt('cr.32'),
        bt('cr.33'),
        bt('cr.34'),
        bt('cr.35'),
      ];

      // Per-hospital yuborish
      const subs = await this.prisma.telegramSubscription.findMany({
        where: { isActive: true, hospitalId: { not: null } },
      });
      const hospitalIds = [
        ...new Set(subs.map((s) => s.hospitalId).filter(Boolean)),
      ] as string[];

      for (const hospitalId of hospitalIds) {
        const hospital = await this.prisma.hospital.findUnique({
          where: { id: hospitalId },
        });
        if (!hospital || hospital.isBlocked) continue;

        const hospitalSubs = subs.filter((s) => s.hospitalId === hospitalId);
        if (!hospitalSubs.length) continue;

        const payrolls = await this.prisma.payrollRecord.findMany({
          where: { month, year, employee: { hospitalId } },
          include: { employee: true },
        });

        // har bir chat uchun uning tilida yasaladi
        const render = (): string => {
          let msg: string;

          if (!payrolls.length) {
            msg = bt('cr.36', {
              name: hospital.name,
              v1: monthNames()[month],
              year,
            });
          } else {
            const totalNet = payrolls.reduce(
              (s, p) => s + Number(p.netSalary),
              0,
            );
            const totalDeductions = payrolls.reduce(
              (s, p) =>
                s +
                Number(p.lateDeduction) +
                Number(p.absenceDeduction) +
                Number(p.earlyLeaveDeduction),
              0,
            );
            const totalAbsences = payrolls.reduce(
              (s, p) => s + p.totalAbsences,
              0,
            );

            msg =
              bt('cr.37', { v1: monthNames()[month], year }) +
              `🏥 <b>${hospital.name}</b>\n\n` +
              bt('cr.19', { length: payrolls.length }) +
              bt('cr.38', { totalAbsences }) +
              bt('cr.39', {
                v1: Math.round(totalDeductions).toLocaleString(),
              }) +
              bt('cr.40', { v1: Math.round(totalNet).toLocaleString() }) +
              bt('cr.more');
          }
          return msg;
        };

        for (const sub of hospitalSubs) {
          try {
            await this.telegramService.sendToChat(sub.chatId, render);
          } catch {
            /* skip */
          }
        }
      }
    } catch (err) {
      this.logger.error('monthlyReport failed:', err);
    }
  }

  /**
   * Keyingi oy grafigi kiritilmaganlar haqida ogohlantirish — oy tugashidan
   * 3 va 2 kun oldin, soat 10:00 da.
   *
   * ⚠️ Ilgari shu yerda har oyning 1-kuni o'tgan oy grafigi avtomatik
   * ko'chirilardi: ta'til/kasallik kunlari ham yangi oyga o'tib, ishlamagan
   * kunlar uchun "haqli ta'til" hisoblanardi, post rejali muassasalarda esa
   * eski post grafigi yangi rejaga aralashib ketardi. Endi har oy grafik
   * yangidan kiritiladi; kiritilmasa xodim grafiksiz qoladi.
   */
  @Cron('0 10 * * *', { timeZone: TZ })
  @CronLock('cron.missingScheduleReminder', 30 * 60_000)
  async missingScheduleReminder(now: Date = new Date()) {
    const daysLeft = daysUntilNextMonth(now);
    if (!REMINDER_DAYS_BEFORE.includes(daysLeft)) return { sent: 0 };

    const next = dayjs.tz(now, TZ).add(1, 'month');
    const year = next.year();
    const month = next.month() + 1;
    let sent = 0;
    try {
      const summaries = await collectMissingSchedules(this.prisma, year, month);
      for (const summary of summaries) {
        const message = missingScheduleMessage(summary, year, month, daysLeft);
        const recipients = await this.scheduleReminderRecipients(
          summary.hospitalId,
        );
        if (recipients.length) {
          await this.prisma.notification.createMany({
            data: recipients.map((userId) => ({
              type: 'ALERT' as const,
              title: message.title,
              message: message.text,
              userId,
              metadata: { kind: 'schedule-missing', year, month },
            })),
          });
          await Promise.allSettled(
            recipients.map((userId) =>
              this.pushService.sendToUser(userId, {
                title: message.title,
                body: message.text,
                url: '/dashboard/schedules',
                tag: `schedule-missing-${year}-${month}`,
              }),
            ),
          );
        }
        await this.telegramService
          .broadcastToHospital(summary.hospitalId, message.html)
          .catch(() => {});
        sent++;
      }
      this.logger.log(
        `missingScheduleReminder: ${month}/${year} — ${sent} ta muassasaga ogohlantirish`,
      );
    } catch (err) {
      this.logger.error('missingScheduleReminder failed:', err);
    }
    return { sent };
  }

  /** Kadr inspektori (ADMIN), direktor va muassasaga biriktirilgan yordamchi adminlar */
  private async scheduleReminderRecipients(hospitalId: string) {
    const [users, assistants] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          hospitalId,
          status: 'ACTIVE',
          role: { in: ['ADMIN', 'DIRECTOR'] },
        },
        select: { id: true },
      }),
      this.prisma.hospitalAssistant.findMany({
        where: { hospitalId, user: { status: 'ACTIVE' } },
        select: { userId: true },
      }),
    ]);
    return [
      ...new Set([
        ...users.map((user) => user.id),
        ...assistants.map((link) => link.userId),
      ]),
    ];
  }

  /**
   * Har kuni 01:00 da — muddati o'tgan ta'tillarni COMPLETED ga o'tkazadi
   * va xodim statusini moslaydi (ta'til boshlansa ON_LEAVE, tugasa ACTIVE)
   */
  @Cron('0 1 * * *', { timeZone: TZ })
  @CronLock('cron.completeExpiredLeaves', 30 * 60_000)
  async completeExpiredLeaves() {
    this.logger.log('Running completeExpiredLeaves...');
    try {
      await this.leaveService.completeExpiredLeaves();
    } catch (err) {
      this.logger.error('completeExpiredLeaves failed:', err);
    }
  }
}
