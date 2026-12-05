import { invoiceAmount, paymentTypeFor } from './billing-invoices.service';
import { renderInvoicePdf } from './invoice-pdf';
import { renderTrialContract } from '../contract/contract.service';
import { pdfText } from '../company-profile/company-pdf.util';

const company: any = {
  id: 'default', brandName: 'StaffPlusPRO', legalName: '"STAFFPLUS" MChJ', directorName: 'Akramov O.',
  inn: '123456789', bankName: 'Kapitalbank', bankAccount: '20208000900000000001', mfo: '01018', oked: '62010',
  address: 'Andijon sh.', phone: '+998 95 577 54 54', email: '', telegram: '@staffplus', logoUrl: null,
  invoicePrefix: 'SP', invoiceDueDays: 10, updatedAt: new Date(),
};

describe('billing invoices', () => {
  it("yillik hisobda 2 oy bepul, boshqa davrlar oyma-oy", () => {
    expect(invoiceAmount(600_000, 1)).toBe(600_000);
    expect(invoiceAmount(600_000, 3)).toBe(1_800_000);
    expect(invoiceAmount(600_000, 12)).toBe(6_000_000);
  });

  it("to'lov turi oylar soniga mos", () => {
    expect(paymentTypeFor(1)).toBe('MONTHLY');
    expect(paymentTypeFor(12)).toBe('ANNUAL');
    expect(paymentTypeFor(6)).toBe('OTHER');
  });

  it("PDF matnidan Helvetica chiqara olmaydigan belgilar tozalanadi", () => {
    expect(pdfText("Oʻzbekiston № 5 Тест")).toBe("O'zbekiston No. 5 ");
  });

  it('hisob-varaq va shartnoma PDF yaratiladi', async () => {
    const inv: any = {
      id: 'i1', number: 'SP-2027-0001', startPeriod: '2027-01', months: 12, employeeCount: 30,
      unitPrice: 600000, amount: 6000000, description: 'StaffPlusPRO xizmati', note: 'Izoh',
      dueDate: new Date('2027-01-10'), createdAt: new Date('2027-01-01'), status: 'DRAFT',
    };
    const pdf = await renderInvoicePdf(inv, { name: 'Sharq Tekstil', address: null, phone: '+998901112233', code: 'ST' }, company);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    const contract = await renderTrialContract({ fullName: 'Ali Valiyev', phone: '+998901112233', institutionName: 'Sharq', staffCount: 30, faceId: true }, company);
    expect(contract.subarray(0, 4).toString()).toBe('%PDF');
  });
});
