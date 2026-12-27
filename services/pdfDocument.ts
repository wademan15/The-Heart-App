/**
 * Minimal dependency-free vector PDF writer.
 * Uses millimetre coordinates from the top-left, built-in Helvetica / Helvetica-Bold
 * with WinAnsiEncoding, reusable Form XObjects, and exact xref byte offsets.
 */

const MM_TO_PT = 72 / 25.4;

// Standard Adobe AFM glyph widths (1/1000 em) for ASCII 32..126.
const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
];

const HELVETICA_BOLD_WIDTHS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584
];

export type TextAlign = 'left' | 'right' | 'center';

export interface TextOptions {
  bold?: boolean;
  align?: TextAlign;
}

export interface PdfFormXObject {
  readonly name: string;
  readonly widthMm: number;
  readonly heightMm: number;
}

/** Formats a number to at most 3 decimal places without scientific notation or "-0". */
function fmt(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  if (r === 0) return '0';
  return String(r);
}

/** Maps a Unicode code point to a WinAnsi/Latin-1 byte, or '?' (0x3F) if outside printable Latin-1. */
function toLatin1Byte(cp: number): number {
  if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) {
    return cp;
  }
  return 0x3f;
}

/** Escapes a string as a pure-ASCII PDF literal string body (WinAnsiEncoding octal escapes for 0xA0..0xFF). */
function escapePdfString(text: string): string {
  let out = '';
  for (const ch of text) {
    const b = toLatin1Byte(ch.codePointAt(0) ?? 0x3f);
    if (b === 0x5c) {
      out += '\\\\';
    } else if (b === 0x28) {
      out += '\\(';
    } else if (b === 0x29) {
      out += '\\)';
    } else if (b >= 0xa0) {
      out += `\\${b.toString(8).padStart(3, '0')}`;
    } else {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

/** Measures the width of a string in millimetres using Helvetica AFM metrics. */
export function measureHelveticaMm(text: string, sizePt: number, bold = false): number {
  const table = bold ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
  let units = 0;
  for (const ch of text) {
    const b = toLatin1Byte(ch.codePointAt(0) ?? 0x3f);
    if (b >= 32 && b <= 126) {
      units += table[b - 32];
    } else {
      units += 556;
    }
  }
  return (units * sizePt) / (1000 * MM_TO_PT);
}

/** Drawing surface in millimetre coordinates measured from its top-left corner. */
export class PdfCanvas {
  private readonly heightMm: number;
  private readonly ops: string[] = [];
  private readonly usedXObjects = new Set<string>();

  constructor(heightMm: number) {
    this.heightMm = heightMm;
  }

  private px(xMm: number): string {
    return fmt(xMm * MM_TO_PT);
  }

  private py(yMm: number): string {
    return fmt((this.heightMm - yMm) * MM_TO_PT);
  }

  save(): void {
    this.ops.push('q');
  }

  restore(): void {
    this.ops.push('Q');
  }

  setStrokeColor(r: number, g: number, b: number): void {
    this.ops.push(`${fmt(r)} ${fmt(g)} ${fmt(b)} RG`);
  }

  setFillColor(r: number, g: number, b: number): void {
    this.ops.push(`${fmt(r)} ${fmt(g)} ${fmt(b)} rg`);
  }

  setLineWidth(widthMm: number): void {
    this.ops.push(`${fmt(widthMm * MM_TO_PT)} w`);
  }

  /** Line join: 0 = miter, 1 = round, 2 = bevel. */
  setLineJoin(join: 0 | 1 | 2): void {
    this.ops.push(`${join} j`);
  }

  /** Line cap: 0 = butt, 1 = round, 2 = square. */
  setLineCap(cap: 0 | 1 | 2): void {
    this.ops.push(`${cap} J`);
  }

  clipRect(xMm: number, yMm: number, wMm: number, hMm: number): void {
    const xPt = this.px(xMm);
    const yPt = this.py(yMm + hMm);
    const wPt = fmt(wMm * MM_TO_PT);
    const hPt = fmt(hMm * MM_TO_PT);
    this.ops.push(`${xPt} ${yPt} ${wPt} ${hPt} re W n`);
  }

  rect(xMm: number, yMm: number, wMm: number, hMm: number, mode: 'stroke' | 'fill' | 'fillStroke' = 'stroke'): void {
    const xPt = this.px(xMm);
    const yPt = this.py(yMm + hMm);
    const wPt = fmt(wMm * MM_TO_PT);
    const hPt = fmt(hMm * MM_TO_PT);
    const op = mode === 'fill' ? 'f' : mode === 'fillStroke' ? 'B' : 'S';
    this.ops.push(`${xPt} ${yPt} ${wPt} ${hPt} re ${op}`);
  }

  line(x1Mm: number, y1Mm: number, x2Mm: number, y2Mm: number): void {
    this.ops.push(`${this.px(x1Mm)} ${this.py(y1Mm)} m ${this.px(x2Mm)} ${this.py(y2Mm)} l S`);
  }

  /** Strokes a multi-point path without allocating intermediate point objects. */
  polyline(xsMm: ArrayLike<number>, ysMm: ArrayLike<number>, count = xsMm.length): void {
    if (count < 2) return;
    const segs: string[] = new Array(count + 1);
    segs[0] = `${this.px(xsMm[0])} ${this.py(ysMm[0])} m`;
    for (let i = 1; i < count; i++) {
      segs[i] = `${this.px(xsMm[i])} ${this.py(ysMm[i])} l`;
    }
    segs[count] = 'S';
    this.ops.push(segs.join('\n'));
  }

  /** Draws text with baseline at yMm from the top-left. */
  text(str: string, xMm: number, yMm: number, sizePt: number, opts: TextOptions = {}): void {
    const bold = Boolean(opts.bold);
    const align = opts.align ?? 'left';
    let drawX = xMm;
    if (align === 'right') {
      drawX -= measureHelveticaMm(str, sizePt, bold);
    } else if (align === 'center') {
      drawX -= measureHelveticaMm(str, sizePt, bold) * 0.5;
    }
    const font = bold ? '/F2' : '/F1';
    this.ops.push(`BT ${font} ${fmt(sizePt)} Tf ${this.px(drawX)} ${this.py(yMm)} Td (${escapePdfString(str)}) Tj ET`);
  }

  /** Places a reusable Form XObject with its top-left corner at (xMm, yMm). */
  drawXObject(xobj: PdfFormXObject, xMm: number, yMm: number): void {
    this.usedXObjects.add(xobj.name);
    const blX = this.px(xMm);
    const blY = this.py(yMm + xobj.heightMm);
    this.ops.push(`q 1 0 0 1 ${blX} ${blY} cm /${xobj.name} Do Q`);
  }

  /** Serializes drawing operators as a pure-ASCII string. */
  toStreamString(): string {
    return this.ops.join('\n');
  }

  /** Names of Form XObjects referenced by this canvas. */
  getUsedXObjects(): string[] {
    return Array.from(this.usedXObjects);
  }
}

interface StoredXObject {
  name: string;
  widthMm: number;
  heightMm: number;
  stream: string;
}

interface StoredPage {
  widthMm: number;
  heightMm: number;
  canvas: PdfCanvas;
}

/** Encodes a pure-ASCII string into bytes. */
function asciiBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

export class PdfDocument {
  private readonly title: string;
  private readonly xObjects: StoredXObject[] = [];
  private readonly pages: StoredPage[] = [];

  constructor(title = '') {
    this.title = title;
  }

  /** Registers a reusable Form XObject drawn in mm coordinates from its top-left corner. */
  createFormXObject(widthMm: number, heightMm: number, draw: (canvas: PdfCanvas) => void): PdfFormXObject {
    const name = `XG${this.xObjects.length + 1}`;
    const canvas = new PdfCanvas(heightMm);
    draw(canvas);
    this.xObjects.push({ name, widthMm, heightMm, stream: canvas.toStreamString() });
    return { name, widthMm, heightMm };
  }

  /** Adds a new page and returns its drawing canvas. */
  addPage(widthMm: number, heightMm: number): PdfCanvas {
    const canvas = new PdfCanvas(heightMm);
    this.pages.push({ widthMm, heightMm, canvas });
    return canvas;
  }

  /** Serializes the full PDF document with exact byte offsets in the xref table. */
  toBytes(): Uint8Array<ArrayBuffer> {
    const chunks: Uint8Array[] = [];
    let bytePos = 0;
    const pushBytes = (bytes: Uint8Array): void => {
      chunks.push(bytes);
      bytePos += bytes.length;
    };
    const pushAscii = (str: string): void => {
      pushBytes(asciiBytes(str));
    };

    // Object numbering:
    // 1: Catalog, 2: Pages, 3: Info, 4: Helvetica (/F1), 5: Helvetica-Bold (/F2),
    // 6..(5+X): Form XObjects, then pairs of (contentStream, page) for each page.
    const xObjectIdByName = new Map<string, number>();
    let nextObjId = 6;
    for (let i = 0; i < this.xObjects.length; i++) {
      xObjectIdByName.set(this.xObjects[i].name, nextObjId++);
    }
    const pageObjIds: number[] = [];
    const pageContentIds: number[] = [];
    for (let i = 0; i < this.pages.length; i++) {
      pageContentIds.push(nextObjId++);
      pageObjIds.push(nextObjId++);
    }
    const totalObjects = nextObjId - 1;
    const offsets = new Array<number>(totalObjects + 1).fill(0);

    const writeObject = (id: number, body: string): void => {
      offsets[id] = bytePos;
      pushAscii(`${id} 0 obj\n${body}\nendobj\n`);
    };

    // Header + binary comment marker per PDF 1.4 spec.
    pushAscii('%PDF-1.4\n');
    pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    writeObject(1, '<< /Type /Catalog /Pages 2 0 R >>');
    const kidsRef = pageObjIds.map(id => `${id} 0 R`).join(' ');
    writeObject(2, `<< /Type /Pages /Kids [${kidsRef}] /Count ${this.pages.length} >>`);
    writeObject(3, `<< /Title (${escapePdfString(this.title)}) /Producer (The HeART App) >>`);
    writeObject(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    writeObject(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

    for (let i = 0; i < this.xObjects.length; i++) {
      const xo = this.xObjects[i];
      const id = xObjectIdByName.get(xo.name)!;
      const wPt = fmt(xo.widthMm * MM_TO_PT);
      const hPt = fmt(xo.heightMm * MM_TO_PT);
      writeObject(
        id,
        `<< /Type /XObject /Subtype /Form /BBox [0 0 ${wPt} ${hPt}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Length ${xo.stream.length} >>\nstream\n${xo.stream}\nendstream`
      );
    }

    for (let i = 0; i < this.pages.length; i++) {
      const page = this.pages[i];
      const contentId = pageContentIds[i];
      const pageId = pageObjIds[i];
      const stream = page.canvas.toStreamString();
      writeObject(contentId, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);

      const usedNames = page.canvas.getUsedXObjects();
      const xobjEntry =
        usedNames.length > 0
          ? ` /XObject << ${usedNames.map(n => `/${n} ${xObjectIdByName.get(n)!} 0 R`).join(' ')} >>`
          : '';
      const wPt = fmt(page.widthMm * MM_TO_PT);
      const hPt = fmt(page.heightMm * MM_TO_PT);
      writeObject(
        pageId,
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >>${xobjEntry} >> /Contents ${contentId} 0 R >>`
      );
    }

    // Xref table: every entry is strictly 20 bytes ("oooooooooo ggggg n \n").
    const xrefOffset = bytePos;
    pushAscii(`xref\n0 ${totalObjects + 1}\n`);
    pushAscii('0000000000 65535 f \n');
    for (let id = 1; id <= totalObjects; id++) {
      pushAscii(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    }

    pushAscii(
      `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
    );

    const out = new Uint8Array(bytePos);
    let cursor = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], cursor);
      cursor += chunks[i].length;
    }
    return out;
  }
}
