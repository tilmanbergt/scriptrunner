/**
 * One run from tap to result (docs/dev/history/technical-design-mvp.md §3.3): gate R, load the
 * script, execute it with `sn`, keep the log and the plan; then review (check/uncheck), and Apply
 * through gate W and the apply engine, or Discard. Module-level state with listeners, so the run
 * survives closing and reopening the plugin view (the JS process stays).
 */
import {Plan, plannedPages} from '../domain/plan';
import {ResolvedScope} from '../domain/scope';
import {sha256Hex} from '../domain/sha256';
import {displayPath, fileName} from '../supernote/devicePaths';
import {jumpToPage, readElements} from '../supernote/noteFileApi';
import {readScript} from '../supernote/superRunnerFile';
import {getPhase, setPhase} from '../supernote/writeLock';
import {errorMessage} from '../utils/errorMessage';
import {logError} from '../utils/log';
import {applyPlan, ApplyOutcome} from './applyEngine';
import {executeScript, RunHandle, ScriptFailure} from './execute';
import {fingerprintOf, gateApply, gateRun} from './gates';
import {PlanRecorder} from './planRecorder';
import {RunLog} from './runLog';
import {ScriptClock} from './scriptClock';
import {getSettings} from './settingsStore';
import {buildSn, SnProgress} from './snApi';

export type RunStatus = 'starting' | 'running' | 'done' | 'failed' | 'refused';

export interface RunState {
  runId: string;
  script: string;
  status: RunStatus;
  startedAt: number;
  log: RunLog;
  /** Refusal or failure in one sentence, for the screen. */
  message: string | null;
  failure: ScriptFailure | null;
  ms: number | null;
  plan: Plan | null;
  scope: ResolvedScope | null;
  logWritable: boolean;
  /** Live while running: the clock and what the script has read. */
  clock: ScriptClock | null;
  progress: SnProgress;
  traced: boolean;
  /** Review and apply. */
  applying: boolean;
  applyProgress: {done: number; total: number} | null;
  applyMessage: string | null;
  applied: ApplyOutcome | null;
}

let state: RunState | null = null;
let handle: RunHandle | null = null;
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
}

