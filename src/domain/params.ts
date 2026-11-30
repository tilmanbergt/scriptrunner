/**
 * Script parameters (docs/dev/history/design-script-parameters.md): inputs a script declares in its
 * header, filled in by the person before Run, handed to the script as `sn.params`.
 *
 *   // @param source  folder "Notes to scan" default:current-folder
 *   // @param deep    bool   "Include subfolders" default:true
 *   // @param mapping file   "Mapping table" accept:.csv,.json in:EXPORT/SuperRunner/Data
 *   // @param prefix  text   "Only keywords starting with" optional
 *   // @read  param:source, param:mapping
 *
 * A folder, note or file parameter can be a place in the rights (`param:<name>`). resolveRights
 * turns those into ordinary places before anything checks rights, so the policy fit, the scope, the
 * gates and the log work as without parameters (PA-R2). Pure.
 */
import {matchesAccept} from './fileKinds';
import {DATA_FOLDER, MAX_PARAM_TEXT, MAX_PARAMS, PARAM_FILE_TYPES} from './limits';
import {describeExcess, fitsPolicy, Policy} from './policy';
import {
  dedupePlaces,
  describePlace,
  describeRights,
  inStorageRoots,
  isInside,
  normaliseFolder,
  PARAM_NAME,
  Place,
  RightEntry,
  Rights,
  rightsLogLine,
  rightNoun,
} from './rights';
import {headerList, ScriptHeader} from './scriptHeader';

export const PARAM_TYPES = ['text', 'number', 'bool', 'folder', 'note', 'file'] as const;
export type ParamType = (typeof PARAM_TYPES)[number];
export type ParamValue = string | number | boolean;
/** Values by parameter name. Folder, note and file values are storage-relative paths ("Note/Work"). */
export type ParamValues = Record<string, ParamValue>;

export interface ParamDef {
  name: string;
  type: ParamType;
  label: string;
  /** 1-based script line. */
  line: number;
  optional: boolean;
  default?: ParamValue;
  /** `default:current-folder` (folder) / `default:current` (note): the open note's folder or the note. */
  defaultCurrent?: boolean;
  min?: number;
  max?: number;
  step?: number;
  /** File extensions without the dot (`file`): from PARAM_FILE_TYPES. */
  accept?: string[];
  /** `in:<path>`: values must lie inside it; the picker starts there when the value is empty. */
  inRoot?: string;
}

/** The types whose value is a place, and so can appear as `param:<name>` in the rights. */
export const PLACE_TYPES: ReadonlySet<ParamType> = new Set<ParamType>(['folder', 'note', 'file']);

// ------------------------------------------------------------------ tokenizer

interface Token {
  /** For `key:value`, the key; for a bare word or a quoted string, null. */
  key: string | null;
  value: string;
  quoted: boolean;
}

/**
 * Splits an `@param` value at spaces. A token starting with `"` runs to the next unescaped `"` (`\"`
 * and `\\` are the only escapes); `key:value` splits at the first `:`, and the value may be quoted.
 */
export function tokenizeParam(text: string): {tokens: Token[]} | {error: string} {
  const tokens: Token[] = [];
  let i = 0;
  const readQuoted = (): string | null => {
    let out = '';
    i++; // the opening quote
    while (i < text.length) {
      const c = text[i];
      if (c === '\\' && (text[i + 1] === '"' || text[i + 1] === '\\')) {
        out += text[i + 1];
        i += 2;
        continue;
      }
      if (c === '"') {
        i++;
        return out;
      }
      out += c;
      i++;
    }
    return null;
  };
  while (i < text.length) {
    if (text[i] === ' ' || text[i] === '\t') {
      i++;
      continue;
    }
    if (text[i] === '"') {
      const q = readQuoted();
      if (q === null) {return {error: 'a quote "…" isn\'t closed'};}
      tokens.push({key: null, value: q, quoted: true});
      continue;
    }
    let word = '';
    while (i < text.length && text[i] !== ' ' && text[i] !== '\t') {
      const colon = text[i] === ':' && !word.includes(':');
      word += text[i];
      i++;
      if (colon && text[i] === '"') {
        const q = readQuoted();
        if (q === null) {return {error: 'a quote "…" isn\'t closed'};}
        tokens.push({key: word.slice(0, -1), value: q, quoted: true});
        word = '';
        break;
      }
    }
    if (!word) {continue;}
    const at = word.indexOf(':');
    tokens.push(at > 0 ? {key: word.slice(0, at), value: word.slice(at + 1), quoted: false} : {key: null, value: word, quoted: false});
  }
  return {tokens};
}

