// A small Excel (.xlsx) writer: one sheet per table, a bold frozen header
// row with filters, real dates and numbers. Loaded on demand by export.ts.
import { strToU8, zipSync } from 'fflate';
import type { Cell, Sheet } from './export';

const xml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // characters Excel refuses inside XML
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

// column letters: 0 -> A, 26 -> AA
const col = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : col(Math.floor(i / 26) - 1) + col(i % 26));

// Excel serial day number; date-times in the viewer's local time
const serialLocal = (d: Date) => (d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000 + 25569;
const serialUtcDay = (d: Date) => Math.floor(d.getTime() / 86_400_000) + 25569;

// style ids (cellXfs order in styles.xml)
const S = { plain: 0, header: 1, dateTime: 2, day: 3, title: 4, note: 5 };

function cellXml(ref: string, c: Cell, style?: number): string {
  if (c === null || c === undefined || c === '') return style ? `<c r="${ref}" s="${style}"/>` : '';
  if (typeof c === 'number' && Number.isFinite(c)) return `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${c}</v></c>`;
  if (typeof c === 'object' && 'dt' in c) {
    const d = new Date(c.dt);
    return Number.isNaN(d.getTime()) ? '' : `<c r="${ref}" s="${S.dateTime}"><v>${serialLocal(d)}</v></c>`;
  }
  if (typeof c === 'object' && 'day' in c) {
    const d = new Date(c.day);
    return Number.isNaN(d.getTime()) ? '' : `<c r="${ref}" s="${S.day}"><v>${serialUtcDay(d)}</v></c>`;
  }
  const text = typeof c === 'boolean' ? (c ? 'Yes' : 'No') : String(c);
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
}

function sheetXml(sheet: Sheet): string {
  const intro = sheet.intro ?? [];
  const headerRow = intro.length ? intro.length + 2 : 1; // a blank line after the intro
  const lastRow = headerRow + sheet.rows.length;
  const lastCol = col(Math.max(0, sheet.headers.length - 1));

  const rows: string[] = [];
  intro.forEach((line, i) => {
    rows.push(`<row r="${i + 1}">${cellXml(`A${i + 1}`, line, i === 0 ? S.title : S.note)}</row>`);
  });
  rows.push(
    `<row r="${headerRow}">${sheet.headers.map((h, i) => cellXml(`${col(i)}${headerRow}`, h, S.header)).join('')}</row>`,
  );
  sheet.rows.forEach((r, i) => {
    const n = headerRow + 1 + i;
    rows.push(`<row r="${n}">${r.map((c, j) => cellXml(`${col(j)}${n}`, c)).join('')}</row>`);
  });

  // widths: given, or from the longest text in the column (capped)
  const widths = sheet.headers.map((h, i) => {
    if (sheet.widths?.[i]) return sheet.widths[i];
    const longest = Math.max(
      h.length,
      ...sheet.rows.slice(0, 300).map((r) => {
        const c = r[i];
        if (c && typeof c === 'object') return 16;
        return c === null || c === undefined ? 0 : String(c).length;
      }),
    );
    return Math.min(48, Math.max(8, longest + 2));
  });

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${rows.join('')}</sheetData>` +
    (sheet.rows.length ? `<autoFilter ref="A${headerRow}:${lastCol}${lastRow}"/>` : '') +
    '</worksheet>'
  );
}

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts>' +
  '<fonts count="4">' +
  '<font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="14"/><name val="Calibri"/></font>' +
  '<font><i/><sz val="10"/><color rgb="FF5B6B62"/><name val="Calibri"/></font>' +
  '</fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF15964F"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="6">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

// Excel tab names: at most 31 characters, none of []:*?/\ and unique
function tabNames(sheets: Sheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((s) => {
    const base = s.name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sheet';
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 28)} ${i}`;
    used.add(name.toLowerCase());
    return name;
  });
}

export function buildXlsx(sheets: Sheet[]): Uint8Array {
  const names = tabNames(sheets);
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join('') +
        '</Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
        '<definedNames>' +
        sheets
          .map((s, i) => {
            if (!s.rows.length) return '';
            const headerRow = s.intro?.length ? s.intro.length + 2 : 1;
            const ref = `'${names[i].replace(/'/g, "''")}'!$A$${headerRow}:$${col(Math.max(0, s.headers.length - 1))}$${headerRow + s.rows.length}`;
            return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xml(ref)}</definedName>`;
          })
          .join('') +
        '</definedNames>' +
        '</workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets
          .map(
            (_, i) =>
              `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        '</Relationships>',
    ),
    'xl/styles.xml': strToU8(STYLES),
  };
  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s));
  });
  return zipSync(files, { level: 6 });
}
