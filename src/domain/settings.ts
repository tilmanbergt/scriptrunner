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
