import { bt } from './i18n';
/**
 * Xodimga shaxsiy Telegram xabarlari (eslatma, kelish/ketish).
 *
 * Har bir xabarning bir nechta varianti bor — har kuni bir xil matn kelib,
 * "robot" taassurotini bermasligi uchun. Variant kun raqami bo'yicha
 * tanlanadi (tasodifiy emas) — test va takroriy yuborishda barqaror.
 */

export const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** "Karimova Dilnoza Akmalovna" → "Dilnoza" (murojaatda ism ishlatiladi) */
export function firstNameOf(fullName?: string | null): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  return parts[1] ?? parts[0] ?? '';
}

export function durationUz(totalMin: number): string {
  const m = Math.max(0, Math.round(totalMin));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} daq`;
  return r ? bt('e.1', { h, r }) : `${h} soat`;
}

function pick<T>(variants: T[], seed: number): T {
  return variants[Math.abs(seed) % variants.length];
}

/** Toshkent bo'yicha yil kuni (variant tanlash uchun) */
export function daySeed(d = new Date()): number {
  return Math.floor((d.getTime() + 5 * 3600_000) / 86_400_000);
}

function greetingFor(hhmm: string): string {
  const h = Number(hhmm.split(':')[0]);
  if (h >= 5 && h < 11) return bt('e.2');
  if (h >= 11 && h < 17) return bt('e.3');
  if (h >= 17 && h < 22) return bt('e.4');
  return bt('e.5');
}

export type ReminderInput = {
  fullName?: string | null;
  start: string; // "08:00"
  shiftName?: string | null;
  minutesLeft: number;
  seed?: number;
};

export function checkinReminderText(i: ReminderInput): string {
  const name = esc(firstNameOf(i.fullName) || 'hurmatli xodim');
  const shift = i.shiftName ? ` (${esc(i.shiftName)})` : '';
  const left =
    i.minutesLeft > 1 ? bt('e.6', { minutesLeft: i.minutesLeft }) : '';
  const seed = i.seed ?? daySeed();
  return pick(
    [
      bt('e.7', {
        v1: greetingFor(i.start),
        name,
        start: i.start,
        shift,
        left,
      }),
      bt('e.8', { name, start: i.start, shift, left }),
      bt('e.9', {
        start: i.start,
        shift,
        left,
        v1: greetingFor(i.start),
        name,
      }),
    ],
    seed,
  );
}

export type CheckInInput = {
  fullName?: string | null;
  time: string;
  lateMinutes?: number | null;
  place?: string | null;
  night?: boolean;
  seed?: number;
};

export function checkedInText(i: CheckInInput): string {
  const name = esc(firstNameOf(i.fullName) || '');
  const hi = name ? `, ${name}` : '';
  const place = i.place ? `\n📍 ${esc(i.place)}` : '';
  const seed = i.seed ?? daySeed();
  if (i.lateMinutes && i.lateMinutes > 0) {
    return (
      bt('e.10', { time: i.time, place }) +
      bt('e.11', { lateMinutes: i.lateMinutes }) +
      (i.night ? bt('e.12', { hi }) : bt('e.13', { hi }))
    );
  }
  if (i.night) {
    return bt('e.14', { time: i.time, place, hi });
  }
  return pick(
    [
      bt('e.15', { time: i.time, place, hi }),
      bt('e.16', { time: i.time, hi, place }),
      bt('e.17', { time: i.time, place }),
    ],
    seed,
  );
}

export type CheckOutInput = {
  fullName?: string | null;
  time: string;
  workedMin?: number | null;
  earlyLeaveMin?: number | null;
  overtimeMin?: number | null;
  seed?: number;
};

export function checkedOutText(i: CheckOutInput): string {
  const name = esc(firstNameOf(i.fullName) || '');
  const hi = name ? `, ${name}` : '';
  const worked =
    i.workedMin && i.workedMin > 0 ? durationUz(i.workedMin) : null;
  const extra =
    (i.earlyLeaveMin && i.earlyLeaveMin > 0
      ? bt('e.18', { earlyLeaveMin: i.earlyLeaveMin })
      : '') +
    (i.overtimeMin && i.overtimeMin > 0
      ? bt('e.19', { v1: durationUz(i.overtimeMin) })
      : '');
  const seed = i.seed ?? daySeed();
  const workedLine = worked ? bt('e.20', { worked }) : '';
  return pick(
    [
      bt('e.21', { time: i.time, workedLine, extra, hi }),
      bt('e.22', { time: i.time, workedLine, extra, hi }),
      bt('e.23', { time: i.time, workedLine, extra, hi }),
    ],
    seed,
  );
}

export function checkoutDueText(i: {
  fullName?: string | null;
  end: string;
}): string {
  const name = esc(firstNameOf(i.fullName) || '');
  return (
    (name
      ? bt('e.x.endedNamed', { name, end: i.end })
      : bt('e.x.ended', { end: i.end })) + bt('e.24')
  );
}

export function linkedText(
  links: { fullName: string; hospitalName: string }[],
): string {
  const name = esc(firstNameOf(links[0]?.fullName) || links[0]?.fullName || '');
  const places = links.map((l) => `🏥 ${esc(l.hospitalName)}`).join('\n');
  return (
    (name ? bt('e.x.linkedNamed', { name }) : bt('e.x.linked')) +
    `${places}\n\n` +
    bt('e.25') +
    bt('e.26') +
    bt('e.27') +
    bt('e.28')
  );
}
