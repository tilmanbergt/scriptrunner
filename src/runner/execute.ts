/**
 * Runs a transformed script or library (docs/dev/history/technical-design-mvp.md §3.7,
 * technical-design-script-libraries.md §6.3): new Function over the body from scriptTransform.ts,
 * the runtime helpers it expects (__co, __tick, __pause, __isStop), a time budget that stops busy and
 * waiting code alike, and Cancel. Every unit ends with `//# sourceURL=sr-<kind>-<name>.js`, so stack
 * frames say which file they are in (I0-8: Hermes keeps the name, adds no line offset).
 */
import {BODY_LINE_OFFSET, RUNTIME_PARAMS, SHADOWED_GLOBALS, ScriptSyntaxError, transformScript} from './scriptTransform';
import {ScriptClock} from './scriptClock';
import {hardenRealm, IsolationError} from './realmHardening';
import {ISOLATION_PREFIX} from '../domain/isolationRules';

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

/** A stack frame in SuperRunner-run code: the unit ('script' or a library name) and its line. */
export interface Frame {
  unit: string;
  line: number;
}

export type ScriptFailure =
  | {kind: 'syntax'; message: string; line: number; unit?: string}
  | {kind: 'runtime'; message: string; line: number | null; library?: Frame}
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

/**
 * A library's functions keep running after its top level finished (the script calls them), so its
 * unit is not stopped at the end of evaluation: the run cancels it with `cancel()` when the script ends
 * or is cancelled.
 */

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
const FRAME = /sr-(script|library)-([a-z0-9-]+)\.js:(\d+):(\d+)/g;

function sourceUrl(kind: 'script' | 'library', name: string): string {
  return `\n//# sourceURL=sr-${kind}-${name}.js`;
}

function measureEngineOffset(): number {
  if (engineOffset !== null) {return engineOffset;}
  try {
    // eslint-disable-next-line no-new-func
    new Function('throw new Error("probe");' + sourceUrl('script', 'probe'))();
  } catch (e) {
    FRAME.lastIndex = 0;
    const m = FRAME.exec(String((e as Error)?.stack ?? ''));
    engineOffset = m ? Number(m[3]) - 1 : 0;
  }
  return engineOffset ?? 0;
}

/** Every frame of SuperRunner-run code in `error`'s stack, top first, with unit lines. */
export function framesOf(error: unknown): Frame[] {
  const stack = String((error as Error)?.stack ?? '');
  const offset = measureEngineOffset();
  const frames: Frame[] = [];
  FRAME.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FRAME.exec(stack)) !== null) {
    if (m[2] === 'probe') {continue;}
    // The body's first line is the wrapper (scriptTransform.BODY_LINE_OFFSET), for scripts and libraries alike.
    const line = Number(m[3]) - offset - BODY_LINE_OFFSET;
    if (line >= 1) {frames.push({unit: m[1] === 'script' ? 'script' : m[2], line});}
  }
  return frames;
}

/** The script line of the first script frame in `error`'s stack, or null. */
export function scriptLineOf(error: unknown): number | null {
  return framesOf(error).find(f => f.unit === 'script')?.line ?? null;
}

/** The top frame, if it is in a library (the library line that called or threw). */
export function libraryFrameOf(error: unknown): Frame | null {
  const top = framesOf(error)[0];
  return top && top.unit !== 'script' ? top : null;
}

/**
 * Settings → Check the script engine (design-script-isolation.md §11): compiles one of SuperRunner's own
 * fixed snippets (domain/engineRules.ts ENGINE_FEATURES) as strict code, and runs it only when asked.
 * Never called with script text.
 */
export function tryEngineSnippet(source: string, run: boolean): {ok: true; value?: string} | {ok: false; error: string} {
  let fn: () => unknown;
  try {
    // eslint-disable-next-line no-new-func
    fn = new Function(`"use strict";\n${source}`) as () => unknown;
  } catch (e) {
    return {ok: false, error: String((e as Error)?.message ?? e)};
  }
  if (!run) {return {ok: true};}
  try {
    return {ok: true, value: String(fn())};
  } catch (e) {
    return {ok: false, error: String((e as Error)?.message ?? e)};
  }
}

/**
 * The engine's compile error as script text: Hermes reports "<body line>:<column>:<message>" (S0 §10,
 * the class refusal of the isolation device test); that becomes "line <script line>: <message>".
 */
