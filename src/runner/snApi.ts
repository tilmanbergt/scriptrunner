/**
 * The `sn` object a script sees (technical-design-0.2.md §3, API level 2). Built per run, frozen;
 * it has no write function: changes only go into the plan. Pages count from 1, as the device shows
 * them; `sn` converts to the SDK's 0-based pages at its edge.
 *
 *   sn.version                                   → 2
 *   sn.note()                                    → the current note (a note handle, plus .page)
 *   sn.notes({folder, recursive = true})         → note handles in a folder the script may read
 *   sn.elements(page, {type})                    = sn.note().elements(page, {type})
 *   note.name .path .folder .folderName .mtime .pageCount .isCurrent
 *   note.keywords() → [{page, text}]   note.titles() → [{page, rect, style, covers}]   note.stars() → [page]
 *   note.elements(page, {type})                  → [{kind, num, layer, rect, text}]
 *   sn.log(...values), sn.section(title), sn.count(key, n = 1), sn.report.add({note, page, text})
 *   sn.out.write(name, text, {folder})           → kept, written when the run ends without an error
 *   sn.plan.addRect(page, {x,y,w,h}, {why})      (current note)
 *   sn.plan.addKeyword(note, page, text, {why}) / renameKeyword(note, page, old, new, {why}) / removeKeyword(note, page, text, {why})
 *   sn.use(name)                                 → a library's exports (needs // @use name)
 *   sn.params                                    → the values of the script's // @param lines (frozen):
 *                                                  text, number, bool as they are; folder a path string;
 *                                                  note a note handle; file a file handle {name, path, folder, text()}
 *
 * Reads run with the run's clock stopped (scriptClock.ts), so reading notes doesn't use up the
 * script's time; whole-note reads are cached per run (readCache.ts). With "Trace sn calls" on, every
 * call goes into the run log with its script line, arguments, result and duration.
 */
import {PageSize, pageProblem} from '../domain/plan';
import {normaliseFolder, placeCoversFolder, impliedReads, storageRelative} from '../domain/rights';
import {mayRead, readProblem, ResolvedScope} from '../domain/scope';
import {formatLogValue} from '../domain/runLogFormat';
import {MAX_LISTED_NOTES, MAX_PARAM_FILE_BYTES, SN_API_LEVEL} from '../domain/limits';
import {ParamDef, ParamValues} from '../domain/params';
import {isProtectedNoteError, ProtectedNoteError} from '../domain/protectedNotes';
import {fileName} from '../supernote/devicePaths';
import {ElementKind, NoteElement} from '../supernote/noteFileApi';
import {NoteFileInfo} from '../supernote/superRunnerFile';
import {libraryFrameOf, scriptLineOf} from './execute';
import {OutputCollector} from './outputs';
import {Origin, PlanRecorder, RecorderNote, ScriptCallError} from './planRecorder';
import {ReadCache} from './readCache';
import {ResultsCollector} from './results';
import {RunLog} from './runLog';
import {ScriptClock} from './scriptClock';

/** The script API level (src/domain/limits.ts SN_API_LEVEL). */
export const SN_VERSION = SN_API_LEVEL;

const STORAGE = '/storage/emulated/0/';

export interface SnProgress {
  /** Element reads finished. */
  reads: number;
  /** Distinct pages read so far (any note). */
  pagesRead: number;
  /** The last page read, counted from 1. */
  lastPage: number | null;
  /** Notes sn.notes() listed in this run, and how many of them were read so far. */
  notesListed: number;
  notesRead: number;
}

export interface SnContext {
  scope: ResolvedScope;
  /** The page on screen at Run, SDK-counted (from 0). */
  startPage: number;
  pageSize: (page: number) => PageSize;
  readElements: (page: number, path: string) => Promise<NoteElement[]>;
  listNotes: (folder: string, recursive: boolean) => Promise<NoteFileInfo[]>;
  /** Reads a text file (storage-relative path) for a `file` parameter's handle. */
  readTextFile?: (relative: string) => Promise<string>;
  /**
   * The script's parameters and this run's values (design-script-parameters.md §6); `notes` has the
   * page count and file date of each `note` parameter's note, read by gate R.
   */
  params?: {defs: ParamDef[]; values: ParamValues; notes?: Record<string, {pageCount: number; mtimeMs: number}>};
  /** The bound note's file date, for its handle. */
  boundMtimeMs: number;
  cache: ReadCache;
  recorder: PlanRecorder;
  outputs: OutputCollector;
  results: ResultsCollector;
  runLog: RunLog;
  clock: ScriptClock;
  trace: boolean;
  /** Library exports by name (filled before the script runs), and the names the header declares. */
  libraries: Map<string, unknown>;
  /** The script line of the last call into a library (libraries.ts wrapExports). */
  libraryCaller?: {line: number | null};
  uses: ReadonlySet<string>;
  onProgress?: (p: SnProgress) => void;
}

