/**
 * The root-locked native file module (docs/dev/history/technical-design-mvp.md §3.5, layer L3).
 * It takes file names, not paths, and only touches files below EXPORT/SuperRunner. Scripts are named
 * "<name>.js" or "<name>.js.txt" (Scripts/), or "Examples/<name>.js" (Scripts/Examples/, the bundled examples). Every call checks
 * the host grant first (layer L1): the host enforces FILE:READ/WRITE on native file access too (S0 §10).
 */
import {NativeModules} from 'react-native';
import pluginConfig from '../../PluginConfig.json';
import {log, logError} from '../utils/log';
import {errorMessage} from '../utils/errorMessage';
import {ensureFileReadPermission, hasPluginPermission, FILE_READ_PERMISSION, FILE_WRITE_PERMISSION, forgetPermissionGrants} from './pluginPermissions';

export interface ScriptFileInfo {
  name: string;
  size: number;
  mtimeMs: number;
}

export interface NoteFileInfo {
  /** Full device path. */
  path: string;
  mtimeMs: number;
  size: number;
}

/** A file in a folder, for the settings form's file and note pickers (parameters design §7). */
export interface FolderFileInfo {
  name: string;
  size: number;
  mtimeMs: number;
}

export interface NoteStat {
  exists: boolean;
  mtimeMs: number;
  size: number;
}

interface SuperRunnerFileNative {
  ensureFolders(): Promise<boolean>;
  listScripts(): Promise<ScriptFileInfo[]>;
  readScript(name: string): Promise<string>;
  appendLog(name: string, text: string): Promise<number>;
  statNote(path: string): Promise<NoteStat>;
  readSettings(): Promise<string | null>;
  writeSettings(text: string): Promise<boolean>;
  listFolders(relative: string): Promise<string[]>;
  listNotes(relative: string, recursive: boolean): Promise<NoteFileInfo[]>;
  listFiles(relative: string, exts: string[]): Promise<FolderFileInfo[]>;
  readTextFile(relative: string): Promise<string>;
  writeOutput(folder: string, name: string, text: string): Promise<number>;
  writeUndo(name: string, text: string): Promise<boolean>;
  readPolicy(pluginId: string): Promise<string | null>;
  writePolicy(pluginId: string, text: string): Promise<boolean>;
  writeExample(kind: ExampleKind, name: string, text: string): Promise<number>;
  listOwnFiles(area: OwnArea): Promise<{files: OwnFileInfo[]; more: number}>;
  readOwnFile(area: OwnArea, path: string, maxBytes: number): Promise<OwnFileText>;
}

/** The two folders the Data and Outputs tabs show: EXPORT/SuperRunner/Data and …/Outputs. */
export type OwnArea = 'data' | 'outputs';

export interface OwnFileInfo {
  /** Relative to the area: "Examples/keyword-map.txt", "find-pages/report.txt". */
  path: string;
  size: number;
  mtimeMs: number;
}

export interface OwnFileText {
  /** The file's first bytes, decoded as UTF-8 (undecodable bytes become U+FFFD). */
  text: string;
  size: number;
  mtimeMs: number;
  /** The file is larger than what was read. */
  truncated: boolean;
  /** A NUL byte in its first 8 KB. */
  binary: boolean;
}

/** Where a bundled example goes: Scripts/Examples ("script") or Data/Examples ("data"). */
export type ExampleKind = 'script' | 'data';

function native(): SuperRunnerFileNative {
  const m = (NativeModules as {SuperRunnerFile?: SuperRunnerFileNative}).SuperRunnerFile;
  if (!m) {throw new Error('The SuperRunnerFile native module is missing from this build.');}
  return m;
}

export class PermissionMissing extends Error {
  readonly permission: 'read' | 'write';
  constructor(permission: 'read' | 'write') {
    super(permission === 'read' ? "Reading isn't allowed." : "Writing isn't allowed.");
    this.name = 'PermissionMissing';
    this.permission = permission;
  }
}

async function call<T>(name: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    forgetPermissionGrants();
    logError(`SuperRunnerFile.${name} failed`, errorMessage(e));
    throw e;
  }
}

/** Creates Scripts/ and Logs/. Needs FILE:WRITE, which it never asks for: false when not granted. */
export async function ensureFolders(): Promise<boolean> {
  if (!(await hasPluginPermission(FILE_WRITE_PERMISSION))) {return false;}
  return call('ensureFolders', () => native().ensureFolders());
}

export async function listScripts(): Promise<ScriptFileInfo[]> {
  if (!(await ensureFileReadPermission())) {throw new PermissionMissing('read');}
  const list = await call('listScripts', () => native().listScripts());
  log('listScripts:', `${list.length} scripts`);
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}

/** A script's text, without a leading byte-order mark (the Supernote's text editor may write one). */
export async function readScript(name: string): Promise<string> {
  if (!(await ensureFileReadPermission())) {throw new PermissionMissing('read');}
  const text = await call('readScript', () => native().readScript(name));
  return text.replace(/^\uFEFF/, '');
}

/**
 * Appends to a run log. Uses the FILE:WRITE grant without ever asking (gate R asks once per run,
 * §3.4.2): false when not granted, so the log stays in memory.
 */
export async function appendLog(name: string, text: string): Promise<boolean> {
  if (!(await hasPluginPermission(FILE_WRITE_PERMISSION))) {return false;}
  await call('appendLog', () => native().appendLog(name, text));
  return true;
}

