/**
 * The runner policy: the user's ceiling on what any script may do (docs/dev/history/design-runner-policy.md,
 * amended in technical-design-0.2.md §2.3). A script runs only if everything it declares fits inside
 * the policy; it then gets exactly what it declared, never the whole policy. Pure.
 *
 * Stored as JSON (runner-policy.json, in the plugin's private folder):
 *   {"version": 1,
 *    "read":   [{"places": ["current", "folder:Note/Work"]}],
 *    "change": [{"kinds": ["elements"], "places": ["current"]}, {"kinds": ["keywords"], "places": ["folder:Note/Work"]}],
 *    "delete": [],
 *    "output": ["own"]}                     // "own" is always allowed; "all" = any folder below Outputs/
 */
import {DATA_FOLDER} from './limits';
import {
  ALL,
  CHANGE_KINDS,
  ChangeKind,
  CURRENT,
  DELETE_KINDS,
  DeleteKind,
  describePlace,
  describePlaces,
  impliedReads,
  isInside,
  OutputPlace,
  OWN_OUTPUT,
  parsePlace,
  Place,
  RightEntry,
  Rights,
  rightNoun,
  rightsLogLine,
  rightVerb,
} from './rights';

export type Policy = Rights;

/** No stored policy (first start, a lost or broken file): the MVP's rights, never `all` (policy P-R6). */
export function defaultPolicy(): Policy {
  return {read: [CURRENT], change: [{kinds: ['elements'], places: [CURRENT]}], delete: [], output: [OWN_OUTPUT]};
}

// ------------------------------------------------------------------ storage

function placeText(p: Place): string {
  return p.kind === 'folder' ? `folder:${p.path}` : p.kind;
}

export function serializePolicy(p: Policy): string {
  const entries = (list: RightEntry<string>[]) => list.map(e => ({kinds: e.kinds, places: e.places.map(placeText)}));
  return JSON.stringify(
    {
      version: 1,
      read: [{places: p.read.map(placeText)}],
      change: entries(p.change),
      delete: entries(p.delete),
      output: p.output.map(o => (o.kind === 'folder' ? `folder:${o.name}` : o.kind)),
    },
    null,
    2,
  ) + '\n';
}

export interface LoadedPolicy {
  policy: Policy;
  /** Set when the file couldn't be used; the default policy is in effect then. */
  problem: string | null;
}

export function parsePolicy(text: string | null): LoadedPolicy {
  if (text === null || text.trim() === '') {return {policy: defaultPolicy(), problem: null};}
  const broken = (why: string): LoadedPolicy => ({policy: defaultPolicy(), problem: `The saved settings for what scripts may do couldn't be read (${why}); the defaults are in effect.`});
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return broken((e as Error).message);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {return broken('not a JSON object');}
  const o = raw as Record<string, unknown>;
  if (o.version !== 1) {return broken(`version ${String(o.version)}`);}
  const toPlaces = (list: unknown, where: string): Place[] => {
    if (!Array.isArray(list)) {throw new Error(`${where}: places must be a list`);}
    return list.map(item => {
      const r = parsePlace(String(item));
      if ('error' in r) {throw new Error(`${where}: ${r.error}`);}
      return r.place;
    });
  };
  const entries = <K extends string>(list: unknown, known: readonly K[], where: string): RightEntry<K>[] => {
    if (!Array.isArray(list)) {throw new Error(`${where} must be a list`);}
    return list.map((e: any, i) => {
      // "rect" was the first build's name for adding content elements (I1, 2026-11-29).
      const kinds = Array.isArray(e?.kinds) ? e.kinds.map((k: unknown) => (String(k) === 'rect' ? 'elements' : String(k))) : null;
      if (!kinds || kinds.some((k: string) => !(known as readonly string[]).includes(k))) {throw new Error(`${where}[${i}]: unknown kinds`);}
      return {kinds: kinds as K[], places: toPlaces(e.places, `${where}[${i}]`)};
    });
  };
  try {
    if (!Array.isArray(o.read)) {throw new Error('read must be a list');}
    const read = (o.read as any[]).flatMap((e, i) => toPlaces(e?.places, `read[${i}]`));
    const output: OutputPlace[] = [OWN_OUTPUT];
    for (const item of Array.isArray(o.output) ? o.output : []) {
      const s = String(item);
      if (s === 'own') {continue;}
      if (s === 'all') {output.push({kind: 'all'});} else if (s.startsWith('folder:')) {output.push({kind: 'folder', name: s.slice(7)});} else {throw new Error(`output: "${s}"`);}
    }
    return {
      policy: {
        read,
        change: entries(o.change, CHANGE_KINDS, 'change'),
        delete: entries(o.delete ?? [], DELETE_KINDS, 'delete'),
        output,
      },
      problem: null,
    };
  } catch (e) {
    return broken((e as Error).message);
  }
}

