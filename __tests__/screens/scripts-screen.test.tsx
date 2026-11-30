/**
 * The Scripts tab with two tabs (technical-design-examples-and-parsing.md §7): the person's scripts and
 * the bundled examples apart, the examples tab first only while there are no own scripts, the hint on an
 * example, and "new" only on an example that differs from the bundled one.
 */
import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {Text} from 'react-native';
import {device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {loadSettings, resetSettingsForTests} from '../../src/runner/settingsStore';
import {loadPolicy, resetPolicyForTests} from '../../src/runner/policyStore';
import {resetExamplesForTests, writeExamples} from '../../src/runner/examples';
import ScriptsScreen, {resetShownGroupForTests} from '../../src/screens/ScriptsScreen';
import SettingsScreen from '../../src/screens/SettingsScreen';
import {EXAMPLES} from '../../src/generated/examples';
import {Policy, serializePolicy} from '../../src/domain/policy';

jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: () => undefined, useEinkRefreshOnLoad: () => undefined}));

const ROOT = '/storage/emulated/0';
const OPEN: Policy = {
  read: [{kind: 'all'}],
  change: [{kinds: ['elements', 'keywords'], places: [{kind: 'all'}]}],
  delete: [{kinds: ['keywords'], places: [{kind: 'all'}]}],
  output: [{kind: 'own'}],
};
let current: renderer.ReactTestRenderer | null = null;

function texts(root: ReactTestInstance): string[] {
  return root.findAllByType(Text).map(t => [t.props.children].flat(Infinity).filter(x => typeof x === 'string').join('')).filter(Boolean);
}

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

async function show(): Promise<renderer.ReactTestRenderer> {
  await act(async () => {
    current = renderer.create(<ScriptsScreen onRun={() => undefined} onFill={() => undefined} lastRuns={{}} running={false} onOpenSettings={() => undefined} />);
  });
  await flush();
  return current!;
}

async function tap(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const tab = tree.root.findAll(n => n.props.accessibilityRole === 'tab' && texts(n).join('').startsWith(label))[0];
  await act(async () => tab.props.onPress());
  await flush();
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
  resetExamplesForTests();
  resetShownGroupForTests();
  device.addNote(`${ROOT}/Note/Work/Meeting.note`, {pages: 1, keywords: []});
  device.open(`${ROOT}/Note/Work/Meeting.note`, 0);
  device.policyText = serializePolicy(OPEN);
  await loadPolicy();
  await loadSettings();
  await writeExamples('first start');
});

test('only examples: the Examples tab shows first, with its folder; My scripts says where the examples are', async () => {
  const tree = await show();
  const all = texts(tree.root);
  expect(all).toContain(`My scripts 0`);
  expect(all).toContain(`Examples ${EXAMPLES.scripts.length}`);
  expect(all).toContain(`EXPORT/SuperRunner/Scripts/Examples · ${EXAMPLES.scripts.length} scripts`);
  expect(all).toContain('Add a keyword to many notes');
  await tap(tree, 'My scripts');
  expect(texts(tree.root)).toContain(
    'The examples are in the Examples tab. Your own scripts go into EXPORT/SuperRunner/Scripts (or copy an example there); then tap Reload.',
  );
});

test('own scripts: My scripts shows first, examples apart; a copy and its example are in different tabs', async () => {
  device.scripts.set('date-keyword.js', EXAMPLES.scripts.find(s => s.name === 'date-keyword.js')!.text);
  const tree = await show();
  let all = texts(tree.root);
  expect(all).toContain('My scripts 1');
  expect(all).toContain('EXPORT/SuperRunner/Scripts · 1 script');
  expect(all.filter(t => t === 'Date keyword on this page')).toHaveLength(2); // the row and the details title
  expect(all).toContain('new');
  await tap(tree, 'Examples');
  all = texts(tree.root);
  expect(all).toContain(`EXPORT/SuperRunner/Scripts/Examples · ${EXAMPLES.scripts.length} scripts`);
  expect(all).not.toContain('new');
});

test('the tab chosen stays when the screen is shown again (Done after a run)', async () => {
  device.scripts.set('mine.js', '// @name Mine\n');
  let tree = await show();
  await tap(tree, 'Examples');
  act(() => tree.unmount());
  tree = await show();
  expect(texts(tree.root)).toContain(`EXPORT/SuperRunner/Scripts/Examples · ${EXAMPLES.scripts.length} scripts`);
});

test('an example shows the copy hint; edited on a computer, it says so and is "new"', async () => {
  const name = EXAMPLES.scripts[0].name;
  let tree = await show();
  expect(texts(tree.root).find(t => t.startsWith('Example: replaced when SuperRunner is updated.'))).toBeTruthy();
  act(() => tree.unmount());
  device.scripts.set(`Examples/${name}`, `${EXAMPLES.scripts[0].text}// my edit\n`);
  tree = await show();
  const all = texts(tree.root);
  expect(all.find(t => t.startsWith('Example, changed since SuperRunner wrote it'))).toBeTruthy();
  expect(all).toContain('new');
});

test('Settings → Write examples again puts a deleted example back and says what it wrote', async () => {
  device.scripts.delete('Examples/mark-pages.js');
  await act(async () => {
    current = renderer.create(<SettingsScreen />);
  });
  await flush();
  const write = current!.root.findAll(n => n.props.label === 'Write')[0];
  await act(async () => write.props.onPress());
  await flush();
  expect(texts(current!.root)).toContain(`${EXAMPLES.scripts.length} example scripts and 1 data file written.`);
  expect(device.scripts.has('Examples/mark-pages.js')).toBe(true);
});
