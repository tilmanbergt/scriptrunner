/**
 * Plain text as fixed-height rows (docs/dev/history/technical-design-files-on-device.md §6.4): the viewer
 * decides where every line wraps, so each row is one line on screen and a page holds exactly
 * floor(height / row height) rows. Nothing is guessed from a character count, so nothing is cut off.
 * The font is monospace; `cols` comes from the measured width. Pure.
 */

/** How a row is drawn: plain, bold (an error in the log) or muted (a trace line). */
export type RowTone = 'plain' | 'bold' | 'muted';

export interface TextLine {
  text: string;
  tone?: RowTone;
}

export interface TextRow {
  /** Position in the row list, from 0 (a stable key). */
  index: number;
  /** The line's number (from 1) on its first row; null on the rows it wraps onto. */
  lineNo: number | null;
  text: string;
  tone: RowTone;
}

/** Spaces a tab stands for: to the next multiple of this. */
export const TAB_WIDTH = 4;
/** A row breaks at a space only if the space lies in the row's second half; otherwise it breaks hard. */
const SOFT_BREAK_FROM = 0.5;

/** The text without a leading byte-order mark, split at \r\n, \n or \r. Empty lines stay. */
export function splitLines(text: string): string[] {
  return text.replace(/^﻿/, '').split(/\r\n|\n|\r/);
}

/**
 * Columns a character takes in a monospace font: 2 for East Asian wide and fullwidth characters and
 * most emoji, 0 for combining marks and zero-width characters, 1 for everything else.
 */
export function charColumns(code: number): number {
  if (code === 0x200b || code === 0x200c || code === 0x200d || code === 0xfeff) {return 0;}
  if ((code >= 0x0300 && code <= 0x036f) || (code >= 0xfe00 && code <= 0xfe0f) || (code >= 0x20d0 && code <= 0x20ff)) {return 0;}
  if (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa000 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x1f900 && code <= 0x1f9ff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  ) {return 2;}
  return 1;
}

/** Tabs as spaces to the next multiple of TAB_WIDTH, counted in columns from the line's start. */
export function expandTabs(line: string): string {
  if (!line.includes('\t')) {return line;}
  let out = '';
  let col = 0;
  for (const ch of line) {
    if (ch === '\t') {
      const n = TAB_WIDTH - (col % TAB_WIDTH);
      out += ' '.repeat(n);
      col += n;
    } else {
      out += ch;
      col += charColumns(ch.codePointAt(0)!);
    }
  }
  return out;
}

/**
 * One line (tabs already expanded) cut into pieces of at most `cols` columns: at the last space in a
 * piece's second half if there is one (the space stays at the end of its piece), else hard. Joining the
 * pieces gives the line back. An empty line is one empty piece.
 */
export function wrapLine(line: string, cols: number): string[] {
  const width = Math.max(1, Math.floor(cols));
  const pieces: string[] = [];
  let chars: string[] = [];
  let used = 0;
  for (const ch of line) {
    const w = charColumns(ch.codePointAt(0)!);
    if (used + w > width && chars.length > 0) {
      let cut = chars.length;
      for (let i = chars.length - 1; i >= Math.ceil(chars.length * SOFT_BREAK_FROM); i--) {
        if (chars[i] === ' ') {
          cut = i + 1;
          break;
        }
      }
      pieces.push(chars.slice(0, cut).join(''));
      chars = chars.slice(cut);
      used = chars.reduce((n, c) => n + charColumns(c.codePointAt(0)!), 0);
    }
    chars.push(ch);
    used += w;
  }
  pieces.push(chars.join(''));
  return pieces;
}

/** Every line as rows of at most `cols` columns; the number on each line's first row only. */
export function toRows(lines: readonly TextLine[], cols: number): TextRow[] {
  const rows: TextRow[] = [];
  lines.forEach((line, i) => {
    const tone = line.tone ?? 'plain';
    wrapLine(expandTabs(line.text), cols).forEach((text, j) => rows.push({index: rows.length, lineNo: j === 0 ? i + 1 : null, text, tone}));
  });
  return rows;
}

/** Why a file can't be shown as text: "binary" (a NUL in its first 8 KB, or > 10 % undecodable), "empty", or null. */
export function textProblem(text: string): 'binary' | 'empty' | null {
  if (text.length === 0) {return 'empty';}
  const head = text.slice(0, 8192);
  if (head.includes('\u0000')) {return 'binary';}
  let bad = 0;
  for (let i = 0; i < head.length; i++) {if (head.charCodeAt(i) === 0xfffd) {bad++;}}
  return bad > head.length / 10 ? 'binary' : null;
}

/** Columns that fit in `widthPx` at `charWidthPx` per column, one kept free as a margin; at least 10. */
export function columnsFor(widthPx: number, charWidthPx: number): number {
  if (!(widthPx > 0) || !(charWidthPx > 0)) {return 10;}
  return Math.max(10, Math.floor(widthPx / charWidthPx) - 1);
}
