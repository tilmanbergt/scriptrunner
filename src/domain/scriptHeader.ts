/**
 * The comment header of a script (docs/dev/history/technical-design-mvp.md §1 R1, technical-design-0.2.md §4):
 *
 *   // @name Frame every page
 *   // @desc Proposes a small rectangle on every page.
 *   // @change elements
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
  // A long description may take several `// @desc` lines; they read as one text.
  const desc = lines.filter(l => l.key === 'desc' && l.value).map(l => l.value).join(' ');
  return {name: fields.name || null, desc: desc || null, fields, lines};
}

export function headerList(h: ScriptHeader, key: string): HeaderLine[] {
  return h.lines.filter(l => l.key === key);
}

export type RightsResult = {ok: true; rights: Rights; declared: boolean} | {ok: false; error: string; line: number};

/**
 * The rights a script declares. No rights lines → read the current note only (and its own Outputs
 * folder). Lines of one right add up. Places may be `param:<name>`; params.ts parseParams checks
 * that each names a parameter of a fitting type. `@add` / `@modify` (the first concept's words) are errors.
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
        return fail('write // @change <kinds> in <places> instead (for example // @change elements)');
      case 'read': {
        const r = parsePlaces(l.value, true);
        if ('error' in r) {return fail(r.error);}
        rights.read.push(...r.places);
        declared = true;
        break;
      }
      case 'change': {
        const r = parseEntry(l.value, CHANGE_KINDS, 'change', true);
        if ('error' in r) {return fail(r.error);}
        rights.change.push(r.entry);
        declared = true;
        break;
      }
      case 'delete': {
        const r = parseEntry(l.value, DELETE_KINDS, 'delete', true);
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

export const LIBRARY_NAME = /^[a-z][a-z0-9-]{0,40}$/;
const RIGHT_KEYS = ['read', 'change', 'delete', 'output', 'add', 'modify'];

/** The libraries a script uses: `// @use std, other`; lines add up, a name twice is one use. */
export function parseUses(h: ScriptHeader): {ok: true; names: string[]} | {ok: false; error: string; line: number} {
  const names: string[] = [];
  for (const l of headerList(h, 'use')) {
    for (const raw of l.value.split(',').map(x => x.trim()).filter(Boolean)) {
      if (!LIBRARY_NAME.test(raw)) {return {ok: false, error: `@use: "${raw}" isn't a library name (lower-case letters, digits and -)`, line: l.line};}
      if (!names.includes(raw)) {names.push(raw);}
    }
    if (!l.value.trim()) {return {ok: false, error: '@use: name the library, like // @use std', line: l.line};}
  }
  return {ok: true, names};
}

export interface LibraryHeader {
  name: string;
  version: string;
  requires: number;
}

/**
 * A library's header (libraries design §5): `@library <name>`, `@version x.y.z`, `@requires sn N`;
 * rights lines and `@use` are errors (a library acts only through the script's `sn`, LR4).
 */
export function parseLibraryHeader(h: ScriptHeader): {ok: true; header: LibraryHeader} | {ok: false; error: string; line: number} {
  for (const l of h.lines) {
    if (RIGHT_KEYS.includes(l.key) || l.key === 'use') {return {ok: false, error: `@${l.key}: a library can't declare rights or use other libraries`, line: l.line};}
  }
  const field = (key: string) => headerList(h, key)[0];
  const lib = field('library');
  const version = field('version');
  const requires = field('requires');
  if (!lib || !LIBRARY_NAME.test(lib.value)) {return {ok: false, error: '@library: name the library, like // @library std', line: lib?.line ?? 1};}
  if (!version || !/^\d+\.\d+\.\d+$/.test(version.value)) {return {ok: false, error: '@version: give the version as x.y.z', line: version?.line ?? 1};}
  const m = requires ? /^sn\s+(\d+)$/.exec(requires.value) : null;
  if (!m) {return {ok: false, error: '@requires: give the script API level, like // @requires sn 2', line: requires?.line ?? 1};}
  return {ok: true, header: {name: lib.value, version: version.value, requires: Number(m[1])}};
}

/** "frame-every-page.js" (or "….js.txt", "Examples/frame-every-page.js") → "Frame every page" when the script has no @name. */
export function fallbackName(fileName: string): string {
  const stem = fileName.replace(/^.*\//, '').replace(/\.js(\.txt)?$/i, '').replace(/[-_]+/g, ' ').trim();
  return stem ? stem.charAt(0).toUpperCase() + stem.slice(1) : fileName;
}

/**
 * Script file names SuperRunner accepts; the native module checks the same pattern (§3.5). "name.js.txt"
 * is a script too, so the Supernote's text editor can open it (technical-design-files-on-device.md §4).
 */
export const SCRIPT_NAME = /^[A-Za-z0-9 ._-]{1,80}\.js(\.txt)?$/;

/**
 * A script as the catalog names it: a script name in Scripts/, or "Examples/<script name>" for a bundled
 * example in Scripts/Examples/ (technical-design-examples-and-parsing.md §5.2). No other folder.
 */
export const SCRIPT_FILE = /^(Examples\/)?(?!\.)[A-Za-z0-9 ._-]{1,80}\.js(\.txt)?$/;

/** Whether a catalog file name is a bundled example ("Examples/…"). */
export function isExampleFile(file: string): boolean {
  return file.startsWith('Examples/');
}