function failureText(f: ScriptFailure): string {
  switch (f.kind) {
    case 'syntax':
      return `The script can't run: ${f.message}`;
    case 'runtime':
      return f.line ? `Error on line ${f.line}: ${f.message}` : `Error: ${f.message}`;
    case 'stopped':
      return f.message;
  }
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** Runs `scriptName` on the open note. Resolves when the run has ended (any way). */
export async function startRun(scriptName: string, options: {budgetMs?: number} = {}): Promise<void> {
  if (isRunning() || getPhase() === 'applying') {return;}
  if (getPhase() === 'review') {setPhase('idle');} // a new run replaces the plan waiting for review
  const startedAt = Date.now();
  const runId = `${startedAt.toString(36)}-${++seq}`;
  const runLog = new RunLog(scriptName, startedAt);
  const traced = getSettings().traceSnCalls;
  state = {
    runId,
    script: scriptName,
    status: 'starting',
    startedAt,
    log: runLog,
    message: null,
    failure: null,
    ms: null,
    plan: null,
    scope: null,
    logWritable: false,
    clock: null,
    progress: {reads: 0, pagesRead: 0, lastPage: null},
    traced,
    applying: false,
    applyProgress: null,
    applyMessage: null,
    applied: null,
  };
  emit();

  const gate = await gateRun(scriptName);
  if (!gate.ok) {
    runLog.add('error', gate.message);
    update({status: 'refused', message: gate.message});
    // Refused before reading anything: no log file (S1 in the design's test scenarios).
    return;
  }

  let source: string;
  try {
    source = await readScript(scriptName);
  } catch (e) {
    const message = `Couldn't read ${scriptName}: ${errorMessage(e)}`;
    runLog.add('error', message);
    setPhase('idle');
    update({status: 'failed', message, logWritable: gate.logWritable});
    await runLog.flush();
    return;
  }

  const scriptHash = sha256Hex(source);
  runLog.setHeader({script: scriptName, scriptHash, note: displayPath(gate.note), fingerprint: gate.fingerprint});
  runLog.add('start', `${fileName(gate.note)} · page ${gate.startPage + 1} of ${gate.fingerprint.pageCount}${traced ? ' · tracing sn calls' : ''}`);
  const clock = new ScriptClock(Date.now, options.budgetMs);
  const recorder = new PlanRecorder(gate.scope, () => gate.pageSize);
  const sn = buildSn({
    scope: gate.scope,
    startPage: gate.startPage,
    pageSize: () => gate.pageSize,
    readElements,
    recorder,
    runLog,
    clock,
    trace: traced,
    onProgress: progress => {
      if (state?.runId === runId) {state = {...state, progress};}
    },
  });
  update({status: 'running', scope: gate.scope, logWritable: gate.logWritable, clock});

  handle = executeScript(source, sn, {clock});
  const outcome = await handle.done;
  handle = null;
  const timing = `${seconds(clock.wallMs())} (script ${seconds(clock.scriptMs())}, reading ${seconds(clock.hostMs())})`;

  if (!outcome.ok) {
    const message = failureText(outcome.failure);
    runLog.add('error', message);
    runLog.add('end', `${timing}, no plan kept`);
    setPhase('idle');
    update({status: 'failed', failure: outcome.failure, message, ms: clock.wallMs()});
    await runLog.flush();
    return;
  }

  if (outcome.value !== undefined) {runLog.add('info', `result: ${JSON.stringify(outcome.value) ?? String(outcome.value)}`);}
  const changes = recorder.changes;
  let plan: Plan | null = null;
  if (changes.length > 0) {
    try {
      // The element counts of the planned pages: gate W compares them before applying.
      const fingerprint = await fingerprintOf(gate.note, plannedPages(changes));
      plan = {runId, script: scriptName, scriptHash, note: gate.note, fingerprint, changes, createdAt: Date.now()};
      runLog.add('plan', `${changes.length} change${changes.length === 1 ? '' : 's'} proposed`);
    } catch (e) {
      const message = `Couldn't prepare the review: ${errorMessage(e)}`;
      runLog.add('error', message);
      runLog.add('end', `${timing}, no plan kept`);
      setPhase('idle');
      update({status: 'failed', message, ms: clock.wallMs()});
      await runLog.flush();
      return;
    }
  } else {
    runLog.add('info', 'no changes proposed');
  }
  runLog.add('end', timing);
  setPhase(plan ? 'review' : 'idle');
  update({status: 'done', plan, ms: clock.wallMs()});
  try {
    await runLog.flush();
  } catch (e) {
    logError('startRun: log flush failed', errorMessage(e));
  }
}

function setChecked(pred: (id: number) => boolean, checked: boolean): void {
  if (!state?.plan || state.applying || state.applied) {return;}
  const changes = state.plan.changes.map(c => (pred(c.id) ? {...c, checked} : c));
  update({plan: {...state.plan, changes}, applyMessage: null});
}

export function toggleChange(id: number): void {
  const c = state?.plan?.changes.find(x => x.id === id);
  if (c) {setChecked(x => x === id, !c.checked);}
}

export function setAllChecked(checked: boolean): void {
  setChecked(() => true, checked);
}

/** Gate W, then the apply engine. A refusal leaves the plan (or drops it) and says why. */
export async function applyCurrentPlan(): Promise<void> {
  if (!state?.plan || !state.scope || state.applying || state.applied) {return;}
  const {plan, scope, log: runLog} = state;
  update({applying: true, applyMessage: null});
  const gate = await gateApply(plan, scope);
  if (!gate.ok) {
    runLog.add('error', `apply refused: ${gate.message}`);
    if (gate.plan === 'drop') {
      setPhase('idle');
      update({applying: false, applyMessage: gate.message, plan: null});
    } else {
      update({applying: false, applyMessage: gate.message});
    }
    await runLog.flush();
    return;
  }
  const checkedCount = plan.changes.filter(c => c.checked).length;
  update({applyProgress: {done: 0, total: checkedCount}});
  const outcome = await applyPlan(plan, gate.ticket, runLog, (done, total) => update({applyProgress: {done, total}}));
  update({applying: false, applied: outcome, applyProgress: null});
  await runLog.flush();
}

/** Drops the plan (Discard), with a log line. */
export async function discardPlan(): Promise<void> {
  if (!state?.plan || state.applying || state.applied) {return;}
  state.log.add('info', 'plan discarded, nothing changed');
  update({plan: null, applyMessage: null});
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
  listeners.clear();
}
