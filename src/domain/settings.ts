/**
 * SuperRunner's settings, kept as plain JSON in EXPORT/SuperRunner/settings.json so a person can
 * read and edit them. Unknown keys are kept when saving, so a newer version's settings survive an
 * older build. Pure.
 */

import {SCRIPT_BUDGET_MS} from './limits';

export interface Settings {
  /** Write every `sn` call - arguments, result, time - into the run log. */
  traceSnCalls: boolean;
  /** The time limit: minutes of a script's own time (reading notes doesn't count). */
  budgetMinutes: number;
}

export const BUDGET_MINUTES_MIN = 1;
export const BUDGET_MINUTES_MAX = 30;

export const DEFAULT_SETTINGS: Settings = Object.freeze({traceSnCalls: false, budgetMinutes: SCRIPT_BUDGET_MS / 60000});

export interface LoadedSettings {
  settings: Settings;
  /** Everything else that was in the file, written back unchanged. */
  extra: Record<string, unknown>;
  /** Set when the file couldn't be read as settings; defaults are used. */
  problem: string | null;
}

export function parseSettings(text: string | null): LoadedSettings {
  if (text === null || text.trim() === '') {return {settings: {...DEFAULT_SETTINGS}, extra: {}, problem: null};}
  try {
    const raw = JSON.parse(text) as unknown;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return {settings: {...DEFAULT_SETTINGS}, extra: {}, problem: 'settings.json is not a JSON object'};
    }
    const {traceSnCalls, budgetMinutes, ...extra} = raw as Record<string, unknown>;
    const budgetOk = budgetMinutes === undefined || (Number.isInteger(budgetMinutes) && (budgetMinutes as number) >= BUDGET_MINUTES_MIN && (budgetMinutes as number) <= BUDGET_MINUTES_MAX);
    const problem =
      traceSnCalls !== undefined && typeof traceSnCalls !== 'boolean' ? 'traceSnCalls must be true or false' :
      !budgetOk ? `budgetMinutes must be a whole number from ${BUDGET_MINUTES_MIN} to ${BUDGET_MINUTES_MAX}` : null;
    return {
      settings: {
        traceSnCalls: traceSnCalls === true,
        budgetMinutes: budgetOk && budgetMinutes !== undefined ? (budgetMinutes as number) : DEFAULT_SETTINGS.budgetMinutes,
      },
      extra,
      problem,
    };
  } catch (e) {
    return {settings: {...DEFAULT_SETTINGS}, extra: {}, problem: `settings.json can't be read: ${(e as Error).message}`};
  }
}

export function serializeSettings(settings: Settings, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({...extra, ...settings}, null, 2) + '\n';
}

/**
 * Scripts that have run on this device, by file: the first 16 hex digits of the source's sha256
 * (design-script-isolation.md §1.4). Kept in settings.json under `seenScripts`, next to the settings.
 * A script whose current hash isn't there is marked new in the Scripts list.
 */
export const SEEN_SCRIPTS_KEY = 'seenScripts';
export const SEEN_SCRIPTS_MAX = 500;

export type SeenScripts = Record<string, string>;

export function seenHash(sha256: string): string {
  return sha256.slice(0, 16);
}

/** The seen scripts in `extra`; anything malformed is dropped. */
export function seenScriptsOf(extra: Record<string, unknown>): SeenScripts {
  const raw = extra[SEEN_SCRIPTS_KEY];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {return {};}
  const out: SeenScripts = {};
  for (const [file, hash] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof hash === 'string' && /^[0-9a-f]{16}$/.test(hash)) {out[file] = hash;}
  }
  return out;
}

/** `seen` with `file` at `sha256`; the oldest entries go once there are more than SEEN_SCRIPTS_MAX. */
export function withSeen(seen: SeenScripts, file: string, sha256: string): SeenScripts {
  const entries = [...Object.entries(seen).filter(([f]) => f !== file), [file, seenHash(sha256)] as [string, string]];
  return Object.fromEntries(entries.slice(-SEEN_SCRIPTS_MAX));
}

/**
 * The last parameter values per script file (design-script-parameters.md PA-R6), kept in settings.json
 * under `lastParams`: `{"<file>": {"at": <ms>, "values": {...}}}`. Best effort: malformed entries are
 * dropped, and only plain strings, numbers and booleans are kept.
 */
export const LAST_PARAMS_KEY = 'lastParams';

export interface LastParams {
  at: number;
  values: Record<string, string | number | boolean>;
}

export function lastParamsOf(extra: Record<string, unknown>): Record<string, LastParams> {
  const raw = extra[LAST_PARAMS_KEY];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {return {};}
  const out: Record<string, LastParams> = {};
  for (const [file, entry] of Object.entries(raw as Record<string, unknown>)) {
    const e = entry as {at?: unknown; values?: unknown} | null;
    if (!e || typeof e.at !== 'number' || typeof e.values !== 'object' || e.values === null || Array.isArray(e.values)) {continue;}
    const values: LastParams['values'] = {};
    for (const [k, v] of Object.entries(e.values as Record<string, unknown>)) {
      if (typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {values[k] = v;}
    }
    out[file] = {at: e.at, values};
  }
  return out;
}

/**
 * Which bundled examples were last written to Scripts/Examples and Data/Examples
 * (technical-design-examples-and-parsing.md §5.1): "<plugin version> <first 12 hex digits of the bundle's
 * sha256>", kept in settings.json under `examplesWrittenFor`. A different stamp means: write them again.
 */
export const EXAMPLES_WRITTEN_KEY = 'examplesWrittenFor';

export function examplesWrittenOf(extra: Record<string, unknown>): string | null {
  const raw = extra[EXAMPLES_WRITTEN_KEY];
  return typeof raw === 'string' ? raw : null;
}

/** `all` with `file`'s values at `at`; only the newest `max` scripts are kept. */
export function withLastParams(all: Record<string, LastParams>, file: string, values: LastParams['values'], at: number, max: number): Record<string, LastParams> {
  const entries = [...Object.entries(all).filter(([f]) => f !== file), [file, {at, values}] as [string, LastParams]];
  entries.sort((a, b) => a[1].at - b[1].at);
  return Object.fromEntries(entries.slice(-max));
}
