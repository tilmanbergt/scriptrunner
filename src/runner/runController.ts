/**
 * One run from tap to result (technical-design-mvp.md §3.3, technical-design-0.2.md): gate R (bind the
 * note, read the script, check its rights against the runner policy), load its libraries, execute it
 * with `sn`, check the plan against the notes as read, keep the log, results, output files and plan;
 * then review (check/uncheck), confirm removals, Apply through gate W and the apply engine, or Discard;
 * after an apply with keyword changes, Undo. Module-level state with listeners, so the run survives
 * closing and reopening the plugin view (the JS process stays).
 */
import {Change, Plan} from '../domain/plan';
import {ResolvedScope} from '../domain/scope';
import {parseScriptHeader, parseUses} from '../domain/scriptHeader';
import {sha256Hex} from '../domain/sha256';
import {scriptSlug} from '../domain/runLogFormat';
import {displayPath, fileName} from '../supernote/devicePaths';
import {getCurrentFile} from '../supernote/hostContext';
import {readKeywords, readStars, readTitles} from '../supernote/keywordApi';
import {getPageCount, jumpToPage, openNoteAt, readElements} from '../supernote/noteFileApi';
import {listNoteFiles, readTextFile} from '../supernote/superRunnerFile';
import {getPhase, setPhase} from '../supernote/writeLock';
import {errorMessage} from '../utils/errorMessage';
import {logError} from '../utils/log';
import {applyPlan, ApplyOutcome} from './applyEngine';
import {evaluateLibrary, executeScript, RunHandle, ScriptFailure} from './execute';
import {gateApply, gateRun, planFingerprints, RunInput} from './gates';
import {storableValues} from '../domain/params';
import {freezeExports, prepareLibraries, usesLogLine, wrapExports} from './libraries';
import {OutputCollector, OutputsResult} from './outputs';
import {PlanRecorder, ScriptCallError} from './planRecorder';
import {ReadCache} from './readCache';
import {ResultRow, ResultsCollector} from './results';
import {RunLog} from './runLog';
import {ScriptClock} from './scriptClock';
import {getSettings, markRun} from './settingsStore';
import {scriptWarnings} from './hermesWarnings';
import {buildSn, SN_VERSION, SnProgress} from './snApi';

export type RunStatus = 'starting' | 'running' | 'done' | 'failed' | 'refused';

export interface RunState {
  runId: string;
  script: string;
  status: RunStatus;
  startedAt: number;
  log: RunLog;
  /** Refusal or failure in one sentence, for the screen. */
  message: string | null;
  /** Why gate R refused, when it did ('policy': the script needs more than the policy allows). */
  refusal: string | null;
  failure: ScriptFailure | null;
  ms: number | null;
  plan: Plan | null;
  scope: ResolvedScope | null;
  logWritable: boolean;
  /** What the script reported (Results tab); null until the run starts. */
  results: ResultsCollector | null;
  /** Output files written at the end of the run, or why they weren't. */
  outputs: OutputsResult | null;
  /** Live while running: the clock and what the script has read. */
  clock: ScriptClock | null;
  progress: SnProgress;
  traced: boolean;
  /** Review and apply. */
  applying: boolean;
  applyProgress: {done: number; total: number} | null;
  applyMessage: string | null;
  /** Set while the removals of the plan wait for the person's confirmation (§7.4 step 4). */
  confirm: string | null;
  applied: ApplyOutcome | null;
}

let state: RunState | null = null;
let handle: RunHandle | null = null;
/** Loaded libraries of the running script: cancelled with it, and when it ends. */
let libraryHandles: RunHandle[] = [];
const listeners = new Set<() => void>();
let seq = 0;

function emit(): void {
  listeners.forEach(l => l());
}

function update(patch: Partial<RunState>): void {
  if (!state) {return;}
  state = {...state, ...patch};
  emit();
}

export function getRunState(): RunState | null {
  return state;
}

