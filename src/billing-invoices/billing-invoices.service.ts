import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BillingInvoice,
  BillingInvoiceStatus,
  PaymentType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService, toCustom } from '../payments/payments.service';
import {
  addPeriods,
  coverageLabel,
  periodEnd,
  periodOf,
} from '../payments/billing.util';
import {
  ANNUAL_MULTIPLIER,
  getStaffPricing,
} from '../common/utils/pricing.util';
import { clearHospitalBlockCache } from '../common/utils/payment.util';
import { CompanyProfileService } from '../company-profile/company-profile.service';
import { TelegramService } from '../telegram/telegram.service';
import { renderInvoicePdf } from './invoice-pdf';
import {
  CreateBillingInvoiceDto,
  MarkPaidDto,
  QueryBillingInvoicesDto,
} from './dto/billing-invoice.dto';

const DAY = 86_400_000;
const OPEN: BillingInvoiceStatus[] = ['DRAFT', 'SENT'];

export const DEFAULT_DESCRIPTION =
  'StaffPlusPRO — davomat va HR tizimidan foydalanish xizmati';

/** Yillik (12 oy) hisobda 2 oy bepul — Telegram to'lovi bilan bir xil qoida */
export function invoiceAmount(unitPrice: number, months: number): number {
  return Math.round(unitPrice * (months === 12 ? ANNUAL_MULTIPLIER : months));
}

export function paymentTypeFor(months: number): PaymentType {
  return months === 1 ? 'MONTHLY' : months === 12 ? 'ANNUAL' : 'OTHER';
}

