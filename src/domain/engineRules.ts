/**
 * What the Supernote's script engine accepts (design-script-isolation.md §11). Scripts are compiled on
 * the device by Hermes' runtime compiler, which supports less than modern JavaScript: Hermes' own feature
 * page (github.com/facebook/hermes, doc/Features.md) lists classes, block scoping with its dead zone and
 * named capture groups as not supported yet, and excludes every post-ES6 feature it doesn't list.
 * SuperRunner refuses that syntax before a run, with the line and what to write instead, instead of the
 * device's "invalid statement encountered".
 *
 * ENGINE_FEATURES is the list Settings → Check the script engine tries on the device, so the rules can be
 * checked against the engine a device really has (it changes with the plugin host). Pure.
 */

/** Why a construct is refused, and what to write instead. */
export const ENGINE_SYNTAX_MESSAGES = {
  class: "classes aren't supported on the Supernote; use functions and plain objects instead",
  exponent: "** isn't supported on the Supernote; use Math.pow(a, b)",
  logicalAssign: "||=, &&= and ??= aren't supported on the Supernote; write a = a ?? b (or || / &&)",
  numericSeparator: "numbers with _ aren't supported on the Supernote; write 1000, not 1_000",
  namedGroup: "named groups (?<name>…) aren't supported on the Supernote; use a numbered group ( … ) and match[1]",
  regexFlag: (flag: string) => `the regular expression flag ${flag} isn't supported on the Supernote`,
} as const;

/** Regular expression flags the engine doesn't take (d: match indices, v: sets). */
export const UNSUPPORTED_REGEX_FLAGS = ['d', 'v'] as const;

/** True when a regular expression pattern has a named group or a named back reference. */
export function hasNamedGroup(pattern: string): boolean {
  // (?<name> but not the lookbehinds (?<= and (?<!; \k<name>. Escaped characters are skipped.
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      if (pattern[i + 1] === 'k' && pattern[i + 2] === '<') {return true;}
      i++;
      continue;
    }
    if (c === '(' && pattern[i + 1] === '?' && pattern[i + 2] === '<' && pattern[i + 3] !== '=' && pattern[i + 3] !== '!') {return true;}
  }
  return false;
}

export interface EngineFeature {
  id: string;
  label: string;
  /** 'compile': the source only has to compile. 'run': it runs and must return `expect`. */
  kind: 'compile' | 'run';
  source: string;
  expect?: string;
  /** SuperRunner refuses it before a run (ENGINE_SYNTAX_MESSAGES). */
  refused?: boolean;
}

/** What Settings → Check the script engine tries. Compile checks never run their code. */
export const ENGINE_FEATURES: readonly EngineFeature[] = [
  // Refused by SuperRunner, from Hermes' feature page; the check shows whether this device agrees.
  {id: 'class', label: 'class', kind: 'compile', source: 'class A {}', refused: true},
  {id: 'exponent', label: '** operator', kind: 'compile', source: 'var a = 2 ** 3;', refused: true},
  {id: 'logical-assign', label: '??= ||= &&=', kind: 'compile', source: 'var a = null; a ??= 1; a ||= 2; a &&= 3;', refused: true},
  {id: 'numeric-separator', label: 'numeric separator 1_000', kind: 'compile', source: 'var a = 1_000;', refused: true},
  {id: 'named-group', label: 'regex named group', kind: 'compile', source: 'var r = /(?<y>\\d+)/;', refused: true},
  {id: 'regex-d', label: 'regex flag d', kind: 'compile', source: 'var r = /a/d;', refused: true},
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
  // Behaviour: compiles everywhere, but may differ (Hermes lists block scoping as not finished).
  {id: 'let-loop', label: 'let in a loop: one variable per pass', kind: 'run', source: 'var f = []; for (let i = 0; i < 3; i++) f.push(function () { return i; }); return f.map(function (g) { return g(); }).join(",");', expect: '0,1,2'},
  {id: 'let-block', label: 'let stays in its block', kind: 'run', source: '{ let b = 1; } return typeof b;', expect: 'undefined'},
  {id: 'let-before', label: 'let used before its line', kind: 'run', source: 'try { x; let x = 1; return "no error"; } catch (e) { return e.name; }', expect: 'ReferenceError'},
  {id: 'const-assign', label: 'const can\'t be reassigned', kind: 'run', source: 'const c = 1; try { c = 2; return "reassigned"; } catch (e) { return e.name; }', expect: 'TypeError'},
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

export type EngineVerdict = 'ok' | 'refused-as-expected' | 'works-but-refused' | 'problem';

/** How one outcome compares with SuperRunner's rules. */
export function judgeFeature(f: EngineFeature, o: EngineOutcome): {verdict: EngineVerdict; text: string} {
  if (f.refused) {
    return o.ok
      ? {verdict: 'works-but-refused', text: `${f.label}: works on this device, SuperRunner refuses it (the rule could be relaxed)`}
      : {verdict: 'refused-as-expected', text: `${f.label}: refused by the device, as SuperRunner expects (${o.error})`};
  }
  if (!o.ok) {return {verdict: 'problem', text: `${f.label}: PROBLEM, the device refuses it: ${o.error}`};}
  if (f.kind === 'run' && o.value !== f.expect) {
    return {verdict: 'problem', text: `${f.label}: PROBLEM, gives ${JSON.stringify(o.value)}, expected ${JSON.stringify(f.expect)}`};
  }
  return {verdict: 'ok', text: `${f.label}: ok${f.kind === 'run' ? ` (${o.value})` : ''}`};
}

/** The engine check as log text, problems first. */
export function formatEngineReport(results: {feature: EngineFeature; outcome: EngineOutcome}[], header: string[]): {text: string; problems: number; relaxable: number} {
  const judged = results.map(r => judgeFeature(r.feature, r.outcome));
  const order: EngineVerdict[] = ['problem', 'works-but-refused', 'refused-as-expected', 'ok'];
  const lines = [...judged].sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict)).map(j => `${j.verdict === 'ok' ? 'ok  ' : j.verdict === 'problem' ? 'FAIL' : 'info'} ${j.text}`);
  const problems = judged.filter(j => j.verdict === 'problem').length;
  const relaxable = judged.filter(j => j.verdict === 'works-but-refused').length;
  const summary = `${results.length} checks: ${problems} problems, ${relaxable} refused by SuperRunner although the device takes them`;
  return {text: ['# SuperRunner engine check', ...header, summary, '', ...lines, ''].join('\n'), problems, relaxable};
}