const KINDS: ReadonlySet<string> = new Set<ElementKind>(['stroke', 'title', 'picture', 'textbox', 'link', 'geometry', 'star', 'other']);

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value as object).forEach(deepFreeze);
  }
  return value;
}

/**
 * A plain copy of the fields `keys` of a value a script passed in, each read exactly once (isolation
 * design §4.4): a getter can't answer one thing when checked and another when used. Anything that
 * isn't an object is passed on as it is, for the caller's own check to name.
 */
function takeFields<K extends string>(value: unknown, keys: readonly K[]): {[k in K]?: unknown} | unknown {
  if (typeof value !== 'object' || value === null) {return value;}
  const out: {[k in K]?: unknown} = {};
  for (const k of keys) {out[k] = (value as Record<string, unknown>)[k];}
  return out;
}

function args(list: unknown[]): string {
  return list.filter(a => a !== undefined).map(a => (typeof a === 'object' && a !== null && handleInfo.has(a) ? `<${(a as {name: string}).name}>` : formatLogValue(a))).join(', ');
}

/** Note handles made by sn, with what the recorder needs; a look-alike object isn't one. */
const handleInfo = new WeakMap<object, RecorderNote>();

export function buildSn(ctx: SnContext) {
  const {scope, runLog, clock, cache} = ctx;
  const progress: SnProgress = {reads: 0, pagesRead: 0, lastPage: null, notesListed: 0, notesRead: 0};
  const pagesSeen = new Set<string>();
  const notesSeen = new Set<string>();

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

  /** Runs an async sn call that reads from the host: clock stopped, traced with its time. */
  const read = async <T>(call: string, fn: () => Promise<T>, describe: (r: T) => string): Promise<T> => {
    // Taken before the first await: afterwards the stack no longer shows the script's line.
    const at = new Error();
    const line = ctx.trace ? scriptLineOf(at) : null;
    const started = Date.now();
    try {
      const r = await clock.hostCall(fn);
      trace(line, call, `→ ${describe(r)}`, Date.now() - started);
      return r;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      trace(line, call, `✗ ${message}`, Date.now() - started);
      // The device's own errors are named after the call that met them, with the script line.
      const out = e instanceof ScriptCallError ? e : new ScriptCallError(e instanceof ProtectedNoteError ? message : `${call.slice(0, call.indexOf('('))}: ${message}`);
      const scriptLine = line ?? scriptLineOf(at) ?? (libraryFrameOf(at) ? ctx.libraryCaller?.line ?? null : null);
      if (scriptLine !== null && (out as {scriptLine?: number}).scriptLine === undefined) {(out as {scriptLine?: number}).scriptLine = scriptLine;}
      throw out;
    }
  };

  const touchNote = (path: string) => {
    if (!notesSeen.has(path)) {
      notesSeen.add(path);
      progress.notesRead = notesSeen.size;
      ctx.onProgress?.({...progress});
    }
  };

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

  /** A frozen note handle for the note at `full` (device path). */
  const makeHandle = (full: string, pageCount: number, mtimeMs: number, extra: Record<string, unknown> = {}) => {
    const rel = storageRelative(full);
    const folder = rel.slice(0, Math.max(0, rel.lastIndexOf('/')));
    const label = fileName(full);
    const handle = {
      name: label,
      path: rel,
      folder,
      folderName: folder.slice(folder.lastIndexOf('/') + 1),
      mtime: new Date(mtimeMs),
      pageCount,
      isCurrent: full === scope.note,
      ...extra,

      keywords: () =>
        read(`${label}.keywords()`, async () => {
          const list = await cache.keywords(full);
          touchNote(full);
          return deepFreeze(list.map(k => ({page: k.page + 1, text: k.text})));
        }, r => plural(r.length, 'keyword')),

      titles: () =>
        read(`${label}.titles()`, async () => {
          const list = await cache.titles(full);
          touchNote(full);
          return deepFreeze(list.map(t => ({page: t.page + 1, rect: t.rect, style: t.style, covers: t.covers})));
        }, r => plural(r.length, 'title')),

      stars: () =>
        read(`${label}.stars()`, async () => {
          const pages = await cache.stars(full);
          touchNote(full);
          return deepFreeze(pages.map(p => p + 1));
        }, r => (r.length ? `pages ${r.join(', ')}` : 'none')),

      elements: (page: unknown, options?: {type?: unknown}) => elementsOf(`${label}.elements`, page, takeFields(options, ['type']) as {type?: unknown} | undefined),
    };
    /** Element reads of this note; `call` names it in the trace (sn.elements for the current note). */
    function elementsOf(call: string, page: unknown, options?: {type?: unknown}) {
      return read(`${call}(${args([page, options])})`, async () => {
          const pageErr = pageProblem(page, pageCount);
          if (pageErr) {throw new ScriptCallError(`elements: ${pageErr}`);}
          const sdkPage = (page as number) - 1;
          const problem = readProblem(scope, full, sdkPage, pageCount);
          if (problem) {throw new ScriptCallError(`elements: ${problem}`);}
          const type = options?.type;
          if (type !== undefined && (typeof type !== 'string' || !KINDS.has(type))) {
            throw new ScriptCallError(`elements: unknown type ${String(type)}; use one of ${[...KINDS].join(', ')}`);
          }
          if (cache.protectedNotes.has(full)) {throw new ProtectedNoteError(rel);}
          const all = await ctx.readElements(sdkPage, full).catch(e => {
            if (!isProtectedNoteError(e)) {throw e;}
            cache.protectedNotes.add(full);
            throw new ProtectedNoteError(rel);
          });
          progress.reads++;
          pagesSeen.add(`${full}#${sdkPage}`);
          progress.pagesRead = pagesSeen.size;
          progress.lastPage = page as number;
          touchNote(full);
          ctx.onProgress?.({...progress});
          return deepFreeze(type === undefined ? all : all.filter(e => e.kind === type));
        }, r => plural(r.length, 'element'));
    }
    handleInfo.set(handle, {path: full, pageCount});
    elementReaders.set(full, elementsOf);
    return deepFreeze(handle);
  };

  const elementReaders = new Map<string, (call: string, page: unknown, options?: {type?: unknown}) => Promise<unknown>>();
  cache.seedPageCount(scope.note, scope.pageCount);
  const boundNote = makeHandle(scope.note, scope.pageCount, ctx.boundMtimeMs, {page: ctx.startPage + 1});
  const handles = new Map<string, object>([[scope.note, boundNote]]);

  /** The recorder's view of a note argument: a handle from sn, else a script error. */
  const noteArg = (call: string, note: unknown): RecorderNote => {
    const info = typeof note === 'object' && note !== null ? handleInfo.get(note) : undefined;
    if (!info) {throw new ScriptCallError(`${call}: the note must be a note from sn.note() or sn.notes()`);}
    return info;
  };

  /** Where a plan call comes from: the script line, and the library line if a library called. */
  const origin = (options: unknown): Origin => {
    const err = new Error();
    const lib = libraryFrameOf(err);
    const why = (options as {why?: unknown} | undefined)?.why;
    return {
      line: scriptLineOf(err) ?? (lib ? ctx.libraryCaller?.line ?? null : null),
      via: lib ? `${lib.unit} line ${lib.line}` : undefined,
      why: why === undefined ? undefined : formatLogValue(why).slice(0, 200),
    };
  };

  const planned = (call: string, line: number | null, fn: () => void) =>
    sync(ctx.trace ? line : null, call, () => {
      fn();
      return ctx.recorder.changes.length;
    }, n => `change ${n}`);

  /** The note a result row points to: a note handle (or an object with its `path`), or the current note. */
  const resultNote = (note: unknown): {full: string; name: string; pageCount: number | null} => {
    if (note === undefined || note === null) {return {full: scope.note, name: boundNote.name, pageCount: scope.pageCount};}
    const info = typeof note === 'object' ? handleInfo.get(note as object) : undefined;
    if (info) {return {full: info.path, name: fileName(info.path), pageCount: info.pageCount};}
    const path = (note as {path?: unknown})?.path;
    if (typeof path !== 'string') {throw new ScriptCallError('sn.report.add: note must be a note from sn.note() or sn.notes()');}
    const full = path.startsWith('/') ? path : `${STORAGE}${path}`;
    if (!mayRead(scope, full)) {throw new ScriptCallError(`sn.report.add: ${path} isn't a note this script may read`);}
    return {full, name: fileName(full), pageCount: full === scope.note ? scope.pageCount : null};
  };

  /** A frozen handle for a `file` parameter's file; its text is read once per run, inside the read scope. */
  const texts = new Map<string, Promise<string>>();
  const makeFileHandle = (rel: string) => {
    const full = `${STORAGE}${rel}`;
    const name = fileName(rel);
    return deepFreeze({
      name,
      path: rel,
      folder: rel.slice(0, Math.max(0, rel.lastIndexOf('/'))),
      text: () =>
        read(`${name}.text()`, async () => {
          if (!mayRead(scope, full)) {throw new ScriptCallError(`text: ${rel} isn't a file this script may read`);}
          if (!ctx.readTextFile) {throw new ScriptCallError('text: reading files isn\'t available here');}
          let pending = texts.get(rel);
          if (!pending) {
            pending = ctx.readTextFile(rel);
            texts.set(rel, pending);
          }
          const text = await pending;
          if (text.length > MAX_PARAM_FILE_BYTES) {throw new ScriptCallError(`text: ${rel} is larger than ${MAX_PARAM_FILE_BYTES / 1024 / 1024} MB`);}
          return text;
        }, r => plural(r.length, 'character')),
    });
  };

  /** sn.params: built by SuperRunner from its own values, never from script input (isolation §4.4). */
  const params: Record<string, unknown> = {};
  for (const def of ctx.params?.defs ?? []) {
    const value = ctx.params!.values[def.name];
    if (def.type === 'note' && typeof value === 'string' && value) {
      const full = `${STORAGE}${value}`;
      const info = ctx.params!.notes?.[def.name];
      let h = handles.get(full);
      if (!h && info) {
        h = makeHandle(full, info.pageCount, info.mtimeMs);
        handles.set(full, h);
      }
      params[def.name] = h ?? null;
    } else if (def.type === 'file' && typeof value === 'string' && value) {
      params[def.name] = makeFileHandle(value);
    } else if (def.type === 'text' && typeof value === 'string') {
      params[def.name] = value.trim();
    } else {
      params[def.name] = value ?? null;
    }
  }

  const sn = {
    version: SN_VERSION,
    params: Object.freeze(params),

    note: () => sync(callerLine(), 'sn.note()', () => boundNote, h => h.path),

    notes: (given?: {folder?: unknown; recursive?: unknown}) => {
      const options = takeFields(given, ['folder', 'recursive']) as {folder?: unknown; recursive?: unknown} | undefined;
      return read(`sn.notes(${args([options])})`, async () => {
        const folderArg = options?.folder;
        if (typeof folderArg !== 'string') {throw new ScriptCallError('sn.notes: give the folder, like sn.notes({ folder: "Note/Work" })');}
        const f = normaliseFolder(folderArg);
        if ('error' in f) {throw new ScriptCallError(`sn.notes: ${f.error}`);}
        if (!impliedReads(scope.rights).some(p => placeCoversFolder(p, f.path))) {
          throw new ScriptCallError(`sn.notes: this script may not read ${f.path} (add // @read folder:${f.path} to its header)`);
        }
        const files = (await ctx.listNotes(f.path, options?.recursive !== false)).filter(n => mayRead(scope, n.path));
        if (files.length >= MAX_LISTED_NOTES) {runLog.add('info', `sn.notes: only the first ${MAX_LISTED_NOTES} notes in ${f.path}`);}
        progress.notesListed += files.length;
        ctx.onProgress?.({...progress});
        const list: object[] = [];
        const left: string[] = [];
        for (const file of files) {
          let h = handles.get(file.path);
          if (!h) {
            let pageCount: number;
            try {
              pageCount = await cache.pageCount(file.path);
            } catch (e) {
              // A protected note answers its first read with a refusal; it's left out, not read again.
              if (e instanceof ProtectedNoteError) {
                left.push(e.path);
                continue;
              }
              throw e;
            }
            h = makeHandle(file.path, pageCount, file.mtimeMs);
            handles.set(file.path, h);
          }
          list.push(h);
        }
        if (left.length) {
          progress.notesListed -= left.length;
          ctx.onProgress?.({...progress});
          runLog.add('info', `sn.notes: ${plural(left.length, 'protected note')} left out (encrypted; SuperRunner doesn't read or change them): ${left.slice(0, 5).join(', ')}${left.length > 5 ? `, +${left.length - 5} more` : ''}`);
        }
        return Object.freeze(list) as ReadonlyArray<ReturnType<typeof makeHandle>>;
      }, r => plural(r.length, 'note'));
    },

    elements: (page: unknown, options?: {type?: unknown}) => elementReaders.get(scope.note)!('sn.elements', page, takeFields(options, ['type']) as {type?: unknown} | undefined),

    log: (...values: unknown[]) => {
      runLog.add('log', values.map(formatLogValue).join(' '));
    },

    section: (title: unknown): void => {
      const text = formatLogValue(title);
      ctx.results.section(text);
      runLog.add('section', text);
    },

    count: (key: unknown, n: unknown = 1): void => {
      if (typeof key !== 'string' || key === '') {throw new ScriptCallError('sn.count: the key must be a non-empty string');}
      if (typeof n !== 'number' || !Number.isFinite(n)) {throw new ScriptCallError(`sn.count: n must be a number, got ${String(n)}`);}
      ctx.results.count(key, n);
    },

    report: {
      add: (given: unknown): void => {
        const row = takeFields(given, ['text', 'note', 'page']);
        sync(callerLine(), `sn.report.add(${args([row])})`, () => {
          if (typeof row !== 'object' || row === null) {throw new ScriptCallError('sn.report.add: give an object {text, note, page}');}
          const r = row as {text?: unknown; note?: unknown; page?: unknown};
          const text = formatLogValue(r.text ?? '');
          const target = resultNote(r.note);
          let page: number | null = null;
          if (r.page !== undefined && r.page !== null) {
            if (typeof r.page !== 'number' || !Number.isInteger(r.page) || r.page < 1 || (target.pageCount !== null && r.page > target.pageCount)) {
              throw new ScriptCallError(`sn.report.add: page ${String(r.page)} doesn't exist${target.pageCount !== null ? `: pages are 1 to ${target.pageCount}` : ''}`);
            }
            page = r.page;
          }
          ctx.results.add(text, target.full, target.name, page);
          runLog.add('result', `${target.name}${page ? ` p. ${page}` : ''}: ${text}`);
          return ctx.results.reportedRows;
        }, n => `row ${n}`);
      },
    },

    out: {
      write: (name: unknown, text: unknown, given?: {folder?: unknown}): string => {
        const options = takeFields(given, ['folder']) as {folder?: unknown} | undefined;
        return sync(callerLine(), `sn.out.write(${args([name, typeof text === 'string' ? `${text.length} characters` : text, options])})`, () => ctx.outputs.write(name, text, options), p => p);
      },
    },

    plan: {
      addRect: (page: unknown, given: unknown, options?: unknown): void => {
        const rect = takeFields(given, ['x', 'y', 'w', 'h']);
        const o = origin(options);
        planned(`sn.plan.addRect(${args([page, rect])})`, o.line, () => ctx.recorder.addRect(page, rect, o));
      },
      addKeyword: (note: unknown, page: unknown, text: unknown, options?: unknown): void => {
        const o = origin(options);
        planned(`sn.plan.addKeyword(${args([note, page, text])})`, o.line, () => ctx.recorder.addKeyword(noteArg('sn.plan.addKeyword', note), page, text, o));
      },
      renameKeyword: (note: unknown, page: unknown, from: unknown, to: unknown, options?: unknown): void => {
        const o = origin(options);
        planned(`sn.plan.renameKeyword(${args([note, page, from, to])})`, o.line, () => ctx.recorder.renameKeyword(noteArg('sn.plan.renameKeyword', note), page, from, to, o));
      },
      removeKeyword: (note: unknown, page: unknown, text: unknown, options?: unknown): void => {
        const o = origin(options);
        planned(`sn.plan.removeKeyword(${args([note, page, text])})`, o.line, () => ctx.recorder.removeKeyword(noteArg('sn.plan.removeKeyword', note), page, text, o));
      },
    },

    use: (name: unknown): unknown =>
      sync(callerLine(), `sn.use(${args([name])})`, () => {
        if (typeof name !== 'string' || !ctx.uses.has(name)) {
          throw new ScriptCallError(`sn.use: add "// @use ${String(name)}" to the script's header`);
        }
        const lib = ctx.libraries.get(name);
        if (lib === undefined) {throw new ScriptCallError(`sn.use: the library ${name} isn't loaded`);}
        return lib;
      }, () => `library ${String(name)}`),
  };
  return deepFreeze(sn);
}

export type Sn = ReturnType<typeof buildSn>;
