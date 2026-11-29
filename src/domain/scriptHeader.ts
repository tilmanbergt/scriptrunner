/**
 * The comment header of a script (docs/dev/history/technical-design-mvp.md §1 R1):
 *
 *   // @name Frame every page
 *   // @desc Proposes a small rectangle on every page.
 *
 * Only leading `//` lines count; the first other line ends the header. Unknown keys are kept, so
 * later keys (@read, @add, @param) don't need a parser change here. Pure.
 */

export interface ScriptHeader {
  name: string | null;
  desc: string | null;
  /** Every key as written, last value wins: {name: '…', desc: '…', read: 'all'}. */
  fields: Record<string, string>;
}

const HEADER_LINE = /^\s*\/\/\s*@([A-Za-z][\w-]*)\s*(.*)$/;

export function parseScriptHeader(source: string): ScriptHeader {
  const fields: Record<string, string> = {};
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') {continue;}
    if (!line.startsWith('//')) {break;}
    const m = HEADER_LINE.exec(line);
    if (m) {fields[m[1].toLowerCase()] = m[2].trim();}
  }
  return {name: fields.name || null, desc: fields.desc || null, fields};
}

/** "frame-every-page.js" → "Frame every page" when the script has no @name. */
export function fallbackName(fileName: string): string {
  const stem = fileName.replace(/\.js$/i, '').replace(/[-_]+/g, ' ').trim();
  return stem ? stem.charAt(0).toUpperCase() + stem.slice(1) : fileName;
}

/** Script file names SuperRunner accepts; the native module checks the same pattern (§3.5). */
export const SCRIPT_NAME = /^[A-Za-z0-9 ._-]{1,80}\.js$/;
