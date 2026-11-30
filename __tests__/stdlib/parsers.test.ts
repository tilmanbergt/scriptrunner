/**
 * std 0.2.0 text parsers (technical-design-examples-and-parsing.md §6, scenarios P1–P6): parseText,
 * parseLines, parseMapping, parseKeyValues. They don't touch `sn`, so std.js is loaded as a plain module.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const std = require('../../src/stdlib/std.js');

export {}; // a module, so `std` doesn't clash with other test files' globals

describe('P1 parseText', () => {
  test('drops a byte-order mark and makes every line end "\\n"', () => {
    expect(std.parseText('﻿a\r\nb\rc\n')).toBe('a\nb\nc\n');
  });
});

describe('P2 parseLines', () => {
  test('trims, leaves out blank lines and # comment lines, keeps inner spaces', () => {
    expect(std.parseLines('﻿ a \r\n\n# comment\n  b  c  \n   # indented comment\n')).toEqual(['a', 'b  c']);
  });
  test('an empty file is an empty list', () => {
    expect(std.parseLines('')).toEqual([]);
  });
});

describe('P3 parseMapping', () => {
  const m = std.parseMapping('# spellings\ngtd, getting things done => GTD\nmtg=>Meeting\n\nGtd => GTD\n');

  test('map: every variant and the target itself, compared as kw.norm', () => {
    expect(m.map.get('getting things done')).toBe('GTD');
    expect(m.map.get('gtd')).toBe('GTD');
    expect(m.map.get(std.kw.norm('  GTD '))).toBe('GTD');
    expect(m.map.get('meeting')).toBe('Meeting');
    expect(m.map.get('other')).toBeUndefined();
  });
  test('table: the form renameKeywords takes, variants equal to the target left out', () => {
    expect(m.table).toEqual({GTD: ['getting things done'], Meeting: ['mtg']});
  });
  test('another arrow', () => {
    expect(std.parseMapping('a -> B', {arrow: '->'}).table).toEqual({B: ['a']});
  });
  test('names of Object.prototype members are plain targets', () => {
    expect(std.parseMapping('constructor => toString').table).toEqual({toString: ['constructor']});
  });
});

describe('P4 parseMapping errors name the line, and the file when given', () => {
  test.each([
    ['a, b', {name: 'map.txt'}, 'parseMapping: map.txt, line 1: write it like "variant, variant => target"'],
    ['a => b\n\nc => d => e', undefined, 'parseMapping: line 3: write it like "variant, variant => target"'],
    ['a =>', undefined, 'parseMapping: line 1: both sides of "=>" need text'],
    [' , => X', undefined, 'parseMapping: line 1: both sides of "=>" need text'],
    ['a => X\nA => Y', {name: 'map.txt'}, 'parseMapping: map.txt, line 2: "A" already maps to "X"'],
    ['a => __proto__', undefined, 'parseMapping: line 1: "__proto__" can\'t be a target'],
    ['a => b', {arrow: ','}, 'parseMapping: the arrow must be text without a comma, like "=>"'],
  ])('%j', (text, options, message) => {
    expect(() => std.parseMapping(text, options)).toThrow(message);
  });
});

describe('P5 parseKeyValues', () => {
  test('splits at the first ":" or "=", trims, keeps values as text', () => {
    const kv = std.parseKeyValues('# settings\nfolder: Note/Work\ndays = 30\nurl: http://x:80\nempty:\n');
    expect([...kv]).toEqual([['folder', 'Note/Work'], ['days', '30'], ['url', 'http://x:80'], ['empty', '']]);
  });
  test('any key is safe (a Map)', () => {
    expect(std.parseKeyValues('__proto__: x').get('__proto__')).toBe('x');
  });
});

describe('P6 parseKeyValues errors', () => {
  test.each([
    ['ok: 1\nno separator', {name: 's.txt'}, 'parseKeyValues: s.txt, line 2: write it like "key: value"'],
    [': value', undefined, 'parseKeyValues: line 1: write it like "key: value"'],
    ['a: 1\na = 2', undefined, 'parseKeyValues: line 2: "a" is given twice'],
  ])('%j', (text, options, message) => {
    expect(() => std.parseKeyValues(text, options)).toThrow(message);
  });
});

test('parseCsv and parseJson are unchanged', () => {
  expect([...std.parseCsv('a,b\n"c, d",e\n').map]).toEqual([['a', 'b'], ['c, d', 'e']]);
  expect(std.parseJson('{"a": 1}')).toEqual({a: 1});
});
