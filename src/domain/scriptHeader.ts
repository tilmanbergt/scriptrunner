/**
 * The comment header of a script (docs/dev/history/technical-design-mvp.md §1 R1, technical-design-0.2.md §4):
 *
 *   // @name Frame every page
 *   // @desc Proposes a small rectangle on every page.
 *   // @change rect
 *
 * Only leading `//` lines count; the first other line ends the header. `fields` keeps the last value
 * per key; `lines` keeps every header line in order with its line number, for keys that may repeat
 * (`@change`, `@use`). Pure.
 */
import {
  CHANGE_KINDS,
  DELETE_KINDS,
  defaultRights,
  parseEntry,
  parseOutputPlaces,
  parsePlaces,
  Rights,
  OWN_OUTPUT,
} from './rights';

export interface HeaderLine {
  key: string;
  value: string;
  /** 1-based script line. */
  line: number;
}

export interface ScriptHeader {
  name: string | null;
  desc: string | null;
  /** Every key as written, last value wins: {name: '…', desc: '…', read: 'all'}. */
  fields: Record<string, string>;
  /** Every header line in order. */
  lines: HeaderLine[];
}

const HEADER_LINE = /^\s*\/\/\s*@([A-Za-z][\w-]*)\s*(.*)$/;

export function parseScriptHeader(source: string): ScriptHeader {
  const fields: Record<string, string> = {};
  const lines: HeaderLine[] = [];
  const raw = source.split(/\r?\n/);
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i].trim();
    if (line === '') {continue;}
    if (!line.startsWith('//')) {break;}
    const m = HEADER_LINE.exec(line);
    if (m) {
      const key = m[1].toLowerCase();
      const value = m[2].trim();
      fields[key] = value;
      lines.push({key, value, line: i + 1});
    }
  }
  return {name: fields.name || null, desc: fields.desc || null, fields, lines};
}

export function headerList(h: ScriptHeader, key: string): HeaderLine[] {
  return h.lines.filter(l => l.key === key);
}

export type RightsResult = {ok: true; rights: Rights; declared: boolean} | {ok: false; error: string; line: number};

/**
 * The rights a script declares. No rights lines → read the current note only (and its own Outputs
 * folder). Lines of one right add up. `@add` / `@modify` (the first concept's words) are errors.
 */
export function parseRights(h: ScriptHeader): RightsResult {
  const rights = defaultRights();
  let declared = false;
  const readLines = headerList(h, 'read');
  if (readLines.length) {rights.read = [];}
  for (const l of h.lines) {
    const fail = (error: string): RightsResult => ({ok: false, error: `@${l.key}: ${error}`, line: l.line});
    switch (l.key) {
      case 'add':
      case 'modify':
        return fail('write // @change <kinds> in <places> instead (for example // @change rect)');
      case 'read': {
        const r = parsePlaces(l.value);
        if ('error' in r) {return fail(r.error);}
        rights.read.push(...r.places);
        declared = true;
        break;
      }
      case 'change': {
        const r = parseEntry(l.value, CHANGE_KINDS, 'change');
        if ('error' in r) {return fail(r.error);}
        rights.change.push(r.entry);
        declared = true;
        break;
      }
      case 'delete': {
        const r = parseEntry(l.value, DELETE_KINDS, 'delete');
        if ('error' in r) {return fail(r.error);}
        rights.delete.push(r.entry);
        declared = true;
        break;
      }
      case 'output': {
        const r = parseOutputPlaces(l.value);
        if ('error' in r) {return fail(r.error);}
        rights.output.push(...r.places);
        declared = true;
        break;
      }
    }
  }
  if (!rights.output.some(o => o.kind === 'own')) {rights.output.unshift(OWN_OUTPUT);}
  return {ok: true, rights, declared};
}

/** "frame-every-page.js" → "Frame every page" when the script has no @name. */
export function fallbackName(fileName: string): string {
  const stem = fileName.replace(/\.js$/i, '').replace(/[-_]+/g, ' ').trim();
  return stem ? stem.charAt(0).toUpperCase() + stem.slice(1) : fileName;
}

/** Script file names SuperRunner accepts; the native module checks the same pattern (§3.5). */
export const SCRIPT_NAME = /^[A-Za-z0-9 ._-]{1,80}\.js$/;
