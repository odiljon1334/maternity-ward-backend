/**
 * StaffPlusPRO — YAGONA narx hisoblash manbai (backend, single source of truth).
 *
 * Frontenddagi lib/pricing.ts bilan bir xil qoidalar (2026-09-20'da Odiljon
 * tomonidan tasdiqlangan). Ikkala repo mustaqil bo'lgani uchun mantiq
 * takrorlangan — o'zgartirishda IKKALASINI ham yangilash kerak.
 *
 * TARIX: loyihada bir vaqtning o'zida 4 xil, bir-biriga mos kelmaydigan
 * narx sxemasi ishlatilib kelingan (marketing matni, kalkulyatorlar,
 * to'lov/qarzdorlik hisobi — PRICE_PER_EMPLOYEE = 20_000, va Telegram bot
 * to'lov summasi — 12_000/xodim). Bu fayl endi hammasi uchun yagona manba.
 *
 * Amaldagi narx: pastdagi PRICING_V2_FROM izohiga qarang. Eski bosqichlar
 * (tarixiy oylar uchun, legacyPricing):
 *  - 1–14 xodim:    "Start" — FIKS oylik to'lov 599 000 so'm (chegirma,
 *                   asl narx 699 000 so'm).
 *  - 15–199 xodim:  "Biznes" — 15 000 so'm / xodim / oy.
 *  - 200–500 xodim: "Korporativ" — 12 000 so'm / xodim / oy.
 *  - 501+ xodim:    Kelishiladi (individual so'zlashuv, aniq narx yo'q).
 *
 * Yillik to'lov qoidasi: oylik narx × 10 (ya'ni 2 oy BEPUL).
 */

export type PlanSlug = 'start' | 'biznes' | 'korporativ';

export interface StaffPricing {
  plan: PlanSlug;
  planLabel: string;
  isFlat: boolean;
  negotiated: boolean;
  /** Faqat "start" bosqichida — so'm/oy, aks holda null */
  flatMonthly: number | null;
  /** Faqat "start" bosqichida — chegirmagacha bo'lgan asl narx, so'm/oy */
  flatMonthlyOriginal: number | null;
  /** "biznes"/"korporativ" bosqichlarida — so'm/xodim/oy, aks holda null */
  perEmployeeMonthly: number | null;
  /** "biznes"/"korporativ" bosqichlarida — so'm/xodim/yil (oylik × 10) */
  perEmployeeAnnual: number | null;
  /** Hisoblangan umumiy oylik to'lov (negotiated bo'lsa — null) */
  monthlyTotal: number | null;
  /** Hisoblangan umumiy yillik to'lov (negotiated bo'lsa — null) */
  annualTotal: number | null;
}

export const ANNUAL_MULTIPLIER = 10; // 12 oy narxi o'rniga 10 oy — 2 oy bepul

/** 501+ (kelishiladi) uchun ichki hisob-kitoblarda (masalan, qarzdorlik
 *  hisobida) ishlatiladigan zaxira stavka — Korporativ tarifining eng
 *  yuqori chegarasidagi narx bilan bir xil. Mijozga ko'rsatilmaydi. */
const NEGOTIATED_FALLBACK_PER_EMPLOYEE = 12_000;

/**
 * Yangi narx (2026-12, Odiljon): 1–50 xodim — 600 000 so'm/oy FIKS;
 * 51+ — kelishiladi (muassasaga panelda `customMonthlyPrice` yoziladi).
 * Shu oydan OLDINGI oylar eski narx bilan baholanadi — o'tmishda to'liq
 * to'langan oylar yangi narx sabab "qarz"ga aylanib qolmasin.
 */
export const PRICING_V2_FROM = /^\d{4}-\d{2}$/.test(
  process.env.PRICING_V2_FROM ?? '',
)
  ? (process.env.PRICING_V2_FROM as string)
  : '2026-12';
export const FLAT_MONTHLY_PRICE = 600_000;
export const FLAT_MAX_STAFF = 50;

export interface PricingOptions {
  /** "YYYY-MM" — shu oy uchun amaldagi narx (berilmasa — yangi narx) */
  period?: string | null;
  /** Muassasa bilan kelishilgan oylik narx (so'm), bo'lsa ustun turadi */
  customMonthly?: number | null;
}

function flat(
  plan: PlanSlug,
  label: string,
  monthly: number,
  original: number | null,
): StaffPricing {
  return {
    plan,
    planLabel: label,
    isFlat: true,
    negotiated: false,
    flatMonthly: monthly,
    flatMonthlyOriginal: original,
    perEmployeeMonthly: null,
    perEmployeeAnnual: null,
    monthlyTotal: monthly,
    annualTotal: monthly * ANNUAL_MULTIPLIER,
  };
}

const NEGOTIATED: StaffPricing = {
  plan: 'korporativ',
  planLabel: 'Korporativ',
  isFlat: false,
  negotiated: true,
  flatMonthly: null,
  flatMonthlyOriginal: null,
  perEmployeeMonthly: null,
  perEmployeeAnnual: null,
  monthlyTotal: null,
  annualTotal: null,
};

export function getStaffPricing(
  staffCount: number,
  opts: PricingOptions = {},
): StaffPricing {
  const n = Math.max(0, Math.floor(staffCount || 0));
  if (opts.period && opts.period < PRICING_V2_FROM) return legacyPricing(n);
  const custom = Number(opts.customMonthly);
  if (opts.customMonthly != null && Number.isFinite(custom) && custom > 0) {
    return flat('korporativ', 'Kelishilgan', Math.round(custom), null);
  }
  if (n <= FLAT_MAX_STAFF)
    return flat('start', 'Standart', FLAT_MONTHLY_PRICE, null);
  return { ...NEGOTIATED };
}

/** PRICING_V2_FROM (2026-12) gacha amalda bo'lgan narx (tarixiy oylarni baholash uchun) */
export function legacyPricing(n: number): StaffPricing {
  if (n <= 14) return flat('start', 'Start', 599_000, 699_000);
  const tier = (plan: PlanSlug, label: string, per: number): StaffPricing => ({
    plan,
    planLabel: label,
    isFlat: false,
    negotiated: false,
    flatMonthly: null,
    flatMonthlyOriginal: null,
    perEmployeeMonthly: per,
    perEmployeeAnnual: per * ANNUAL_MULTIPLIER,
    monthlyTotal: per * n,
    annualTotal: per * ANNUAL_MULTIPLIER * n,
  });
  if (n <= 199) return tier('biznes', 'Biznes', 15_000);
  if (n <= 500) return tier('korporativ', 'Korporativ', 12_000);
  return { ...NEGOTIATED };
}

/**
 * Ichki hisob-kitoblar (to'lov/qarzdorlik nazorati) uchun — HAR DOIM
 * raqam qaytaradi. Kelishilgan narx hali yozilmagan 51+ muassasa uchun
 * zaxira stavka bilan taxminiy summa (operator narxni panelda kiritadi).
 */
export function getMonthlyExpectedAmount(
  staffCount: number,
  opts: PricingOptions = {},
): number {
  const n = Math.max(0, Math.floor(staffCount || 0));
  // 0 faol xodim — sozlanayotgan muassasa, qarzdorlik hisoblanmaydi
  if (n === 0) return 0;
  const pricing = getStaffPricing(n, opts);
  if (pricing.monthlyTotal !== null) return pricing.monthlyTotal;
  return n * NEGOTIATED_FALLBACK_PER_EMPLOYEE;
}

export function formatSom(value: number): string {
  return new Intl.NumberFormat('uz-UZ')
    .format(Math.round(value))
    .replace(/,/g, ' ');
}
