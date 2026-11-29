/**
 * Collects the changes a script proposes (technical-design-0.2.md §7.1–7.2). `sn.plan.*` calls are
 * synchronous: what can be checked at once is checked at once - the note and kind inside the run's
 * scope, the page, the rectangle, the keyword text - and a failure throws a script error naming the
 * line. What needs the note's keywords is checked by `finish()` when the script has ended, against the
 * keywords as the run read them: a rename or removal must name a keyword on that page, two changes to
 * one keyword are an error, an add of a keyword already there is ignored and counted.
 */
import {MAX_CHANGES, MAX_KEYWORD_LENGTH} from '../domain/limits';
import {Change, PageSize, pageProblem, PxRect, rectProblem} from '../domain/plan';
import {storageRelative} from '../domain/rights';
import {changeProblem, ResolvedScope} from '../domain/scope';

export {MAX_CHANGES};

export class ScriptCallError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScriptCallError';
  }
}

/** Where a change came from: the script line, and the library line when a library proposed it. */
export interface Origin {
  line: number | null;
  via?: string;
  why?: string;
}

/** A note as the recorder knows it: full path and page count (from an sn note handle). */
export interface RecorderNote {
  path: string;
  pageCount: number;
}

/** A change before it gets its id and checkbox (Omit over each member of the union). */
type NewChange = Change extends infer C ? (C extends Change ? Omit<C, 'id' | 'checked'> : never) : never;

function keywordTextProblem(text: unknown): string | null {
  if (typeof text !== 'string') {return `the keyword must be a string, got ${typeof text}`;}
  const t = text.trim();
  if (t === '') {return 'the keyword is empty';}
  if (/[\r\n]/.test(t)) {return 'a keyword has no line breaks';}
  if (t.length > MAX_KEYWORD_LENGTH) {return `"${t}" is ${t.length} characters; keywords have at most ${MAX_KEYWORD_LENGTH}`;}
  return null;
}

function keyOf(c: Change): string {
  switch (c.kind) {
    case 'addRect':
      return `rect|${c.note}|${c.page}|${c.rect.x},${c.rect.y},${c.rect.w},${c.rect.h}`;
    case 'addKeyword':
      return `add|${c.note}|${c.page}|${c.text}`;
    case 'renameKeyword':
      return `rename|${c.note}|${c.page}|${c.from}|${c.to}`;
    case 'removeKeyword':
      return `remove|${c.note}|${c.page}|${c.text}`;
  }
}

export class PlanRecorder {
  changes: Change[] = [];
  /** Identical changes asked for twice (kept once), and adds of keywords already there. */
  ignored = 0;
  private readonly keys = new Set<string>();

  constructor(
    private readonly scope: ResolvedScope,
    private readonly pageSize: (page: number) => PageSize,
  ) {}

  private push(change: NewChange, call: string): void {
    const c = {...change, id: 0, checked: true} as Change;
    const scopeErr = changeProblem(this.scope, c.note, c);
    if (scopeErr) {throw new ScriptCallError(`${call}: ${scopeErr}`);}
    const key = keyOf(c);
    if (this.keys.has(key)) {
      this.ignored++;
      return;
    }
    if (this.changes.length >= MAX_CHANGES) {throw new ScriptCallError(`${call}: more than ${MAX_CHANGES} changes`);}
    this.keys.add(key);
    c.id = this.changes.length + 1;
    this.changes.push(c);
  }

  private page(call: string, page: unknown, pageCount: number): number {
    const err = pageProblem(page, pageCount);
    if (err) {throw new ScriptCallError(`${call}: ${err}`);}
    return (page as number) - 1;
  }

  private origin(o: Origin): {line?: number; via?: string; why?: string} {
    return {line: o.line ?? undefined, via: o.via, why: o.why};
  }

