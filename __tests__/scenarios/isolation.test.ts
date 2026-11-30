/**
 * Script isolation through the whole run (docs/dev/history/design-script-isolation.md §7): a refused
 * script runs no code and changes nothing (H3), values a script passes to sn are read once (E14), and
 * a script that hasn't run in its current version is new (H1).
 */
import {device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {getRunState, resetRunForTests, startRun} from '../../src/runner/runController';
import {hasRunBefore, loadSettings, resetSettingsForTests} from '../../src/runner/settingsStore';
import {resetPolicyForTests} from '../../src/runner/policyStore';
import {resetWriteLockForTests} from '../../src/supernote/writeLock';
import {loadCatalog} from '../../src/runner/scriptCatalog';
import {ISOLATION_PREFIX} from '../../src/domain/isolationRules';
import {sha256Hex} from '../../src/domain/sha256';

const NOTE = '/storage/emulated/0/Note/Work/Meeting.note';

beforeEach(() => {
  device.reset();
  forgetPermissionGrants();
  resetRunForTests();
  resetWriteLockForTests();
  resetSettingsForTests();
  resetPolicyForTests();
  device.addNote(NOTE, {pages: 3, textboxes: [2, 0, 3], strokes: [5, 1, 0]});
  device.open(NOTE, 1);
});

test('H3 a static escape: refused before any code runs, listed as an error, nothing planned', async () => {
  device.scripts.set('bad.js', '// @change elements\nsn.plan.addRect(1, {x: 1, y: 1, w: 10, h: 10});\nconst g = Function("return this")();');
  const catalog = await loadCatalog();
  expect(catalog.ok && catalog.scripts[0].problem).toMatch(new RegExp(`^${ISOLATION_PREFIX.replace(/[.']/g, '.')} line 3: Function`));
  await startRun('bad.js');
  const state = getRunState()!;
  expect(state.message).toContain(ISOLATION_PREFIX);
  expect(state.message).toContain('line 3');
  expect(state.plan?.changes.length ?? 0).toBe(0);
});

test('a runtime escape stops the run with the script line and keeps no plan', async () => {
  device.scripts.set('sneaky.js', [
    '// @change elements',
    'sn.plan.addRect(1, {x: 1, y: 1, w: 10, h: 10});',
    'const k = ["constr", "uctor"].join("");',
    'try { (() => {})[k]("return this")(); } catch (e) { sn.log("caught"); }',
  ].join('\n'));
  await startRun('sneaky.js');
  const state = getRunState()!;
  expect(state.message).toContain(ISOLATION_PREFIX);
  expect(state.message).toContain('line 4');
  expect(state.plan).toBeFalsy();
  expect(state.log.lines.map(l => l.text)).not.toContain('caught');
});

test('E14 values a script passes to sn are read once, so a getter cannot change its answer', async () => {
  device.scripts.set('getter.js', [
    '// @change elements',
    'let reads = 0;',
    'const rect = {x: 1, y: 1, h: 10, get w() { reads++; return reads === 1 ? 10 : 1e9; }};',
    'sn.plan.addRect(1, rect);',
    'const row = {get text() { reads++; return "row"; }};',
    'sn.report.add(row);',
    'sn.log(`reads ${reads}`);',
  ].join('\n'));
  await startRun('getter.js');
  const state = getRunState()!;
  expect(state.log.lines.map(l => l.text)).toContain('reads 2');
  const change = state.plan!.changes[0] as {rect: {w: number}};
  expect(change.rect.w).toBe(10);
});

test('H1 a script is new until it has run in this version; an edit makes it new again', async () => {
  await loadSettings();
  const v1 = 'sn.log("one");';
  device.scripts.set('s.js', v1);
  expect(hasRunBefore('s.js', sha256Hex(v1))).toBe(false);
  await startRun('s.js');
  expect(hasRunBefore('s.js', sha256Hex(v1))).toBe(true);
  expect(JSON.parse(device.settingsText!).seenScripts['s.js']).toBe(sha256Hex(v1).slice(0, 16));
  const v2 = 'sn.log("two");';
  expect(hasRunBefore('s.js', sha256Hex(v2))).toBe(false);
  resetSettingsForTests();
  await loadSettings();
  expect(hasRunBefore('s.js', sha256Hex(v1))).toBe(true);
});

test('Hermes warnings don\'t block: the catalog lists them, the script runs, the log starts with them (design §13)', async () => {
  device.scripts.set('loop.js', 'const fns = [];\nfor (let i = 0; i < 3; i++) {\n  fns.push(() => i);\n}\nsn.log(fns.length);');
  const catalog = await loadCatalog();
  expect(catalog.ok && catalog.scripts[0].warnings.map(w => w.code)).toEqual(['W1']);
  await startRun('loop.js');
  const lines = getRunState()!.log.lines;
  expect(lines[0]).toMatchObject({kind: 'warn'});
  expect(lines[0].text).toMatch(/^line 3: this function uses i, which all passes of the loop on line 2 share/);
  expect(lines[1].kind).toBe('start');
  expect(lines.map(l => l.text)).toContain('3');
});
