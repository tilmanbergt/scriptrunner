import {describeChange, fingerprintChange, inverseOf, pageProblem, plannedPages, rectProblem, sameFingerprint} from '../../src/domain/plan';
import {parseSettings, serializeSettings} from '../../src/domain/settings';
import {formatDuration, ScriptClock} from '../../src/runner/scriptClock';
import {changeProblem, readProblem, resolveScope} from '../../src/domain/scope';
import {defaultRights} from '../../src/domain/rights';
import {fallbackName, parseScriptHeader, SCRIPT_NAME} from '../../src/domain/scriptHeader';
import {formatRunLogLine, RUN_LOG_FILE_NAME, runLogFileName, scriptSlug} from '../../src/domain/runLogFormat';
import {sha256Hex} from '../../src/domain/sha256';

const PAGE = {width: 1404, height: 1872};

describe('plan', () => {
  test('rectangles must be numbers, positive and on the page', () => {
    expect(rectProblem({x: 20, y: 20, w: 100, h: 100}, PAGE)).toBeNull();
    expect(rectProblem({x: 20, y: 20, w: 100}, PAGE)).toMatch(/h must be a number/);
    expect(rectProblem({x: 1400, y: 20, w: 100, h: 100}, PAGE)).toMatch(/doesn't fit/);
    expect(rectProblem({x: 0, y: 0, w: 0, h: 10}, PAGE)).toMatch(/positive/);
    expect(rectProblem(null, PAGE)).toMatch(/object/);
  });
  test('script pages count from 1 and must exist (G1)', () => {
    expect(pageProblem(1, 8)).toBeNull();
    expect(pageProblem(8, 8)).toBeNull();
    expect(pageProblem(0, 8)).toMatch(/pages are 1 to 8/);
    expect(pageProblem(9, 8)).toMatch(/pages are 1 to 8/);
    expect(pageProblem(1.5, 8)).toMatch(/whole number/);
  });
  test('describeChange', () => {
    const base = {id: 1, note: '/n/A.note', page: 2, checked: true};
    expect(describeChange({...base, kind: 'addRect', rect: {x: 20, y: 20, w: 100, h: 100}})).toBe('p. 3 addRect 20,20 100×100');
    expect(describeChange({...base, kind: 'addKeyword', text: 'GTD'})).toBe('p. 3 + keyword "GTD"');
    expect(describeChange({...base, kind: 'renameKeyword', from: 'gtd', to: 'GTD'})).toBe('p. 3 keyword "gtd" → "GTD"');
    expect(describeChange({...base, kind: 'removeKeyword', text: 'old'})).toBe('p. 3 − keyword "old"');
  });
  test('fingerprints compare content, not the file date (§7.5)', () => {
    const f = {path: 'a.note', mtimeMs: 1, size: 2, pageCount: 3, pages: {0: {elements: 4, keywords: ['a']}, 2: {elements: 1, keywords: []}}};
    expect(sameFingerprint(f, {...f})).toBe(true);
    expect(sameFingerprint(f, {...f, mtimeMs: 2, size: 9})).toBe(true);
    expect(sameFingerprint(f, {...f, pageCount: 4})).toBe(false);
    expect(sameFingerprint(f, {...f, path: 'b.note'})).toBe(false);
    expect(fingerprintChange(f, {...f, pages: {0: {elements: 5, keywords: ['a']}}})).toBe('page 1 has 5 elements now, 4 before');
    expect(fingerprintChange(f, {...f, pages: {0: {elements: 4, keywords: ['a', 'b']}}})).toBe('the keywords on page 1 changed');
    expect(fingerprintChange(f, {...f, pageCount: 4})).toMatch(/4 pages now, 3 before/);
    // `now` holds only the pages about to be applied
    expect(fingerprintChange(f, {...f, pages: {2: {elements: 1, keywords: []}}})).toBeNull();
  });
  test('plannedPages, per note', () => {
    const c = (note: string, page: number) => ({id: page, note, kind: 'addRect' as const, page, rect: {x: 1, y: 1, w: 1, h: 1}, checked: true});
    expect([...plannedPages([c('/b', 2), c('/a', 0), c('/b', 2), c('/b', 1)]).entries()]).toEqual([['/a', [0]], ['/b', [1, 2]]]);
  });
  test('inverseOf: add ↔ remove, rename back, rectangles none', () => {
    const base = {id: 1, note: '/n/A.note', page: 0, checked: false};
    expect(inverseOf({...base, kind: 'addKeyword', text: 'x'})).toMatchObject({kind: 'removeKeyword', text: 'x', checked: true});
    expect(inverseOf({...base, kind: 'removeKeyword', text: 'x'})).toMatchObject({kind: 'addKeyword', text: 'x'});
    expect(inverseOf({...base, kind: 'renameKeyword', from: 'a', to: 'b'})).toMatchObject({kind: 'renameKeyword', from: 'b', to: 'a'});
    expect(inverseOf({...base, kind: 'addRect', rect: {x: 1, y: 1, w: 1, h: 1}})).toBeNull();
  });
});

describe('scope: exactly what the script declared', () => {
  const NOTE = '/storage/emulated/0/Note/Work/A.note';
  const rect = {id: 1, note: '/storage/emulated/0/Note/Work/A.note', kind: 'addRect' as const, page: 0, rect: {x: 1, y: 1, w: 1, h: 1}, checked: true};
  test('no rights lines: read the current note only', () => {
    const rs = resolveScope(defaultRights(), NOTE, 8);
    expect(readProblem(rs, NOTE, 0)).toBeNull();
    expect(readProblem(rs, '/storage/emulated/0/Note/Work/B.note', 0)).toMatch(/may not read/);
    expect(readProblem(rs, NOTE, 8)).toMatch(/page 9 doesn't exist: pages are 1 to 8/);
    expect(changeProblem(rs, NOTE, rect)).toMatch(/may not add content elements \(add \/\/ @change elements/);
  });
  test('@change elements: add content elements to the current note only', () => {
    const r = defaultRights();
    r.change.push({kinds: ['elements'], places: [{kind: 'current'}]});
    const rs = resolveScope(r, NOTE, 8);
    expect(changeProblem(rs, NOTE, rect)).toBeNull();
    expect(changeProblem(rs, '/storage/emulated/0/Note/Work/B.note', rect)).toMatch(/may not add content elements in Note\/Work\/B.note/);
    const anywhere = defaultRights();
    anywhere.change.push({kinds: ['elements'], places: [{kind: 'all'}]});
    expect(changeProblem(resolveScope(anywhere, NOTE, 8), '/storage/emulated/0/Note/Work/B.note', rect)).toMatch(/only be added to the current note/);
  });
});

describe('script header and names', () => {
  test('reads leading // @key lines only', () => {
    const h = parseScriptHeader('// @name Frame every page\n// @desc Adds squares\n\n// @read all\nconst x = 1;\n// @name later');
    expect(h.name).toBe('Frame every page');
    expect(h.desc).toBe('Adds squares');
    expect(h.fields.read).toBe('all');
  });
  test('falls back to the file name', () => {
    expect(parseScriptHeader('const x = 1;').name).toBeNull();
    expect(fallbackName('frame-every-page.js')).toBe('Frame every page');
  });
  test('script names', () => {
    expect(SCRIPT_NAME.test('count text-boxes_1.js')).toBe(true);
    expect(SCRIPT_NAME.test('../x.js')).toBe(false);
    expect(SCRIPT_NAME.test('x.txt')).toBe(false);
  });
});

describe('run log format', () => {
  test('file names match the native pattern', () => {
    const name = runLogFileName(new Date(2026, 10, 29, 11, 24).getTime(), 'Frame Every Page.js');
    expect(name).toBe('2026-11-29_1124_frame-every-page.log');
    expect(RUN_LOG_FILE_NAME.test(name)).toBe(true);
    expect(scriptSlug('...js')).toBe('script');
  });
  test('lines', () => {
    const t = new Date(2026, 10, 29, 11, 24, 3).getTime();
    expect(formatRunLogLine({time: t, kind: 'start', text: 'A.note'})).toBe('11:24:03 start A.note');
    expect(formatRunLogLine({time: t, kind: 'log', text: '14 text boxes'})).toBe('11:24:03 14 text boxes');
  });
});

test('sha256', () => {
  expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  expect(sha256Hex('ä€😀')).toBe('819fe77d1c7897c4c541e21c63d27154d46e12cc65074d8d9c874626a40a6074');
});

describe('settings', () => {
  test('defaults when missing or empty', () => {
    expect(parseSettings(null)).toEqual({settings: {traceSnCalls: false, budgetMinutes: 5}, extra: {}, problem: null});
    expect(parseSettings('  ').problem).toBeNull();
  });
  test('reads the switch and keeps unknown keys', () => {
    const p = parseSettings('{"traceSnCalls": true, "later": 5}');
    expect(p).toEqual({settings: {traceSnCalls: true, budgetMinutes: 5}, extra: {later: 5}, problem: null});
    expect(JSON.parse(serializeSettings({traceSnCalls: false, budgetMinutes: 12}, p.extra))).toEqual({later: 5, traceSnCalls: false, budgetMinutes: 12});
    expect(parseSettings('{"budgetMinutes": 12}').settings.budgetMinutes).toBe(12);
  });
  test('says what is wrong and falls back to defaults', () => {
    expect(parseSettings('{oops').problem).toMatch(/can't be read/);
    expect(parseSettings('[1]').problem).toMatch(/not a JSON object/);
    expect(parseSettings('{"traceSnCalls": "yes"}')).toMatchObject({settings: {traceSnCalls: false}, problem: 'traceSnCalls must be true or false'});
    expect(parseSettings('{"budgetMinutes": 0}')).toMatchObject({settings: {budgetMinutes: 5}, problem: 'budgetMinutes must be a whole number from 1 to 30'});
  });
});

describe('script clock', () => {
  test('time inside sn calls does not count, overlapping calls count once', async () => {
    let t = 1000;
    const clock = new ScriptClock(() => t, 100);
    t += 30; // script work
    await clock.hostCall(async () => {
      t += 500; // reading the note
      await clock.hostCall(async () => {
        t += 200; // overlapping read
      });
    });
    t += 20;
    expect(clock.wallMs()).toBe(750);
    expect(clock.scriptMs()).toBe(50);
    expect(clock.hostMs()).toBe(700);
    expect(clock.overBudget()).toBe(false);
    t += 60;
    expect(clock.overBudget()).toBe(true);
  });
  test('formatDuration', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(42_900)).toBe('0:42');
    expect(formatDuration(247_000)).toBe('4:07');
  });
});

test('several @desc lines are one description', () => {
  const {parseScriptHeader} = require('../../src/domain/scriptHeader');
  expect(parseScriptHeader('// @name X\n// @desc First part,\n// @desc second part.\nsn.log(1);').desc).toBe('First part, second part.');
  expect(parseScriptHeader('sn.log(1);').desc).toBeNull();
});
