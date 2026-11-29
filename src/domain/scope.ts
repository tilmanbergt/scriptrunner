/**
 * What a run may read and change (layer L2, technical-design-0.2.md §4): exactly what the script
 * declared, with `current` fixed to the note open at Run. Checked by every `sn` read, by the plan
 * recorder and again at Apply. Paths here are full device paths; rights compare them
 * storage-relative. Pages are SDK pages (0-based); messages count from 1, as scripts do. Pure.
 */
import {Change} from './plan';
import {impliedReads, placeCoversNote, Rights, storageRelative} from './rights';

/** The declared rights with their placeholders filled in: nothing left to resolve later. */
export interface ResolvedScope {
  readonly rights: Rights;
  /** Full path of the bound note (`current`). */
  readonly note: string;
  /** Page count of the bound note. */
  readonly pageCount: number;
}

export function resolveScope(rights: Rights, boundNote: string, pageCount: number): ResolvedScope {
  return Object.freeze({rights, note: boundNote, pageCount});
}

function covered(places: Rights['read'], rs: ResolvedScope, path: string): boolean {
  const rel = storageRelative(path);
  const bound = storageRelative(rs.note);
  return places.some(p => placeCoversNote(p, rel, bound));
}

/** Whether the run may read the note at `path` at all (any page). */
export function mayRead(rs: ResolvedScope, path: string): boolean {
  return covered(impliedReads(rs.rights), rs, path);
}

/** Why reading `page` (0-based) of the note at `path` is outside the scope, or null when it is allowed. */
export function readProblem(rs: ResolvedScope, path: string, page: number, pageCount = rs.pageCount): string | null {
  if (!covered(impliedReads(rs.rights), rs, path)) {return `reads ${storageRelative(path)}, which this script may not read (add it to its // @read line)`;}
  if (!Number.isInteger(page) || page < 0 || page >= pageCount) {
    return `page ${page + 1} doesn't exist: pages are 1 to ${pageCount}`;
  }
  return null;
}

const CHANGE_KIND: Record<Change['kind'], {right: 'change' | 'delete'; kind: string; words: string}> = {
  addRect: {right: 'change', kind: 'elements', words: 'add content elements'},
  addKeyword: {right: 'change', kind: 'keywords', words: 'change keywords'},
  renameKeyword: {right: 'change', kind: 'keywords', words: 'change keywords'},
  removeKeyword: {right: 'delete', kind: 'keywords', words: 'delete keywords'},
};

/** Why `change` to the note at `path` is outside the scope, or null when it is allowed. */
export function changeProblem(rs: ResolvedScope, path: string, change: Change): string | null {
  const k = CHANGE_KIND[change.kind];
  const entries = k.right === 'change' ? rs.rights.change : rs.rights.delete;
  const places = entries.filter(e => (e.kinds as string[]).includes(k.kind)).flatMap(e => e.places);
  if (places.length === 0) {return `this script may not ${k.words} (add // @${k.right} ${k.kind} to its header)`;}
  if (!covered(places, rs, path)) {return `this script may not ${k.words} in ${storageRelative(path)}`;}
  // Rectangles go through the open note only (MVP §3.8); the recorder checks other notes' pages.
  if (change.kind === 'addRect' && path !== rs.note) {return 'content elements can only be added to the current note';}
  if (path === rs.note && (change.page < 0 || change.page >= rs.pageCount)) {return `page ${change.page + 1} doesn't exist`;}
  return null;
}
