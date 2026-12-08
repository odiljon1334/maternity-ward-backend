import { toCyrillic } from '../../telegram/i18n/translit';
import { ERRORS_RU, ERROR_TEMPLATES_RU } from './errors.ru';
import { NOTIFY_RU, NOTIFY_TEMPLATES_RU } from './notify.ru';

export type ApiLocale = 'uz' | 'uz-Cyrl' | 'ru';
export const isApiLocale = (v: unknown): v is ApiLocale =>
  v === 'uz' || v === 'ru' || v === 'uz-Cyrl';

/** `x-locale` sarlavhasidan til (noma'lum bo'lsa — o'zbekcha) */
export function apiLocaleOf(header: unknown): ApiLocale {
  const v = Array.isArray(header) ? header[0] : header;
  return isApiLocale(v) ? v : 'uz';
}

/** ' ‘ ’ ʼ ` — kodda aralash yozilgan; solishtirishda bir xil */
const norm = (s: string) => s.replace(/[‘’ʼ`]/g, "'").trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EXACT = new Map(
  Object.entries({ ...NOTIFY_RU, ...ERRORS_RU }).map(([uz, ru]) => [
    norm(uz),
    { uz: uz.trim(), ru },
  ]),
);
const TEMPLATES = [...NOTIFY_TEMPLATES_RU, ...ERROR_TEMPLATES_RU].map(
  ([uz, ru]) => ({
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
  }),
);

const fill = (tpl: string, vals: string[]) =>
  tpl.replace(/\{(\d)\}/g, (m, n: string) => vals[Number(n)] ?? m);

/** Bitta qator; topilmasa null. Qiymatlar (oy, sabab...) 2 qavatgacha qayta o'giriladi */
function one(msg: string, locale: ApiLocale, depth: number): string | null {
  const key = norm(msg);
  if (!key) return null;
  const lead = /^\s*/.exec(msg)![0];
  const trail = /\s*$/.exec(msg)![0];
  const hit = EXACT.get(key);
  if (hit)
    return lead + (locale === 'ru' ? hit.ru : toCyrillic(hit.uz)) + trail;
  for (const t of TEMPLATES) {
    const m = t.re.exec(key);
    if (!m) continue;
    const vals: string[] = [];
    t.order.forEach((n, i) => {
      const v = m[i + 1];
      vals[n] = depth < 2 ? (one(v, locale, depth + 1) ?? v) : v;
    });
    return lead + fill(locale === 'ru' ? t.ru : toCyrillic(t.uz), vals) + trail;
  }
  return null;
}

/**
 * O'zbekcha matnni (xato yoki bildirishnoma) tanlangan tilga o'giradi.
 * Ko'p qatorli matn qatorma-qator o'giriladi. Katalogda yo'q matn
 * (inglizcha, texnik) o'zgarmaydi — kirillga ham o'girilmaydi.
 */
export function translateText(msg: string, locale: ApiLocale): string {
  if (locale === 'uz' || typeof msg !== 'string') return msg;
  if (msg.includes('\n'))
    return msg
      .split('\n')
      .map((l) => one(l, locale, 0) ?? l)
      .join('\n');
  return one(msg, locale, 0) ?? msg;
}

/** Eski nom */
export const translateError = translateText;
