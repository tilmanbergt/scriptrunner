/**
 * Rights: what a script declares in its header and what the runner policy allows
 * (docs/dev/history/design-runner-policy.md §3, technical-design-0.2.md §4). One grammar for both:
 *
 *   // @read    current, folder:Note/Work
 *   // @change  keywords, elements in current
 *   // @delete  keywords in folder:Note/Work
 *   // @output  folder:keyword-index
 *
 * Places: `current` (the note open at Run), `folder:<path below the storage root>` (with subfolders;
 * the path starts with one of the standard folders, limits.ts STORAGE_ROOTS), `all` (every note in them). Paths are compared by segment, case-sensitively. Pure.
 */

import {OUTPUT_FOLDER_NAME, STORAGE_ROOTS} from './limits';

export type Place =
  | {kind: 'current'}
  | {kind: 'all'}
  | {kind: 'folder'; path: string}
  /** `param:<name>` in a script header: the place the person picks for that parameter (params.ts resolves it). */
  | {kind: 'param'; name: string}
  /** One note or file, from a resolved `note` or `file` parameter; never written in a header or the policy. */
  | {kind: 'file'; path: string};

/**
 * Change kinds 0.2.0 can do, and the ones the grammar names for later (refused with a reason).
 * `elements`: adding content elements of any sort - shapes, handwriting, text boxes, pictures - is one
 * right; the device makes no safety difference between them.
 */
export const CHANGE_KINDS = ['elements', 'keywords'] as const;
export const DELETE_KINDS = ['keywords'] as const;
export const LATER_CHANGE_KINDS: string[] = [];
export const LATER_DELETE_KINDS = ['elements'];
/** Words of earlier drafts, with what to write instead. */
export const RENAMED_KINDS: Record<string, string> = {rect: 'elements', textboxes: 'elements', titles: 'elements', shapes: 'elements'};

export type ChangeKind = (typeof CHANGE_KINDS)[number];
export type DeleteKind = (typeof DELETE_KINDS)[number];

export interface RightEntry<K extends string> {
  kinds: K[];
  places: Place[];
}

/** An output place: the script's own folder below Outputs/, any folder there, or a named one. */
export type OutputPlace = {kind: 'own'} | {kind: 'all'} | {kind: 'folder'; name: string};

export interface Rights {
  read: Place[];
  change: RightEntry<ChangeKind>[];
  delete: RightEntry<DeleteKind>[];
  output: OutputPlace[];
}

export const CURRENT: Place = Object.freeze({kind: 'current'});
export const ALL: Place = Object.freeze({kind: 'all'});
export const OWN_OUTPUT: OutputPlace = Object.freeze({kind: 'own'});

/** What a script without rights lines may do: read the current note, nothing else. */
export function defaultRights(): Rights {
  return {read: [CURRENT], change: [], delete: [], output: [OWN_OUTPUT]};
}

const STORAGE_ROOT = '/storage/emulated/0/';
export {OUTPUT_FOLDER_NAME};

/** "/storage/emulated/0/Note/Work/A.note" → "Note/Work/A.note"; other paths unchanged. */
export function storageRelative(path: string): string {
  return path.startsWith(STORAGE_ROOT) ? path.slice(STORAGE_ROOT.length) : path;
}

const ROOTS: ReadonlySet<string> = new Set(STORAGE_ROOTS);

/** Whether a storage-relative path starts with one of the standard folders. */
export function inStorageRoots(path: string): boolean {
  return ROOTS.has(path.split('/')[0]);
}

/**
 * A folder path as rights compare it: forward slashes, no leading or trailing slash, starting with one
 * of the standard folders (Note, Document, …). Returns an error sentence for `..`, `.`, empty segments
 * or a path outside them.
 */
export function normaliseFolder(raw: string): {path: string} | {error: string} {
  const text = storageRelative(raw.trim().replace(/\\/g, '/')).replace(/^\/+|\/+$/g, '');
  if (!text) {return {error: 'a folder needs a path, like folder:Note/Work'};}
  const segments = text.split('/');
  if (segments.some(s => s === '' || s === '.' || s === '..')) {return {error: `"${raw.trim()}" isn't a plain folder path (no //, . or ..)`};}
  if (!ROOTS.has(segments[0])) {return {error: `"${raw.trim()}" isn't in one of the Supernote's folders (${STORAGE_ROOTS.join(', ')}): write folder:Note/…`};}
  return {path: segments.join('/')};
}

/** Whether `path` is `folder` or lies below it, by segment ("Note/Work" covers "Note/Work/A.note", not "Note/Workshop"). */
export function isInside(folder: string, path: string): boolean {
  return path === folder || path.startsWith(folder + '/');
}

