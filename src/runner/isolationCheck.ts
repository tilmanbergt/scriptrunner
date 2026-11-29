/**
 * The static isolation check (design-script-isolation.md §4.1, L6a): looks at a script's syntax tree
 * before any of its code runs and finds what would get around `sn`: forbidden globals
 * (domain/isolationRules.ts), forbidden properties, writes to globals, `import()`, `with`, `debugger`.
 *
 * A global is a name the script doesn't declare anywhere. "Anywhere" is a simplification of real
 * scopes: a script that declares `Function` in one block and calls the global `Function` in another
 * passes this check, and meets the runtime barriers instead (the shadow parameters bind every
 * forbidden name to undefined, the hardened realm, §4.3–§4.4).
 *
 * It can't see computed names (`x["constr" + "uctor"]`): that is the hardened realm's job.
 * Pure apart from acorn-walk.
 */
import * as walk from 'acorn-walk';
import {globalWriteProblem, identifierProblem, IsolationProblem, memberProblem} from '../domain/isolationRules';

type Node = {type: string; start: number; end: number; loc?: {start: {line: number; column: number}}} & Record<string, any>;

export interface IsolationFinding extends IsolationProblem {
  line: number;
  column: number;
}

/** Every identifier node a binding pattern declares (`a`, `{b, c: d}`, `[e, ...f]`, `g = 1`). */
function patternIdentifiers(pattern: Node | null | undefined, out: Node[]): void {
  if (!pattern) {return;}
  switch (pattern.type) {
    case 'Identifier':
      out.push(pattern);
      break;
    case 'ObjectPattern':
      for (const p of pattern.properties) {patternIdentifiers(p.type === 'RestElement' ? p.argument : p.value, out);}
      break;
    case 'ArrayPattern':
      for (const el of pattern.elements) {patternIdentifiers(el, out);}
      break;
    case 'AssignmentPattern':
      patternIdentifiers(pattern.left, out);
      break;
    case 'RestElement':
      patternIdentifiers(pattern.argument, out);
      break;
  }
}

/** The identifier nodes that declare names (variables, functions, classes, parameters, catch). */
function declarations(ast: Node): Node[] {
  const out: Node[] = [];
  walk.full(ast as any, (n: any) => {
    const node = n as Node;
    switch (node.type) {
      case 'VariableDeclarator':
        patternIdentifiers(node.id, out);
        break;
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        if (node.id) {out.push(node.id);}
        for (const p of node.params) {patternIdentifiers(p, out);}
        break;
      case 'ClassDeclaration':
      case 'ClassExpression':
        if (node.id) {out.push(node.id);}
        break;
      case 'CatchClause':
        patternIdentifiers(node.param, out);
        break;
    }
  });
  return out;
}

/** The property name of `x.name`, `x["name"]` or ``x[`name`]``; null when it is computed from code. */
function staticMemberName(node: Node): string | null {
  const p = node.property as Node;
  if (!node.computed) {return p.type === 'Identifier' ? (p.name as string) : null;}
  if (p.type === 'Literal' && typeof p.value === 'string') {return p.value;}
  if (p.type === 'TemplateLiteral' && p.expressions.length === 0) {return p.quasis[0]?.value?.cooked ?? null;}
  return null;
}

/** All findings in the script, in source order. Empty when the script passes. */
export function checkIsolation(ast: Node): IsolationFinding[] {
  const findings: IsolationFinding[] = [];
  const at = (node: Node, problem: IsolationProblem) => {
    const loc = node.loc?.start ?? {line: 0, column: 0};
    findings.push({...problem, line: loc.line, column: loc.column + 1});
  };

  const binders = new Set<Node>(declarations(ast));
  const declared = new Set<string>([...binders].map(n => n.name as string));

  /** A name used as a global (not declared anywhere in the script). */
  const refuseGlobalUse = (node: Node) => {
    const name = node.name as string;
    // `__` names are refused even when declared: they would clash with the runner's own helpers.
    if (declared.has(name) && !name.startsWith('__')) {return;}
    const problem = identifierProblem(name);
    if (problem) {at(node, problem);}
  };

  const member = (n: any) => {
    const node = n as Node;
    const name = staticMemberName(node);
    const problem = name === null ? null : memberProblem(name);
    if (problem) {at(node.property, problem);}
  };

  walk.ancestor(ast as any, {
    Identifier(n: any, _s: unknown, ancestors: any[]) {
      const node = n as Node;
      refuseGlobalUse(node);
      const parent = ancestors[ancestors.length - 2] as Node | undefined;
      if (parent?.type === 'UpdateExpression' && !declared.has(node.name)) {at(node, globalWriteProblem(node.name));}
    },
    // acorn-walk reports declared names and assignment targets as VariablePattern.
    VariablePattern(n: any) {
      const node = n as Node;
      if (binders.has(node)) {
        if ((node.name as string).startsWith('__')) {refuseGlobalUse(node);}
        return;
      }
      if (!declared.has(node.name)) {
        const problem = identifierProblem(node.name);
        at(node, problem ?? globalWriteProblem(node.name));
      }
    },
    MemberExpression: member,
    // An assignment target `x.name = …` is reported as MemberPattern.
    MemberPattern: member,
    ImportExpression(n: any) {
      at(n, {message: "import(…) isn't available: scripts are one file; use // @use std for the library", escape: false});
    },
    MetaProperty(n: any) {
      if (n.meta?.name === 'import') {at(n, {message: "import.meta isn't available in scripts", escape: false});}
    },
    WithStatement(n: any) {
      at(n, {message: "with isn't allowed in scripts", escape: false});
    },
    DebuggerStatement(n: any) {
      at(n, {message: "debugger isn't allowed in scripts", escape: false});
    },
  } as any);

  return findings.sort((a, b) => a.line - b.line || a.column - b.column);
}
