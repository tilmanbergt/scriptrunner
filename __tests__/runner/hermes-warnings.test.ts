/**
 * Hermes scoping warnings W1–W4 (runner/hermesWarnings.ts, design-script-isolation.md §13.3, §13.6).
 */
import {readdirSync, readFileSync} from 'fs';
import {join} from 'path';
import {scriptWarnings} from '../../src/runner/hermesWarnings';
import {STD} from '../../src/stdlib/std.generated';

const codes = (source: string) => scriptWarnings(source).map(w => `${w.code}@${w.line}`);
const messages = (source: string) => scriptWarnings(source).map(w => w.message);

describe('W1 functions created in a loop that use its let/const', () => {
  test('a closure over the loop variable warns, naming the loop', () => {
    expect(messages('const fns = [];\nfor (let i = 0; i < 3; i++) {\n  fns.push(() => i);\n}')).toEqual([
      'line 3: this function uses i, which all passes of the loop on line 2 share on the Supernote. If it runs after its pass (later, or after an await), it sees the value of the last pass.',
    ]);
  });
  test('a .then callback over the for…of variable warns', () => {
    expect(codes('const jobs = [];\nfor (const note of notes) {\n  jobs.push(note.keywords().then(k => use(note, k)));\n}')).toEqual(['W1@3']);
  });
  test('a let declared in the loop body and used by a function created there warns', () => {
    expect(codes('while (more()) {\n  const item = next();\n  later(() => item);\n}')).toEqual(['W1@3']);
  });
  test('no warning: a callback passed straight to an array method that runs it at once (§13.11)', () => {
    expect(codes([
      'for (const kw of keywords) {',
      '  if (PATTERNS.some(p => p.test(kw.text))) count++;',
      '  const hits = items.filter(function (x) { return x === kw; }).map(x => x + kw.text);',
      '  list.sort((a, b) => a.page - b.page || kw.page);',
      '  pages["every"](q => q > kw.page);',
      '}',
    ].join('\n'))).toEqual([]);
  });
  test('still warns: an async callback, which can continue after the loop moved on', () => {
    expect(codes('for (const note of notes) {\n  await Promise.all(items.map(async x => { await x; return note; }));\n}')).toEqual(['W1@2']);
  });
  test('still warns: a function created inside such a callback and kept for later', () => {
    expect(codes('for (let i = 0; i < 3; i++) {\n  fns.push(...[1].map(x => () => i));\n}')).toEqual(['W1@2']);
  });
  test('still warns: other methods (then, push, a method of your own)', () => {
    expect(codes('for (const n of notes) {\n  p.then(() => n);\n  later.add(() => n);\n}')).toEqual(['W1@2', 'W1@3']);
  });
  test('one warning per function and variable', () => {
    expect(codes('for (let i = 0; i < 3; i++) {\n  f(() => i + i + i);\n}')).toEqual(['W1@2']);
  });
  test('no warning: a function created before the loop, own parameters, plain loops with await', () => {
    expect(codes('const show = v => sn.log(v);\nfor (let i = 0; i < 3; i++) show(i);\nfor (const n of notes) { const k = await n.keywords(); sn.log(k.length); }\nnotes.map(async note => note.name);')).toEqual([]);
  });
});

describe('W2 a name declared again in the same function', () => {
  test('an inner const under an outer const warns with both lines', () => {
    expect(messages('const page = 1;\nif (x) {\n  const page = 5;\n}')).toEqual([
      'line 3: page is declared again here (first on line 1); on the Supernote both are the same variable, so this one overwrites the other.',
    ]);
  });
  test('a let equal to a parameter warns; a loop variable equal to an outer one warns', () => {
    expect(codes('function f(a) {\n  { let a = 2; }\n}\nlet i = 0;\nfor (let i = 0; i < 2; i++) {}')).toEqual(['W2@2', 'W2@5']);
  });
  test('no warning: sibling blocks, other functions', () => {
    expect(codes('{ const a = 1; }\n{ const a = 2; }\nconst b = 1;\nfunction g() { const b = 2; return b; }')).toEqual([]);
  });
});

describe('W3 assigning to a const', () => {
  test('assignment and ++ warn; a let does not', () => {
    expect(codes('const c = 1;\nc = 2;\nc++;\nlet d = 1;\nd = 2;')).toEqual(['W3@2', 'W3@3']);
  });
});

describe('W4 used before its declaration', () => {
  test('in the same function warns', () => {
    expect(messages('sn.log(total);\nlet total = 1;')).toEqual(['line 1: total is used before it is declared on line 2; on the Supernote it is undefined here.']);
  });
  test('inside a function created before the declaration does not', () => {
    expect(codes('const show = () => total;\nlet total = 1;\nshow();')).toEqual([]);
  });
});

test('no warnings for the example scripts and std (H-R4)', () => {
  const dir = join(__dirname, '..', '..', 'examples', 'scripts');
  const found: string[] = [];
  for (const file of readdirSync(dir).filter(f => f.endsWith('.js'))) {
    for (const w of scriptWarnings(readFileSync(join(dir, file), 'utf8'))) {found.push(`${file} ${w.message}`);}
  }
  for (const w of scriptWarnings(STD.source)) {found.push(`std ${w.message}`);}
  expect(found).toEqual([]);
});

test('a script that does not parse has no warnings (the transform reports it)', () => {
  expect(scriptWarnings('const = ;')).toEqual([]);
});

test('probe 6 has exactly the four warnings the device test expects', () => {
  const source = readFileSync(join(__dirname, '..', '..', 'docs', 'dev', 'escape-probes', 'probe-6-warnings.js'), 'utf8');
  expect(scriptWarnings(source).map(w => `${w.code}@${w.line}`)).toEqual(['W1@7', 'W2@11', 'W3@14', 'W4@16']);
});
