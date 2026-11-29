/**
 * The `sn` object a script sees (technical-design-0.2.md §3, API level 2). Built per run, frozen,
 * bound to the run's note; it has no write function: changes only go into the plan. Pages count
 * from 1, as the device shows them; `sn` converts to the SDK's 0-based pages at its edge.
 *
 *   sn.version                       → 2
 *   sn.note()                        → {name, page, pageCount}
 *   sn.elements(page, {type})        → [{kind, num, layer, rect, text}]
 *   sn.log(...values)
 *   sn.plan.addRect(page, {x,y,w,h})
 *
 * Reads run with the run's clock stopped (scriptClock.ts), so reading a long note doesn't use up
 * the script's time. With "Trace sn calls" on, every call goes into the run log with its
 * arguments, result and duration.
 */
import {PageSize, pageProblem} from '../domain/plan';
import {readProblem, ResolvedScope} from '../domain/scope';
import {formatLogValue} from '../domain/runLogFormat';
import {fileName} from '../supernote/devicePaths';
import {ElementKind, NoteElement} from '../supernote/noteFileApi';
import {scriptLineOf} from './execute';
import {PlanRecorder, ScriptCallError} from './planRecorder';
import {RunLog} from './runLog';
import {ScriptClock} from './scriptClock';

/** The script API level (libraries design LR9): 1 = MVP (pages from 0), 2 = 0.2.0. */
export const SN_VERSION = 2;

export interface SnProgress {
  /** sn.elements calls finished. */
  reads: number;
  /** Distinct pages read so far. */
  pagesRead: number;
  /** The last page read, counted from 1. */
  lastPage: number | null;
}

export interface SnContext {
  scope: ResolvedScope;
  /** The page on screen at Run, SDK-counted (from 0). */
  startPage: number;
  pageSize: (page: number) => PageSize;
  readElements: (page: number, path: string) => Promise<NoteElement[]>;
  recorder: PlanRecorder;
  runLog: RunLog;
  clock: ScriptClock;
  trace: boolean;
  onProgress?: (p: SnProgress) => void;
}

const KINDS: ReadonlySet<string> = new Set<ElementKind>(['stroke', 'title', 'picture', 'textbox', 'link', 'geometry', 'star', 'other']);

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value as object).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function args(list: unknown[]): string {
  return list.filter(a => a !== undefined).map(formatLogValue).join(', ');
}

export function buildSn(ctx: SnContext) {
  const {scope, runLog, clock} = ctx;
  const progress: SnProgress = {reads: 0, pagesRead: 0, lastPage: null};
  const pagesSeen = new Set<number>();

  /** The script line of the current sn call, only looked up when tracing (a stack trace costs). */
  const callerLine = (): number | null => (ctx.trace ? scriptLineOf(new Error()) : null);

  const trace = (line: number | null, call: string, outcome: string, ms?: number) => {
    if (!ctx.trace) {return;}
    runLog.add('trace', `${line ? `line ${line} ` : ''}${call} ${outcome}${ms !== undefined ? ` · ${ms} ms` : ''}`);
  };

  /** Runs a synchronous sn call, tracing it; errors are traced and rethrown. */
  const sync = <T>(line: number | null, call: string, fn: () => T, describe: (r: T) => string): T => {
    try {
      const r = fn();
      trace(line, call, `→ ${describe(r)}`);
      return r;
    } catch (e) {
      trace(line, call, `✗ ${(e as Error).message}`);
      throw e;
    }
  };

  const sn = {
    version: SN_VERSION,

    note: () =>
      sync(callerLine(), 'sn.note()', () => deepFreeze({name: fileName(scope.note), page: ctx.startPage + 1, pageCount: scope.pageCount}), formatLogValue),

    elements: async (page: unknown, options?: {type?: unknown}) => {
      const line = callerLine();
      const call = `sn.elements(${args([page, options])})`;
      const started = Date.now();
      try {
        const pageErr = pageProblem(page, scope.pageCount);
        if (pageErr) {throw new ScriptCallError(`sn.elements: ${pageErr}`);}
        const sdkPage = (page as number) - 1;
        const problem = readProblem(scope, scope.note, sdkPage);
        if (problem) {throw new ScriptCallError(`sn.elements: ${problem}`);}
        const type = options?.type;
        if (type !== undefined && (typeof type !== 'string' || !KINDS.has(type))) {
          throw new ScriptCallError(`sn.elements: unknown type ${String(type)}; use one of ${[...KINDS].join(', ')}`);
        }
        const all = await clock.hostCall(() => ctx.readElements(sdkPage, scope.note));
        const result = deepFreeze(type === undefined ? all : all.filter(e => e.kind === type));
        progress.reads++;
        pagesSeen.add(page as number);
        progress.pagesRead = pagesSeen.size;
        progress.lastPage = page as number;
        ctx.onProgress?.({...progress});
        trace(line, call, `→ ${result.length} element${result.length === 1 ? '' : 's'}`, Date.now() - started);
        return result;
      } catch (e) {
        trace(line, call, `✗ ${(e as Error).message}`, Date.now() - started);
        throw e;
      }
    },

    log: (...values: unknown[]) => {
      runLog.add('log', values.map(formatLogValue).join(' '));
    },

    plan: {
      addRect: (page: unknown, rect: unknown): void => {
        const line = scriptLineOf(new Error());
        sync(
          ctx.trace ? line : null,
          `sn.plan.addRect(${args([page, rect])})`,
          () => {
            ctx.recorder.addRect(page, rect, line);
            return ctx.recorder.changes.length;
          },
          n => `change ${n}`,
        );
      },
    },
  };
  return deepFreeze(sn);
}

export type Sn = ReturnType<typeof buildSn>;
