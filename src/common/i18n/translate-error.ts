import { toCyrillic } from '../../telegram/i18n/translit';
import { ERRORS_RU, ERROR_TEMPLATES_RU } from './errors.ru';

export type ApiLocale = 'uz' | 'uz-Cyrl' | 'ru';

/** `x-locale` sarlavhasidan til (noma'lum bo'lsa — o'zbekcha) */
export function apiLocaleOf(header: unknown): ApiLocale {
  const v = Array.isArray(header) ? header[0] : header;
  return v === 'ru' || v === 'uz-Cyrl' ? v : 'uz';
}

/** ' ‘ ’ ʼ ` — kodda aralash yozilgan; solishtirishda bir xil */
const norm = (s: string) => s.replace(/[‘’ʼ`]/g, "'");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EXACT = new Map(
  Object.entries(ERRORS_RU).map(([uz, ru]) => [norm(uz), { uz, ru }]),
);
const TEMPLATES = ERROR_TEMPLATES_RU.map(([uz, ru]) => ({
  uz,
  ru,
  re: new RegExp(
    '^' +
      norm(uz)
        .split(/\{\d\}/)
        .map(esc)
        .join('([\\s\\S]+?)') +
      '$',
  ),
  order: [...uz.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1])),
}));

const fill = (tpl: string, vals: string[]) =>
  tpl.replace(/\{(\d)\}/g, (m, n: string) => vals[Number(n)] ?? m);

/**
 * O'zbekcha xato matnini tanlangan tilga o'giradi. Katalogda yo'q matn
 * (inglizcha, texnik) o'zgarmaydi — kirillga ham o'girilmaydi.
 */
export function translateError(msg: string, locale: ApiLocale): string {
  if (locale === 'uz' || typeof msg !== 'string') return msg;
  const key = norm(msg);
  const hit = EXACT.get(key);
  if (hit) return locale === 'ru' ? hit.ru : toCyrillic(hit.uz);
  for (const t of TEMPLATES) {
    const m = t.re.exec(key);
    if (!m) continue;
    const vals: string[] = [];
    t.order.forEach((n, i) => (vals[n] = m[i + 1]));
    return fill(locale === 'ru' ? t.ru : toCyrillic(t.uz), vals);
  }
  return msg;
}