@Injectable()
export class BillingInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly company: CompanyProfileService,
    private readonly telegram: TelegramService,
  ) {}

  list(q: QueryBillingInvoicesDto) {
    const search = q.search?.trim();
    return this.prisma.billingInvoice.findMany({
      where: {
        ...(q.status && { status: q.status }),
        ...(q.hospitalId && { hospitalId: q.hospitalId }),
        ...(search && {
          OR: [
            { number: { contains: search, mode: 'insensitive' } },
            { hospital: { name: { contains: search, mode: 'insensitive' } } },
          ],
        }),
      },
      include: { hospital: { select: { id: true, name: true, code: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  /** Telegram bot orqali yuborilgan to'lov invoyslari (faqat ko'rish) */
  listTelegram() {
    return this.prisma.subscriptionInvoice.findMany({
      include: { hospital: { select: { id: true, name: true, code: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  /** Hisob yaratish oynasi uchun: muassasalar, xodimlar soni, taklif qilinadigan narx */
  async hospitals() {
    const rows = await this.prisma.hospital.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        code: true,
        customMonthlyPrice: true,
        _count: {
          select: {
            employees: { where: { firedAt: null } },
            telegramSubs: {
              where: { isActive: true, role: { in: ['DIRECTOR', 'ADMIN'] } },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    });
    const period = periodOf(new Date());
    return rows.map((h) => {
      const customMonthly = toCustom(h.customMonthlyPrice);
      const pricing = getStaffPricing(h._count.employees, { customMonthly });
      return {
        id: h.id,
        name: h.name,
        code: h.code,
        employeeCount: h._count.employees,
        telegramRecipients: h._count.telegramSubs,
        customMonthlyPrice: customMonthly,
        suggestedMonthly: pricing.monthlyTotal,
        negotiated: pricing.negotiated,
        currentPeriodPrice: getStaffPricing(h._count.employees, {
          period,
          customMonthly,
        }).monthlyTotal,
      };
    });
  }

  async setHospitalPrice(hospitalId: string, price: number | null) {
    await this.mustHospital(hospitalId);
    const h = await this.prisma.hospital.update({
      where: { id: hospitalId },
      data: { customMonthlyPrice: price == null ? null : Math.round(price) },
      select: { id: true, customMonthlyPrice: true },
    });
    clearHospitalBlockCache(hospitalId);
    return { id: h.id, customMonthlyPrice: toCustom(h.customMonthlyPrice) };
  }

  async create(
    dto: CreateBillingInvoiceDto,
    createdById?: string,
  ): Promise<BillingInvoice> {
    const hospital = await this.mustHospital(dto.hospitalId);
    const state = await this.payments.getBillingState(hospital.id);
    if (
      state.employeeCount <= 0 &&
      dto.unitPrice == null &&
      hospital.customMonthlyPrice == null
    ) {
      throw new BadRequestException(
        "Muassasada faol xodim yo'q — narxni qo'lda kiriting",
      );
    }
    const startPeriod =
      dto.startPeriod ??
      (dto.months > 1 ? state.annualStart : state.nextPeriod);
    // Hisob-varaq doim amaldagi narxda (eski to'lanmagan oylar uchun ham)
    const pricing = getStaffPricing(state.employeeCount, {
      customMonthly: toCustom(hospital.customMonthlyPrice),
    });
    const unitPrice = dto.unitPrice ?? pricing.monthlyTotal;
    if (unitPrice == null) {
      throw new BadRequestException(
        `${state.employeeCount} xodim uchun narx kelishiladi — avval muassasa narxini belgilang yoki oylik narxni kiriting`,
      );
    }
    const company = await this.company.get();
    const dueDate = dto.dueDate
      ? new Date(dto.dueDate)
      : new Date(Date.now() + company.invoiceDueDays * DAY);
    const year = new Date().toLocaleString('en-CA', {
      timeZone: 'Asia/Tashkent',
      year: 'numeric',
    });
    const prefix = `${company.invoicePrefix || 'SP'}-${year}-`;

    for (let attempt = 0; attempt < 5; attempt++) {
      const last = await this.prisma.billingInvoice.findFirst({
        where: { number: { startsWith: prefix } },
        orderBy: { number: 'desc' },
        select: { number: true },
      });
      const seq =
        (last ? Number(last.number.slice(prefix.length)) || 0 : 0) + 1;
      try {
        return await this.prisma.billingInvoice.create({
          data: {
            number: `${prefix}${String(seq).padStart(4, '0')}`,
            hospitalId: hospital.id,
            startPeriod,
            months: dto.months,
            employeeCount: state.employeeCount,
            unitPrice,
            amount: invoiceAmount(unitPrice, dto.months),
            description: dto.description?.trim() || DEFAULT_DESCRIPTION,
            note: dto.note?.trim() || null,
            dueDate,
            createdById: createdById ?? null,
          },
        });
      } catch (e) {
        // Parallel yaratishda raqam band bo'lsa — keyingisini olamiz
        if (
          e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === 'P2002'
        )
          continue;
        throw e;
      }
    }
    throw new ConflictException(
      "Hisob raqamini ajratib bo'lmadi, qayta urinib ko'ring",
    );
  }

  async pdf(id: string): Promise<{ buffer: Buffer; filename: string }> {
    const inv = await this.mustInvoice(id);
    const company = await this.company.get();
    const buffer = await renderInvoicePdf(inv, inv.hospital, company);
    return { buffer, filename: `hisob-varaq-${inv.number}.pdf` };
  }

  async send(id: string) {
    const inv = await this.mustInvoice(id);
    if (!OPEN.includes(inv.status))
      throw new BadRequestException('Faqat ochiq hisobni yuborish mumkin');
    const { buffer, filename } = await this.pdf(id);
    const caption =
      `🧾 <b>Hisob-varaq ${inv.number}</b>\n` +
      `🏢 ${escapeHtml(inv.hospital.name)}\n` +
      `📅 Davr: ${coverageLabel(inv.startPeriod, inv.months)}\n` +
      `💰 Summa: <b>${Number(inv.amount).toLocaleString('ru-RU')} so'm</b>\n` +
      `⏳ To'lov muddati: ${inv.dueDate.toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' })}\n\n` +
      `Bank orqali to'lashda to'lov maqsadiga hisob raqamini yozing.`;
    const delivered = await this.telegram.sendBillingDocument(
      inv.hospitalId,
      buffer,
      filename,
      caption,
    );
    if (!delivered) {
      throw new BadRequestException(
        "Muassasa rahbarlaridan hech biri Telegram botga ulanmagan — PDF'ni yuklab olib yuboring",
      );
    }
    const updated = await this.prisma.billingInvoice.update({
      where: { id },
      data: { status: 'SENT', sentAt: new Date() },
    });
    return { ...updated, delivered };
  }

  /** To'landi: Payment yoziladi (qoplama, qarzdorlik va avto-blok shundan o'qiydi) */
  async markPaid(id: string, dto: MarkPaidDto) {
    const inv = await this.mustInvoice(id);
    if (!OPEN.includes(inv.status))
      throw new BadRequestException('Bu hisob allaqachon yopilgan');
    const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      // Ikki marta bosilsa ikkinchisi hech narsa qilmasin
      const claimed = await tx.billingInvoice.updateMany({
        where: { id, status: { in: OPEN } },
        data: { status: 'PAID', paidAt },
      });
      if (!claimed.count)
        throw new ConflictException(
          "Hisob holati o'zgargan, sahifani yangilang",
        );
      const payment = await tx.payment.create({
        data: {
          hospitalId: inv.hospitalId,
          payerName: dto.payerName?.trim() || inv.hospital.name,
          amount: inv.amount,
          type: paymentTypeFor(inv.months),
          period: inv.startPeriod,
          months: inv.months,
          status: 'PAID',
          paidAt,
          employeeCount: inv.employeeCount,
          validUntil: periodEnd(addPeriods(inv.startPeriod, inv.months - 1)),
          note: `Hisob-varaq ${inv.number} (bank o'tkazmasi)`,
        },
        select: { id: true },
      });
      return tx.billingInvoice.update({
        where: { id },
        data: { paymentId: payment.id },
      });
    });
    clearHospitalBlockCache(inv.hospitalId);
    return result;
  }

  async cancel(id: string) {
    const inv = await this.mustInvoice(id);
    if (inv.status === 'PAID')
      throw new BadRequestException(
        "To'langan hisobni bekor qilib bo'lmaydi — avval to'lovni o'chiring",
      );
    return this.prisma.billingInvoice.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
  }

  private async mustHospital(id: string) {
    const h = await this.prisma.hospital.findUnique({
      where: { id },
      select: { id: true, name: true, customMonthlyPrice: true },
    });
    if (!h) throw new NotFoundException('Muassasa topilmadi');
    return h;
  }

  private async mustInvoice(id: string) {
    const inv = await this.prisma.billingInvoice.findUnique({
      where: { id },
      include: {
        hospital: {
          select: {
            id: true,
            name: true,
            address: true,
            phone: true,
            code: true,
          },
        },
      },
    });
    if (!inv) throw new NotFoundException('Hisob-varaq topilmadi');
    return inv;
  }
}

function escapeHtml(v: string) {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
