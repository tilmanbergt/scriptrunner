/**
 * The two permission gates (docs/dev/history/technical-design-mvp.md §3.4.2, §3.4.3).
 *
 * Gate R (Run): bind the open note, FILE:READ, the note and the script exist, FILE:WRITE for the
 * run log only, save and fingerprint the note, resolve the scope, enter the running phase.
 * Gate W (Apply): every change inside the scope, FILE:WRITE, the plan's note is the open note and
 * unchanged since the plan, then the one WriteTicket for this apply.
 *
 * Each refusal is a sentence for the screen; nothing is thrown at the caller.
 */
import {Fingerprint, fingerprintChange, Plan, plannedPages} from '../domain/plan';
import {changeProblem, MVP_SCOPE, resolveScope, ResolvedScope} from '../domain/scope';
import {SCRIPT_NAME} from '../domain/scriptHeader';
import {fileName} from '../supernote/devicePaths';
import {getCurrentFile, isNotePath} from '../supernote/hostContext';
import {getPageCount, getPageSize, readElements, saveCurrentNote} from '../supernote/noteFileApi';
import {ensureFileReadPermission, ensureFileWritePermission} from '../supernote/pluginPermissions';
import {statNote} from '../supernote/superRunnerFile';
import {beginApply, setPhase, WriteTicket} from '../supernote/writeLock';
import {PageSize} from '../domain/plan';
import {errorMessage} from '../utils/errorMessage';
import {log} from '../utils/log';

export type GateRefusal = {ok: false; message: string; reason: 'not-a-note' | 'read' | 'note-missing' | 'script-name' | 'host'};

export interface RunGranted {
  ok: true;
  note: string;
  startPage: number;
  fingerprint: Fingerprint;
  scope: ResolvedScope;
  pageSize: PageSize;
  /** False when FILE:WRITE was refused: the run goes on, the log stays in memory. */
  logWritable: boolean;
}

export const READ_REFUSED = "Reading isn't allowed. Allow it, then run again.";
export const WRITE_REFUSED = "Writing isn't allowed. Allow it to apply changes.";

/** The note's fingerprint; with `pages`, also the element count of each of those pages. */
export async function fingerprintOf(note: string, pages: number[] = []): Promise<Fingerprint> {
  const stat = await statNote(note);
  const pageCount = await getPageCount(note);
  const pageElements: Record<number, number> = {};
  for (const page of pages) {
    if (page < pageCount) {pageElements[page] = (await readElements(page, note)).length;}
  }
  return {path: note, mtimeMs: stat.mtimeMs, size: stat.size, pageCount, pageElements};
}

export async function gateRun(scriptName: string): Promise<RunGranted | GateRefusal> {
  try {
    const current = await getCurrentFile();
    if (!isNotePath(current.path)) {
      return {ok: false, reason: 'not-a-note', message: 'SuperRunner works on notes. Open a note and start SuperRunner from there.'};
    }
    const note = current.path;
    if (!(await ensureFileReadPermission())) {return {ok: false, reason: 'read', message: READ_REFUSED};}
    const stat = await statNote(note);
    if (!stat.exists) {return {ok: false, reason: 'note-missing', message: `${fileName(note)} can't be found.`};}
    if (!SCRIPT_NAME.test(scriptName)) {return {ok: false, reason: 'script-name', message: `${scriptName} isn't a script name SuperRunner runs.`};}
    // FILE:WRITE for the run log only; while running, nothing but SuperRunnerFile writes (§3.4.5).
    const logWritable = await ensureFileWritePermission();
    await saveCurrentNote();
    const fingerprint = await fingerprintOf(note);
    const pageSize = await getPageSize(note, 0);
    const scope = resolveScope(MVP_SCOPE, note, fingerprint.pageCount);
    setPhase('running');
    log('gateRun: granted', note, `logWritable=${logWritable}`);
    return {ok: true, note, startPage: current.page, fingerprint, scope, pageSize, logWritable};
  } catch (e) {
    return {ok: false, reason: 'host', message: `Couldn't start: ${errorMessage(e)}`};
  }
}

export type ApplyGranted = {ok: true; ticket: WriteTicket};
export type ApplyRefusal = {
  ok: false;
  message: string;
  /** keep: the plan stays for another try; drop: run the script again. */
  plan: 'keep' | 'drop';
  reason: 'scope' | 'write' | 'other-note' | 'changed' | 'nothing' | 'host';
};

export async function gateApply(plan: Plan, scope: ResolvedScope): Promise<ApplyGranted | ApplyRefusal> {
  try {
    const checked = plan.changes.filter(c => c.checked);
    if (checked.length === 0) {return {ok: false, plan: 'keep', reason: 'nothing', message: 'No change is checked.'};}
    for (const c of checked) {
      const problem = changeProblem(scope, plan.note, c);
      if (problem) {return {ok: false, plan: 'keep', reason: 'scope', message: `Change ${c.id} is outside this script's rights: ${problem}`};}
    }
    if (!(await ensureFileWritePermission())) {return {ok: false, plan: 'keep', reason: 'write', message: WRITE_REFUSED};}
    const current = await getCurrentFile();
    if (current.path !== plan.note) {
      return {ok: false, plan: 'keep', reason: 'other-note', message: `Open ${fileName(plan.note)} to apply these changes.`};
    }
    await saveCurrentNote();
    const now = await fingerprintOf(plan.note, plannedPages(checked));
    const change = fingerprintChange(plan.fingerprint, now);
    if (change) {
      return {
        ok: false,
        plan: 'drop',
        reason: 'changed',
        message: `${fileName(plan.note)} changed since the plan was made (${change}). Run the script again.`,
      };
    }
    const ticket = beginApply(plan.runId, plan.note, 'add');
    return {ok: true, ticket};
  } catch (e) {
    return {ok: false, plan: 'keep', reason: 'host', message: `Couldn't apply: ${errorMessage(e)}`};
  }
}
