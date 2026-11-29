/**
 * The engine rules (domain/engineRules.ts, design-script-isolation.md §11): syntax Hermes' runtime
 * compiler doesn't take is refused with the line, and the engine check judges a device's answers.
 */
import {ENGINE_FEATURES, formatEngineReport, hasNamedGroup, judgeFeature} from '../../src/domain/engineRules';
import {tryEngineSnippet} from '../../src/runner/execute';
import {transformScript} from '../../src/runner/scriptTransform';

const refused = (source: string) => {
  try {
    transformScript(source);
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};

test.each([
  ['class', 'const a = 1;\nclass A {}', "line 2: classes aren't supported"],
  ['**', 'const a = 2 ** 3;', "line 1: ** isn't supported"],
  ['**=', 'let a = 2;\na **= 3;', "line 2: ** isn't supported"],
  ['??=', 'let a = null;\na ??= 1;', 'line 2: ||=, &&= and ??='],
  ['||=', 'let a = 0; a ||= 1;', '||=, &&= and ??='],
  ['1_000', 'const a = 1_000;', 'numbers with _'],
  ['named group', 'const r = /(?<year>\\d{4})/;', 'named groups'],
  ['named back reference', 'const r = /(a)\\k<x>/;', 'named groups'],
  ['flag d', 'const r = /a/d;', 'flag d'],
])('%s is refused with its line', (_label, source, message) => {
  expect(refused(source)).toContain(message);
});

test('what Hermes takes passes', () => {
  expect(refused('const r = /(?<=a)b/; const s = /(?:x)(?!y)/;\nconst o = {a: 1, ...{b: 2}};\nconst v = o?.a ?? 3;\nconst n = 1000;\nlet a = 1; a = a || 2;')).toBeNull();
});

test('named groups: lookbehinds and escapes are not groups', () => {
  expect(hasNamedGroup('(?<y>\\d+)')).toBe(true);
  expect(hasNamedGroup('\\k<y>')).toBe(true);
  expect(hasNamedGroup('(?<=a)b(?<!c)')).toBe(false);
  expect(hasNamedGroup('\\(?<y>')).toBe(false);
});

test('the engine check judges: on V8 everything works, so only the refusals could be relaxed', () => {
  const results = ENGINE_FEATURES.map(feature => ({feature, outcome: tryEngineSnippet(feature.source, feature.kind === 'run')}));
  const report = formatEngineReport(results, ['test']);
  expect(report.problems).toBe(0);
  expect(report.relaxable).toBe(ENGINE_FEATURES.filter(f => f.refused).length);
  expect(report.text).toContain('# SuperRunner engine check');
});

test('verdicts: a device that refuses an allowed feature, or differs, is a problem', () => {
  const letLoop = ENGINE_FEATURES.find(f => f.id === 'let-loop')!;
  expect(judgeFeature(letLoop, {ok: true, value: '3,3,3'}).verdict).toBe('problem');
  const cls = ENGINE_FEATURES.find(f => f.id === 'class')!;
  expect(judgeFeature(cls, {ok: false, error: 'invalid statement encountered.'}).verdict).toBe('refused-as-expected');
  const rest = ENGINE_FEATURES.find(f => f.id === 'rest-param')!;
  expect(judgeFeature(rest, {ok: false, error: 'x'}).verdict).toBe('problem');
});

test('probe 5 passes the transform (so the device answers, not SuperRunner)', () => {
  const {readFileSync} = require('fs') as typeof import('fs');
  expect(refused(readFileSync(`${__dirname}/../../docs/dev/escape-probes/probe-5-let.js`, 'utf8'))).toBeNull();
});
