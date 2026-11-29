/**
 * Applies the checked changes of a plan (technical-design-0.2.md §7.6), with the WriteTicket gate W
 * issued. First the undo journal (§7.7), then note by note (the current note first), page by page:
 *
 *   1. keyword adds and the insert half of renames (insertKeyWord),
 *   2. keyword removals and the delete half of renames, each looking the keyword's index up again
 *      right before deleting it (each delete shifts the others; I0-1),
 *   3. rectangles of the current note, one insertPageElements per page (all or nothing).
 *
 * The first failure stops the apply; everything after it is "not applied". The ticket is released at
 * the end, whatever happened.
 */
import {Change, describeChange, inverseOf, isKeywordChange, Plan} from '../domain/plan';
import {runLogFileName} from '../domain/runLogFormat';
import {deleteKeyword, insertKeyword, readKeywords} from '../supernote/keywordApi';
import {createRectElement, getPenInfo, insertPageElements, recycleCreated} from '../supernote/noteFileApi';
import {SdkElement} from '../supernote/sdkTypes';
import {writeUndoFile} from '../supernote/superRunnerFile';
import {fileName} from '../supernote/devicePaths';
import {endApply, WriteTicket} from '../supernote/writeLock';
import {errorMessage} from '../utils/errorMessage';
import {RunLog} from './runLog';

export type ChangeResult = 'applied' | 'skipped' | 'failed' | 'not applied';

export interface ApplyOutcome {
  results: Record<number, ChangeResult>;
  applied: number;
  failed: number;
  skipped: number;
  notApplied: number;
  /** The error of the change that failed, if one did. */
  error: string | null;
  /** First note and page (0-based) that got a change, for "Go to p. N". */
  first: {note: string; page: number} | null;
  /** First page of the current note that got a change (kept for the MVP's screens). */
  firstPage: number | null;
  /** The undo journal's file name, when keyword changes were applied. */
  undoFile: string | null;
  /** The inverse of every applied change that can be undone, for Undo. */
  undo: Change[];
}

class ChangeFailed extends Error {}

/** "Undo/2026-11-29_1126_<script>.json": the run log's name with .json. */
export function undoFileName(plan: Plan): string {
  return runLogFileName(plan.createdAt, plan.undoOf ? `undo-${plan.script}` : plan.script).replace(/\.log$/, '.json');
}

