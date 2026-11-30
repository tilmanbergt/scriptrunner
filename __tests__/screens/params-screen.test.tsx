/**
 * The settings panel (design-script-parameters.md §8) rendered against the fake device: fields with
 * their tags, the picker column at the current value, the rights box, Reset, and Run's values.
 */
import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {Text} from 'react-native';
import {device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {loadSettings, markRun, resetSettingsForTests} from '../../src/runner/settingsStore';
import {loadPolicy, resetPolicyForTests} from '../../src/runner/policyStore';
import {serializePolicy} from '../../src/domain/policy';
import {loadCatalog, ScriptEntry} from '../../src/runner/scriptCatalog';
import ParamsScreen from '../../src/screens/ParamsScreen';
import ScriptsScreen from '../../src/screens/ScriptsScreen';
import {RunInput} from '../../src/runner/gates';

jest.mock('@react-native-clipboard/clipboard', () => ({getString: jest.fn(async () => ''), setString: jest.fn()}));
// The e-ink refresh is the device's business; its debounce timer would outlive the test.
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: () => undefined, useEinkRefreshOnLoad: () => undefined}));

const ROOT = '/storage/emulated/0';
const SCRIPT = [
  '// @name Standardize keywords',
  '// @read param:source, param:mapping',
  '// @change keywords in param:source',
  '// @param source folder "Notes to scan" default:current-folder',
  '// @param deep bool "Include subfolders" default:true',
  '// @param mapping file "Mapping table" accept:.csv in:EXPORT/SuperRunner/Data',
  '// @param prefix text "Only keywords starting with" optional',
  'return 1;',
].join('\n');

function texts(root: ReactTestInstance): string[] {
  return root.findAllByType(Text).map(t => [t.props.children].flat(Infinity).filter(x => typeof x === 'string').join('')).filter(Boolean);
}

let current: renderer.ReactTestRenderer | null = null;

/** Lets async loads finish, and gives every measured box a size (the test renderer has no layout). */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise(r => setTimeout(r, 0));
    });
    if (current) {
      const boxes = current.root.findAll(n => typeof n.props.onLayout === 'function');
      await act(async () => {
        boxes.forEach(n => n.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 900, height: 1600}}}));
      });
    }
  }
}

async function entry(): Promise<ScriptEntry> {
  const c = await loadCatalog();
  if (!c.ok) {throw new Error(c.message);}
  return c.scripts.find(s => s.file === 'std.js')!;
}

afterEach(() => {
  act(() => current?.unmount());
  current = null;
});

