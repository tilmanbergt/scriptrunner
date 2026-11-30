/**
 * A fake Supernote for the tests: the plugin host's permissions, the open note and its pages, and
 * SuperRunner's native file module. __mocks__/sn-plugin-lib.ts and jest.setup.js route the SDK and
 * NativeModules.SuperRunnerFile here. Everything a test needs to arrange or check is on `device`.
 */

export interface FakeElement {
  uuid: string;
  type: number;
  pageNum?: number;
  layerNum?: number;
  numInPage?: number;
  textBox?: {textContentFull: string; textRect: {left: number; top: number; right: number; bottom: number}} | null;
  geometry?: unknown;
  recycle?: () => Promise<void>;
}

export interface FakeNote {
  pages: FakeElement[][];
  width: number;
  height: number;
  mtimeMs: number;
  size: number;
  /** Keywords in file order; `page` 0-based. getKeyWords numbers them 1, 2, … per page (I0-1). */
  keywords: Array<{page: number; text: string}>;
  /** 0-based pages with a five-star. */
  stars: number[];
  /** Locked with a password: every file call is refused. */
  encrypted?: boolean;
  titles: Array<{page: number; X: number; Y: number; width: number; height: number; style: number; controlTrailNums: number[]}>;
}

type Grant = 0 | 1;
type Answer = 0 | 1 | 2;
const READ = 'plugin.permission.FILE:READ';
const WRITE = 'plugin.permission.FILE:WRITE';

