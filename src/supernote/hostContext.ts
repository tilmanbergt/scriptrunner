/**
 * Where the user is: the file open in the host app and its page on screen (0-based, S0 §12).
 */
import {PluginCommAPI} from 'sn-plugin-lib';
import {log} from '../utils/log';
import {withTimeout} from './hostCall';
import {SdkResponse} from './sdkTypes';

export interface CurrentFile {
  path: string | null;
  page: number;
}

export async function getCurrentFile(): Promise<CurrentFile> {
  const p = (await withTimeout(PluginCommAPI.getCurrentFilePath() as Promise<SdkResponse<string>>, 8000, 'getCurrentFilePath timed out')) ?? null;
  const n = (await withTimeout(PluginCommAPI.getCurrentPageNum() as Promise<SdkResponse<number>>, 8000, 'getCurrentPageNum timed out')) ?? null;
  const path = p?.success && typeof p.result === 'string' && p.result ? p.result : null;
  const page = n?.success && typeof n.result === 'number' ? n.result : 0;
  log('getCurrentFile:', path, `page ${page}`);
  return {path, page};
}

export function isNotePath(path: string | null): path is string {
  return !!path && /\.note$/i.test(path);
}
