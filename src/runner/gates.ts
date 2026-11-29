/**
 * The two permission gates (docs/dev/history/technical-design-mvp.md §3.4.2, §3.4.3; runner policy
 * design §5.2, §5.3).
 *
 * Gate R (Run): bind the open note, FILE:READ, the note and the script exist, read the script and
 * its declared rights, check them against the runner policy (L5), FILE:WRITE for the run log only,
 * save and fingerprint the note, resolve the scope to exactly what was declared (L2), enter the
 * running phase. A script whose header is broken or that needs more than the policy allows doesn't
 * start: no script code runs, no log file.
 * Gate W (Apply): the policy again, every change inside the scope, FILE:WRITE, the plan's note is the
 * open note and unchanged since the plan, then the one WriteTicket for this apply.
 *
 * Each refusal is a sentence for the screen; nothing is thrown at the caller.
 */
import {Change, Fingerprint, fingerprintChange, isRemoval, NoteFingerprint, Plan, plannedPages} from '../domain/plan';
import {describeExcess, Excess, fitsPolicy, policyLogLine} from '../domain/policy';
import {rightsLogLine, storageRelative} from '../domain/rights';
import {changeProblem, resolveScope, ResolvedScope} from '../domain/scope';
import {parseRights, parseScriptHeader, SCRIPT_NAME} from '../domain/scriptHeader';
import {declaredLogLine, ParamDef, paramsLogLine, parseParams, ParamValues, resolveRights, validateValues} from '../domain/params';
import {sha256Hex} from '../domain/sha256';
import {fileName, INTERNAL_STORAGE} from '../supernote/devicePaths';
import {getCurrentFile, isNotePath} from '../supernote/hostContext';
import {getPageCount, getPageSize, saveCurrentNote} from '../supernote/noteFileApi';
import {isProtectedNoteError} from '../domain/protectedNotes';
import {readElementCount, readKeywords} from '../supernote/keywordApi';
import {ensureFileReadPermission, ensureFileWritePermission} from '../supernote/pluginPermissions';
import {readScript, statNote} from '../supernote/superRunnerFile';
import {beginApply, setPhase, WriteKind, WriteTicket} from '../supernote/writeLock';
import {PageSize} from '../domain/plan';
import {errorMessage} from '../utils/errorMessage';
import {log} from '../utils/log';
import {currentPolicy, policyHash} from './policyStore';

export type GateRefusal = {
  ok: false;
  message: string;
  reason: 'not-a-note' | 'read' | 'note-missing' | 'script-name' | 'script-read' | 'header' | 'policy' | 'host' | 'params' | 'changed';
  /** For 'policy': each excess, in words. */
  excess?: string[];
};

export interface RunGranted {
  ok: true;
  note: string;
  startPage: number;
  fingerprint: Fingerprint;
  scope: ResolvedScope;
  pageSize: PageSize;
  /** False when FILE:WRITE was refused: the run goes on, the log stays in memory. */
  logWritable: boolean;
  source: string;
  /** The run log's `policy:` and `declared:` lines. */
  policyLine: string;
  declaredLine: string;
  /** The script's parameters and the values this run has (empty without `@param`). */
  params: {defs: ParamDef[]; values: ParamValues; notes: Record<string, {pageCount: number; mtimeMs: number}>};
  /** The run log's `params:` line, or null without parameters. */
  paramsLine: string | null;
}

/** What Run… hands to gate R for a script with parameters (design-script-parameters.md §12.3, §12.4). */
export interface RunInput {
  values: ParamValues;
  /** sha256 of the source the settings form was built from; a different script now is refused. */
  sha256?: string;
}

export const SCRIPT_CHANGED = 'The script changed since you filled in its settings. Check them and run again.';

/** "This script needs more than SuperRunner allows:" + each excess (policy design §5.2). */
export function excessMessage(excess: Excess[], lead = 'This script needs more than SuperRunner allows:'): {message: string; lines: string[]} {
  const lines = excess.map(describeExcess);
  return {message: `${lead} ${lines.join(' ')}`, lines};
}

export const READ_REFUSED = "Reading isn't allowed. Allow it, then run again.";
export const WRITE_REFUSED = "Writing isn't allowed. Allow it to apply changes.";

/** The bound note's file at Run, for the log header. */
export async function fingerprintOf(note: string): Promise<Fingerprint> {
  const stat = await statNote(note);
  const pageCount = await getPageCount(note);
  return {path: note, mtimeMs: stat.mtimeMs, size: stat.size, pageCount};
}

/**
 * A note's content fingerprint for the pages a plan changes (§7.5): page count, and per page its
 * element count (getElementCounts) and its keywords, read fresh from the file.
 */
