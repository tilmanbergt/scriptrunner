/**
 * The engine rules (domain/engineRules.ts, design-script-isolation.md §11): syntax Hermes' runtime
 * compiler doesn't take is refused with the line, and the engine check judges a device's answers.
 */
import {ENGINE_FEATURES, formatEngineReport, judgeFeature} from '../../src/domain/engineRules';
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
  ['class expression', 'const B = class {};', "classes aren't supported"],
])('%s is refused with its line', (_label, source, message) => {
  expect(refused(source)).toContain(message);
});

test('what the device takes passes, the five relaxed rules included (design §13)', () => {
  expect(refused([
    'const r = /(?<=a)b/; const s = /(?:x)(?!y)/;',
    'const o = {a: 1, ...{b: 2}};',
    'const v = o?.a ?? 3;',
    'let a = 2 ** 3; a **= 2; let b = null; b ??= 1; b ||= 2; b &&= 3;',
    'const n = 1_000;',
    'const g = "2026".match(/(?<y>\\d+)\\k<y>?/).groups.y;',
    'const d = /b/d.exec("ab");',
  ].join('\n'))).toBeNull();
});

test('the engine check on V8: no problems; class could be allowed and the scoping is standard here', () => {
  const results = ENGINE_FEATURES.map(feature => ({feature, outcome: tryEngineSnippet(feature.source, feature.kind === 'run')}));
  const report = formatEngineReport(results, ['test']);
  expect(report.problems).toBe(0);
  expect(report.relaxable).toBe(ENGINE_FEATURES.filter(f => f.refused || f.known).length);
  expect(report.text).toContain('# SuperRunner engine check');
});

test('verdicts: a device that refuses an allowed feature, or differs, is a problem', () => {
  const letLoop = ENGINE_FEATURES.find(f => f.id === 'let-loop')!;
  expect(judgeFeature(letLoop, {ok: true, value: '3,3,3'}).verdict).toBe('known');
  expect(judgeFeature(letLoop, {ok: true, value: '0,1,2'}).verdict).toBe('standard-here');
  const exp = ENGINE_FEATURES.find(f => f.id === 'exponent')!;
  expect(judgeFeature(exp, {ok: true, value: '8,4'}).verdict).toBe('ok');
  expect(judgeFeature(exp, {ok: true, value: 'NaN'}).verdict).toBe('problem');
  const cls = ENGINE_FEATURES.find(f => f.id === 'class')!;
  expect(judgeFeature(cls, {ok: false, error: 'invalid statement encountered.'}).verdict).toBe('refused-as-expected');
  const rest = ENGINE_FEATURES.find(f => f.id === 'rest-param')!;
  expect(judgeFeature(rest, {ok: false, error: 'x'}).verdict).toBe('problem');
});

test('probe 5 passes the transform (so the device answers, not SuperRunner)', () => {
  const {readFileSync} = require('fs') as typeof import('fs');
  expect(refused(readFileSync(`${__dirname}/../../docs/dev/escape-probes/probe-5-let.js`, 'utf8'))).toBeNull();
});