export const device = {
  granted: {} as Record<string, Grant>,
  /** What the dialog answers when asked: 2 always allow, 1 this time, 0 refuse. */
  answers: {} as Record<string, Answer>,
  requests: [] as string[],
  currentPath: null as string | null,
  currentPage: 0,
  notes: new Map<string, FakeNote>(),
  scripts: new Map<string, string>(),
  logs: new Map<string, string>(),
  /** Every write that reached a file or a note, in order: what S17 checks. */
  writes: [] as string[],
  saves: 0,
  /** saveCurrentNote touches the file (mtime + 1) when true. */
  saveTouchesFile: false,
  pen: {type: 10, color: 0, width: 400},
  failInsertOnPage: null as number | null,
  uuid: 0,
  recycled: [] as string[],
  jumps: [] as number[],
  /** openFile calls: "<path>#<page>". */
  opened: [] as string[],
  /** EXPORT/SuperRunner/settings.json; null when the file doesn't exist. */
  settingsText: null as string | null,
  /** The plugin host's private runner-policy.json; null when it doesn't exist. */
  policyText: null as string | null,
  policyWrites: 0,
  /** EXPORT/SuperRunner/Outputs: "<folder>/<name>" → text. */
  outputs: new Map<string, string>(),
  /** Modified time per output ("<folder>/<name>"): the order of writes. */
  outputTimes: new Map<string, number>(),
  /** readOwnFile calls. */
  ownReads: 0,
  /** EXPORT/SuperRunner/Undo: name → JSON. */
  undo: new Map<string, string>(),
  failUndo: false,
  /** getKeyWords calls (the read cache: one per note and run). */
  keywordReads: 0,
  /** insertKeyWord with this text fails. */
  failKeywordInsert: null as string | null,
  /** getKeyWords of this note path fails with a plain device error. */
  failKeywordRead: null as string | null,
  /** listNotes calls. */
  listings: 0,
  /** Extra empty folders, as full paths ending in "/". */
  folders: [] as string[],
  /** Plain files (not notes), full path → text: what listFiles and readTextFile see. */
  files: new Map<string, string>(),
  /** readTextFile calls. */
  textReads: 0,
  /** readScript calls (the catalog reads only new or changed scripts). */
  scriptReads: 0,
  /** writeExample with this name fails (a full disk). */
  failExample: null as string | null,

  reset(): void {
    this.granted = {[READ]: 1, [WRITE]: 1};
    this.answers = {[READ]: 2, [WRITE]: 2};
    this.requests = [];
    this.currentPath = null;
    this.currentPage = 0;
    this.notes = new Map();
    this.scripts = new Map();
    this.logs = new Map();
    this.writes = [];
    this.saves = 0;
    this.saveTouchesFile = false;
    this.failInsertOnPage = null;
    this.uuid = 0;
    this.recycled = [];
    this.jumps = [];
    this.opened = [];
    this.settingsText = null;
    this.policyText = null;
    this.policyWrites = 0;
    this.folders = [];
    this.files = new Map();
    this.textReads = 0;
    this.failExample = null;
    this.scriptReads = 0;
    this.outputs = new Map();
    this.outputTimes = new Map();
    this.ownReads = 0;
    this.listings = 0;
    this.keywordReads = 0;
    this.failKeywordInsert = null;
    this.failKeywordRead = null;
    this.undo = new Map();
    this.failUndo = false;
  },

  /** A note with `pages` pages; each page gets `textboxes[i]` text boxes and `strokes[i]` strokes. */
  addNote(path: string, opts: {pages: number; textboxes?: number[]; strokes?: number[]; keywords?: Array<[number, string]>; stars?: number[]}): FakeNote {
    const pages: FakeElement[][] = [];
    for (let p = 0; p < opts.pages; p++) {
      const els: FakeElement[] = [];
      for (let i = 0; i < (opts.strokes?.[p] ?? 0); i++) {els.push(this.element(0, p));}
      for (let i = 0; i < (opts.textboxes?.[p] ?? 0); i++) {
        const el = this.element(500, p);
        el.textBox = {textContentFull: `box ${p}.${i}`, textRect: {left: 100, top: 100 + i * 50, right: 400, bottom: 140 + i * 50}};
        els.push(el);
      }
      els.forEach((e, i) => (e.numInPage = i + 1));
      pages.push(els);
    }
    const note: FakeNote = {
      pages,
      width: 1404,
      height: 1872,
      mtimeMs: 1764410000000,
      size: 482113,
      keywords: (opts.keywords ?? []).map(([page, text]) => ({page, text})),
      stars: opts.stars ?? [],
      titles: [],
    };
    this.notes.set(path, note);
    return note;
  },

  open(path: string, page = 0): void {
    this.currentPath = path;
    this.currentPage = page;
  },

  element(type: number, page: number): FakeElement {
    return {uuid: `u${++this.uuid}`, type, pageNum: page, layerNum: 0, recycle: async () => undefined};
  },

  /** The file is rewritten (date and size change) without a content change, as a save may do. */
  touch(path: string): void {
    const n = this.notes.get(path);
    if (n) {
      n.mtimeMs += 1000;
      n.size += 10;
    }
  },

  /** Someone adds a keyword by hand on `page` (0-based) of `path`. */
  addKeyword(path: string, page: number, text: string): void {
    const n = this.notes.get(path);
    if (n) {
      n.keywords.push({page, text});
      this.touch(path);
    }
  },

  /** Keywords of a note as text, "p<page0>:<text>", in file order. */
  keywordsOf(path: string): string[] {
    return (this.notes.get(path)?.keywords ?? []).map(k => `p${k.page}:${k.text}`);
  },

  /** Someone writes a stroke on `page` of `path`. */
  write(path: string, page: number): void {
    const n = this.notes.get(path);
    if (n) {
      n.pages[page].push(this.element(0, page));
      this.touch(path);
    }
  },
};

device.reset();

const ok = <T>(result: T) => Promise.resolve({success: true, result});
const err = (message: string) => Promise.resolve({success: false, error: {code: 1, message}});

function needs(permission: string): string | null {
  return device.granted[permission] ? null : `Plugin has no ${permission === READ ? 'READ' : 'WRITE'} permission`;
}

export const fakePluginManager = {
  init: async () => undefined,
  registerButton: async () => true,
  closePluginView: async () => true,
  hasPermission: async (p: string) => device.granted[p] ?? 0,
  requestPermission: async (p: string) => {
    device.requests.push(p);
    const a = device.answers[p] ?? 0;
    if (a > 0) {device.granted[p] = 1;}
    return a;
  },
};

