/**
 * Scopes of a script as standard JavaScript defines them, from the acorn tree
 * (design-script-isolation.md §13.4): function scopes (the script itself, each function) and block
 * scopes (blocks, loop heads, catch, switch), every binding with its kind, and every identifier
 * reference resolved to its binding or to the global level.
 *
 * Standard resolution, not the device's (where let/const act like var): it is what the author reads.
 * Used by the isolation check (which globals a script uses) and the Hermes warnings (hermesWarnings.ts).
 * Pure.
 */

type Node = {type: string; start: number; end: number; loc?: {start: {line: number; column: number}}} & Record<string, any>;

export type BindingKind = 'var' | 'let' | 'const' | 'param' | 'function' | 'class' | 'catch';

export interface Binding {
  name: string;
  kind: BindingKind;
  /** The declaring identifier. */
  node: Node;
  line: number;
  scope: Scope;
}

export interface Scope {
  kind: 'function' | 'block';
  node: Node;
  parent: Scope | null;
  /** The nearest function scope (itself for a function scope). */
  fn: Scope;
  /** The loop whose head or body this block belongs to, within the same function; null outside loops. */
  loop: Node | null;
  bindings: Map<string, Binding>;
}

export interface Reference {
  node: Node;
  name: string;
  scope: Scope;
  /** The binding it resolves to; null for a global (not declared anywhere around it). */
  binding: Binding | null;
  /** True when the reference is assigned to (`x = …`, `x++`, a destructuring target, `for (x of …)`). */
  write: boolean;
}

/** A function passed straight to a method call: `xs.some(x => …)` gives method "some". */
export interface CallbackUse {
  method: string;
  /** The function is async or a generator: its body can pause and continue later. */
  canPause: boolean;
}

export interface ScopeAnalysis {
  root: Scope;
  bindings: Binding[];
  references: Reference[];
  /** Function nodes passed directly as an argument of a method call, with the method's name. */
  callbacks: Map<Node, CallbackUse>;
}

export function lineOf(node: Node): number {
  return node.loc?.start.line ?? 0;
}

/** Keys that never hold code to walk (positions, names, the regex literal, …). */
const SKIP_KEYS = new Set(['type', 'start', 'end', 'loc', 'range', 'raw', 'value', 'regex', 'bigint', 'name', 'operator', 'kind', 'sourceType']);

