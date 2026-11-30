/**
 * The static isolation check (design-script-isolation.md §4.1, L6a): looks at a script's syntax tree
 * before any of its code runs and finds what would get around `sn`: forbidden globals
 * (domain/isolationRules.ts), forbidden properties, writes to globals, `import()`, `with`, `debugger`.
 *
 * A global is a name no declaration around it covers, by standard scoping (scopeAnalysis.ts, design
 * §13.4): a script that declares `Function` in one block and uses `Function` outside it is refused.
 * The shadow parameters (every forbidden name bound to undefined) stay as the second barrier.
 *
 * It can't see computed names (`x["constr" + "uctor"]`): that is the hardened realm's job.
 * Pure apart from acorn-walk.
 */
import * as walk from 'acorn-walk';
import {globalWriteProblem, identifierProblem, IsolationProblem, memberProblem} from '../domain/isolationRules';
import {analyzeScopes} from './scopeAnalysis';

type Node = {type: string; start: number; end: number; loc?: {start: {line: number; column: number}}} & Record<string, any>;

export interface IsolationFinding extends IsolationProblem {
  line: number;
  column: number;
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

  // Globals by standard scoping (scopeAnalysis.ts): a name is a global where no declaration around it covers it.
  const {bindings, references} = analyzeScopes(ast);
  for (const b of bindings) {
    // `__` names are refused even when declared: they would clash with the runner's own helpers.
    if (b.name.startsWith('__')) {at(b.node, identifierProblem(b.name)!);}
  }
  for (const r of references) {
    if (r.binding) {continue;}
    const problem = identifierProblem(r.name);
    if (problem) {at(r.node, problem);} else if (r.write) {at(r.node, globalWriteProblem(r.name));}
  }

  const member = (n: any) => {
    const node = n as Node;
    const name = staticMemberName(node);
    const problem = name === null ? null : memberProblem(name);
    if (problem) {at(node.property, problem);}
  };

  walk.ancestor(ast as any, {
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
