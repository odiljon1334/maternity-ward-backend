import { Injectable, Logger } from '@nestjs/common';
import { Prisma, PaymentType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getStaffPricing, StaffPricing } from '../common/utils/pricing.util';
import { clearHospitalBlockCache } from '../common/utils/payment.util';
import { PaymentsService, toCustom } from './payments.service';
import {
  addPeriods,
  coverageLabel,
  monthsForType,
  periodEnd,
} from './billing.util';

/**
 * Telegram Payments orqali obuna to'lovi (FAZA 6 · 2-paket).
 *
 * Oqim:
 *  1. createInvoice — summa va qoplanadigan oylar serverda hisoblanib,
 *     `SubscriptionInvoice` (OPEN, 24 soat) yoziladi. Telegram'ga payload
 *     sifatida faqat `inv:<id>` ketadi.
 *  2. validatePreCheckout — Telegram "to'lashdan oldin" so'raydi: invoys
 *     mavjud, OPEN, muddati o'tmagan, valyuta UZS, summa aynan mos, shu oylar
 *     boshqa to'lov bilan yopilmagan bo'lsagina tasdiqlanadi.
 *  3. recordSuccessfulPayment — idempotent: bir charge id ikki marta kelsa
 *     ikkinchi yozuv yaratilmaydi (UNIQUE + tranzaksiya). Shifoxona bo'yicha
 *     qulf ostida qoplama qayta hisoblanadi: ikki kishi bir vaqtda to'lasa,
 *     ikkinchi to'lov keyingi bo'sh oylarga o'tadi (pul bekor ketmaydi).
 *
 * ⚠️ Telegram summani valyutaning ENG KICHIK birligida kutadi. UZS uchun
 * `exp = 2` (Telegram currencies.json) — ya'ni 1 so'm = 100 birlik. Ilgari
 * summa so'mda yuborilardi va to'lov 100 barobar arzon chiqardi (yoki
 * minimal summadan past bo'lib rad etilardi).
 */
export const UZS_MINOR_UNITS = 100;
export const INVOICE_TTL_MS = 24 * 60 * 60 * 1000;
const PAYLOAD_PREFIX = 'inv:';

export type InvoiceResult =
  | {
      ok: true;
      invoiceId: string;
      payload: string;
      amountSom: number;
      amountMinor: number;
      months: number;
      startPeriod: string;
      coverage: string;
      employeeCount: number;
      pricing: StaffPricing;
    }
  | { ok: false; reason: 'NEGOTIATED' | 'HOSPITAL_NOT_FOUND' | 'NO_EMPLOYEES' };

export interface PreCheckoutInput {
  payload: string;
  currency: string;
  totalAmount: number;
}

/** `reason` — bot matnni chat tilida yasashi uchun; `message` — o'zbekcha (log/eski mijozlar) */
export type PreCheckoutResult =
  | { ok: true }
  | {
      ok: false;
      message: string;
      reason: 'STALE' | 'INACTIVE' | 'PAID';
      startPeriod?: string;
      months?: number;
    };

export interface SuccessfulPaymentInput {
  payload: string;
  currency: string;
  totalAmount: number;
  telegramChargeId: string;
  providerChargeId?: string | null;
  chatId: string;
  payerName: string;
}

export type SuccessfulPaymentResult =
  | {
      status: 'RECORDED' | 'DUPLICATE';
      hospitalName: string;
      amountSom: number;
      months: number;
      coverage: string;
      /** qoplama boshlanadigan oy ("2026-09") — bot oy nomini chat tilida yozadi */
      period: string | null;
      validUntil: Date | null;
      employeeCount: number | null;
    }
  | { status: 'UNKNOWN_INVOICE' };

/** [start, start+months) oylaridan birortasi allaqachon qoplanganmi */
function overlaps(covered: string[], start: string, months: number): boolean {
  const set = new Set(covered ?? []);
  for (let i = 0; i < months; i++) {
    if (set.has(addPeriods(start, i))) return true;
  }
  return false;
}

