/**
 * The script transform and runner: S19 (async/await), S10 (error line), S11 (runaway scripts),
 * plus Cancel. The generated body never contains `async`/`await` (Hermes refuses them, S0 §10).
 */
import {compileErrorOf, executeScript} from '../../src/runner/execute';
import {transformScript} from '../../src/runner/scriptTransform';
import {ScriptClock} from '../../src/runner/scriptClock';

const logs: string[] = [];
const sn = {
  log: (...a: unknown[]) => {
    logs.push(a.map(String).join(' '));
  },
  elements: (p: number) => new Promise(r => setTimeout(() => r([p, p]), 2)),
};

beforeEach(() => {
  logs.length = 0;
});

function stripStrings(code: string): string {
  return code.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""');
}

const RICH = [
  'async function count(p) { const els = await sn.elements(p); return els.length; }',
  'const each = async (p) => (await sn.elements(p)).length * 10;',
  'const anon = async function (a, b) { return (await sn.elements(a)).length + b; };',
  'let total = 0;',
  'for (let p = 0; p < 3; p++) total += await count(p);',
  'const all = await Promise.all([1, 2].map(async p => await each(p)));',
  'try { await Promise.reject(new Error("boom")); } catch (e) { sn.log("caught", e.message); }',
  'try { await Promise.reject(new Error("x")); } catch { sn.log("caught without binding"); }',
  'return [total, all, await anon(2, 1), `t ${await anon(1, 5)}`];',
].join('\n');