  /** `page` as the script counts (from 1); the plan keeps SDK pages (from 0). The current note only. */
  addRect(page: unknown, rect: unknown, o: Origin): void {
    const call = 'sn.plan.addRect';
    const p = this.page(call, page, this.scope.pageCount);
    const rectErr = rectProblem(rect, this.pageSize(p));
    if (rectErr) {throw new ScriptCallError(`${call}: ${rectErr}`);}
    const r = rect as PxRect;
    this.push({kind: 'addRect', note: this.scope.note, page: p, rect: {x: r.x, y: r.y, w: r.w, h: r.h}, ...this.origin(o)}, call);
  }

  addKeyword(note: RecorderNote, page: unknown, text: unknown, o: Origin): void {
    const call = 'sn.plan.addKeyword';
    const p = this.page(call, page, note.pageCount);
    const err = keywordTextProblem(text);
    if (err) {throw new ScriptCallError(`${call}: ${err}`);}
    this.push({kind: 'addKeyword', note: note.path, page: p, text: (text as string).trim(), ...this.origin(o)}, call);
  }

  renameKeyword(note: RecorderNote, page: unknown, from: unknown, to: unknown, o: Origin): void {
    const call = 'sn.plan.renameKeyword';
    const p = this.page(call, page, note.pageCount);
    if (typeof from !== 'string' || from === '') {throw new ScriptCallError(`${call}: name the keyword to rename, as text`);}
    const err = keywordTextProblem(to);
    if (err) {throw new ScriptCallError(`${call}: ${err}`);}
    if (from === (to as string).trim()) {
      this.ignored++;
      return;
    }
    this.push({kind: 'renameKeyword', note: note.path, page: p, from, to: (to as string).trim(), ...this.origin(o)}, call);
  }

  removeKeyword(note: RecorderNote, page: unknown, text: unknown, o: Origin): void {
    const call = 'sn.plan.removeKeyword';
    const p = this.page(call, page, note.pageCount);
    if (typeof text !== 'string' || text === '') {throw new ScriptCallError(`${call}: name the keyword to remove, as text`);}
    this.push({kind: 'removeKeyword', note: note.path, page: p, text, ...this.origin(o)}, call);
  }

  /**
   * The checks that need each note's keywords (as the run read them, `keywordsOf`), when the script
   * has ended. Throws a ScriptCallError naming the line of the first change that can't be applied.
   */
  async finish(keywordsOf: (path: string) => Promise<Array<{page: number; text: string}>>): Promise<void> {
    const kept: Change[] = [];
    const touched = new Map<string, number | undefined>(); // note|page|keyword → line of the change that uses it
    const byNote = new Map<string, Array<{page: number; text: string}>>();
    const line = (c: Change) => (c.line ? `line ${c.line}: ` : '');
    for (const c of this.changes) {
      if (c.kind === 'addRect') {
        kept.push(c);
        continue;
      }
      if (!byNote.has(c.note)) {byNote.set(c.note, await keywordsOf(c.note));}
      const onPage = byNote.get(c.note)!.filter(k => k.page === c.page).map(k => k.text);
      const where = `p. ${c.page + 1} of ${storageRelative(c.note)}`;
      if (c.kind === 'addKeyword') {
        if (onPage.includes(c.text)) {
          this.ignored++;
          continue;
        }
      } else {
        const name = c.kind === 'renameKeyword' ? c.from : c.text;
        if (!onPage.includes(name)) {
          throw new ScriptCallError(`${line(c)}sn.plan.${c.kind}: there is no keyword "${name}" on ${where} (keywords there: ${onPage.length ? onPage.map(t => `"${t}"`).join(', ') : 'none'})`);
        }
        const k = `${c.note}|${c.page}|${name}`;
        if (touched.has(k)) {
          const other = touched.get(k);
          throw new ScriptCallError(`${line(c)}sn.plan.${c.kind}: "${name}" on ${where} is already planned to change${other ? ` (line ${other})` : ''}`);
        }
        touched.set(k, c.line);
      }
      kept.push(c);
    }
    this.changes = kept.map((c, i) => ({...c, id: i + 1}));
  }
}
