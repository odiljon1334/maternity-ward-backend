import {
  FLAT_MONTHLY_PRICE,
  getMonthlyExpectedAmount,
  getStaffPricing,
  PRICING_V2_FROM,
} from './pricing.util';
import { buildCoverage, isPeriodCovered } from '../../payments/billing.util';

describe('pricing.util — 2027 narxi', () => {
  const NEW = PRICING_V2_FROM;
  const OLD = '2026-11';

  it("1–50 xodim: 600 000 so'm FIKS", () => {
    for (const n of [1, 14, 30, 50]) {
      const p = getStaffPricing(n, { period: NEW });
      expect(p.negotiated).toBe(false);
      expect(p.monthlyTotal).toBe(FLAT_MONTHLY_PRICE);
    }
  });

  it('51+ xodim: kelishilgan narx yozilmagan bo\'lsa — negotiated', () => {
    expect(getStaffPricing(51, { period: NEW }).negotiated).toBe(true);
    // ichki hisob uchun zaxira summa baribir raqam
    expect(getMonthlyExpectedAmount(80, { period: NEW })).toBe(80 * 12_000);
  });

  it('kelishilgan narx har qanday xodim sonida ustun turadi', () => {
    const p = getStaffPricing(120, { period: NEW, customMonthly: 1_500_000 });
    expect(p.negotiated).toBe(false);
    expect(p.monthlyTotal).toBe(1_500_000);
    expect(getMonthlyExpectedAmount(120, { customMonthly: 1_500_000 })).toBe(
      1_500_000,
    );
  });

  it('eski oylar eski narx bilan baholanadi (kelishilgan narx ham ta\'sir qilmaydi)', () => {
    expect(getStaffPricing(10, { period: OLD }).monthlyTotal).toBe(599_000);
    expect(getStaffPricing(30, { period: OLD }).monthlyTotal).toBe(450_000);
    expect(
      getMonthlyExpectedAmount(30, { period: OLD, customMonthly: 2_000_000 }),
    ).toBe(450_000);
  });

  it("eski narxda to'liq to'langan oy yangi narx sabab qarzga aylanmaydi", () => {
    const cov = buildCoverage([
      { period: OLD, months: 1, amount: 450_000, paidAt: new Date('2026-11-05'), employeeCount: 30, invoiceId: null },
    ] as any);
    // yangi narx (600k) bilan solishtirilsa ham snapshot (450k) yetarli
    expect(isPeriodCovered(FLAT_MONTHLY_PRICE, cov.get(OLD))).toBe(true);
  });

  it("kelishilgan narxli muassasada kam to'lov oyni qoplamaydi", () => {
    const cov = buildCoverage(
      [{ period: NEW, months: 1, amount: 500_000, paidAt: new Date(), employeeCount: 120, invoiceId: null }] as any,
      1_500_000,
    );
    expect(isPeriodCovered(1_500_000, cov.get(NEW))).toBe(false);
  });
});