export const fakeNativePluginManager = {
  invalidatePluginView: () => undefined,
};

export const fakeCommAPI = {
  getCurrentFilePath: () => ok(device.currentPath ?? ''),
  getCurrentPageNum: () => ok(device.currentPage),
  getPenInfo: () => ok(device.pen),
  createElement: (type: number) => ok(device.element(type, 0)),
  recycleElement: (uuid: string) => {
    device.recycled.push(uuid);
  },
  jumpToPage: (page: number) => {
    device.jumps.push(page);
    device.currentPage = page;
    return ok(true);
  },
  insertPageElements: (elements: FakeElement[], page: number) => {
    const path = device.currentPath;
    const note = path ? device.notes.get(path) : null;
    if (!path || !note) {return err('no open note');}
    const denied = needs(WRITE);
    if (denied) {return err(denied);}
    if (device.failInsertOnPage === page) {return err('insert failed');}
    note.pages[page].push(...elements);
    device.writes.push(`note:${path}#${page}`);
    return ok(true);
  },
};

const ENCRYPTED = 'The file is encrypted and cannot be used';

/** A protected note refuses every file call, as the device does. */
function guardEncrypted<T extends Record<string, (...a: never[]) => unknown>>(api: T): T {
  const out: Record<string, unknown> = {};
  for (const [name, fn] of Object.entries(api)) {
    out[name] = (...a: unknown[]) =>
      a.some(x => typeof x === 'string' && device.notes.get(x)?.encrypted) ? err(ENCRYPTED) : (fn as (...b: unknown[]) => unknown)(...a);
  }
  return out as T;
}

export const fakeFileAPI = guardEncrypted({
  getNoteTotalPageNum: (path: string) => {
    const n = device.notes.get(path);
    return n ? ok(n.pages.length) : err('File does not exist.');
  },
  getPageSize: (path: string) => {
    const n = device.notes.get(path);
    return n ? ok({width: n.width, height: n.height}) : err('File does not exist.');
  },
  getElements: (page: number, path: string) => {
    const denied = needs(READ);
    if (denied) {return err(denied);}
    const n = device.notes.get(path);
    if (!n || !n.pages[page]) {return err('Page does not exist.');}
    return ok(n.pages[page].map(e => ({...e})));
  },
  insertElements: () => err('SuperRunner must not call PluginFileAPI.insertElements'),
  getKeyWords: (path: string, pages: number[]) => {
    const denied = needs(READ);
    if (denied) {return err(denied);}
    const n = device.notes.get(path);
    if (!n) {return err('File does not exist.');}
    if (device.failKeywordRead === path) {return err('Error: reading keywords failed');}
    device.keywordReads++;
    const index = new Map<number, number>();
    const out = n.keywords.map(k => {
      const i = (index.get(k.page) ?? 0) + 1;
      index.set(k.page, i);
      return {page: k.page, keyword: k.text, index: i};
    });
    return ok(out.filter(k => pages.includes(k.page)));
  },
  insertKeyWord: (path: string, page: number, text: string) => {
    const denied = needs(WRITE);
    if (denied) {return err(denied);}
    const n = device.notes.get(path);
    if (!n) {return err('File does not exist.');}
    if (device.failKeywordInsert === text) {return err('insert failed');}
    if (text.length > 43) {return err('exceeds the maximum length limit');}
    n.keywords.push({page, text});
    device.writes.push(`kw+:${path}#${page}:${text}`);
    return ok(true);
  },
  deleteKeyWord: (path: string, page: number, index: number) => {
    const denied = needs(WRITE);
    if (denied) {return err(denied);}
    const n = device.notes.get(path);
    if (!n) {return err('File does not exist.');}
    let i = 0;
    const at = n.keywords.findIndex(k => k.page === page && ++i === index);
    if (at < 0) {return err('no such keyword');}
    const [gone] = n.keywords.splice(at, 1);
    device.writes.push(`kw-:${path}#${page}:${gone.text}`);
    return ok(true);
  },
  getTitles: (path: string, pages: number[]) => {
    const n = device.notes.get(path);
    return n ? ok(n.titles.filter(t => pages.includes(t.page))) : err('File does not exist.');
  },
  searchFiveStars: (path: string) => {
    const n = device.notes.get(path);
    return n ? ok([...n.stars]) : err('File does not exist.');
  },
  getElementCounts: (path: string, page: number) => {
    const n = device.notes.get(path);
    if (!n || !n.pages[page]) {return err('Page does not exist.');}
    return ok(n.pages[page].length);
  },
  openFile: (path: string, page: number) => {
    if (!device.notes.has(path)) {return err('File does not exist.');}
    device.opened.push(`${path}#${page}`);
    device.open(path, page);
    return ok(true);
  },
});

