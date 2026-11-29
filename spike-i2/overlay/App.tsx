/**
 * SuperRunner I0 spike - throwaway. Answers the device questions of
 * docs/dev/history/technical-design-0.2.md §13 before step I1:
 *   1 Read      I0-1 keyword page base, I0-9 getElementCounts, I0-5 private folders
 *   2 Write     I0-2 insertKeyWord on the OPEN note (+ reloadFile)
 *   3 Delete    I0-1 deleteKeyWord's index, I0-3 FILE:DELETE needed?, rename of a lasso keyword
 *   4 Closed    I0-4 keyword written into a CLOSED note
 *   5 openFile  I0-6 open another note at a page from the plugin
 *   6 Folder    I0-7 timing over Note/, I0-10 copying the largest note
 *   7 Frames    I0-8 //# sourceURL in Hermes stack frames
 * Every line goes to the screen, to logcat ([I0]) and to EXPORT/SuperRunner/Logs/i0-report-<time>.txt.
 * Needs: a test note "SR-Open" (≥ 2 pages, a keyword "SR2" made with the lasso on page 2) that is
 * open, and a second test note "SR-Closed" (≥ 2 pages) anywhere below Note/. See README.md.
 */
import React, {useEffect, useState} from 'react';
import {NativeModules, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {PluginCommAPI, PluginFileAPI, PluginManager, PluginNoteAPI} from 'sn-plugin-lib';

const I2File: any = NativeModules.I2File;
const LOGS = '/storage/emulated/0/EXPORT/SuperRunner/Logs';
const READ = 'plugin.permission.FILE:READ';
const WRITE = 'plugin.permission.FILE:WRITE';
const DELETE = 'plugin.permission.FILE:DELETE';
const CLOSED_NAME = 'SR-Closed.note';
const LASSO_KEYWORD = 'SR2';
const MAX_NOTES = 200;

// Module-level, so the log survives closing and reopening the plugin view.
const lines: string[] = [];
const listeners = new Set<() => void>();
const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
const reportFile = `${LOGS}/i0-report-${stamp}.txt`;
let pending: string[] = [];
let lastProbe = '(none)';
let closedNotePath: string | null = null;

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function show(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    const s = JSON.stringify(value);
    return s.length > 1500 ? `${s.slice(0, 1500)}… (${s.length} chars)` : s;
  } catch {
    return String(value);
  }
}

function log(...args: unknown[]): void {
  const line = `${new Date().toISOString().slice(11, 19)} ${args.map(show).join(' ')}`;
  lines.push(line);
  console.log('[I0]', line);
  pending.push(line);
  listeners.forEach(l => l());
  void flushReport();
}

async function flushReport(): Promise<void> {
  if (!I2File || pending.length === 0) return;
  const text = pending.join('\n') + '\n';
  pending = [];
  try {
    await I2File.appendText(reportFile, text);
  } catch (e) {
    console.log('[I0] report append failed', msg(e));
  }
}

/** The SDK's APIResponse: {success, result, error}. Returns result, or throws with the error. */
function unwrap<T = any>(label: string, r: any): T {
  if (r && typeof r === 'object' && 'success' in r) {
    if (!r.success) throw new Error(`${label}: ${r.error?.message ?? show(r.error)}`);
    return r.result as T;
  }
  return r as T;
}

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = Date.now();
  const v = await fn();
  return [v, Date.now() - t];
}

function range(n: number): number[] {
  return Array.from({length: n}, (_, i) => i);
}

async function ensure(permission: string): Promise<boolean> {
  if (await PluginManager.hasPermission(permission)) return true;
  const a = await PluginManager.requestPermission(permission);
  log(`requestPermission ${permission.split(':')[1]} =>`, a);
  return a > 0;
}

interface Ctx { path: string; page: number; pageCount: number }

