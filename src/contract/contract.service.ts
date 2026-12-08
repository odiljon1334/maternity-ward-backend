import { Injectable } from '@nestjs/common';
import { CompanyProfile } from '@prisma/client';
import { getStaffPricing, formatSom, FLAT_MAX_STAFF, FLAT_MONTHLY_PRICE } from '../common/utils/pricing.util';
import { CompanyProfileService } from '../company-profile/company-profile.service';
import {
  PAGE, PDF_COLORS, PDFDoc, companyLines, drawFooter, drawHeader, drawParties, drawSignatures,
  fmtDateUz, pdfText, renderPdf,
} from '../company-profile/company-pdf.util';

export interface TrialContractData {
  fullName: string;
  phone: string;
  institutionName: string;
  staffCount?: number | null;
  plan?: 'start' | 'biznes' | 'korporativ' | null;
  faceId?: boolean | null;
  contactTime?: string | null;
  /** Sinov boshlanish sanasi (berilmasa — bugun) */
  startDate?: Date | null;
}

const TRIAL_DAYS = 14;

/** Sinovdan keyingi narx (yagona manba: pricing.util) */
export function priceDescription(staffCount?: number | null): string {
  const flat = `${formatSom(FLAT_MONTHLY_PRICE)} so'm / oy`;
  if (staffCount == null) return `${FLAT_MAX_STAFF} tagacha xodim: ${flat}; ${FLAT_MAX_STAFF} dan ortiq: kelishiladi`;
  const pricing = getStaffPricing(staffCount);
  if (pricing.negotiated) return `${staffCount} xodim uchun narx alohida kelishiladi`;
  return `${formatSom(pricing.monthlyTotal!)} so'm / oy (${FLAT_MAX_STAFF} tagacha xodim, FIKS)`;
}

function faceIdText(faceId?: boolean | null): string {
  if (faceId == null) return 'Kelishiladi';
  return faceId
    ? "Kerak — qurilma narxi alohida to'lanadi, o'rnatish va sozlash Ijrochi tomonidan"
    : 'Kerak emas — mobil ilova (selfi + GPS) orqali';
}

/**
 * 14 kunlik bepul sinov shartnomasi (oferta) PDF. Ijrochi rekvizitlari
 * panel > Rekvizitlar'dan olinadi. Yuridik yakuniy matn emas — pastda
 * "operator bilan tasdiqlanadi" eslatmasi bor (Odiljon bilan kelishilgan).
 */
@Injectable()
export class ContractService {
  constructor(private readonly company: CompanyProfileService) {}

  async generateTrialContractPdf(data: TrialContractData): Promise<Buffer> {
    const company = await this.company.get();
    return renderTrialContract(data, company);
  }
}