/** A parameter name (`// @param <name> …`, `param:<name>`). */
export const PARAM_NAME = /^[a-z][A-Za-z0-9_]{0,30}$/;

/**
 * One place. `param:<name>` is accepted only where `allowParams` is set (script headers): the
 * runner policy names real places only.
 */
export function parsePlace(text: string, allowParams = false): {place: Place} | {error: string} {
  const t = text.trim();
  if (allowParams && t.startsWith('param:')) {
    const name = t.slice('param:'.length).trim();
    return PARAM_NAME.test(name) ? {place: {kind: 'param', name}} : {error: `"${t}" doesn't name a parameter: write param:<name>, the name from a // @param line`};
  }
  if (t === 'current') {return {place: CURRENT};}
  if (t === 'all') {return {place: ALL};}
  if (t.startsWith('folder:')) {
    const f = normaliseFolder(t.slice('folder:'.length));
    return 'error' in f ? f : {place: {kind: 'folder', path: f.path}};
  }
  return {error: `"${t}" isn't a place: use current, all${allowParams ? ', param:<name>' : ''} or folder:Note/… (or Document/…, INBOX/…)`};
}

function parseList<T>(text: string, one: (item: string) => {value: T} | {error: string}): {values: T[]} | {error: string} {
  const items = text.split(',').map(s => s.trim()).filter(Boolean);
  if (items.length === 0) {return {error: 'nothing given'};}
  const values: T[] = [];
  for (const item of items) {
    const r = one(item);
    if ('error' in r) {return r;}
    values.push(r.value);
  }
  return {values};
}

export function parsePlaces(text: string, allowParams = false): {places: Place[]} | {error: string} {
  const r = parseList(text, item => {
    const p = parsePlace(item, allowParams);
    return 'error' in p ? p : {value: p.place};
  });
  return 'error' in r ? r : {places: dedupePlaces(r.values)};
}

function parseKinds<K extends string>(text: string, known: readonly K[], later: string[], right: string): {kinds: K[]} | {error: string} {
  const r = parseList<K>(text, item => {
    const k = item.toLowerCase();
    if ((known as readonly string[]).includes(k)) {return {value: k as K};}
    if (later.includes(k)) {return {error: `${right} "${k}" isn't supported yet`};}
    if (right === 'change' && RENAMED_KINDS[k]) {return {error: `write "${RENAMED_KINDS[k]}" instead of "${k}": all content elements (shapes, handwriting, text boxes, pictures) are one kind`};}
    return {error: `"${item}" isn't something to ${right}: use ${known.join(' or ')}`};
  });
  return 'error' in r ? r : {kinds: [...new Set(r.values)]};
}

/** The value of one `@change` / `@delete` line: `<kinds> [in <places>]`, places default to current. */
export function parseEntry<K extends string>(
  value: string,
  known: readonly K[],
  right: 'change' | 'delete',
  allowParams = false,
): {entry: RightEntry<K>} | {error: string} {
  const m = /^(.*?)(?:\s+in\s+(.+))?$/.exec(value.trim());
  const kinds = parseKinds(m?.[1] ?? '', known, right === 'change' ? LATER_CHANGE_KINDS : LATER_DELETE_KINDS, right);
  if ('error' in kinds) {return kinds;}
  const places = m?.[2] ? parsePlaces(m[2], allowParams) : {places: [CURRENT]};
  if ('error' in places) {return places;}
  return {entry: {kinds: kinds.kinds, places: places.places}};
}

/** The value of an `@output` line in a header: `folder:<name>` items (a folder below Outputs/). */
export function parseOutputPlaces(text: string): {places: OutputPlace[]} | {error: string} {
  const r = parseList<OutputPlace>(text, item => {
    const m = /^folder:(.+)$/.exec(item);
    const name = m?.[1].trim() ?? '';
    if (!m || !OUTPUT_FOLDER_NAME.test(name)) {return {error: `"${item}" isn't an output folder: write folder:<name> (letters, digits, space, - and _)`};}
    return {value: {kind: 'folder', name}};
  });
  return 'error' in r ? r : {places: r.values};
}

function placeKey(p: Place): string {
  switch (p.kind) {
    case 'folder':
      return `folder:${p.path}`;
    case 'file':
      return `file:${p.path}`;
    case 'param':
      return `param:${p.name}`;
    default:
      return p.kind;
  }
}

