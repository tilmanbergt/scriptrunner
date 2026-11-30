/**
 * The scripts in EXPORT/SuperRunner/Scripts, for the Scripts screen: name and description from the
 * header, the source, and whether the script would even start (syntax and rewrite checked up
 * front, so a broken script shows "● error" in the list instead of failing at Run).
 *
 * Checking a script parses it twice (transform, Hermes warnings), which is slow on the device. So the
 * entries are kept in memory, outside the screen, by file name, size and modified time: a later load lists
 * the folder and checks only new or changed files (`fresh` checks all again: the Reload link).
 */
import {ParamDef, parseParams} from '../domain/params';
import {Rights} from '../domain/rights';
import {fallbackName, isExampleFile, parseRights, parseScriptHeader, parseUses} from '../domain/scriptHeader';
import {ensureFolders, listScripts, PermissionMissing, readScript} from '../supernote/superRunnerFile';
import {sha256Hex} from '../domain/sha256';
import {errorMessage} from '../utils/errorMessage';
import {prepareLibraries} from './libraries';
import {SN_VERSION} from './snApi';
import {transformScript} from './scriptTransform';
import {HermesWarning, scriptWarnings} from './hermesWarnings';

export interface ScriptEntry {
  /** "find-pages.js", or "Examples/find-pages.js" for a bundled example. */
  file: string;
  /** A bundled example in Scripts/Examples, replaced when SuperRunner writes the examples again. */
  example: boolean;
  name: string;
  desc: string | null;
  size: number;
  mtimeMs: number;
  source: string | null;
  /** Why it won't start (read failed, syntax, a broken rights line), or null. */
  problem: string | null;
  /** What the script declares (null when its header is broken or unreadable). */
  rights: Rights | null;
  /** sha256 of the source (null when unreadable). */
  sha256: string | null;
  /** The script's `// @param` lines; empty without any (or when the header is broken). */
  params: ParamDef[];
  /** Where it may behave differently on the Supernote than it reads (design-script-isolation.md §13). */
  warnings: HermesWarning[];
}

export type CatalogResult =
  | {ok: true; scripts: ScriptEntry[]; foldersReady: boolean}
  | {ok: false; reason: 'read' | 'error'; message: string};

/** The last checked entry per file, and the size and modified time it was checked at. */
const checked = new Map<string, {size: number; mtimeMs: number; entry: ScriptEntry}>();
let lastScripts: ScriptEntry[] | null = null;

/** The list as last loaded (to show at once while it is loaded again), or null before the first load. */
export function cachedCatalog(): ScriptEntry[] | null {
  return lastScripts;
}

export async function loadCatalog(options: {fresh?: boolean} = {}): Promise<CatalogResult> {
  if (options.fresh) {checked.clear();}
  let foldersReady = false;
  try {
    foldersReady = await ensureFolders();
  } catch {
    foldersReady = false;
  }
  try {
    const files = await listScripts();
    const scripts: ScriptEntry[] = [];
    for (const f of files) {
      const known = checked.get(f.name);
      if (known && known.size === f.size && known.mtimeMs === f.mtimeMs) {
        scripts.push(known.entry);
        continue;
      }
      let source: string | null = null;
      let problem: string | null = null;
      try {
        source = await readScript(f.name);
        transformScript(source);
      } catch (e) {
        problem = source === null ? `can't read: ${errorMessage(e)}` : errorMessage(e);
      }
      const header = source ? parseScriptHeader(source) : null;
      let rights: Rights | null = null;
      let params: ParamDef[] = [];
      if (header) {
        const r = parseRights(header);
        if (r.ok) {rights = r.rights;} else if (!problem) {problem = `line ${r.line}: ${r.error}`;}
        const pr = parseParams(header);
        if (pr.ok) {params = pr.defs;} else if (!problem) {problem = `line ${pr.line}: ${pr.error}`;}
        const u = parseUses(header);
        if (!u.ok) {
          if (!problem) {problem = `line ${u.line}: ${u.error}`;}
        } else if (!problem) {
          const libs = prepareLibraries(u.names, SN_VERSION);
          if (!libs.ok) {problem = libs.message;}
        }
      }
      const entry: ScriptEntry = {
        file: f.name,
        example: isExampleFile(f.name),
        name: header?.name ?? fallbackName(f.name),
        desc: header?.desc ?? null,
        size: f.size,
        mtimeMs: f.mtimeMs,
        source,
        problem,
        rights,
        sha256: source === null ? null : sha256Hex(source),
        params,
        warnings: source !== null && !problem ? scriptWarnings(source) : [],
      };
      // An unreadable file is checked again next time (it may be readable then).
      if (source === null) {checked.delete(f.name);} else {checked.set(f.name, {size: f.size, mtimeMs: f.mtimeMs, entry});}
      scripts.push(entry);
    }
    const listed = new Set(files.map(f => f.name));
    for (const name of [...checked.keys()]) {if (!listed.has(name)) {checked.delete(name);}}
    lastScripts = scripts;
    return {ok: true, scripts, foldersReady};
  } catch (e) {
    if (e instanceof PermissionMissing) {return {ok: false, reason: 'read', message: "Reading isn't allowed."};}
    return {ok: false, reason: 'error', message: `Couldn't list the scripts: ${errorMessage(e)}`};
  }
}