export async function noteFingerprint(note: string, pages: number[]): Promise<NoteFingerprint> {
  const stat = await statNote(note);
  const pageCount = await getPageCount(note);
  const keywords = pages.length ? await readKeywords(note, pageCount) : [];
  const result: NoteFingerprint = {path: note, mtimeMs: stat.mtimeMs, size: stat.size, pageCount, pages: {}};
  for (const page of pages) {
    if (page >= pageCount) {continue;}
    result.pages[page] = {
      elements: await readElementCount(note, page),
      keywords: keywords.filter(k => k.page === page).map(k => k.text).sort(),
    };
  }
  return result;
}

/** Fingerprints of every note `changes` go to. */
export async function planFingerprints(changes: Change[]): Promise<Record<string, NoteFingerprint>> {
  const out: Record<string, NoteFingerprint> = {};
  for (const [note, pages] of plannedPages(changes)) {out[note] = await noteFingerprint(note, pages);}
  return out;
}

/** "Remove 3 keywords in 2 notes: "a" on p. 2 of A.note, …" for the confirmation before Apply (I-R4). */
export function removalsText(changes: Change[]): string | null {
  const removals = changes.filter(isRemoval);
  if (removals.length === 0) {return null;}
  const notes = new Set(removals.map(c => c.note));
  const shown = removals.slice(0, 6).map(c => `"${c.text}" on p. ${c.page + 1} of ${fileName(c.note)}`);
  const more = removals.length > shown.length ? `, and ${removals.length - shown.length} more` : '';
  return `Remove ${removals.length} keyword${removals.length === 1 ? '' : 's'} in ${notes.size} note${notes.size === 1 ? '' : 's'}: ${shown.join(', ')}${more}? You can undo it afterwards.`;
}

function writeKinds(changes: Change[]): WriteKind[] {
  const kinds = new Set<WriteKind>();
  for (const c of changes) {
    if (c.kind === 'addRect') {kinds.add('elements');}
    if (c.kind === 'addKeyword' || c.kind === 'renameKeyword') {kinds.add('keyword-add');}
    if (c.kind === 'removeKeyword' || c.kind === 'renameKeyword') {kinds.add('keyword-delete');}
  }
  return [...kinds];
}

export async function gateRun(scriptName: string, input?: RunInput): Promise<RunGranted | GateRefusal> {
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
    let source: string;
    try {
      source = await readScript(scriptName);
    } catch (e) {
      return {ok: false, reason: 'script-read', message: `Couldn't read ${scriptName}: ${errorMessage(e)}`};
    }
    const header = parseScriptHeader(source);
    const parsed = parseRights(header);
    if (!parsed.ok) {return {ok: false, reason: 'header', message: `The script's header can't be used, line ${parsed.line}: ${parsed.error}`};}
    const paramDefs = parseParams(header);
    if (!paramDefs.ok) {return {ok: false, reason: 'header', message: `The script's header can't be used, line ${paramDefs.line}: ${paramDefs.error}`};}
    const defs = paramDefs.defs;
    if (input?.sha256 && input.sha256 !== sha256Hex(source)) {return {ok: false, reason: 'changed', message: SCRIPT_CHANGED};}
    const values: ParamValues = defs.length ? input?.values ?? {} : {};
    const policy = await currentPolicy();
    const paramNotes: Record<string, {pageCount: number; mtimeMs: number}> = {};
    if (defs.length) {
      if (!input) {return {ok: false, reason: 'params', message: 'This script has settings: fill them in with Run… first.'};}
      const check = validateValues(defs, values, parsed.rights, policy, storageRelative(note));
      const first = defs.find(d => check.fields[d.name]);
      if (first) {return {ok: false, reason: 'params', message: `"${first.label}": ${check.fields[first.name]}`};}
      for (const d of defs) {
        if (d.type !== 'note') {continue;}
        const target = await statNote(`${INTERNAL_STORAGE}/${String(values[d.name])}`);
        if (!target.exists) {return {ok: false, reason: 'params', message: `"${d.label}": ${String(values[d.name])} can't be found.`};}
        paramNotes[d.name] = {pageCount: await getPageCount(`${INTERNAL_STORAGE}/${String(values[d.name])}`), mtimeMs: target.mtimeMs};
      }
    }
    // Parameters become ordinary places here; everything after this sees no parameters (PA-R2).
    const rights = resolveRights(parsed.rights, defs, values);
    const fit = fitsPolicy(rights, policy, storageRelative(note));
    if (fit.kind === 'exceeds') {
      const {message, lines} = excessMessage(fit.excess);
      return {ok: false, reason: 'policy', message, excess: lines};
    }
    // FILE:WRITE for the run log only; while running, nothing but SuperRunnerFile writes (§3.4.5).
    const logWritable = await ensureFileWritePermission();
    await saveCurrentNote();
    const fingerprint = await fingerprintOf(note);
    const pageSize = await getPageSize(note, 0);
    const scope = resolveScope(rights, note, fingerprint.pageCount);
    setPhase('running');
    log('gateRun: granted', note, `logWritable=${logWritable}`);
    return {
      ok: true,
      note,
      startPage: current.page,
      fingerprint,
      scope,
      pageSize,
      logWritable,
      source,
      policyLine: `sha256 ${policyHash(policy).slice(0, 12)}…  ${policyLogLine(policy)}`,
      declaredLine: defs.length ? declaredLogLine(parsed.rights, defs, values) : rightsLogLine(parsed.rights),
      params: {defs, values, notes: paramNotes},
      paramsLine: defs.length ? paramsLogLine(defs, values) : null,
    };
  } catch (e) {
    if (isProtectedNoteError(e)) {
      return {ok: false, reason: 'host', message: "This note is protected (encrypted): SuperRunner doesn't read or change protected notes."};
    }
    return {ok: false, reason: 'host', message: `Couldn't start: ${errorMessage(e)}`};
  }
}

