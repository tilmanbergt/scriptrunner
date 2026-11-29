/**
 * SuperRunner S0 spike - throwaway. Answers the three S0 questions of
 * docs/dev/history/technical-design-mvp.md §7:
 *   P1  Does Hermes in PluginHost run script source at runtime (`new Function`, async body)?
 *   P2  Can the plugin list, read and write files below EXPORT/SuperRunner (and does the host
 *       enforce FILE:READ for native java.io reads)?
 *   P3  Which note-write call shows a new element on the open note, and is reloadFile needed?
 * Every result line goes to the screen, to logcat (tag ReactNativeJS, prefix [S0]) and, once
 * writing works, to EXPORT/SuperRunner/Logs/s0-report-<time>.txt.
 */
import React, {useEffect, useState} from 'react';
import {NativeModules, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {FileUtils, PluginCommAPI, PluginFileAPI, PluginManager, PluginNoteAPI} from 'sn-plugin-lib';

declare const HermesInternal: any;

const S0File: any = NativeModules.S0File;
const STORAGE = '/storage/emulated/0';
const ROOT = `${STORAGE}/EXPORT/SuperRunner`;
const SCRIPTS = `${ROOT}/Scripts`;
const LOGS = `${ROOT}/Logs`;
const READ = 'plugin.permission.FILE:READ';
const WRITE = 'plugin.permission.FILE:WRITE';

const SAMPLE_SCRIPT = [
  '// @name Hello',
  'const n = sn.note();',
  'sn.log("hello from a file script, note:", n.name, "page", n.page + 1, "of", n.pageCount);',
  'return n.pageCount;',
].join('\n');

// Module-level, so results survive closing and reopening the plugin view (P3 needs that).
const lines: string[] = [];
const listeners = new Set<() => void>();
const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
const reportFile = `${LOGS}/s0-report-${stamp}.txt`;
let reportWritable = false;
let pending: string[] = [];

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function show(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function log(...args: unknown[]): void {
  const line = `${new Date().toISOString().slice(11, 19)} ${args.map(show).join(' ')}`;
  lines.push(line);
  console.log('[S0]', line);
  pending.push(line);
  listeners.forEach(l => l());
  void flushReport();
}

async function flushReport(): Promise<void> {
  if (!reportWritable || !S0File || pending.length === 0) return;
  const text = pending.join('\n') + '\n';
  pending = [];
  try {
    await S0File.appendText(reportFile, text);
  } catch (e) {
    console.log('[S0] report append failed', msg(e));
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

const {transformScript, __co} = require('./scriptTransform');

type Engine = 'gen' | 'sval';

/**
 * v2 execution shape: Hermes' runtime compiler rejects async functions (S0 v1, P1b), so the
 * script's async/await is rewritten to generators (scriptTransform.js) and run by new Function;
 * 'sval' runs the untouched source in the sval interpreter instead, for comparison.
 */
function runScript(source: string, sn: unknown, timeoutMs = 5000, engine: Engine = 'gen'): Promise<unknown> {
  if (engine === 'sval') {
    const Sval = require('sval').default ?? require('sval');
    const interpreter = new Sval({ecmaVer: 'latest', sourceType: 'script'});
    interpreter.import({sn});
    interpreter.run(`exports.done = (async () => {\n${source}\n})();`);
    return withTimeout(Promise.resolve(interpreter.exports.done), timeoutMs, 'script');
  }
  const body = transformScript(source);
  // eslint-disable-next-line no-new-func
  const fn = new Function('sn', '__co', 'globalThis', 'global', 'require', '__r', 'nativeModuleProxy', body);
  return withTimeout(Promise.resolve(fn.call(undefined, sn, __co)), timeoutMs, 'script');
}

function testSn() {
  return Object.freeze({
    log: (...a: unknown[]) => log('  sn.log:', ...a),
    elements: (p: number) => new Promise(r => setTimeout(() => r([p, p]), 5)),
  });
}

const RICH_SCRIPT = [
  'async function count(p) { const els = await sn.elements(p); return els.length; }',
  'const each = async (p) => (await sn.elements(p)).length * 10;',
  'let total = 0;',
  'for (let p = 0; p < 3; p++) total += await count(p);',
  'const all = await Promise.all([1, 2].map(async p => await each(p)));',
  'try { await Promise.reject(new Error("boom")); } catch (e) { sn.log("caught", e.message); }',
  'return [total, all];',
].join('\n');

// ---------------------------------------------------------------- P1 eval

async function probeEval(): Promise<void> {
  log('=== P1 eval (v2: async/await rewritten to generators) ===');
  try {
    const props = typeof HermesInternal !== 'undefined' ? HermesInternal?.getRuntimeProperties?.() : null;
    log('P1 engine', props ?? 'no HermesInternal (not Hermes?)');
  } catch (e) {
    log('P1 engine read failed', msg(e));
  }
  try {
    // eslint-disable-next-line no-new-func
    log('P1a generators in new Function =>', new Function('return (function* () { yield 7; })().next().value')(), '(expect 7)');
  } catch (e) {
    log('P1a FAIL generators unsupported too:', msg(e), '-> only sval is left');
  }
  for (const engine of ['gen', 'sval'] as Engine[]) {
    const tag = `[${engine}]`;
    try {
      const r = await runScript('const x = await Promise.resolve(20);\nsn.log("inside script, x =", x);\nreturn x + 22;', testSn(), 5000, engine);
      log(`P1b ${tag} await at top level =>`, r, '(expect 42)');
    } catch (e) {
      log(`P1b ${tag} FAIL:`, msg(e));
    }
    try {
      log(`P1c ${tag} async functions, arrows, Promise.all, try/catch =>`, await runScript(RICH_SCRIPT, testSn(), 5000, engine), '(expect [6,[20,20]])');
    } catch (e) {
      log(`P1c ${tag} FAIL:`, msg(e));
    }
    try {
      await runScript('sn.log("line 1");\nconst a = 1;\nnull.boom; // script line 3\n', testSn(), 5000, engine);
    } catch (e) {
      log(`P1d ${tag} runtime error:`, msg(e));
      log(`P1d ${tag} stack head:`, ((e as Error)?.stack ?? '(none)').split('\n').slice(0, 3).join(' | '));
      log(`P1d ${tag} note: the error is on script line 3 - read the offset from the stack head`);
    }
    try {
      await runScript('sn.log(1);\nconst a = ;\n', testSn(), 5000, engine);
    } catch (e) {
      log(`P1e ${tag} syntax error (script line 2) =>`, msg(e));
    }
    try {
      const r = await runScript(
        'let leak; try { leak = typeof Function("return this")(); } catch (e) { leak = "blocked: " + e.message; }\n' +
          'return { globalThis: typeof globalThis, require: typeof require, functionReturnThis: leak };',
        testSn(), 5000, engine,
      );
      log(`P1f ${tag} shadowing =>`, r);
    } catch (e) {
      log(`P1f ${tag} FAIL:`, msg(e));
    }
    try {
      const t0 = Date.now();
      const r = await runScript('let s = 0;\nfor (let i = 0; i < 1000000; i++) s += i % 7;\nreturn s;', testSn(), 30000, engine);
      log(`P1g ${tag} 1e6 loop =>`, r, `in ${Date.now() - t0} ms`);
    } catch (e) {
      log(`P1g ${tag} FAIL:`, msg(e));
    }
    try {
      await runScript('await new Promise(() => {});', testSn(), 2000, engine);
      log(`P1h ${tag} FAIL: hanging script was not stopped`);
    } catch (e) {
      log(`P1h ${tag} time limit =>`, msg(e), '(expect "script timed out after 2000 ms")');
    }
  }
  log('P1 done');
}

// ---------------------------------------------------------------- P2 files

async function permissionState(name: string): Promise<number> {
  try {
    return Number(await withTimeout(PluginManager.hasPermission(name), 8000, `hasPermission ${name}`));
  } catch (e) {
    log('P2 hasPermission error', name, msg(e));
    return -9;
  }
}

async function ask(name: string): Promise<number> {
  const before = await permissionState(name);
  log('P2 hasPermission', name, '=>', before);
  if (before > 0) return before;
  const r = Number(await PluginManager.requestPermission(name, `SuperRunner S0 spike needs ${name}`));
  log('P2 requestPermission', name, '=>', r, '(0 no, 1 this time, 2 always, -1 cancel)');
  return r;
}

async function probeFiles(): Promise<void> {
  log('=== P2 files ===');
  if (!S0File) {
    log('P2 FAIL: native module S0File not registered (MainApplication add(S0FilePackage())?)');
    return;
  }
  // P2a: does the host stop a native java.io read when FILE:READ isn't granted yet?
  const readBefore = await permissionState(READ);
  log('P2a FILE:READ before asking =>', readBefore);
  try {
    const names = await S0File.probeList(`${STORAGE}/Note`);
    log(`P2a native list of Note/ with READ=${readBefore} =>`, `${names.length} entries`, names.slice(0, 5));
  } catch (e) {
    log(`P2a native list of Note/ with READ=${readBefore} refused:`, msg(e));
  }
  const read = await ask(READ);
  const write = await ask(WRITE);
  try {
    log('P2b FileUtils.getExportPath =>', await FileUtils.getExportPath());
  } catch (e) {
    log('P2b getExportPath error', msg(e));
  }
  if (write > 0) {
    for (const dir of [ROOT, SCRIPTS, LOGS]) {
      try {
        log('P2c S0File.ensureDir', dir, '=>', await S0File.ensureDir(dir));
      } catch (e) {
        log('P2c ensureDir error', dir, msg(e));
      }
    }
    reportWritable = true;
    log('P2 report file:', reportFile);
    await flushReport();
  } else {
    log('P2c no FILE:WRITE - folders not created, report stays on screen');
  }
  try {
    const listed = await FileUtils.listFiles(SCRIPTS);
    log('P2d FileUtils.listFiles(Scripts) =>', listed);
  } catch (e) {
    log('P2d FileUtils.listFiles error', msg(e));
  }
  let scripts: string[] = [];
  try {
    scripts = (await S0File.listDir(SCRIPTS)).filter((n: string) => n.endsWith('.js'));
    log('P2e S0File.listDir(Scripts) .js =>', scripts);
  } catch (e) {
    log('P2e listDir error', msg(e));
  }
  if (scripts.length === 0 && write > 0) {
    try {
      await S0File.writeText(`${SCRIPTS}/hello.js`, SAMPLE_SCRIPT);
      scripts = ['hello.js'];
      log('P2f wrote sample Scripts/hello.js');
    } catch (e) {
      log('P2f write sample error', msg(e));
    }
  }
  if (read <= 0 || scripts.length === 0) {
    log('P2 stop: no READ grant or no script');
    return;
  }
  const file = `${SCRIPTS}/${scripts[0]}`;
  try {
    const source: string | null = await S0File.readText(file);
    log('P2g readText', file, '=>', source == null ? 'missing' : `${source.length} chars, first line: ${source.split('\n')[0]}`);
    if (source == null) return;
    const ctx = await currentContext();
    const sn = Object.freeze({
      log: (...a: unknown[]) => log('  sn.log:', ...a),
      note: () => Object.freeze({name: ctx.path.split('/').pop(), page: ctx.page, pageCount: ctx.pageCount}),
    });
    log('P2h run file script =>', await runScript(source, sn));
  } catch (e) {
    log('P2g/h FAIL', msg(e));
  }
  try {
    await S0File.appendText(`${STORAGE}/Note/s0-should-not-exist.txt`, 'x');
    log('P2i FAIL: root lock let a write into Note/ through');
  } catch (e) {
    log('P2i root lock refused write into Note/ =>', msg(e), '(expected)');
  }
  log('P2 done');
}

// ---------------------------------------------------------------- P3 note writes

interface Ctx { path: string; page: number; pageCount: number }

async function currentContext(): Promise<Ctx> {
  const p: any = await PluginCommAPI.getCurrentFilePath();
  const n: any = await PluginCommAPI.getCurrentPageNum();
  const path = p?.result ?? '';
  const c: any = path ? await PluginFileAPI.getNoteTotalPageNum(path) : null;
  return {path, page: Number(n?.result ?? 0), pageCount: Number(c?.result ?? 0)};
}

function square(x: number, y: number, size = 120) {
  return [
    {x, y},
    {x: x + size, y},
    {x: x + size, y: y + size},
    {x, y: y + size},
    {x, y},
  ];
}

async function countElements(path: string, page: number): Promise<number> {
  const r: any = await PluginFileAPI.getElements(page, path);
  const els: any[] = r?.result ?? [];
  for (const el of els) {
    try { await el?.recycle?.(); } catch { /* spike */ }
  }
  return els.length;
}

async function geoElement(page: number, geometry: object): Promise<any> {
  const r: any = await PluginCommAPI.createElement(700);
  if (!r?.success || !r.result) throw new Error(`createElement(700) failed: ${show(r?.error)}`);
  const el = r.result;
  el.pageNum = page;
  el.layerNum = 0;
  el.geometry = geometry;
  return el;
}

function geoFor(penInfo: any, x: number) {
  return {
    type: 'GEO_polygon',
    points: square(x, 220),
    penColor: penInfo.color,
    penType: penInfo.type,
    penWidth: penInfo.width,
    showLassoAfterInsert: false,
    ellipseCenterPoint: null,
    ellipseMajorAxisRadius: 0,
    ellipseMinorAxisRadius: 0,
    ellipseAngle: 0,
  };
}

/** One variant per tap (v2), so what you see after closing the spike belongs to exactly one call. */
async function probeVariant(variant: 'A' | 'B' | 'C'): Promise<void> {
  const ctx = await currentContext();
  if (!ctx.path.endsWith('.note')) {
    log('P3 stop: open a TEST note (not a PDF) and start the spike from there');
    return;
  }
  const pen: any = await PluginCommAPI.getPenInfo();
  const penInfo = pen?.result ?? {type: 10, color: 0, width: 400};
  log(`=== P3-${variant} on page ${ctx.page + 1} of ${ctx.pageCount} (getCurrentPageNum = ${ctx.page}, 0-based) ===`);
  log(`P3-${variant} elements before (file read) =>`, await countElements(ctx.path, ctx.page));
  try {
    if (variant === 'A') {
      log('P3-A PluginCommAPI.insertGeometry, left square x=100 =>', await PluginCommAPI.insertGeometry(geoFor(penInfo, 100)));
    } else if (variant === 'B') {
      const el = await geoElement(ctx.page, geoFor(penInfo, 400));
      log('P3-B PluginCommAPI.insertPageElements, middle square x=400 =>', await PluginCommAPI.insertPageElements([el], ctx.page, null));
    } else {
      log('P3-C saveCurrentNote =>', await PluginNoteAPI.saveCurrentNote());
      const el = await geoElement(ctx.page, geoFor(penInfo, 700));
      log('P3-C PluginFileAPI.insertElements, right square x=700 =>', await PluginFileAPI.insertElements(ctx.path, ctx.page, [el]));
    }
  } catch (e) {
    log(`P3-${variant} error`, msg(e));
  }
  log(`P3-${variant} elements after (file read) =>`, await countElements(ctx.path, ctx.page));
  log(`P3-${variant} NOW: close the spike WITHOUT turning the page, look, reopen, tap "seen now" or "not seen".`);
}

async function probeReload(): Promise<void> {
  try {
    log('P3-R PluginCommAPI.reloadFile =>', await PluginCommAPI.reloadFile());
    log('P3-R close the spike, look, reopen, tap "seen now" or "not seen" (it counts as after reload)');
  } catch (e) {
    log('P3-R error', msg(e));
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

  const run = (fn: () => Promise<void>) => async () => {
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
        <Text style={styles.barTitle}>SuperRunner S0 spike{busy ? ' · running…' : ''}</Text>
        <Pressable onPress={() => PluginManager.closePluginView()}>
          <Text style={styles.barTitle}>✕</Text>
        </Pressable>
      </View>
      <View style={styles.row}>
        <Button primary label="P1 eval" onPress={run(probeEval)} />
        <Button primary label="P2 files" onPress={run(probeFiles)} />
        <Button primary label="P3-A" onPress={run(() => probeVariant('A'))} />
        <Button primary label="P3-B" onPress={run(() => probeVariant('B'))} />
        <Button primary label="P3-C" onPress={run(() => probeVariant('C'))} />
        <Button label="reloadFile" onPress={run(probeReload)} />
      </View>
      <View style={styles.row}>
        <Text style={styles.hint}>The last square:</Text>
        <Button label="seen now" onPress={() => log('P3 OBSERVED: the last square is visible')} />
        <Button label="not seen" onPress={() => log('P3 OBSERVED: the last square is NOT visible')} />
        <Button label="after reopening note: all 3 there" onPress={() => log('P3 OBSERVED: after reopening the note, A, B and C are all there')} />
        <Button label="after reopening note: some missing" onPress={() => log('P3 OBSERVED: after reopening the note, some squares are missing (say which in chat)')} />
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
