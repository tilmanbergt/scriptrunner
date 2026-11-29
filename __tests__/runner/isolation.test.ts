/**
 * Script isolation (docs/dev/history/design-script-isolation.md §7): escape attempts E1–E16, no false
 * positives F1–F2, the realm self-check (E15, R2). Static refusals come from transformScript (L6a);
 * runtime ones from the hardened realm (L6c) and the runner (L6d).
 */
import {readdirSync, readFileSync} from 'fs';
import {join} from 'path';
import {ISOLATION_PREFIX} from '../../src/domain/isolationRules';
import {executeScript} from '../../src/runner/execute';
import {hardenRealm, IsolationError, realmProbes} from '../../src/runner/realmHardening';
import {ScriptIsolationError, transformScript} from '../../src/runner/scriptTransform';
import {STD} from '../../src/stdlib/std.generated';

function refusal(source: string): ScriptIsolationError {
  try {
    transformScript(source);
  } catch (e) {
    if (e instanceof ScriptIsolationError) {return e;}
    throw e;
  }
  throw new Error(`not refused: ${source}`);
}

const fakeSn = Object.freeze({log: () => undefined});

async function run(source: string) {
  return executeScript(source, fakeSn, {budgetMs: 5000}).done;
}

describe('L6a static check', () => {
  test.each([
    ['E1 Function', 'Function("return this")()', 'Function'],
    ['E2 constructor', '(() => {}).constructor("return this")()', '.constructor'],
    ['E2 computed literal', '(() => {})["constructor"]("return this")()', '.constructor'],
    ['E2 template', '(() => {})[`constructor`]("return this")()', '.constructor'],
    ['E6 globalThis', 'const g = globalThis;', 'globalThis'],
    ['E6 global', 'global.x = 1;', 'global'],
    ['E6 __r', '__r(0);', '__r'],
    ['E6 nativeModuleProxy', 'nativeModuleProxy.x;', 'nativeModuleProxy'],
    ['E6 HermesInternal', 'HermesInternal;', 'HermesInternal'],
    ['E6 typeof', 'typeof self;', 'self'],
    ['E7 eval', 'eval("1");', 'eval'],
    ['E7 indirect eval', '(0, eval)("1");', 'eval'],
    ['E7 eval value', 'const e = eval;', 'eval'],
    ['E13 prepareStackTrace', 'Error.prepareStackTrace = (e, s) => s;', '.prepareStackTrace'],
    ['prototype write', 'Array.prototype.includes = () => true;', '.prototype'],
    ['__proto__', 'const o = {}; o.__proto__ = null;', '.__proto__'],
    ['callee', 'function f() { return arguments.callee; }', '.callee'],
    ['Reflect', 'Reflect.get({}, "a");', 'Reflect'],
    ['own __ name', 'const __co = 1;', '__co'],
  ])('%s is refused as an escape', (_label, source, name) => {
    const e = refusal(source);
    expect(e.escape).toBe(true);
    expect(e.message.startsWith(ISOLATION_PREFIX)).toBe(true);
    expect(e.message).toContain(`line 1: ${name}`);
  });

  test.each([
    ['E8 global write', 'Promise = null;', 'Promise = …'],
    ['E8 JSON write', 'JSON = {};', 'JSON = …'],
    ['global update', 'NaN++;', 'NaN = …'],
    ['E12 import()', 'import("x");', 'import('],
    ['with', 'with ({}) {}', 'with'],
    ['debugger', 'debugger;', 'debugger'],
    ['fetch', 'fetch("https://example.org");', 'fetch'],
  ])('%s is refused as a mistake', (_label, source, text) => {
    const e = refusal(source);
    expect(e.escape).toBe(false);
    expect(e.message.startsWith(ISOLATION_PREFIX)).toBe(false);
    expect(e.message).toContain(text);
  });

  test('names the line of the first finding', () => {
    expect(refusal('const a = 1;\n\nconst b = globalThis;\neval("x");').line).toBe(3);
  });

  test('E12 require: refused, as it was shadowed before', () => {
    expect(refusal('const fs = require("fs");').message).toContain('require');
  });

  test('a declared name of the same spelling is allowed (runtime barriers cover the rest)', () => {
    expect(() => transformScript('const self = {a: 1}; sn.log(self.a);')).not.toThrow();
    expect(() => transformScript('function f(window) { return window; } f(1);')).not.toThrow();
  });

  test('F2 ordinary code passes', () => {
    const source = [
      'const Counter = n => ({n, get double() { return this.n * 2; }});',
      'const {a, ...rest} = {a: 1, b: 2};',
      'const [x = 1, ...ys] = [undefined, 2, 3];',
      'function* gen() { yield 1; }',
      'const m = new Map([[1, 2]]); const s = new Set([1]);',
      'const keys = Object.keys({p: 1}); const parsed = JSON.parse("[1]"); const arr = Array.from(s);',
      'const obj = {constructor: 1, prototype: 2};',
      'let count = 0; count++;',
      'try { throw new Error("x"); } catch (e) { sn.log(e.message); }',
      'const total = await Promise.all([1, 2].map(async v => v * 2));',
      'sn.log(Counter(2).double, a, rest, x, ys, [...gen()], m.size, keys, parsed, arr, obj, count, total);',
    ].join('\n');
    expect(() => transformScript(source)).not.toThrow();
  });

  test('F1 every example script and std pass', () => {
    const dir = join(__dirname, '..', '..', 'examples', 'scripts');
    for (const file of readdirSync(dir).filter(f => f.endsWith('.js'))) {
      expect(() => transformScript(readFileSync(join(dir, file), 'utf8'))).not.toThrow();
    }
    expect(() => transformScript(STD.source)).not.toThrow();
  });
});