async function openNote(): Promise<Ctx | null> {
  const path = unwrap<string>('getCurrentFilePath', await PluginCommAPI.getCurrentFilePath());
  const page = unwrap<number>('getCurrentPageNum', await PluginCommAPI.getCurrentPageNum());
  if (!path || !path.endsWith('.note')) {
    log('STOP: open the test note SR-Open (not a PDF) and start the spike from there');
    return null;
  }
  const pageCount = unwrap<number>('getNoteTotalPageNum', await PluginFileAPI.getNoteTotalPageNum(path));
  return {path, page, pageCount};
}

interface Kw { keyword: string; page: number; index: number }

async function keywords(path: string, pageCount: number): Promise<Kw[]> {
  const r: any = await PluginFileAPI.getKeyWords(path, range(pageCount));
  const list = unwrap<any[]>('getKeyWords', r) ?? [];
  return list.map((k: any) => ({keyword: k.keyword ?? k.keyWord ?? k.text, page: k.page, index: k.index}));
}

function kwLine(list: Kw[]): string {
  return list.map(k => `"${k.keyword}" page=${k.page} index=${k.index}`).join(' | ') || '(none)';
}

// ---------------------------------------------------------------- 1 Read

async function probeRead(): Promise<void> {
  lastProbe = '1 Read';
  log('=== 1 Read (I0-1, I0-9, I0-5) ===');
  if (!(await ensure(READ)) || !(await ensure(WRITE))) return log('STOP: reading and writing must be allowed');
  const ctx = await openNote();
  if (!ctx) return;
  log(`open note ${ctx.path} · getCurrentPageNum=${ctx.page} (0-based, MVP) · pages=${ctx.pageCount}`);
  log('saveCurrentNote =>', await PluginNoteAPI.saveCurrentNote());

  const raw: any = await PluginFileAPI.getKeyWords(ctx.path, range(ctx.pageCount));
  log('I0-1 getKeyWords raw =>', raw);
  const list = await keywords(ctx.path, ctx.pageCount);
  const sr2 = list.find(k => k.keyword?.trim().toUpperCase() === LASSO_KEYWORD);
  if (sr2) {
    const base = sr2.page === 1 ? '0-based (page 2 → 1)' : sr2.page === 2 ? '1-based (page 2 → 2)' : `unclear (${sr2.page})`;
    log(`I0-1 RESULT keyword "${LASSO_KEYWORD}" (made on page 2) has page=${sr2.page} → KeyWord.page is ${base}; index=${sr2.index}`);
  } else {
    log(`I0-1 no keyword "${LASSO_KEYWORD}" found. Make one with the lasso on PAGE 2 of this note and tap 1 Read again.`);
  }

  try {
    const [titles, ms] = await timed(() => PluginFileAPI.getTitles(ctx.path, range(ctx.pageCount)));
    log(`getTitles (${ms} ms) =>`, titles);
  } catch (e) {
    log('getTitles error', msg(e));
  }
  try {
    const [stars, ms] = await timed(() => PluginFileAPI.searchFiveStars(ctx.path));
    log(`searchFiveStars (${ms} ms) =>`, stars);
  } catch (e) {
    log('searchFiveStars error', msg(e));
  }

  // I0-9 getElementCounts: shape and speed
  try {
    const [first, ms] = await timed(() => PluginFileAPI.getElementCounts(ctx.path, ctx.page));
    log(`I0-9 getElementCounts(page ${ctx.page}) (${ms} ms) =>`, first);
    const t = Date.now();
    for (const p of range(ctx.pageCount)) await PluginFileAPI.getElementCounts(ctx.path, p);
    log(`I0-9 getElementCounts for all ${ctx.pageCount} pages: ${Date.now() - t} ms`);
    const [els, ms2] = await timed(() => PluginFileAPI.getElements(ctx.page, ctx.path));
    const arr = unwrap<any[]>('getElements', els) ?? [];
    log(`I0-9 compare: getElements(page ${ctx.page}) ${arr.length} elements in ${ms2} ms`);
    for (const el of arr) await el?.recycle?.();
  } catch (e) {
    log('I0-9 error', msg(e));
  }

  // I0-5 private folders
  try {
    const dir = await PluginManager.getPluginDirPath();
    log('I0-5 PluginManager.getPluginDirPath =>', dir);
    log('I0-5 Kotlin folders =>', await I2File.privateDirs(dir ?? null));
  } catch (e) {
    log('I0-5 error', msg(e));
  }
  log('1 Read done.');
}

