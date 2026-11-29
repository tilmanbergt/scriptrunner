/**
 * SuperRunner's settings, kept as plain JSON in EXPORT/SuperRunner/settings.json so a person can
 * read and edit them. Unknown keys are kept when saving, so a newer version's settings survive an
 * older build. Pure.
 */

export interface Settings {
  /** Write every `sn` call - arguments, result, time - into the run log. */
  traceSnCalls: boolean;
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({traceSnCalls: false});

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
    const {traceSnCalls, ...extra} = raw as Record<string, unknown>;
    return {
      settings: {traceSnCalls: traceSnCalls === true},
      extra,
      problem: traceSnCalls === undefined || typeof traceSnCalls === 'boolean' ? null : 'traceSnCalls must be true or false',
    };
  } catch (e) {
    return {settings: {...DEFAULT_SETTINGS}, extra: {}, problem: `settings.json can't be read: ${(e as Error).message}`};
  }
}

export function serializeSettings(settings: Settings, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({...extra, ...settings}, null, 2) + '\n';
}
