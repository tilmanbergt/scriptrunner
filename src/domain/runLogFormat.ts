/**
 * The run log's file name and line format (docs/dev/history/technical-design-mvp.md §3.6). Pure.
 *
 *   # SuperRunner run log
 *   script: frame-every-page.js (sha256 1f3a…)  note: Note/Work/Meeting.note
 *   fingerprint: mtime 1764410000000 size 482113 pages 8
 *   11:24:03 start
 */

export type RunLogKind = 'start' | 'log' | 'plan' | 'apply' | 'error' | 'end' | 'info' | 'trace' | 'result' | 'section' | 'count' | 'out' | 'warn';

export interface RunLogLine {
  time: number;
  kind: RunLogKind;
  text: string;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function clockTime(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * "frame-every-page" from "Frame Every Page.js" (or "….js.txt"): lower case, runs of other characters
 * → "-". "a.js" and "a.js.txt" get the same slug, so they share an output folder.
 */
export function scriptSlug(fileName: string): string {
  const slug = fileName
    .replace(/\.js(\.txt)?$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'script';
}

/** "2026-11-29_1124_frame-every-page.log"; the native module accepts exactly this shape (§3.5). */
export function runLogFileName(startedAt: number, scriptFile: string): string {
  const d = new Date(startedAt);
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${date}_${pad(d.getHours())}${pad(d.getMinutes())}_${scriptSlug(scriptFile)}.log`;
}

export const RUN_LOG_FILE_NAME = /^\d{4}-\d{2}-\d{2}_\d{4}_[a-z0-9-]{1,60}\.log$/;

export function formatRunLogLine(line: RunLogLine): string {
  const text = line.kind === 'log' || line.kind === 'info' ? line.text : `${line.kind} ${line.text}`;
  return `${clockTime(line.time)} ${text}`.trimEnd();
}

export function formatRunLogHeader(p: {
  script: string;
  scriptHash: string;
  note: string;
  fingerprint?: {mtimeMs: number; size: number; pageCount: number};
  /** `sha256 9c2e…  read current · change elements current · …` (design-runner-policy.md §7). */
  policy?: string;
  /** The parameter values the run had: `source=Note/Work · deep=true` (design-script-parameters.md §9). */
  params?: string;
  /** What the script declared, in the same short form. */
  declared?: string;
  /** Libraries used: "std 0.1.0 (bundled, sha256 77ab…)" (libraries LR7). */
  uses?: string;
  /** How the script ran: "checked" (design-script-isolation.md §4.7). */
  isolation?: string;
}): string {
  const lines = [
    '# SuperRunner run log',
    `script: ${p.script} (sha256 ${p.scriptHash.slice(0, 12)}…)  note: ${p.note}`,
  ];
  if (p.fingerprint) {
    lines.push(`fingerprint: mtime ${p.fingerprint.mtimeMs} size ${p.fingerprint.size} pages ${p.fingerprint.pageCount}`);
  }
  if (p.params) {lines.push(`params: ${p.params}`);}
  if (p.policy) {lines.push(`policy: ${p.policy}`);}
  if (p.declared) {lines.push(`declared: ${p.declared}`);}
  if (p.uses) {lines.push(`uses: ${p.uses}`);}
  if (p.isolation) {lines.push(`isolation: ${p.isolation}`);}
  return lines.join('\n');
}

/** Turns any log argument into text the way console.log would, but stable and short. */
export function formatLogValue(v: unknown): string {
  if (typeof v === 'string') {return v;}
  if (v === undefined) {return 'undefined';}
  if (typeof v === 'function') {return '[function]';}
  if (v instanceof Error) {return `${v.name}: ${v.message}`;}
  try {
    const json = JSON.stringify(v);
    if (json === undefined) {return String(v);}
    return json.length > 2000 ? `${json.slice(0, 2000)}…` : json;
  } catch {
    return String(v);
  }
}
