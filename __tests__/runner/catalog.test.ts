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

describe('.js.txt scripts (files design §4, F2–F4)', () => {
  test('F2 a .js.txt script is listed under its name; a .js of the same name is listed too', async () => {
    device.scripts.set('find.js.txt', '// @name Find\nsn.log(1);\n');
    device.scripts.set('find.js', '// @name Find (js)\nsn.log(1);\n');
    expect(await files()).toEqual(['find.js Find (js)', 'find.js.txt Find', 'one.js One', 'two.js Two']);
  });

  test('F3 a byte-order mark and CRLF line ends: the header still reads, the line numbers stay right', async () => {
    device.scripts.set('bom.js.txt', '﻿// @name With BOM\r\n// @desc From the editor\r\nsn.log(1);\r\nfoo(;\r\n');
    const c = await loadCatalog();
    if (!c.ok) {throw new Error(c.message);}
    const s = c.scripts.find(x => x.file === 'bom.js.txt')!;
    expect(s.name).toBe('With BOM');
    expect(s.desc).toBe('From the editor');
    expect(s.problem).toMatch(/line 4/);
  });

  test('F4 the same script saved again with other line ends counts as changed', async () => {
    device.scripts.set('ed.js.txt', '// @name Ed\nsn.log(1);\n');
    const first = (await loadCatalog());
    const before = first.ok ? first.scripts.find(s => s.file === 'ed.js.txt')!.sha256 : null;
    device.scripts.set('ed.js.txt', '// @name Ed\r\nsn.log(1);\r\n');
    const second = await loadCatalog();
    const after = second.ok ? second.scripts.find(s => s.file === 'ed.js.txt')!.sha256 : null;
    expect(after).not.toBe(before);
  });
});
