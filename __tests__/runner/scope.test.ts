/**
 * Standard scoping of scripts (runner/scopeAnalysis.ts, design-script-isolation.md §13.4).
 */
import * as acorn from 'acorn';
import {analyzeScopes} from '../../src/runner/scopeAnalysis';

const parse = (source: string) => acorn.parse(source, {ecmaVersion: 2022, sourceType: 'script', locations: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true}) as any;

/** For each reference "name@line": the kind and line of its binding, or "global". */
function resolved(source: string): string[] {
  return analyzeScopes(parse(source)).references.map(r => `${r.name}@${r.node.loc!.start.line}${r.write ? '=' : ''} → ${r.binding ? `${r.binding.kind}@${r.binding.line}` : 'global'}`);
}

test('blocks: a let inside a block does not cover the same name outside', () => {
  expect(resolved('{ let a = 1; a; }\na;')).toEqual(['a@1 → let@1', 'a@2 → global']);
});

test('var and function declarations are hoisted to their function', () => {
  expect(resolved('f(); x;\n{ var x = 1; }\nfunction f() {}')).toEqual(['f@1 → function@3', 'x@1 → var@2', 'x@2= → var@2']);
});

test('parameters, defaults and catch', () => {
  expect(resolved('function g(p, q = p) { return q; }\ntry {} catch (e) { e; }')).toEqual(['p@1 → param@1', 'q@1 → param@1', 'e@2 → catch@2']);
});

test('loop heads are their own scope, and their bindings know the loop', () => {
  const a = analyzeScopes(parse('for (let i = 0; i < 3; i++) { const k = i; }\ni;'));
  const refs = a.references.map(r => `${r.name}${r.write ? '=' : ''} → ${r.binding ? r.binding.kind : 'global'}`);
  expect(refs).toEqual(['i → let', 'i= → let', 'i → let', 'i → global']);
  const k = a.bindings.find(b => b.name === 'k')!;
  expect(k.scope.loop?.type).toBe('ForStatement');
  const i = a.bindings.find(b => b.name === 'i')!;
  expect(i.scope.loop?.type).toBe('ForStatement');
});

test('nested functions see outer bindings; property names are not references', () => {
  expect(resolved('const o = {a: 1};\nconst f = () => o.a + o["b"];\nf();')).toEqual(['o@2 → const@1', 'o@2 → const@1', 'f@3 → const@2']);
});

test('writes: assignment, update, destructuring target, for…of target', () => {
  expect(resolved('let a; let b;\na = 1; b++;\n[a, {x: b}] = [1, {x: 2}];\nfor (a of []) {}')).toEqual([
    'a@2= → let@1', 'b@2= → let@1', 'a@3= → let@1', 'b@3= → let@1', 'a@4= → let@1',
  ]);
});

test('globals are what nothing declares', () => {
  expect(resolved('sn.log(Math.max(1, 2));')).toEqual(['sn@1 → global', 'Math@1 → global']);
});