@Injectable()
export class SubscriptionBillingService {
  private readonly logger = new Logger(SubscriptionBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
  ) {}

  /** Obuna holati (bot "Obuna" bo'limi uchun) */
  getState(hospitalId: string, now: Date = new Date()) {
    return this.payments.getBillingState(hospitalId, now);
  }

  async createInvoice(
    hospitalId: string,
    chatId: string,
    type: 'MONTHLY' | 'ANNUAL',
    now: Date = new Date(),
  ): Promise<InvoiceResult> {
    const hospital = await this.prisma.hospital.findUnique({
      where: { id: hospitalId },
      select: { id: true, isActive: true, customMonthlyPrice: true },
    });
    if (!hospital || !hospital.isActive)
      return { ok: false, reason: 'HOSPITAL_NOT_FOUND' };

    const state = await this.payments.getBillingState(hospitalId, now);
    if (state.employeeCount <= 0) return { ok: false, reason: 'NO_EMPLOYEES' };
    const months = monthsForType(type);
    // Yangi to'lov doim amaldagi narxda — to'lanmagan eski oylar uchun ham
    // (to'langan oylar qoplamasi billing.util'da o'z oyi narxi bilan baholanadi)
    const pricing = getStaffPricing(state.employeeCount, {
      customMonthly: toCustom(hospital.customMonthlyPrice),
    });
    if (pricing.negotiated) return { ok: false, reason: 'NEGOTIATED' };

    const amountSom =
      type === 'MONTHLY' ? pricing.monthlyTotal! : pricing.annualTotal!;
    const startPeriod = months > 1 ? state.annualStart : state.nextPeriod;

    // Shu shifoxonaning barcha eski ochiq invoyslari yopiladi (boshqa chat
    // yoki boshqa direktornikini ham) — eski tugma bilan bir oy ikki marta
    // to'lanmasin; eskisi to'lov oynasida "eskirgan" deb rad etiladi.
    await this.prisma.subscriptionInvoice.updateMany({
      where: { hospitalId, status: 'OPEN' },
      data: { status: 'EXPIRED' },
    });

    const invoice = await this.prisma.subscriptionInvoice.create({
      data: {
        hospitalId,
        chatId,
        type: type as PaymentType,
        months,
        startPeriod,
        amount: amountSom,
        currency: 'UZS',
        employeeCount: state.employeeCount,
        expiresAt: new Date(now.getTime() + INVOICE_TTL_MS),
      },
      select: { id: true },
    });

    return {
      ok: true,
      invoiceId: invoice.id,
      payload: `${PAYLOAD_PREFIX}${invoice.id}`,
      amountSom,
      amountMinor: Math.round(amountSom * UZS_MINOR_UNITS),
      months,
      startPeriod,
      coverage: coverageLabel(startPeriod, months),
      employeeCount: state.employeeCount,
      pricing,
    };
  }

  /** Telegram'ga yuborib bo'lmagan invoys yopiladi */
  async cancelInvoice(invoiceId: string): Promise<void> {
    await this.prisma.subscriptionInvoice.updateMany({
      where: { id: invoiceId, status: 'OPEN' },
      data: { status: 'EXPIRED' },
    });
  }

