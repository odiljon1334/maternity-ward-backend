import { TelegramService } from './telegram.service';

describe("TelegramService — to'lov oynasi rasmi", () => {
  const photo = (webhook: string | undefined, logo?: string | null) => {
    const svc = Object.create(TelegramService.prototype);
    svc.config = { get: () => webhook };
    return (svc as any).invoicePhotoUrl(logo);
  };
  const OURS = 'https://clinicuk24.com/icons/icon-512x512.png';

  it("muassasa logosi bo'lsa — backend'ning ochiq manzili bilan", () => {
    expect(
      photo(
        'https://api.clinicuk24.com/api/v1/telegram/webhook',
        '/uploads/logo-1.jpg',
      ),
    ).toBe('https://api.clinicuk24.com/uploads/logo-1.jpg');
  });

  it("logo yo'q, http yoki manzil sozlanmagan bo'lsa — bizning logo", () => {
    expect(photo('https://api.clinicuk24.com/x', null)).toBe(OURS);
    expect(photo('http://localhost:5001/x', '/uploads/a.jpg')).toBe(OURS);
    expect(photo(undefined, '/uploads/a.jpg')).toBe(OURS);
  });
});
