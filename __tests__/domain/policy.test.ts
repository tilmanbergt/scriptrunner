/**
 * Rights grammar and the runner policy's fit rules (design-runner-policy.md §3–§4, §9 P1–P8, P10,
 * P12; technical-design-0.2.md D3–D5).
 */
import {defaultPolicy, describeExcess, fitsPolicy, parsePolicy, Policy, serializePolicy, widensDelete} from '../../src/domain/policy';
import {describeRights, isInside, normaliseFolder, rightsLogLine} from '../../src/domain/rights';
import {parseRights, parseScriptHeader} from '../../src/domain/scriptHeader';

function rights(header: string) {
  const r = parseRights(parseScriptHeader(header));
  if (!r.ok) {throw new Error(`${r.line}: ${r.error}`);}
  return r.rights;
}

function headerError(header: string) {
  const r = parseRights(parseScriptHeader(header));
  return r.ok ? null : `${r.line}: ${r.error}`;
}

function policy(p: Partial<Policy>): Policy {
  return {...defaultPolicy(), ...p};
}

describe('rights grammar', () => {
  test('no rights lines: read the current note, own output', () => {
    expect(rights('// @name X\nconst a = 1;')).toEqual({read: [{kind: 'current'}], change: [], delete: [], output: [{kind: 'own'}]});
  });
  test('places, kinds and "in"; lines add up', () => {
    const r = rights([
      '// @read current, folder:Note/Work',
      '// @change keywords, elements in current',
      '// @change keywords in folder:Note/Work/Projects/',
      '// @delete keywords in folder:Note/Work',
      '// @output folder:keyword-index',
    ].join('\n'));
    expect(r.read).toEqual([{kind: 'current'}, {kind: 'folder', path: 'Note/Work'}]);
    expect(r.change).toEqual([
      {kinds: ['keywords', 'elements'], places: [{kind: 'current'}]},
      {kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work/Projects'}]},
    ]);
    expect(r.delete).toEqual([{kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work'}]}]);
    expect(r.output).toEqual([{kind: 'own'}, {kind: 'folder', name: 'keyword-index'}]);
    expect(rights('// @change elements').change).toEqual([{kinds: ['elements'], places: [{kind: 'current'}]}]);
  });
  test('errors name the line (P12, D3, D4)', () => {
    expect(headerError('// @name X\n// @read folder:Note/../Private')).toMatch(/^2: @read: .*isn't a plain folder path/);
    expect(headerError('// @read folder:Videos')).toMatch(/isn't in one of the Supernote's folders \(Note, Document, INBOX, EXPORT, SCREENSHOT, MyStyle\)/);
    expect(headerError('// @read folder:Document/Books, folder:INBOX, folder:EXPORT/x, folder:SCREENSHOT, folder:MyStyle')).toBeNull();
    expect(headerError('// @add current')).toMatch(/^1: @add: write \/\/ @change/);
    expect(headerError('// @modify current')).toMatch(/@change/);
    expect(headerError('// @change rect')).toMatch(/write "elements" instead of "rect"/);
    expect(headerError('// @change titles')).toMatch(/write "elements" instead of "titles"/);
    expect(headerError('// @delete elements in current')).toMatch(/delete "elements" isn't supported yet/);
    expect(headerError('// @change paint')).toMatch(/"paint" isn't something to change: use elements or keywords/);
    expect(headerError('// @read everywhere')).toMatch(/isn't a place/);
    expect(headerError('// @output Outputs/x')).toMatch(/isn't an output folder/);
  });
  test('paths compare by segment (P6)', () => {
    expect(isInside('Note/Work', 'Note/Work/Projects/A.note')).toBe(true);
    expect(isInside('Note/Work', 'Note/Workshop/A.note')).toBe(false);
    expect(normaliseFolder('\\Note\\Work\\')).toEqual({path: 'Note/Work'});
    expect(normaliseFolder('/storage/emulated/0/Note/Work')).toEqual({path: 'Note/Work'});
  });
  test('plain words and the log line', () => {
    const r = rights('// @read current, folder:Note/Work\n// @change keywords in folder:Note/Work\n// @delete keywords in folder:Note/Work');
    expect(describeRights(r)).toEqual(['reads the current note, Note/Work', 'changes keywords in Note/Work', 'deletes keywords in Note/Work']);
    expect(rightsLogLine(r)).toBe('read current, Note/Work · change keywords Note/Work · delete keywords Note/Work · output own');
  });
});

describe('fit (P1–P8)', () => {
  const BOUND_WORK = 'Note/Work/Plan.note';
  const BOUND_INBOX = 'Note/Inbox/Call.note';

  test('P1 default policy, script without header: fits', () => {
    expect(fitsPolicy(rights('const a = 1;'), defaultPolicy(), BOUND_WORK)).toEqual({kind: 'fits'});
  });
  test('P2 a delete the policy doesn\'t allow: exceeds, in words', () => {
    const fit = fitsPolicy(rights('// @delete keywords'), defaultPolicy(), BOUND_WORK);
    expect(fit.kind).toBe('exceeds');
    if (fit.kind !== 'exceeds') {return;}
    expect(fit.excess.map(describeExcess)).toEqual([`deletes keywords in the current note (${BOUND_WORK}), but SuperRunner allows no deleting keywords.`]);
  });
  test('P3 elements in current: runs on any note', () => {
    const r = rights('// @change elements');
    expect(fitsPolicy(r, defaultPolicy(), BOUND_WORK).kind).toBe('fits');
    expect(fitsPolicy(r, defaultPolicy(), BOUND_INBOX).kind).toBe('fits');
  });
  test('P4 current only through a folder', () => {
    const p = policy({read: [{kind: 'folder', path: 'Note/Work'}], change: [{kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work'}]}]});
    const r = rights('// @change keywords in current');
    expect(fitsPolicy(r, p, BOUND_WORK)).toEqual({kind: 'fits'});
    const out = fitsPolicy(r, p, BOUND_INBOX);
    expect(out.kind).toBe('exceeds');
    if (out.kind === 'exceeds') {expect(describeExcess(out.excess[0])).toMatch(/only in Note\/Work, and that note isn't in it/);}
    expect(fitsPolicy(r, p)).toEqual({kind: 'depends', folders: ['Note/Work'], params: []});
  });
  test('P5 current doesn\'t cover a folder', () => {
    expect(fitsPolicy(rights('// @read folder:Note/Work'), defaultPolicy(), BOUND_WORK).kind).toBe('exceeds');
  });
  test('P6 segment match', () => {
    const p = policy({read: [{kind: 'folder', path: 'Note/Work'}]});
    expect(fitsPolicy(rights('// @read folder:Note/Workshop'), p).kind).toBe('exceeds');
    expect(fitsPolicy(rights('// @read folder:Note/Work/Projects'), p).kind).toBe('fits');
  });
  test('P7 implied read', () => {
    const p = policy({change: [{kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work'}]}]});
    const fit = fitsPolicy(rights('// @read current\n// @change keywords in folder:Note/Work'), p, BOUND_WORK);
    expect(fit.kind).toBe('exceeds');
    if (fit.kind === 'exceeds') {expect(fit.excess.map(describeExcess)).toEqual(['reads Note/Work, but SuperRunner allows reading only in the current note.']);}
  });
  test('P8 kinds split over entries', () => {
    const p = policy({change: [{kinds: ['elements'], places: [{kind: 'current'}]}, {kinds: ['keywords'], places: [{kind: 'current'}]}]});
    expect(fitsPolicy(rights('// @change elements, keywords'), p, BOUND_WORK).kind).toBe('fits');
  });
  test('all covers everything below Note; outputs need the policy', () => {
    const p = policy({read: [{kind: 'all'}]});
    expect(fitsPolicy(rights('// @read folder:Note/Anything'), p).kind).toBe('fits');
    expect(fitsPolicy(rights('// @output folder:index'), defaultPolicy()).kind).toBe('exceeds');
    expect(fitsPolicy(rights('// @output folder:index'), policy({output: [{kind: 'own'}, {kind: 'all'}]})).kind).toBe('fits');
  });
});

describe('policy file (P10)', () => {
  test('round trip', () => {
    const p = policy({
      read: [{kind: 'current'}, {kind: 'folder', path: 'Note/Work'}],
      change: [{kinds: ['elements', 'keywords'], places: [{kind: 'current'}]}],
      delete: [{kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work'}]}],
      output: [{kind: 'own'}, {kind: 'all'}],
    });
    expect(parsePolicy(serializePolicy(p))).toEqual({policy: p, problem: null});
  });
  test('missing → default, no problem; broken → default with a problem', () => {
    expect(parsePolicy(null)).toEqual({policy: defaultPolicy(), problem: null});
    for (const bad of ['{oops', '[]', '{"version": 2}', '{"version":1,"read":[{"places":["all"]}],"change":[{"kinds":["paint"],"places":["current"]}]}', '{"version":1,"read":[{"places":["folder:Note/../x"]}],"change":[]}']) {
      const r = parsePolicy(bad);
      expect(r.policy).toEqual(defaultPolicy());
      expect(r.problem).toMatch(/couldn't be read/);
    }
  });
  test('widening deletes is detected', () => {
    const next = policy({delete: [{kinds: ['keywords'], places: [{kind: 'folder', path: 'Note/Work'}]}]});
    expect(widensDelete(defaultPolicy(), next)).toEqual(['keywords in Note/Work']);
    expect(widensDelete(next, next)).toEqual([]);
  });
});