export function renderTrialContract(data: TrialContractData, company: CompanyProfile): Promise<Buffer> {
  const start = data.startDate ?? new Date();
  const end = new Date(start.getTime() + (TRIAL_DAYS - 1) * 86_400_000);
  const digits = data.phone.replace(/\D/g, '').slice(-4) || '0000';
  const number = `TR-${start.toISOString().slice(0, 10).replace(/-/g, '')}-${digits}`;

  return renderPdf(`14 kunlik sinov shartnomasi — ${data.institutionName}`, (doc) => {
    let y = drawHeader(doc, company, 'SINOV SHARTNOMASI', [
      `No. ${number}`,
      `Sana: ${fmtDateUz(start)}`,
      `${TRIAL_DAYS} kunlik bepul foydalanish (oferta)`,
    ]);

    y = drawParties(
      doc,
      y,
      { title: 'Ijrochi', rows: [...companyLines(company), ...(company.directorName ? [['Rahbar', company.directorName] as [string, string]] : [])] },
      {
        title: 'Buyurtmachi',
        rows: ([
          ['Tashkilot', data.institutionName],
          ['Vakil', data.fullName],
          ['Telefon', data.phone],
          ['Xodimlar', data.staffCount != null ? `${data.staffCount} nafar (taxminiy)` : ''],
        ] as [string, string][]).filter(([, v]) => !!v),
      },
    );

    const clause = (n: number, title: string, body: string[]) => {
      y = ensureSpace(doc, y, 70);
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(PDF_COLORS.brand).text(pdfText(`${n}. ${title}`), PAGE.left, y);
      y += 15;
      body.forEach((line, i) => {
        const t = pdfText(`${n}.${i + 1}. ${line}`);
        doc.font('Helvetica').fontSize(8.8).fillColor(PDF_COLORS.dark);
        const h = doc.heightOfString(t, { width: PAGE.width });
        y = ensureSpace(doc, y, h + 4);
        doc.text(t, PAGE.left, y, { width: PAGE.width, align: 'justify' });
        y += h + 4;
      });
      y += 6;
    };

    clause(1, 'Shartnoma predmeti', [
      `Ijrochi Buyurtmachiga ${company.brandName} tizimidan ${TRIAL_DAYS} kun davomida bepul foydalanish huquqini beradi: davomat (Face ID terminal va mobil ilova), smena va ish grafiklari, ish haqi hisobi, Excel hisobotlar va Telegram bildirishnomalari.`,
      'Buyurtmachi tizimni o\'z korxonasi xodimlari bilan sinab ko\'radi va natijasi bo\'yicha xizmatni davom ettirish to\'g\'risida qaror qabul qiladi.',
    ]);
    clause(2, 'Sinov muddati', [
      `Sinov muddati: ${fmtDateUz(start)} — ${fmtDateUz(end)} (${TRIAL_DAYS} kalendar kun).`,
      "Sinov davrida hech qanday to'lov olinmaydi.",
      "Muddat tugagach xizmat avtomatik pullik tarifga o'tkazilmaydi: davom ettirish Ijrochi bergan hisob-varaq bo'yicha to'lov qilingandan so'ng amalga oshiriladi.",
    ]);
    clause(3, "Narx va to'lov tartibi (sinovdan keyin)", [
      `Oylik to'lov: ${priceDescription(data.staffCount)}.`,
      "To'lov bank o'tkazmasi (hisob-varaq asosida) yoki Telegram bot orqali amalga oshiriladi. Yillik to'lovda 12 oy uchun 10 oy narxi olinadi.",
      `Face ID qurilma: ${faceIdText(data.faceId)}.`,
    ]);
    clause(4, 'Tomonlarning majburiyatlari', [
      "Ijrochi: kabinetni ochadi, xodimlar va smenalarni kiritishda yordam beradi, ish vaqtida texnik yordam ko'rsatadi.",
      "Buyurtmachi: xodimlar ma'lumotlarini qonuniy asosda kiritadi, login va parollarni uchinchi shaxslarga bermaydi.",
    ]);
    clause(5, "Ma'lumotlar maxfiyligi", [
      "Xodimlarning shaxsiy ma'lumotlari faqat xizmat ko'rsatish maqsadida, maxfiylik siyosatiga (clinicuk24.com/maxfiylik) muvofiq qayta ishlanadi va uchinchi shaxslarga berilmaydi.",
    ]);
    clause(6, 'Yakuniy qoidalar', [
      "Ushbu hujjat Buyurtmachi taqdim etgan ma'lumotlar asosida avtomatik tuzilgan oferta loyihasi. Yakuniy shartlar Ijrochi operatori bilan aniqlashtirilib tasdiqlanadi.",
      data.contactTime ? `Bog'lanish uchun qulay vaqt: ${data.contactTime}.` : "Savollar bo'yicha Ijrochi bilan telefon yoki Telegram orqali bog'laning.",
    ]);

    y = ensureSpace(doc, y, 90);
    drawSignatures(doc, y + 10, ['Ijrochi', company.directorName], ['Buyurtmachi', data.fullName]);
    drawFooter(doc, `${company.brandName} · ${[company.phone, company.telegram].filter(Boolean).join(' · ')} · ${number}`);
  });
}

function ensureSpace(doc: PDFDoc, y: number, need: number): number {
  if (y + need <= 770) return y;
  doc.addPage();
  return 50;
}