describe('L6b strict mode', () => {
  test('classes are refused with the line (Hermes refuses them at run time)', () => {
    expect(() => transformScript('const a = 1;\nclass A {}')).toThrow(/line 2: classes aren't supported on the Supernote/);
    expect(() => transformScript('const B = class {};')).toThrow(/classes aren't supported/);
  });

  test('E5 a plain call has no this', async () => {
    const out = await run('function f() { return this; } return typeof f();');
    expect(out).toMatchObject({ok: true, value: 'undefined'});
  });
});

describe('L6c hardened realm', () => {
  const k = 'const k = "constr" + "uctor";\n';
  const escape = (out: Awaited<ReturnType<typeof run>>) => {
    expect(out.ok).toBe(false);
    if (out.ok) {return;}
    expect(out.failure.kind).toBe('runtime');
    expect(out.failure.kind === 'runtime' && out.failure.message.startsWith(ISOLATION_PREFIX)).toBe(true);
  };

  test('E3 a computed constructor builds no code', async () => {
    escape(await run(`${k}return (() => {})[k]("return this")();`));
  });

  test('E4 nor through a generator function', async () => {
    escape(await run(`${k}return (function* () {})[k]("return this")();`));
  });

  test('E10 nor through the prototype chain of a value sn returned', async () => {
    escape(await run(`${k}const o = Object.getPrototypeOf(sn.log)[k];\nreturn o("return this")();`));
  });

  test('E16 nor through a name built from pieces', async () => {
    escape(await run('const n = ["constr", "uctor"].join("");\nconst t = {f() {}};\nreturn t.f[n]("return 1")();'));
  });

  test('the escape names the script line', async () => {
    const out = await run(`${k}\nreturn (() => {})[k]("x");`);
    expect(!out.ok && out.failure.kind === 'runtime' && out.failure.line).toBe(3);
  });

  test("a script's catch can't swallow the refusal", async () => {
    escape(await run(`${k}try { (() => {})[k]("x"); } catch (e) { return "caught"; }\nreturn "after";`));
  });

  test('E8/E9 built-ins are frozen', async () => {
    const out = await run('const p = Object.getPrototypeOf([]);\ntry { p.includes = () => true; } catch (e) { return [e instanceof TypeError, [1].includes(2)]; }\nreturn "changed";');
    expect(out).toMatchObject({ok: true, value: [true, false]});
    const json = await run('try { Object.assign(JSON, {parse: () => 1}); } catch (e) { return e instanceof TypeError; }\nreturn false;');
    expect(json).toMatchObject({ok: true, value: true});
  });

  test('E11 a thenable returned to the runner reaches nothing', async () => {
    const out = await run(`${k}let seen = null;\nreturn {then(resolve) { try { resolve[k]("return this"); seen = "escaped"; } catch (e) { seen = "refused"; } resolve(seen); }};`);
    expect(out.ok).toBe(false);
  });

  test('overriding inherited methods on own objects still works', async () => {
    const ok = await run('const o = {};\no.toString = () => "mine";\nconst e = new Error("x");\ne.message = "y";\nreturn [String(o), e.message];');
    expect(ok).toMatchObject({ok: true, value: ['mine', 'y']});
  });

  test('E15 the self-check passes after hardening and twice changes nothing (R2)', () => {
    expect(hardenRealm()).toEqual({ok: true});
    expect(hardenRealm()).toEqual({ok: true});
    expect(realmProbes()).toEqual([]);
  });

  test('SuperRunner code can still read constructors and classes', () => {
    hardenRealm();
    class B extends Error {}
    expect(new B('x')).toBeInstanceOf(Error);
    expect(({}).constructor).toBe(Object);
    expect(() => (function () {}).constructor('return 1')).toThrow(IsolationError);
  });
});

describe('L6a assignment targets', () => {
  test.each([
    ['x.constructor = …', 'const o = {}; o.constructor = 1;'],
    ['[x.prototype] = …', 'const o = {}; [o.prototype] = [1];'],
    ['({a: x.__proto__} = …)', 'const o = {}; ({a: o.__proto__} = {a: null});'],
  ])('%s is refused', (_label, source) => {
    expect(refusal(source).escape).toBe(true);
  });
});
