/**
 * 0.2 scenarios against the fake device (docs/dev/technical-design-0.2.md §10): reading across notes
 * (M), keyword changes with confirm, journal and Undo (K), libraries (S-L), the standard folders and
 * the time-limit setting.
 */
import {device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {
  applyCurrentPlan, cancelConfirm, confirmRemovals, getRunState, resetRunForTests, setNoteChecked, startRun, startUndo,
} from '../../src/runner/runController';
import {loadSettings, resetSettingsForTests} from '../../src/runner/settingsStore';
import {loadPolicy, resetPolicyForTests} from '../../src/runner/policyStore';
import {Policy, serializePolicy} from '../../src/domain/policy';
import {resetWriteLockForTests, beginApply, assertNoteWrite, endApply, setPhase} from '../../src/supernote/writeLock';
import {loadCatalog} from '../../src/runner/scriptCatalog';
import {parseRights, parseScriptHeader} from '../../src/domain/scriptHeader';
import {defaultValues, parseParams} from '../../src/domain/params';
import {ParamValues} from '../../src/domain/params';
import {prepareLibraries} from '../../src/runner/libraries';
import {RunInput} from '../../src/runner/gates';

const ROOT = '/storage/emulated/0';
const MEETING = `${ROOT}/Note/Work/Meeting.note`;
const PLAN = `${ROOT}/Note/Work/Plan.note`;
const DEEP = `${ROOT}/Note/Work/2026/Review.note`;
const HOME = `${ROOT}/Note/Home/List.note`;
const DOC = `${ROOT}/Document/Scans/Scan.note`;

const OPEN: Policy = {
  read: [{kind: 'all'}],
  change: [{kinds: ['elements', 'keywords'], places: [{kind: 'all'}]}],
  delete: [{kinds: ['keywords'], places: [{kind: 'all'}]}],
  output: [{kind: 'own'}],
};

function lines(): string[] {
  return (getRunState()?.log.lines ?? []).map(l => `${l.kind} ${l.text}`);
}

async function run(name: string, source: string): Promise<void> {
  device.scripts.set(name, source);
  await startRun(name);
}

function result(): unknown {
  const line = lines().find(l => l.startsWith('info result: '));
  return line ? JSON.parse(line.slice('info result: '.length)) : undefined;
}

beforeEach(async () => {
  device.reset();
  forgetPermissionGrants();
  resetRunForTests();
  resetWriteLockForTests();
  resetSettingsForTests();
  resetPolicyForTests();
  device.addNote(MEETING, {pages: 3, keywords: [[0, 'gtd'], [1, 'GTD '], [2, '2026-11-12 review']]});
  device.addNote(PLAN, {pages: 2, keywords: [[1, 'Gtd']], stars: [1]});
  device.addNote(DEEP, {pages: 1, keywords: [[0, 'review']]});
  device.addNote(HOME, {pages: 1, keywords: [[0, 'gtd']]});
  device.open(MEETING, 0);
  device.policyText = serializePolicy(OPEN);
  await loadPolicy();
});

// ------------------------------------------------------------------ M: reading across notes

describe('M reading across notes', () => {
  test('M1 sn.notes lists a declared folder, recursive or not, with handles', async () => {
    await run('m1.js', [
      '// @read folder:Note/Work',
      'const flat = await sn.notes({ folder: "Note/Work", recursive: false });',
      'const deep = await sn.notes({ folder: "Note/Work", recursive: true });',
      'return [flat.map(n => n.name), deep.map(n => n.path), deep.map(n => n.pageCount), flat[0].isCurrent];',
    ].join('\n'));
    expect(getRunState()!.status).toBe('done');
    expect(result()).toEqual([
      ['Meeting.note', 'Plan.note'],
      ['Note/Work/2026/Review.note', 'Note/Work/Meeting.note', 'Note/Work/Plan.note'],
      [1, 3, 2],
      true,
    ]);
  });

  test('M2 a folder the script did not declare is refused; current does not cover folders', async () => {
    await run('m2.js', '// @read folder:Note/Work\nawait sn.notes({ folder: "Note/Home" });');
    expect(getRunState()!.message).toMatch(/this script may not read Note\/Home \(add \/\/ @read folder:Note\/Home/);
    await run('m2b.js', 'await sn.notes({ folder: "Note/Work" });');
    expect(getRunState()!.message).toMatch(/may not read Note\/Work/);
  });

  test('M3 keywords of a note are read once per run (cache)', async () => {
    await run('m3.js', [
      '// @read folder:Note/Work',
      'const [m] = await sn.notes({ folder: "Note/Work", recursive: false });',
      'const a = await m.keywords(); const b = await m.keywords();',
      'return [a.length, b.length, a[0].page, a[1].text];',
    ].join('\n'));
    expect(result()).toEqual([3, 3, 1, 'GTD ']);
    expect(device.keywordReads).toBe(1);
  });

  test('M4 stars and the open note: pages from 1, isCurrent', async () => {
    await run('m4.js', [
      '// @read folder:Note/Work',
      'const notes = await sn.notes({ folder: "Note/Work" });',
      'const plan = notes.find(n => n.name === "Plan.note");',
      'return [await plan.stars(), plan.isCurrent, sn.note().page];',
    ].join('\n'));
    expect(result()).toEqual([[2], false, 1]);
  });

  test('M5 the standard folders: Document is a place like Note; unknown roots are refused', async () => {
    device.addNote(DOC, {pages: 1});
    await run('m5.js', '// @read folder:Document/Scans\nreturn (await sn.notes({ folder: "Document/Scans" })).map(n => n.name);');
    expect(result()).toEqual(['Scan.note']);
    const bad = parseRights(parseScriptHeader('// @read folder:Music/Rock'));
    expect(bad).toMatchObject({ok: false});
    expect(bad.ok ? '' : bad.error).toMatch(/Note, Document, INBOX, EXPORT, SCREENSHOT, MyStyle/);
    for (const root of ['INBOX', 'EXPORT', 'SCREENSHOT', 'MyStyle']) {
      expect(parseRights(parseScriptHeader(`// @read folder:${root}/x`)).ok).toBe(true);
    }
  });

  test('M7 protected (encrypted) notes are left out, logged, and never read again', async () => {
    device.notes.get(PLAN)!.encrypted = true;
    await run('m7.js', [
      '// @read folder:Note/Work',
      'const a = await sn.notes({ folder: "Note/Work", recursive: false });',
      'const b = await sn.notes({ folder: "Note/Work", recursive: false });',
      'return [a.map(n => n.name), b.length];',
    ].join('\n'));
    expect(getRunState()!.status).toBe('done');
    expect(result()).toEqual([['Meeting.note'], 1]);
    expect(lines()).toContain("info sn.notes: 1 protected note left out (encrypted; SuperRunner doesn't read or change them): Note/Work/Plan.note");
  });

  test('M8 keyword-index runs over a folder with a protected note', async () => {
    device.notes.get(DEEP)!.encrypted = true;
    await run('idx.js', '// @read folder:Note\nlet n = 0;\nfor (const note of await sn.notes({ folder: "Note" })) n += (await note.keywords()).length;\nreturn n;');
    expect(getRunState()!.status).toBe('done');
    expect(result()).toBe(5);
    expect(device.writes.filter(w => w.includes('Review.note'))).toEqual([]);
  });

  test('M9 a device error in a read names the script line and the call', async () => {
    device.failKeywordRead = PLAN;
    await run('m9.js', '// @read folder:Note/Work\nconst notes = await sn.notes({ folder: "Note/Work", recursive: false });\nsn.log(notes.length);\nfor (const n of notes) await n.keywords();');
    expect(getRunState()!.message).toBe('Error on line 4: ScriptCallError: Plan.note.keywords: Error: reading keywords failed');
  });

  test('M6 progress counts the notes read', async () => {
    await run('m6.js', [
      '// @read folder:Note/Work',
      'for (const n of await sn.notes({ folder: "Note/Work", recursive: true })) await n.keywords();',
    ].join('\n'));
    expect(getRunState()!.progress).toMatchObject({notesListed: 3});
    expect(getRunState()!.progress.notesRead).toBeGreaterThanOrEqual(3);
    expect(lines().find(l => l.startsWith('end '))).toMatch(/3 notes read/);
  });
});

// ------------------------------------------------------------------ K: keyword changes

const RENAME = [
  '// @change keywords in folder:Note/Work',
  '// @read folder:Note/Work',
  'const [m, p] = await sn.notes({ folder: "Note/Work", recursive: false });',
  'sn.plan.renameKeyword(m, 2, "GTD ", "gtd", { why: "spacing" });',
  'sn.plan.renameKeyword(p, 2, "Gtd", "gtd");',
].join('\n');

describe('K keyword changes', () => {
  test('K1 recorder: missing keyword, too long, line breaks, rights', async () => {
    await run('k1.js', '// @change keywords\nsn.plan.renameKeyword(sn.note(), 1, "nope", "x");');
    expect(getRunState()!.message).toMatch(/line 2: sn\.plan\.renameKeyword: there is no keyword "nope" on p\. 1 of Note\/Work\/Meeting\.note \(keywords there: "gtd"\)/);
    await run('k1b.js', `// @change keywords\nsn.plan.addKeyword(sn.note(), 1, "${'x'.repeat(44)}");`);
    expect(getRunState()!.message).toMatch(/43/);
    await run('k1c.js', '// @change keywords\nsn.plan.addKeyword(sn.note(), 1, "a\\nb");');
    expect(getRunState()!.message).toMatch(/line/i);
    await run('k1d.js', 'sn.plan.addKeyword(sn.note(), 1, "x");');
    expect(getRunState()!.status).not.toBe('done');
    await run('k1e.js', '// @change keywords\nsn.plan.removeKeyword(sn.note(), 1, "gtd");');
    expect(getRunState()!.status).not.toBe('done');
  });

  test('K1b an add of a keyword already there and duplicates are ignored; two changes on one keyword fail', async () => {
    await run('dup.js', '// @change keywords\nsn.plan.addKeyword(sn.note(), 1, "gtd");\nsn.plan.addKeyword(sn.note(), 1, "new");\nsn.plan.addKeyword(sn.note(), 1, "new");');
    expect(getRunState()!.plan!.changes).toHaveLength(1);
    expect(lines().some(l => /duplicate changes? ignored/.test(l))).toBe(true);
    await run('twice.js', '// @change keywords\nsn.plan.renameKeyword(sn.note(), 1, "gtd", "a");\nsn.plan.renameKeyword(sn.note(), 1, "gtd", "b");');
    expect(getRunState()!.message).toMatch(/already planned to change \(line 2\)/);
  });

  test('K2 rename across notes: add first, then delete; undo journal first', async () => {
    await run('rename.js', RENAME);
    expect(getRunState()!.plan!.changes).toHaveLength(2);
    await applyCurrentPlan();
    const applied = getRunState()!.applied!;
    expect(applied).toMatchObject({applied: 2});
    expect(device.keywordsOf(MEETING).sort()).toEqual(['p0:gtd', 'p1:gtd', 'p2:2026-11-12 review']);
    expect(device.keywordsOf(PLAN)).toEqual(['p1:gtd']);
    const undoWrites = device.writes.filter(w => w.startsWith('undo:'));
    expect(undoWrites.length).toBeGreaterThanOrEqual(1);
    expect(device.writes.findIndex(w => w.startsWith('undo:'))).toBeLessThan(device.writes.findIndex(w => w.startsWith('keyword') || w.startsWith('note:')) === -1 ? Infinity : device.writes.findIndex(w => w.startsWith('keyword') || w.startsWith('note:')));
  });

  test('K3 a failed insert keeps the old keyword (rename is add-then-delete)', async () => {
    device.failKeywordInsert = 'gtd';
    await run('rename.js', RENAME);
    await applyCurrentPlan();
    expect(getRunState()!.applied!.applied).toBe(0);
    expect(device.keywordsOf(MEETING)).toContain('p1:GTD ');
  });

  test('K4 removals need a confirmation; Cancel keeps the plan', async () => {
    await run('rm.js', '// @delete keywords\nsn.plan.removeKeyword(sn.note(), 1, "gtd");');
    await applyCurrentPlan();
    expect(getRunState()!.confirm).toMatch(/Remove 1 keyword in 1 note/);
    expect(device.keywordsOf(MEETING)).toContain('p0:gtd');
    cancelConfirm();
    expect(getRunState()!.confirm).toBeNull();
    expect(getRunState()!.plan).not.toBeNull();
    await applyCurrentPlan();
    await confirmRemovals();
    expect(getRunState()!.applied).toMatchObject({applied: 1});
    expect(device.keywordsOf(MEETING)).toEqual(['p1:GTD ', 'p2:2026-11-12 review']);
  });

  test('K5 keywords changed since the plan: refused, nothing written', async () => {
    await run('rename.js', RENAME);
    device.addKeyword(PLAN, 1, 'later');
    await applyCurrentPlan();
    expect(getRunState()!.applyMessage).toMatch(/keywords on page 2 changed/);
    expect(device.keywordsOf(MEETING)).toContain('p1:GTD ');
  });

  test('K5b a note protected between Run and Apply: nothing applied', async () => {
    await run('rename.js', RENAME);
    device.notes.get(PLAN)!.encrypted = true;
    await applyCurrentPlan();
    expect(getRunState()!.applyMessage).toBe('Plan.note is protected (encrypted) now. Nothing was applied.');
    expect(device.writes.filter(w => w.startsWith('kw'))).toEqual([]);
  });

  test('K5c the open note protected: the run does not start', async () => {
    device.notes.get(MEETING)!.encrypted = true;
    await run('any.js', 'sn.log("ran");');
    expect(getRunState()!.message).toMatch(/This note is protected \(encrypted\)/);
    expect(lines()).not.toContain('log ran');
  });

  test('K6 an unchecked note is skipped', async () => {
    await run('rename.js', RENAME);
    setNoteChecked(PLAN, false);
    await applyCurrentPlan();
    expect(getRunState()!.applied).toMatchObject({applied: 1});
    expect(device.keywordsOf(PLAN)).toEqual(['p1:Gtd']);
    expect(lines().some(l => /Plan\.note p\. 2 skipped by you/.test(l))).toBe(true);
  });

  test('K7 no journal, no changes', async () => {
    device.failUndo = true;
    await run('rename.js', RENAME);
    await applyCurrentPlan();
    expect(device.keywordsOf(MEETING)).toContain('p1:GTD ');
    expect(device.keywordsOf(PLAN)).toEqual(['p1:Gtd']);
  });

  test('K8 Undo restores the keywords', async () => {
    await run('rename.js', RENAME);
    await applyCurrentPlan();
    await startUndo();
    expect(getRunState()!.plan!.undoOf).toBeTruthy();
    await applyCurrentPlan();
    if (getRunState()!.confirm) {await confirmRemovals();}
    expect(device.keywordsOf(PLAN)).toEqual(['p1:Gtd']);
    expect(device.keywordsOf(MEETING).sort()).toEqual(['p0:gtd', 'p1:GTD ', 'p2:2026-11-12 review']);
  });

  test('K9 the write ticket names notes and kinds', () => {
    setPhase('review');
    const t = beginApply('r1', [MEETING], ['keyword-add']);
    expect(() => assertNoteWrite(t, MEETING, 'insertKeyWord', 'keyword-add')).not.toThrow();
    expect(() => assertNoteWrite(t, PLAN, 'insertKeyWord', 'keyword-add')).toThrow(/may not write/);
    expect(() => assertNoteWrite(t, MEETING, 'deleteKeyWord', 'keyword-delete')).toThrow();
    endApply(t);
  });

  test('K10 content elements go to the current note', async () => {
    await run('el.js', '// @change elements in folder:Note/Work\n// @read folder:Note/Work\nconst [, p] = await sn.notes({ folder: "Note/Work" });\nsn.plan.addRect(1, { x: 1, y: 1, w: 9, h: 9 });\nreturn p.name;');
    // addRect has no note argument: content elements go to the current note only.
    expect(getRunState()!.status).toBe('done');
    expect(getRunState()!.plan!.changes[0].note).toBe(MEETING);
  });

  test('K11 a policy without keyword rights refuses the script', async () => {
    device.policyText = serializePolicy({...OPEN, change: [{kinds: ['elements'], places: [{kind: 'all'}]}]});
    await loadPolicy();
    await run('rename.js', RENAME);
    expect(getRunState()!.refusal).toBe('policy');
  });
});

// ------------------------------------------------------------------ S-L: libraries

describe('S-L libraries', () => {
  test('S-L1 @use std: find and kw work; the run log names the library', async () => {
    await run('find.js', [
      '// @use std',
      '// @read folder:Note/Work',
      'const std = sn.use("std");',
      'const hits = await std.find({ folder: "Note/Work", keywords: ["gtd"] });',
      'return [hits.map(h => `${h.note.name}:${h.page}`), std.kw.same("GTD ", "gtd"), std.date.fromName("x 12.11.2026")];',
    ].join('\n'));
    expect(getRunState()!.status).toBe('done');
    expect(result()).toEqual([['Meeting.note:1', 'Meeting.note:2', 'Plan.note:2'], true, '2026-11-12']);
    expect(getRunState()!.log.lines.length).toBeGreaterThan(0);
    const text = [...device.logs.values()].join('');
    expect(text).toMatch(/uses: std 0\.\d+\.\d+ \(bundled, sha256 [0-9a-f]{12}…\)/);
  });

  test('S-L2 sn.use without @use fails with a hint', async () => {
    await run('nouse.js', 'sn.use("std");');
    expect(getRunState()!.message).toMatch(/@use std/);
  });

  test('S-L3 an unknown library is refused before the script runs, and shows in the list', async () => {
    await run('unknown.js', '// @use nope\nsn.log("ran");');
    expect(getRunState()!.message).toMatch(/doesn't have \(it has: std\)/);
    expect(lines()).not.toContain('log ran');
    const cat = await loadCatalog();
    expect(cat.ok && cat.scripts.find(s => s.file === 'unknown.js')!.problem).toMatch(/"nope"/);
  });

  test('S-L4 library exports are frozen', async () => {
    await run('frozen.js', '// @use std\nconst std = sn.use("std");\nstd.find = null;');
    expect(getRunState()!.status).not.toBe('done');
  });

  test('S-L5 renameKeywords from std plans with the script line and via std', async () => {
    await run('std-rename.js', [
      '// @use std',
      '// @change keywords',
      '// @delete keywords',
      'const std = sn.use("std");',
      'return await std.renameKeywords(sn.note(), { gtd: ["GTD"] });',
    ].join('\n'));
    expect(getRunState()!.status).toBe('done');
    expect(result()).toEqual({renamed: 1, removed: 0});
    const [c] = getRunState()!.plan!.changes;
    expect(c).toMatchObject({kind: 'renameKeyword', line: 5});
    expect(c.via).toMatch(/std/);
  });

  test('S-L6 an error inside std names the script line and std', async () => {
    await run('bad-find.js', '// @use std\nconst std = sn.use("std");\nawait std.find({});');
    const s = getRunState()!;
    expect(s.message).toMatch(/find: 'folder' must be text/);
    expect(s.message).toMatch(/line 3/);
  });

  test('S-L7 a library that needs a newer sn is refused', () => {
    const r = prepareLibraries(['std'], 1);
    expect(r).toMatchObject({ok: false});
    expect(r.ok ? '' : r.message).toMatch(/needs SuperRunner's script API level 2/);
  });

  test('S-L8 one budget for script and library: a library loop is stopped', async () => {
    device.scripts.set('loop.js', '// @use std\nconst std = sn.use("std");\nwhile (true) std.kw.norm("x");');
    await startRun('loop.js', {budgetMs: 200});
    expect(getRunState()!.status).not.toBe('done');
    expect(getRunState()!.message).toMatch(/time|minute|budget|stopped/i);
  });
});

// ------------------------------------------------------------------ time limit

describe('time limit setting', () => {
  test('budgetMinutes from settings.json is the run budget', async () => {
    device.settingsText = '{"budgetMinutes": 12}';
    await loadSettings();
    await run('t.js', 'sn.log("x");');
    expect(getRunState()!.clock!.budgetMs).toBe(12 * 60000);
  });
});

// ------------------------------------------------------------------ the example scripts

describe('examples/scripts run on the fake device with their default settings (examples design E9)', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const dir = path.join(__dirname, '../../examples/scripts');
  const KICKOFF = `${ROOT}/Note/Work/Kunde A/2026-11-12 Kickoff.note`;
  const SPELLINGS = `${ROOT}/EXPORT/SuperRunner/Data/Examples/keyword-map.txt`;
  const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8');

  beforeEach(() => {
    device.addNote(KICKOFF, {pages: 2, keywords: [[0, 'Projekt-X'], [0, '2026-11-12'], [1, 'proj-x'], [1, 'todo-old']], stars: [0]});
    device.files.set(SPELLINGS, fs.readFileSync(path.join(__dirname, '../../examples/data/keyword-map.txt'), 'utf8'));
  });

  /** The settings form's defaults for the open note (Meeting.note), with `values` on top. */
  function input(source: string, values: ParamValues = {}): RunInput | undefined {
    const parsed = parseParams(parseScriptHeader(source));
    if (!parsed.ok) {throw new Error(parsed.error);}
    if (!parsed.defs.length) {return undefined;}
    return {values: {...defaultValues(parsed.defs, 'Note/Work/Meeting.note'), ...values}};
  }

  async function runExample(file: string, values?: ParamValues): Promise<void> {
    const source = read(file);
    device.scripts.set(file, source);
    const given = input(source, values);
    await startRun(file, given ? {input: given} : {});
  }

  const changes = () => (getRunState()!.plan?.changes ?? []).map(c => {
    if (c.kind === 'addKeyword' || c.kind === 'removeKeyword') {return `${c.kind} ${c.note.split('/').pop()} p. ${c.page + 1} ${c.text}`;}
    if (c.kind === 'renameKeyword') {return `${c.note.split('/').pop()} p. ${c.page + 1} ${c.from} → ${c.to}`;}
    return c.kind;
  });
  const rows = () => (getRunState()!.results?.rows ?? []).map(r => ('page' in r ? r.text : `# ${'title' in r ? r.title : ''}`));

  /** `values`: only the settings that have no default (or that the test wants different). */
  const expectations: Record<string, {changes: number; values?: ParamValues}> = {
    'add-keyword.js': {changes: 2, values: {keyword: 'Review'}},
    'copy-keywords.js': {changes: 1, values: {source: 'Note/Work/Plan.note', page: 3}},
    'date-keyword.js': {changes: 1},
    'find-pages.js': {changes: 0, values: {all: 'gtd'}},
    'folder-check.js': {changes: 0},
    'keyword-index.js': {changes: 0},
    'keywords-from-path.js': {changes: 2},
    'list-text-boxes.js': {changes: 0},
    'mark-pages.js': {changes: 3},
    'remove-keywords.js': {changes: 2, values: {words: 'gtd'}},
    'rename-keyword.js': {changes: 3, values: {from: 'gtd', to: 'GTD'}},
    'standardize-keywords.js': {changes: 0},
  };

  test('every example has an expectation', () => {
    expect(fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort()).toEqual(Object.keys(expectations).sort());
  });

  for (const [file, want] of Object.entries(expectations)) {
    test(file, async () => {
      await runExample(file, want.values);
      const s = getRunState()!;
      expect([s.status, s.message]).toEqual(['done', null]);
      expect(changes()).toHaveLength(want.changes);
    }, 15000);
  }

  test('find-pages: keyword, date range and five-star filters; no filter is an error naming what to give', async () => {
    await runExample('find-pages.js', {all: 'projekt'});
    expect(rows()).toEqual(['2026-11-12 Kickoff.note · p. 1 · Projekt-X · 2026-11-12']);
    await runExample('find-pages.js', {from: '2026-11-01', to: '2026-11-30'});
    expect(rows().sort()).toEqual(['2026-11-12 Kickoff.note · p. 1 · Projekt-X · 2026-11-12', 'Meeting.note · p. 3 · 2026-11-12 review']);
    await runExample('find-pages.js', {starred: true});
    expect(rows().sort()).toEqual(['2026-11-12 Kickoff.note · p. 1 · Projekt-X · 2026-11-12', 'Plan.note · p. 2 · Gtd']);
    await runExample('find-pages.js', {from: '30.11.2026'});
    expect(getRunState()!.message).toMatch(/"30.11.2026" isn't a date like 2026-11-30/);
    await runExample('find-pages.js');
    expect(getRunState()!.message).toMatch(/Give at least one filter/);
  });

  test('keywords-from-path proposes the folder name and the file date, and adds nothing twice', async () => {
    await runExample('keywords-from-path.js');
    // Meeting.note and Plan.note sit directly in the picked folder and have no date in their names.
    expect(changes().sort()).toEqual(['addKeyword 2026-11-12 Kickoff.note p. 1 Kunde A', 'addKeyword Review.note p. 1 2026']);
    await applyCurrentPlan();
    await runExample('keywords-from-path.js');
    expect(changes()).toEqual([]);
  });

  test('rename-keyword renames every spelling and removes a variant where the new name is already on the page', async () => {
    await runExample('rename-keyword.js', {from: 'gtd', to: 'GTD', deep: true});
    expect(changes().sort()).toEqual(['Meeting.note p. 1 gtd → GTD', 'Meeting.note p. 2 GTD  → GTD', 'Plan.note p. 2 Gtd → GTD'].sort());
  });

  test('standardize-keywords reads the example spelling list: report only, then Change', async () => {
    await runExample('standardize-keywords.js', {source: 'Note'});
    expect(lines()).toContain('log 3 spellings from keyword-map.txt');
    expect(rows()).toEqual(expect.arrayContaining(['gtd → GTD', 'Gtd → GTD', 'proj-x → Projekt-X']));
    expect(changes()).toEqual([]);
    await runExample('standardize-keywords.js', {source: 'Note', change: true});
    expect(changes()).toEqual(expect.arrayContaining(['Meeting.note p. 1 gtd → GTD', '2026-11-12 Kickoff.note p. 2 proj-x → Projekt-X']));
  });

  test('standardize-keywords: a bad line in the list stops the run with the file and line', async () => {
    device.files.set(SPELLINGS, 'gtd => GTD\ngtd => Getting\n');
    await runExample('standardize-keywords.js');
    expect(getRunState()!.message).toMatch(/parseMapping: keyword-map\.txt, line 2: "gtd" already maps to "GTD"/);
  });

  test('remove-keywords: a list and a prefix; giving neither is an error', async () => {
    await runExample('remove-keywords.js', {note: 'Note/Work/Kunde A/2026-11-12 Kickoff.note', words: 'projekt-x', prefix: 'todo-'});
    expect(changes().sort()).toEqual(['removeKeyword 2026-11-12 Kickoff.note p. 1 Projekt-X', 'removeKeyword 2026-11-12 Kickoff.note p. 2 todo-old']);
    await runExample('remove-keywords.js');
    expect(getRunState()!.message).toMatch(/Give keywords to remove or a prefix/);
  });
});
