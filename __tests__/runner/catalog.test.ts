/**
 * The script list is kept in memory (scriptCatalog.ts): loading it again reads and checks only new or
 * changed files, so coming back to the Scripts tab (Done after a run, closing a script's settings,
 * reopening SuperRunner) doesn't parse every script again. Reload (`fresh`) checks all of them.
 */
import {device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {cachedCatalog, loadCatalog} from '../../src/runner/scriptCatalog';

const ONE = '// @name One\nsn.log(1);\n';
const TWO = '// @name Two\n// @use std\nconst std = sn.use("std");\nsn.log(std.kw.norm(" A "));\n';

async function files(options: {fresh?: boolean} = {}): Promise<string[]> {
  const c = await loadCatalog(options);
  if (!c.ok) {throw new Error(c.message);}
  return c.scripts.map(s => `${s.file} ${s.name}${s.problem ? ` (${s.problem})` : ''}`);
}

beforeEach(async () => {
  device.reset();
  forgetPermissionGrants();
  device.scripts.set('one.js', ONE);
  device.scripts.set('two.js', TWO);
  await loadCatalog({fresh: true});
  device.scriptReads = 0;
});

test('loading again reads no unchanged script, and the list is the same', async () => {
  const before = cachedCatalog();
  expect(await files()).toEqual(['one.js One', 'two.js Two']);
  expect(device.scriptReads).toBe(0);
  expect(cachedCatalog()![1]).toBe(before![1]);
});

test('a changed, a new and a removed script: only the first two are read', async () => {
  device.scripts.set('one.js', ONE.replace('One', 'One, edited'));
  device.scripts.set('three.js', '// @name Three\n');
  device.scripts.delete('two.js');
  expect(await files()).toEqual(['one.js One, edited', 'three.js Three']);
  expect(device.scriptReads).toBe(2);
  device.scripts.set('two.js', TWO);
  expect(await files()).toEqual(['one.js One, edited', 'three.js Three', 'two.js Two']);
  expect(device.scriptReads).toBe(3);
});

test('Reload (fresh) reads every script again', async () => {
  await files({fresh: true});
  expect(device.scriptReads).toBe(2);
});

test('a script that couldn\'t be read is tried again next time', async () => {
  const unreadable = 'Other/x.js';
  device.scripts.set(unreadable, '// @name X\n');
  expect((await files()).find(f => f.startsWith(unreadable))).toMatch(/can't read/);
  const reads = device.scriptReads;
  await files();
  expect(device.scriptReads).toBe(reads + 1);
});

test('a broken script stays marked without being read again', async () => {
  device.scripts.set('broken.js', '// @name Broken\nconst = ;\n');
  expect((await files()).find(f => f.startsWith('broken.js'))).toMatch(/broken\.js Broken \(/);
  const reads = device.scriptReads;
  expect((await files()).find(f => f.startsWith('broken.js'))).toMatch(/broken\.js Broken \(/);
  expect(device.scriptReads).toBe(reads);
});
