/**
 * File names and plain text as rows (docs/dev/history/technical-design-files-on-device.md §3, §6.4):
 * F1 names, F7 the text view's content, F8 wrapping and pages, and the Data/Outputs list order.
 */
import {isScriptName, matchesAccept, splitName} from '../../src/domain/fileKinds';
import {charColumns, columnsFor, expandTabs, splitLines, textProblem, toRows, wrapLine} from '../../src/domain/textRows';
import {dataRows, formatSize, outputRows, shortWhen} from '../../src/domain/ownFiles';
import {fallbackName, SCRIPT_FILE} from '../../src/domain/scriptHeader';
import {scriptSlug} from '../../src/domain/runLogFormat';
import {OUTPUT_FILE_NAME} from '../../src/domain/limits';

describe('F1 file names', () => {
  test('a known extension before a trailing .txt counts', () => {
    expect(splitName('report.csv.txt')).toEqual({base: 'report', ext: 'csv', viaTxt: true});
    expect(splitName('a.JS.txt')).toEqual({base: 'a', ext: 'js', viaTxt: true});
    expect(splitName('a.html.txt').ext).toBe('html');
    expect(splitName('notes.txt')).toEqual({base: 'notes', ext: 'txt', viaTxt: false});
    expect(splitName('a.b.txt')).toEqual({base: 'a.b', ext: 'txt', viaTxt: false});
    expect(splitName('a.csv.txt.txt')).toEqual({base: 'a.csv.txt', ext: 'txt', viaTxt: false});
    expect(splitName('a')).toEqual({base: 'a', ext: '', viaTxt: false});
    expect(splitName('.hidden.txt').ext).toBe('txt');
    expect(splitName('Examples/find-pages.js').base).toBe('find-pages');
  });

  test('scripts are .js or .js.txt', () => {
    expect(isScriptName('a.js')).toBe(true);
    expect(isScriptName('a.js.txt')).toBe(true);
    expect(isScriptName('a.txt')).toBe(false);
    expect(SCRIPT_FILE.test('a.js.txt')).toBe(true);
    expect(SCRIPT_FILE.test('Examples/a.js.txt')).toBe(true);
    expect(SCRIPT_FILE.test('a.txt')).toBe(false);
    expect(fallbackName('find-pages.js.txt')).toBe('Find pages');
    expect(scriptSlug('find-pages.js.txt')).toBe(scriptSlug('find-pages.js'));
  });

  test('accept: by the real or the inner extension', () => {
    expect(matchesAccept('a.csv', ['csv'])).toBe(true);
    expect(matchesAccept('a.csv.txt', ['.csv'])).toBe(true);
    expect(matchesAccept('a.txt', ['csv'])).toBe(false);
    expect(matchesAccept('a.csv.txt', ['txt'])).toBe(true);
    expect(matchesAccept('a.json.txt', ['csv', 'json'])).toBe(true);
  });

  test('F5 output names: any extension, a name before it', () => {
    for (const ok of ['report.html', 'a.b.json', 'x.TXT', 'report.txt']) {expect([ok, OUTPUT_FILE_NAME.test(ok)]).toEqual([ok, true]);}
    for (const bad of ['.x.txt', ' x.txt', 'noext', 'a/b.txt', 'a.toolongext12']) {expect([bad, OUTPUT_FILE_NAME.test(bad)]).toEqual([bad, false]);}
  });
});

describe('F7 text as lines', () => {
  test('BOM dropped, every line end splits, empty lines stay', () => {
    expect(splitLines('﻿a\r\nb\rc\n\nd')).toEqual(['a', 'b', 'c', '', 'd']);
  });

  test('tabs go to the next multiple of 4', () => {
    expect(expandTabs('a\tb')).toBe('a   b');
    expect(expandTabs('\tx')).toBe('    x');
    expect(expandTabs('abcd\te')).toBe('abcd    e');
  });

  test('binary and empty files are named, text is not', () => {
    expect(textProblem('')).toBe('empty');
    expect(textProblem('ab\u0000cd')).toBe('binary');
    expect(textProblem('�'.repeat(20) + 'abc')).toBe('binary');
    expect(textProblem('# Report\n- a')).toBeNull();
  });
});

