/**
 * SuperRunner's fixed device paths (docs/dev/history/technical-design-mvp.md §3.2) and how a path
 * is shown to the user. Pure, no imports. `FileUtils.getExportPath()` answered
 * /storage/emulated/0/EXPORT on the A5 X (S0 §10).
 */

export const INTERNAL_STORAGE = '/storage/emulated/0';
export const SUPERRUNNER_ROOT = `${INTERNAL_STORAGE}/EXPORT/SuperRunner`;
export const SCRIPTS_FOLDER = `${SUPERRUNNER_ROOT}/Scripts`;
export const LOGS_FOLDER = `${SUPERRUNNER_ROOT}/Logs`;

/** "EXPORT/SuperRunner/Logs" - the part of a path a user sees in the Supernote file manager. */
export function displayPath(path: string): string {
  return path.startsWith(`${INTERNAL_STORAGE}/`) ? path.slice(INTERNAL_STORAGE.length + 1) : path;
}

/** "Meeting 2026-11.note" from a full path. */
export function fileName(path: string): string {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(i + 1) : path;
}
