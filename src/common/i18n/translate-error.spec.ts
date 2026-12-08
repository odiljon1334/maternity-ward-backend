import { apiLocaleOf, translateError } from './translate-error';

describe('translateError', () => {
  it("aniq matn: ru va kirill, o'zbekcha o'zgarmaydi", () => {
    expect(translateError('Xodim topilmadi', 'ru')).toBe('Сотрудник не найден');
    expect(translateError('Xodim topilmadi', 'uz-Cyrl')).toBe(
      'Ходим топилмади',
    );
    expect(translateError('Xodim topilmadi', 'uz')).toBe('Xodim topilmadi');
  });

  it("shablon: o'zgaruvchan qism saqlanadi", () => {
    expect(
      translateError(
        'Smena almashish ko‘pi bilan 14 kun oldinga rejalashtiriladi',
        'ru',
      ),
    ).toBe('Обмен сменами можно запланировать не более чем на 14 дн. вперёд');
  });

  it("katalogda yo'q matn tegmaydi (kirillga ham o'girilmaydi)", () => {
    expect(translateError('Invalid webhook secret', 'uz-Cyrl')).toBe(
      'Invalid webhook secret',
    );
    expect(translateError('constructor', 'ru')).toBe('constructor');
  });

  it('sarlavhadan til', () => {
    expect(apiLocaleOf('ru')).toBe('ru');
    expect(apiLocaleOf(['uz-Cyrl'])).toBe('uz-Cyrl');
    expect(apiLocaleOf('en')).toBe('uz');
    expect(apiLocaleOf(undefined)).toBe('uz');
  });
});