export const fakeNoteAPI = {
  saveCurrentNote: () => {
    device.saves++;
    if (device.saveTouchesFile && device.currentPath) {device.touch(device.currentPath);}
    return ok(true);
  },
};

/** Bundled examples are written as "name.js" only (SuperRunnerPaths.EXAMPLE_SCRIPT_NAME). */
const EXAMPLE_SCRIPT_NAME = /^[A-Za-z0-9 ._-]{1,80}\.js$/;
/** Scripts/ and Scripts/Examples/ (SuperRunnerPaths.scriptFile). */
const SCRIPT_FILE = /^(Examples\/)?(?!\.)[A-Za-z0-9 ._-]{1,80}\.js(\.txt)?$/;
const EXAMPLE_DATA_NAME = /^[A-Za-z0-9 _-][A-Za-z0-9 ._-]{0,79}\.(txt|md|csv|json)$/;
/** A number that changes with the text: the fake's modified time of a script. */
function contentStamp(text: string): number {
  let h = 7;
  for (let i = 0; i < text.length; i++) {h = (h * 31 + text.charCodeAt(i)) % 2147483647;}
  return h;
}

/** EXPORT/SuperRunner/Data in `device.files`. */
export const DATA_ROOT = '/storage/emulated/0/EXPORT/SuperRunner/Data';
/** Where Data/Examples files land in `device.files`. */
export const DATA_EXAMPLES = '/storage/emulated/0/EXPORT/SuperRunner/Data/Examples';
const LOG_NAME = /^\d{4}-\d{2}-\d{2}_\d{4}_[a-z0-9-]{1,60}\.log$/;

