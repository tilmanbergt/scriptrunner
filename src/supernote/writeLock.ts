/**
 * Phase lock and write tickets (layer L4, docs/dev/history/technical-design-mvp.md §3.4.5).
 *
 * One module-level phase: idle | running | review | applying. A note can only be written while
 * applying, and only with the WriteTicket that gate W issued for that run, for the notes and the
 * change kinds of its plan (technical-design-0.2.md §7.4). Every note-writing call in
 * supernote/noteFileApi.ts and supernote/keywordApi.ts calls assertNoteWrite first.
 *
 * beginApply may only be imported by runner/gates.ts (lint rule in .eslintrc.js); tickets are
 * recognised by identity (a WeakSet), so a ticket-shaped object made anywhere else doesn't work.
 */
import {log, logError} from '../utils/log';

export type Phase = 'idle' | 'running' | 'review' | 'applying';

/** What a write does: add content elements, add a keyword, delete a keyword. */
export type WriteKind = 'elements' | 'keyword-add' | 'keyword-delete';

export interface WriteTicket {
  readonly runId: string;
  readonly notes: ReadonlySet<string>;
  readonly kinds: ReadonlySet<WriteKind>;
}

export class PhaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhaseError';
  }
}

let phase: Phase = 'idle';
let current: WriteTicket | null = null;
const issued = new WeakSet<WriteTicket>();
const listeners = new Set<(p: Phase) => void>();

export function getPhase(): Phase {
  return phase;
}

export function subscribePhase(listener: (p: Phase) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function enter(next: Phase): void {
  if (phase === next) {return;}
  log('phase:', phase, '→', next);
  phase = next;
  listeners.forEach(l => l(next));
}

/** idle, running or review. Applying is entered only through beginApply. */
export function setPhase(next: Exclude<Phase, 'applying'>): void {
  if (phase === 'applying') {throw new PhaseError(`can't switch to ${next} while applying`);}
  enter(next);
}

/** Gate W, after all its checks passed: the one way into the applying phase. */
export function beginApply(runId: string, notes: string[], kinds: WriteKind[]): WriteTicket {
  if (phase === 'applying') {throw new PhaseError('an apply is already running');}
  const ticket: WriteTicket = Object.freeze({runId, notes: new Set(notes), kinds: new Set(kinds)});
  issued.add(ticket);
  current = ticket;
  enter('applying');
  return ticket;
}

/** The apply engine, when it ends (success or failure): the ticket stops working. */
export function endApply(ticket: WriteTicket): void {
  issued.delete(ticket);
  if (current === ticket) {current = null;}
  if (phase === 'applying') {enter('idle');}
}

/** Throws PhaseError unless `ticket` is the live ticket for this kind of write to `path` right now. */
export function assertNoteWrite(ticket: WriteTicket | null | undefined, path: string, call: string, kind: WriteKind): void {
  let problem: string | null = null;
  if (phase !== 'applying') {problem = 'note writes are only possible while applying';}
  else if (!ticket || !issued.has(ticket) || ticket !== current) {problem = 'note writes need the write ticket of the running apply';}
  else if (!ticket.notes.has(path)) {problem = `this apply may not write ${path}`;}
  else if (!ticket.kinds.has(kind)) {problem = `this apply may not ${kind === 'elements' ? 'add content elements' : kind === 'keyword-add' ? 'add keywords' : 'delete keywords'}`;}
  if (problem) {
    logError(`${call}: refused (${problem})`, path);
    throw new PhaseError(problem);
  }
}

/** Test helper. */
export function resetWriteLockForTests(): void {
  phase = 'idle';
  current = null;
  listeners.clear();
}