export async function applyPlan(
  plan: Plan,
  ticket: WriteTicket,
  runLog: RunLog,
  onProgress?: (done: number, total: number) => void,
): Promise<ApplyOutcome> {
  const results: Record<number, ChangeResult> = {};
  const checked = plan.changes.filter(c => c.checked);
  const skipped = plan.changes.filter(c => !c.checked);
  skipped.forEach(c => (results[c.id] = 'skipped'));
  const noteCount = new Set(plan.changes.map(c => c.note)).size;
  const where = (c: Change) => `${noteCount > 1 ? `${fileName(c.note)} ` : ''}p. ${c.page + 1}`;

  const skippedText = skipped.length
    ? ` (${skipped.length <= 5 ? skipped.map(where).join(', ') : `${skipped.length} changes`} skipped by you)`
    : '';
  runLog.add('apply', `${checked.length} of ${plan.changes.length}${noteCount > 1 ? ` in ${noteCount} notes` : ''}${skippedText}`);

  let error: string | null = null;
  let first: ApplyOutcome['first'] = null;
  let undoFile: string | null = null;
  let done = 0;
  const step = () => onProgress?.(++done, checked.length);
  const ok = (c: Change) => {
    results[c.id] = 'applied';
    if (!first) {first = {note: c.note, page: c.page};}
    runLog.add('apply', `✓ ${noteCount > 1 ? `${fileName(c.note)} ` : ''}${describeChange(c)}`);
    step();
  };
  const fail = (c: Change, e: unknown) => {
    error = errorMessage(e);
    results[c.id] = 'failed';
    runLog.add('error', `✗ ${noteCount > 1 ? `${fileName(c.note)} ` : ''}${describeChange(c)}: ${error}`);
  };

  const journal = {
    runId: plan.runId,
    script: plan.script,
    undoOf: plan.undoOf ?? null,
    createdAt: new Date().toISOString(),
    changes: checked.filter(isKeywordChange).map(c => ({id: c.id, note: c.note, page: c.page, change: describeChange(c), inverse: inverseOf(c)})),
    results: {} as Record<number, ChangeResult>,
  };

  try {
    // The undo journal first: no journal, no keyword change (§7.7).
    if (journal.changes.length) {
      undoFile = undoFileName(plan);
      try {
        await writeUndoFile(undoFile, JSON.stringify(journal, null, 1));
        runLog.add('apply', `undo journal: Undo/${undoFile}`);
      } catch (e) {
        throw new ChangeFailed(`Couldn't save the undo journal, nothing was changed: ${errorMessage(e)}`);
      }
    }

    const notes = [...new Set(checked.map(c => c.note))].sort((a, b) => (a === plan.note ? -1 : b === plan.note ? 1 : a < b ? -1 : 1));
    const pen = checked.some(c => c.kind === 'addRect') ? await getPenInfo() : null;
    for (const note of notes) {
      const pageCount = plan.fingerprints[note]?.pageCount ?? 0;
      const inNote = checked.filter(c => c.note === note);
      for (const page of [...new Set(inNote.map(c => c.page))].sort((a, b) => a - b)) {
        const onPage = inNote.filter(c => c.page === page);
        // 1. inserts
        for (const c of onPage) {
          if (c.kind !== 'addKeyword' && c.kind !== 'renameKeyword') {continue;}
          try {
            await insertKeyword(ticket, note, page, c.kind === 'addKeyword' ? c.text : c.to);
            if (c.kind === 'addKeyword') {ok(c);}
          } catch (e) {
            fail(c, e);
            throw new ChangeFailed();
          }
        }
        // 2. deletes, each with a fresh index
        for (const c of onPage) {
          if (c.kind !== 'removeKeyword' && c.kind !== 'renameKeyword') {continue;}
          const text = c.kind === 'removeKeyword' ? c.text : c.from;
          try {
            const now = (await readKeywords(note, pageCount)).find(k => k.page === page && k.text === text);
            if (!now) {throw new Error(`the keyword "${text}" isn't on the page any more`);}
            await deleteKeyword(ticket, note, page, now.index);
            ok(c);
          } catch (e) {
            fail(c, e);
            throw new ChangeFailed();
          }
        }
        // 3. rectangles of the current note, one call per page
        const rects = onPage.filter(c => c.kind === 'addRect');
        if (rects.length && pen) {
          const elements: SdkElement[] = [];
          try {
            for (const c of rects) {if (c.kind === 'addRect') {elements.push(await createRectElement(c.page, c.rect, pen));}}
            await insertPageElements(ticket, note, page, elements);
            rects.forEach(ok);
          } catch (e) {
            rects.forEach(c => fail(c, e));
            throw new ChangeFailed();
          } finally {
            recycleCreated(elements);
          }
        }
      }
    }
  } catch (e) {
    if (!(e instanceof ChangeFailed) || e.message) {error = errorMessage(e);}
  } finally {
    checked.filter(c => !results[c.id]).forEach(c => (results[c.id] = 'not applied'));
    endApply(ticket);
  }

  if (undoFile) {
    journal.results = Object.fromEntries(journal.changes.map(j => [j.id, results[j.id]]));
    try {
      await writeUndoFile(undoFile, JSON.stringify(journal, null, 1));
    } catch (e) {
      runLog.add('error', `the undo journal's results couldn't be saved: ${errorMessage(e)}`);
    }
  }

  const count = (r: ChangeResult) => Object.values(results).filter(x => x === r).length;
  const undo = checked
    .filter(c => results[c.id] === 'applied')
    .map(inverseOf)
    .filter((c): c is Change => c !== null);
  const firstOnBound = checked.find(c => results[c.id] === 'applied' && c.note === plan.note);
  const outcome: ApplyOutcome = {
    results,
    applied: count('applied'),
    failed: count('failed'),
    skipped: count('skipped'),
    notApplied: count('not applied'),
    error,
    first,
    firstPage: firstOnBound ? firstOnBound.page : null,
    undoFile,
    undo,
  };
  runLog.add(
    outcome.failed || outcome.notApplied ? 'error' : 'apply',
    `applied ${outcome.applied}, failed ${outcome.failed}${outcome.notApplied ? `, not applied ${outcome.notApplied}` : ''}`,
  );
  return outcome;
}
