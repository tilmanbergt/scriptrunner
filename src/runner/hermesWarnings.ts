/**
 * Warnings where a script may behave differently on the Supernote than it reads
 * (design-script-isolation.md §13): Hermes treats `let` and `const` like `var`, one variable per function.
 * The device check of 2026-11-29 showed it (probe 5, Settings → Check the script engine).
 *
 * Warnings don't stop a script. They are shown in the Scripts tab and written into the run log. Each one
 * is a rule an author can check against the code (§13.2 H-R3):
 *
 * - W1 a function created in a loop uses a let/const that belongs to the loop, unless it runs at once:
 *   passed straight to an array method that calls it before returning (IMMEDIATE_METHODS), and not
 *   async (decided 2026-11-30, §13.11);
 * - W2 a let/const declares again a name an enclosing block, or a parameter, of the same function declares;
 * - W3 a value is assigned to a const;
 * - W4 a let/const is used before its declaration, in the same function.
 *
 * Pure apart from acorn.
 */
import * as acorn from 'acorn';
import {analyzeScopes, Binding, lineOf, Reference, Scope, ScopeAnalysis} from './scopeAnalysis';
import {SCRIPT_PARSE_OPTIONS} from './scriptTransform';

export type HermesWarningCode = 'W1' | 'W2' | 'W3' | 'W4';

export interface HermesWarning {
  code: HermesWarningCode;
  line: number;
  /** "line 12: …", the text the Scripts tab and the run log show. */
  message: string;
}

const BLOCK_SCOPED = new Set(['let', 'const']);

/**
 * Array methods that call their callback before they return, so a callback passed to them straight runs
 * in the same loop pass (§13.11). An async callback can pause at an await and continue later: not exempt.
 */
export const IMMEDIATE_METHODS: ReadonlySet<string> = new Set([
  'some', 'every', 'map', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'forEach',
  'reduce', 'reduceRight', 'flatMap', 'sort',
]);

/** The function scope just inside `outer` on the way out from `scope`; null when `scope` is in `outer` itself. */
function functionBelow(scope: Scope, outer: Scope): Scope | null {
  let below: Scope | null = null;
  for (let s: Scope | null = scope.fn; s && s !== outer; s = s.parent ? s.parent.fn : null) {below = s;}
  return below;
}

export function hermesWarnings(analysis: ScopeAnalysis): HermesWarning[] {
  const out: HermesWarning[] = [];
  const seen = new Set<string>();
  const add = (code: HermesWarningCode, line: number, text: string) => {
    const message = `line ${line}: ${text}`;
    if (seen.has(message)) {return;}
    seen.add(message);
    out.push({code, line, message});
  };
  const blockScoped = (r: Reference): r is Reference & {binding: Binding} => !!r.binding && BLOCK_SCOPED.has(r.binding.kind);

  /** Every function between the reference and the binding's function runs at once (§13.11). */
  const runsAtOnce = (from: Scope, outer: Scope): boolean => {
    for (let f: Scope = from.fn; f !== outer; f = f.parent!.fn) {
      const use = analysis.callbacks.get(f.node);
      if (!use || use.canPause || !IMMEDIATE_METHODS.has(use.method)) {return false;}
    }
    return true;
  };

  // W1: functions created in a loop that use the loop's let/const and may run later.
  const w1Done = new Set<string>();
  for (const r of analysis.references) {
    if (!blockScoped(r)) {continue;}
    const b = r.binding;
    if (!b.scope.loop || r.scope.fn === b.scope.fn) {continue;}
    const fn = functionBelow(r.scope, b.scope.fn);
    if (!fn || runsAtOnce(r.scope, b.scope.fn)) {continue;}
    const key = `${fn.node.start}:${b.node.start}`;
    if (w1Done.has(key)) {continue;}
    w1Done.add(key);
    add('W1', lineOf(r.node), `this function uses ${b.name}, which all passes of the loop on line ${lineOf(b.scope.loop)} share on the Supernote. If it runs after its pass (later, or after an await), it sees the value of the last pass.`);
  }

  // W2: a let/const declared again inside the same function.
  for (const b of analysis.bindings) {
    if (!BLOCK_SCOPED.has(b.kind) || b.scope.kind !== 'block') {continue;}
    for (let s = b.scope.parent; s; s = s.parent) {
      const outer = s.bindings.get(b.name);
      if (outer) {
        add('W2', b.line, `${b.name} is declared again here (first on line ${outer.line}); on the Supernote both are the same variable, so this one overwrites the other.`);
        break;
      }
      if (s === b.scope.fn) {break;}
    }
  }

  // W3: assignments to a const.
  for (const r of analysis.references) {
    if (r.write && r.binding?.kind === 'const') {
      add('W3', lineOf(r.node), `${r.name} is a const; on the Supernote assigning to it doesn't fail, the value changes.`);
    }
  }

  // W4: a let/const used before its declaration in the same function.
  for (const r of analysis.references) {
    if (!blockScoped(r)) {continue;}
    const b = r.binding;
    if (r.scope.fn !== b.scope.fn || r.node.start >= b.node.start) {continue;}
    add('W4', lineOf(r.node), `${b.name} is used before it is declared on line ${b.line}; on the Supernote it is undefined here.`);
  }

  return out.sort((a, b) => a.line - b.line);
}

/** The warnings for a script's source; none when it doesn't parse (the transform reports that). */
export function scriptWarnings(source: string): HermesWarning[] {
  let ast: unknown;
  try {
    ast = acorn.parse(source, SCRIPT_PARSE_OPTIONS);
  } catch {
    return [];
  }
  return hermesWarnings(analyzeScopes(ast as never));
}