  async validatePreCheckout(
    input: PreCheckoutInput,
    now: Date = new Date(),
  ): Promise<PreCheckoutResult> {
    const stale = {
      ok: false as const,
      reason: 'STALE' as const,
      message:
        "Bu to'lov oynasi eskirgan. Botda «Obuna» bo'limidan to'lovni qaytadan so'rang.",
    };
    if (!input.payload?.startsWith(PAYLOAD_PREFIX)) return stale;

    const invoice = await this.prisma.subscriptionInvoice.findUnique({
      where: { id: input.payload.slice(PAYLOAD_PREFIX.length) },
      include: { hospital: { select: { isActive: true } } },
    });
    if (!invoice || invoice.status !== 'OPEN') return stale;
    if (invoice.expiresAt.getTime() < now.getTime()) return stale;
    if (!invoice.hospital?.isActive) {
      return {
        ok: false,
        reason: 'INACTIVE',
        message: "Muassasa faol emas. Operator bilan bog'laning.",
      };
    }
    if (input.currency !== invoice.currency) return stale;
    const expectedMinor = Math.round(Number(invoice.amount) * UZS_MINOR_UNITS);
    if (input.totalAmount !== expectedMinor) {
      this.logger.warn(
        `pre_checkout summa mos emas: invoice=${invoice.id} expected=${expectedMinor} got=${input.totalAmount}`,
      );
      return stale;
    }

    // Boshqa to'lov (masalan boshqa direktor yoki operator) shu oylarni allaqachon
    // yopgan bo'lsa — ikkinchi marta pul olinmasin.
    const state = await this.payments.getBillingState(invoice.hospitalId, now);
    if (overlaps(state.coveredPeriods, invoice.startPeriod, invoice.months)) {
      await this.prisma.subscriptionInvoice.update({
        where: { id: invoice.id },
        data: { status: 'EXPIRED' },
      });
      return {
        ok: false,
        reason: 'PAID',
        startPeriod: invoice.startPeriod,
        months: invoice.months,
        message: `${coverageLabel(invoice.startPeriod, invoice.months)} allaqachon to'langan. Botdan yangilangan hisobni so'rang.`,
      };
    }
    return { ok: true };
  }

