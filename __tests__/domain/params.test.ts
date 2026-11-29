/**
 * Script parameters, the pure part (docs/dev/history/design-script-parameters.md §10): PA1 grammar,
 * PA2 resolution, PA3 the list before values, PA5 Data, PA6/PA7 remembered values, PA8 current-folder,
 * PA11 log lines.
 */
import {
  declaredLogLine,
  describeDeclared,
  describeParamSources,
  initialValues,
  paramRights,
  paramsLogLine,
  parseParamLine,
  parseParams,
  resolveRights,
  storableValues,
  tokenizeParam,
  validateValues,
} from '../../src/domain/params';
import {defaultPolicy, fitsPolicy, parsePolicy, Policy} from '../../src/domain/policy';
import {parseRights, parseScriptHeader} from '../../src/domain/scriptHeader';
import {lastParamsOf, withLastParams} from '../../src/domain/settings';

const HEADER = [
  '// @name    Standardize keywords',
  '// @read    param:source, param:mapping',
  '// @change  keywords in param:source',
  '// @param   source  folder "Notes to scan" default:current-folder',
  '// @param   deep    bool   "Include subfolders" default:true',
  '// @param   mapping file   "Mapping table" accept:.csv,.json in:EXPORT/SuperRunner/Data',
  '// @param   rename  bool   "Rename (off: only report)"',
  '// @param   prefix  text   "Only keywords starting with" optional',
  '// @param   limit   number "Stop after" default:50 min:1 max:500 step:10',
  'sn.log(1);',
].join('\n');

function parse(src: string) {
  const h = parseScriptHeader(src);
  const r = parseRights(h);
  const p = parseParams(h);
  if (!r.ok || !p.ok) {throw new Error(JSON.stringify([r, p]));}
  return {rights: r.rights, defs: p.defs};
}