// ------------------------------------------------------------------ parsing

const OPTIONS_FOR: Record<ParamType, string[]> = {
  text: ['default', 'optional'],
  number: ['default', 'min', 'max', 'step'],
  bool: ['default'],
  folder: ['default', 'in'],
  note: ['default', 'in'],
  file: ['default', 'in', 'accept'],
};

function parseNumber(v: string): number | null {
  if (!/^-?\d+(\.\d+)?$/.test(v)) {return null;}
  return Number(v);
}

/** A storage-relative file or note path ("Note/Work/A.note"): plain segments, in a standard folder. */
function normaliseFile(raw: string): {path: string} | {error: string} {
  const f = normaliseFolder(raw);
  if ('error' in f) {return {error: f.error.replace('a folder needs a path, like folder:Note/Work', 'give a path')}; }
  return {path: f.path};
}

function extensionOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot < 0 ? '' : path.slice(dot + 1).toLowerCase();
}

/** One `@param` line. */
export function parseParamLine(value: string, line: number): {def: ParamDef} | {error: string} {
  const t = tokenizeParam(value);
  if ('error' in t) {return t;}
  const [nameTok, typeTok, labelTok, ...rest] = t.tokens;
  if (!nameTok || nameTok.key !== null || nameTok.quoted || !PARAM_NAME.test(nameTok.value)) {
    return {error: 'start with the name (a letter, then letters, digits or _), like // @param source folder "Notes to scan"'};
  }
  const name = nameTok.value;
  if (!typeTok || typeTok.key !== null || typeTok.quoted) {return {error: `give ${name} a type: ${PARAM_TYPES.join(', ')}`};}
  const type = typeTok.value.toLowerCase() as ParamType;
  if (!(PARAM_TYPES as readonly string[]).includes(type)) {return {error: `"${typeTok.value}" isn't a parameter type: use ${PARAM_TYPES.join(', ')}`};}
  if (!labelTok || !labelTok.quoted || labelTok.key !== null) {return {error: `give ${name} a label in quotes, like "Notes to scan"`};}
  const label = labelTok.value.trim();
  if (label.length < 1 || label.length > 60) {return {error: `${name}'s label must be 1 to 60 characters`};}
  const def: ParamDef = {name, type, label, line, optional: false};
  let defaultText: string | null = null;
  for (const tok of rest) {
    const key = tok.key ?? tok.value;
    if (!OPTIONS_FOR[type].includes(key)) {
      const owner = (Object.keys(OPTIONS_FOR) as ParamType[]).filter(k => OPTIONS_FOR[k].includes(key));
      return {error: owner.length ? `${key}: only works for ${owner.join(' and ')} parameters` : `"${tok.key !== null ? `${tok.key}:` : ''}${tok.value}" isn't an option`};
    }
    if (key === 'optional') {
      if (tok.key !== null) {return {error: 'write optional on its own, without a value'};}
      def.optional = true;
      continue;
    }
    if (tok.key === null) {return {error: `${key} needs a value, like ${key}:…`};}
    const v = tok.value;
    switch (key) {
      case 'default':
        defaultText = v;
        break;
      case 'min':
      case 'max':
      case 'step': {
        const n = parseNumber(v);
        if (n === null) {return {error: `${key}: "${v}" isn't a number`};}
        if (key === 'step' && n <= 0) {return {error: 'step: must be more than 0'};}
        def[key] = n;
        break;
      }
      case 'in': {
        const f = normaliseFolder(v);
        if ('error' in f) {return {error: `in: ${f.error}`};}
        def.inRoot = f.path;
        break;
      }
      case 'accept': {
        const exts = v.split(',').map(x => x.trim().replace(/^\./, '').toLowerCase()).filter(Boolean);
        const bad = exts.find(x => !(PARAM_FILE_TYPES as readonly string[]).includes(x));
        if (exts.length === 0 || bad !== undefined) {return {error: `accept: use ${PARAM_FILE_TYPES.map(x => `.${x}`).join(', ')}`};}
        def.accept = [...new Set(exts)];
        break;
      }
    }
  }
  if (def.min !== undefined && def.max !== undefined && def.min > def.max) {return {error: 'min is more than max'};}
  if (defaultText !== null) {
    const d = parseDefault(def, defaultText);
    if ('error' in d) {return {error: `default: ${d.error}`};}
  }
  return {def};
}