export function subscribeRun(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isRunning(): boolean {
  return state?.status === 'starting' || state?.status === 'running';
}

export function isApplying(): boolean {
  return !!state?.applying;
}

export function cancelRun(): void {
  handle?.cancel();
  libraryHandles.forEach(h => h.cancel());
}

function endLibraries(): void {
  libraryHandles.forEach(h => h.cancel());
  libraryHandles = [];
}

function failureText(f: ScriptFailure): string {
  switch (f.kind) {
    case 'syntax':
      return f.unit ? `The library ${f.unit} can't load: ${f.message}` : `The script can't run: ${f.message}`;
    case 'runtime': {
      if (f.library) {
        return `Error in ${f.library.unit}, line ${f.library.line}${f.line ? `, called from line ${f.line}` : ''}: ${f.message}`;
      }
      return f.line ? `Error on line ${f.line}: ${f.message}` : `Error: ${f.message}`;
    }
    case 'stopped':
      return f.message;
  }
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

function formatBytes(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** A failed run writes no output files; the log and the screen say how many weren't written. */
function notWrittenOutputs(outputs: OutputCollector, runLog: RunLog): OutputsResult | null {
  if (outputs.count === 0) {return null;}
  const problem = `${outputs.count} output file${outputs.count === 1 ? '' : 's'} not written because the run failed`;
  runLog.add('info', problem);
  return {written: [], problem};
}

const EMPTY_PROGRESS: SnProgress = {reads: 0, pagesRead: 0, lastPage: null, notesListed: 0, notesRead: 0};

/**
 * Runs `scriptName` on the open note. A script with parameters needs `options.input`: the values from
 * its settings form (design-script-parameters.md §12.3). Resolves when the run has ended (any way).
 */
export async function startRun(scriptName: string, options: {budgetMs?: number; input?: RunInput} = {}): Promise<void> {
  if (isRunning() || getPhase() === 'applying') {return;}
  if (getPhase() === 'review') {setPhase('idle');} // a new run replaces the plan waiting for review
  const startedAt = Date.now();
  const runId = `${startedAt.toString(36)}-${++seq}`;
  const runLog = new RunLog(scriptName, startedAt);
  const settings = getSettings();
  const traced = settings.traceSnCalls;
  state = {
    runId,
    script: scriptName,
    status: 'starting',
    startedAt,
    log: runLog,
    message: null,
    refusal: null,
    failure: null,
    ms: null,
    plan: null,
    scope: null,
    results: null,
    outputs: null,
    logWritable: false,
    clock: null,
    progress: EMPTY_PROGRESS,
    traced,
    applying: false,
    applyProgress: null,
    applyMessage: null,
    confirm: null,
    applied: null,
  };
  emit();

  const refuse = (message: string, reason: string) => {
    runLog.add('error', message);
    setPhase('idle');
    update({status: 'refused', message, refusal: reason});
  };

  const gate = await gateRun(scriptName, options.input);
  if (!gate.ok) {
    // Refused before any script code ran: no log file (S1; policy P2).
    refuse(gate.message, gate.reason);
    return;
  }
  const source = gate.source;

  // Libraries: resolved and checked before any code runs (libraries design §6.2).
  const uses = parseUses(parseScriptHeader(source));
  if (!uses.ok) {
    refuse(`The script's header can't be used, line ${uses.line}: ${uses.error}`, 'header');
    return;
  }
  const prepared = prepareLibraries(uses.names, SN_VERSION);
  if (!prepared.ok) {
    refuse(prepared.message, 'library');
    return;
  }

  const scriptHash = sha256Hex(source);
  // One settings write: seen in this version, and the values it ran with (parameters design §12.2).
  void markRun(scriptName, scriptHash, gate.params.defs.length ? storableValues(gate.params.defs, gate.params.values) : undefined);
  runLog.setHeader({
    script: scriptName,
    scriptHash,
    note: displayPath(gate.note),
    fingerprint: gate.fingerprint,
    params: gate.paramsLine ?? undefined,
    policy: gate.policyLine,
    declared: gate.declaredLine,
    uses: prepared.libraries.length ? usesLogLine(prepared.libraries) : undefined,
    isolation: 'checked',
  });
  // Hermes scoping warnings (design-script-isolation.md §13): before the start line, so a shared log shows them.
  for (const w of scriptWarnings(source)) {runLog.add('warn', w.message);}
  runLog.add('start', `${fileName(gate.note)} · page ${gate.startPage + 1} of ${gate.fingerprint.pageCount}${traced ? ' · tracing sn calls' : ''}`);
  const clock = new ScriptClock(Date.now, options.budgetMs ?? settings.budgetMinutes * 60000);
  const recorder = new PlanRecorder(gate.scope, () => gate.pageSize);
  const outputs = new OutputCollector(gate.scope.rights, scriptSlug(scriptName));
  const results = new ResultsCollector();
  const cache = new ReadCache({pageCount: getPageCount, keywords: readKeywords, titles: readTitles, stars: readStars});
  const libraries = new Map<string, unknown>();
  const libraryCaller: {line: number | null} = {line: null};
  const sn = buildSn({
    scope: gate.scope,
    startPage: gate.startPage,
    pageSize: () => gate.pageSize,
    readElements,
    listNotes: listNoteFiles,
    readTextFile,
    params: gate.params,
    boundMtimeMs: gate.fingerprint.mtimeMs,
    cache,
    recorder,
    outputs,
    results,
    runLog,
    clock,
    trace: traced,
    libraries,
    libraryCaller,
    uses: new Set(uses.names),
    onProgress: progress => {
      if (state?.runId === runId) {state = {...state, progress};}
    },
  });
  update({status: 'running', scope: gate.scope, logWritable: gate.logWritable, clock, results});

  const timing = () => `${seconds(clock.wallMs())} (script ${seconds(clock.scriptMs())}, reading ${seconds(clock.hostMs())})`;
  const fail = async (message: string, failure: ScriptFailure | null = null) => {
    runLog.add('error', message);
    const notWritten = notWrittenOutputs(outputs, runLog);
    runLog.add('end', `${timing()}, no plan kept`);
    setPhase('idle');
    update({status: 'failed', failure, message, ms: clock.wallMs(), outputs: notWritten});
    await runLog.flush();
  };

  // Each library runs once, on the run's clock, with the script's sn (LR3, LR5).
  for (const lib of prepared.libraries) {
    handle = evaluateLibrary(lib.name, lib.source, sn, {clock});
    libraryHandles.push(handle);
    const loaded = await handle.done;
    handle = null;
    if (!loaded.ok) {
      endLibraries();
      const f = loaded.failure;
      await fail(f.kind === 'stopped' ? f.message : `${lib.name} ${lib.version} couldn't load: ${failureText(f)}`, f);
      return;
    }
    libraries.set(lib.name, wrapExports(freezeExports(loaded.value), line => {
      if (line !== null) {libraryCaller.line = line;}
    }));
  }

  handle = executeScript(source, sn, {clock});
  const outcome = await handle.done;
  handle = null;
  endLibraries();

  if (!outcome.ok) {
    await fail(failureText(outcome.failure), outcome.failure);
    return;
  }

  if (outcome.value !== undefined) {runLog.add('info', `result: ${JSON.stringify(outcome.value) ?? String(outcome.value)}`);}

  // The plan's checks that need the notes' keywords, as the run read them (§7.2).
  try {
    await clock.hostCall(() => recorder.finish(async path => (await cache.keywords(path)).map(k => ({page: k.page, text: k.text}))));
  } catch (e) {
    await fail(e instanceof ScriptCallError ? e.message : `Couldn't check the plan: ${errorMessage(e)}`);
    return;
  }
  if (recorder.ignored) {runLog.add('info', `${recorder.ignored} duplicate change${recorder.ignored === 1 ? '' : 's'} ignored`);}

  const changes = recorder.changes;
  let plan: Plan | null = null;
  if (changes.length > 0) {
    try {
      const fingerprints = await planFingerprints(changes);
      plan = {runId, script: scriptName, scriptHash, note: gate.note, fingerprints, changes, createdAt: Date.now()};
      const notes = Object.keys(fingerprints).length;
      const removals = changes.filter(c => c.kind === 'removeKeyword').length;
      runLog.add('plan', `${changes.length} change${changes.length === 1 ? '' : 's'} proposed${notes > 1 ? ` in ${notes} notes` : ''}${removals ? ` (${removals} removal${removals === 1 ? '' : 's'})` : ''}`);
    } catch (e) {
      await fail(`Couldn't prepare the review: ${errorMessage(e)}`);
      return;
    }
  } else {
    runLog.add('info', 'no changes proposed');
  }
  if (results.counts.size) {runLog.add('count', results.countsLine());}
  if (results.dropped) {runLog.add('info', `${results.dropped} result rows only in this log (the Results tab keeps the first rows)`);}
  // Output files: SuperRunner writes them now, after the script ended without an error (§5.1).
  let written: OutputsResult | null = null;
  if (outputs.count > 0) {
    written = await outputs.flush();
    written.written.forEach(w => runLog.add('out', `${w.path} (${formatBytes(w.bytes)})`));
    if (written.problem) {runLog.add('error', written.problem);}
  }
  const notesRead = state?.progress.notesRead ?? 0;
  runLog.add('end', `${timing()}${notesRead > 1 ? ` · ${notesRead} notes read` : ''}`);
  setPhase(plan ? 'review' : 'idle');
  update({status: 'done', plan, ms: clock.wallMs(), outputs: written});
  try {
    await runLog.flush();
  } catch (e) {
    logError('startRun: log flush failed', errorMessage(e));
  }
}

/** Opens `note` at `page` (0-based): turns the page if it is the open note, else opens it (I0-6). */
export async function goToNotePage(note: string, page: number): Promise<boolean> {
  const current = await getCurrentFile().catch(() => null);
  if (current?.path === note) {return jumpToPage(page);}
  return openNoteAt(note, page);
}

/** "Go to" for a Results row. */
export async function goToResult(row: ResultRow): Promise<boolean> {
  if (row.kind !== 'row' || !row.notePath) {return false;}
  return goToNotePage(row.notePath, (row.page ?? 1) - 1);
}

function setChecked(pred: (c: Change) => boolean, checked: boolean): void {
  if (!state?.plan || state.applying || state.applied) {return;}
  const changes = state.plan.changes.map(c => (pred(c) ? {...c, checked} : c));
  update({plan: {...state.plan, changes}, applyMessage: null, confirm: null});
}

export function toggleChange(id: number): void {
  const c = state?.plan?.changes.find(x => x.id === id);
  if (c) {setChecked(x => x.id === id, !c.checked);}
}

/** Checks or unchecks every change of one note (its header row's checkbox). */
export function setNoteChecked(note: string, checked: boolean): void {
  setChecked(c => c.note === note, checked);
}

export function setAllChecked(checked: boolean): void {
  setChecked(() => true, checked);
}

/**
 * Gate W, then the apply engine. A plan with removals stops first at `confirm` (the text to show);
 * `confirmRemovals()` then applies. A refusal leaves the plan (or drops it) and says why.
 */
export async function applyCurrentPlan(removalsConfirmed = false): Promise<void> {
  if (!state?.plan || !state.scope || state.applying || state.applied) {return;}
  const {plan, scope, log: runLog} = state;
  update({applying: true, applyMessage: null});
  const gate = await gateApply(plan, scope, {removalsConfirmed});
  if (!gate.ok) {
    if (gate.reason === 'confirm') {
      update({applying: false, confirm: gate.message});
      return;
    }
    runLog.add('error', `apply refused: ${gate.message}`);
    if (gate.plan === 'drop') {
      setPhase('idle');
      update({applying: false, applyMessage: gate.message, plan: null, confirm: null});
    } else {
      update({applying: false, applyMessage: gate.message, confirm: null});
    }
    await runLog.flush();
    return;
  }
  if (removalsConfirmed) {runLog.add('apply', 'removals confirmed');}
  const checkedCount = plan.changes.filter(c => c.checked).length;
  update({applyProgress: {done: 0, total: checkedCount}, confirm: null});
  const outcome = await applyPlan(plan, gate.ticket, runLog, (done, total) => update({applyProgress: {done, total}}));
  update({applying: false, applied: outcome, applyProgress: null});
  await runLog.flush();
}

export function confirmRemovals(): Promise<void> {
  return applyCurrentPlan(true);
}

export function cancelConfirm(): void {
  update({confirm: null});
}

/**
 * Undo (§7.7): the inverse of every applied keyword change becomes a new plan, reviewed and applied
 * like any plan, with fingerprints taken now. Not a script: the runner policy doesn't limit it.
 */
export async function startUndo(): Promise<void> {
  if (!state?.applied || !state.plan || state.applying || state.applied.undo.length === 0) {return;}
  const {applied, plan, log: runLog} = state;
  const changes = applied.undo.map((c, i) => ({...c, id: i + 1, checked: true, why: 'undo', line: undefined, via: undefined}));
  try {
    const fingerprints = await planFingerprints(changes);
    const undoPlan: Plan = {runId: `${plan.runId}-undo`, script: plan.script, scriptHash: plan.scriptHash, note: plan.note, fingerprints, changes, createdAt: Date.now(), undoOf: plan.runId};
    runLog.add('plan', `undo: ${changes.length} change${changes.length === 1 ? '' : 's'} proposed`);
    setPhase('review');
    update({plan: undoPlan, applied: null, applyMessage: null, confirm: null});
  } catch (e) {
    update({applyMessage: `Couldn't prepare the undo: ${errorMessage(e)}`});
  }
  await runLog.flush();
}

/** Drops the plan (Discard), with a log line. */
export async function discardPlan(): Promise<void> {
  if (!state?.plan || state.applying || state.applied) {return;}
  state.log.add('info', 'plan discarded, nothing changed');
  update({plan: null, applyMessage: null, confirm: null});
  setPhase('idle');
  await state.log.flush();
}

/** Turns the open note to `page` (0-based), for "Go to p. N" after Apply. */
export function goToPage(page: number): Promise<boolean> {
  return jumpToPage(page);
}

/** The "●" on Last run: a run is going on, or a plan waits for review. */
export function needsAttention(): boolean {
  return isRunning() || (!!state?.plan && !state.applied);
}

/** Test helper. */
export function resetRunForTests(): void {
  state = null;
  handle = null;
  libraryHandles = [];
  listeners.clear();
}
