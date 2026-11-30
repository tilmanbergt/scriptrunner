/**
 * What the Supernote's script engine accepts (design-script-isolation.md §11, §13). Scripts are compiled
 * on the device by Hermes' runtime compiler. The device check of 2026-11-29 showed what it refuses:
 * `class` (and acorn can't parse the regex flag v). SuperRunner refuses those before a run, with the line
 * and what to write instead, instead of the device's "invalid statement encountered". Everything else
 * compiles; `let`/`const` behave like `var`, which SuperRunner warns about (runner/hermesWarnings.ts).
 *
 * ENGINE_FEATURES is the list Settings → Check the script engine tries on the device, so the rules can be
 * checked against the engine a device really has (it changes with the plugin host). Pure.
 */

/** Why a construct is refused, and what to write instead. */
export const ENGINE_SYNTAX_MESSAGES = {
  class: "classes aren't supported on the Supernote; use functions and plain objects instead",
  regexFlag: (flag: string) => `the regular expression flag ${flag} isn't supported on the Supernote`,
} as const;

/** Regular expression flags SuperRunner refuses (v: sets; acorn at ES2022 can't parse it either). */
export const UNSUPPORTED_REGEX_FLAGS = ['v'] as const;

export interface EngineFeature {
  id: string;
  label: string;
  /** 'compile': the source only has to compile. 'run': it runs and must return `expect`. */
  kind: 'compile' | 'run';
  source: string;
  expect?: string;
  /** SuperRunner refuses it before a run (ENGINE_SYNTAX_MESSAGES). */
  refused?: boolean;
  /**
   * A known Hermes difference: `expect` is the standard result, and the device is expected to differ.
   * SuperRunner warns about it (design §13); a device that gives the standard result makes the warning
   * unnecessary there.
   */
  known?: string;
}

/** What Settings → Check the script engine tries. Compile checks never run their code. */
export const ENGINE_FEATURES: readonly EngineFeature[] = [
  // Refused by SuperRunner because the device refuses it; the check shows whether a device still does.
  {id: 'class', label: 'class', kind: 'compile', source: 'class A {}', refused: true},
  // Newer syntax the device took on 2026-11-29 (design §13): checked by what it does, not only that it compiles.
  {id: 'exponent', label: '** operator', kind: 'run', source: 'var a = 2; a **= 2; return String(2 ** 3) + "," + a;', expect: '8,4'},
  {id: 'logical-assign', label: '??= ||= &&=', kind: 'run', source: 'var a = null, b = 0, c = 1; a ??= 1; b ||= 2; c &&= 3; return [a, b, c].join(",");', expect: '1,2,3'},
  {id: 'numeric-separator', label: 'numeric separator 1_000', kind: 'run', source: 'return String(1_000 === 1000);', expect: 'true'},
  {id: 'named-group', label: 'regex named group', kind: 'run', source: 'var m = "2026-11".match(/(?<y>\\d+)-(\\d+)/); return m.groups.y + "," + m[2];', expect: '2026,11'},
  {id: 'regex-d', label: 'regex flag d', kind: 'run', source: 'return String(/b/d.exec("ab").indices[0][0]);', expect: '1'},
  // Rewritten by SuperRunner (async/await → generators); the check shows the engine's own answer.
  {id: 'async', label: 'async function (rewritten)', kind: 'compile', source: 'async function f() {}'},
  // Allowed: ES6 syntax Hermes' page doesn't list, and later syntax it does list.
  {id: 'let-const', label: 'let and const', kind: 'compile', source: 'let a = 1; const b = 2;'},
  {id: 'method', label: 'object method shorthand', kind: 'compile', source: 'var o = { m() { return 1; } };'},
  {id: 'getter', label: 'getter', kind: 'compile', source: 'var o = { get a() { return 1; } };'},
  {id: 'default-param', label: 'default parameter', kind: 'compile', source: 'function f(a = 1) { return a; }'},
  {id: 'rest-param', label: 'rest parameter', kind: 'compile', source: 'function f(...a) { return a; }'},
  {id: 'computed-key', label: 'computed property key', kind: 'compile', source: 'var k = "a"; var o = { [k]: 1 };'},
  {id: 'tagged-template', label: 'tagged template', kind: 'compile', source: 'var s = String.raw`a${1}`;'},
  {id: 'trailing-comma', label: 'trailing comma in parameters', kind: 'compile', source: 'function f(a, b,) {} f(1, 2,);'},
  {id: 'spread-call', label: 'spread in a call', kind: 'compile', source: 'var m = Math.max(...[1, 2]);'},
  {id: 'object-spread', label: 'object spread and rest', kind: 'compile', source: 'var { a, ...r } = { a: 1, b: 2 }; var o = { ...r };'},
  {id: 'optional', label: '?. and ??', kind: 'compile', source: 'var o = null; var a = o?.b ?? 1;'},
  {id: 'optional-catch', label: 'catch without a binding', kind: 'compile', source: 'try {} catch {}'},
  {id: 'bigint', label: 'BigInt literal', kind: 'compile', source: 'var b = 1n;'},
  {id: 'new-target', label: 'new.target', kind: 'compile', source: 'function F() { return new.target; }'},
  {id: 'regex-lookbehind', label: 'regex lookbehind', kind: 'compile', source: 'var r = /(?<=a)b/;'},
  {id: 'regex-s', label: 'regex flag s', kind: 'compile', source: 'var r = /a.b/s;'},
  {id: 'regex-u-property', label: 'regex \\p{…} with u', kind: 'compile', source: 'var r = /\\p{L}/u;'},
  // Known Hermes behaviour: let/const act like var (device check 2026-11-29); SuperRunner warns (W1–W4).
  {id: 'let-loop', label: 'let in a loop: one variable per pass', kind: 'run', source: 'var f = []; for (let i = 0; i < 3; i++) f.push(function () { return i; }); return f.map(function (g) { return g(); }).join(",");', expect: '0,1,2', known: 'W1'},
  {id: 'let-block', label: 'let stays in its block', kind: 'run', source: '{ let b = 1; } return typeof b;', expect: 'undefined', known: 'W2'},
  {id: 'let-before', label: 'let used before its line', kind: 'run', source: 'try { x; let x = 1; return "no error"; } catch (e) { return e.name; }', expect: 'ReferenceError', known: 'W4'},
  {id: 'const-assign', label: 'const can\'t be reassigned', kind: 'run', source: 'const c = 1; try { c = 2; return "reassigned"; } catch (e) { return e.name; }', expect: 'TypeError', known: 'W3'},
  // Library functions scripts may reach for.
  {id: 'array-at', label: 'Array.prototype.at', kind: 'run', source: 'return typeof [].at;', expect: 'function'},
  {id: 'array-findlast', label: 'Array.prototype.findLast', kind: 'run', source: 'return typeof [].findLast;', expect: 'function'},
  {id: 'array-flat', label: 'Array.prototype.flat', kind: 'run', source: 'return typeof [].flat;', expect: 'function'},
  {id: 'object-hasown', label: 'Object.hasOwn', kind: 'run', source: 'return typeof Object.hasOwn;', expect: 'function'},
  {id: 'object-fromentries', label: 'Object.fromEntries', kind: 'run', source: 'return typeof Object.fromEntries;', expect: 'function'},
  {id: 'string-replaceall', label: 'String.prototype.replaceAll', kind: 'run', source: 'return typeof "".replaceAll;', expect: 'function'},
  {id: 'string-matchall', label: 'String.prototype.matchAll', kind: 'run', source: 'return typeof "".matchAll;', expect: 'function'},
  {id: 'promise-allsettled', label: 'Promise.allSettled', kind: 'run', source: 'return typeof Promise.allSettled;', expect: 'function'},
  {id: 'intl-number', label: 'German number format', kind: 'run', source: 'return (1234.5).toLocaleString("de-DE");', expect: '1.234,5'},
  {id: 'intl-date', label: 'German date format', kind: 'run', source: 'return new Date(2026, 10, 29).toLocaleDateString("de-DE");', expect: '29.11.2026'},
];

