import type * as ExcelJS from 'exceljs';
import dayjs from 'dayjs';

/**
 * Rasmiy hisobot oxiri: "<lavozim> — ____ (imzo) — F.I.Sh.", ostida muhr (M.O.)
 * joyi va sana. `row` — blok boshlanadigan qator, `n` — jadval ustunlari soni.
 */
export function addSignatureBlock(
  ws: ExcelJS.Worksheet,
  row: number,
  n: number,
  signerTitle: string,
  signerName: string,
) {
  const third = Math.max(1, Math.floor(n / 3));
  const cell = (c: number, to: number, value: string) => {
    if (to > c) ws.mergeCells(row, c, row, to);
    const x = ws.getCell(row, c);
    x.value = value;
    return x;
  };
  cell(1, third, signerTitle).font = { bold: true, size: 12 };
  cell(
    third + 1,
    Math.max(third + 1, n - third),
    '______________________ (imzo)',
  ).alignment = { horizontal: 'center' };
  if (n - third + 1 > third + 1) {
    const name = cell(
      n - third + 1,
      n,
      signerName || '______________________ (F.I.Sh.)',
    );
    name.font = { bold: true, size: 12 };
    name.alignment = { horizontal: 'right' };
  }
  if (third > 1) ws.mergeCells(row + 2, 1, row + 2, third);
  ws.getCell(row + 2, 1).value = "M.O. (muhr o'rni)";
  ws.getCell(row + 2, 1).font = { italic: true, color: { argb: 'FF666666' } };
  ws.getRow(row + 2).height = 60;
  ws.getCell(row + 3, 1).value = `Sana: ${dayjs().format('DD.MM.YYYY')}`;
  ws.getCell(row + 3, 1).font = { size: 9, color: { argb: 'FF666666' } };
}