function parseDefault(def: ParamDef, text: string): {ok: true} | {error: string} {
  switch (def.type) {
    case 'text':
      if (text.length > MAX_PARAM_TEXT) {return {error: `at most ${MAX_PARAM_TEXT} characters`};}
      def.default = text;
      return {ok: true};
    case 'number': {
      const n = parseNumber(text);
      if (n === null) {return {error: `"${text}" isn't a number`};}
      def.default = n;
      return {ok: true};
    }
    case 'bool':
      if (text !== 'true' && text !== 'false') {return {error: 'write true or false'};}
      def.default = text === 'true';
      return {ok: true};
    case 'folder': {
      if (text === 'current-folder') {
        def.defaultCurrent = true;
        return {ok: true};
      }
      const f = normaliseFolder(text);
      if ('error' in f) {return f;}
      def.default = f.path;
      return {ok: true};
    }
    case 'note':
    case 'file': {
      if (def.type === 'note' && text === 'current') {
        def.defaultCurrent = true;
        return {ok: true};
      }
      const f = normaliseFile(text);
      if ('error' in f) {return f;}
      def.default = f.path;
      return {ok: true};
    }
  }
}

export type ParamsResult = {ok: true; defs: ParamDef[]} | {ok: false; error: string; line: number};

/**
 * Every `@param` line of a header, and a check that each `param:<name>` in the rights lines names a
 * parameter of a type that is a place (`file` only in `@read`).
 */
export function parseParams(h: ScriptHeader): ParamsResult {
  const defs: ParamDef[] = [];
  for (const l of headerList(h, 'param')) {
    const r = parseParamLine(l.value, l.line);
    if ('error' in r) {return {ok: false, error: `@param: ${r.error}`, line: l.line};}
    if (defs.some(d => d.name === r.def.name)) {return {ok: false, error: `@param: ${r.def.name} is declared twice`, line: l.line};}
    defs.push(r.def);
    if (defs.length > MAX_PARAMS) {return {ok: false, error: `@param: at most ${MAX_PARAMS} parameters`, line: l.line};}
  }
  for (const l of h.lines) {
    if (l.key !== 'read' && l.key !== 'change' && l.key !== 'delete') {continue;}
    for (const m of l.value.matchAll(/param:([A-Za-z0-9_]+)/g)) {
      const def = defs.find(d => d.name === m[1]);
      if (!def) {return {ok: false, error: `@${l.key}: param:${m[1]} names no // @param line`, line: l.line};}
      if (!PLACE_TYPES.has(def.type)) {return {ok: false, error: `@${l.key}: param:${def.name} is a ${def.type}; only folder, note and file parameters are places`, line: l.line};}
      if (def.type === 'file' && l.key !== 'read') {return {ok: false, error: `@${l.key}: param:${def.name} is a file; files can only be read`, line: l.line};}
    }
  }
  return {ok: true, defs};
}

// ------------------------------------------------------------------ values

