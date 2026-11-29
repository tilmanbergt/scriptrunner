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

export interface AddRectChange {
  id: number;
  kind: 'addRect';
  /** 0-based page index, as the SDK counts. */
  page: number;
  rect: PxRect;
  /** Script line that proposed the change, when the stack told us. */
  line?: number;
  checked: boolean;
}

export type Change = AddRectChange;

/**
 * What "the note hasn't changed since the plan" is checked against (docs/dev/history/technical-
 * design-mvp.md §3.4.3). The NOTE app may rewrite the file on every save, so the file's date and
 * size are kept for the log only; the check compares the page count and the number of elements on
 * every page the plan changes.
 */
export interface Fingerprint {
  path: string;
  mtimeMs: number;
  size: number;
  pageCount: number;
  /** page (0-based) → number of elements on it, for the pages the plan changes. */
  pageElements?: Record<number, number>;
}

export interface Plan {
  runId: string;
  script: string;
  scriptHash: string;
  note: string;
  fingerprint: Fingerprint;
  changes: Change[];
  createdAt: number;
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

/** "p. 3 addRect 20,20 100×100" - one line in the log and the review list. */
export function describeChange(c: Change): string {
  return `p. ${c.page + 1} addRect ${c.rect.x},${c.rect.y} ${c.rect.w}×${c.rect.h}`;
}

/** What changed between the plan's fingerprint and now, in words, or null when nothing did. */
export function fingerprintChange(plan: Fingerprint, now: Fingerprint): string | null {
  if (plan.path !== now.path) {return 'it is another note';}
  if (plan.pageCount !== now.pageCount) {return `it has ${now.pageCount} pages now, ${plan.pageCount} before`;}
  // `now` holds the pages about to be applied; a page the person unchecked may have changed freely.
  for (const [page, nowCount] of Object.entries(now.pageElements ?? {})) {
    const count = plan.pageElements?.[Number(page)];
    if (count !== undefined && nowCount !== count) {return `page ${Number(page) + 1} has ${nowCount} elements now, ${count} before`;}
  }
  return null;
}

export function sameFingerprint(a: Fingerprint, b: Fingerprint): boolean {
  return fingerprintChange(a, b) === null;
}

/** The pages a plan changes, ascending. */
export function plannedPages(changes: Change[]): number[] {
  return [...new Set(changes.map(c => c.page))].sort((x, y) => x - y);
}
