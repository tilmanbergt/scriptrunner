/**
 * Applies the checked changes of a plan (docs/dev/history/technical-design-mvp.md §3.8), with the
 * WriteTicket gate W issued. Per page, in page order: build the shapes, one insertPageElements call
 * (a page goes in completely or not at all). A failed page stops the apply; later pages are "not
 * applied". The ticket is released at the end, whatever happened.
 */
import {Change, describeChange, Plan} from '../domain/plan';
import {createRectElement, getPenInfo, insertPageElements, recycleCreated} from '../supernote/noteFileApi';
import {SdkElement} from '../supernote/sdkTypes';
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
  /** The error of the page that failed, if one did. */
  error: string | null;
  /** First page that got a change, for "Go to p. N". */
  firstPage: number | null;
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
  const byPage = new Map<number, Change[]>();
  for (const c of checked) {byPage.set(c.page, [...(byPage.get(c.page) ?? []), c]);}
  const pages = [...byPage.keys()].sort((a, b) => a - b);

  const skippedText = skipped.length
    ? ` (${skipped.map(c => `p. ${c.page + 1}`).join(', ')} skipped by you)`
    : '';
  runLog.add('apply', `${checked.length} of ${plan.changes.length}${skippedText}`);

  let error: string | null = null;
  let firstPage: number | null = null;
  let done = 0;
  try {
    const pen = await getPenInfo();
    for (const page of pages) {
      const changes = byPage.get(page) ?? [];
      if (error) {
        changes.forEach(c => (results[c.id] = 'not applied'));
        continue;
      }
      const elements: SdkElement[] = [];
      try {
        for (const c of changes) {elements.push(await createRectElement(c.page, c.rect, pen));}
        await insertPageElements(ticket, plan.note, page, elements);
        changes.forEach(c => {
          results[c.id] = 'applied';
          runLog.add('apply', `✓ ${describeChange(c)}`);
        });
        if (firstPage === null) {firstPage = page;}
      } catch (e) {
        error = errorMessage(e);
        changes.forEach(c => {
          results[c.id] = 'failed';
          runLog.add('error', `✗ ${describeChange(c)}: ${error}`);
        });
      } finally {
        recycleCreated(elements);
      }
      done += changes.length;
      onProgress?.(done, checked.length);
    }
  } catch (e) {
    error = errorMessage(e);
    checked.filter(c => !results[c.id]).forEach(c => (results[c.id] = 'not applied'));
  } finally {
    endApply(ticket);
  }

  const count = (r: ChangeResult) => Object.values(results).filter(x => x === r).length;
  const outcome: ApplyOutcome = {
    results,
    applied: count('applied'),
    failed: count('failed'),
    skipped: count('skipped'),
    notApplied: count('not applied'),
    error,
    firstPage,
  };
  runLog.add(
    outcome.failed || outcome.notApplied ? 'error' : 'apply',
    `applied ${outcome.applied}, failed ${outcome.failed}${outcome.notApplied ? `, not applied ${outcome.notApplied}` : ''}`,
  );
  return outcome;
}
