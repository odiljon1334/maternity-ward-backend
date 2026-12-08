/**
 * Terminal boshqaruvi uchun sof funksiyalar (tarmoqsiz — testlash oson).
 * Qurilma bilan ishlash naqshlari school-erp-saas loyihasidagi haqiqiy
 * DS-K1T671MF sinovlaridan olingan.
 */

/** Toshkent — doimiy UTC+5, yozgi vaqt yo'q */
const TZ_OFFSET_MIN = 300;
const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * `PUT /ISAPI/System/time` tanasi. Faqat XML qabul qilinadi (JSON —
 * `badXmlFormat`), `localTime` millisekundsiz bo'lishi shart, `timeZone`
 * POSIX uslubida — ishora TESKARI: UTC+5 → `CST-5:00:00`.
 */
export function buildTimeXml(now: Date): string {
  const local = new Date(now.getTime() + TZ_OFFSET_MIN * 60_000)
    .toISOString()
    .replace(/\.\d{3}Z$/, '');
  return (
    '<?xml version="1.0" encoding="UTF-8"?><Time><timeMode>manual</timeMode>' +
    `<localTime>${local}+05:00</localTime><timeZone>CST-5:00:00</timeZone></Time>`
  );
}

/** `GET /ISAPI/System/time` javobidan (JSON yoki XML) terminal vaqtini o'qiydi */
export function parseDeviceTime(body: unknown): Date | null {
  const raw =
    typeof body === 'string'
      ? /<localTime>([^<]+)<\/localTime>/i.exec(body)?.[1]
      : (body as any)?.Time?.localTime;
  if (!raw) return null;
  const s = String(raw).trim();
  // Mintaqasiz vaqt terminal sozlamasi bo'yicha Toshkent deb olinadi
  const withTz = /[Z]$|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}+05:00`;
  const d = new Date(withTz);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** `GET /ISAPI/System/deviceInfo` javobidan model/seriya/proshivka */
export function parseDeviceInfo(body: unknown) {
  const json =
    typeof body === 'object' && body ? (body as any).DeviceInfo : null;
  const field = (name: string): string | null => {
    if (json?.[name] != null) return String(json[name]);
    if (typeof body === 'string')
      return (
        new RegExp(`<${name}>([^<]*)</${name}>`, 'i').exec(body)?.[1] ?? null
      );
    return null;
  };
  return {
    model: field('model'),
    serialNumber: field('serialNumber'),
    firmwareVersion: field('firmwareVersion'),
    deviceName: field('deviceName'),
  };
}

export type TerminalPerson = {
  employeeNo: string;
  name?: string;
  numOfFace?: number;
  doorRight?: string;
  RightPlan?: { planTemplateNo?: string | number }[];
};

export type ExpectedEmployee = {
  id: string;
  employeeNo: string;
  fullName: string;
  hasPhoto: boolean;
};

export type CompareIssue = {
  employeeNo: string;
  name: string;
  employeeId: string | null;
};

export type CompareResult = {
  onTerminal: number;
  expected: number;
  /** Terminalda bor, lekin eshik huquqi/jadvali yo'q — yuz tanilsa ham o'tkazilmaydi */
  rights: CompareIssue[];
  /** Tizimda faol, terminalda yo'q (rasmi bor — yuborsa bo'ladi) */
  missing: CompareIssue[];
  /** Tizimda faol, terminalda yo'q, lekin profil rasmi yo'q — avval rasm kerak */
  missingNoPhoto: CompareIssue[];
  /** Terminalda bor, yuz rasmi yo'q */
  noface: CompareIssue[];
  /** Terminalda bor, tizimda faol xodim emas (bo'shagan yoki begona) */
  extra: CompareIssue[];
};

export function hasDoorRights(p: TerminalPerson): boolean {
  return (
    !!String(p.doorRight ?? '').trim() &&
    Array.isArray(p.RightPlan) &&
    p.RightPlan.some((r) => String(r?.planTemplateNo ?? '').trim() !== '')
  );
}

/** Terminal ro'yxatini tizimdagi faol xodimlar bilan solishtiradi */
export function comparePersons(
  terminal: TerminalPerson[],
  expected: ExpectedEmployee[],
  known: Map<string, string> = new Map(),
): CompareResult {
  const exp = new Map(expected.map((e) => [e.employeeNo, e]));
  const onTerm = new Map(terminal.map((p) => [String(p.employeeNo), p]));
  const r: CompareResult = {
    onTerminal: onTerm.size,
    expected: exp.size,
    rights: [],
    missing: [],
    missingNoPhoto: [],
    noface: [],
    extra: [],
  };
  for (const [no, p] of onTerm) {
    const e = exp.get(no);
    if (!e) {
      r.extra.push({
        employeeNo: no,
        name: p.name ?? '',
        employeeId: known.get(no) ?? null,
      });
      continue;
    }
    const issue = { employeeNo: no, name: e.fullName, employeeId: e.id };
    if (!hasDoorRights(p)) r.rights.push(issue);
    if (Number(p.numOfFace ?? 0) < 1) r.noface.push(issue);
  }
  for (const [no, e] of exp) {
    if (onTerm.has(no)) continue;
    (e.hasPhoto ? r.missing : r.missingNoPhoto).push({
      employeeNo: no,
      name: e.fullName,
      employeeId: e.id,
    });
  }
  return r;
}

/**
 * Yuz/karta/barmoq izi bilan MUVAFFAQIYATLI o'tish (major 5 — kirish nazorati).
 * Rad etilgan urinishlarda xodim raqami bo'lsa ham davomat yozilmaydi.
 */
const PASS_MINORS = new Set([1, 38, 54, 57, 60, 63, 66, 75, 77]);

export type AcsEventInfo = {
  major?: number;
  minor?: number;
  time?: string;
  employeeNoString?: string;
  name?: string;
  attendanceStatus?: string;
  serialNo?: number;
};

export function pickPassEvents(list: AcsEventInfo[]): AcsEventInfo[] {
  return list
    .filter(
      (e) =>
        Number(e.major) === 5 &&
        PASS_MINORS.has(Number(e.minor)) &&
        String(e.employeeNoString ?? '').trim() !== '' &&
        !!e.time,
    )
    .sort((a, b) => new Date(a.time!).getTime() - new Date(b.time!).getTime());
}

/** ISAPI `AcsEventCond` vaqt formati: `2026-12-08T08:00:00+05:00` */
export function isapiTime(d: Date): string {
  const l = new Date(d.getTime() + TZ_OFFSET_MIN * 60_000);
  return (
    `${l.getUTCFullYear()}-${pad2(l.getUTCMonth() + 1)}-${pad2(l.getUTCDate())}T` +
    `${pad2(l.getUTCHours())}:${pad2(l.getUTCMinutes())}:${pad2(l.getUTCSeconds())}+05:00`
  );
}
