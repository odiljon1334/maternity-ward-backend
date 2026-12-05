import PDFDocument from 'pdfkit';
import * as fs from 'fs';
import { CompanyProfile } from '@prisma/client';
import { logoPath } from './company-profile.service';

export const PDF_COLORS = {
  brand: '#0f766e',
  dark: '#111827',
  muted: '#6b7280',
  border: '#e5e7eb',
  light: '#f3f6f9',
};
export const PAGE = { left: 50, width: 495 };

export type PDFDoc = InstanceType<typeof PDFDocument>;

/**
 * Helvetica (WinAnsi) o'zbekcha "ʻ", "№" va kirill harflarini chiqara olmaydi —
 * ularni xavfsiz muqobiliga almashtiramiz (aks holda PDF'da bo'sh katak chiqadi).
 */
export function pdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/[ʻʼ‘’`]/g, "'")
    .replace(/№/g, 'No.')
    .replace(/[^\x20-\x7E\n -ÿ–—‘-”•…«»]/g, '');
}

export function fmtSom(n: number): string {
  return new Intl.NumberFormat('ru-RU').format(Math.round(n)).replace(/\s/g, ' ');
}

export function fmtDateUz(d: Date): string {
  return d.toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** PDF'ni Buffer sifatida yig'adi */
export function renderPdf(title: string, draw: (doc: PDFDoc) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 40, bottom: 40, left: PAGE.left, right: 50 },
      info: { Title: pdfText(title), Author: 'StaffPlusPRO' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      draw(doc);
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

/** Yuqori qism: logo + brend (chapda), hujjat nomi va raqami (o'ngda). Keyingi y ni qaytaradi. */
export function drawHeader(doc: PDFDoc, company: CompanyProfile, title: string, subtitleLines: string[]): number {
  const y = 40;
  const file = logoPath(company.logoUrl);
  let textX = PAGE.left;
  if (file && fs.existsSync(file)) {
    try {
      doc.image(file, PAGE.left, y, { fit: [48, 48] });
      textX += 58;
    } catch {
      /* buzilgan rasm — logosiz davom etamiz */
    }
  }
  doc.font('Helvetica-Bold').fontSize(16).fillColor(PDF_COLORS.dark).text(pdfText(company.brandName || 'StaffPlusPRO'), textX, y + 6);
  if (company.legalName) {
    doc.font('Helvetica').fontSize(8.5).fillColor(PDF_COLORS.muted).text(pdfText(company.legalName), textX, y + 26, { width: 230 });
  }
  doc.font('Helvetica-Bold').fontSize(15).fillColor(PDF_COLORS.brand).text(pdfText(title), 300, y + 2, { width: 245, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor(PDF_COLORS.dark);
  subtitleLines.forEach((line, i) => doc.text(pdfText(line), 300, y + 24 + i * 13, { width: 245, align: 'right' }));
  const bottom = Math.max(y + 56, y + 24 + subtitleLines.length * 13) + 10;
  doc.moveTo(PAGE.left, bottom).lineTo(PAGE.left + PAGE.width, bottom).lineWidth(1).strokeColor(PDF_COLORS.border).stroke();
  return bottom + 14;
}

/** Ijrochi rekvizitlari qatorlari (bo'sh maydonlar tashlab ketiladi) */
export function companyLines(c: CompanyProfile): [string, string][] {
  const rows: [string, string][] = [
    ['Tashkilot', c.legalName || c.brandName],
    ['STIR', c.inn],
    ['Bank', c.bankName],
    ['H/r', c.bankAccount],
    ['MFO', c.mfo],
    ['OKED', c.oked],
    ['Manzil', c.address],
    ['Telefon', c.phone],
    ['Email', c.email],
  ];
  return rows.filter(([, v]) => !!v?.trim());
}

/** Ikki ustunli taraflar bloki. Keyingi y ni qaytaradi. */
export function drawParties(doc: PDFDoc, y: number, left: { title: string; rows: [string, string][] }, right: { title: string; rows: [string, string][] }): number {
  const colW = (PAGE.width - 16) / 2;
  const block = (x: number, b: { title: string; rows: [string, string][] }) => {
    let yy = y;
    doc.font('Helvetica-Bold').fontSize(8).fillColor(PDF_COLORS.brand).text(pdfText(b.title.toUpperCase()), x, yy, { width: colW, characterSpacing: 0.6 });
    yy += 14;
    for (const [k, v] of b.rows) {
      doc.font('Helvetica').fontSize(8.5).fillColor(PDF_COLORS.muted).text(pdfText(k), x, yy, { width: 62 });
      doc.font('Helvetica').fontSize(8.5).fillColor(PDF_COLORS.dark);
      const h = doc.heightOfString(pdfText(v), { width: colW - 66 });
      doc.text(pdfText(v), x + 66, yy, { width: colW - 66 });
      yy += Math.max(12, h + 2);
    }
    return yy;
  };
  const a = block(PAGE.left, left);
  const b = block(PAGE.left + colW + 16, right);
  return Math.max(a, b) + 12;
}

export function drawSignatures(doc: PDFDoc, y: number, left: [string, string], right: [string, string]): number {
  const colW = (PAGE.width - 16) / 2;
  const sig = (x: number, [role, name]: [string, string]) => {
    doc.font('Helvetica-Bold').fontSize(9).fillColor(PDF_COLORS.dark).text(pdfText(role), x, y, { width: colW });
    doc.moveTo(x, y + 40).lineTo(x + colW - 30, y + 40).lineWidth(0.7).strokeColor(PDF_COLORS.dark).stroke();
    doc.font('Helvetica').fontSize(8.5).fillColor(PDF_COLORS.muted).text(pdfText(name || '(F.I.Sh.)') + '   M.O.', x, y + 45, { width: colW });
  };
  sig(PAGE.left, left);
  sig(PAGE.left + colW + 16, right);
  return y + 70;
}

export function drawFooter(doc: PDFDoc, text: string) {
  doc.font('Helvetica').fontSize(7.5).fillColor(PDF_COLORS.muted).text(pdfText(text), PAGE.left, 790, { width: PAGE.width, align: 'center', lineBreak: false });
}