// ------------------------------------------------------------------ fit

export type Right = 'read' | 'change' | 'delete' | 'output';

export interface Excess {
  right: Right;
  kind?: string;
  /** What the script declared, in words: "Note/Work", "the current note", "Outputs/index". */
  place: string;
  reason: 'not-allowed' | 'current-outside-allowed-folders';
  /** What the policy allows for this right (and kind), in words, for the message. */
  allowed: string;
}

export type Fit =
  | {kind: 'fits'}
  /**
   * Known only later: `current` items that a folder in the policy may cover (`folders`, known once a
   * note is bound), and `param:` places (`params`, known once the person has filled in the settings).
   */
  | {kind: 'depends'; folders: string[]; params: string[]}
  | {kind: 'exceeds'; excess: Excess[]};

type Cover = 'yes' | 'no' | 'depends' | 'outside' | 'param';

function covers(allowed: Place[], declared: Place, boundNote: string | undefined): Cover {
  if (declared.kind === 'param') {return 'param';}
  if (allowed.some(p => p.kind === 'all')) {return 'yes';}
  switch (declared.kind) {
    case 'all':
      return 'no';
    case 'folder':
    case 'file':
      return allowed.some(p => p.kind === 'folder' && isInside(p.path, declared.path)) ? 'yes' : 'no';
    case 'current': {
      if (allowed.some(p => p.kind === 'current')) {return 'yes';}
      const folders = allowed.filter((p): p is {kind: 'folder'; path: string} => p.kind === 'folder');
      if (folders.length === 0) {return 'no';}
      if (boundNote === undefined) {return 'depends';}
      return folders.some(f => isInside(f.path, boundNote)) ? 'yes' : 'outside';
    }
  }
}

function placesFor(entries: RightEntry<string>[], kind: string): Place[] {
  return entries.filter(e => e.kinds.includes(kind)).flatMap(e => e.places);
}

/**
 * Whether `declared` fits inside `policy`. `boundNote` (storage-relative, "Note/Work/A.note") is
 * known at Run; without it, `current` against a policy folder is `depends`.
 */