/** The folder of a storage-relative note path ("Note/Work/A.note" → "Note/Work"). */
export function folderOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

/** A parameter's default; `boundNote` (storage-relative) fills `current-folder` / `current`. */
export function defaultValue(def: ParamDef, boundNote?: string): ParamValue {
  if (def.defaultCurrent) {
    if (!boundNote) {return '';}
    return def.type === 'folder' ? folderOf(boundNote) : boundNote;
  }
  if (def.default !== undefined) {return def.default;}
  return def.type === 'bool' ? false : def.type === 'number' ? Number.NaN : '';
}

export function defaultValues(defs: ParamDef[], boundNote?: string): ParamValues {
  return Object.fromEntries(defs.map(d => [d.name, defaultValue(d, boundNote)]));
}

function typeFits(def: ParamDef, v: unknown): v is ParamValue {
  if (def.type === 'bool') {return typeof v === 'boolean';}
  if (def.type === 'number') {return typeof v === 'number';}
  return typeof v === 'string';
}

/**
 * The values to start the form with: the remembered ones where they still fit the parameter's type,
 * else the defaults (PA-R6). `from` says whether any remembered value was used.
 */
export function initialValues(defs: ParamDef[], remembered: unknown, boundNote?: string): {values: ParamValues; from: 'last' | 'defaults'} {
  const values = defaultValues(defs, boundNote);
  let used = false;
  if (typeof remembered === 'object' && remembered !== null && !Array.isArray(remembered)) {
    for (const d of defs) {
      const v = (remembered as Record<string, unknown>)[d.name];
      if (typeFits(d, v)) {
        values[d.name] = v;
        used = true;
      }
    }
  }
  return {values, from: used ? 'last' : 'defaults'};
}

/** The place a parameter's value stands for, or null while it has none. */
type PathPlace = {kind: 'folder'; path: string} | {kind: 'file'; path: string};

function placeOf(def: ParamDef, value: ParamValue | undefined): PathPlace | null {
  if (typeof value !== 'string' || value === '') {return null;}
  if (def.type === 'folder') {
    const f = normaliseFolder(value);
    return 'error' in f ? null : {kind: 'folder', path: f.path};
  }
  const f = normaliseFile(value);
  return 'error' in f ? null : {kind: 'file', path: f.path};
}

/** `declared` with every `param:<name>` replaced by the place its value stands for (empty: left out). */
export function resolveRights(declared: Rights, defs: ParamDef[], values: ParamValues): Rights {
  const resolve = (places: Place[]): Place[] =>
    dedupePlaces(
      places.flatMap(p => {
        if (p.kind !== 'param') {return [p];}
        const def = defs.find(d => d.name === p.name);
        const place = def ? placeOf(def, values[p.name]) : null;
        return place ? [place] : [];
      }),
    );
  const entries = <K extends string>(list: RightEntry<K>[]): RightEntry<K>[] =>
    list.map(e => ({kinds: e.kinds, places: resolve(e.places)})).filter(e => e.places.length > 0);
  return {read: resolve(declared.read), change: entries(declared.change), delete: entries(declared.delete), output: declared.output};
}

/** Which rights each parameter feeds: `read` (read places) and/or `change` (change or delete places). */
export function paramRights(declared: Rights, defs: ParamDef[]): Record<string, {read: boolean; change: boolean}> {
  const out: Record<string, {read: boolean; change: boolean}> = {};
  for (const d of defs) {out[d.name] = {read: false, change: false};}
  const mark = (places: Place[], what: 'read' | 'change') => {
    for (const p of places) {if (p.kind === 'param' && out[p.name]) {out[p.name][what] = true;}}
  };
  mark(declared.read, 'read');
  declared.change.forEach(e => mark(e.places, 'change'));
  declared.delete.forEach(e => mark(e.places, 'change'));
  return out;
}

export interface ValuesCheck {
  /** One problem per field that has one, by parameter name. */
  fields: Record<string, string>;
  /** Excess not caused by a parameter's value (the script's fixed rights). */
  general: string[];
}

