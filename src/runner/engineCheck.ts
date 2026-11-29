/**
 * Settings → Check the script engine (design-script-isolation.md §11): tries every entry of
 * ENGINE_FEATURES on the device's own engine and saves the report as a log file, so SuperRunner's syntax
 * rules (domain/engineRules.ts) can be compared with the engine this device really has. The engine comes
 * with the plugin host, so a firmware update can change the answers.
 */
import {ENGINE_FEATURES, formatEngineReport} from '../domain/engineRules';
import {runLogFileName} from '../domain/runLogFormat';
import {SN_API_LEVEL} from '../domain/limits';
import {appendLog} from '../supernote/superRunnerFile';
import {tryEngineSnippet} from './execute';
import {hardenRealm} from './realmHardening';

export interface EngineCheckResult {
  problems: number;
  relaxable: number;
  /** The log file name, or null when writing isn't allowed (the report is then only in `text`). */
  saved: string | null;
  text: string;
}

export async function checkEngine(now: number = Date.now()): Promise<EngineCheckResult> {
  const realm = hardenRealm();
  const results = ENGINE_FEATURES.map(feature => ({feature, outcome: tryEngineSnippet(feature.source, feature.kind === 'run')}));
  const {text, problems, relaxable} = formatEngineReport(results, [
    `checked: ${new Date(now).toISOString()} · script API ${SN_API_LEVEL}`,
    `hardened realm: ${realm.ok ? 'ok' : realm.problem}`,
  ]);
  const name = runLogFileName(now, 'engine-check.js');
  let saved: string | null = null;
  try {
    saved = (await appendLog(name, text)) ? name : null;
  } catch {
    saved = null;
  }
  return {problems, relaxable, saved, text};
}