export function fitsPolicy(declared: Rights, policy: Policy, boundNote?: string): Fit {
  const excess: Excess[] = [];
  const depends = new Set<string>();
  const params = new Set<string>();
  const check = (right: Right, allowedPlaces: Place[], place: Place, kind?: string) => {
    // SuperRunner's own input folder is always readable through a file parameter (parameters design PA-R3).
    if (right === 'read' && place.kind === 'file' && isInside(DATA_FOLDER, place.path)) {return;}
    const c = covers(allowedPlaces, place, boundNote);
    if (c === 'yes') {return;}
    if (c === 'param') {
      params.add((place as {name: string}).name);
      return;
    }
    if (c === 'depends') {
      allowedPlaces.filter(p => p.kind === 'folder').forEach(p => depends.add(describePlace(p)));
      return;
    }
    excess.push({
      right,
      kind,
      place: place.kind === 'current' && boundNote ? `the current note (${boundNote})` : describePlace(place),
      reason: c === 'outside' ? 'current-outside-allowed-folders' : 'not-allowed',
      allowed: allowedPlaces.length ? describePlaces(allowedPlaces) : '',
    });
  };
  for (const place of impliedReads(declared)) {check('read', policy.read, place);}
  for (const e of declared.change) {
    for (const kind of e.kinds) {for (const place of e.places) {check('change', placesFor(policy.change, kind), place, kind);}}
  }
  for (const e of declared.delete) {
    for (const kind of e.kinds) {for (const place of e.places) {check('delete', placesFor(policy.delete, kind), place, kind);}}
  }
  const anyOutput = policy.output.some(o => o.kind === 'all');
  for (const o of declared.output) {
    if (o.kind === 'own' || anyOutput) {continue;}
    if (o.kind === 'folder' && policy.output.some(p => p.kind === 'folder' && p.name === o.name)) {continue;}
    excess.push({right: 'output', place: o.kind === 'folder' ? `Outputs/${o.name}` : 'any Outputs folder', reason: 'not-allowed', allowed: ''});
  }
  if (excess.length) {return {kind: 'exceeds', excess};}
  if (depends.size || params.size) {return {kind: 'depends', folders: [...depends], params: [...params]};}
  return {kind: 'fits'};
}

const VERB = {read: 'reads', output: 'writes files to'};
const NOUN = {read: 'reading', output: 'output files'};

/** One excess in plain words: "deletes keywords in Note/Work, but SuperRunner allows no deleting keywords." */
export function describeExcess(e: Excess): string {
  const kinded = e.kind && (e.right === 'change' || e.right === 'delete');
  const what = kinded ? `${rightVerb(e.right as 'change' | 'delete', e.kind!)} in ${e.place}` : `${VERB[e.right as 'read' | 'output']} ${e.place}`;
  const scope = kinded ? rightNoun(e.right as 'change' | 'delete', e.kind!) : NOUN[e.right as 'read' | 'output'];
  if (!e.allowed) {return `${what}, but SuperRunner allows no ${scope}.`;}
  if (e.reason === 'current-outside-allowed-folders') {return `${what}, but SuperRunner allows ${scope} only in ${e.allowed}, and that note isn't in it.`;}
  return `${what}, but SuperRunner allows ${scope} only in ${e.allowed}.`;
}

/** The run log's `policy:` line content. */
export function policyLogLine(p: Policy): string {
  return rightsLogLine(p);
}

/** Every change kind with the places the policy allows it in (for the Settings screen). */
export function policyPlaces(p: Policy): {change: Record<ChangeKind, Place[]>; delete: Record<DeleteKind, Place[]>} {
  const change = {} as Record<ChangeKind, Place[]>;
  for (const k of CHANGE_KINDS) {change[k] = placesFor(p.change, k);}
  const del = {} as Record<DeleteKind, Place[]>;
  for (const k of DELETE_KINDS) {del[k] = placesFor(p.delete, k);}
  return {change, delete: del};
}

/** Builds a policy from per-kind place lists (the editor's shape): one entry per kind with places. */
export function policyFromPlaces(read: Place[], change: Record<ChangeKind, Place[]>, del: Record<DeleteKind, Place[]>, outputAll: boolean): Policy {
  const entries = <K extends string>(m: Record<K, Place[]>): RightEntry<K>[] =>
    (Object.keys(m) as K[]).filter(k => m[k].length > 0).map(k => ({kinds: [k], places: m[k]}));
  return {read, change: entries(change), delete: entries(del), output: outputAll ? [OWN_OUTPUT, {kind: 'all'}] : [OWN_OUTPUT]};
}

/** Whether `next` allows a delete that `prev` didn't (the editor asks before saving that). */
export function widensDelete(prev: Policy, next: Policy): string[] {
  const added: string[] = [];
  for (const k of DELETE_KINDS) {
    const before = placesFor(prev.delete, k);
    for (const p of placesFor(next.delete, k)) {
      if (!before.some(b => covers([b], p, undefined) === 'yes')) {added.push(`keywords in ${describePlace(p)}`);}
    }
  }
  return added;
}

export {ALL, CURRENT};
