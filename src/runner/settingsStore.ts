/**
 * The settings in memory, loaded once from EXPORT/SuperRunner/settings.json and saved on change.
 * Listeners for the Settings screen.
 */
import {DEFAULT_SETTINGS, parseSettings, SEEN_SCRIPTS_KEY, seenHash, seenScriptsOf, serializeSettings, Settings, withSeen} from '../domain/settings';
import {readSettingsFile, writeSettingsFile} from '../supernote/superRunnerFile';
import {errorMessage} from '../utils/errorMessage';
import {logError} from '../utils/log';

let settings: Settings = {...DEFAULT_SETTINGS};
let extra: Record<string, unknown> = {};
let problem: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  return settings;
}

export function getSettingsProblem(): string | null {
  return problem;
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function loadSettings(): Promise<Settings> {
  try {
    const parsed = parseSettings(await readSettingsFile());
    settings = parsed.settings;
    extra = parsed.extra;
    problem = parsed.problem;
  } catch (e) {
    problem = `settings.json can't be read: ${errorMessage(e)}`;
    logError('loadSettings failed', errorMessage(e));
  }
  loaded = true;
  listeners.forEach(l => l());
  return settings;
}

export function settingsLoaded(): boolean {
  return loaded;
}

/** Changes one setting and saves the file. Resolves false when the file couldn't be written. */
export async function updateSettings(patch: Partial<Settings>): Promise<boolean> {
  settings = {...settings, ...patch};
  listeners.forEach(l => l());
  try {
    const saved = await writeSettingsFile(serializeSettings(settings, extra));
    problem = saved ? null : "Not saved: writing isn't allowed. The change holds until SuperRunner restarts.";
  } catch (e) {
    problem = `Not saved: ${errorMessage(e)}`;
  }
  listeners.forEach(l => l());
  return problem === null;
}

/** Whether the script `file` has run on this device in exactly this version (isolation §1.4). */
export function hasRunBefore(file: string, sha256: string): boolean {
  return seenScriptsOf(extra)[file] === seenHash(sha256);
}

/**
 * Remembers that `file` ran in this version. Best effort: without FILE:WRITE it holds until
 * SuperRunner restarts, and the settings' own status line isn't touched.
 */
export async function markRun(file: string, sha256: string): Promise<void> {
  if (hasRunBefore(file, sha256)) {return;}
  extra = {...extra, [SEEN_SCRIPTS_KEY]: withSeen(seenScriptsOf(extra), file, sha256)};
  listeners.forEach(l => l());
  try {
    await writeSettingsFile(serializeSettings(settings, extra));
  } catch (e) {
    logError('markRun: settings.json not written', errorMessage(e));
  }
}

/** Test helper. */
export function resetSettingsForTests(): void {
  settings = {...DEFAULT_SETTINGS};
  extra = {};
  problem = null;
  loaded = false;
  listeners.clear();
}
