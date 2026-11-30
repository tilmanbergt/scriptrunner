/**
 * The Data and Outputs tabs (docs/dev/history/technical-design-files-on-device.md §6): F6 the lists, F7 the
 * text shown as plain lines whatever the extension, F9 the selected file from Last run, F11 the permission.
 */
import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {Text} from 'react-native';
import {DATA_ROOT, device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {loadSettings, resetSettingsForTests} from '../../src/runner/settingsStore';
import {loadPolicy, resetPolicyForTests} from '../../src/runner/policyStore';
import {resetRunForTests, startRun} from '../../src/runner/runController';
import OwnFilesScreen from '../../src/screens/OwnFilesScreen';

jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: () => undefined, useEinkRefreshOnLoad: () => undefined}));

const ROOT = '/storage/emulated/0';
const READ = 'plugin.permission.FILE:READ';
let current: renderer.ReactTestRenderer | null = null;

function texts(root: ReactTestInstance): string[] {
  return root.findAllByType(Text).map(t => [t.props.children].flat(Infinity).filter(x => typeof x === 'string' || typeof x === 'number').join('')).filter(Boolean);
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

async function show(area: 'data' | 'outputs', focus?: string): Promise<renderer.ReactTestRenderer> {
  await act(async () => {
    current = renderer.create(<OwnFilesScreen area={area} focus={focus} />);
  });
  await flush();
  return current!;
}

async function tapRow(tree: renderer.ReactTestRenderer, name: string): Promise<void> {
  const row = tree.root.findAll(n => typeof n.props.onPress === 'function' && texts(n)[0] === name)[0];
  await act(async () => row.props.onPress());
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
  resetRunForTests();
  device.addNote(`${ROOT}/Note/Work/Meeting.note`, {pages: 1, keywords: []});
  device.open(`${ROOT}/Note/Work/Meeting.note`, 0);
  await loadPolicy();
  await loadSettings();
});

test('F6 Data: the person\'s files by name, the examples last; F7 the first file\'s lines as written', async () => {
  device.files.set(`${DATA_ROOT}/map.csv.txt`, 'from,to\ngtd,GTD\n');
  device.files.set(`${DATA_ROOT}/Examples/keyword-map.txt`, '# spellings\ngtd => GTD\n');
  device.files.set(`${DATA_ROOT}/.hidden.txt`, 'x');
  const tree = await show('data');
  const all = texts(tree.root);
  expect(all).toEqual(expect.arrayContaining(['map.csv.txt', 'Examples', 'keyword-map.txt', 'from,to', 'gtd,GTD']));
  expect(all.indexOf('map.csv.txt')).toBeLessThan(all.indexOf('keyword-map.txt'));
  expect(all.some(t => t.includes('.hidden'))).toBe(false);
});

test('F7 Markdown and HTML are shown as their lines; binary and empty files say so', async () => {
  device.outputs.set('r/report.md', '# Title\n\n- a');
  device.outputTimes.set('r/report.md', 3);
  device.outputs.set('r/page.html', '<h1>Hi</h1>');
  device.outputTimes.set('r/page.html', 2);
  device.outputs.set('r/blob.bin', 'ab\u0000cd');
  device.outputTimes.set('r/blob.bin', 1);
  device.outputs.set('r/empty.txt', '');
  device.outputTimes.set('r/empty.txt', 0);
  const tree = await show('outputs');
  expect(texts(tree.root)).toEqual(expect.arrayContaining(['# Title', '- a']));
  await tapRow(tree, 'page.html');
  expect(texts(tree.root)).toContain('<h1>Hi</h1>');
  await tapRow(tree, 'blob.bin');
  expect(texts(tree.root)).toContain("This file isn't text and can't be shown here.");
  await tapRow(tree, 'empty.txt');
  expect(texts(tree.root)).toContain('Empty file.');
});

test('F6 Outputs: newest first, the last run\'s files tagged NEW; F9 a file from Last run is selected', async () => {
  device.outputs.set('old/a.txt', 'old');
  device.outputTimes.set('old/a.txt', 1);
  device.scripts.set('report.js', 'sn.out.write("report.txt", "fresh line");');
  await startRun('report.js');
  const tree = await show('outputs', 'old/a.txt');
  const all = texts(tree.root);
  expect(all.indexOf('report.txt')).toBeLessThan(all.indexOf('a.txt'));
  expect(all).toContain('NEW');
  expect(all).toContain('old');
  expect(all).not.toContain('fresh line');
});

test('F11 reading not allowed: the Allow line, no file read', async () => {
  device.granted[READ] = 0;
  device.answers[READ] = 0;
  forgetPermissionGrants();
  const tree = await show('data');
  expect(texts(tree.root)).toContain("Reading isn't allowed.");
  expect(device.ownReads).toBe(0);
});