export function compileErrorOf(raw: string): {message: string; line: number} {
  const at = /^(\d+):(\d+):\s*([\s\S]*)$/.exec(raw);
  const line = at ? Number(at[1]) - BODY_LINE_OFFSET : 0;
  return at && line >= 1 ? {message: `line ${line}: ${at[3]}`, line} : {message: raw, line: 0};
}

interface Unit {
  kind: 'script' | 'library';
  name: string;
  source: string;
}

export function executeScript(source: string, sn: unknown, options: ExecuteOptions = {}): RunHandle {
  return runUnit({kind: 'script', name: 'script', source}, sn, options);
}

/**
 * Evaluates a library (libraries design §6.3) on the run's clock; resolves with its `exports`.
 * Library code gets the same `sn`, loop guard, time budget and Cancel as the script.
 */
export function evaluateLibrary(name: string, source: string, sn: unknown, options: ExecuteOptions = {}): RunHandle {
  return runUnit({kind: 'library', name, source}, sn, options);
}

function runUnit(unit: Unit, sn: unknown, options: ExecuteOptions): RunHandle {
  const {source} = unit;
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
  // An isolation refusal (realmHardening.ts) is as uncatchable as a stop: the transform's catch rethrows both.
  const __isStop = (e: unknown): boolean => e instanceof ScriptStopped || e instanceof IsolationError;

  const done = (async (): Promise<ScriptOutcome> => {
    const ms = () => now() - startedAt;
    // Before the first script of the process: built-ins frozen, code-building constructors refused (§4.3).
    const realm = hardenRealm();
    if (!realm.ok) {
      return {ok: false, failure: {kind: 'runtime', message: `SuperRunner couldn't secure scripts on this device (${realm.problem}), so it runs none.`, line: null}, ms: ms()};
    }
    let body: string;
    try {
      body = transformScript(source);
    } catch (e) {
      const where = unit.kind === 'library' ? {unit: unit.name} : {};
      if (e instanceof ScriptSyntaxError) {
        return {ok: false, failure: {kind: 'syntax', message: e.message, line: e.line, ...where}, ms: ms()};
      }
      return {ok: false, failure: {kind: 'syntax', message: String((e as Error)?.message ?? e), line: 0, ...where}, ms: ms()};
    }
    const params = unit.kind === 'library' ? ['exports', ...RUNTIME_PARAMS, ...SHADOWED_GLOBALS] : [...RUNTIME_PARAMS, ...SHADOWED_GLOBALS];
    let fn: (...a: unknown[]) => unknown;
    try {
      // eslint-disable-next-line no-new-func
      fn = new Function(...params, body + sourceUrl(unit.kind, unit.name)) as (...a: unknown[]) => unknown;
    } catch (e) {
      const {message, line} = compileErrorOf(String((e as Error)?.message ?? e));
      return {ok: false, failure: {kind: 'syntax', message, line}, ms: ms()};
    }
    const exportsObject: Record<string, unknown> = {};
    const call = () =>
      unit.kind === 'library'
        ? Promise.resolve(fn.call(undefined, exportsObject, sn, __co, __tick, __pause, __isStop)).then(() => exportsObject)
        : Promise.resolve(fn.call(undefined, sn, __co, __tick, __pause, __isStop));
    // A waiting script (no ticks) is stopped by this watch; a busy one by __tick.
    const outer = new Promise<never>((_, reject) => {
      rejectOuter = reject;
      watch = setInterval(() => {
        if (clock.overBudget()) {stop('took too long');}
      }, WATCH_EVERY_MS);
    });
    try {
      const value = await Promise.race([call(), outer]);
      return {ok: true, value, ms: ms()};
    } catch (e) {
      if (e instanceof ScriptStopped) {
        return {ok: false, failure: {kind: 'stopped', reason: e.reason, message: e.message}, ms: ms()};
      }
      const message = e instanceof IsolationError ? `${ISOLATION_PREFIX} ${e.message}` : e instanceof Error ? `${e.name}: ${e.message}` : String(e);
      const library = libraryFrameOf(e) ?? undefined;
      return {ok: false, failure: {kind: 'runtime', message, line: scriptLineOf(e) ?? (e as {scriptLine?: number} | null)?.scriptLine ?? null, ...(library ? {library} : {})}, ms: ms()};
    } finally {
      if (watch) {clearInterval(watch);}
      // Late callbacks of a finished script stop at their next tick; a library lives until the run ends.
      if (!stopped && unit.kind === 'script') {stopped = 'cancelled';}
    }
  })();

  return {cancel: () => stop('cancelled'), done};
}