// ---------------------------------------------------------------- 2 Write (open note)

async function probeWriteOpen(): Promise<void> {
  lastProbe = '2 Write open note';
  log('=== 2 Write keywords into the OPEN note (I0-2) ===');
  const ctx = await openNote();
  if (!ctx) return;
  log('saveCurrentNote =>', await PluginNoteAPI.saveCurrentNote());
  log('before:', kwLine(await keywords(ctx.path, ctx.pageCount)));
  for (const text of ['SR-IDX-A', 'SR-IDX-B']) {
    try {
      log(`insertKeyWord(path, page=${ctx.page}, "${text}") =>`, await PluginFileAPI.insertKeyWord(ctx.path, ctx.page, text));
    } catch (e) {
      log(`insertKeyWord "${text}" error`, msg(e));
    }
  }
  log('after (file read):', kwLine(await keywords(ctx.path, ctx.pageCount)));
  log(`2 NOW: close the spike. Open this note's keyword list. Are SR-IDX-A and SR-IDX-B there, and on which page (you are on page ${ctx.page + 1})? Reopen the spike and tap "seen" / "not seen" (+ say the page in chat).`);
  log('2 THEN: if not seen, tap "reloadFile", close, look again, reopen, tap "seen" / "not seen" and whether the page jumped.');
  log('2 THEN: write a short stroke on the page, close the note, open it again, open the spike, tap "kept after save" or "lost after save".');
}

async function probeReload(): Promise<void> {
  lastProbe = 'reloadFile';
  try {
    log('reloadFile =>', await PluginCommAPI.reloadFile());
    log('reloadFile: close the spike, look (keywords? same page?), reopen, tap the matching buttons');
  } catch (e) {
    log('reloadFile error', msg(e));
  }
}

// ---------------------------------------------------------------- 3 Delete

async function probeDelete(): Promise<void> {
  lastProbe = '3 Delete';
  log('=== 3 deleteKeyWord: index semantics (I0-1), FILE:DELETE (I0-3), rename of a lasso keyword ===');
  const ctx = await openNote();
  if (!ctx) return;
  log('saveCurrentNote =>', await PluginNoteAPI.saveCurrentNote());
  let list = await keywords(ctx.path, ctx.pageCount);
  log('before:', kwLine(list));
  const a = list.find(k => k.keyword === 'SR-IDX-A');
  if (!a) return log('STOP: no SR-IDX-A. Run "2 Write" first.');

  log(`hasPermission DELETE => ${await PluginManager.hasPermission(DELETE)} (FILE:DELETE declared in PluginConfig, not asked yet)`);
  const tryDelete = async (label: string) => {
    try {
      const r: any = await PluginFileAPI.deleteKeyWord(ctx.path, a.page, a.index);
      log(`${label} deleteKeyWord(path, page=${a.page}, index=${a.index}) =>`, r);
      return !!r?.success;
    } catch (e) {
      log(`${label} deleteKeyWord error`, msg(e));
      return false;
    }
  };
  let ok = await tryDelete('I0-3 without asking DELETE:');
  if (!ok) {
    log('I0-3 asking FILE:DELETE now');
    if (await ensure(DELETE)) ok = await tryDelete('I0-3 after DELETE granted:');
  }
  list = await keywords(ctx.path, ctx.pageCount);
  log('after:', kwLine(list));
  const leftA = list.some(k => k.keyword === 'SR-IDX-A');
  const leftB = list.some(k => k.keyword === 'SR-IDX-B');
  log(`I0-1 RESULT index ${a.index} deleted ${!leftA && leftB ? 'SR-IDX-A (the index from getKeyWords is right as given)' : leftA && !leftB ? 'SR-IDX-B (off by one!)' : leftA && leftB ? 'nothing' : 'both?!'}`);

  // Rename of the lasso-made keyword: insert the new text first, then delete the old (use-cases §2.1).
  const sr2 = list.find(k => k.keyword?.trim().toUpperCase() === LASSO_KEYWORD);
  if (sr2) {
    try {
      log(`rename: insertKeyWord(page=${sr2.page}, "SR2-renamed") =>`, await PluginFileAPI.insertKeyWord(ctx.path, sr2.page, 'SR2-renamed'));
      const fresh = (await keywords(ctx.path, ctx.pageCount)).find(k => k.keyword === sr2.keyword && k.page === sr2.page);
      if (fresh) log(`rename: deleteKeyWord(page=${fresh.page}, index=${fresh.index}) =>`, await PluginFileAPI.deleteKeyWord(ctx.path, fresh.page, fresh.index));
      log('after rename:', kwLine(await keywords(ctx.path, ctx.pageCount)));
      log('3 NOW: close the spike, open the keyword list. Does "SR2-renamed" show the lasso picture the old "SR2" had? Reopen, tap "picture kept" / "picture lost".');
    } catch (e) {
      log('rename error', msg(e));
    }
  } else {
    log(`rename skipped: no "${LASSO_KEYWORD}" keyword (lasso-made, page 2)`);
  }
}

