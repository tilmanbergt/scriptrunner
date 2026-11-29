/**
 * What a run may read and change (layer L2, docs/dev/history/technical-design-mvp.md §3.4). The
 * MVP has one fixed scope; script-declared rights (§8) will only add a parser that produces a
 * different `Scope`. Pure: no I/O.
 */
import {Change} from './plan';

export type Access = 'boundNote' | 'none';

export interface Scope {
  read: Access;
  add: Access;
  modify: Access;
  delete: Access;
  output: 'none';
}

/** Read the note the run started on, add elements to it; nothing else. */
export const MVP_SCOPE: Scope = Object.freeze({
  read: 'boundNote',
  add: 'boundNote',
  modify: 'none',
  delete: 'none',
  output: 'none',
});

/** A scope with its placeholders filled in: fixed paths, nothing left to resolve later. */
export interface ResolvedScope {
  readonly scope: Scope;
  readonly note: string;
  readonly pageCount: number;
}

export function resolveScope(scope: Scope, boundNote: string, pageCount: number): ResolvedScope {
  return Object.freeze({scope, note: boundNote, pageCount});
}

/** Why reading `page` of `path` is outside the scope, or null when it is allowed. */
export function readProblem(rs: ResolvedScope, path: string, page: number): string | null {
  if (rs.scope.read === 'none') {return 'this script may not read notes';}
  if (path !== rs.note) {return `reads ${path}, which this script may not read`;}
  if (!Number.isInteger(page) || page < 0 || page >= rs.pageCount) {
    return `page ${page} doesn't exist: pages are 0 to ${rs.pageCount - 1}`;
  }
  return null;
}

/** Why `change` (to `path`) is outside the scope, or null when it is allowed. */
export function changeProblem(rs: ResolvedScope, path: string, change: Change): string | null {
  if (path !== rs.note) {return `changes ${path}, which this script may not change`;}
  switch (change.kind) {
    case 'addRect':
      if (rs.scope.add === 'none') {return 'this script may not add elements';}
      if (change.page < 0 || change.page >= rs.pageCount) {return `page ${change.page} doesn't exist`;}
      return null;
  }
}

/** The scope in plain words, for the Scripts screen's detail panel. */
export function describeScope(scope: Scope): {reads: string; proposes: string} {
  return {
    reads: scope.read === 'boundNote' ? 'this note' : 'nothing',
    proposes: scope.add === 'boundNote' ? 'new shapes in this note' : 'nothing',
  };
}
