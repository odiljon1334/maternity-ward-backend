/**
 * O'zbek lotin → o'zbek kirill o'girgichi.
 *
 * Nega kerak: kirill tarjimasi qo'lda yozilsa, lotin matni o'zgarganda
 * ikkinchisi eskirib qoladi va buni hech kim sezmaydi. Shuning uchun
 * `messages/uz-cyrl.ts` fayli `messages/uz.ts` dan generatsiya qilinadi
 * (`npm run i18n:cyrl`) va natija repozitoriyga saqlanadi — ishga tushganda
 * hech narsa hisoblanmaydi, tezlikka ta'sir qilmaydi.
 *
 * Lotin→kirill yo'nalishi deyarli bir qiymatli (teskarisi — yo'q). Qoidaga
 * sig'maydigan so'zlar generatsiya skriptidagi `OVERRIDES` da yoziladi.
 */

/** O'girilmaydigan so'zlar: brendlar, qisqartmalar, texnik atamalar */
const KEEP = [
  'StaffPlusPRO',
  'Check-in',
  'check-in',
  'Fake GPS',
  'Overtime',
  'StaffPlus',
  'Telegram',
  'PDF',
  'KPI',
  'GPS',
  'Precise',
  'Unrestricted',
  'Start',
  'OK',
  'Xiaomi',
  'Redmi',
  'POCO',
  'Samsung',
  'Huawei',
  'Honor',
  'OPPO',
  'realme',
  'vivo',
  'Tecno',
  'Infinix',
  'Phone Master',
  'Play Market',
  'Play',
  'clinicuk24.com',
  'Director',
  'E-Davomat',
  'MaternityCare',
  'LexUZ',
  'Payme',
  'Click',
  // veb (PWA) qo'shimchasi
  'Face ID',
  'Chrome',
  'Safari',
  'MB',
  'KB',
  'push',
];

/**
 * Ikki harfli birikmalar — bir harflilardan oldin tekshiriladi.
 *
 * `ts → ц` va `sch → щ` ataylab yo'q: ular ruscha o'zlashmalarda
 * uchraydi, lekin o'zbekcha so'zlarni buzadi ("o'tsin" → "ўцин").
 * Bunday so'zlar `OVERRIDES` orqali beriladi.
 */
const DIGRAPHS: [string, string][] = [
  ['yo', 'ё'],
  ['yu', 'ю'],
  ['ya', 'я'],
  ['ye', 'е'],
  ['sh', 'ш'],
  ['ch', 'ч'],
];

const SINGLES: Record<string, string> = {
  a: 'а',
  b: 'б',
  c: 'с',
  d: 'д',
  f: 'ф',
  g: 'г',
  h: 'ҳ',
  i: 'и',
  j: 'ж',
  k: 'к',
  l: 'л',
  m: 'м',
  n: 'н',
  o: 'о',
  p: 'п',
  q: 'қ',
  r: 'р',
  s: 'с',
  t: 'т',
  u: 'у',
  v: 'в',
  w: 'в',
  x: 'х',
  y: 'й',
  z: 'з',
};

