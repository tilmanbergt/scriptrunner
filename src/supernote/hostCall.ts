// Adapted from Kept GTD src/supernote/hostCall.ts (gtdpara 0.25.1): recordDebugLogEntry dropped.
/**
 * The timeout guard for a host call that can hang, and `callHost`, the one shape of a wrapped
 * SDK call: permission check, start line, the call under its timeout, failed/done line.
 */
import {log, logError} from '../utils/log';
import {ensureFileReadPermission, ensureFileWritePermission, logFileCallFailure} from './pluginPermissions';
import {SdkResponse} from './sdkTypes';

/** Rejects if `promise` has not settled after `timeoutMs`. The underlying call is NOT cancelled - the caller aborts its whole flow on this error. */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** One wrapped SDK call: its log lines, its success rule and its texts, exactly as the call has them. */
export interface HostCallSpec<T> {
  /** The call's name, the prefix of every log line ('insertKeyWord'). */
  name: string;
  /** Checked before the call; null for a call that needs none. */
  permission: 'read' | 'write' | null;
  /** The path named in the "permission not granted" line. */
  path?: string;
  /** What the "start" line names after `<name>: start`. */
  startArgs: unknown[];
  call: () => Promise<SdkResponse<T> | null | undefined>;
  /** Whether a response counts as success (beyond being there). */
  ok: (r: SdkResponse<T>) => boolean;
  /** The thrown text when the host gives no message. */
  failMessage: string;
  /** What the "failed" line names between `<name>: failed` and the message. */
  failArgs: unknown[];
  /** 'error' logs a failure with logError and keeps the permission grants; default: logFileCallFailure. */
  failLog?: 'file' | 'error';
  /** What the "done" line names after `<name>: done`. */
  doneArgs: (r: SdkResponse<T>) => unknown[];
  timeout?: {ms: number; message: string};
}

/**
 * Runs a wrapped SDK call: permission check (refused: "<name>: file <read|write> permission not
 * granted" and "File <read|write> permission was not granted."), "start" line, the call (under its
 * timeout), then on failure the "failed" line, the recorded failure and the host's message thrown, on
 * success the "done" line and the recorded success. Resolves to the response.
 */
export async function callHost<T>(spec: HostCallSpec<T>): Promise<SdkResponse<T>> {
  if (spec.permission) {
    const granted = await (spec.permission === 'read' ? ensureFileReadPermission() : ensureFileWritePermission());
    if (!granted) {
      logError(`${spec.name}: file ${spec.permission} permission not granted`, spec.path);
      throw new Error(`File ${spec.permission} permission was not granted.`);
    }
  }
  log(`${spec.name}: start`, ...spec.startArgs);
  const start = Date.now();
  const response = await (spec.timeout ? withTimeout(spec.call(), spec.timeout.ms, spec.timeout.message) : spec.call());
  const durationMs = Date.now() - start;
  if (!response || !spec.ok(response)) {
    const message = response?.error?.message || spec.failMessage;
    (spec.failLog === 'error' ? logError : logFileCallFailure)(`${spec.name}: failed`, ...spec.failArgs, message);
    throw new Error(message);
  }
  log(`${spec.name}: done`, `${durationMs}ms`, ...spec.doneArgs(response));
  return response;
}