// ---------------------------------------------------------------- 4 Closed note

async function findClosedNote(): Promise<string | null> {
  if (closedNotePath) return closedNotePath;
  const r = await I2File.listNotes('Note');
  const hit = (r.notes as any[]).find(n => String(n.path).endsWith(`/${CLOSED_NAME}`));
  closedNotePath = hit?.path ?? null;
  if (!closedNotePath) log(`STOP: no ${CLOSED_NAME} below Note/. Create a note with that name (≥ 2 pages).`);
  return closedNotePath;
}

async function probeClosed(): Promise<void> {
  lastProbe = '4 Closed note';
  log('=== 4 Keyword into a CLOSED note (I0-4) ===');
  const path = await findClosedNote();
  if (!path) return;
  const pageCount = unwrap<number>('getNoteTotalPageNum', await PluginFileAPI.getNoteTotalPageNum(path));
  log(`${path} · ${pageCount} pages`);
  log('before:', kwLine(await keywords(path, pageCount)));
  const text = `SR-CLOSED-${new Date().toISOString().slice(11, 16).replace(':', '')}`;
  try {
    log(`insertKeyWord(path, page=1, "${text}") =>`, await PluginFileAPI.insertKeyWord(path, 1, text));
  } catch (e) {
    log('insertKeyWord error', msg(e));
  }
  log('after (file read right away):', kwLine(await keywords(path, pageCount)));
  log(`4 NOW: tap "5 openFile" (opens ${CLOSED_NAME} on page 2), or open it yourself. Is "${text}" in its keyword list, on page 1 or page 2? Tap "seen" / "not seen" there (+ the page in chat).`);
}

// ---------------------------------------------------------------- 5 openFile

async function probeOpenFile(): Promise<void> {
  lastProbe = '5 openFile';
  log('=== 5 openFile (I0-6) ===');
  const path = await findClosedNote();
  if (!path) return;
  try {
    log(`openFile(${CLOSED_NAME}, page index 1) =>`, await PluginFileAPI.openFile(path, 1));
  } catch (e) {
    log('openFile error', msg(e));
  }
  log('5 Closing the plugin view in 0.5 s. Which note and which page are on screen? Open the spike there and tap "opened at p. 2" / "other page" / "not opened".');
  await flushReport();
  setTimeout(() => PluginManager.closePluginView(), 500);
}

// ---------------------------------------------------------------- 6 Folder timing + copy