function valueProblem(def: ParamDef, v: ParamValue | undefined): string | null {
  switch (def.type) {
    case 'text': {
      const s = typeof v === 'string' ? v.trim() : '';
      if (s === '' && !def.optional) {return 'Fill this in.';}
      if (s.length > MAX_PARAM_TEXT) {return `At most ${MAX_PARAM_TEXT} characters.`;}
      return null;
    }
    case 'number': {
      if (typeof v !== 'number' || !Number.isFinite(v)) {return 'Give a number.';}
      if (def.min !== undefined && v < def.min) {return `At least ${def.min}.`;}
      if (def.max !== undefined && v > def.max) {return `At most ${def.max}.`;}
      return null;
    }
    case 'bool':
      return typeof v === 'boolean' ? null : 'Choose on or off.';
    case 'folder':
    case 'note':
    case 'file': {
      if (typeof v !== 'string' || v === '') {return def.type === 'folder' ? 'Pick a folder.' : `Pick a ${def.type}.`;}
      const p = def.type === 'folder' ? normaliseFolder(v) : normaliseFile(v);
      if ('error' in p) {return p.error.charAt(0).toUpperCase() + p.error.slice(1) + '.';}
      if (!inStorageRoots(p.path)) {return `${p.path} isn't in one of the Supernote's folders.`;}
      if (def.inRoot && !isInside(def.inRoot, p.path)) {return `Pick something in ${def.inRoot}.`;}
      if (def.type === 'note' && extensionOf(p.path) !== 'note') {return 'Pick a note (.note).';}
      if (def.type === 'file') {
        const accept = def.accept ?? [...PARAM_FILE_TYPES];
        // "map.csv.txt" counts as .csv too (technical-design-files-on-device.md §3).
        if (!matchesAccept(p.path, accept)) {return `Pick a ${accept.map(x => `.${x}`).join(' or ')} file.`;}
      }
      return null;
    }
  }
}

/**
 * Every field's problem: its own value (required, type, range, `in:`, file type) and, for place
 * parameters, the runner policy (PA-R3). An excess the values didn't cause is in `general`.
 */
export function validateValues(defs: ParamDef[], values: ParamValues, declared: Rights, policy: Policy, boundNote?: string): ValuesCheck {
  const fields: Record<string, string> = {};
  for (const d of defs) {
    const p = valueProblem(d, values[d.name]);
    if (p) {fields[d.name] = p;}
  }
  const general: string[] = [];
  const fit = fitsPolicy(resolveRights(declared, defs, values), policy, boundNote);
  if (fit.kind === 'exceeds') {
    const sources = paramPlaceWords(declared, defs, values);
    for (const e of fit.excess) {
      const names = sources.get(e.place) ?? [];
      const text = describeExcess(e);
      if (names.length === 0) {general.push(text);}
      for (const n of names) {if (!fields[n]) {fields[n] = `Not allowed: ${text}`;}}
    }
  }
  return {fields, general};
}

/** Words of each resolved parameter place (as describePlace gives them) → the parameters it came from. */
function paramPlaceWords(declared: Rights, defs: ParamDef[], values: ParamValues): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const rights = paramRights(declared, defs);
  for (const d of defs) {
    if (!rights[d.name].read && !rights[d.name].change) {continue;}
    const place = placeOf(d, values[d.name]);
    if (!place) {continue;}
    const key = describePlace(place);
    out.set(key, [...(out.get(key) ?? []), d.name]);
  }
  return out;
}

// ------------------------------------------------------------------ words

const TYPE_WORD: Record<ParamType, string> = {text: 'text', number: 'number', bool: 'switch', folder: 'folder', note: 'note', file: 'file'};

/** "the folder you pick" for a `param:` place; other places as describePlace says. */
export function paramPlaceWordsFor(defs: ParamDef[]): (p: Place) => string {
  return p => {
    if (p.kind !== 'param') {return describePlace(p);}
    const def = defs.find(d => d.name === p.name);
    return def ? `the ${TYPE_WORD[def.type]} you pick` : describePlace(p);
  };
}

