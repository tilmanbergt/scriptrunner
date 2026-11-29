/**
 * Collects the changes a script proposes (docs/dev/history/technical-design-mvp.md §3.7–3.8).
 * Validates at once - page in range, rectangle on the page, inside the run's scope - and throws a
 * script error naming the problem, so a wrong call stops the run at its line.
 */
import {Change, PageSize, pageProblem, PxRect, rectProblem} from '../domain/plan';
import {changeProblem, ResolvedScope} from '../domain/scope';

export class ScriptCallError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScriptCallError';
  }
}

/** The most changes one run may propose; a runaway loop shouldn't fill the review screen. */
export const MAX_CHANGES = 5000;

export class PlanRecorder {
  readonly changes: Change[] = [];

  constructor(
    private readonly scope: ResolvedScope,
    private readonly pageSize: (page: number) => PageSize,
  ) {}

  /** `page` as the script counts (from 1); the plan keeps SDK pages (from 0). */
  addRect(page: unknown, rect: unknown, line: number | null): void {
    const pageErr = pageProblem(page, this.scope.pageCount);
    if (pageErr) {throw new ScriptCallError(`sn.plan.addRect: ${pageErr}`);}
    const p = (page as number) - 1;
    const rectErr = rectProblem(rect, this.pageSize(p));
    if (rectErr) {throw new ScriptCallError(`sn.plan.addRect: ${rectErr}`);}
    if (this.changes.length >= MAX_CHANGES) {throw new ScriptCallError(`sn.plan.addRect: more than ${MAX_CHANGES} changes`);}
    const r = rect as PxRect;
    const change: Change = {
      id: this.changes.length + 1,
      kind: 'addRect',
      page: p,
      rect: {x: r.x, y: r.y, w: r.w, h: r.h},
      line: line ?? undefined,
      checked: true,
    };
    const scopeErr = changeProblem(this.scope, this.scope.note, change);
    if (scopeErr) {throw new ScriptCallError(`sn.plan.addRect: ${scopeErr}`);}
    this.changes.push(change);
  }
}
