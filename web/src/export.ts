// Exports for the analytics pages: CSV files, Excel workbooks (built in
// xlsx.ts, loaded only when someone exports) and file downloads.

/** A date and time, shown in local time. */
export interface DateTimeCell {
  dt: string | Date;
}
/** A calendar date stored as UTC midnight (target dates), or "YYYY-MM-DD". */
export interface DayCell {
  day: string | Date;
}
export type Cell = string | number | boolean | null | undefined | DateTimeCell | DayCell;

export interface Sheet {
  /** tab name (shortened and cleaned for Excel) */
  name: string;
  /** lines above the table: the first is the title */
  intro?: string[];
  headers: string[];
  rows: Cell[][];
  /** column widths in characters */
  widths?: number[];
}

const pad = (n: number) => String(n).padStart(2, '0');
const localStamp = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** A cell as plain text (CSV and anywhere a string is needed). */
export function cellText(c: Cell): string {
  if (c === null || c === undefined) return '';
  if (typeof c === 'boolean') return c ? 'Yes' : 'No';
  if (typeof c === 'object' && 'dt' in c) return localStamp(new Date(c.dt));
  if (typeof c === 'object' && 'day' in c) return new Date(c.day).toISOString().slice(0, 10);
  return String(c);
}

/** CSV text (with a BOM, so Excel reads accents and peso signs correctly). */
export function toCsv(headers: string[], rows: Cell[][]): string {
  const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  // a leading = + - @ would be run as a formula when opened in a spreadsheet
  const safe = (v: string) => (/^[=+\-@]/.test(v) && Number.isNaN(Number(v)) ? `'${v}` : v);
  const line = (r: Cell[]) => r.map((c) => esc(safe(cellText(c)))).join(',');
  return '﻿' + [line(headers), ...rows.map(line)].join('\r\n');
}

export function download(fileName: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(fileName: string, headers: string[], rows: Cell[][]) {
  download(fileName.endsWith('.csv') ? fileName : `${fileName}.csv`, toCsv(headers, rows), 'text/csv;charset=utf-8');
}

export async function downloadXlsx(fileName: string, sheets: Sheet[]) {
  const { buildXlsx } = await import('./xlsx');
  download(
    fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`,
    buildXlsx(sheets) as Uint8Array<ArrayBuffer>,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
}

/** "facilitrack-analytics_2026-10-31_to_2026-11-29". */
export function fileStem(base: string, from?: string, to?: string) {
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return from && to ? `${slug}_${from}_to_${to}` : slug;
}
