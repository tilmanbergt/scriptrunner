/**
 * What a checked script may not name (design-script-isolation.md §4.1, L6a). One copy, shared by the
 * static check (runner/isolationCheck.ts), the runtime shadow list (runner/scriptTransform.ts) and the
 * AI skill's validate.js (scripts/gen-skill.mjs). Pure.
 *
 * A script that uses one of these is refused before any of its code runs. Most of them are ways to
 * get around `sn` (the global object, code built at run time, SuperRunner's internals); the message
 * then starts with ISOLATION_PREFIX, a sentence people can quote when they warn others about a script.
 */

/** First sentence of every refusal that looks like an attempt to get around the checks. */
export const ISOLATION_PREFIX = "This script tries to get around SuperRunner's checks.";

const CODE = "SuperRunner can't check code built at run time";
const GLOBAL = 'it would reach outside the script';
const INTERNAL = "it reaches SuperRunner's internals, which scripts can't use";
const UNCHECKABLE = "SuperRunner can't check what it does";
const NETWORK = 'scripts have no network';

/** Global names a script may not use, and why. `escape: false` marks names that are only a mistake. */
export const FORBIDDEN_IDENTIFIERS: Readonly<Record<string, {reason: string; escape: boolean}>> = {
  Function: {reason: CODE, escape: true},
  eval: {reason: CODE, escape: true},
  globalThis: {reason: GLOBAL, escape: true},
  global: {reason: GLOBAL, escape: true},
  window: {reason: GLOBAL, escape: true},
  self: {reason: GLOBAL, escape: true},
  require: {reason: INTERNAL, escape: true},
  nativeModuleProxy: {reason: INTERNAL, escape: true},
  NativeModules: {reason: INTERNAL, escape: true},
  HermesInternal: {reason: INTERNAL, escape: true},
  Reflect: {reason: UNCHECKABLE, escape: true},
  Proxy: {reason: UNCHECKABLE, escape: true},
  WebAssembly: {reason: UNCHECKABLE, escape: true},
  fetch: {reason: NETWORK, escape: false},
  XMLHttpRequest: {reason: NETWORK, escape: false},
  WebSocket: {reason: NETWORK, escape: false},
};

/** Names starting with this are SuperRunner's and the runtime's own (`__r`, `__co`, …): never usable. */
export const RESERVED_PREFIX = '__';

const CHANGE_BUILTINS = "changing what built-in objects do isn't allowed";
const CALLER = 'it reaches the code that called this function';

/**
 * Property names a script may not read or write (`x.name` or `x["name"]`), and why. A Map, because an
 * object literal can't hold `__proto__` as an own key.
 */
export const FORBIDDEN_MEMBERS: ReadonlyMap<string, string> = new Map([
  ['constructor', 'it leads to code built at run time'],
  ['prototype', CHANGE_BUILTINS],
  ['__proto__', CHANGE_BUILTINS],
  ['__defineGetter__', CHANGE_BUILTINS],
  ['__defineSetter__', CHANGE_BUILTINS],
  ['__lookupGetter__', CHANGE_BUILTINS],
  ['__lookupSetter__', CHANGE_BUILTINS],
  ['caller', CALLER],
  ['callee', CALLER],
  ['prepareStackTrace', CALLER],
  ['captureStackTrace', CALLER],
]);

/**
 * Global names the runner binds to `undefined` around every script and library (a second barrier
 * behind the static check, §4.4). Only names that are legal parameter names in strict code: `eval`
 * can't be shadowed, but strict mode refuses to rebind it and the static check refuses to name it.
 */
export const SHADOWED_GLOBALS: readonly string[] = [
  ...Object.keys(FORBIDDEN_IDENTIFIERS).filter(n => n !== 'eval'),
  '__r', '__d', '__c', '__turboModuleProxy', '__fbBatchedBridge',
];

export type IsolationProblem = {message: string; escape: boolean};

/** Why the identifier `name`, used as a global, isn't allowed; null when it is. */
export function identifierProblem(name: string): IsolationProblem | null {
  if (name.startsWith(RESERVED_PREFIX)) {
    return {message: `${name} can't be used in scripts: names starting with __ are SuperRunner's own`, escape: true};
  }
  const rule = Object.prototype.hasOwnProperty.call(FORBIDDEN_IDENTIFIERS, name) ? FORBIDDEN_IDENTIFIERS[name] : undefined;
  return rule ? {message: `${name} can't be used in scripts: ${rule.reason}`, escape: rule.escape} : null;
}

/** Why reading or writing the property `name` isn't allowed; null when it is. */
export function memberProblem(name: string): IsolationProblem | null {
  const reason = FORBIDDEN_MEMBERS.get(name);
  return reason ? {message: `.${name} can't be used in scripts: ${reason}`, escape: true} : null;
}

/** The refusal for writing to a global the script didn't declare. */
export function globalWriteProblem(name: string): IsolationProblem {
  return {message: `${name} = …: scripts can't change globals; declare your own variable with let or const`, escape: false};
}