export const fakeSuperRunnerFile = {
  ensureFolders: async () => {
    if (needs(WRITE)) {throw new Error('no WRITE permission');}
    return true;
  },
  listScripts: async () => {
    if (needs(READ)) {throw new Error('no READ permission');}
    // The modified time follows the content, as a real edit changes it (the catalog keeps entries by it).
    return [...device.scripts.entries()].map(([name, src]) => ({name, size: src.length, mtimeMs: contentStamp(src)}));
  },
  readScript: async (name: string) => {
    if (needs(READ)) {throw new Error('no READ permission');}
    device.scriptReads++;
    if (!SCRIPT_FILE.test(name)) {throw new Error(`not a script file name SuperRunner accepts: ${name}`);}
    const src = device.scripts.get(name);
    if (src === undefined) {throw new Error(`no such script: ${name}`);}
    return src;
  },
  appendLog: async (name: string, text: string) => {
    if (needs(WRITE)) {throw new Error('no WRITE permission');}
    if (!LOG_NAME.test(name)) {throw new Error(`not a log file name SuperRunner accepts: ${name}`);}
    device.logs.set(name, (device.logs.get(name) ?? '') + text);
    device.writes.push(`log:${name}`);
    return (device.logs.get(name) ?? '').length;
  },
  readSettings: async () => {
    if (needs(READ)) {throw new Error('no READ permission');}
    return device.settingsText;
  },
  writeSettings: async (text: string) => {
    if (needs(WRITE)) {throw new Error('no WRITE permission');}
    device.settingsText = text;
    device.writes.push('settings');
    return true;
  },
  listFolders: async (relative: string) => {
    if (needs(READ)) {throw new Error('no READ permission');}
    if (relative === '') {return ['Note', 'Document', 'INBOX', 'EXPORT', 'SCREENSHOT', 'MyStyle'].filter(r => [...device.notes.keys(), ...device.folders].some(p => p.startsWith(`/storage/emulated/0/${r}/`)));}
    if (!/^(Note|Document|INBOX|EXPORT|SCREENSHOT|MyStyle)(\/[^/.][^/]*)*$/.test(relative)) {throw new Error(`not a folder in the standard folders: ${relative}`);}
    const prefix = `/storage/emulated/0/${relative}/`;
    const names = new Set<string>();
    for (const path of [...device.notes.keys(), ...device.folders]) {
      if (path.startsWith(prefix)) {
        const rest = path.slice(prefix.length);
        if (rest.includes('/')) {names.add(rest.split('/')[0]);}
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  },
  listNotes: async (relative: string, recursive: boolean) => {
    if (needs(READ)) {throw new Error('no READ permission');}
    if (!/^(Note|Document|INBOX|EXPORT|SCREENSHOT|MyStyle)(\/[^/.][^/]*)*$/.test(relative)) {throw new Error(`not a folder in the standard folders: ${relative}`);}
    device.listings++;
    const prefix = `/storage/emulated/0/${relative}/`;
    return [...device.notes.entries()]
      .filter(([p]) => p.startsWith(prefix) && (recursive || !p.slice(prefix.length).includes('/')))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([path, n]) => ({path, mtimeMs: n.mtimeMs, size: n.size}));
  },
  writeOutput: async (folder: string, name: string, text: string) => {
    if (needs(WRITE)) {throw new Error('no WRITE permission');}
    if (!/^[A-Za-z0-9 _-]{1,60}$/.test(folder) || !/^[A-Za-z0-9_-][A-Za-z0-9 ._-]{0,79}\.[A-Za-z0-9]{1,10}$/.test(name)) {
      throw new Error(`not an output name SuperRunner accepts: ${folder}/${name}`);
    }
    device.outputs.set(`${folder}/${name}`, text);
    device.outputTimes.set(`${folder}/${name}`, 1_000_000 + device.outputTimes.size + device.writes.length);
    device.writes.push(`out:${folder}/${name}`);
    return text.length;
  },
  /** SuperRunnerFileModule.writeExample: Scripts/Examples/<name> (key "Examples/<name>" in `scripts`) or Data/Examples/<name>. */
  writeExample: async (kind: string, name: string, text: string) => {
    if (needs(WRITE)) {throw new Error('no WRITE permission');}
    const allowed = kind === 'script' ? EXAMPLE_SCRIPT_NAME.test(name) && !name.startsWith('.') : kind === 'data' ? EXAMPLE_DATA_NAME.test(name) : false;
    if (!allowed) {throw new Error(`not an example SuperRunner writes: ${kind}/${name}`);}
    if (device.failExample === name) {throw new Error('disk full');}
    if (kind === 'script') {device.scripts.set(`Examples/${name}`, text);} else {device.files.set(`${DATA_EXAMPLES}/${name}`, text);}
    device.writes.push(`example:${kind}/${name}`);
    return text.length;
  },
  writeUndo: async (name: string, text: string) => {
    if (needs(WRITE)) {throw new Error('no WRITE permission');}
    if (device.failUndo) {throw new Error('disk full');}
    if (!/^\d{4}-\d{2}-\d{2}_\d{4}_[a-z0-9-]{1,60}\.json$/.test(name)) {throw new Error(`not an undo journal name: ${name}`);}
    device.undo.set(name, text);
    device.writes.push(`undo:${name}`);
    return true;
  },
  readPolicy: async (pluginId: string) => {
    if (!/^[a-z0-9]{8,32}$/.test(pluginId)) {throw new Error('not a plugin ID');}
    return device.policyText;
  },
  writePolicy: async (pluginId: string, text: string) => {
    if (!/^[a-z0-9]{8,32}$/.test(pluginId)) {throw new Error('not a plugin ID');}
    device.policyText = text;
    device.policyWrites++;
    return true;
  },
  listFiles: async (relative: string, exts: string[]) => {
    if (needs(READ)) {throw new Error('no READ permission');}
    if (!/^(Note|Document|INBOX|EXPORT|SCREENSHOT|MyStyle)(\/[^/.][^/]*)*$/.test(relative)) {throw new Error(`not a folder in the standard folders: ${relative}`);}
    const prefix = `/storage/emulated/0/${relative}/`;
    const all: Array<[string, number, number]> = [
      ...[...device.files.entries()].map(([p, t]) => [p, t.length, 1] as [string, number, number]),
      ...[...device.notes.entries()].map(([p, n]) => [p, n.size, n.mtimeMs] as [string, number, number]),
    ];
    return all
      .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/') && exts.includes(p.slice(p.lastIndexOf('.') + 1).toLowerCase()))
      .map(([p, size, mtimeMs]) => ({name: p.slice(prefix.length), size, mtimeMs}));
  },
  readTextFile: async (relative: string) => {
    if (needs(READ)) {throw new Error('no READ permission');}
    if (!/^(Note|Document|INBOX|EXPORT|SCREENSHOT|MyStyle)(\/[^/.][^/]*)*\/[^/]+\.(txt|md|csv|json)$/.test(relative) || relative.includes('..')) {
      throw new Error(`not a text file SuperRunner reads: ${relative}`);
    }
    device.textReads++;
    const text = device.files.get(`/storage/emulated/0/${relative}`);
    if (text === undefined) {throw new Error(`no such file: ${relative}`);}
    if (text.length > 1024 * 1024) {throw new Error(`${relative} is larger than 1 MB`);}
    return text;
  },
  /** SuperRunnerFileModule.listOwnFiles: Data/ (from `files`) or Outputs/ (from `outputs`), paths relative to the area. */
  listOwnFiles: async (area: string) => {
    if (needs(READ)) {throw new Error('no READ permission');}
    if (area === 'data') {
      const prefix = `${DATA_ROOT}/`;
      const files = [...device.files.entries()]
        .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).split('/').some(s => s.startsWith('.')))
        .map(([p, t]) => ({path: p.slice(prefix.length), size: t.length, mtimeMs: 1}));
      return {files, more: 0};
    }
    if (area === 'outputs') {
      const files = [...device.outputs.entries()].map(([p, t]) => ({path: p, size: t.length, mtimeMs: device.outputTimes.get(p) ?? 1}));
      return {files, more: 0};
    }
    throw new Error(`not an area: ${area}`);
  },
  /** SuperRunnerFileModule.readOwnFile. */
  readOwnFile: async (area: string, path: string, maxBytes: number) => {
    if (needs(READ)) {throw new Error('no READ permission');}
    if (path.split('/').some(s => s === '..' || s === '' || s.startsWith('.'))) {throw new Error(`not a file in ${area}: ${path}`);}
    const text = area === 'data' ? device.files.get(`${DATA_ROOT}/${path}`) : area === 'outputs' ? device.outputs.get(path) : undefined;
    if (text === undefined) {throw new Error(`no such file: ${path}`);}
    device.ownReads++;
    const limit = Math.min(maxBytes, 1024 * 1024);
    return {text: text.slice(0, limit), size: text.length, mtimeMs: 1, truncated: text.length > limit, binary: text.slice(0, 8192).includes('\u0000')};
  },
  statNote: async (path: string) => {
    const n = device.notes.get(path);
    return n ? {exists: true, mtimeMs: n.mtimeMs, size: n.size} : {exists: false, mtimeMs: 0, size: 0};
  },
};