/** What the engine did with one feature: compiled (and, for run checks, returned `value`) or refused. */
export type EngineOutcome = {ok: true; value?: string} | {ok: false; error: string};

export type EngineVerdict = 'ok' | 'refused-as-expected' | 'works-but-refused' | 'known' | 'standard-here' | 'problem';

/** How one outcome compares with SuperRunner's rules. */
export function judgeFeature(f: EngineFeature, o: EngineOutcome): {verdict: EngineVerdict; text: string} {
  if (f.refused) {
    return o.ok
      ? {verdict: 'works-but-refused', text: `${f.label}: works on this device, SuperRunner refuses it (the rule could be relaxed)`}
      : {verdict: 'refused-as-expected', text: `${f.label}: refused by the device, as SuperRunner expects (${o.error})`};
  }
  if (!o.ok) {return {verdict: 'problem', text: `${f.label}: PROBLEM, the device refuses it: ${o.error}`};}
  if (f.known) {
    return o.value === f.expect
      ? {verdict: 'standard-here', text: `${f.label}: standard on this device (${o.value}); warning ${f.known} isn't needed here`}
      : {verdict: 'known', text: `${f.label}: behaves like var on this device (${o.value}, standard: ${f.expect}); SuperRunner warns (${f.known})`};
  }
  if (f.kind === 'run' && o.value !== f.expect) {
    return {verdict: 'problem', text: `${f.label}: PROBLEM, gives ${JSON.stringify(o.value)}, expected ${JSON.stringify(f.expect)}`};
  }
  return {verdict: 'ok', text: `${f.label}: ok${f.kind === 'run' ? ` (${o.value})` : ''}`};
}

/** The engine check as log text, problems first. */
export function formatEngineReport(results: {feature: EngineFeature; outcome: EngineOutcome}[], header: string[]): {text: string; problems: number; relaxable: number} {
  const judged = results.map(r => judgeFeature(r.feature, r.outcome));
  const order: EngineVerdict[] = ['problem', 'standard-here', 'works-but-refused', 'known', 'refused-as-expected', 'ok'];
  const lines = [...judged].sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict)).map(j => `${j.verdict === 'ok' ? 'ok  ' : j.verdict === 'problem' ? 'FAIL' : 'info'} ${j.text}`);
  const problems = judged.filter(j => j.verdict === 'problem').length;
  const relaxable = judged.filter(j => j.verdict === 'works-but-refused' || j.verdict === 'standard-here').length;
  const known = judged.filter(j => j.verdict === 'known').length;
  const summary = `${results.length} checks: ${problems} problems, ${known} known Hermes differences, ${relaxable} rules this device wouldn't need`;
  return {text: ['# SuperRunner engine check', ...header, summary, '', ...lines, ''].join('\n'), problems, relaxable};
}
