import { AsyncLocalStorage } from 'node:async_hooks';
import { botUz } from './bot.uz';
import { botRu } from './bot.ru';
import { toCyrillic } from './translit';

/** Bot tillari: lotin, kirill (lotindan avtomatik) va rus */
export const BOT_LOCALES = ['uz', 'uz-Cyrl', 'ru'] as const;
export type BotLocale = (typeof BOT_LOCALES)[number];
export const DEFAULT_BOT_LOCALE: BotLocale = 'uz';
export const isBotLocale = (v: unknown): v is BotLocale =>
  typeof v === 'string' && (BOT_LOCALES as readonly string[]).includes(v);

export type BotKey = keyof typeof botUz;
export const hasBotKey = (k: string): k is BotKey => k in botUz;

const cyrl = Object.fromEntries(
  Object.entries(botUz).map(([k, v]) => [k, toCyrillic(v)]),
) as Record<BotKey, string>;
const CATALOGS: Record<BotLocale, Record<BotKey, string>> = {
  uz: botUz,
  'uz-Cyrl': cyrl,
  ru: botRu,
};

/**
 * Joriy til — har bir Telegram yangilanishi (va har bir chatga yuborish)
 * `withBotLocale` ichida ishlaydi, shuning uchun matn yasaydigan funksiyalarga
 * tilni parametr qilib uzatish shart emas.
 */
const als = new AsyncLocalStorage<BotLocale>();
export const withBotLocale = <T>(locale: BotLocale, fn: () => T): T =>
  als.run(locale, fn);
export const currentBotLocale = (): BotLocale =>
  als.getStore() ?? DEFAULT_BOT_LOCALE;

/** Xabar: tayyor matn yoki joriy tilda matn yasaydigan funksiya */
export type BotMsg = string | (() => string);
export const renderMsg = (m: BotMsg): string =>
  typeof m === 'string' ? m : m();

/** Matn joriy tilda; `{param}` o'rinlari to'ldiriladi */
export function bt(
  key: BotKey,
  vars?: Record<string, string | number | null | undefined>,
): string {
  const s = CATALOGS[currentBotLocale()][key] ?? botUz[key] ?? key;
  return vars
    ? s.replace(/\{(\w+)\}/g, (m, n: string) =>
        vars[n] == null ? m : String(vars[n]),
      )
    : s;
}

/** Tugma matnini barcha tillarda tanish (pastki menyu bosilganda) */
export function matchesBotKey(text: string, key: BotKey): boolean {
  return BOT_LOCALES.some((l) => CATALOGS[l][key] === text);
}

/** Sana/son formatlari uchun Intl kodi */
export const intlOf = (l: BotLocale = currentBotLocale()) =>
  l === 'ru' ? 'ru-RU' : l === 'uz-Cyrl' ? 'uz-Cyrl-UZ' : 'uz-UZ';

/** Telegram `language_code` dan boshlang'ich til */
export function guessBotLocale(code?: string | null): BotLocale {
  const c = (code ?? '').toLowerCase();
  if (
    c.startsWith('ru') ||
    c.startsWith('kk') ||
    c.startsWith('ky') ||
    c.startsWith('tg') ||
    c.startsWith('be') ||
    c.startsWith('uk')
  )
    return 'ru';
  return 'uz';
}
