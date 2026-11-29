/**
 * The AI skill stays true to the code (docs/dev/history/design-ai-skill.md §6, tests 2-5; test 1 is
 * `gen-skill --check` in npm run check).
 */
import fs from 'fs';
import path from 'path';
import {device} from '../../test-helpers/fakeDevice';
import {forgetPermissionGrants} from '../../src/supernote/pluginPermissions';
import {getRunState, resetRunForTests, startRun} from '../../src/runner/runController';
import {resetSettingsForTests} from '../../src/runner/settingsStore';
import {resetPolicyForTests} from '../../src/runner/policyStore';
import {resetWriteLockForTests} from '../../src/supernote/writeLock';
import {NOTE_API, SN_API} from '../../src/domain/snApiDocs';
import {SN_VERSION} from '../../src/runner/snApi';
import {STD} from '../../src/stdlib/std.generated';
import {CHANGE_KINDS, DELETE_KINDS, LATER_CHANGE_KINDS, LATER_DELETE_KINDS} from '../../src/domain/rights';
import {STORAGE_ROOTS} from '../../src/domain/limits';
import {transformScript} from '../../src/runner/scriptTransform';

const SKILL = path.join(__dirname, '../../skills/superrunner-scripting');
const read = (f: string) => fs.readFileSync(path.join(SKILL, f), 'utf8');
const NOTE = '/storage/emulated/0/Note/Work/Meeting.note';

beforeEach(() => {
  device.reset();
  forgetPermissionGrants();
  resetRunForTests();
  resetWriteLockForTests();
  resetSettingsForTests();
  resetPolicyForTests();
  device.addNote(NOTE, {pages: 2});
  device.open(NOTE, 0);
});

/** Member paths of an object, one level into plain objects ("plan.addKeyword"). */
const KEYS_OF = `const keysOf = o => Object.keys(o).flatMap(k => (o[k] && typeof o[k] === 'object' && !(o[k] instanceof Date) && Object.keys(o[k]).length && typeof o[k] !== 'function' ? Object.keys(o[k]).map(j => k + '.' + j) : [k]));`;

test('2 api.md names every member of sn and of a note handle, and nothing more', async () => {
  device.scripts.set('keys.js', `${KEYS_OF}\nreturn [keysOf(sn), keysOf(sn.note())];`);
  await startRun('keys.js');
  const line = getRunState()!.log.lines.find(l => l.kind === 'info' && l.text.startsWith('result: '))!;
  const [snKeys, noteKeys] = JSON.parse(line.text.slice('result: '.length)) as [string[], string[]];
  expect(SN_API.map(e => e.key).sort()).toEqual([...snKeys].sort());
  expect(NOTE_API.map(e => e.key).sort()).toEqual([...noteKeys].sort());
  const md = read('references/api.md');
  for (const e of [...SN_API, ...NOTE_API]) {expect(md).toContain(`\`${e.signature}\``);}
});

test('3 the skill is stamped with the code\'s sn and std versions', () => {
  const stamp = `script API sn.version ${SN_VERSION} · std ${STD.version}`;
  expect(read('SKILL.md')).toContain(stamp);
  expect(read('references/api.md')).toContain(stamp);
  expect(read('references/std.md')).toContain(`std ${STD.version}`);
});

test('4 every example in the skill passes validate.js and the real transform', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const {validate} = require(path.join(SKILL, 'scripts/validate.js')) as {validate: (s: string) => {errors: string[]}};
  const examples = fs.readdirSync(path.join(SKILL, 'examples'));
  expect(examples.length).toBeGreaterThan(5);
  for (const f of examples) {
    const source = read(`examples/${f}`);
    expect([f, validate(source).errors]).toEqual([f, []]);
    expect(() => transformScript(source)).not.toThrow();
    expect(source).toBe(fs.readFileSync(path.join(__dirname, '../../examples/scripts', f), 'utf8').replace(/\r\n/g, '\n'));
  }
  expect(validate('// @change rect\nsn.plan.addRect(0, {x:0,y:0,w:1,h:1});').errors.length).toBeGreaterThan(0);
  expect(validate('for (let p = 0; p < sn.note().pageCount; p++) {}').errors[0]).toMatch(/pages count from 1/);
  expect(validate('await fetch("x")').errors[0]).toMatch(/fetch can't be used in scripts/);
  expect(validate('sn.log("the global self");').errors).toEqual([]);
  expect(validate('const k = "constr" + "uctor";\nFunction("return this")();').errors[0]).toMatch(/^This script tries to get around SuperRunner's checks\. line 2: Function/);
  expect(validate('(() => {})["constructor"]("x");').errors[0]).toMatch(/\.constructor can't be used/);
  expect(validate('__r(1);').errors[0]).toMatch(/__r can't be used/);
  expect(validate('sn.plan.addTitle(1)').errors[0]).toMatch(/doesn't exist/);
});

test('5 header-and-rights.md names every place, kind, root and later kind', () => {
  const md = read('references/header-and-rights.md');
  for (const k of [...CHANGE_KINDS, ...DELETE_KINDS, ...LATER_CHANGE_KINDS, ...LATER_DELETE_KINDS]) {expect(md).toContain(`\`${k}\``);}
  for (const r of STORAGE_ROOTS) {expect(md).toContain(`\`${r}\``);}
  for (const p of ['`current`', '`all`', '`folder:<path>`']) {expect(md).toContain(p);}
  const later = md.split('\n').find(l => l.startsWith('| `@delete`'))!;
  for (const k of LATER_DELETE_KINDS) {expect(later.split('|')[3]).toContain(k);}
});
