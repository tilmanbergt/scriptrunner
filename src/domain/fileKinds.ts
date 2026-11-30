/**
 * How a file name splits into base and extension (docs/dev/history/technical-design-files-on-device.md
 * §3, F-R1). The Supernote's text editor opens only .txt files, so "name.js.txt" is a script and
 * "name.csv.txt" a CSV file: one known inner extension before a trailing .txt counts as the file's
 * extension. One rule for the Scripts list, `@param file accept:` and the output folder's slug. Pure.
 */

/** Extensions that count when they stand before a trailing .txt ("report.csv.txt" is CSV). */
export const INNER_EXTS: readonly string[] = ['js', 'md', 'csv', 'tsv', 'json', 'html', 'htm'];

export interface SplitName {
  /** The name without its extension(s): "report" for "report.csv.txt". */
  base: string;
  /** Lower case, without the dot: "csv" for "report.csv.txt", "" when there is none. */
  ext: string;
  /** Whether the extension came from before a trailing .txt. */
  viaTxt: boolean;
}

/** "report.csv.txt" → {base: "report", ext: "csv", viaTxt: true}; "a.b.txt" → {base: "a.b", ext: "txt"}. */
export function splitName(name: string): SplitName {
  const file = name.slice(name.lastIndexOf('/') + 1);
  const dot = file.lastIndexOf('.');
  if (dot <= 0) {return {base: file, ext: '', viaTxt: false};}
  const base = file.slice(0, dot);
  const ext = file.slice(dot + 1).toLowerCase();
  if (ext === 'txt') {
    const inner = base.lastIndexOf('.');
    const innerExt = inner > 0 ? base.slice(inner + 1).toLowerCase() : '';
    if (INNER_EXTS.includes(innerExt)) {return {base: base.slice(0, inner), ext: innerExt, viaTxt: true};}
  }
  return {base, ext, viaTxt: false};
}

/** Whether a file name is a script: "x.js" or "x.js.txt". */
export function isScriptName(name: string): boolean {
  return splitName(name).ext === 'js';
}

/**
 * Whether a file fits a `file` parameter's `accept:` list (".csv" or "csv"): by its real extension or by
 * its inner one, so `accept:.csv` takes "a.csv" and "a.csv.txt", and `accept:.txt` takes every .txt.
 */
export function matchesAccept(name: string, accept: readonly string[]): boolean {
  const wanted = accept.map(a => a.replace(/^\./, '').toLowerCase());
  const file = name.slice(name.lastIndexOf('/') + 1);
  const dot = file.lastIndexOf('.');
  const real = dot > 0 ? file.slice(dot + 1).toLowerCase() : '';
  return wanted.includes(real) || wanted.includes(splitName(name).ext);
}
