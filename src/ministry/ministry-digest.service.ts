import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CronLock } from '../common/utils/cron-lock';
import { MinistryOverview, MinistryService } from './ministry.service';

/** Shu foizdan past davomatli muassasa uchun alohida ogohlantirish */
export const LOW_ATTENDANCE_PCT = 70;
/** Kam xodimli holatda (2 kishidan 1 tasi kelmadi = 50%) shovqin bo'lmasin */
export const MIN_DUE_FOR_ALERT = 5;

type Digest = {
  type: 'SYSTEM' | 'ALERT';
  title: string;
  message: string;
  metadata: Record<string, unknown>;
};

/** Umumiy ko'rinishdan vazirlik uchun kunlik xulosa + past davomat ogohlantirishlari */
export function buildMinistryDigest(o: MinistryOverview): Digest[] {
  const due = (h: MinistryOverview['hospitals'][0]) =>
    h.todayPresent + h.todayAbsent + h.todayIncomplete;
  const live = o.hospitals.filter(
    (h) => h.isActive && !h.isBlocked && due(h) > 0,
  );
  const worst = [...live]
    .sort((a, b) => a.attendanceRate - b.attendanceRate)
    .slice(0, 3)
    .map((h) => `${h.name} (${h.attendanceRate}%)`);

  const out: Digest[] = [
    {
      type: 'SYSTEM',
      title: `Kunlik davomat: ${o.attendanceRate}%`,
      message:
        `Keldi ${o.todayPresent} · Kelmadi ${o.todayAbsent} · Kutilmoqda ${o.todayWaiting} · Grafiksiz ${o.todayNoSchedule}.` +
        (worst.length ? ` Eng past: ${worst.join(', ')}.` : ''),
      metadata: { kind: 'ministry-digest' },
    },
  ];
  for (const h of live) {
    if (due(h) < MIN_DUE_FOR_ALERT || h.attendanceRate >= LOW_ATTENDANCE_PCT)
      continue;
    out.push({
      type: 'ALERT',
      title: `Past davomat: ${h.name}`,
      message: `Davomat ${h.attendanceRate}% — smenasi boshlangan ${due(h)} xodimdan ${h.todayAbsent} tasi kelmadi.`,
      metadata: { kind: 'ministry-alert', hospitalId: h.id },
    });
  }
  return out;
}

@Injectable()
export class MinistryDigestService {
  private readonly logger = new Logger(MinistryDigestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ministry: MinistryService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Har kuni 10:00 — ertalabki smenalar boshlanib, kechikish vaqti o'tgach */
  @Cron('0 10 * * *', { timeZone: 'Asia/Tashkent' })
  @CronLock('ministry.dailyDigest', 10 * 60_000)
  async sendDailyDigest() {
    const users = await this.prisma.user.findMany({
      where: { role: 'MINISTRY', status: 'ACTIVE' },
      select: { id: true },
    });
    if (!users.length) return 0;
    const items = buildMinistryDigest(await this.ministry.getOverview());
    for (const d of items)
      await this.notifications.createForUsers(
        users.map((u) => u.id),
        d,
      );
    this.logger.log(
      `Vazirlik xulosasi: ${items.length} ta xabar, ${users.length} ta foydalanuvchi`,
    );
    return items.length;
  }
}
