/**
 * The bundled examples (docs/dev/history/technical-design-examples-and-parsing.md §5): SuperRunner writes
 * them to EXPORT/SuperRunner/Scripts/Examples and Data/Examples, always overwriting what has the same
 * name. Never anywhere else: the native module refuses every other place (SuperRunnerPaths.exampleFile).
 * They are written on first start and whenever the bundle differs from the one last written (a new plugin
 * version, or changed examples), and from Settings. Without FILE:WRITE nothing happens; the next start
 * tries again.
 */
import pluginConfig from '../../PluginConfig.json';
import {EXAMPLES} from '../generated/examples';
import {EXAMPLES_FOLDER} from '../domain/limits';
import {FILE_WRITE_PERMISSION, hasPluginPermission} from '../supernote/pluginPermissions';
import {listScripts, writeExampleFile} from '../supernote/superRunnerFile';
import {errorMessage} from '../utils/errorMessage';
import {log, logError} from '../utils/log';
import {sha256Hex} from '../domain/sha256';
import {examplesWrittenFor, markExamplesWritten} from './settingsStore';

export interface ExamplesResult {
  ok: boolean;
  /** Files written before a failure stopped the batch (all of them when ok). */
  written: number;
  /** One line for the person: what was written, or why not. */
  message: string;
  /** Examples in Scripts/Examples that the bundle no longer has; they are left in place (§14, decision 1). */
  leftOver: string[];
}

/** Which bundle this is: "<plugin version> <first 12 hex digits of its sha256>". */
export function examplesStamp(): string {
  return `${pluginConfig.versionName} ${EXAMPLES.sha256.slice(0, 12)}`;
}

let bundledShas: Map<string, string> | null = null;

/**
 * Whether `file` ("Examples/<name>") holds exactly the bundled example (by sha256): then it isn't flagged
 * "new" in the list. An example edited on a computer is flagged like any other script.
 */
export function isBundledExample(file: string, sha256: string | null): boolean {
  if (!bundledShas) {bundledShas = new Map(EXAMPLES.scripts.map(s => [`${EXAMPLES_FOLDER}/${s.name}`, sha256Hex(s.text)]));}
  return sha256 !== null && bundledShas.get(file) === sha256;
}

/** Whether the examples on the device aren't this bundle's (none written yet, or another version). Needs loaded settings. */
export function examplesDue(): boolean {
  return examplesWrittenFor() !== examplesStamp();
}

const listeners = new Set<() => void>();

/** Called after examples were written, so the Scripts list can reload. */
export function subscribeExamples(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let writing: Promise<ExamplesResult> | null = null;

/**
 * Writes every bundled example, replacing files with the same names. Stops at the first failure and says
 * which file; the stamp is stored only when all were written, so the next start tries again.
 */
export function writeExamples(reason: 'first start' | 'update' | 'settings'): Promise<ExamplesResult> {
  if (!writing) {
    writing = doWrite(reason).finally(() => {
      writing = null;
    });
  }
  return writing;
}

async function doWrite(reason: string): Promise<ExamplesResult> {
  if (!(await hasPluginPermission(FILE_WRITE_PERMISSION))) {
    return {ok: false, written: 0, message: "Examples not written: writing isn't allowed.", leftOver: []};
  }
  const files = [
    ...EXAMPLES.scripts.map(f => ({kind: 'script' as const, ...f, shown: `Scripts/${EXAMPLES_FOLDER}/${f.name}`})),
    ...EXAMPLES.data.map(f => ({kind: 'data' as const, ...f, shown: `Data/${EXAMPLES_FOLDER}/${f.name}`})),
  ];
  let written = 0;
  for (const f of files) {
    try {
      await writeExampleFile(f.kind, f.name, f.text);
      written++;
    } catch (e) {
      logError(`writeExamples (${reason}): ${f.shown} not written`, errorMessage(e));
      return {ok: false, written, message: `Examples not written: ${f.shown}: ${errorMessage(e)}`, leftOver: []};
    }
  }
  await markExamplesWritten(examplesStamp());
  const leftOver = await leftOverExamples();
  const scripts = EXAMPLES.scripts.length;
  const data = EXAMPLES.data.length;
  const message = `${scripts} example script${scripts === 1 ? '' : 's'} and ${data} data file${data === 1 ? '' : 's'} written.`;
  log(`writeExamples (${reason}):`, message, leftOver.length ? `No longer bundled, left in place: ${leftOver.join(', ')}` : '');
  listeners.forEach(l => l());
  return {ok: true, written, message, leftOver};
}

/** Scripts in Scripts/Examples that aren't in this bundle (best effort: [] when listing fails). */
async function leftOverExamples(): Promise<string[]> {
  try {
    const bundled = new Set(EXAMPLES.scripts.map(s => `${EXAMPLES_FOLDER}/${s.name}`));
    return (await listScripts()).map(s => s.name).filter(n => n.startsWith(`${EXAMPLES_FOLDER}/`) && !bundled.has(n));
  } catch {
    return [];
  }
}

/**
 * At start, after the settings are loaded: writes the examples when they are due and FILE:WRITE is
 * granted (never asks for it). Resolves null when nothing was due or allowed.
 */
export async function writeExamplesIfDue(): Promise<ExamplesResult | null> {
  if (!examplesDue()) {return null;}
  if (!(await hasPluginPermission(FILE_WRITE_PERMISSION))) {return null;}
  return writeExamples(examplesWrittenFor() === null ? 'first start' : 'update');
}

/** Test helper. */
export function resetExamplesForTests(): void {
  writing = null;
  listeners.clear();
}