export async function statNote(path: string): Promise<NoteStat> {
  if (!(await ensureFileReadPermission())) {throw new PermissionMissing('read');}
  return call('statNote', () => native().statNote(path));
}

/** EXPORT/SuperRunner/settings.json's text, or null when there is none or reading isn't allowed. */
export async function readSettingsFile(): Promise<string | null> {
  if (!(await hasPluginPermission(FILE_READ_PERMISSION))) {return null;}
  return call('readSettings', () => native().readSettings());
}

/** Replaces settings.json. Needs FILE:WRITE, never asks for it: false when not granted. */
export async function writeSettingsFile(text: string): Promise<boolean> {
  if (!(await hasPluginPermission(FILE_WRITE_PERMISSION))) {return false;}
  await call('writeSettings', () => native().writeSettings(text));
  return true;
}

/**
 * The runner policy lives in the plugin host's private folder, under this plugin's ID
 * (technical-design-0.2.md D7). No FILE:* grant is involved: the folder isn't shared storage.
 */
export const PLUGIN_ID: string = pluginConfig.pluginID;

/** runner-policy.json's text, or null when there is none yet. */
export async function readPolicyFile(): Promise<string | null> {
  return call('readPolicy', () => native().readPolicy(PLUGIN_ID));
}

export async function writePolicyFile(text: string): Promise<void> {
  await call('writePolicy', () => native().writePolicy(PLUGIN_ID, text));
}

/**
 * Subfolder names of a folder in the standard folders ("Note/Work"; "" lists the standard folders), for
 * choosing folders in Settings. Needs FILE:READ.
 */
export async function listNoteFolders(relative: string): Promise<string[]> {
  if (!(await ensureFileReadPermission())) {throw new PermissionMissing('read');}
  return call('listFolders', () => native().listFolders(relative));
}

/**
 * Writes (replaces) EXPORT/SuperRunner/Outputs/<folder>/<name>. Uses the FILE:WRITE grant gate R asked
 * for, never asks itself: PermissionMissing('write') when not granted. Returns the bytes written.
 */
export async function writeOutputFile(folder: string, name: string, text: string): Promise<number> {
  if (!(await hasPluginPermission(FILE_WRITE_PERMISSION))) {throw new PermissionMissing('write');}
  return call('writeOutput', () => native().writeOutput(folder, name, text));
}

/** Every .note below a folder of the standard folders (storage-relative, "Note/Work"), sorted by path. Needs FILE:READ. */
export async function listNoteFiles(relative: string, recursive: boolean): Promise<NoteFileInfo[]> {
  if (!(await ensureFileReadPermission())) {throw new PermissionMissing('read');}
  return call('listNotes', () => native().listNotes(relative, recursive));
}

/** Writes (replaces) EXPORT/SuperRunner/Undo/<name>, an apply's undo journal. Uses FILE:WRITE, never asks. */
export async function writeUndoFile(name: string, text: string): Promise<void> {
  if (!(await hasPluginPermission(FILE_WRITE_PERMISSION))) {throw new PermissionMissing('write');}
  await call('writeUndo', () => native().writeUndo(name, text));
}

/**
 * Writes (replaces) one bundled example: Scripts/Examples/<name> or Data/Examples/<name>; the native side
 * refuses every other place (technical-design-examples-and-parsing.md §5.2). Uses the FILE:WRITE grant,
 * never asks: PermissionMissing('write') when not granted. Returns the bytes written.
 */
export async function writeExampleFile(kind: ExampleKind, name: string, text: string): Promise<number> {
  if (!(await hasPluginPermission(FILE_WRITE_PERMISSION))) {throw new PermissionMissing('write');}
  return call('writeExample', () => native().writeExample(kind, name, text));
}

/**
 * Files directly in a folder of the standard folders ("EXPORT/SuperRunner/Data") whose extension is one
 * of `exts` (without the dot), sorted by name. Read-only; for the parameter pickers. Needs FILE:READ.
 */
export async function listFolderFiles(relative: string, exts: readonly string[]): Promise<FolderFileInfo[]> {
  if (!(await ensureFileReadPermission())) {throw new PermissionMissing('read');}
  const list = await call('listFiles', () => native().listFiles(relative, [...exts]));
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The files below Data/ or Outputs/ (technical-design-files-on-device.md §7), at most 1 000, read-only,
 * root-locked on the native side; `more` counts the ones left out. Needs FILE:READ.
 */
export async function listOwnFiles(area: OwnArea): Promise<{files: OwnFileInfo[]; more: number}> {
  if (!(await ensureFileReadPermission())) {throw new PermissionMissing('read');}
  return call('listOwnFiles', () => native().listOwnFiles(area));
}

/** The start of one file below Data/ or Outputs/, at most `maxBytes` (≤ 1 MB). Read-only. Needs FILE:READ. */
export async function readOwnFile(area: OwnArea, path: string, maxBytes: number): Promise<OwnFileText> {
  if (!(await ensureFileReadPermission())) {throw new PermissionMissing('read');}
  return call('readOwnFile', () => native().readOwnFile(area, path, maxBytes));
}

/**
 * One text file in the standard folders ("EXPORT/SuperRunner/Data/map.csv"), UTF-8, at most
 * MAX_PARAM_FILE_BYTES; the native side refuses other extensions and paths out (parameters design §7).
 * Only `file` parameter handles call it, inside the run's read scope. Needs FILE:READ.
 */
export async function readTextFile(relative: string): Promise<string> {
  if (!(await ensureFileReadPermission())) {throw new PermissionMissing('read');}
  return call('readTextFile', () => native().readTextFile(relative));
}
