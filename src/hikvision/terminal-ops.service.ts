import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { HikTerminal, Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import {
  AttendanceService,
  BACKFILL_MAX_PAST_MS,
} from '../attendance/attendance.service';
import { mapHikvisionStatus } from '../attendance/constants/terminal-event.map';
import { CronLock } from '../common/utils/cron-lock';
import { HikvisionService } from './hikvision.service';
import {
  AcsEventInfo,
  CompareResult,
  buildTimeXml,
  comparePersons,
  isapiTime,
  parseDeviceInfo,
  parseDeviceTime,
  pickPassEvents,
} from './terminal-ops.util';

export type RepairKind = 'rights' | 'missing' | 'noface' | 'extra';
type Actor = { userId: string | null; hospitalScope: string | null };

/** Uzilish tugagach terminal saqlangan voqealarini o'zi qayta yuborishi uchun kutish */
const BACKFILL_SETTLE_MS = 2 * 60_000;

const errText = (e: unknown) =>
  (e as any)?.friendlyMessage ?? (e instanceof Error ? e.message : String(e));

/**
 * Terminal boshqaruvi (Sozlamalar → Terminallar): ma'lumot va aloqa,
 * vaqtni to'g'rilash, tizim bilan solishtirish va tuzatish, uzilish
 * davridagi o'tishlarni terminal jurnalidan yuklash, amallar jurnali.
 * Har bir amal HikTerminalLog va AuditLog'ga yoziladi.
 */
@Injectable()
export class TerminalOpsService {
  private readonly logger = new Logger(TerminalOpsService.name);
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly hik: HikvisionService,
    private readonly attendance: AttendanceService,
    private readonly audit: AuditLogService,
  ) {}

  private async terminal(
    id: string,
    scope: string | null,
  ): Promise<HikTerminal> {
    const t = await this.prisma.hikTerminal.findFirst({
      where: { id, ...(scope ? { hospitalId: scope } : {}) },
    });
    if (!t) throw new NotFoundException('Terminal topilmadi');
    return t;
  }

  private async log(
    t: HikTerminal,
    userId: string | null,
    action: string,
    ok: boolean,
    message: string,
    details?: Prisma.InputJsonValue,
  ) {
    await this.prisma.hikTerminalLog.create({
      data: {
        terminalId: t.id,
        hospitalId: t.hospitalId,
        userId,
        action,
        ok,
        message,
        details,
      },
    });
    if (userId)
      this.audit.log({
        userId,
        hospitalId: t.hospitalId,
        action: `TERMINAL_${action}`,
        entity: 'HikTerminal',
        entityId: t.id,
        details: {
          ok,
          message,
          ...(details && typeof details === 'object'
            ? (details as object)
            : {}),
        },
      });
  }

  /** Bir terminalda bir vaqtda bitta og'ir amal (solishtirish/tuzatish/yuklash) */
  private async exclusive<T>(id: string, fn: () => Promise<T>): Promise<T> {
    if (this.running.has(id))
      throw new BadRequestException(
        'Bu terminalda boshqa amal bajarilmoqda — birozdan so‘ng urinib ko‘ring',
      );
    this.running.add(id);
    try {
      return await fn();
    } finally {
      this.running.delete(id);
    }
  }

  // ── Ma'lumot va aloqa ──────────────────────────────────────────────

  async info(id: string, a: Actor) {
    const t = await this.terminal(id, a.hospitalScope);
    const status = await this.hik
      .getTerminalStatusSnapshot()
      .catch(() => ({}) as Record<string, string>);
    const online = status[t.devIndex] ?? 'unknown';
    const started = Date.now();
    try {
      const raw = await this.hik.isapi(
        'GET',
        '/ISAPI/System/deviceInfo',
        t.devIndex,
      );
      const latencyMs = Date.now() - started;
      const info = parseDeviceInfo(raw);
      const [timeRaw, count] = await Promise.all([
        this.hik
          .isapi('GET', '/ISAPI/System/time', t.devIndex)
          .catch(() => null),
        this.hik
          .isapi('GET', '/ISAPI/AccessControl/UserInfo/Count', t.devIndex)
          .catch(() => null),
      ]);
      const deviceTime = parseDeviceTime(timeRaw);
      const driftSec = deviceTime
        ? Math.round((deviceTime.getTime() - Date.now()) / 1000)
        : null;
      const persons = Number((count as any)?.UserInfoCount?.userNumber ?? NaN);
      const { model, serialNumber, firmwareVersion } = info;
      await this.prisma.hikTerminal.update({
        where: { id: t.id },
        data: {
          model,
          serialNumber,
          firmwareVersion,
          infoCheckedAt: new Date(),
          lastSeenAt: new Date(),
        },
      });
      const result = {
        ok: true,
        online,
        latencyMs,
        ...info,
        deviceTime: deviceTime?.toISOString() ?? null,
        driftSec,
        persons: Number.isFinite(persons) ? persons : null,
      };
      await this.log(t, a.userId, 'INFO', true, `Aloqa bor · ${latencyMs} ms`, {
        latencyMs,
        driftSec,
      });
      return result;
    } catch (e) {
      const message = errText(e);
      await this.log(t, a.userId, 'INFO', false, message);
      return { ok: false, online, error: message };
    }
  }

  async syncTime(id: string, a: Actor) {
    const t = await this.terminal(id, a.hospitalScope);
    try {
      await this.hik.isapi('PUT', '/ISAPI/System/time', t.devIndex, {
        xml: buildTimeXml(new Date()),
      });
      const after = parseDeviceTime(
        await this.hik
          .isapi('GET', '/ISAPI/System/time', t.devIndex)
          .catch(() => null),
      );
      const driftSec = after
        ? Math.round((after.getTime() - Date.now()) / 1000)
        : null;
      await this.log(
        t,
        a.userId,
        'TIME_SYNC',
        true,
        'Vaqt server bilan tenglandi',
        { driftSec },
      );
      return { ok: true, driftSec };
    } catch (e) {
      const message = errText(e);
      await this.log(t, a.userId, 'TIME_SYNC', false, message);
      throw new BadRequestException(message);
    }
  }

  // ── Solishtirish va tuzatish ───────────────────────────────────────

  private async buildCompare(t: HikTerminal): Promise<CompareResult> {
    const [onTerminal, employees] = await Promise.all([
      this.hik.listTerminalPersons(t.devIndex),
      this.prisma.employee.findMany({
        where: { hospitalId: t.hospitalId },
        select: {
          id: true,
          employeeNo: true,
          fullName: true,
          photoUrl: true,
          firedAt: true,
          status: true,
          user: { select: { status: true } },
        },
      }),
    ]);
    // Navbatdagi sync bilan bir xil qoida: bo'shagan/faol bo'lmagan xodim terminalda bo'lmasligi kerak
    const active = employees.filter(
      (e) =>
        e.employeeNo &&
        !e.firedAt &&
        !['INACTIVE', 'FIRED'].includes(String(e.status)) &&
        (!e.user || e.user.status === 'ACTIVE'),
    );
    const known = new Map(
      employees.filter((e) => e.employeeNo).map((e) => [e.employeeNo!, e.id]),
    );
    return comparePersons(
      onTerminal,
      active.map((e) => ({
        id: e.id,
        employeeNo: e.employeeNo!,
        fullName: e.fullName,
        hasPhoto: !!e.photoUrl?.trim(),
      })),
      known,
    );
  }

  async compare(id: string, a: Actor) {
    const t = await this.terminal(id, a.hospitalScope);
    return this.exclusive(t.id, async () => {
      try {
        const r = await this.buildCompare(t);
        const counts = {
          rights: r.rights.length,
          missing: r.missing.length,
          missingNoPhoto: r.missingNoPhoto.length,
          noface: r.noface.length,
          extra: r.extra.length,
        };
        const total =
          counts.rights + counts.missing + counts.noface + counts.extra;
        await this.log(
          t,
          a.userId,
          'COMPARE',
          true,
          total
            ? `${total} ta nomuvofiqlik topildi`
            : 'Terminal tizim bilan mos',
          counts,
        );
        return { ...r, checkedAt: new Date().toISOString() };
      } catch (e) {
        const message = errText(e);
        await this.log(t, a.userId, 'COMPARE', false, message);
        throw new BadRequestException(message);
      }
    });
  }

  /**
   * Tuzatish faqat YANGI solishtirish natijasi bo'yicha (mijoz yuborgan
   * ro'yxatga ishonilmaydi). Huquq/yuz/yo'q xodimlar doimiy navbatga
   * qayta qo'yiladi (navbat ishchisi huquq va yuzni tiklaydi);
   * ortiqchalari olib tashlanadi.
   */
  async repair(id: string, kind: RepairKind, a: Actor) {
    if (!['rights', 'missing', 'noface', 'extra'].includes(kind))
      throw new BadRequestException('Noma’lum tuzatish turi');
    const t = await this.terminal(id, a.hospitalScope);
    return this.exclusive(t.id, async () => {
      const r = await this.buildCompare(t);
      const list = r[kind];
      let queued = 0;
      let removed = 0;
      const failed: { employeeNo: string; reason: string }[] = [];
      for (const p of list) {
        try {
          if (kind === 'extra' && !p.employeeId) {
            // Tizimda umuman yo'q raqam — bevosita shu terminaldan o'chiriladi
            await this.hik.deletePerson(t.devIndex, p.employeeNo);
            removed++;
          } else {
            const res = await this.hik.queueDevicePerson(
              t.devIndex,
              p.employeeNo,
            );
            if (res.queued) queued++;
            else
              failed.push({
                employeeNo: p.employeeNo,
                reason: res.reason ?? 'NOT_QUEUED',
              });
          }
        } catch (e) {
          failed.push({ employeeNo: p.employeeNo, reason: errText(e) });
        }
      }
      const ok = failed.length === 0;
      await this.log(
        t,
        a.userId,
        'REPAIR',
        ok,
        `${kind}: ${queued} navbatga, ${removed} o‘chirildi${failed.length ? `, ${failed.length} xato` : ''}`,
        { kind, queued, removed, failed: failed.slice(0, 50) },
      );
      return { kind, total: list.length, queued, removed, failed };
    });
  }

  // ── Uzilish davridagi o'tishlarni yuklash ───────────────────────────

  private async searchEvents(
    devIndex: string,
    from: Date,
    to: Date,
  ): Promise<AcsEventInfo[]> {
    const out: AcsEventInfo[] = [];
    const searchID = crypto.randomUUID();
    let position = 0;
    for (let page = 0; page < 300; page++) {
      const res = await this.hik.isapi<any>(
        'POST',
        '/ISAPI/AccessControl/AcsEvent',
        devIndex,
        {
          json: {
            AcsEventCond: {
              searchID,
              searchResultPosition: position,
              maxResults: 30,
              major: 5,
              minor: 0,
              startTime: isapiTime(from),
              endTime: isapiTime(to),
            },
          },
        },
      );
      const ev = res?.AcsEvent;
      if (!ev) throw new Error('Terminal AcsEvent javobi noto‘g‘ri');
      const list: AcsEventInfo[] = Array.isArray(ev.InfoList)
        ? ev.InfoList
        : [];
      out.push(...list);
      if (ev.responseStatusStrg !== 'MORE' || list.length === 0) return out;
      position += list.length;
    }
    throw new Error('Terminal voqealari sahifalash chegarasidan oshdi');
  }

  async backfill(id: string, from: Date, to: Date, a: Actor) {
    const t = await this.terminal(id, a.hospitalScope);
    const now = Date.now();
    const start = new Date(
      Math.max(from.getTime(), now - BACKFILL_MAX_PAST_MS + 60_000),
    );
    const end = new Date(Math.min(to.getTime(), now));
    if (!(start < end))
      throw new BadRequestException('Vaqt oralig‘i noto‘g‘ri');
    return this.exclusive(t.id, async () => {
      let events: AcsEventInfo[];
      try {
        events = pickPassEvents(
          await this.searchEvents(t.devIndex, start, end),
        );
      } catch (e) {
        const message = errText(e);
        await this.log(t, a.userId, 'BACKFILL', false, message, {
          from: start.toISOString(),
          to: end.toISOString(),
        });
        throw new BadRequestException(message);
      }
      let imported = 0;
      let duplicate = 0;
      let skipped = 0;
      for (const e of events) {
        const employeeNo = String(e.employeeNoString).trim();
        const at = new Date(e.time!);
        const employee = await this.prisma.employee.findUnique({
          where: { employeeNo },
          select: { id: true },
        });
        if (!employee) {
          skipped++;
          continue;
        }
        // Webhook orqali allaqachon kelgan o'tish (±2 s) qayta yozilmaydi
        const seen = await this.prisma.attendanceEvent.findFirst({
          where: {
            employeeId: employee.id,
            rawTime: {
              gte: new Date(at.getTime() - 2000),
              lte: new Date(at.getTime() + 2000),
            },
          },
          select: { id: true },
        });
        if (seen) {
          duplicate++;
          continue;
        }
        try {
          await this.attendance.processHikvisionEvent({
            employeeNo,
            deviceId: t.devIndex,
            deviceName: t.name,
            eventTime: e.time,
            terminalEventType: mapHikvisionStatus(e.attendanceStatus),
            rawPayload: { source: 'backfill', ...e },
            backfill: true,
          });
          imported++;
        } catch (err) {
          skipped++;
          this.logger.warn(
            `Backfill: ${employeeNo} ${e.time} — ${errText(err)}`,
          );
        }
      }
      await this.prisma.hikTerminal.update({
        where: { id: t.id },
        data: { lastBackfillAt: new Date() },
      });
      const result = {
        from: start.toISOString(),
        to: end.toISOString(),
        found: events.length,
        imported,
        duplicate,
        skipped,
      };
      await this.log(
        t,
        a.userId,
        'BACKFILL',
        true,
        `${imported} ta o‘tish yuklandi, ${duplicate} tasi avval bor edi`,
        result,
      );
      return result;
    });
  }

  /**
   * Uzilish tugagach (cron.monitorTerminalConnectivity `backfillFrom`ni
   * qo'yadi) bir oz kutib, o'sha oraliqdagi o'tishlar avtomatik yuklanadi.
   */
  @Cron('*/2 * * * *')
  @CronLock('cron.terminalBackfill', 15 * 60_000)
  async runPendingBackfills() {
    const due = await this.prisma.hikTerminal.findMany({
      where: {
        isActive: true,
        backfillFrom: { not: null },
        backfillUntil: { lte: new Date(Date.now() - BACKFILL_SETTLE_MS) },
      },
    });
    for (const t of due) {
      // Atomik egallash: bir nechta backend nusxasi bitta oynani ikki marta ishlamaydi
      const claimed = await this.prisma.hikTerminal.updateMany({
        where: { id: t.id, backfillFrom: t.backfillFrom },
        data: { backfillFrom: null, backfillUntil: null },
      });
      if (!claimed.count) continue;
      try {
        await this.backfill(t.id, t.backfillFrom!, t.backfillUntil!, {
          userId: null,
          hospitalScope: null,
        });
      } catch (e) {
        this.logger.warn(
          `Avtomatik o‘tishlarni yuklash (${t.name}): ${errText(e)}`,
        );
      }
    }
  }

  // ── Jurnal ─────────────────────────────────────────────────────────

  async logs(id: string, a: Actor, limit = 50) {
    const t = await this.terminal(id, a.hospitalScope);
    return this.prisma.hikTerminalLog.findMany({
      where: { terminalId: t.id },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }
}
