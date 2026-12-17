import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as webpush from 'web-push';
import { NotificationType, UserRole } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import {
  isApiLocale,
  translateText,
  type ApiLocale,
} from '../common/i18n/translate-error';

export interface PushPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  url?: string; // URL to open on click
  tag?: string; // Replaces existing notification with same tag
  data?: Record<string, any>;
}

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly configured: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const email = process.env.VAPID_EMAIL || 'mailto:admin@maternity-ward.uz';

    if (publicKey && privateKey) {
      webpush.setVapidDetails(email, publicKey, privateKey);
      this.configured = true;
    } else {
      this.logger.warn(
        'VAPID keys not configured — push notifications disabled',
      );
      this.configured = false;
    }
  }

  // ── Save subscription ──────────────────────────────────────────────
  async subscribe(
    userId: string,
    sub: {
      endpoint: string;
      keys: { p256dh: string; auth: string };
      userAgent?: string;
    },
    locale: ApiLocale = 'uz',
  ) {
    return this.prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      update: {
        userId,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        userAgent: sub.userAgent,
        locale,
      },
      create: {
        userId,
        endpoint: sub.endpoint,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        userAgent: sub.userAgent,
        locale,
      },
    });
  }

  // ── Remove subscription ────────────────────────────────────────────
  async unsubscribe(userId: string, endpoint: string) {
    const sub = await this.prisma.pushSubscription.findUnique({
      where: { endpoint },
    });
    if (!sub || sub.userId !== userId)
      throw new NotFoundException('Obuna topilmadi');
    return this.prisma.pushSubscription.delete({ where: { endpoint } });
  }

  // ── Send to specific user ──────────────────────────────────────────
  async sendToUser(userId: string, payload: PushPayload) {
    if (!this.configured) return;

    const subs = await this.prisma.pushSubscription.findMany({
      where: { userId },
    });

    if (subs.length === 0) {
      this.logger.warn(`No push subscriptions for user: ${userId}`);
      return;
    }

    await Promise.allSettled(subs.map((s) => this.sendOne(s, payload)));
  }

  // ── Send to all users of a hospital, returns matched userIds ──────
  async sendToHospital(
    hospitalId: string,
    payload: PushPayload,
    roles?: string[],
  ): Promise<string[]> {
    const users = await this.prisma.user.findMany({
      where: roles?.length
        ? {
            role: { in: roles as UserRole[] },
            OR: [{ hospitalId }, { role: UserRole.SUPER_ADMIN }],
          }
        : { hospitalId },
      include: { pushSubscriptions: true },
    });

    if (this.configured) {
      const allSubs = users.flatMap((u) => u.pushSubscriptions);
      if (allSubs.length === 0) {
        this.logger.warn(`No push subscriptions for hospital: ${hospitalId}`);
      } else {
        await Promise.allSettled(allSubs.map((s) => this.sendOne(s, payload)));
      }
    }

    return users.map((u) => u.id);
  }

  // ── Send to all users (SUPER_ADMIN broadcast) ─────────────────────
  async sendToAll(payload: PushPayload) {
    if (!this.configured) return;

    const subs = await this.prisma.pushSubscription.findMany();
    await Promise.allSettled(subs.map((s) => this.sendOne(s, payload)));
  }

  // ── Internal: send one notification ───────────────────────────────
  private async sendOne(
    sub: {
      endpoint: string;
      p256dh: string;
      auth: string;
      locale?: string | null;
    },
    payload: PushPayload,
  ) {
    // Matn qurilma tilida (katalogda yo'q matn — o'zbekcha qoladi)
    const locale = isApiLocale(sub.locale) ? sub.locale : 'uz';
    try {
      const result = await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        JSON.stringify({
          title: translateText(payload.title, locale),
          body: translateText(payload.body, locale),
          icon: payload.icon ?? '/icons/icon-192x192.png',
          badge: payload.badge ?? '/icons/badge-96x96.png',
          url: payload.url ?? '/dashboard',
          tag: payload.tag,
          data: payload.data,
        }),
        { TTL: 60 * 60 * 24 },
      );
      this.logger.log(`Push sent successfully: ${result.statusCode}`);
    } catch (err: any) {
      this.logger.error(`Push failed: ${err?.statusCode} — ${err?.body}`);
      if (err?.statusCode === 410 || err?.statusCode === 404) {
        await this.prisma.pushSubscription
          .delete({ where: { endpoint: sub.endpoint } })
          .catch(() => null);
      }
    }
  }

  // ── Convenience methods for common events ─────────────────────────
  // Har biri: (1) push yuboradi (agar VAPID sozlangan bo'lsa),
  // (2) Notification jadvaliga yozadi (doim, push holatidan qat'i nazar —
  //     shunda bell icon push o'chiq bo'lsa ham tarixni ko'rsatadi).

  /** Ta'til so'rovi yaratilganda direktorni xabardor qilish */
  async notifyLeaveCreated(
    hospitalId: string,
    employeeName: string,
    leaveType: string,
    leaveId: string,
  ) {
    const LEAVE_LABELS: Record<string, string> = {
      VACATION: "Ta'til",
      SICK: 'Kasal',
      PERSONAL: 'Shaxsiy',
      MATERNITY: "Tuğruq ta'tili",
      UNPAID: "Haqsiz ta'til",
    };
    const title = "Yangi ta'til so'rovi 📋";
    const body = `${employeeName} — ${LEAVE_LABELS[leaveType] ?? leaveType} so'rov yubordi`;
    const url = `/dashboard/leaves?highlight=${leaveId}`;

    const recipientIds = await this.sendToHospital(
      hospitalId,
      { title, body, url, tag: 'leave-new' },
      ['DIRECTOR', 'ADMIN', 'SUPER_ADMIN'],
    );

    await this.notifications
      .createForUsers(recipientIds, {
        type: NotificationType.ALERT,
        title,
        message: body,
        metadata: { kind: 'leave-new', hospitalId, leaveId },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );
  }

  /** Ta'til tasdiqlanganda/rad etilganda/qaytarilganda xodimni xabardor qilish */
  async notifyLeaveReviewed(
    userId: string,
    decision: 'APPROVED' | 'REJECTED' | 'REVOKED',
    leaveType: string,
    leaveId: string,
  ) {
    const LEAVE_LABELS: Record<string, string> = {
      VACATION: "Ta'til",
      SICK: 'Kasal',
      PERSONAL: 'Shaxsiy',
      MATERNITY: "Tuğruq ta'tili",
      UNPAID: "Haqsiz ta'til",
    };
    const label = LEAVE_LABELS[leaveType] ?? leaveType;
    const title =
      decision === 'APPROVED'
        ? "Ta'til tasdiqlandi ✅"
        : decision === 'REVOKED'
          ? "Ta'til bekor qilindi ⚠️"
          : "Ta'til rad etildi ❌";
    const body =
      decision === 'APPROVED'
        ? `${label} so'rovingiz tasdiqlandi`
        : decision === 'REVOKED'
          ? `${label} so'rovingiz bekor qilindi. Grafigingizni tekshiring`
          : `${label} so'rovingiz rad etildi`;
    const url = `/dashboard/my-leaves?highlight=${leaveId}`;

    await this.sendToUser(userId, {
      title,
      body,
      url,
      tag: 'leave-reviewed',
    });

    await this.notifications
      .create({
        type: NotificationType.ALERT,
        title,
        message: body,
        userId,
        metadata: { kind: 'leave-reviewed', decision, leaveId },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );
  }

  /** Maosh tasdiqlanganda xodimni xabardor qilish */
  async notifyPayrollApproved(
    userId: string,
    month: number,
    year: number,
    netSalary: number,
  ) {
    const MONTHS = [
      '',
      'Yanvar',
      'Fevral',
      'Mart',
      'Aprel',
      'May',
      'Iyun',
      'Iyul',
      'Avgust',
      'Sentyabr',
      'Oktyabr',
      'Noyabr',
      'Dekabr',
    ];
    const title = 'Maosh tasdiqlandi 💰';
    const body = `${MONTHS[month]} ${year} — ${Math.round(netSalary).toLocaleString('ru-RU')} so'm`;

    await this.sendToUser(userId, {
      title,
      body,
      url: '/dashboard/my-payroll',
      tag: `payroll-${month}-${year}`,
    });

    await this.notifications
      .create({
        type: NotificationType.PAYMENT,
        title,
        message: body,
        userId,
        metadata: { kind: 'payroll', month, year },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );
  }

  /** Rahbar xodimning grafigini o'zgartirganda */
  async notifyScheduleChanged(userId: string, body: string, tag: string) {
    const title = "Grafigingiz o'zgardi 📅";
    await this.sendToUser(userId, {
      title,
      body,
      url: '/dashboard/my-schedule',
      tag: `schedule-${tag}`,
    });
    await this.notifications
      .create({
        type: NotificationType.ALERT,
        title,
        message: body,
        userId,
        metadata: { kind: 'schedule-changed' },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );
  }

  /** Bugungi check-in eslatmasi (kun boshida) */
  async notifyCheckinReminder(hospitalId: string) {
    const title = 'Bugungi ish kuni boshlandi 🏥';
    const body = 'Iltimos, check-in qilishni unutmang';

    const recipientIds = await this.sendToHospital(
      hospitalId,
      { title, body, url: '/dashboard/my-checkin', tag: 'checkin-reminder' },
      ['EMPLOYEE'],
    );

    await this.notifications
      .createForUsers(recipientIds, {
        type: NotificationType.ALERT,
        title,
        message: body,
        metadata: { kind: 'checkin-reminder', hospitalId },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );
  }

  /** Ish vaqti tugagan, lekin check-out qilinmagan xodimga eslatma */
  /** Xodim ish vaqtida geofence (ruxsat etilgan hudud)dan tashqariga chiqsa —
   *  directorga real-time xabar. `lastAlertCooldownMin` ichida bir marta
   *  yuboriladi (spam bo'lmasligi uchun). */
  async notifyGeofenceViolation(
    hospitalId: string,
    employeeId: string,
    employeeName: string,
    distanceMeters: number,
  ): Promise<boolean> {
    const COOLDOWN_MIN = 20;
    const recent = await this.prisma.notification.findFirst({
      where: {
        type: NotificationType.GEOFENCE_ALERT,
        metadata: { path: ['employeeId'], equals: employeeId },
        createdAt: { gte: new Date(Date.now() - COOLDOWN_MIN * 60_000) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (recent) return false; // so'nggi COOLDOWN_MIN daqiqada allaqachon ogohlantirilgan

    const title = 'Xodim ish joyini tark etdi ⚠️';
    const body = `${employeeName} ish joyidan ${Math.round(distanceMeters)}m uzoqlashdi`;
    const url = '/dashboard/live-map';

    const recipientIds = await this.sendToHospital(
      hospitalId,
      { title, body, url, tag: `geofence-${employeeId}` },
      ['DIRECTOR', 'ADMIN', 'SUPER_ADMIN'],
    );

    await this.notifications
      .createForUsers(recipientIds, {
        type: NotificationType.GEOFENCE_ALERT,
        title,
        message: body,
        metadata: { kind: 'geofence-alert', hospitalId, employeeId },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );

    return true;
  }

  /**
   * Xodim telefonida soxta joylashuv (Fake GPS / mock provider) aniqlandi.
   * Mobil ilova Android'ning `isFromMockProvider` belgisini yuboradi. Bir
   * xodim uchun soatiga bir martadan ko'p ogohlantirilmaydi — kuzatuv har
   * daqiqada nuqta yuboradi.
   */
  async notifyMockLocation(
    hospitalId: string,
    employeeId: string,
    employeeName: string,
    context: 'CHECK_IN' | 'CHECK_OUT' | 'TRACKING',
  ): Promise<boolean> {
    const COOLDOWN_MIN = 60;
    const recent = await this.prisma.notification.findFirst({
      where: {
        type: NotificationType.ALERT,
        createdAt: { gte: new Date(Date.now() - COOLDOWN_MIN * 60_000) },
        AND: [
          { metadata: { path: ['kind'], equals: 'mock-location' } },
          { metadata: { path: ['employeeId'], equals: employeeId } },
        ],
      },
      select: { id: true },
    });
    if (recent) return false;

    const where =
      context === 'CHECK_IN'
        ? 'kelishni belgilashda'
        : context === 'CHECK_OUT'
          ? 'ketishni belgilashda'
          : 'ish vaqtida';
    const title = 'Soxta joylashuv aniqlandi 🚩';
    const body = `${employeeName} ${where} soxta GPS ilovasidan foydalandi`;

    const recipientIds = await this.sendToHospital(
      hospitalId,
      { title, body, url: '/dashboard/live-map', tag: `mock-${employeeId}` },
      ['DIRECTOR', 'ADMIN', 'SUPER_ADMIN'],
    );

    await this.notifications
      .createForUsers(recipientIds, {
        type: NotificationType.ALERT,
        title,
        message: body,
        metadata: { kind: 'mock-location', hospitalId, employeeId, context },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );

    return true;
  }

  async notifyCheckoutReminder(userId: string, recordId: string) {
    const title = 'Check-out eslatmasi ⏰';
    const body = 'Ish vaqtingiz tugadi. Iltimos, check-out qilishni unutmang!';

    await this.sendToUser(userId, {
      title,
      body,
      url: '/dashboard/my-checkin',
      tag: `checkout-reminder-${recordId}`,
    });

    await this.notifications
      .create({
        type: NotificationType.ALERT,
        title,
        message: body,
        userId,
        metadata: { kind: 'checkout-reminder', recordId },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );
  }

  async notifyMissedCheckout(
    hospitalId: string,
    employeeId: string,
    employeeName: string,
    recordId: string,
    expectedCheckOut: Date,
  ) {
    const time = expectedCheckOut.toLocaleTimeString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: process.env.TIMEZONE || 'Asia/Tashkent',
    });
    const title = 'Check-out qilinmadi ⚠️';
    const body = `${employeeName} bugun check-out qilmadi. Davomat grafik bo‘yicha ${time} da avtomatik yakunlandi.`;
    const url = `/dashboard/attendance?highlight=${recordId}`;

    const recipientIds = await this.sendToHospital(
      hospitalId,
      { title, body, url, tag: `missed-checkout-${recordId}` },
      ['DIRECTOR'],
    );

    await this.notifications
      .createForUsers(recipientIds, {
        type: NotificationType.ALERT,
        title,
        message: body,
        metadata: {
          kind: 'missed-checkout',
          hospitalId,
          employeeId,
          recordId,
          expectedCheckOut: expectedCheckOut.toISOString(),
        },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );
  }

  async notifyTerminalConnectivity(
    hospitalId: string,
    terminalId: string,
    terminalName: string,
    isOnline: boolean,
  ) {
    const title = isOnline
      ? 'Terminal aloqasi tiklandi ✅'
      : 'Terminal bilan aloqa uzildi ⚠️';
    const body = isOnline
      ? `${terminalName} yana online holatga qaytdi`
      : `${terminalName} bir necha daqiqadan beri offline`;
    const url = '/dashboard/settings';

    const recipientIds = await this.sendToHospital(
      hospitalId,
      {
        title,
        body,
        url,
        tag: `terminal-connectivity-${terminalId}`,
      },
      ['DIRECTOR', 'ADMIN', 'SUPER_ADMIN'],
    );

    await this.notifications
      .createForUsers(recipientIds, {
        type: NotificationType.ALERT,
        title,
        message: body,
        metadata: {
          kind: 'terminal-connectivity',
          hospitalId,
          terminalId,
          isOnline,
        },
      })
      .catch((e) =>
        this.logger.warn(`Notification persist failed: ${e?.message ?? e}`),
      );
  }
}
