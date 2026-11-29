/**
 * SuperRunner S0 spike v2: turns a script that uses async/await into one that only uses
 * generators, because Hermes' runtime compiler (new Function) rejects async functions
 * ("async functions are unsupported", S0 report P1b) while the bundle itself runs generators
 * natively. Lines stay where they were, so an error's line number is the script's line number.
 *
 *   await x                      -> (yield x)
 *   async function f(a) { b }    -> function f(a) { return __co(function* () { b }, this, arguments); }
 *   async (a) => { b }           -> (a) => __co(function* () { b }, this)
 *   async (a) => expr            -> (a) => __co(function* () { return expr; }, this)
 *   async function (a) { b }     -> function (a) { return __co(function* () { b }, this, arguments); }
 * Refused with a clear message: async methods, async generators, for await, top-level await
 * inside a plain (non-async) nested function.
 */
const acorn = require('acorn');
const walk = require('acorn-walk');
const MagicString = require('magic-string');

class ScriptSyntaxError extends Error {
  constructor(message, line, column) {
    super(`line ${line}: ${message}`);
    this.name = 'ScriptSyntaxError';
    this.line = line;
    this.column = column;
  }
}

function fail(node, message) {
  throw new ScriptSyntaxError(message, node.loc.start.line, node.loc.start.column + 1);
}

/** The runtime driver: runs a generator, resolving each yielded value like await does. */
function __co(genFn, self, args) {
  return new Promise((resolve, reject) => {
    let gen;
    try {
      gen = genFn.apply(self, args || []);
    } catch (e) {
      reject(e);
      return;
    }
    const step = (method, value) => {
      let r;
      try {
        r = gen[method](value);
      } catch (e) {
        reject(e);
        return;
      }
      if (r.done) {
        resolve(r.value);
        return;
      }
      Promise.resolve(r.value).then(v => step('next', v), e => step('throw', e));
    };
    step('next', undefined);
  });
}

/**
 * Returns the body for new Function('sn', '__co', ...): the whole script runs as one generator,
 * so top-level await works. Script line N is line N + 1 of the returned body.
 */
function transformScript(source) {
  let ast;
  try {
    ast = acorn.parse(source, {
      ecmaVersion: 2022,
      sourceType: 'script',
      allowAwaitOutsideFunction: true,
      allowReturnOutsideFunction: true,
      locations: true,
    });
  } catch (e) {
    const loc = e.loc || {line: 0, column: 0};
    throw new ScriptSyntaxError(e.message.replace(/\s*\(\d+:\d+\)$/, ''), loc.line, loc.column + 1);
  }
  const s = new MagicString(source);

  walk.ancestor(ast, {
    ForOfStatement(node) {
      if (node.await) fail(node, '"for await" is not supported; use a normal loop with await inside');
    },
    MethodDefinition(node) {
      if (node.value.async) fail(node, 'async methods are not supported; use an async function');
    },
    Property(node) {
      if (node.value && node.value.async && (node.method || node.kind !== 'init')) {
        fail(node, 'async methods are not supported; use an async function');
      }
    },
    AwaitExpression(node, ancestors) {
      // The closest function must be async, or there is none (top level = the script generator).
      for (let i = ancestors.length - 2; i >= 0; i--) {
        const a = ancestors[i];
        if (/Function/.test(a.type)) {
          if (!a.async) fail(node, 'await is only allowed in async functions or at the top level');
          break;
        }
      }
      s.overwrite(node.start, node.argument.start, '(yield ');
      s.appendLeft(node.end, ')');
    },
    Function(node, ancestors) {
      if (!node.async) return;
      const parent = ancestors[ancestors.length - 2];
      if (parent && (parent.type === 'MethodDefinition' || (parent.type === 'Property' && (parent.method || parent.kind !== 'init')))) {
        fail(node, 'async methods are not supported; use an async function');
      }
      if (node.generator) fail(node, 'async generators are not supported');
      // Drop the "async" keyword (keep the text length's line breaks: there are none in "async").
      const asyncEnd = source.indexOf('async', node.start) + 'async'.length;
      s.remove(node.start, asyncEnd);
      const body = node.body;
      if (node.type === 'ArrowFunctionExpression') {
        if (body.type === 'BlockStatement') {
          s.appendLeft(body.start, '__co(function* () ');
          s.appendRight(body.end, ', this)');
        } else {
          s.appendLeft(body.start, '__co(function* () { return ');
          s.appendRight(body.end, '; }, this)');
        }
      } else {
        s.appendLeft(body.start + 1, ' return __co(function* () {');
        s.appendRight(body.end - 1, '}, this, arguments); ');
      }
    },
  });

  return `"use strict"; return __co(function* () {\n${s.toString()}\n}, this);`;
}

module.exports = {transformScript, __co, ScriptSyntaxError};
