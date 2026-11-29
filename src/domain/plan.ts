/**
 * The plan a script run produces (docs/dev/history/technical-design-mvp.md §3.8): plain data, no
 * functions, so the review screen can show every change and the apply engine can run it without
 * the script. MVP: one change kind, addRect.
 */

/** A rectangle in page pixels, top left origin (1404 × 1872 on the A5 X). */
export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageSize {
  width: number;
  height: number;
}

interface ChangeBase {
  id: number;
  /** Full device path of the note the change goes to. */
  note: string;
  /** 0-based page index, as the SDK counts. */
  page: number;
  /** Script line that proposed the change, when the stack told us. */
  line?: number;
  /** When a library proposed it on the script's behalf: "std.renameKeywords line 41". */
  via?: string;
  /** The script's reason, shown in review: sn.plan.*(…, {why}). */
  why?: string;
  checked: boolean;
}

export type AddRectChange = ChangeBase & {kind: 'addRect'; rect: PxRect};
export type AddKeywordChange = ChangeBase & {kind: 'addKeyword'; text: string};
export type RenameKeywordChange = ChangeBase & {kind: 'renameKeyword'; from: string; to: string};
export type RemoveKeywordChange = ChangeBase & {kind: 'removeKeyword'; text: string};

export type Change = AddRectChange | AddKeywordChange | RenameKeywordChange | RemoveKeywordChange;
export type ChangeKind = Change['kind'];

export function isKeywordChange(c: Change): c is AddKeywordChange | RenameKeywordChange | RemoveKeywordChange {
  return c.kind !== 'addRect';
}

export function isRemoval(c: Change): c is RemoveKeywordChange {
  return c.kind === 'removeKeyword';
}

/** The bound note's file at Run, for the log header (its date and size are not compared, MVP §14). */
export interface Fingerprint {
  path: string;
  mtimeMs: number;
  size: number;
  pageCount: number;
}

/**
 * What "the note hasn't changed since the plan" is checked against (technical-design-0.2.md §7.5):
 * the page count, and for every page the plan changes its element count and its keywords. Date and
 * size are kept for the log only (a save may rewrite the file without a content change).
 */
export interface NoteFingerprint {
  path: string;
  mtimeMs: number;
  size: number;
  pageCount: number;
  /** 0-based page → its element count and keywords (sorted). */
  pages: Record<number, {elements: number; keywords: string[]}>;
}

export interface Plan {
  runId: string;
  script: string;
  scriptHash: string;
  /** The note open at Run (`current`). */
  note: string;
  /** One per note the plan changes. */
  fingerprints: Record<string, NoteFingerprint>;
  changes: Change[];
  createdAt: number;
  /** Set on a plan that undoes an earlier apply (§7.7): that run's id. */
  undoOf?: string;
}

/** Why `rect` can't go on a page of `size`, or null when it can. */
export function rectProblem(rect: unknown, size: PageSize): string | null {
  if (typeof rect !== 'object' || rect === null) {return 'the rectangle must be an object {x, y, w, h}';}
  const r = rect as Record<string, unknown>;
  for (const key of ['x', 'y', 'w', 'h']) {
    const v = r[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) {return `rectangle ${key} must be a number, got ${String(v)}`;}
  }
  const {x, y, w, h} = r as unknown as PxRect;
  if (w <= 0 || h <= 0) {return `rectangle size must be positive, got ${w} × ${h}`;}
  if (x < 0 || y < 0 || x + w > size.width || y + h > size.height) {
    return `rectangle ${x},${y} ${w}×${h} doesn't fit on the page (${size.width} × ${size.height})`;
  }
  return null;
}

/**
 * Why `page` isn't a page of a note with `pageCount` pages, or null. `page` is a script page: scripts
 * count from 1, as the device shows pages (technical-design-0.2.md D1).
 */
export function pageProblem(page: unknown, pageCount: number): string | null {
  if (typeof page !== 'number' || !Number.isInteger(page)) {return `page must be a whole number, got ${String(page)}`;}
  if (page < 1 || page > pageCount) {return `page ${page} doesn't exist: pages are 1 to ${pageCount}`;}
  return null;
}

/** "p. 3 addRect 20,20 100×100", "p. 2 + keyword \"GTD\"" - one line in the log and the review list. */
export function describeChange(c: Change): string {
  const p = `p. ${c.page + 1}`;
  switch (c.kind) {
    case 'addRect':
      return `${p} addRect ${c.rect.x},${c.rect.y} ${c.rect.w}×${c.rect.h}`;
    case 'addKeyword':
      return `${p} + keyword "${c.text}"`;
    case 'renameKeyword':
      return `${p} keyword "${c.from}" → "${c.to}"`;
    case 'removeKeyword':
      return `${p} − keyword "${c.text}"`;
  }
}

/** What changed between the plan's fingerprint of a note and now, in words, or null when nothing did. */
export function fingerprintChange(plan: NoteFingerprint, now: NoteFingerprint): string | null {
  if (plan.path !== now.path) {return 'it is another note';}
  if (plan.pageCount !== now.pageCount) {return `${now.pageCount} pages now, ${plan.pageCount} before`;}
  // `now` holds the pages about to be applied; a page the person unchecked may have changed freely.
  for (const [key, nowPage] of Object.entries(now.pages)) {
    const before = plan.pages[Number(key)];
    if (!before) {continue;}
    const page = Number(key) + 1;
    if (before.elements !== nowPage.elements) {return `page ${page} has ${nowPage.elements} elements now, ${before.elements} before`;}
    if (before.keywords.join('\n') !== nowPage.keywords.join('\n')) {return `the keywords on page ${page} changed`;}
  }
  return null;
}

export function sameFingerprint(a: NoteFingerprint, b: NoteFingerprint): boolean {
  return fingerprintChange(a, b) === null;
}

/** note → the pages (0-based, ascending) its changes go to. */
export function plannedPages(changes: Change[]): Map<string, number[]> {
  const m = new Map<string, Set<number>>();
  for (const c of changes) {
    if (!m.has(c.note)) {m.set(c.note, new Set());}
    m.get(c.note)!.add(c.page);
  }
  return new Map([...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([n, pages]) => [n, [...pages].sort((x, y) => x - y)]));
}

/**
 * The change that undoes `c` (technical-design-0.2.md §7.7): add ↔ remove, rename back. Null for a
 * change that can't be undone this way (rectangles: erase them by hand).
 */
export function inverseOf(c: Change): Change | null {
  switch (c.kind) {
    case 'addKeyword':
      return {...c, kind: 'removeKeyword', text: c.text, checked: true};
    case 'removeKeyword':
      return {...c, kind: 'addKeyword', text: c.text, checked: true};
    case 'renameKeyword':
      return {...c, kind: 'renameKeyword', from: c.to, to: c.from, checked: true};
    case 'addRect':
      return null;
  }
}
