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

describe('translateText — bildirishnomalar', () => {
  it("qiymat ichidagi bo'lak ham o'giriladi (sabab, oy)", () => {
    expect(
      translateError("Ali — taxminan 15 daqiqa kechikadi (Yo'l tirband)", 'ru'),
    ).toBe('Ali — опоздает примерно на 15 мин (Пробки на дороге)');
    expect(translateError("Dekabr 2026 — 5 000 000 so'm", 'ru')).toBe(
      'Декабрь 2026 — 5 000 000 сум',
    );
  });

  it("ko'p qatorli matn qatorma-qator", () => {
    expect(
      translateError(
        "3 ta xodimning dekabr grafigi yo'q.\nBo'limlar: Jarrohlik — 3.",
        'ru',
      ),
    ).toBe('У 3 сотрудников нет графика на декабрь.\nОтделы: Jarrohlik — 3.');
  });
});

describe('translateText — konstantalar', () => {
  it('login va bloklangan muassasa', () => {
    expect(translateError("Login yoki parol noto'g'ri", 'ru')).toBe(
      'Неверный логин или пароль',
    );
    expect(
      translateError(
        "Muassasa bloklangan, tizimga kirish yopilgan. Telegram: @staffpluse_support yoki tel: +998 95 577 54 54 orqali bog'laning.",
        'ru',
      ),
    ).toBe(
      'Учреждение заблокировано, вход в систему закрыт. Свяжитесь через Telegram: @staffpluse_support или по телефону: +998 95 577 54 54.',
    );
  });
});
