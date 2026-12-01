import { CVSU_LOGO_PNG } from './cvsu-logo';

// The CvSU letterhead used on the campus's paper forms (e.g. the GSO Job
// Request Form, PPLS-QF-02): the university seal beside four centred lines,
// "Republic of the Philippines / CAVITE STATE UNIVERSITY / Imus Campus /
// Imus City, Cavite", then the office. Shared by every printed form.

const LOGO_W = 250;
const LOGO_H = 223;

export const LETTERHEAD_LINES = [
  { text: 'Republic of the Philippines', font: 'Helvetica', size: 9.5 },
  { text: 'CAVITE STATE UNIVERSITY', font: 'Times-Bold', size: 15 },
  { text: 'Imus Campus', font: 'Helvetica-Bold', size: 10 },
  { text: 'Imus City, Cavite', font: 'Helvetica', size: 9.5 },
] as const;

/**
 * Draws the letterhead centred across [left, left + width], starting at
 * [top]. Returns the y below it.
 */
export function drawLetterhead(doc: PDFKit.PDFDocument, left: number, width: number, top = 40): number {
  const logoH = 56;
  const logoW = (logoH * LOGO_W) / LOGO_H;
  const gap = 12;
  const lineGap = 1.5;

  const textW = Math.max(
    ...LETTERHEAD_LINES.map((l) => doc.font(l.font).fontSize(l.size).widthOfString(l.text)),
  );
  const textH = LETTERHEAD_LINES.reduce(
    (h, l) => h + doc.font(l.font).fontSize(l.size).currentLineHeight() + lineGap,
    -lineGap,
  );
  const groupW = logoW + gap + textW;
  const x = left + (width - groupW) / 2;
  const blockH = Math.max(logoH, textH);

  doc.image(CVSU_LOGO_PNG, x, top + (blockH - logoH) / 2, { width: logoW, height: logoH });

  let y = top + (blockH - textH) / 2;
  for (const l of LETTERHEAD_LINES) {
    doc
      .font(l.font)
      .fontSize(l.size)
      .fillColor('#000000')
      .text(l.text, x + logoW + gap, y, { width: textW, align: 'center', lineBreak: false });
    y += doc.currentLineHeight() + lineGap;
  }
  return top + blockH;
}
