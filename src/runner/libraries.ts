/**
 * Libraries a script uses with `// @use <name>` (technical-design-script-libraries.md §6). 0.2.0 has one,
 * the bundled `std`, shipped inside the plugin and loaded the way any library would be: resolve,
 * check its header, transform, evaluate on the run's clock with the script's `sn`, freeze its exports.
 * A library acts only through `sn`, so it can never do more than the script declared (LR4).
 */
import {LIBRARY_NAME, parseLibraryHeader, parseScriptHeader} from '../domain/scriptHeader';
import {STD} from '../stdlib/std.generated';
import {scriptLineOf} from './execute';
import {transformScript} from './scriptTransform';

export interface LibrarySource {
  name: string;
  /** Later: 'user' | 'override' (libraries design §9). */
  origin: 'bundled';
  version: string;
  requires: number;
  sha256: string;
  source: string;
}

export interface LibraryResolver {
  /** null when there's no library of that name. */
  resolve(name: string): LibrarySource | null;
}

export const bundledResolver: LibraryResolver = {
  resolve: name => (name === 'std' ? STD : null),
};

/** Resolves and checks every library a script uses, before any code runs. */
export function prepareLibraries(
  names: string[],
  snVersion: number,
  resolver: LibraryResolver = bundledResolver,
): {ok: true; libraries: LibrarySource[]} | {ok: false; message: string} {
  const libraries: LibrarySource[] = [];
  for (const name of names) {
    if (!LIBRARY_NAME.test(name)) {return {ok: false, message: `"${name}" isn't a library name.`};}
    const lib = resolver.resolve(name);
    if (!lib) {return {ok: false, message: `The script uses the library "${name}", which SuperRunner doesn't have (it has: std).`};}
    const header = parseLibraryHeader(parseScriptHeader(lib.source));
    if (!header.ok) {return {ok: false, message: `${name} ${lib.version}, line ${header.line}: ${header.error}`};}
    if (header.header.requires > snVersion) {
      return {ok: false, message: `${name} ${lib.version} needs SuperRunner's script API level ${header.header.requires}; this SuperRunner has ${snVersion}.`};
    }
    try {
      transformScript(lib.source);
    } catch (e) {
      return {ok: false, message: `${name} ${lib.version}: ${(e as Error).message}`};
    }
    libraries.push(lib);
  }
  return {ok: true, libraries};
}

/** "std 0.1.0 (bundled, sha256 77ab…)" for the run log's `uses:` line. */
export function usesLogLine(libraries: LibrarySource[]): string {
  return libraries.map(l => `${l.name} ${l.version} (${l.origin}, sha256 ${l.sha256.slice(0, 12)}…)`).join(', ');
}

/** Deep-freezes a library's exports (LR5). */
/**
 * The exports as the script sees them: frozen, and each function wrapped so the script line that
 * called it is known (`onCall`). After an `await` inside a library the stack no longer shows the
 * script, so a change a library plans is credited to the script line of the last library call.
 */
export function wrapExports(value: unknown, onCall: (line: number | null) => void): unknown {
  if (typeof value === 'function') {
    const fn = value as (...a: unknown[]) => unknown;
    return Object.freeze(function (this: unknown, ...args: unknown[]) {
      onCall(scriptLineOf(new Error()));
      return fn.apply(this, args);
    });
  }
  if (value && typeof value === 'object' && !(value instanceof RegExp) && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value)) {out[k] = wrapExports((value as Record<string, unknown>)[k], onCall);}
    return Object.freeze(out);
  }
  return value;
}

export function freezeExports<T>(value: T): T {
  if (value && (typeof value === 'object' || typeof value === 'function') && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.keys(value).forEach(k => freezeExports((value as Record<string, unknown>)[k]));
  }
  return value;
}
