/**
 * Runs a transformed script (docs/dev/history/technical-design-mvp.md §3.7): new Function over the
 * body from scriptTransform.ts, the runtime helpers it expects (__co, __tick, __pause, __isStop),
 * a time budget that stops busy and waiting scripts alike, and Cancel.
 */
import {RUNTIME_PARAMS, SHADOWED_GLOBALS, ScriptSyntaxError, transformScript} from './scriptTransform';
import {ScriptClock} from './scriptClock';

export type StopReason = 'took too long' | 'cancelled';

/** Thrown into the script by the loop guard or the time limit; scripts can't catch it. */
export class ScriptStopped extends Error {
  readonly reason: StopReason;
  constructor(reason: StopReason) {
    super(reason === 'took too long' ? 'The script took too long and was stopped.' : 'The script was cancelled.');
    this.name = 'ScriptStopped';
    this.reason = reason;
  }
}

export type ScriptFailure =
  | {kind: 'syntax'; message: string; line: number}
  | {kind: 'runtime'; message: string; line: number | null}
  | {kind: 'stopped'; reason: StopReason; message: string};

export type ScriptOutcome = {ok: true; value: unknown; ms: number} | {ok: false; failure: ScriptFailure; ms: number};

export interface RunHandle {
  cancel(): void;
  done: Promise<ScriptOutcome>;
}

export interface ExecuteOptions {
  /** The run's clock; its budget counts the script's own time (scriptClock.ts). Default: a new one. */
  clock?: ScriptClock;
  /** Shortcut for tests: a new clock with this budget. */
  budgetMs?: number;
  /** How long a busy script may hold the thread before it yields (where it can). */
  sliceMs?: number;
  now?: () => number;
}

const DEFAULT_SLICE_MS = 100;
const CLOCK_EVERY = 256;
const WATCH_EVERY_MS = 250;

/** Runs a generator to completion, resolving each yielded value like await does. */
export function __co(genFn: (...a: unknown[]) => Generator<unknown, unknown, unknown>, self?: unknown, args?: ArrayLike<unknown>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let gen: Generator<unknown, unknown, unknown>;
    try {
      gen = genFn.apply(self, Array.from(args ?? []));
    } catch (e) {
      reject(e);
      return;
    }
    const step = (method: 'next' | 'throw', value: unknown) => {
      let r: IteratorResult<unknown, unknown>;
      try {
        r = method === 'next' ? gen.next(value) : gen.throw(value);
      } catch (e) {
        reject(e);
        return;
      }
      if (r.done) {
        resolve(r.value);
        return;
      }
      Promise.resolve(r.value).then(v => step('next', v), e => step('throw', e));
    };
    step('next', undefined);
  });
}

/** Line offset of this engine's stack positions inside a new Function body (Hermes: 0, V8: 2). */
let engineOffset: number | null = null;
const POSITION = /(?:\(|<anonymous>):(\d+):(\d+)\)/;

function measureEngineOffset(): number {
  if (engineOffset !== null) {return engineOffset;}
  try {
    // eslint-disable-next-line no-new-func
    new Function('throw new Error("probe");')();
  } catch (e) {
    const m = POSITION.exec(String((e as Error)?.stack ?? ''));
    engineOffset = m ? Number(m[1]) - 1 : 0;
  }
  return engineOffset ?? 0;
}

/** The script line of the first script frame in `error`'s stack, or null. */
export function scriptLineOf(error: unknown): number | null {
  const m = POSITION.exec(String((error as Error)?.stack ?? ''));
  if (!m) {return null;}
  const bodyLine = Number(m[1]) - measureEngineOffset();
  const line = bodyLine - 1; // the body's first line is the wrapper (scriptTransform.BODY_LINE_OFFSET)
  return line >= 1 ? line : null;
}

export function executeScript(source: string, sn: unknown, options: ExecuteOptions = {}): RunHandle {
  const now = options.now ?? Date.now;
  const clock = options.clock ?? new ScriptClock(now, options.budgetMs);
  const sliceMs = options.sliceMs ?? DEFAULT_SLICE_MS;
  const startedAt = now();
  let stopped: StopReason | null = null;
  let calls = 0;
  let lastYield = startedAt;
  let watch: ReturnType<typeof setInterval> | null = null;
  let rejectOuter: ((e: unknown) => void) | null = null;

  const stop = (reason: StopReason) => {
    if (stopped) {return;}
    stopped = reason;
    rejectOuter?.(new ScriptStopped(reason));
  };

  const __tick = (): boolean => {
    if (stopped) {throw new ScriptStopped(stopped);}
    calls++;
    if (calls % CLOCK_EVERY !== 0) {return false;}
    if (clock.overBudget()) {
      stop('took too long');
      throw new ScriptStopped('took too long');
    }
    return now() - lastYield >= sliceMs;
  };
  const __pause = (): Promise<void> =>
    new Promise(resolve =>
      setTimeout(() => {
        lastYield = now();
        resolve(); // a stop that came in meanwhile is thrown by the next __tick
      }, 10),
    );
  const __isStop = (e: unknown): boolean => e instanceof ScriptStopped;

  const done = (async (): Promise<ScriptOutcome> => {
    const ms = () => now() - startedAt;
    let body: string;
    try {
      body = transformScript(source);
    } catch (e) {
      if (e instanceof ScriptSyntaxError) {
        return {ok: false, failure: {kind: 'syntax', message: e.message, line: e.line}, ms: ms()};
      }
      return {ok: false, failure: {kind: 'syntax', message: String((e as Error)?.message ?? e), line: 0}, ms: ms()};
    }
    let fn: (...a: unknown[]) => unknown;
    try {
      // eslint-disable-next-line no-new-func
      fn = new Function(...RUNTIME_PARAMS, ...SHADOWED_GLOBALS, body) as (...a: unknown[]) => unknown;
    } catch (e) {
      return {ok: false, failure: {kind: 'syntax', message: String((e as Error)?.message ?? e), line: 0}, ms: ms()};
    }
    // A waiting script (no ticks) is stopped by this watch; a busy one by __tick.
    const outer = new Promise<never>((_, reject) => {
      rejectOuter = reject;
      watch = setInterval(() => {
        if (clock.overBudget()) {stop('took too long');}
      }, WATCH_EVERY_MS);
    });
    try {
      const value = await Promise.race([Promise.resolve(fn.call(undefined, sn, __co, __tick, __pause, __isStop)), outer]);
      return {ok: true, value, ms: ms()};
    } catch (e) {
      if (e instanceof ScriptStopped) {
        return {ok: false, failure: {kind: 'stopped', reason: e.reason, message: e.message}, ms: ms()};
      }
      const message = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
      return {ok: false, failure: {kind: 'runtime', message, line: scriptLineOf(e)}, ms: ms()};
    } finally {
      if (watch) {clearInterval(watch);}
      if (!stopped) {stopped = 'cancelled';} // late callbacks of a finished script stop at their next tick
    }
  })();

  return {cancel: () => stop('cancelled'), done};
}
