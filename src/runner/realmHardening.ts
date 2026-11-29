/**
 * The hardened realm, "lockdown-lite" (design-script-isolation.md §4.3, L6c). Scripts run in the same
 * JavaScript runtime as SuperRunner, so the built-ins they share are made safe once, before the first
 * script of the process runs:
 *
 * 1. Every constructor that builds code from text and is reachable from a value (`fn.constructor`
 *    for plain, generator and, where the engine has them, async functions) is replaced by a function
 *    that throws IsolationError. SuperRunner keeps building scripts with the global `Function`, whose
 *    binding is unchanged.
 * 2. The built-in prototypes and constructors, and everything reachable from them, are frozen, so a
 *    script can't change what SuperRunner's own checks rely on (`Array.prototype.includes`, …).
 *    Properties that ordinary code overrides on its own objects (`toString`, `name`, `message`,
 *    `constructor`, …) become accessors first, so `obj.toString = …` and `err.name = …` still work on
 *    the object itself ("override mistake").
 * 3. The global bindings of those built-ins become read-only.
 * 4. A self-check runs known escape probes; if any still works, checked scripts are refused for the
 *    rest of the process.
 *
 * Process-wide and idempotent. Not a proof (Hermes is no sandbox), one of several layers.
 */

/** Thrown where a script reaches a code-building constructor. Scripts can't catch it (execute.ts). */
export class IsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IsolationError';
  }
}

export type RealmState = {ok: true} | {ok: false; problem: string};

const REFUSED = "building code at run time isn't allowed";

/** Kept before anything changes: the runner builds scripts and probes with it. */
const RealFunction = Function;

const throwers = new WeakSet<object>();

function makeThrower(name: string): (...a: unknown[]) => never {
  const f = function () {
    throw new IsolationError(REFUSED);
  };
  Object.defineProperty(f, 'name', {value: name});
  throwers.add(f);
  return f;
}

/** Properties ordinary code sets on its own objects although a frozen prototype has them. */
const OVERRIDABLE = new Set<PropertyKey>([
  'constructor', 'toString', 'toLocaleString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf',
  'propertyIsEnumerable', 'toJSON', 'name', 'message',
]);

const CONSTRUCTORS = [
  'Object', 'Array', 'Function', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt', 'Date', 'RegExp',
  'Error', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError', 'AggregateError',
  'Map', 'Set', 'WeakMap', 'WeakSet', 'WeakRef', 'FinalizationRegistry', 'Promise',
  'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array',
  'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
];
const NAMESPACES = ['JSON', 'Math', 'Reflect', 'Atomics', 'Intl'];

/** The engine's own function prototypes (plain, generator, async, async generator), built at run time. */
function functionPrototypes(): {proto: object; name: string}[] {
  const out: {proto: object; name: string}[] = [{proto: Function.prototype, name: 'Function'}];
  const kinds: [string, string][] = [
    ['GeneratorFunction', 'function* () {}'],
    ['AsyncFunction', 'async function () {}'],
    ['AsyncGeneratorFunction', 'async function* () {}'],
  ];
  for (const [name, source] of kinds) {
    try {
      // Built from text so the engine's own kind is used, not what a transpiler made of it.
      const proto = RealFunction(`return Object.getPrototypeOf(${source});`)() as object;
      if (proto && proto !== Function.prototype) {out.push({proto, name});}
    } catch {
      // The engine's runtime compiler refuses this kind (Hermes: async), so no value of it exists here.
    }
  }
  return out;
}

/** Turns overridable data properties of a frozen-to-be prototype into accessors (step 2). */
function tame(obj: object): void {
  for (const key of Reflect.ownKeys(obj)) {
    if (!OVERRIDABLE.has(key)) {continue;}
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || !('value' in desc) || !desc.configurable) {continue;}
    const value = desc.value;
    Object.defineProperty(obj, key, {
      get: function () {
        return value;
      },
      set: function (this: object, v: unknown) {
        if (this === obj) {throw new TypeError(`Cannot change ${String(key)} of a built-in object`);}
        Object.defineProperty(this, key, {value: v, writable: true, enumerable: true, configurable: true});
      },
      enumerable: desc.enumerable,
      configurable: false,
    });
  }
}

/**
 * True when `obj` belongs to this realm: its prototype chain reaches this realm's Object.prototype, or
 * it has none. Hosts can hand in objects of another realm (Jest's test environment shares the outer
 * ArrayBuffer); those are left alone, so hardening never reaches past its own realm.
 */
function isLocal(obj: object): boolean {
  let p: object | null = obj;
  let steps = 0;
  while (p !== null && steps++ < 100) {
    if (p === Object.prototype) {return true;}
    p = Object.getPrototypeOf(p);
  }
  return Object.getPrototypeOf(obj) === null;
}