/** What a script declares, with `param:` places as "the folder you pick" (Scripts detail, step 1). */
export function describeDeclared(declared: Rights, defs: ParamDef[]): string[] {
  return describeRights(declared, paramPlaceWordsFor(defs));
}

export interface RightsLine {
  /** "Reads", "Reads file", "May propose". */
  label: string;
  /** "Note/Work and its subfolders", "keyword-map.csv", "keyword changes in Note/Work". */
  what: string;
  /** Labels of the fields it comes from; empty for a fixed right of the script. */
  from: string[];
  /** A file in SuperRunner's Data folder: always readable. */
  data: boolean;
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The "Rights for this run" box of the settings form: one line per resolved right, with its source fields. */
export function describeParamSources(declared: Rights, defs: ParamDef[], values: ParamValues): RightsLine[] {
  const lines: RightsLine[] = [];
  const word = (p: Place): {what: string; from: string[]; file: boolean; data: boolean} | null => {
    if (p.kind !== 'param') {return {what: p.kind === 'folder' ? `${p.path} and its subfolders` : describePlace(p), from: [], file: p.kind === 'file', data: false};}
    const def = defs.find(d => d.name === p.name);
    const place = def ? placeOf(def, values[p.name]) : null;
    if (!def || !place) {return null;}
    const what = place.kind === 'folder' ? `${place.path} and its subfolders` : def.type === 'file' ? fileName(place.path) : describePlace(place);
    return {what, from: [def.label], file: def.type === 'file', data: place.kind === 'file' && isInside(DATA_FOLDER, place.path)};
  };
  for (const p of declared.read) {
    const w = word(p);
    if (w) {lines.push({label: w.file ? 'Reads file' : 'Reads', what: w.what, from: w.from, data: w.data});}
  }
  const changes = (list: RightEntry<string>[], right: 'change' | 'delete') => {
    for (const e of list) {
      for (const p of e.places) {
        const w = word(p);
        if (!w) {continue;}
        const target = w.what.replace(/ and its subfolders$/, '');
        for (const k of e.kinds) {lines.push({label: 'May propose', what: `${rightNoun(right, k)} in ${target}`, from: w.from, data: false});}
      }
    }
  };
  changes(declared.change, 'change');
  changes(declared.delete, 'delete');
  return lines;
}

/** The run log's `params:` line: `source=Note/Work · deep=true · prefix="proj-"`. */
export function paramsLogLine(defs: ParamDef[], values: ParamValues): string {
  return defs
    .map(d => {
      const v = values[d.name];
      return `${d.name}=${d.type === 'text' ? JSON.stringify(v ?? '') : String(v ?? '')}`;
    })
    .join(' · ');
}

/** The run log's `declared:` line with each resolved place followed by `(param <name>)`. */
export function declaredLogLine(declared: Rights, defs: ParamDef[], values: ParamValues): string {
  return rightsLogLine(declared, p => {
    if (p.kind !== 'param') {return p.kind === 'folder' || p.kind === 'file' ? p.path : p.kind;}
    const def = defs.find(d => d.name === p.name);
    const place = def ? placeOf(def, values[p.name]) : null;
    if (!place) {return `param:${p.name} (empty)`;}
    const data = place.kind === 'file' && isInside(DATA_FOLDER, place.path) ? ', Data' : '';
    return `${place.kind}:${place.path} (param ${p.name}${data})`;
  });
}

/** Plain, JSON-safe copies of `values` for the defs (what settings.json keeps). */
export function storableValues(defs: ParamDef[], values: ParamValues): ParamValues {
  const out: ParamValues = {};
  for (const d of defs) {
    const v = values[d.name];
    if (typeFits(d, v) && !(typeof v === 'number' && !Number.isFinite(v))) {out[d.name] = v;}
  }
  return out;
}