async function probeFolder(): Promise<void> {
  lastProbe = '6 Folder';
  log(`=== 6 Folder timing over Note/ (I0-7) and copying the largest note (I0-10), up to ${MAX_NOTES} notes ===`);
  const listing = await I2File.listNotes('Note');
  const all = listing.notes as Array<{path: string; size: number; mtimeMs: number}>;
  log(`I0-7 listNotes(Note, recursive): ${all.length} notes in ${listing.dirs} folders, ${Math.round(listing.ms)} ms`);
  const sample = all.slice(0, MAX_NOTES);
  const t: Record<string, {n: number; ms: number; max: number}> = {};
  const add = (k: string, ms: number) => {
    const e = (t[k] = t[k] ?? {n: 0, ms: 0, max: 0});
    e.n++;
    e.ms += ms;
    e.max = Math.max(e.max, ms);
  };
  let pages = 0, kws = 0, titles = 0, failed = 0;
  const start = Date.now();
  for (const [i, n] of sample.entries()) {
    try {
      const [pc, ms1] = await timed(() => PluginFileAPI.getNoteTotalPageNum(n.path));
      add('getNoteTotalPageNum', ms1);
      const count = unwrap<number>('pages', pc) ?? 0;
      pages += count;
      const [k, ms2] = await timed(() => PluginFileAPI.getKeyWords(n.path, range(count)));
      add('getKeyWords', ms2);
      kws += (unwrap<any[]>('kw', k) ?? []).length;
      const [ti, ms3] = await timed(() => PluginFileAPI.getTitles(n.path, range(count)));
      add('getTitles', ms3);
      titles += (unwrap<any[]>('titles', ti) ?? []).length;
      const [, ms4] = await timed(() => PluginFileAPI.searchFiveStars(n.path));
      add('searchFiveStars', ms4);
    } catch (e) {
      failed++;
      if (failed <= 3) log(`read failed for ${n.path}:`, msg(e));
    }
    if ((i + 1) % 20 === 0) log(`… ${i + 1} of ${sample.length} notes, ${Date.now() - start} ms`);
  }
  log(`I0-7 RESULT ${sample.length} notes, ${pages} pages, ${kws} keywords, ${titles} titles, ${failed} failed, total ${Date.now() - start} ms`);
  for (const [k, e] of Object.entries(t)) log(`I0-7   ${k}: avg ${Math.round(e.ms / e.n)} ms, max ${e.max} ms, sum ${e.ms} ms`);

  const largest = [...all].sort((a, b) => b.size - a.size)[0];
  if (largest) {
    try {
      const r = await I2File.copyNoteTest(largest.path);
      log(`I0-10 copy largest note (${(largest.size / 1e6).toFixed(1)} MB, ${largest.path}) => ${Math.round(r.ms)} ms, same size: ${r.sameSize}, free space ${(r.freeBytes / 1e9).toFixed(1)} GB`);
      log('I0-10 cleanup =>', await I2File.deleteSpikeBackups());
    } catch (e) {
      log('I0-10 error', msg(e));
    }
  }
}

// ---------------------------------------------------------------- 7 Frames

function probeFrames(): void {
  lastProbe = '7 Frames';
  log('=== 7 //# sourceURL in Hermes stack frames (I0-8) ===');
  const LIB = [
    'function inner(x) {',
    '  if (x > 1) throw new Error("lib boom");', // line 2 of the library
    '  return x;',
    '}',
    'exports.inner = inner;',
  ].join('\n');
  const SCRIPT = ['// line 1', '// line 2', 'return lib.inner(5);'].join('\n'); // the call is on line 3
  for (const withUrl of [true, false]) {
    const tag = withUrl ? '[sourceURL]' : '[plain]';
    try {
      const exp: any = {};
      // eslint-disable-next-line no-new-func
      new Function('exports', LIB + (withUrl ? '\n//# sourceURL=sr-library-std.js' : ''))(exp);
      // eslint-disable-next-line no-new-func
      new Function('lib', SCRIPT + (withUrl ? '\n//# sourceURL=sr-script-script.js' : ''))(exp);
      log(tag, 'no error?!');
    } catch (e) {
      log(`I0-8 ${tag} stack (expect library line 2, script line 3):`, String((e as Error)?.stack ?? e).split('\n').slice(0, 5).join(' / '));
    }
  }
}