export function dedupePlaces(places: Place[]): Place[] {
  const seen = new Set<string>();
  return places.filter(p => {
    const k = placeKey(p);
    if (seen.has(k)) {return false;}
    seen.add(k);
    return true;
  });
}

/** Read places plus every place the script changes or deletes in (planning a change needs reading). */
export function impliedReads(r: Rights): Place[] {
  return dedupePlaces([...r.read, ...r.change.flatMap(e => e.places), ...r.delete.flatMap(e => e.places)]);
}

/** Whether `place` (resolved against the bound note) covers the note at `notePath` (storage-relative). */
export function placeCoversNote(place: Place, notePath: string, boundNote: string): boolean {
  switch (place.kind) {
    case 'current':
      return notePath === boundNote;
    case 'all':
      return inStorageRoots(notePath);
    case 'folder':
      return isInside(place.path, notePath);
    case 'file':
      return notePath === place.path;
    case 'param':
      return false; // resolved before any check (params.ts resolveRights)
  }
}

/** Whether `place` covers every note below `folder` (for sn.notes({folder})). `current` never does. */
export function placeCoversFolder(place: Place, folder: string): boolean {
  if (place.kind === 'all') {return inStorageRoots(folder);}
  if (place.kind === 'folder') {return isInside(place.path, folder);}
  return false;
}

// ------------------------------------------------------------------ plain words

const KIND_WORDS: Record<string, string> = {elements: 'content elements', keywords: 'keywords'};

/** "adds content elements", "changes keywords", "deletes keywords". */
export function rightVerb(right: 'change' | 'delete', kind: string): string {
  if (right === 'delete') {return `deletes ${KIND_WORDS[kind] ?? kind}`;}
  return kind === 'elements' ? 'adds content elements' : `changes ${KIND_WORDS[kind] ?? kind}`;
}

/** "adding content elements", "keyword changes", "deleting keywords": what the policy allows. */
export function rightNoun(right: 'change' | 'delete', kind: string): string {
  if (right === 'delete') {return `deleting ${KIND_WORDS[kind] ?? kind}`;}
  return kind === 'elements' ? 'adding content elements' : `${kind === 'keywords' ? 'keyword' : kind} changes`;
}

export function describePlace(p: Place): string {
  switch (p.kind) {
    case 'current':
      return 'the current note';
    case 'all':
      return 'all notes';
    case 'param':
      return `what you pick for "${p.name}"`;
    default:
      return p.path;
  }
}

/** Words for places; `words` may name some places differently (params.ts: "the folder you pick"). */
export type PlaceWords = (p: Place) => string;

export function describePlaces(places: Place[], words: PlaceWords = describePlace): string {
  return places.map(words).join(', ');
}

export function describeKinds(kinds: string[]): string {
  return kinds.map(k => KIND_WORDS[k] ?? k).join(', ');
}

export function describeOutput(o: OutputPlace): string {
  return o.kind === 'own' ? 'its own Outputs folder' : o.kind === 'all' ? 'any Outputs folder' : `Outputs/${o.name}`;
}

/** One line per right, for the Scripts screen, the policy screen and the run log. */
export function describeRights(r: Rights, words: PlaceWords = describePlace): string[] {
  const lines: string[] = [];
  lines.push(r.read.length ? `reads ${describePlaces(r.read, words)}` : 'reads nothing');
  for (const e of r.change) {for (const k of e.kinds) {lines.push(`${rightVerb('change', k)} in ${describePlaces(e.places, words)}`);}}
  for (const e of r.delete) {for (const k of e.kinds) {lines.push(`${rightVerb('delete', k)} in ${describePlaces(e.places, words)}`);}}
  const outputs = r.output.filter(o => o.kind !== 'own');
  if (outputs.length) {lines.push(`writes files to ${outputs.map(describeOutput).join(', ')}`);}
  return lines;
}

function logPlace(x: Place): string {
  return x.kind === 'folder' || x.kind === 'file' ? x.path : x.kind === 'param' ? `param:${x.name}` : x.kind;
}

/** The rights in one short line for the run log: `read current, Note/Work · change elements current · …`. */
export function rightsLogLine(r: Rights, word: (p: Place) => string = logPlace): string {
  const p = (places: Place[]) => places.map(word).join(', ');
  const entries = (list: RightEntry<string>[]) => (list.length ? list.map(e => `${e.kinds.join(', ')} ${p(e.places)}`).join('; ') : 'none');
  const out = r.output.map(o => (o.kind === 'folder' ? o.name : o.kind)).join(', ') || 'none';
  return `read ${p(r.read) || 'none'} · change ${entries(r.change)} · delete ${entries(r.delete)} · output ${out}`;
}