describe('S19 async/await in scripts', () => {
  test('runs like native async code', async () => {
    const r = await executeScript(RICH, sn).done;
    expect(r).toMatchObject({ok: true, value: [6, [20, 20], 3, 't 7']});
    expect(logs).toEqual(['caught boom', 'caught without binding']);
  });

  test('the generated body has no async or await left', () => {
    expect(stripStrings(transformScript(RICH))).not.toMatch(/\basync\b|\bawait\b/);
  });

  test('keeps every line where it was', () => {
    const body = transformScript('const a = 1;\nawait sn.log(a);\nfor (;;) { break; }\nreturn a;');
    const lines = body.split('\n');
    expect(lines[0]).toMatch(/^"use strict"; return __co\(function\* \(\) \{$/);
    expect(lines[2]).toContain('(yield sn.log(a))');
    expect(lines[4]).toBe('return a;');
  });

  test.each([
    ['const o = { async m() { await 1; } };', /async methods are not supported/],
    ['const o = { async m() {} };', /async methods are not supported/],
    ['class C { async m() {} }', /classes aren't supported on the Supernote/],
    ['for await (const x of []) {}', /"for await" is not supported/],
    ['async function* g() {}', /async generators are not supported/],
    ['try {} catch ({message}) {}', /destructuring pattern in catch/],
    ['sn.log(1);\nconst a = ;', /^line 2: Unexpected token/],
  ])('refuses %s before running', async (src, message) => {
    const r = await executeScript(src, sn).done;
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.failure.kind).toBe('syntax');
      expect(r.failure.message).toMatch(message);
    }
  });
});

test('S10 a runtime error names the script line', async () => {
  const r = await executeScript('sn.log("1");\nconst a = 1;\nconst b = 2;\nnull.boom;', sn).done;
  expect(r.ok).toBe(false);
  if (!r.ok && r.failure.kind === 'runtime') {expect(r.failure.line).toBe(4);}
  else {throw new Error('expected a runtime failure');}
});

describe('S11 runaway scripts are stopped', () => {
  test.each([
    ['endless await', 'await new Promise(() => {});'],
    ['while (true) at top level', 'let i = 0;\nwhile (true) { i++; }'],
    ['busy loop in a plain function', 'function spin() { for (;;) {} }\nspin();'],
    ['busy loop in an async function', 'async function spin() { while (true) {} }\nawait spin();'],
    ['a catch around the loop', 'function f() { while (true) {} }\ntry { f(); } catch (e) { sn.log("swallowed"); }\nreturn 1;'],
    ['catch without binding around the loop', 'try { while (true) {} } catch { sn.log("swallowed"); }\nreturn 1;'],
    ['single-statement loop body', 'let n = 0;\nwhile (true) n++;'],
  ])('%s', async (_name, src) => {
    const r = await executeScript(src, sn, {budgetMs: 300}).done;
    expect(r).toMatchObject({ok: false, failure: {kind: 'stopped', reason: 'took too long'}});
    expect(logs).not.toContain('swallowed');
  });

  test('endless recursion ends with an error, not a freeze', async () => {
    const r = await executeScript('function r(n) { return r(n + 1) + 1; }\nreturn r(0);', sn, {budgetMs: 300}).done;
    expect(r.ok).toBe(false);
  });

  test('Cancel stops a busy script and hands the thread back meanwhile', async () => {
    const h = executeScript('let n = 0;\nfor (;;) { n++; }', sn, {budgetMs: 10000});
    let timerRan = false;
    setTimeout(() => {
      timerRan = true;
      h.cancel();
    }, 150);
    const r = await h.done;
    expect(timerRan).toBe(true);
    expect(r).toMatchObject({ok: false, failure: {kind: 'stopped', reason: 'cancelled'}});
  });

  test('time spent reading the note does not count against the budget', async () => {
    const clock = new ScriptClock(Date.now, 200);
    const slowSn = {elements: (p: number) => clock.hostCall(() => new Promise(r => setTimeout(() => r([p]), 150)))};
    const r = await executeScript('let n = 0;\nfor (let p = 0; p < 4; p++) n += (await sn.elements(p)).length;\nreturn n;', slowSn, {clock}).done;
    expect(r).toMatchObject({ok: true, value: 4});
    expect(clock.wallMs()).toBeGreaterThan(500);
    expect(clock.scriptMs()).toBeLessThan(200);
  });

  test('waiting on something else does count', async () => {
    const r = await executeScript('await new Promise(r => setTimeout(r, 600));\nreturn 1;', {}, {budgetMs: 200}).done;
    expect(r).toMatchObject({ok: false, failure: {kind: 'stopped', reason: 'took too long'}});
  });

  test('a long but finite loop finishes', async () => {
    const r = await executeScript('let s = 0;\nfor (let i = 0; i < 1000000; i++) s += i % 7;\nreturn s;', sn).done;
    expect(r).toMatchObject({ok: true, value: 2999997});
  });
});

test('globals by standard scoping: a block-local declaration does not unlock the global outside (isolation §13.4)', async () => {
  const r = await executeScript('{ let globalThis = 1; }\nreturn typeof globalThis;', sn).done;
  expect(r.ok).toBe(false);
  if (!r.ok) {expect(r.failure.message).toMatch(/line 2: globalThis can't be used/);}
  const own = await executeScript('{ let globalThis = 1; sn.log(globalThis); }\nreturn 1;', sn).done;
  expect(own.ok).toBe(true);
});

test('the shadow parameters (second barrier) cover every forbidden global that can be a parameter', () => {
  const {FORBIDDEN_IDENTIFIERS, SHADOWED_GLOBALS} = require('../../src/domain/isolationRules') as typeof import('../../src/domain/isolationRules');
  for (const name of Object.keys(FORBIDDEN_IDENTIFIERS).filter(n => n !== 'eval')) {expect(SHADOWED_GLOBALS).toContain(name);}
});

test('a compile error from the engine names the script line, not the wrapper position', () => {
  // The Supernote's answer to `class` on script line 21 (isolation device test, probe 4).
  expect(compileErrorOf('22:49:invalid statement encountered.')).toEqual({message: 'line 21: invalid statement encountered.', line: 21});
  expect(compileErrorOf('Unexpected token')).toEqual({message: 'Unexpected token', line: 0});
});