// ---------------------------------------------------------------- Cleanup

async function probeCleanup(): Promise<void> {
  lastProbe = 'Cleanup';
  log('=== Cleanup: removes keywords starting with "SR-" and "SR2-renamed" from both test notes ===');
  const targets: string[] = [];
  const ctx = await openNote();
  if (ctx) {
    await PluginNoteAPI.saveCurrentNote();
    targets.push(ctx.path);
  }
  const closed = await findClosedNote();
  if (closed) targets.push(closed);
  for (const path of targets) {
    const pageCount = unwrap<number>('pages', await PluginFileAPI.getNoteTotalPageNum(path));
    for (let guard = 0; guard < 20; guard++) {
      const k = (await keywords(path, pageCount)).find(x => x.keyword?.startsWith('SR-') || x.keyword === 'SR2-renamed');
      if (!k) break;
      log(`delete "${k.keyword}" p=${k.page} i=${k.index} =>`, await PluginFileAPI.deleteKeyWord(path, k.page, k.index));
    }
    log(`${path}:`, kwLine(await keywords(path, pageCount)));
  }
}

// ---------------------------------------------------------------- UI

function Button({label, onPress, primary}: {label: string; onPress: () => void; primary?: boolean}) {
  return (
    <Pressable onPress={onPress} style={[styles.pill, primary && styles.primary]}>
      <Text style={[styles.pillText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>
  );
}

const OBSERVED = ['seen', 'not seen', 'page jumped', 'kept after save', 'lost after save', 'picture kept', 'picture lost', 'opened at p. 2', 'other page', 'not opened'];

function App(): React.JSX.Element {
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const l = () => setTick(t => t + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  const run = (fn: () => Promise<void> | void) => async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      log('UNCAUGHT', msg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.bar}>
        <Text style={styles.barTitle}>SuperRunner I0 spike{busy ? ' · running…' : ''}</Text>
        <Pressable onPress={() => PluginManager.closePluginView()}>
          <Text style={styles.barTitle}>✕</Text>
        </Pressable>
      </View>
      <View style={styles.row}>
        <Button primary label="1 Read" onPress={run(probeRead)} />
        <Button primary label="2 Write" onPress={run(probeWriteOpen)} />
        <Button label="reloadFile" onPress={run(probeReload)} />
        <Button primary label="3 Delete" onPress={run(probeDelete)} />
        <Button primary label="4 Closed" onPress={run(probeClosed)} />
        <Button primary label="5 openFile" onPress={run(probeOpenFile)} />
        <Button primary label="6 Folder" onPress={run(probeFolder)} />
        <Button primary label="7 Frames" onPress={run(probeFrames)} />
        <Button label="Cleanup" onPress={run(probeCleanup)} />
      </View>
      <View style={styles.row}>
        <Text style={styles.hint}>Observed:</Text>
        {OBSERVED.map(o => (
          <Button key={o} label={o} onPress={() => log(`OBSERVED after "${lastProbe}": ${o}`)} />
        ))}
      </View>
      <ScrollView style={styles.log}>
        {lines.map((l, i) => (
          <Text key={i} style={styles.line}>{l}</Text>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#ffffff'},
  bar: {height: 40, backgroundColor: '#000000', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16},
  barTitle: {color: '#ffffff', fontSize: 17, fontWeight: '700'},
  row: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingHorizontal: 12, paddingTop: 10},
  hint: {fontSize: 15, marginRight: 8, opacity: 0.6},
  pill: {borderWidth: 1, borderColor: '#000000', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, marginBottom: 6},
  primary: {backgroundColor: '#000000'},
  pillText: {fontSize: 15, fontWeight: '600', color: '#000000'},
  primaryText: {color: '#ffffff'},
  log: {flex: 1, margin: 12, borderTopWidth: 1, borderColor: '#dddddd'},
  line: {fontSize: 13, fontFamily: 'monospace', paddingVertical: 2},
});

export default App;
