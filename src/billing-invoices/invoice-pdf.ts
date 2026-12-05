import { BillingInvoice, CompanyProfile } from '@prisma/client';
import { coverageLabel } from '../payments/billing.util';
import { uzNumberToWords } from '../common/utils/uz-words.util';
import {
  PAGE, PDF_COLORS, companyLines, drawFooter, drawHeader, drawParties, drawSignatures,
  fmtDateUz, fmtSom, pdfText, renderPdf,
} from '../company-profile/company-pdf.util';

type InvoiceHospital = { name: string; address: string | null; phone: string | null; code: string };

export function renderInvoicePdf(inv: BillingInvoice, hospital: InvoiceHospital, company: CompanyProfile): Promise<Buffer> {
  const amount = Number(inv.amount);
  const unit = Number(inv.unitPrice);
  const period = coverageLabel(inv.startPeriod, inv.months);
  return renderPdf(`Hisob-varaq ${inv.number}`, (doc) => {
    let y = drawHeader(doc, company, 'HISOB-VARAQ', [
      `No. ${inv.number}`,
      `Sana: ${fmtDateUz(inv.createdAt)}`,
      `To'lov muddati: ${fmtDateUz(inv.dueDate)}`,
    ]);

    y = drawParties(
      doc,
      y,
      { title: "Ijrochi (to'lov oluvchi)", rows: companyLines(company) },
      {
        title: "Buyurtmachi (to'lovchi)",
        rows: ([
          ['Tashkilot', hospital.name],
          ['Kod', hospital.code],
          ['Manzil', hospital.address ?? ''],
          ['Telefon', hospital.phone ?? ''],
        ] as [string, string][]).filter(([, v]) => !!v),
      },
    );

    // ── Jadval ──
    const cols = [
      { t: '#', w: 22, a: 'center' as const },
      { t: 'Xizmat nomi', w: 205, a: 'left' as const },
      { t: 'Davr', w: 98, a: 'left' as const },
      { t: 'Oy', w: 30, a: 'center' as const },
      { t: "Narx (so'm)", w: 70, a: 'right' as const },
      { t: "Summa (so'm)", w: 70, a: 'right' as const },
    ];
    const row = (cells: string[], yy: number, bold = false) => {
      let x = PAGE.left;
      let h = 0;
      cells.forEach((c, i) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
        h = Math.max(h, doc.heightOfString(pdfText(c), { width: cols[i].w - 10 }));
      });
      cells.forEach((c, i) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor(PDF_COLORS.dark)
          .text(pdfText(c), x + 5, yy + 6, { width: cols[i].w - 10, align: cols[i].a });
        x += cols[i].w;
      });
      return h + 12;
    };
    doc.rect(PAGE.left, y, PAGE.width, 22).fill(PDF_COLORS.light);
    const hh = row(cols.map((c) => c.t), y, true);
    y += hh;
    const desc = `${inv.description}${inv.employeeCount ? ` (${inv.employeeCount} xodim)` : ''}`;
    const monthsCell = String(inv.months);
    const rh = row(['1', desc, period, monthsCell, fmtSom(unit), fmtSom(amount)], y);
    doc.moveTo(PAGE.left, y + rh).lineTo(PAGE.left + PAGE.width, y + rh).lineWidth(0.7).strokeColor(PDF_COLORS.border).stroke();
    y += rh + 8;

    if (inv.months === 12) {
      doc.font('Helvetica').fontSize(8).fillColor(PDF_COLORS.muted)
        .text("Yillik to'lov: 12 oy uchun 10 oy narxi (2 oy bepul).", PAGE.left, y, { width: PAGE.width, align: 'right' });
      y += 14;
    }

    doc.font('Helvetica-Bold').fontSize(12).fillColor(PDF_COLORS.dark)
      .text(pdfText(`Jami to'lovga: ${fmtSom(amount)} so'm`), PAGE.left, y, { width: PAGE.width, align: 'right' });
    y += 20;
    doc.font('Helvetica').fontSize(9).fillColor(PDF_COLORS.dark)
      .text(pdfText(`So'z bilan: ${capitalize(uzNumberToWords(amount))} so'm 00 tiyin.`), PAGE.left, y, { width: PAGE.width });
    y += 24;

    // ── To'lov maqsadi ──
    doc.rect(PAGE.left, y, PAGE.width, 46).lineWidth(0.8).strokeColor(PDF_COLORS.brand).stroke();
    doc.font('Helvetica-Bold').fontSize(8).fillColor(PDF_COLORS.brand).text("TO'LOV MAQSADI", PAGE.left + 10, y + 8);
    doc.font('Helvetica').fontSize(9).fillColor(PDF_COLORS.dark)
      .text(pdfText(`${inv.number}-sonli hisob-varaq bo'yicha ${company.brandName} xizmati uchun to'lov, ${period}.`), PAGE.left + 10, y + 22, { width: PAGE.width - 20 });
    y += 60;

    if (inv.note) {
      doc.font('Helvetica').fontSize(8.5).fillColor(PDF_COLORS.muted).text(pdfText(`Izoh: ${inv.note}`), PAGE.left, y, { width: PAGE.width });
      y += doc.heightOfString(pdfText(`Izoh: ${inv.note}`), { width: PAGE.width }) + 10;
    }
    if (!company.bankAccount) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#b45309')
        .text("Diqqat: bank rekvizitlari kiritilmagan (panel > Rekvizitlar).", PAGE.left, y, { width: PAGE.width });
      y += 16;
    }

    drawSignatures(doc, y + 18, ['Rahbar', company.directorName], ['Bosh hisobchi', '']);
    drawFooter(doc, `${company.brandName} · ${[company.phone, company.email].filter(Boolean).join(' · ')} · Hujjat avtomatik yaratildi`);
  });
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
