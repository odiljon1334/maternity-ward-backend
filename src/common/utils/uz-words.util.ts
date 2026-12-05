const ONES = ['', 'bir', 'ikki', 'uch', "to'rt", 'besh', 'olti', 'yetti', 'sakkiz', "to'qqiz"];
const TENS = ['', "o'n", 'yigirma', "o'ttiz", 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', "to'qson"];
const SCALES = ['', 'ming', 'million', 'milliard'];

function triple(n: number): string[] {
  const out: string[] = [];
  const h = Math.floor(n / 100);
  if (h) out.push(ONES[h], 'yuz');
  const t = Math.floor((n % 100) / 10);
  if (t) out.push(TENS[t]);
  if (n % 10) out.push(ONES[n % 10]);
  return out;
}

/** Butun sonni o'zbekcha so'z bilan yozadi: 1 500 000 → "bir million besh yuz ming" */
export function uzNumberToWords(value: number): string {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return 'nol';
  const parts: string[] = [];
  for (let i = 0; n > 0 && i < SCALES.length; i++, n = Math.floor(n / 1000)) {
    const chunk = n % 1000;
    if (chunk) parts.unshift([...triple(chunk), SCALES[i]].filter(Boolean).join(' '));
  }
  return parts.join(' ');
}