/** Barcha apostrof turlari bitta ko'rinishga keltiriladi */
const APOSTROPHES = /[ʻʼ‘’`´']/g;

const CYRILLIC_LETTER = /[Ѐ-ӿ]/;
const CYRILLIC_VOWELS = 'аеёиоуўэюяы';
const LATIN_LETTER = /[a-z]/;

/** Mos kelgan lotin bo'lagining registrini kirill natijasiga ko'chiradi */
function applyCase(latin: string, cyrillic: string): string {
  const letters = latin.replace(APOSTROPHES, '');
  if (!letters) return cyrillic;
  const isUpper =
    letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  if (isUpper && letters.length > 1) return cyrillic.toUpperCase();
  const first = letters[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return cyrillic[0].toUpperCase() + cyrillic.slice(1);
  }
  return cyrillic;
}

function transliterateWords(input: string): string {
  const src = input.replace(APOSTROPHES, "'");
  let out = '';
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    const lower = ch.toLowerCase();

    // ── o' → ў, g' → ғ ────────────────────────────────────────────────
    if ((lower === 'o' || lower === 'g') && src[i + 1] === "'") {
      out += applyCase(ch, lower === 'o' ? 'ў' : 'ғ');
      i += 2;
      continue;
    }

    // ── Tutuq belgisi: ma'lumot → маълумот ────────────────────────────
    if (ch === "'") {
      const prev = src[i - 1] ?? '';
      const next = src[i + 1] ?? '';
      const insideWord =
        LATIN_LETTER.test(prev.toLowerCase()) &&
        LATIN_LETTER.test(next.toLowerCase());
      out += insideWord ? 'ъ' : "'";
      i += 1;
      continue;
    }

    // ── Birikmalar ────────────────────────────────────────────────────
    const digraph = DIGRAPHS.find(([latin]) => {
      if (src.slice(i, i + latin.length).toLowerCase() !== latin) return false;
      // "yo'q" → "йўқ": bu yerda `yo` birikma emas, chunki `o'` — alohida
      // harf. Shuning uchun oxiri o/g bo'lgan birikma apostrof oldida
      // ishlamaydi va `y` bir harf sifatida o'giriladi.
      const last = latin[latin.length - 1];
      return !(src[i + latin.length] === "'" && (last === 'o' || last === 'g'));
    });
    if (digraph) {
      out += applyCase(src.slice(i, i + digraph[0].length), digraph[1]);
      i += digraph[0].length;
      continue;
    }

    // ── e: so'z boshida va unlidan keyin — э, undoshdan keyin — е ─────
    //    erkak → эркак, kech → кеч, maishiy → маишэ… (unlidan keyin э)
    if (lower === 'e') {
      const prev = out[out.length - 1] ?? '';
      const afterConsonant =
        CYRILLIC_LETTER.test(prev) &&
        !CYRILLIC_VOWELS.includes(prev.toLowerCase());
      out += applyCase(ch, afterConsonant ? 'е' : 'э');
      i += 1;
      continue;
    }

    const single = SINGLES[lower];
    if (single) {
      out += applyCase(ch, single);
      i += 1;
      continue;
    }

    // Raqam, tinish belgisi, kirill harf — o'zgarishsiz
    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Matnni kirillga o'giradi. `{param}` o'rin egalari, havolalar va `KEEP`
 * ro'yxatidagi so'zlar tegilmaydi.
 */
export function toCyrillic(input: string): string {
  const frozen: string[] = [];
  const freeze = (text: string): string => {
    frozen.push(text);
    // \u0000 matnlarda uchramaydi — xavfsiz ajratgich
    return `\u0000${frozen.length - 1}\u0000`;
  };

  let work = input;

  // 1) {param} o'rin egalari
  work = work.replace(/\{[A-Za-z0-9_]+\}/g, freeze);

  // 1b) HTML teglar, &entity; va /buyruqlar (bot xabarlari)
  work = work.replace(/<[^>]+>|&[a-z#0-9]+;|(?<![\w/])\/[a-z_]+/g, freeze);

  // 2) Havolalar, pochta, @foydalanuvchi
  work = work.replace(
    /https?:\/\/\S+|[\w.+-]+@[\w-]+\.[\w.]+|@[A-Za-z0-9_]{3,}/g,
    freeze,
  );

  // 3) Brend va qisqartmalar — uzunidan boshlab, qism-moslik bo'lmasin
  for (const word of [...KEEP].sort((a, b) => b.length - a.length)) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    work = work.replace(new RegExp(escaped, 'g'), freeze);
  }

  work = transliterateWords(work);

  return work.replace(
    /\u0000(\d+)\u0000/g,
    (_, n: string) => frozen[Number(n)] ?? '',
  );
}