export type ApplyGranted = {ok: true; ticket: WriteTicket};
export type ApplyRefusal = {
  ok: false;
  message: string;
  /** keep: the plan stays for another try; drop: run the script again. */
  plan: 'keep' | 'drop';
  reason: 'policy' | 'scope' | 'write' | 'confirm' | 'other-note' | 'changed' | 'nothing' | 'host';
};

/**
 * Gate W (technical-design-0.2.md §7.4). `removalsConfirmed`: the person confirmed the removals
 * (otherwise a plan with removals is refused with reason 'confirm' and the text to confirm). An undo
 * plan (plan.undoOf) is not a script: the policy doesn't limit it, only its own notes may be written.
 */
export async function gateApply(plan: Plan, scope: ResolvedScope, options: {removalsConfirmed?: boolean} = {}): Promise<ApplyGranted | ApplyRefusal> {
  try {
    const checked = plan.changes.filter(c => c.checked);
    if (checked.length === 0) {return {ok: false, plan: 'keep', reason: 'nothing', message: 'No change is checked.'};}
    if (!plan.undoOf) {
      // L5 again: the policy may have been narrowed since the plan was made (policy P-R5, P9).
      const fit = fitsPolicy(scope.rights, await currentPolicy(), storageRelative(plan.note));
      if (fit.kind === 'exceeds') {
        return {ok: false, plan: 'keep', reason: 'policy', message: excessMessage(fit.excess, "SuperRunner's settings changed since the plan was made:").message};
      }
      for (const c of checked) {
        const problem = changeProblem(scope, c.note, c);
        if (problem) {return {ok: false, plan: 'keep', reason: 'scope', message: `Change ${c.id} is outside this script's rights: ${problem}`};}
      }
    } else if (checked.some(c => !plan.fingerprints[c.note])) {
      return {ok: false, plan: 'keep', reason: 'scope', message: 'This undo names a note the apply it undoes didn\'t change.'};
    }
    if (!(await ensureFileWritePermission())) {return {ok: false, plan: 'keep', reason: 'write', message: WRITE_REFUSED};}
    const confirm = removalsText(checked);
    if (confirm && !options.removalsConfirmed) {return {ok: false, plan: 'keep', reason: 'confirm', message: confirm};}
    const current = await getCurrentFile();
    if (checked.some(c => c.kind === 'addRect') && current.path !== plan.note) {
      return {ok: false, plan: 'keep', reason: 'other-note', message: `Open ${fileName(plan.note)} to apply these changes.`};
    }
    const pages = plannedPages(checked);
    if (current.path && pages.has(current.path)) {await saveCurrentNote();}
    const changed: string[] = [];
    for (const [note, notePages] of pages) {
      const before = plan.fingerprints[note];
      let now;
      try {
        now = await noteFingerprint(note, notePages);
      } catch (e) {
        if (!isProtectedNoteError(e)) {throw e;}
        return {ok: false, plan: 'drop', reason: 'changed', message: `${fileName(note)} is protected (encrypted) now. Nothing was applied.`};
      }
      const what = before ? fingerprintChange(before, now) : 'no fingerprint';
      if (what) {changed.push(`${fileName(note)} (${what})`);}
    }
    if (changed.length) {
      const one = changed.length === 1;
      return {
        ok: false,
        plan: 'drop',
        reason: 'changed',
        message: `${one ? changed[0] : `${changed.length} notes: ${changed.join(', ')}`} changed since the plan was made${one ? '' : ''}. Run the script again.`,
      };
    }
    const ticket = beginApply(plan.runId, [...pages.keys()], writeKinds(checked));
    return {ok: true, ticket};
  } catch (e) {
    return {ok: false, plan: 'keep', reason: 'host', message: `Couldn't apply: ${errorMessage(e)}`};
  }
}
