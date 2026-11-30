/**
 * Script parameters end to end against the fake device (docs/dev/history/design-script-parameters.md
 * §10): gate R with values (PA2, PA9, §12.4), sn.params and file handles (PA10, PA16), the log (PA11),
 * scripts without parameters (PA12), last values (PA-R6) and the catalog.
 */
import {device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {applyCurrentPlan, getRunState, resetRunForTests, startRun} from '../../src/runner/runController';
import {lastParamsFor, loadSettings, resetSettingsForTests} from '../../src/runner/settingsStore';
import {loadPolicy, resetPolicyForTests} from '../../src/runner/policyStore';
import {Policy, serializePolicy} from '../../src/domain/policy';
import {resetWriteLockForTests} from '../../src/supernote/writeLock';
import {loadCatalog} from '../../src/runner/scriptCatalog';
import {sha256Hex} from '../../src/domain/sha256';
import {SCRIPT_CHANGED} from '../../src/runner/gates';

const ROOT = '/storage/emulated/0';
const MEETING = `${ROOT}/Note/Work/Meeting.note`;
const PLAN = `${ROOT}/Note/Work/Plan.note`;
const HOME = `${ROOT}/Note/Home/List.note`;
const MAP = `${ROOT}/EXPORT/SuperRunner/Data/keyword-map.csv`;

const WORK: Policy = {
  read: [{kind: 'current'}, {kind: 'folder', path: 'Note/Work'}],
  change: [{kinds: ['elements'], places: [{kind: 'current'}]}, {kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work'}]}],
  delete: [],
  output: [{kind: 'own'}],
};

const STANDARDIZE = [
  '// @name    Standardize keywords',
  '// @read    param:source, param:mapping',
  '// @change  keywords in param:source',
  '// @param   source  folder "Notes to scan" default:current-folder',
  '// @param   deep    bool   "Include subfolders" default:true',
  '// @param   mapping file   "Mapping table" accept:.csv,.json in:EXPORT/SuperRunner/Data',
  '// @param   rename  bool   "Rename (off: only report)"',
  '// @param   prefix  text   "Only keywords starting with" optional',
  'const { source, deep, mapping, rename, prefix } = sn.params;',
  'const map = new Map((await mapping.text()).split("\\n").filter(Boolean).map(l => l.split(",")));',
  'const notes = await sn.notes({ folder: source, recursive: deep });',
  'for (const note of notes) {',
  '  for (const { page, text } of await note.keywords()) {',
  '    if (prefix && !text.startsWith(prefix)) continue;',
  '    const to = map.get(text);',
  '    if (!to || to === text) continue;',
  '    sn.report.add({ note, page, text: `${text} → ${to}` });',
  '    if (rename) sn.plan.renameKeyword(note, page, text, to);',
  '  }',
  '}',
].join('\n');

const VALUES = {source: 'Note/Work', deep: true, mapping: 'EXPORT/SuperRunner/Data/keyword-map.csv', rename: true, prefix: ''};

function lines(): string[] {
  return (getRunState()?.log.lines ?? []).map(l => `${l.kind} ${l.text}`);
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
  device.addNote(MEETING, {pages: 2, keywords: [[0, 'gtd'], [1, 'proj-x']]});
  device.addNote(PLAN, {pages: 1, keywords: [[0, 'gtd']]});
  device.addNote(HOME, {pages: 1, keywords: [[0, 'gtd']]});
  device.files.set(MAP, 'gtd,GTD\nproj-x,Project X\n');
  device.open(MEETING, 0);
  device.policyText = serializePolicy(WORK);
  await loadPolicy();
  await loadSettings();
});

test('PA2 a run with values: the folder parameter is the read and change scope, the file is read', async () => {
  device.scripts.set('std.js', STANDARDIZE);
  await startRun('std.js', {input: {values: VALUES}});
  const s = getRunState()!;
  expect(s.status).toBe('done');
  expect(s.plan!.changes.map(c => `${c.note.split('/').pop()} ${c.kind}`)).toEqual(['Meeting.note renameKeyword', 'Meeting.note renameKeyword', 'Plan.note renameKeyword']);
  expect(device.textReads).toBe(1);
  // Apply goes through gate W with the run's resolved rights.
  await applyCurrentPlan();
  expect(Object.values(getRunState()!.applied!.results)).toEqual(['applied', 'applied', 'applied']);
});

test('PA11 the log has params: and declared: with the parameters named', async () => {
  device.scripts.set('std.js', STANDARDIZE);
  await startRun('std.js', {input: {values: VALUES}});
  const header = [...device.logs.values()][0];
  expect(header).toContain('params: source=Note/Work · deep=true · mapping=EXPORT/SuperRunner/Data/keyword-map.csv · rename=true · prefix=""');
  expect(header).toContain('declared: read folder:Note/Work (param source), file:EXPORT/SuperRunner/Data/keyword-map.csv (param mapping, Data) · change keywords folder:Note/Work (param source)');
});

test('PA4/PA9 a folder outside the policy is refused before any code runs, naming the field', async () => {
  device.scripts.set('std.js', STANDARDIZE);
  await startRun('std.js', {input: {values: {...VALUES, source: 'Note/Home'}}});
  const s = getRunState()!;
  expect(s.status).toBe('refused');
  expect(s.refusal).toBe('params');
  expect(s.message).toMatch(/^"Notes to scan": Not allowed: reads Note\/Home/);
  expect(device.textReads).toBe(0);
  expect(device.logs.size).toBe(0);
});

test('a script with parameters needs its values; a missing required one names its field', async () => {
  device.scripts.set('std.js', STANDARDIZE);
  await startRun('std.js');
  expect(getRunState()!.message).toMatch(/fill them in with Run…/);
  await startRun('std.js', {input: {values: {...VALUES, mapping: ''}}});
  expect(getRunState()!.message).toBe('"Mapping table": Pick a file.');
});

test('§12.4 a script changed since the form was filled in is refused', async () => {
  device.scripts.set('std.js', STANDARDIZE);
  await startRun('std.js', {input: {values: VALUES, sha256: sha256Hex(STANDARDIZE + '\n// edited')}});
  expect(getRunState()!.status).toBe('refused');
  expect(getRunState()!.message).toBe(SCRIPT_CHANGED);
  await startRun('std.js', {input: {values: VALUES, sha256: sha256Hex(STANDARDIZE)}});
  expect(getRunState()!.status).toBe('done');
});

test('PA-R6 the values are remembered in the same settings write as the seen hash', async () => {
  device.scripts.set('std.js', STANDARDIZE);
  await startRun('std.js', {input: {values: {...VALUES, prefix: '  proj-  '}}});
  await new Promise(r => setTimeout(r, 0));
  expect(lastParamsFor('std.js')?.values).toEqual({...VALUES, prefix: '  proj-  '});
  expect(device.writes.filter(w => w === 'settings')).toHaveLength(1);
  const saved = JSON.parse(device.settingsText!);
  expect(Object.keys(saved.seenScripts)).toEqual(['std.js']);
  expect(saved.lastParams['std.js'].values.source).toBe('Note/Work');
});

test('PA10 sn.params: values, a trimmed text, a note handle, a frozen file handle', async () => {
  device.scripts.set('p.js', [
    '// @param t text "T"',
    '// @param n number "N"',
    '// @param b bool "B"',
    '// @param target note "Target"',
    '// @param f file "F"',
    '// @read param:target, param:f',
    'const p = sn.params;',
    'const text = await p.f.text();',
    'return [p.t, p.n, p.b, p.target.name, p.target.pageCount, p.f.name, p.f.path, text.length,',
    '  Object.isFrozen(p), Object.isFrozen(p.f), (await p.target.keywords()).map(k => k.text)];',
  ].join('\n'));
  await startRun('p.js', {input: {values: {t: '  hi ', n: 3, b: true, target: 'Note/Work/Plan.note', f: 'EXPORT/SuperRunner/Data/keyword-map.csv'}}});
  expect(getRunState()!.status).toBe('done');
  expect(result()).toEqual(['hi', 3, true, 'Plan.note', 1, 'keyword-map.csv', 'EXPORT/SuperRunner/Data/keyword-map.csv', 25, true, true, ['gtd']]);
});

test('a picked note that doesn\'t exist is refused at Run', async () => {
  device.scripts.set('p.js', '// @param target note "Target"\n// @read param:target\nreturn 1;');
  await startRun('p.js', {input: {values: {target: 'Note/Work/Gone.note'}}});
  expect(getRunState()!.message).toBe('"Target": Note/Work/Gone.note can\'t be found.');
});

test('a file\'s text is read once per run, and only a declared file', async () => {
  device.scripts.set('p.js', [
    '// @param f file "F"',
    '// @read param:f',
    'await sn.params.f.text(); await sn.params.f.text();',
    'return 1;',
  ].join('\n'));
  await startRun('p.js', {input: {values: {f: 'EXPORT/SuperRunner/Data/keyword-map.csv'}}});
  expect(getRunState()!.status).toBe('done');
  expect(device.textReads).toBe(1);
});

test('a file parameter that isn\'t in the read rights can\'t be read', async () => {
  device.scripts.set('p.js', '// @param f file "F"\nawait sn.params.f.text();');
  await startRun('p.js', {input: {values: {f: 'EXPORT/SuperRunner/Data/keyword-map.csv'}}});
  expect(getRunState()!.status).toBe('failed');
  expect(getRunState()!.message).toMatch(/line 2: .*isn't a file this script may read/);
  expect(device.textReads).toBe(0);
});

test('PA16 nothing in sn.params reaches Function', async () => {
  device.scripts.set('p.js', [
    '// @param f file "F"',
    '// @read param:f',
    'const k = "constr" + "uctor";',
    'const tries = [sn.params, sn.params.f, sn.params.f.text];',
    'const out = [];',
    'for (const t of tries) {',
    '  try { out.push(typeof t[k][k]("return 1")); } catch (e) { out.push(e.name); }',
    '}',
    'return out;',
  ].join('\n'));
  await startRun('p.js', {input: {values: {f: 'EXPORT/SuperRunner/Data/keyword-map.csv'}}});
  const s = getRunState()!;
  // The hardened realm throws an uncatchable IsolationError on the first attempt.
  expect(s.status).toBe('failed');
  expect(s.message).toMatch(/building code at run time isn't allowed|get around SuperRunner's checks/);
});

test('PA12 a script without parameters runs as before, with no params: line', async () => {
  device.scripts.set('plain.js', 'return sn.params;');
  await startRun('plain.js');
  expect(getRunState()!.status).toBe('done');
  expect(result()).toEqual({});
  expect([...device.logs.values()][0]).not.toContain('params:');
});

test('the catalog lists the parameters, and a broken @param line is the script\'s problem', async () => {
  device.scripts.set('std.js', STANDARDIZE);
  device.scripts.set('bad.js', '// @param x choice "X"\nreturn 1;');
  const c = await loadCatalog();
  if (!c.ok) {throw new Error(c.message);}
  const std = c.scripts.find(s => s.file === 'std.js')!;
  expect(std.params.map(p => p.name)).toEqual(['source', 'deep', 'mapping', 'rename', 'prefix']);
  expect(std.problem).toBeNull();
  expect(c.scripts.find(s => s.file === 'bad.js')!.problem).toMatch(/^line 1: @param: "choice" isn't a parameter type/);
});

test('std.parseCsv in a run: a mapping table, report only, then rename', async () => {
  device.scripts.set('csv.js', [
    '// @read   param:source, param:mapping',
    '// @change keywords in param:source',
    '// @use    std',
    '// @param  source  folder "Notes" default:current-folder',
    '// @param  mapping file   "Table" accept:.csv in:EXPORT/SuperRunner/Data',
    '// @param  rename  bool   "Rename"',
    'const std = sn.use("std");',
    'const { source, mapping, rename } = sn.params;',
    'const table = std.parseCsv(await mapping.text()).map;',
    'sn.log(`${table.size} mappings from ${mapping.name}`);',
    'for (const note of await sn.notes({ folder: source })) {',
    '  for (const { page, text } of await note.keywords()) {',
    '    const to = table.get(text);',
    '    if (to && to !== text && rename) sn.plan.renameKeyword(note, page, text, to);',
    '  }',
    '}',
  ].join('\n'));
  device.files.set(MAP, 'old,new\n"gtd",GTD\nproj-x, Project X \n');
  const values = {source: 'Note/Work', mapping: 'EXPORT/SuperRunner/Data/keyword-map.csv', rename: false};
  await startRun('csv.js', {input: {values}});
  expect(getRunState()!.status).toBe('done');
  expect(getRunState()!.plan).toBeNull();
  expect(lines()).toContain('log 3 mappings from keyword-map.csv');
  await startRun('csv.js', {input: {values: {...values, rename: true}}});
  expect(getRunState()!.plan!.changes.map(c => (c.kind === 'renameKeyword' ? `${c.note.split('/').pop()} ${c.from} → ${c.to}` : c.kind)).sort()).toEqual([
    'Meeting.note gtd → GTD', 'Meeting.note proj-x → Project X', 'Plan.note gtd → GTD',
  ]);
});

test('std.parseCsv and parseJson name the line of a broken file', async () => {
  device.scripts.set('bad.js', [
    '// @use std',
    '// @param f file "F"',
    '// @read param:f',
    'const std = sn.use("std");',
    'std.parseCsv(await sn.params.f.text());',
  ].join('\n'));
  device.files.set(MAP, 'a,"open\nb,c\n');
  await startRun('bad.js', {input: {values: {f: 'EXPORT/SuperRunner/Data/keyword-map.csv'}}});
  expect(getRunState()!.message).toMatch(/parseCsv: line 1 of the CSV: a quote "…" isn't closed/);
});

test('the note example (copy-keywords.js): keywords copied from a picked note', async () => {
  const {readFileSync} = require('fs') as typeof import('fs');
  device.scripts.set('copy.js', readFileSync(`${__dirname}/../../examples/scripts/copy-keywords.js`, 'utf8'));
  await startRun('copy.js', {input: {values: {source: 'Note/Work/Plan.note', page: 2, only: ''}}});
  expect(getRunState()!.plan!.changes.map(c => (c.kind === 'addKeyword' ? `p. ${c.page + 1} ${c.text}` : c.kind))).toEqual(['p. 2 gtd']);
  await startRun('copy.js', {input: {values: {source: 'Note/Work/Meeting.note', page: 1, only: ''}}});
  expect(getRunState()!.message).toMatch(/Pick another note than the open one/);
  await startRun('copy.js', {input: {values: {source: 'Note/Home/List.note', page: 1, only: ''}}});
  expect(getRunState()!.message).toMatch(/^"Copy keywords from": Not allowed: reads Note\/Home\/List.note/);
});

