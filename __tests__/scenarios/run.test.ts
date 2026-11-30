/**
 * Scenarios of docs/dev/history/technical-design-mvp.md §5 that S1–S4 cover, against the fake
 * device: S1, S2, S3, S4 (nothing written before Apply), S9, S10, S14, S15, S16, S17, S18, and the
 * gate W refusals of S6–S8 (the apply engine itself comes with S5–S6).
 */
import {device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {applyCurrentPlan, discardPlan, getRunState, goToResult, resetRunForTests, setAllChecked, startRun, toggleChange} from '../../src/runner/runController';
import {loadSettings, resetSettingsForTests, updateSettings, getSettings} from '../../src/runner/settingsStore';
import {getPolicy, getPolicyProblem, loadPolicy, resetPolicyForTests, savePolicy} from '../../src/runner/policyStore';
import {defaultPolicy, serializePolicy} from '../../src/domain/policy';
import {gateApply} from '../../src/runner/gates';
import {getPhase, PhaseError, resetWriteLockForTests, setPhase, endApply} from '../../src/supernote/writeLock';
import {createRectElement, insertPageElements} from '../../src/supernote/noteFileApi';
import {loadCatalog} from '../../src/runner/scriptCatalog';

const NOTE = '/storage/emulated/0/Note/Work/Meeting.note';
const OTHER = '/storage/emulated/0/Note/Work/Other.note';
const READ = 'plugin.permission.FILE:READ';
const WRITE = 'plugin.permission.FILE:WRITE';

const COUNT = [
  '// @name Count text boxes',
  'const { pageCount } = sn.note();',
  'let n = 0;',
  'for (let p = 1; p <= pageCount; p++) n += (await sn.elements(p, { type: "textbox" })).length;',
  'sn.log(`${n} text boxes in ${pageCount} pages`);',
].join('\n');

const FRAME = [
  '// @name Frame every page',
  '// @change elements',
  'const { pageCount } = sn.note();',
  'for (let p = 1; p <= pageCount; p++) sn.plan.addRect(p, { x: 20, y: 20, w: 100, h: 100 });',
].join('\n');

function lines(): string[] {
  return (getRunState()?.log.lines ?? []).map(l => `${l.kind} ${l.text}`);
}

function noteSnapshot(path: string) {
  const n = device.notes.get(path)!;
  return {mtimeMs: n.mtimeMs, size: n.size, counts: n.pages.map(p => p.length)};
}

beforeEach(() => {
  device.reset();
  forgetPermissionGrants();
  resetRunForTests();
  resetWriteLockForTests();
  resetSettingsForTests();
  resetPolicyForTests();
  device.addNote(NOTE, {pages: 3, textboxes: [2, 0, 3], strokes: [5, 1, 0]});
  device.addNote(OTHER, {pages: 1});
  device.open(NOTE, 1);
  device.scripts.set('count-text-boxes.js', COUNT);
  device.scripts.set('frame-every-page.js', FRAME);
});

test('S1 read refused: no script code runs, no log file', async () => {
  device.granted[READ] = 0;
  device.answers[READ] = 0;
  device.scripts.set('spy.js', 'sn.log("ran");');
  await startRun('spy.js');
  expect(getRunState()?.status).toBe('refused');
  expect(getRunState()?.message).toMatch(/Reading isn't allowed/);
  expect(lines()).not.toContain('log ran');
  expect(device.logs.size).toBe(0);
  expect(getPhase()).toBe('idle');
});

test('S2 write refused at Run: the script runs, the log stays in memory', async () => {
  device.granted[WRITE] = 0;
  device.answers[WRITE] = 0;
  await startRun('count-text-boxes.js');
  expect(getRunState()?.status).toBe('done');
  expect(lines()).toContain('log 5 text boxes in 3 pages');
  expect(getRunState()?.log.saveState).toBe('not allowed');
  expect(device.logs.size).toBe(0);
});

test('S3 log saved with header, start, output and end', async () => {
  await startRun('count-text-boxes.js');
  const [name, text] = [...device.logs.entries()][0];
  expect(name).toMatch(/^\d{4}-\d{2}-\d{2}_\d{4}_count-text-boxes\.log$/);
  expect(text).toMatch(/^# SuperRunner run log\nscript: count-text-boxes\.js \(sha256 [0-9a-f]{12}…\) {2}note: Note\/Work\/Meeting\.note\n/);
  expect(text).toMatch(/fingerprint: mtime 1764410000000 size 482113 pages 3/);
  expect(text).toMatch(/start Meeting\.note · page 2 of 3/);
  expect(text).toMatch(/5 text boxes in 3 pages/);
  expect(text).toMatch(/no changes proposed/);
  expect(text).toMatch(/end \d+\.\d s/);
  expect(getRunState()?.log.saveState).toBe('saved');
});

// S17 since the isolation design: besides its log, a run writes only settings.json in SuperRunner's own
// folder, once per new script version (seenScripts, the "new" marker).
test('S4 + S17: a planning run writes nothing but its log (and the seen-scripts note)', async () => {
  const before = noteSnapshot(NOTE);
  await startRun('frame-every-page.js');
  const s = getRunState()!;
  expect(s.status).toBe('done');
  expect(s.plan?.changes).toHaveLength(3);
  expect(s.plan?.changes[0]).toMatchObject({page: 0, rect: {x: 20, y: 20, w: 100, h: 100}, line: 4, checked: true});
  expect(noteSnapshot(NOTE)).toEqual(before);
  expect(device.writes.every(w => w.startsWith('log:') || w === 'settings')).toBe(true);
  expect(device.writes.filter(w => w === 'settings').length).toBeLessThanOrEqual(1);
  expect(getPhase()).toBe('review');
});

test('S9 an out-of-range change stops the run at its line, no plan kept', async () => {
  device.scripts.set('bad-page.js', 'sn.log("before");\nsn.plan.addRect(99, { x: 1, y: 1, w: 1, h: 1 });');
  await startRun('bad-page.js');
  const s = getRunState()!;
  expect(s.status).toBe('failed');
  expect(s.message).toMatch(/line 2: .*page 99 doesn't exist/);
  expect(s.plan).toBeNull();
  expect([...device.logs.values()][0]).toMatch(/page 99 doesn't exist/);
  expect(getPhase()).toBe('idle');
});

test('S10 a script error names line 4', async () => {
  device.scripts.set('throws.js', '// @name Throws\nconst a = 1;\nsn.log(a);\nthrow new Error("nope");');
  await startRun('throws.js');
  expect(getRunState()?.message).toBe('Error on line 4: Error: nope');
});

test('S11 a runaway script is stopped by the budget, no plan kept', async () => {
  device.scripts.set('spin.js', '// @change elements\nsn.plan.addRect(1, { x: 1, y: 1, w: 1, h: 1 });\nwhile (true) {}');
  await startRun('spin.js', {budgetMs: 300});
  const s = getRunState()!;
  expect(s.status).toBe('failed');
  expect(s.message).toMatch(/took too long/);
  expect(s.plan).toBeNull();
});

test('S14 opened from a PDF: explains, reads nothing', async () => {
  device.open('/storage/emulated/0/Document/Book.pdf');
  await startRun('count-text-boxes.js');
  expect(getRunState()?.status).toBe('refused');
  expect(getRunState()?.message).toMatch(/works on notes/);
  expect(device.logs.size).toBe(0);
});

test('scripts read only the bound note and existing pages', async () => {
  device.scripts.set('page-out.js', 'await sn.elements(5);');
  await startRun('page-out.js');
  expect(getRunState()?.message).toMatch(/line 1: .*page 5 doesn't exist/);
  device.scripts.set('type.js', 'await sn.elements(1, { type: "doodle" });');
  await startRun('type.js');
  expect(getRunState()?.message).toMatch(/unknown type doodle/);
});

test('the sn object is frozen and has no write function', async () => {
  device.scripts.set('poke.js', 'try { sn.plan.write = 1; } catch (e) { sn.log("frozen"); }\nreturn Object.keys(sn).join(",") + "|" + Object.keys(sn.plan).join(",");');
  await startRun('poke.js');
  expect(lines()).toContain('log frozen');
  expect(lines()).toContain('info result: "version,params,note,notes,elements,log,section,count,report,out,plan,use|addRect,addKeyword,renameKeyword,removeKeyword"');
});

describe('S15/S16/S18 phase lock and tickets', () => {
  test('S15 no note write while running or in review', async () => {
    for (const p of ['running', 'review', 'idle'] as const) {
      setPhase(p);
      const el = await createRectElement(0, {x: 1, y: 1, w: 1, h: 1}, device.pen);
      await expect(insertPageElements(undefined as never, NOTE, 0, [el])).rejects.toThrow(PhaseError);
    }
    expect(device.writes).toEqual([]);
  });

  test('S16 a ticket works only for its own note and only while live; S18 released afterwards', async () => {
    await startRun('frame-every-page.js');
    const s = getRunState()!;
    const granted = await gateApply(s.plan!, s.scope!);
    expect(granted.ok).toBe(true);
    if (!granted.ok) {return;}
    const el = await createRectElement(0, {x: 1, y: 1, w: 1, h: 1}, device.pen);
    await expect(insertPageElements(granted.ticket, OTHER, 0, [el])).rejects.toThrow(/may not write/);
    const forged = {...granted.ticket};
    await expect(insertPageElements(forged, NOTE, 0, [el])).rejects.toThrow(/write ticket/);
    await insertPageElements(granted.ticket, NOTE, 0, [el]);
    expect(device.writes.filter(w => w.startsWith('note:'))).toEqual([`note:${NOTE}#0`]);
    endApply(granted.ticket);
    expect(getPhase()).toBe('idle');
    await expect(insertPageElements(granted.ticket, NOTE, 0, [el])).rejects.toThrow(PhaseError);
  });
});

describe('gate W refusals (S6–S8)', () => {
  async function planned() {
    await startRun('frame-every-page.js');
    return getRunState()!;
  }

  test('S6 write refused at Apply: nothing applied, plan kept', async () => {
    const s = await planned();
    device.granted[WRITE] = 0;
    device.answers[WRITE] = 0;
    forgetPermissionGrants();
    const r = await gateApply(s.plan!, s.scope!);
    expect(r).toMatchObject({ok: false, reason: 'write', plan: 'keep'});
    expect(getPhase()).toBe('review');
  });

  test('S7 note changed since the plan: refused, plan dropped, the message says what changed', async () => {
    const s = await planned();
    device.write(NOTE, 1);
    const r = await gateApply(s.plan!, s.scope!);
    expect(r).toMatchObject({ok: false, reason: 'changed', plan: 'drop'});
    expect(r.ok ? '' : r.message).toMatch(/page 2 has 2 elements now, 1 before/);
  });

  test('S7b the file rewritten without a content change (a save): not refused', async () => {
    const s = await planned();
    device.touch(NOTE);
    device.saveTouchesFile = true;
    const r = await gateApply(s.plan!, s.scope!);
    expect(r.ok).toBe(true);
    if (r.ok) {endApply(r.ticket);}
  });

  test('S8 another note open: refused with the note to open, plan kept', async () => {
    const s = await planned();
    device.open(OTHER);
    const r = await gateApply(s.plan!, s.scope!);
    expect(r).toMatchObject({ok: false, reason: 'other-note', plan: 'keep', message: 'Open Meeting.note to apply these changes.'});
  });
});

test('the catalog lists scripts with names and flags broken ones', async () => {
  device.scripts.set('broken.js', 'sn.log(1);\nconst = ;');
  const c = await loadCatalog();
  expect(c.ok).toBe(true);
  if (!c.ok) {return;}
  expect(c.scripts.map(s => [s.file, s.name, s.problem === null])).toEqual([
    ['broken.js', 'Broken', false],
    ['count-text-boxes.js', 'Count text boxes', true],
    ['frame-every-page.js', 'Frame every page', true],
  ]);
  expect(c.scripts[0].problem).toMatch(/^line 2:/);
});

describe('review and Apply (S5, S13, S18)', () => {
  test('S5 only the checked changes are applied; the log says which were skipped', async () => {
    await startRun('frame-every-page.js');
    expect(getPhase()).toBe('review');
    toggleChange(2); // page 2 (index 1)
    await applyCurrentPlan();
    const st = getRunState()!;
    expect(st.applied).toMatchObject({applied: 2, skipped: 1, failed: 0, notApplied: 0, firstPage: 0});
    expect(st.applied!.results).toEqual({1: 'applied', 2: 'skipped', 3: 'applied'});
    expect(noteSnapshot(NOTE).counts).toEqual([8, 1, 4]);
    expect(lines()).toContain('apply 2 of 3 (p. 2 skipped by you)');
    expect(lines()).toContain('apply applied 2, failed 0');
    expect(getPhase()).toBe('idle'); // S18: ticket released
    expect(device.recycled.length).toBe(2);
    expect([...device.logs.values()][0]).toMatch(/✓ p\. 1 addRect 20,20 100×100/);
  });

  test('a changed note: Apply refused, plan dropped, nothing written', async () => {
    await startRun('frame-every-page.js');
    device.write(NOTE, 0);
    await applyCurrentPlan();
    const st = getRunState()!;
    expect(st.plan).toBeNull();
    expect(st.applyMessage).toMatch(/page 1 has 8 elements now, 7 before/);
    expect(device.writes.filter(w => w.startsWith('note:'))).toEqual([]);
    expect(getPhase()).toBe('idle');
  });

  test('a change on a page the person unchecked does not block Apply', async () => {
    await startRun('frame-every-page.js');
    toggleChange(2);
    device.write(NOTE, 1);
    await applyCurrentPlan();
    expect(getRunState()!.applied).toMatchObject({applied: 2, skipped: 1});
  });

  test('S13 a page fails: later pages are not applied, earlier ones stay', async () => {
    await startRun('frame-every-page.js');
    device.failInsertOnPage = 1;
    await applyCurrentPlan();
    const st = getRunState()!;
    expect(st.applied!.results).toEqual({1: 'applied', 2: 'failed', 3: 'not applied'});
    expect(st.applied!.error).toMatch(/insert failed/);
    expect(noteSnapshot(NOTE).counts).toEqual([8, 1, 3]);
    expect(lines()).toContain('error applied 1, failed 1, not applied 1');
    expect(getPhase()).toBe('idle');
  });

  test('none checked: nothing to apply; select all brings them back', async () => {
    await startRun('frame-every-page.js');
    setAllChecked(false);
    expect(getRunState()!.plan!.changes.every(c => !c.checked)).toBe(true);
    setAllChecked(true);
    expect(getRunState()!.plan!.changes.every(c => c.checked)).toBe(true);
  });

  test('Discard drops the plan and writes nothing to the note', async () => {
    await startRun('frame-every-page.js');
    await discardPlan();
    expect(getRunState()!.plan).toBeNull();
    expect(getPhase()).toBe('idle');
    expect(lines()).toContain('info plan discarded, nothing changed');
    expect(device.writes.filter(w => w.startsWith('note:'))).toEqual([]);
  });
});

describe('tracing, progress and settings', () => {
  test('trace off: no trace lines; progress counts the pages read', async () => {
    await startRun('count-text-boxes.js');
    expect(lines().filter(l => l.startsWith('trace'))).toEqual([]);
    expect(getRunState()!.progress).toMatchObject({reads: 3, pagesRead: 3, lastPage: 3});
  });

  test('trace on: every sn call is in the log with its result', async () => {
    device.settingsText = '{"traceSnCalls": true}';
    await loadSettings();
    await startRun('frame-every-page.js');
    const traces = lines().filter(l => l.startsWith('trace'));
    expect(traces[0]).toMatch(/^trace line 3 sn\.note\(\) → /);
    expect(traces.filter(l => /sn\.plan\.addRect\(/.test(l))).toHaveLength(3);
    expect(lines().find(l => l.startsWith('start'))).toMatch(/tracing sn calls/);
  });

  test('trace on: reads are traced with element counts and time', async () => {
    await updateSettings({traceSnCalls: true});
    await startRun('count-text-boxes.js');
    const reads = lines().filter(l => /^trace .*sn\.elements\(/.test(l));
    expect(reads).toHaveLength(3);
    expect(reads[0]).toMatch(/→ 2 elements · \d+ ms$/);
  });

  test('the setting is saved to settings.json; without write it holds in memory and says so', async () => {
    await updateSettings({traceSnCalls: true});
    expect(JSON.parse(device.settingsText!)).toEqual({traceSnCalls: true, budgetMinutes: 5});
    device.granted[WRITE] = 0;
    const saved = await updateSettings({traceSnCalls: false});
    expect(saved).toBe(false);
    expect(getSettings().traceSnCalls).toBe(false);
  });
});

describe('runner policy (P2, P4, P9–P11, P13) and pages from 1 (G1)', () => {
  const WORK_ONLY = {
    ...defaultPolicy(),
    read: [{kind: 'folder' as const, path: 'Note/Work'}],
    change: [{kinds: ['elements' as const], places: [{kind: 'folder' as const, path: 'Note/Work'}]}],
  };

  test('P2 a script that needs more than allowed: no script code runs, no log file', async () => {
    device.scripts.set('greedy.js', '// @read all\nsn.log("ran");');
    await startRun('greedy.js');
    const s = getRunState()!;
    expect(s.status).toBe('refused');
    expect(s.refusal).toBe('policy');
    expect(s.message).toBe('This script needs more than SuperRunner allows: reads all notes, but SuperRunner allows reading only in the current note.');
    expect(lines()).not.toContain('log ran');
    expect(device.logs.size).toBe(0);
    expect(getPhase()).toBe('idle');
  });

  test('a broken header refuses the run naming the line', async () => {
    device.scripts.set('old.js', '// @name Old\n// @add current\nsn.log("ran");');
    await startRun('old.js');
    expect(getRunState()!.message).toMatch(/line 2: @add: write \/\/ @change/);
    expect(device.logs.size).toBe(0);
  });

  test('P4 current only through a folder: runs on a note inside it, refused outside', async () => {
    device.policyText = serializePolicy(WORK_ONLY);
    await loadPolicy();
    await startRun('frame-every-page.js');
    expect(getRunState()!.status).toBe('done');
    const INBOX = '/storage/emulated/0/Note/Inbox/Call.note';
    device.addNote(INBOX, {pages: 1});
    device.open(INBOX);
    await startRun('frame-every-page.js');
    expect(getRunState()!.message).toMatch(/only in Note\/Work, and that note isn't in it/);
  });

  test('P9 narrowed before Apply: nothing applied, plan kept; restored: applies', async () => {
    await startRun('frame-every-page.js');
    const saved = await savePolicy({...defaultPolicy(), change: []});
    expect(saved.ok).toBe(true);
    await applyCurrentPlan();
    let st = getRunState()!;
    expect(st.applyMessage).toMatch(/^SuperRunner's settings changed since the plan was made: adds content elements in the current note/);
    expect(st.plan).not.toBeNull();
    expect(st.applied).toBeNull();
    expect(device.writes.filter(w => w.startsWith('note:'))).toEqual([]);
    await savePolicy(defaultPolicy());
    await applyCurrentPlan();
    st = getRunState()!;
    expect(st.applied).toMatchObject({applied: 3});
  });

  test('P10 broken policy file: defaults in effect with a problem line; @read all refused', async () => {
    device.policyText = '{not json';
    await loadPolicy();
    expect(getPolicy()).toEqual(defaultPolicy());
    expect(getPolicyProblem()).toMatch(/couldn't be read/);
    device.scripts.set('greedy.js', '// @read all\nsn.log("ran");');
    await startRun('greedy.js');
    expect(getRunState()!.refusal).toBe('policy');
  });

  test('P11 no policy write while a script runs', async () => {
    setPhase('running');
    const r = await savePolicy({...defaultPolicy(), read: [{kind: 'all'}]});
    expect(r.ok).toBe(false);
    expect(device.policyWrites).toBe(0);
    setPhase('idle');
  });

  test('P13 every run log names the policy and what the script declared', async () => {
    await startRun('frame-every-page.js');
    const text = [...device.logs.values()][0];
    expect(text).toMatch(/\npolicy: sha256 [0-9a-f]{12}… {2}read current · change elements current · delete none · output own\n/);
    expect(text).toMatch(/\ndeclared: read current · change elements current · delete none · output own\n/);
  });

  test('G1 pages count from 1 in scripts', async () => {
    device.scripts.set('pages.js', 'const n = sn.note();\nconst els = await sn.elements(1);\nreturn [n.page, n.pageCount, els.length, sn.version];');
    await startRun('pages.js');
    expect(lines()).toContain('info result: [2,3,7,2]');
    device.scripts.set('zero.js', 'await sn.elements(0);');
    await startRun('zero.js');
    expect(getRunState()!.message).toMatch(/line 1: .*page 0 doesn't exist: pages are 1 to 3/);
  });
});

describe('output files and results (O1, O3, O4)', () => {
  const OTHER_IN_WORK = '/storage/emulated/0/Note/Work/Other.note';

  test('O1 files are written when the run ends without an error, into Outputs/<script>/', async () => {
    device.scripts.set('report.js', 'sn.out.write("a.csv", "page,n\\n1,2\\n");\nsn.out.write("a.csv", "replaced");\nsn.out.write("b.md", "# B");');
    await startRun('report.js');
    expect(device.outputs.get('report/a.csv')).toBe('replaced');
    expect(device.outputs.get('report/b.md')).toBe('# B');
    expect(getRunState()!.outputs).toMatchObject({written: [{path: 'Outputs/report/a.csv'}, {path: 'Outputs/report/b.md'}], problem: null});
    expect(lines()).toContain('out Outputs/report/a.csv (8 B)');
  });

  test('O1 a failed run writes no files and says so', async () => {
    device.scripts.set('fails.js', 'sn.out.write("a.csv", "x");\nthrow new Error("boom");');
    await startRun('fails.js');
    expect(device.outputs.size).toBe(0);
    expect(getRunState()!.outputs).toEqual({written: [], problem: '1 output file not written because the run failed'});
    expect(lines()).toContain('info 1 output file not written because the run failed');
  });

  test('O1 writing refused at Run: the files are not written, the run still ends', async () => {
    device.granted[WRITE] = 0;
    device.answers[WRITE] = 0;
    device.scripts.set('report.js', 'sn.out.write("a.txt", "x");');
    await startRun('report.js');
    expect(getRunState()!.status).toBe('done');
    expect(getRunState()!.outputs?.problem).toMatch(/1 output file not written: Writing isn't allowed/);
    expect(device.outputs.size).toBe(0);
  });

  test('F5 any extension: html, json with a dot in the name, upper case', async () => {
    device.scripts.set('out.js', 'sn.out.write("report.html", "<p>x</p>"); sn.out.write("a.b.json", "{}"); sn.out.write("x.TXT", "x");');
    await startRun('out.js');
    expect(getRunState()!.message).toBeNull();
    expect([...device.outputs.keys()].sort()).toEqual(['out/a.b.json', 'out/report.html', 'out/x.TXT']);
  });

  test('F2 a .js.txt script runs and writes into the same folder as its .js twin', async () => {
    device.scripts.set('report.js.txt', '\uFEFF// @name Report\r\nsn.out.write("a.txt", "x");\r\n');
    await startRun('report.js.txt');
    expect(getRunState()!.message).toBeNull();
    expect([...device.outputs.keys()]).toEqual(['report/a.txt']);
  });

  test('O3 names and folders: undeclared folder, bad names and limits throw naming the line', async () => {
    const cases: Array<[string, RegExp]> = [
      ['sn.out.write("a.txt", "x", { folder: "shared" });', /line 1: .*folder "shared" isn't declared: add \/\/ @output folder:shared/],
      ['sn.out.write("../a.txt", "x");', /isn't an output file name/],
      ['sn.out.write("noext", "x");', /isn't an output file name/],
      ['sn.out.write(".hidden.txt", "x");', /isn't an output file name/],
      ['sn.out.write("a.toolongext12", "x");', /isn't an output file name/],
      ['sn.out.write("a.txt", 5);', /the text must be a string/],
      ['for (let i = 0; i < 21; i++) sn.out.write(`f${i}.txt`, "x");', /more than 20 output files/],
      ['sn.out.write("big.txt", "x".repeat(6 * 1024 * 1024));', /larger than 5 MB/],
    ];
    for (const [src, msg] of cases) {
      device.scripts.set('out.js', src);
      await startRun('out.js');
      expect(getRunState()!.message).toMatch(msg);
    }
    expect(device.outputs.size).toBe(0);
  });

  test('O3 a declared folder is written; the policy must allow it', async () => {
    device.scripts.set('shared.js', '// @output folder:shared\nsn.out.write("a.txt", "x", { folder: "shared" });');
    await startRun('shared.js');
    expect(getRunState()!.refusal).toBe('policy');
    await savePolicy({...defaultPolicy(), output: [{kind: 'own'}, {kind: 'all'}]});
    await startRun('shared.js');
    expect(device.outputs.get('shared/a.txt')).toBe('x');
  });

  test('results: rows, sections, counts, mirrored in the log', async () => {
    device.scripts.set('res.js', [
      'sn.section("Text boxes");',
      'for (let p = 1; p <= 3; p++) { const n = (await sn.elements(p, { type: "textbox" })).length; if (n) sn.report.add({ page: p, text: `${n} text boxes` }); sn.count("boxes", n); }',
      'sn.report.add({ text: "no page" });',
      'sn.count("pages");',
    ].join('\n'));
    await startRun('res.js');
    const r = getRunState()!.results!;
    expect(r.rows.map(x => (x.kind === 'section' ? `# ${x.title}` : `${x.noteName} ${x.page} ${x.text}`))).toEqual([
      '# Text boxes',
      'Meeting.note 1 2 text boxes',
      'Meeting.note 3 3 text boxes',
      'Meeting.note null no page',
    ]);
    expect(r.countsLine()).toBe('boxes 5 · pages 1');
    expect(lines()).toContain('result Meeting.note p. 3: 3 text boxes');
    expect(lines()).toContain('count boxes 5 · pages 1');
  });

  test('results: page and note are checked', async () => {
    device.scripts.set('res.js', 'sn.report.add({ page: 9, text: "x" });');
    await startRun('res.js');
    expect(getRunState()!.message).toMatch(/line 1: .*page 9 doesn't exist: pages are 1 to 3/);
    device.addNote(OTHER_IN_WORK, {pages: 2});
    device.scripts.set('res.js', 'sn.report.add({ note: { path: "Note/Work/Other.note" }, text: "x" });');
    await startRun('res.js');
    expect(getRunState()!.message).toMatch(/Note\/Work\/Other.note isn't a note this script may read/);
  });

  test('O4 Go to: the open bound note turns the page; another note is opened at the page', async () => {
    device.addNote(OTHER_IN_WORK, {pages: 2});
    device.policyText = serializePolicy({...defaultPolicy(), read: [{kind: 'folder', path: 'Note/Work'}]});
    await loadPolicy();
    device.scripts.set('res.js', '// @read current, folder:Note/Work\nsn.report.add({ page: 3, text: "here" });\nsn.report.add({ note: { path: "Note/Work/Other.note" }, page: 2, text: "there" });');
    await startRun('res.js');
    const [here, there] = getRunState()!.results!.rows;
    expect(await goToResult(here)).toBe(true);
    expect(device.jumps).toEqual([2]);
    expect(await goToResult(there)).toBe(true);
    expect(device.opened).toEqual([`${OTHER_IN_WORK}#1`]);
  });

  test('sn.note() has path and folder for results', async () => {
    device.scripts.set('n.js', 'const n = sn.note();\nreturn [n.path, n.folder, n.folderName, n.isCurrent];');
    await startRun('n.js');
    expect(lines()).toContain('info result: ["Note/Work/Meeting.note","Note/Work","Work",true]');
  });
});