  async recordSuccessfulPayment(
    input: SuccessfulPaymentInput,
    now: Date = new Date(),
    retried = false,
  ): Promise<SuccessfulPaymentResult> {
    const amountSom = input.totalAmount / UZS_MINOR_UNITS;

    const existing = await this.prisma.payment.findUnique({
      where: { telegramPaymentId: input.telegramChargeId },
      include: { hospital: { select: { name: true } } },
    });
    if (existing) {
      return {
        status: 'DUPLICATE',
        hospitalName: existing.hospital.name,
        amountSom: Number(existing.amount),
        months: existing.months,
        coverage: existing.period
          ? coverageLabel(existing.period, existing.months)
          : '',
        period: existing.period ?? null,
        validUntil: existing.validUntil,
        employeeCount: existing.employeeCount,
      };
    }

    let invoiceId: string | null = null;
    let hospitalId: string;
    let type: PaymentType;
    let months: number;
    let startPeriod: string;
    let employeeCount: number | null;

    if (input.payload?.startsWith(PAYLOAD_PREFIX)) {
      const invoice = await this.prisma.subscriptionInvoice.findUnique({
        where: { id: input.payload.slice(PAYLOAD_PREFIX.length) },
      });
      if (!invoice) {
        this.logger.error(
          `Pul tushdi, lekin invoys topilmadi: payload=${input.payload} charge=${input.telegramChargeId}`,
        );
        return { status: 'UNKNOWN_INVOICE' };
      }
      invoiceId = invoice.id;
      hospitalId = invoice.hospitalId;
      type = invoice.type;
      months = invoice.months;
      startPeriod = invoice.startPeriod;
      employeeCount = invoice.employeeCount;
      const expectedMinor = Math.round(
        Number(invoice.amount) * UZS_MINOR_UNITS,
      );
      if (expectedMinor !== input.totalAmount) {
        this.logger.error(
          `Tushgan summa invoysdan farq qiladi: invoice=${invoice.id} expected=${expectedMinor} got=${input.totalAmount} — yozuv haqiqiy summa bilan saqlanadi`,
        );
      }
    } else {
      // Deploy'dan oldin yuborilgan eski invoys ("MONTHLY:<hospitalId>").
      // Pul baribir tushgan — yo'qotmaslik uchun yoziladi, keyingi to'lanmagan
      // oydan boshlab qoplanadi.
      const [legacyType, legacyHospitalId] = (input.payload ?? '').split(':');
      if (
        !legacyHospitalId ||
        (legacyType !== 'MONTHLY' && legacyType !== 'ANNUAL')
      ) {
        this.logger.error(
          `Noma'lum payload: ${input.payload} charge=${input.telegramChargeId}`,
        );
        return { status: 'UNKNOWN_INVOICE' };
      }
      const hospital = await this.prisma.hospital.findUnique({
        where: { id: legacyHospitalId },
        select: { id: true },
      });
      if (!hospital) return { status: 'UNKNOWN_INVOICE' };
      hospitalId = legacyHospitalId;
      type = legacyType as PaymentType;
      // Eski invoysda summa 100 barobar kam olingan (so'm birlik sifatida
      // yuborilgan) — yillik bo'lsa ham 12 oy berilmaydi: bitta oy sifatida
      // yoziladi (summa kutilgandan kam — qarz ko'rinadi), operator hal qiladi.
      months = 1;
      startPeriod = '';
      employeeCount = null;
    }

    try {
      const payment = await this.prisma.$transaction(async (tx) => {
        // Shu shifoxona to'lovlari ketma-ket yoziladi (ikki chatdan bir vaqtda
        // kelgan to'lovlar bir oyni ikki marta "qoplamasin")
        await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${hospitalId}))) AS l`;
        const state = await this.payments.getBillingState(hospitalId, now, tx);
        const notes: string[] = [invoiceId ? "Telegram orqali to'lov" : ''];
        if (!invoiceId) {
          startPeriod = state.nextPeriod;
          employeeCount = state.employeeCount;
          notes[0] =
            "Telegram orqali to'lov (ESKI invoys — summa tekshirilsin)";
        } else if (overlaps(state.coveredPeriods, startPeriod, months)) {
          // Invoys yaratilgandan keyin shu oylar boshqa to'lov bilan yopilgan
          const moved = months > 1 ? state.annualStart : state.nextPeriod;
          this.logger.warn(
            `To'lov ${startPeriod} → ${moved} ga surildi (oylar allaqachon qoplangan): hospital=${hospitalId} charge=${input.telegramChargeId}`,
          );
          notes.push(
            `${coverageLabel(startPeriod, months)} allaqachon qoplangan edi — ${coverageLabel(moved, months)} ga o'tkazildi`,
          );
          startPeriod = moved;
        }

        let linkInvoice = invoiceId;
        if (invoiceId) {
          const already = await tx.payment.findFirst({
            where: { invoiceId },
            select: { id: true },
          });
          if (already) {
            // Bir invoys ikki marta to'langan (boshqa charge id) — pul
            // yo'qolmasin: alohida yoziladi va operatorga belgi qo'yiladi
            linkInvoice = null;
            notes.push(
              "TAKRORIY: shu invoys allaqachon to'langan — operator tekshirsin",
            );
          } else {
            await tx.subscriptionInvoice.update({
              where: { id: invoiceId },
              data: { status: 'PAID', paidAt: now },
            });
          }
        }

        const validUntil = periodEnd(addPeriods(startPeriod, months - 1));
        const created = await tx.payment.create({
          data: {
            hospitalId,
            payerName: input.payerName,
            amount: amountSom,
            type,
            months,
            period: startPeriod,
            status: 'PAID',
            paidAt: now,
            employeeCount,
            validUntil,
            telegramPaymentId: input.telegramChargeId,
            providerPaymentId: input.providerChargeId ?? null,
            paidByChatId: input.chatId,
            invoiceId: linkInvoice,
            note: notes.filter(Boolean).join('. '),
          },
          include: { hospital: { select: { name: true } } },
        });
        return { created, validUntil };
      });
      clearHospitalBlockCache(hospitalId);
      return {
        status: 'RECORDED',
        hospitalName: payment.created.hospital.name,
        amountSom,
        months,
        coverage: coverageLabel(startPeriod, months),
        period: startPeriod,
        validUntil: payment.validUntil,
        employeeCount,
      };
    } catch (e) {
      // Bir vaqtda kelgan ikki xabar — ikkinchisi UNIQUE'ga uriladi
      if (
        !retried &&
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        return this.recordSuccessfulPayment(input, now, true);
      }
      throw e;
    }
  }
}
