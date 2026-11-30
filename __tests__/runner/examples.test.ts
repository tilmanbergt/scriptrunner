/**
 * The bundled examples (docs/dev/history/technical-design-examples-and-parsing.md §5, §8): written to
 * Scripts/Examples and Data/Examples on first start and when the bundle changed (E1–E5), listed and run
 * like any script (E6), and nothing but `Examples/<name>` reachable that way (E7, TS side; the native side
 * is SuperRunnerExamplesTest.kt).
 */
import {DATA_EXAMPLES, device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {getRunState, resetRunForTests, startRun} from '../../src/runner/runController';
import {examplesWrittenFor, loadSettings, resetSettingsForTests} from '../../src/runner/settingsStore';
import {loadPolicy, resetPolicyForTests} from '../../src/runner/policyStore';
import {resetWriteLockForTests} from '../../src/supernote/writeLock';
import {Policy, serializePolicy} from '../../src/domain/policy';
import {loadCatalog} from '../../src/runner/scriptCatalog';
import {examplesStamp, resetExamplesForTests, subscribeExamples, writeExamples, writeExamplesIfDue} from '../../src/runner/examples';
import {EXAMPLES} from '../../src/generated/examples';
import {fallbackName, SCRIPT_FILE} from '../../src/domain/scriptHeader';
import {writeExampleFile} from '../../src/supernote/superRunnerFile';

const ROOT = '/storage/emulated/0';
const MEETING = `${ROOT}/Note/Work/Meeting.note`;
const WRITE = 'plugin.permission.FILE:WRITE';
const OPEN: Policy = {
  read: [{kind: 'all'}],
  change: [{kinds: ['elements', 'keywords'], places: [{kind: 'all'}]}],
  delete: [{kinds: ['keywords'], places: [{kind: 'all'}]}],
  output: [{kind: 'own'}],
};
const exampleWrites = () => device.writes.filter(w => w.startsWith('example:'));

beforeEach(async () => {
  device.reset();
  forgetPermissionGrants();
  resetRunForTests();
  resetWriteLockForTests();
  resetSettingsForTests();
  resetPolicyForTests();
  resetExamplesForTests();
  device.addNote(MEETING, {pages: 2, keywords: [[0, 'gtd']]});
  device.open(MEETING, 0);
  device.policyText = serializePolicy(OPEN);
  await loadPolicy();
  await loadSettings();
});

describe('E7 only Scripts/ and Scripts/Examples/', () => {
  test('script file names', () => {
    for (const ok of ['find-pages.js', 'Examples/find-pages.js', 'count text-boxes_1.js']) {expect(SCRIPT_FILE.test(ok)).toBe(true);}
    for (const no of ['Other/x.js', 'Examples/Sub/x.js', 'examples/x.js', 'Examples/../x.js', '../x.js', 'Examples/.x.js', '/Examples/x.js', 'Examples/x.txt']) {
      expect([no, SCRIPT_FILE.test(no)]).toEqual([no, false]);
    }
    expect(fallbackName('Examples/frame-every-page.js')).toBe('Frame every page');
  });

  test('a run of a script in another folder is refused before anything is read', async () => {
    device.scripts.set('Other/x.js', 'sn.log(1);');
    await startRun('Other/x.js');
    expect(getRunState()!.message).toBe("Other/x.js isn't a script name SuperRunner runs.");
  });

  test('writeExample takes a kind and a plain name, nothing else', async () => {
    await expect(writeExampleFile('script', '../x.js', '')).rejects.toThrow(/not an example SuperRunner writes/);
    await expect(writeExampleFile('data', 'map.js', '')).rejects.toThrow(/not an example SuperRunner writes/);
    await expect(writeExampleFile('logs' as never, 'x.log', '')).rejects.toThrow(/not an example SuperRunner writes/);
    expect(exampleWrites()).toEqual([]);
  });
});

test('E1 first start: every example and the data file are written, and the stamp is kept', async () => {
  let reloads = 0;
  subscribeExamples(() => reloads++);
  const r = await writeExamplesIfDue();
  expect(r).toMatchObject({ok: true, written: EXAMPLES.scripts.length + EXAMPLES.data.length, leftOver: []});
  expect(r!.message).toBe(`${EXAMPLES.scripts.length} example scripts and 1 data file written.`);
  for (const s of EXAMPLES.scripts) {expect(device.scripts.get(`Examples/${s.name}`)).toBe(s.text);}
  expect(device.files.get(`${DATA_EXAMPLES}/keyword-map.txt`)).toBe(EXAMPLES.data[0].text);
  expect(examplesWrittenFor()).toBe(examplesStamp());
  expect(JSON.parse(device.settingsText!).examplesWrittenFor).toBe(examplesStamp());
  expect(reloads).toBe(1);
});

test('E2 the same bundle next start: nothing is written', async () => {
  await writeExamplesIfDue();
  device.writes = [];
  resetSettingsForTests();
  await loadSettings();
  expect(await writeExamplesIfDue()).toBeNull();
  expect(device.writes).toEqual([]);
});

test('E3 another bundle: every example is replaced, the person\'s own scripts are not touched', async () => {
  device.settingsText = JSON.stringify({examplesWrittenFor: '0.1.0 000000000000', budgetMinutes: 7});
  await loadSettings();
  device.scripts.set('Examples/find-pages.js', '// edited by the person');
  device.scripts.set('find-pages.js', '// the person\'s own copy');
  device.files.set(`${DATA_EXAMPLES}/keyword-map.txt`, 'mine => Mine\n');
  const r = await writeExamplesIfDue();
  expect(r!.ok).toBe(true);
  expect(device.scripts.get('Examples/find-pages.js')).toBe(EXAMPLES.scripts.find(s => s.name === 'find-pages.js')!.text);
  expect(device.scripts.get('find-pages.js')).toBe('// the person\'s own copy');
  expect(device.files.get(`${DATA_EXAMPLES}/keyword-map.txt`)).toBe(EXAMPLES.data[0].text);
  expect(device.writes.filter(w => !w.startsWith('example:'))).toEqual(['settings']);
  expect(JSON.parse(device.settingsText!)).toMatchObject({examplesWrittenFor: examplesStamp(), budgetMinutes: 7});
});

test('E4 without FILE:WRITE nothing happens and nothing is stored; the next start with it writes', async () => {
  device.granted[WRITE] = 0;
  forgetPermissionGrants();
  expect(await writeExamplesIfDue()).toBeNull();
  expect(await writeExamples('settings')).toMatchObject({ok: false, written: 0, message: "Examples not written: writing isn't allowed."});
  expect(device.writes).toEqual([]);
  expect(device.requests).toEqual([]);
  expect(examplesWrittenFor()).toBeNull();
  device.granted[WRITE] = 1;
  forgetPermissionGrants();
  expect((await writeExamplesIfDue())!.ok).toBe(true);
});

test('E5 a write failing halfway names the file; the stamp isn\'t stored, so the next start tries again', async () => {
  device.failExample = 'list-text-boxes.js';
  const r = await writeExamplesIfDue();
  expect(r).toMatchObject({ok: false, message: 'Examples not written: Scripts/Examples/list-text-boxes.js: disk full'});
  expect(r!.written).toBe(EXAMPLES.scripts.findIndex(s => s.name === 'list-text-boxes.js'));
  expect(examplesWrittenFor()).toBeNull();
  device.failExample = null;
  expect((await writeExamplesIfDue())!.ok).toBe(true);
});

test('examples the bundle no longer has are left in place and named', async () => {
  device.scripts.set('Examples/old-example.js', '// from an earlier version');
  const r = await writeExamples('settings');
  expect(r.leftOver).toEqual(['Examples/old-example.js']);
  expect(device.scripts.has('Examples/old-example.js')).toBe(true);
});

test('two calls at once write once', async () => {
  const [a, b] = await Promise.all([writeExamples('first start'), writeExamples('settings')]);
  expect(a).toBe(b);
  expect(exampleWrites()).toHaveLength(EXAMPLES.scripts.length + EXAMPLES.data.length);
});

describe('E6 examples are listed and run like any script, apart from the person\'s copy', () => {
  beforeEach(async () => {
    await writeExamplesIfDue();
    device.scripts.set('date-keyword.js', EXAMPLES.scripts.find(s => s.name === 'date-keyword.js')!.text);
  });

  test('the catalog has both, and marks the example', async () => {
    const c = await loadCatalog();
    if (!c.ok) {throw new Error(c.message);}
    const both = c.scripts.filter(s => s.name === 'Date keyword on this page').map(s => [s.file, s.example, s.problem]);
    expect(both).toEqual([['date-keyword.js', false, null], ['Examples/date-keyword.js', true, null]]);
    expect(c.scripts.filter(s => s.example)).toHaveLength(EXAMPLES.scripts.length);
  });

  test('an example runs with its defaults, with its own log and its own remembered settings', async () => {
    await startRun('Examples/date-keyword.js', {input: {values: {date: '2026-11-30', prefix: ''}}});
    expect([getRunState()!.status, getRunState()!.message]).toEqual(['done', null]);
    expect(getRunState()!.plan!.changes).toHaveLength(1);
    expect([...device.logs.keys()][0]).toMatch(/_examples-date-keyword\.log$/);
    await startRun('date-keyword.js', {input: {values: {date: '2026-12-01', prefix: ''}}});
    expect([...device.logs.keys()].filter(k => /_date-keyword\.log$/.test(k))).toHaveLength(1);
    const remembered = JSON.parse(device.settingsText!).lastParams;
    expect(remembered['Examples/date-keyword.js'].values.date).toBe('2026-11-30');
    expect(remembered['date-keyword.js'].values.date).toBe('2026-12-01');
  });

  test('the spelling list default points at the written data file', async () => {
    await startRun('Examples/standardize-keywords.js', {input: {values: {source: 'Note/Work', deep: true, list: 'EXPORT/SuperRunner/Data/Examples/keyword-map.txt', change: false}}});
    expect([getRunState()!.status, getRunState()!.message]).toEqual(['done', null]);
  });
});
