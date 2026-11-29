/**
 * Turns a user script into the body of a `new Function` that Hermes' runtime compiler accepts and
 * that can always be stopped (docs/dev/history/technical-design-mvp.md §3.7, S0 §10–§11):
 *
 * 1. async/await → generators. Hermes compiles `new Function` at runtime but refuses async
 *    functions; generators work. `await x` → `(yield x)`, async functions return
 *    `__co(function* () {…}, this, arguments)`; the whole script is one generator, so top-level
 *    await works.
 * 2. Loop guard. A timer can't stop a script that keeps the thread busy (`while (true) {}`), so
 *    every loop body starts with a guard and every plain function body with `__tick();`. Where
 *    `yield` is allowed (top level, async functions) the guard is `if (__tick()) yield __pause();`,
 *    which also hands the thread back every ~100 ms so the screen updates and Cancel works.
 * 3. Unstoppable stop. Every `catch (e)` first rethrows SuperRunner's stop signal, so a script's
 *    try/catch can't swallow "took too long" or "cancelled".
 *
 * 4. Isolation check (design-script-isolation.md §4.1) on the same syntax tree, before any rewrite:
 *    a script that names what would get around `sn` is refused with its line (isolationCheck.ts).
 *    The body is strict code (`"use strict"`), so `this` in a plain call is undefined.
 *
 * Every insertion stays on its line, so script line N is line N + 1 of the returned body.
 * Refused with the script line: async methods, async generators, `for await`, a destructuring
 * pattern in `catch`, and the syntax Hermes' runtime compiler refuses (domain/engineRules.ts: classes,
 * `**`, `??=`/`||=`/`&&=`, `1_000`, named regex groups, regex flags d and v). Pure apart from acorn and magic-string.
 */
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import MagicString from 'magic-string';
import {ISOLATION_PREFIX, SHADOWED_GLOBALS as ISOLATION_SHADOWED} from '../domain/isolationRules';
import {checkIsolation} from './isolationCheck';
import {ENGINE_SYNTAX_MESSAGES, hasNamedGroup, UNSUPPORTED_REGEX_FLAGS} from '../domain/engineRules';

export class ScriptSyntaxError extends Error {
  readonly line: number;
  readonly column: number;
  constructor(message: string, line: number, column: number) {
    super(`line ${line}: ${message}`);
    this.name = 'ScriptSyntaxError';
    this.line = line;
    this.column = column;
  }
}

/**
 * A script that names something the isolation check refuses (design-script-isolation.md §4.1). For
 * escape attempts the message starts with ISOLATION_PREFIX.
 */
export class ScriptIsolationError extends ScriptSyntaxError {
  readonly escape: boolean;
  constructor(message: string, line: number, column: number, escape: boolean) {
    super(message, line, column);
    this.name = 'ScriptIsolationError';
    this.escape = escape;
    if (escape) {this.message = `${ISOLATION_PREFIX} ${this.message}`;}
  }
}

type Node = acorn.Node & Record<string, any>;

function fail(node: Node, message: string): never {
  const loc = (node as any).loc?.start ?? {line: 0, column: 0};
  throw new ScriptSyntaxError(message, loc.line, loc.column + 1);
}

const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const LOOP_TYPES = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);

/** The closest enclosing function of the node at the end of `ancestors`, or null at top level. */
function enclosingFunction(ancestors: Node[]): Node | null {
  for (let i = ancestors.length - 2; i >= 0; i--) {
    if (FUNCTION_TYPES.has(ancestors[i].type)) {return ancestors[i];}
  }
  return null;
}

/** True where `yield` is valid after the rewrite: top level, or directly inside an async function. */
function canYield(ancestors: Node[]): boolean {
  const fn = enclosingFunction(ancestors);
  return fn === null || fn.async === true;
}

/** Line of script source → line of the generated body. */
export const BODY_LINE_OFFSET = 1;