const WORK_POLICY: Policy = {
  read: [{kind: 'current'}, {kind: 'folder', path: 'Note/Work'}],
  change: [{kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work'}]}],
  delete: [],
  output: [{kind: 'own'}],
};

describe('PA1 grammar', () => {
  test('tokenizer: quotes, escapes, key:"value", flags', () => {
    const t = tokenizeParam('x text "A \\"quoted\\" label" default:"two words" optional');
    expect(t).toEqual({tokens: [
      {key: null, value: 'x', quoted: false},
      {key: null, value: 'text', quoted: false},
      {key: null, value: 'A "quoted" label', quoted: true},
      {key: 'default', value: 'two words', quoted: true},
      {key: null, value: 'optional', quoted: false},
    ]});
    expect(tokenizeParam('x text "open')).toEqual({error: expect.stringMatching(/isn't closed/)});
  });

  test('every type and option parses', () => {
    const {defs} = parse(HEADER);
    expect(defs.map(d => [d.name, d.type])).toEqual([
      ['source', 'folder'], ['deep', 'bool'], ['mapping', 'file'], ['rename', 'bool'], ['prefix', 'text'], ['limit', 'number'],
    ]);
    expect(defs[0]).toMatchObject({label: 'Notes to scan', defaultCurrent: true, line: 4});
    expect(defs[1].default).toBe(true);
    expect(defs[2]).toMatchObject({accept: ['csv', 'json'], inRoot: 'EXPORT/SuperRunner/Data'});
    expect(defs[4].optional).toBe(true);
    expect(defs[5]).toMatchObject({default: 50, min: 1, max: 500, step: 10});
  });

  test.each([
    ['x choice "L"', /isn't a parameter type/],
    ['1x text "L"', /start with the name/],
    ['x text L', /label in quotes/],
    ['x text "L" accept:.csv', /accept: only works for file parameters/],
    ['x bool "L" default:yes', /default: write true or false/],
    ['x number "L" default:abc', /isn't a number/],
    ['x number "L" min:5 max:1', /min is more than max/],
    ['x file "L" accept:.exe', /accept: use .txt/],
    ['x folder "L" default:../x', /default:/],
    ['x text "L" color:red', /"color:red" isn't an option/],
    ['x text "L" optional:yes', /optional on its own/],
  ])('%s → error', (line, error) => {
    const r = parseParamLine(line, 3);
    expect('error' in r && r.error).toMatch(error);
  });

  test('header errors name the line: unknown param place, wrong type, twice, file not readable only', () => {
    const err = (src: string) => {
      const p = parseParams(parseScriptHeader(src));
      return p.ok ? null : `${p.line}: ${p.error}`;
    };
    expect(err('// @read param:nope\n// @param x folder "X"')).toBe('1: @read: param:nope names no // @param line');
    expect(err('// @param x text "X"\n// @read param:x')).toMatch(/^2: .*param:x is a text/);
    expect(err('// @param x text "X"\n// @param x bool "Y"')).toBe('2: @param: x is declared twice');
    expect(err('// @param f file "F"\n// @change keywords in param:f')).toMatch(/files can only be read/);
    const many = Array.from({length: 13}, (_, i) => `// @param p${i} bool "P"`).join('\n');
    expect(err(many)).toMatch(/at most 12 parameters/);
  });

  test('the policy can\'t hold a param place', () => {
    expect(parseRights(parseScriptHeader('// @read param:source')).ok).toBe(true);
    // parsePolicy goes through parsePlace without params: the same text is refused there.
    const p = parsePolicy(JSON.stringify({version: 1, read: [{places: ['param:source']}], change: [], delete: [], output: ['own']}));
    expect(p.problem).toMatch(/isn't a place/);
  });
});

describe('PA2 resolution', () => {
  test('param places become ordinary places; empty values are left out', () => {
    const {rights, defs} = parse(HEADER);
    const resolved = resolveRights(rights, defs, {source: 'Note/Work', mapping: 'EXPORT/SuperRunner/Data/map.csv'});
    expect(resolved.read).toEqual([{kind: 'folder', path: 'Note/Work'}, {kind: 'file', path: 'EXPORT/SuperRunner/Data/map.csv'}]);
    expect(resolved.change).toEqual([{kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work'}]}]);
    const empty = resolveRights(rights, defs, {source: ''});
    expect(empty.read).toEqual([]);
    expect(empty.change).toEqual([]);
  });

  test('resolved rights fit exactly like written ones', () => {
    const {rights, defs} = parse(HEADER);
    const ok = resolveRights(rights, defs, {source: 'Note/Work/Projects', mapping: 'EXPORT/SuperRunner/Data/map.csv'});
    expect(fitsPolicy(ok, WORK_POLICY).kind).toBe('fits');
    const out = resolveRights(rights, defs, {source: 'Note/Private', mapping: 'EXPORT/SuperRunner/Data/map.csv'});
    expect(fitsPolicy(out, WORK_POLICY).kind).toBe('exceeds');
  });

  test('a note parameter resolves to that one note', () => {
    const {rights, defs} = parse('// @param target note "Note"\n// @change keywords in param:target');
    const r = resolveRights(rights, defs, {target: 'Note/Work/A.note'});
    expect(r.change[0].places).toEqual([{kind: 'file', path: 'Note/Work/A.note'}]);
    expect(fitsPolicy(r, WORK_POLICY).kind).toBe('fits');
    expect(fitsPolicy(resolveRights(rights, defs, {target: 'Note/Home/B.note'}), WORK_POLICY).kind).toBe('exceeds');
  });
});

describe('PA3 the list before values', () => {
  test('a param place depends on the values; Run… stays possible', () => {
    const {rights, defs} = parse(HEADER);
    expect(fitsPolicy(rights, WORK_POLICY)).toEqual({kind: 'depends', folders: [], params: ['source', 'mapping']});
    expect(describeDeclared(rights, defs)).toEqual(['reads the folder you pick, the file you pick', 'changes keywords in the folder you pick']);
    expect(paramRights(rights, defs)).toMatchObject({source: {read: true, change: true}, mapping: {read: true, change: false}, deep: {read: false, change: false}});
  });
});

describe('PA5 Data is always readable', () => {
  test('a file in Data fits with a policy that reads only the current note; elsewhere it doesn\'t', () => {
    const {rights, defs} = parse('// @param f file "F"\n// @read param:f');
    expect(fitsPolicy(resolveRights(rights, defs, {f: 'EXPORT/SuperRunner/Data/map.csv'}), defaultPolicy()).kind).toBe('fits');
    expect(fitsPolicy(resolveRights(rights, defs, {f: 'EXPORT/other/map.csv'}), defaultPolicy()).kind).toBe('exceeds');
    expect(fitsPolicy(resolveRights(rights, defs, {f: 'EXPORT/SuperRunner/Outputs/x/map.csv'}), defaultPolicy()).kind).toBe('exceeds');
  });
});

describe('validation', () => {
  test('each field names its own problem, the policy excess goes to the field that caused it', () => {
    const {rights, defs} = parse(HEADER);
    const check = validateValues(defs, {source: 'Note/Private', deep: true, mapping: 'EXPORT/SuperRunner/Data/map.txt', rename: false, prefix: '', limit: 900}, rights, WORK_POLICY);
    expect(check.fields.source).toMatch(/^Not allowed: reads Note\/Private, but SuperRunner allows reading only in/);
    expect(check.fields.mapping).toBe('Pick a .csv or .json file.');
    expect(check.fields.limit).toBe('At most 500.');
    expect(check.fields.prefix).toBeUndefined();
    expect(check.general).toEqual([]);
  });

  test('required, in:, note type', () => {
    const {rights, defs} = parse('// @param t text "T"\n// @param n note "N" in:Note/Work\n// @read param:n');
    const c = validateValues(defs, {t: '  ', n: 'Note/Home/A.note'}, rights, WORK_POLICY);
    expect(c.fields).toEqual({t: 'Fill this in.', n: 'Pick something in Note/Work.'});
    expect(validateValues(defs, {t: 'x', n: 'Note/Work/a.txt'}, rights, WORK_POLICY).fields).toEqual({n: 'Pick a note (.note).'});
  });
});

describe('PA6/PA7/PA8 starting values', () => {
  test('remembered values that still fit win; others fall back to the default', () => {
    const {defs} = parse(HEADER);
    const start = initialValues(defs, {source: 'Note/Old', rename: 'x', limit: 20, gone: 1}, 'Note/Work/A.note');
    expect(start.from).toBe('last');
    expect(start.values).toEqual({source: 'Note/Old', deep: true, mapping: '', rename: false, prefix: '', limit: 20});
  });

  test('current-folder and current come from the open note; without a note they are empty', () => {
    const {defs} = parse('// @param f folder "F" default:current-folder\n// @param n note "N" default:current');
    expect(initialValues(defs, undefined, 'Note/Work/A.note')).toEqual({values: {f: 'Note/Work', n: 'Note/Work/A.note'}, from: 'defaults'});
    expect(initialValues(defs, null).values).toEqual({f: '', n: ''});
  });

  test('settings.json keeps the newest scripts\' values only', () => {
    let all = {};
    for (let i = 0; i < 5; i++) {all = withLastParams(all, `s${i}.js`, {x: i}, 100 + i, 3);}
    expect(Object.keys(all)).toEqual(['s2.js', 's3.js', 's4.js']);
    expect(lastParamsOf({lastParams: {'a.js': {at: 1, values: {x: 1, bad: {}, nan: NaN}}, 'b.js': 'x'}})).toEqual({'a.js': {at: 1, values: {x: 1}}});
  });

  test('storable values drop what doesn\'t fit', () => {
    const {defs} = parse(HEADER);
    expect(storableValues(defs, {source: 'Note/W', deep: 'yes', limit: NaN, prefix: 'p'} as never)).toEqual({source: 'Note/W', prefix: 'p'});
  });
});

describe('PA11 log and the rights box', () => {
  const values = {source: 'Note/Work', deep: true, mapping: 'EXPORT/SuperRunner/Data/keyword-map.csv', rename: true, prefix: 'proj-', limit: 50};
  test('params: and declared: lines', () => {
    const {rights, defs} = parse(HEADER);
    expect(paramsLogLine(defs, values)).toBe('source=Note/Work · deep=true · mapping=EXPORT/SuperRunner/Data/keyword-map.csv · rename=true · prefix="proj-" · limit=50');
    expect(declaredLogLine(rights, defs, values)).toBe(
      'read folder:Note/Work (param source), file:EXPORT/SuperRunner/Data/keyword-map.csv (param mapping, Data) · change keywords folder:Note/Work (param source) · delete none · output own',
    );
  });

  test('each line of the box names the field it comes from', () => {
    const {rights, defs} = parse(HEADER);
    expect(describeParamSources(rights, defs, values)).toEqual([
      {label: 'Reads', what: 'Note/Work and its subfolders', from: ['Notes to scan'], data: false},
      {label: 'Reads file', what: 'keyword-map.csv', from: ['Mapping table'], data: true},
      {label: 'May propose', what: 'keyword changes in Note/Work', from: ['Notes to scan'], data: false},
    ]);
  });
});
