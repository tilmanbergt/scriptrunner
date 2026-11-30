/**
 * The Data and Outputs lists (docs/dev/history/technical-design-files-on-device.md §6.2): their order,
 * the Examples section, and how sizes and times read. Pure.
 */
import {EXAMPLES_FOLDER} from './limits';

export interface OwnFile {
  /** Relative to Data/ or Outputs/: "Examples/keyword-map.txt", "find-pages/report.txt". */
  path: string;
  size: number;
  mtimeMs: number;
}

export type OwnFileRow = {kind: 'section'; title: string} | {kind: 'file'; file: OwnFile};

/** Data: by path, the person's files first, then a section "Examples" with the bundled ones. */
export function dataRows(files: readonly OwnFile[]): OwnFileRow[] {
  const byPath = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const isExample = (f: OwnFile) => f.path.startsWith(`${EXAMPLES_FOLDER}/`);
  const own = byPath.filter(f => !isExample(f)).map(file => ({kind: 'file' as const, file}));
  const examples = byPath.filter(isExample).map(file => ({kind: 'file' as const, file}));
  return examples.length ? [...own, {kind: 'section', title: 'Examples'}, ...examples] : own;
}

/** Outputs: one list across every output folder, newest first (then by path). */
export function outputRows(files: readonly OwnFile[]): OwnFileRow[] {
  return [...files]
    .sort((a, b) => b.mtimeMs - a.mtimeMs || a.path.localeCompare(b.path))
    .map(file => ({kind: 'file' as const, file}));
}

/** "keyword-map.txt" from "Examples/keyword-map.txt". */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** "find-pages" from "find-pages/report.txt"; "" for a file directly in the area. */
export function folderOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i > 0 ? path.slice(0, i) : '';
}

/** "812 B", "14 KB", "3.2 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) {return `${bytes} B`;}
  if (bytes < 1024 * 1024) {return `${Math.round(bytes / 1024)} KB`;}
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "today 11:24" for a time today, else "28 Nov" (with the year when it isn't this year's). */
export function shortWhen(ms: number, now: number): string {
  const d = new Date(ms);
  const n = new Date(now);
  const pad = (x: number) => String(x).padStart(2, '0');
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) {
    return `today ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === n.getFullYear() ? day : `${day} ${d.getFullYear()}`;
}