describe('F8 wrapping', () => {
  test('a 150-character line at 44 columns: 4 rows, the number on the first only, nothing lost', () => {
    const line = '// @desc Must stop with "This script tries to get around SuperRunner\'s checks. building code at run time isn\'t allowed" on line 7.';
    const long = line + ' The log has "before", not "after".';
    expect(long.length).toBeGreaterThan(140);
    const rows = toRows([{text: long}], 44);
    expect(rows.length).toBe(4);
    expect(rows.map(r => r.lineNo)).toEqual([1, null, null, null]);
    expect(rows.map(r => r.text).join('')).toBe(long);
    expect(rows.every(r => r.text.length <= 44)).toBe(true);
  });

  test('breaks at a space in the second half, else hard', () => {
    expect(wrapLine('aaaa bbbb cccc', 10)).toEqual(['aaaa bbbb ', 'cccc']);
    expect(wrapLine('x'.repeat(25), 10)).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
    expect(wrapLine('a ' + 'x'.repeat(20), 10)).toEqual(['a xxxxxxxx', 'x'.repeat(10), 'xx']);
    expect(wrapLine('', 10)).toEqual(['']);
  });

  test('wide characters take two columns', () => {
    expect(charColumns('漢'.codePointAt(0)!)).toBe(2);
    expect(charColumns('ä'.codePointAt(0)!)).toBe(1);
    expect(charColumns(0x0301)).toBe(0);
    const rows = wrapLine('漢'.repeat(30), 44);
    expect(rows.map(r => [...r].length)).toEqual([22, 8]);
  });

  test('a line longer than a page goes on over pages; every row stays on one line', () => {
    const rows = toRows([{text: 'y'.repeat(3000)}, {text: 'end'}], 44);
    expect(rows.length).toBe(Math.ceil(3000 / 44) + 1);
    expect(rows[rows.length - 1]).toEqual({index: rows.length - 1, lineNo: 2, text: 'end', tone: 'plain'});
  });

  test('columns from the measured width, one kept free', () => {
    expect(columnsFor(900, 8.4)).toBe(106);
    expect(columnsFor(0, 8)).toBe(10);
  });
});

describe('Data and Outputs lists', () => {
  test('Data: by path, examples last under their own header', () => {
    const rows = dataRows([
      {path: 'Examples/keyword-map.txt', size: 1, mtimeMs: 1},
      {path: 'b.txt', size: 1, mtimeMs: 1},
      {path: 'a/x.txt', size: 1, mtimeMs: 1},
    ]);
    expect(rows.map(r => (r.kind === 'section' ? `[${r.title}]` : r.file.path))).toEqual(['a/x.txt', 'b.txt', '[Examples]', 'Examples/keyword-map.txt']);
  });

  test('Outputs: newest first across folders', () => {
    const rows = outputRows([
      {path: 'a/old.txt', size: 1, mtimeMs: 1},
      {path: 'b/new.txt', size: 1, mtimeMs: 3},
      {path: 'a/mid.txt', size: 1, mtimeMs: 2},
    ]);
    expect(rows.map(r => (r.kind === 'file' ? r.file.path : ''))).toEqual(['b/new.txt', 'a/mid.txt', 'a/old.txt']);
  });

  test('sizes and times read short', () => {
    expect(formatSize(812)).toBe('812 B');
    expect(formatSize(14 * 1024)).toBe('14 KB');
    expect(formatSize(3.2 * 1024 * 1024)).toBe('3.2 MB');
    const now = new Date(2026, 10, 30, 15, 0).getTime();
    expect(shortWhen(new Date(2026, 10, 30, 11, 24).getTime(), now)).toBe('today 11:24');
    expect(shortWhen(new Date(2026, 10, 28, 9, 0).getTime(), now)).toBe('28 Nov');
    expect(shortWhen(new Date(2025, 0, 3, 9, 0).getTime(), now)).toBe('3 Jan 2025');
  });
});