beforeEach(async () => {
  device.reset();
  forgetPermissionGrants();
  resetSettingsForTests();
  resetPolicyForTests();
  device.addNote(`${ROOT}/Note/Work/Meeting.note`, {pages: 1});
  device.addNote(`${ROOT}/Note/Work/Projects/P.note`, {pages: 1});
  device.files.set(`${ROOT}/EXPORT/SuperRunner/Data/map.csv`, 'a,b');
  device.files.set(`${ROOT}/EXPORT/SuperRunner/Data/notes.txt`, 'x');
  device.open(`${ROOT}/Note/Work/Meeting.note`);
  device.scripts.set('std.js', SCRIPT);
  device.policyText = serializePolicy({
    read: [{kind: 'current'}, {kind: 'folder', path: 'Note/Work'}],
    change: [{kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work'}]}],
    delete: [],
    output: [{kind: 'own'}],
  });
  await loadPolicy();
  await loadSettings();
});

test('the panel shows the fields, tags, picker at the current value and the rights box; Run hands over the values', async () => {
  const script = await entry();
  const runs: RunInput[] = [];
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = current = renderer.create(<ParamsScreen script={script} onBack={() => undefined} onRun={i => runs.push(i)} onClose={() => undefined} onOpenSettings={() => undefined} running={false} />);
  });
  await flush();
  const all = texts(tree.root);
  expect(all).toEqual(expect.arrayContaining(['Run Standardize keywords', 'Defaults', 'Notes to scan', 'READ RIGHTS', 'CHANGE RIGHTS', 'Note/Work', 'folder of the open note', 'Choosing →']));
  // The picker column opened at the folder value: Note/Work with its subfolder.
  expect(all).toEqual(expect.arrayContaining(['Note/Work', 'Projects', 'Choose Note/Work']));
  // The mapping file isn't picked yet: its field names the problem and Run is off.
  expect(all).toContain('Pick a file.');
  const run = tree.root.findAll(n => n.props.accessibilityRole === undefined && n.props.label === 'Run')[0];
  expect(run.props.disabled).toBe(true);

  // Select the file field: the column switches to the file picker in Data, showing only .csv.
  const mapping = tree.root.findAll(n => typeof n.props.onPress === 'function' && texts(n).includes('Nothing picked yet'))[0];
  await act(async () => mapping.props.onPress());
  await flush();
  const now = texts(tree.root);
  expect(now).toEqual(expect.arrayContaining(['map.csv', 'Tap a file to choose it.']));
  expect(now).not.toContain('notes.txt');
  const file = tree.root.findAll(n => typeof n.props.onPress === 'function' && texts(n)[0] === 'map.csv')[0];
  await act(async () => file.props.onPress());
  await flush();
  expect(texts(tree.root)).toEqual(expect.arrayContaining(['map.csv', 'current value', "✓ Within what SuperRunner's Settings allow"]));

  const runNow = tree.root.findAll(n => n.props.label === 'Run')[0];
  expect(runNow.props.disabled).toBe(false);
  await act(async () => runNow.props.onPress());
  expect(runs).toEqual([{values: {source: 'Note/Work', deep: true, mapping: 'EXPORT/SuperRunner/Data/map.csv', prefix: ''}, sha256: script.sha256}]);
});

test('last values fill the form; Reset goes back to the defaults', async () => {
  await markRun('std.js', 'f'.repeat(64), {source: 'Note/Work/Projects', deep: false, mapping: 'EXPORT/SuperRunner/Data/map.csv', prefix: 'p'}, Date.UTC(2026, 10, 29, 15, 2));
  const script = await entry();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = current = renderer.create(<ParamsScreen script={script} onBack={() => undefined} onRun={() => undefined} onClose={() => undefined} onOpenSettings={() => undefined} running={false} />);
  });
  await flush();
  expect(texts(tree.root).some(t => t.startsWith('From your last run · '))).toBe(true);
  expect(texts(tree.root)).toContain('Note/Work/Projects');
  const reset = tree.root.findAll(n => n.props.label === 'Reset to defaults')[0];
  await act(async () => reset.props.onPress());
  await flush();
  expect(texts(tree.root)).toEqual(expect.arrayContaining(['Defaults', 'folder of the open note']));
});

test('Scripts: Run… for a script with settings, and the source wraps instead of cutting lines', async () => {
  device.scripts.set('std.js', SCRIPT + '\n// ' + 'x'.repeat(150));
  const filled: string[] = [];
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = current = renderer.create(<ScriptsScreen onRun={() => undefined} onFill={s => filled.push(s.file)} lastRuns={{}} running={false} onOpenSettings={() => undefined} />);
  });
  await flush();
  const all = texts(tree.root);
  expect(all).toContain('4 settings to fill in');
  expect(all.find(t => t.startsWith('This script'))).toBe('This script reads the folder you pick, the file you pick; changes keywords in the folder you pick.');
  // A long line is wrapped by SuperRunner into one-line rows (files design §6.4): nothing is cut off.
  const rows = tree.root.findAllByType(Text).filter(t => typeof t.props.children === 'string' && /^(\/\/ )?x+$/.test(t.props.children));
  expect(rows.length).toBeGreaterThan(1);
  expect(rows.map(t => t.props.children).join('')).toBe('// ' + 'x'.repeat(150));
  expect(rows.every(t => t.props.numberOfLines === 1)).toBe(true);
  const runDots = tree.root.findAll(n => n.props.label === 'Run…')[0];
  await act(async () => runDots.props.onPress());
  expect(filled).toEqual(['std.js']);
});