export function analyzeScopes(ast: Node): ScopeAnalysis {
  const bindings: Binding[] = [];
  const callbacks = new Map<Node, CallbackUse>();
  const raw: {node: Node; scope: Scope; write: boolean}[] = [];

  const newScope = (kind: Scope['kind'], node: Node, parent: Scope | null, loop: Node | null): Scope => {
    const scope = {kind, node, parent, fn: null as unknown as Scope, loop, bindings: new Map()} as Scope;
    scope.fn = kind === 'function' || !parent ? scope : parent.fn;
    return scope;
  };
  const root = newScope('function', ast, null, null);

  const declare = (scope: Scope, id: Node, kind: BindingKind) => {
    // A later declaration of the same name in the same scope (a var twice, a function and a var) keeps the first.
    if (scope.bindings.has(id.name)) {return;}
    const b: Binding = {name: id.name, kind, node: id, line: lineOf(id), scope};
    scope.bindings.set(id.name, b);
    bindings.push(b);
  };

  /** Binds the identifiers of a pattern; walks its default values and computed keys as code. */
  const bindPattern = (p: Node | null | undefined, scope: Scope, kind: BindingKind, codeScope: Scope) => {
    if (!p) {return;}
    switch (p.type) {
      case 'Identifier':
        declare(scope, p, kind);
        return;
      case 'ObjectPattern':
        for (const prop of p.properties) {
          if (prop.type === 'RestElement') {bindPattern(prop.argument, scope, kind, codeScope);} else {
            if (prop.computed) {visit(prop.key, codeScope);}
            bindPattern(prop.value, scope, kind, codeScope);
          }
        }
        return;
      case 'ArrayPattern':
        for (const el of p.elements) {bindPattern(el, scope, kind, codeScope);}
        return;
      case 'AssignmentPattern':
        bindPattern(p.left, scope, kind, codeScope);
        visit(p.right, codeScope);
        return;
      case 'RestElement':
        bindPattern(p.argument, scope, kind, codeScope);
        return;
    }
  };

  /** An assignment target: identifiers in it are writes; member expressions and defaults are code. */
  const assignTarget = (p: Node | null | undefined, scope: Scope) => {
    if (!p) {return;}
    switch (p.type) {
      case 'Identifier':
        raw.push({node: p, scope, write: true});
        return;
      case 'ObjectPattern':
        for (const prop of p.properties) {
          if (prop.type === 'RestElement') {assignTarget(prop.argument, scope);} else {
            if (prop.computed) {visit(prop.key, scope);}
            assignTarget(prop.value, scope);
          }
        }
        return;
      case 'ArrayPattern':
        for (const el of p.elements) {assignTarget(el, scope);}
        return;
      case 'AssignmentPattern':
        assignTarget(p.left, scope);
        visit(p.right, scope);
        return;
      case 'RestElement':
        assignTarget(p.argument, scope);
        return;
      default:
        visit(p, scope); // a member expression: its object and computed key are reads
    }
  };

  /** Hoists var and function declarations of a function body (not into nested functions). */
  const hoist = (node: Node, fnScope: Scope) => {
    if (!node || typeof node !== 'object') {return;}
    if (Array.isArray(node)) {
      node.forEach(n => hoist(n, fnScope));
      return;
    }
    if (typeof node.type !== 'string') {return;}
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression' || node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {return;}
    if (node.type === 'VariableDeclaration' && node.kind === 'var') {
      for (const d of node.declarations) {
        const ids: Node[] = [];
        collectIds(d.id, ids);
        ids.forEach(id => declare(fnScope, id, 'var'));
      }
    }
    for (const key of Object.keys(node)) {
      if (SKIP_KEYS.has(key)) {continue;}
      const v = node[key];
      if (v && typeof v === 'object') {hoist(v, fnScope);}
    }
  };

  /** Declares the let/const/function/class of a statement list in `scope` before walking it (TDZ aside). */
  const declareBlock = (statements: Node[], scope: Scope) => {
    for (const s of statements) {
      if (s.type === 'VariableDeclaration' && s.kind !== 'var') {
        for (const d of s.declarations) {
          const ids: Node[] = [];
          collectIds(d.id, ids);
          ids.forEach(id => declare(scope, id, s.kind as BindingKind));
        }
      } else if (s.type === 'FunctionDeclaration' && s.id) {
        declare(scope, s.id, 'function');
      } else if (s.type === 'ClassDeclaration' && s.id) {
        declare(scope, s.id, 'class');
      }
    }
  };

  const fnNode = (node: Node, scope: Scope) => {
    const fs = newScope('function', node, scope, null);
    if (node.type === 'FunctionExpression' && node.id) {declare(fs, node.id, 'function');}
    for (const p of node.params) {bindPattern(p, fs, 'param', fs);}
    if (node.body.type === 'BlockStatement') {
      hoist(node.body.body, fs);
      declareBlock(node.body.body, fs);
      node.body.body.forEach((s: Node) => visit(s, fs));
    } else {
      visit(node.body, fs);
    }
  };

  const visit = (node: Node | null | undefined, scope: Scope): void => {
    if (!node || typeof node.type !== 'string') {return;}
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
      const p = node.callee.property;
      const method = !node.callee.computed && p.type === 'Identifier' ? p.name : p.type === 'Literal' && typeof p.value === 'string' ? p.value : null;
      if (method) {
        for (const arg of node.arguments) {
          if (arg.type === 'ArrowFunctionExpression' || arg.type === 'FunctionExpression') {
            callbacks.set(arg, {method, canPause: !!arg.async || !!arg.generator});
          }
        }
      }
    }
    switch (node.type) {
      case 'Identifier':
        raw.push({node, scope, write: false});
        return;
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        fnNode(node, scope);
        return;
      case 'ClassDeclaration':
      case 'ClassExpression': {
        const cs = newScope('block', node, scope, scope.loop);
        if (node.type === 'ClassExpression' && node.id) {declare(cs, node.id, 'class');}
        visit(node.superClass, scope);
        for (const m of node.body.body) {
          if (m.computed) {visit(m.key, cs);}
          if (m.value) {visit(m.value, cs);}
        }
        return;
      }
      case 'BlockStatement': {
        const bs = newScope('block', node, scope, scope.loop);
        declareBlock(node.body, bs);
        node.body.forEach((s: Node) => visit(s, bs));
        return;
      }
      case 'StaticBlock':
        node.body.forEach((s: Node) => visit(s, scope));
        return;
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        const head = newScope('block', node, scope, node);
        const decl = node.type === 'ForStatement' ? node.init : node.left;
        if (decl && decl.type === 'VariableDeclaration') {
          if (decl.kind !== 'var') {
            for (const d of decl.declarations) {bindPattern(d.id, head, decl.kind as BindingKind, head);}
          }
          for (const d of decl.declarations) {
            if (decl.kind === 'var') {assignTarget(d.id, head);}
            if (d.init) {visit(d.init, head);}
          }
        } else if (node.type === 'ForStatement') {
          visit(node.init, head);
        } else {
          assignTarget(decl, head);
        }
        if (node.type === 'ForStatement') {
          visit(node.test, head);
          visit(node.update, head);
        } else {
          visit(node.right, head);
        }
        visit(node.body, head);
        return;
      }
      case 'WhileStatement':
      case 'DoWhileStatement': {
        visit(node.test, scope);
        // The body counts as inside the loop, like a for loop's body.
        const loopScope = newScope('block', node, scope, node);
        visit(node.body, loopScope);
        return;
      }
      case 'CatchClause': {
        const cs = newScope('block', node, scope, scope.loop);
        bindPattern(node.param, cs, 'catch', cs);
        visit(node.body, cs);
        return;
      }
      case 'SwitchStatement': {
        visit(node.discriminant, scope);
        const ss = newScope('block', node, scope, scope.loop);
        for (const c of node.cases) {declareBlock(c.consequent, ss);}
        for (const c of node.cases) {
          visit(c.test, ss);
          c.consequent.forEach((s: Node) => visit(s, ss));
        }
        return;
      }
      case 'VariableDeclaration':
        for (const d of node.declarations) {
          // let/const were declared by declareBlock (or the loop head); var by hoist. Initial values are code.
          if (node.kind === 'var') {assignTarget(d.id, scope);} else {walkPatternCode(d.id, scope);}
          if (d.init) {visit(d.init, scope);}
        }
        return;
      case 'AssignmentExpression':
        assignTarget(node.left, scope);
        visit(node.right, scope);
        return;
      case 'UpdateExpression':
        if (node.argument.type === 'Identifier') {raw.push({node: node.argument, scope, write: true});} else {visit(node.argument, scope);}
        return;
      case 'MemberExpression':
        visit(node.object, scope);
        if (node.computed) {visit(node.property, scope);}
        return;
      case 'Property':
      case 'PropertyDefinition':
      case 'MethodDefinition':
        if (node.computed) {visit(node.key, scope);}
        if (node.value) {visit(node.value, scope);}
        return;
      case 'LabeledStatement':
        visit(node.body, scope);
        return;
      case 'BreakStatement':
      case 'ContinueStatement':
      case 'MetaProperty':
      case 'Literal':
      case 'TemplateElement':
      case 'ThisExpression':
      case 'Super':
      case 'DebuggerStatement':
      case 'EmptyStatement':
        return;
    }
    for (const key of Object.keys(node)) {
      if (SKIP_KEYS.has(key)) {continue;}
      const v = node[key];
      if (Array.isArray(v)) {v.forEach(c => c && typeof c === 'object' && visit(c, scope));} else if (v && typeof v === 'object' && typeof v.type === 'string') {visit(v, scope);}
    }
  };

  /** Default values and computed keys inside a let/const pattern are code. */
  const walkPatternCode = (p: Node | null | undefined, scope: Scope) => {
    if (!p) {return;}
    if (p.type === 'ObjectPattern') {
      for (const prop of p.properties) {
        if (prop.type === 'RestElement') {walkPatternCode(prop.argument, scope);} else {
          if (prop.computed) {visit(prop.key, scope);}
          walkPatternCode(prop.value, scope);
        }
      }
    } else if (p.type === 'ArrayPattern') {
      p.elements.forEach((e: Node) => walkPatternCode(e, scope));
    } else if (p.type === 'AssignmentPattern') {
      walkPatternCode(p.left, scope);
      visit(p.right, scope);
    } else if (p.type === 'RestElement') {
      walkPatternCode(p.argument, scope);
    }
  };

  hoist(ast.body, root);
  declareBlock(ast.body, root);
  ast.body.forEach((s: Node) => visit(s, root));

  const references: Reference[] = raw.map(r => {
    let s: Scope | null = r.scope;
    let binding: Binding | null = null;
    while (s) {
      const b = s.bindings.get(r.node.name);
      if (b) {
        binding = b;
        break;
      }
      s = s.parent;
    }
    return {node: r.node, name: r.node.name, scope: r.scope, binding, write: r.write};
  });
  return {root, bindings, references, callbacks};
}

/** Every identifier a pattern declares. */
function collectIds(p: Node | null | undefined, out: Node[]): void {
  if (!p) {return;}
  switch (p.type) {
    case 'Identifier':
      out.push(p);
      break;
    case 'ObjectPattern':
      for (const prop of p.properties) {collectIds(prop.type === 'RestElement' ? prop.argument : prop.value, out);}
      break;
    case 'ArrayPattern':
      p.elements.forEach((e: Node) => collectIds(e, out));
      break;
    case 'AssignmentPattern':
      collectIds(p.left, out);
      break;
    case 'RestElement':
      collectIds(p.argument, out);
      break;
  }
}

/** True when `inner` is `outer` or nested in it. */
export function isWithin(inner: Scope, outer: Scope): boolean {
  for (let s: Scope | null = inner; s; s = s.parent) {
    if (s === outer) {return true;}
  }
  return false;
}