/** Freezes `root` and everything of this realm reachable through own properties and prototypes. */
function freezeAll(roots: object[]): void {
  const seen = new Set<object>();
  const queue = [...roots];
  while (queue.length) {
    const obj = queue.pop()!;
    if (seen.has(obj)) {continue;}
    seen.add(obj);
    if (!isLocal(obj)) {continue;}
    const proto = Object.getPrototypeOf(obj);
    if (proto) {queue.push(proto);}
    for (const key of Reflect.ownKeys(obj)) {
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      if (!desc) {continue;}
      for (const v of [desc.value, desc.get, desc.set]) {
        if (v && (typeof v === 'object' || typeof v === 'function')) {queue.push(v);}
      }
    }
    Object.freeze(obj);
  }
}

function harden(): void {
  const g = globalThis as Record<string, unknown>;

  // 1. Code-building constructors.
  const fnProtos = functionPrototypes();
  for (const {proto, name} of fnProtos) {
    Object.defineProperty(proto, 'constructor', {value: makeThrower(name), writable: true, configurable: true, enumerable: false});
  }

  // 2. Prototypes to tame, then everything to freeze.
  const ctors = CONSTRUCTORS.map(n => g[n]).filter((c): c is (...a: unknown[]) => unknown => typeof c === 'function' && isLocal(c));
  const namespaces = NAMESPACES.map(n => g[n]).filter((o): o is object => !!o && typeof o === 'object' && isLocal(o));
  const protos: object[] = [...ctors.map(c => c.prototype as object), ...fnProtos.map(f => f.proto)].filter(Boolean);
  const typedArray = typeof Int8Array === 'function' && isLocal(Int8Array) ? Object.getPrototypeOf(Int8Array) : null;
  if (typedArray) {
    ctors.push(typedArray);
    protos.push(typedArray.prototype);
  }
  // Iterator and generator objects: what for…of, spread and the script's own generators run on.
  const arrayIterator = Object.getPrototypeOf([][Symbol.iterator]());
  protos.push(arrayIterator, Object.getPrototypeOf(arrayIterator));
  protos.push(Object.getPrototypeOf(new Map()[Symbol.iterator]()), Object.getPrototypeOf(new Set()[Symbol.iterator]()));
  protos.push(Object.getPrototypeOf(''[Symbol.iterator]()));
  for (const {proto} of fnProtos) {
    const instanceProto = (proto as {prototype?: object}).prototype;
    if (instanceProto) {protos.push(instanceProto);}
  }
  for (const p of protos) {
    if (isLocal(p)) {tame(p);}
  }
  freezeAll([...ctors, ...namespaces, ...protos]);

  // 3. Read-only global bindings of the built-ins (values unchanged; the global object stays open).
  for (const name of [...CONSTRUCTORS, ...NAMESPACES]) {
    const desc = Object.getOwnPropertyDescriptor(g, name);
    const local = desc && 'value' in desc && desc.value && (typeof desc.value === 'object' || typeof desc.value === 'function') && isLocal(desc.value);
    if (desc && local && desc.configurable) {
      Object.defineProperty(g, name, {value: desc.value, writable: false, configurable: false, enumerable: desc.enumerable});
    }
  }
}

/** Known escapes; each entry names one that still works. Empty after a successful hardening. */
export function realmProbes(): string[] {
  const failed: string[] = [];
  const reached = (label: string, body: string) => {
    let got: unknown;
    try {
      got = RealFunction(`"use strict"; const k = "constr" + "uctor"; ${body}`)();
    } catch (e) {
      if (e instanceof SyntaxError) {return;} // a kind this engine can't compile at run time
      failed.push(`${label}: ${(e as Error)?.message ?? e}`);
      return;
    }
    if (!(got && throwers.has(got as object))) {failed.push(label);}
  };
  reached('function constructor', 'return (function () {})[k];');
  reached('arrow constructor', 'return (() => {})[k];');
  reached('generator constructor', 'return (function* () {})[k];');
  reached('async constructor', 'return (async function () {})[k];');
  reached('method constructor', 'return [].map[k];');
  reached('Object constructor', 'return Object[k];');
  for (const [label, obj] of [['Object.prototype', Object.prototype], ['Array.prototype', Array.prototype], ['Function.prototype', Function.prototype], ['Promise', Promise]] as const) {
    if (!Object.isFrozen(obj)) {failed.push(`${label} not frozen`);}
  }
  try {
    if (RealFunction('"use strict"; return (function () { return this; })();')() !== undefined) {failed.push('strict this');}
  } catch (e) {
    failed.push(`strict this: ${(e as Error)?.message ?? e}`);
  }
  try {
    RealFunction('"use strict"; Array.prototype.includes = null;')();
    failed.push('Array.prototype writable');
  } catch {
    // refused, as it should be
  }
  return failed;
}

let state: RealmState | null = null;

/** Hardens the realm once per process and reports whether checked scripts may run. */
export function hardenRealm(): RealmState {
  if (state) {return state;}
  try {
    harden();
  } catch (e) {
    state = {ok: false, problem: `hardening failed: ${(e as Error)?.message ?? e}`};
    return state;
  }
  const failed = realmProbes();
  state = failed.length ? {ok: false, problem: `self-check failed: ${failed.join(', ')}`} : {ok: true};
  return state;
}

/** True for the functions that stand in for code-building constructors. */
export function isRefusingConstructor(value: unknown): boolean {
  return !!value && typeof value === 'function' && throwers.has(value);
}