export function transformScript(source: string): string {
  let ast: Node;
  try {
    ast = acorn.parse(source, {
      ecmaVersion: 2022,
      sourceType: 'script',
      allowAwaitOutsideFunction: true,
      allowReturnOutsideFunction: true,
      locations: true,
    }) as Node;
  } catch (e: any) {
    const loc = e?.loc ?? {line: 0, column: 0};
    throw new ScriptSyntaxError(String(e?.message ?? e).replace(/\s*\(\d+:\d+\)$/, ''), loc.line, loc.column + 1);
  }
  const [finding] = checkIsolation(ast as any);
  if (finding) {throw new ScriptIsolationError(finding.message, finding.line, finding.column, finding.escape);}
  const s = new MagicString(source);

  const guardLoopBody = (body: Node, yieldOk: boolean) => {
    const guard = yieldOk ? 'if (__tick()) yield __pause();' : '__tick();';
    if (body.type === 'BlockStatement') {
      s.appendLeft(body.start + 1, ` ${guard}`);
    } else {
      s.appendLeft(body.start, `{ ${guard} `);
      s.appendRight(body.end, ' }');
    }
  };

  walk.ancestor(ast, {
    // Syntax Hermes' runtime compiler doesn't take (domain/engineRules.ts): refused with the line and
    // what to write instead, before anything runs, instead of the device's "invalid statement".
    Class(node: Node) {
      fail(node, ENGINE_SYNTAX_MESSAGES.class);
    },
    BinaryExpression(node: Node) {
      if (node.operator === '**') {fail(node, ENGINE_SYNTAX_MESSAGES.exponent);}
    },
    AssignmentExpression(node: Node) {
      if (node.operator === '**=') {fail(node, ENGINE_SYNTAX_MESSAGES.exponent);}
      if (node.operator === '||=' || node.operator === '&&=' || node.operator === '??=') {fail(node, ENGINE_SYNTAX_MESSAGES.logicalAssign);}
    },
    Literal(node: Node) {
      if ((typeof node.value === 'number' || node.bigint !== undefined) && String(node.raw).includes('_')) {
        fail(node, ENGINE_SYNTAX_MESSAGES.numericSeparator);
      }
      if (node.regex) {
        if (hasNamedGroup(node.regex.pattern)) {fail(node, ENGINE_SYNTAX_MESSAGES.namedGroup);}
        const flag = UNSUPPORTED_REGEX_FLAGS.find(f => String(node.regex.flags).includes(f));
        if (flag) {fail(node, ENGINE_SYNTAX_MESSAGES.regexFlag(flag));}
      }
    },
    ForOfStatement(node: Node) {
      if (node.await) {fail(node, '"for await" is not supported; use a normal loop with await inside');}
    },
    AwaitExpression(node: Node, _state: unknown, ancestors: Node[]) {
      const fn = enclosingFunction(ancestors);
      if (fn && !fn.async) {fail(node, 'await is only allowed in async functions or at the top level');}
      s.overwrite(node.start, node.argument.start, '(yield ');
      s.appendLeft(node.end, ')');
    },
    CatchClause(node: Node) {
      const body = node.body as Node;
      if (!node.param) {
        s.appendLeft(body.start, '(__e) ');
        s.appendLeft(body.start + 1, ' if (__isStop(__e)) throw __e;');
      } else if (node.param.type === 'Identifier') {
        const name = node.param.name;
        s.appendLeft(body.start + 1, ` if (__isStop(${name})) throw ${name};`);
      } else {
        fail(node, 'a destructuring pattern in catch is not supported; use catch (e) and destructure inside');
      }
    },
  } as any);

  // Loops and functions in a second pass: their insertions must land after the ones above at the
  // same offsets (the async wrapper opens before a loop guard at the start of a function body).
  walk.ancestor(ast, {
    Function(node: Node, _state: unknown, ancestors: Node[]) {
      const parent = ancestors[ancestors.length - 2];
      const body = node.body as Node;
      if (node.async) {
        if (parent && (parent.type === 'MethodDefinition' || (parent.type === 'Property' && (parent.method || parent.kind !== 'init')))) {
          fail(node, 'async methods are not supported; use an async function');
        }
        if (node.generator) {fail(node, 'async generators are not supported');}
        const asyncEnd = source.indexOf('async', node.start) + 'async'.length;
        s.remove(node.start, asyncEnd);
        if (node.type === 'ArrowFunctionExpression') {
          if (body.type === 'BlockStatement') {
            s.prependLeft(body.start, '__co(function* () ');
            s.appendRight(body.end, ', this)');
          } else {
            s.prependLeft(body.start, '__co(function* () { return ');
            s.appendRight(body.end, '; }, this)');
          }
        } else {
          s.prependLeft(body.start + 1, ' return __co(function* () {');
          s.appendRight(body.end - 1, '}, this, arguments); ');
        }
        return;
      }
      // Plain function: one tick per call, so endless recursion is stopped by the budget too.
      if (body.type === 'BlockStatement') {
        s.appendLeft(body.start + 1, ' __tick();');
      } else {
        s.prependLeft(body.start, '(__tick(), ');
        s.appendRight(body.end, ')');
      }
    },
    Statement(node: Node, _state: unknown, ancestors: Node[]) {
      if (!LOOP_TYPES.has(node.type)) {return;}
      guardLoopBody(node.body as Node, canYield(ancestors));
    },
  } as any);

  return `"use strict"; return __co(function* () {\n${s.toString()}\n}, this);`;
}

/** Names the generated body expects as parameters, in order (runner/execute.ts passes them). */
export const RUNTIME_PARAMS = ['sn', '__co', '__tick', '__pause', '__isStop'] as const;

/**
 * Globals bound to undefined around every script and library: the second barrier behind the static
 * check (domain/isolationRules.ts, design-script-isolation.md §4.4).
 */
export const SHADOWED_GLOBALS = ISOLATION_SHADOWED;
