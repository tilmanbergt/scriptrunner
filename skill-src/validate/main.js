// ---- validate.js main (hand-written part, skill-src/validate/main.js) ----
// Checks a SuperRunner script before it goes to the device: syntax, header and rights (the plugin's own
// parser, generated in above), libraries, calls that don't exist, globals that aren't allowed, 0-based pages.
//   node validate.js my-script.js [more.js …]      exit code 1 when a script has an error

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

function validate(source) {
  const errors = [];
  const warnings = [];
  const header = parseScriptHeader(source);

  const rights = parseRights(header);
  if (!rights.ok) errors.push(`line ${rights.line}: ${rights.error}`);
  const uses = parseUses(header);
  if (!uses.ok) errors.push(`line ${uses.line}: ${uses.error}`);
  else for (const name of uses.names) if (!LIBRARIES[name]) errors.push(`@use ${name}: SuperRunner has no library "${name}" (it has: ${Object.keys(LIBRARIES).join(', ')})`);

  try {
    // Built from text, so a transpiler that rewrites async functions (as in tests) leaves it alone.
    const AsyncFunction = new Function('return (async function () {}).constructor')();
    new AsyncFunction('sn', source);
  } catch (e) {
    errors.push(`syntax: ${e.message}`);
  }

  const code = source.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, m => ' '.repeat(m.length));

  for (const m of code.matchAll(/\bsn((?:\.[A-Za-z_$][\w$]*)+)/g)) {
    const path = m[1].slice(1);
    const known = SN_KEYS.some(k => path === k || path.startsWith(`${k}.`) || k.startsWith(`${path}.`));
    if (!known) errors.push(`line ${lineOf(source, m.index)}: sn.${path} doesn't exist (see references/api.md)`);
  }
  for (const m of code.matchAll(/\bsn\.use\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    if (!uses.ok || !uses.names.includes(m[1])) errors.push(`line ${lineOf(source, m.index)}: sn.use("${m[1]}") needs // @use ${m[1]} in the header`);
  }
  for (const g of FORBIDDEN_GLOBALS) {
    const re = new RegExp(`(^|[^.\\w$])${g}\\s*[(.\\[]`, 'g');
    for (const m of code.matchAll(re)) errors.push(`line ${lineOf(source, m.index + m[1].length)}: ${g} isn't available in SuperRunner scripts`);
  }
  if (/^\s*(import|export)\s/m.test(code)) errors.push('import/export: scripts are one file; use // @use std for the library');
  for (const m of code.matchAll(/for\s*\(\s*(?:let|var)\s+(\w+)\s*=\s*0\s*;\s*\1\s*<=?\s*[\w.()]*pageCount/g)) {
    errors.push(`line ${lineOf(source, m.index)}: pages count from 1: write for (let ${m[1]} = 1; ${m[1]} <= ….pageCount; ${m[1]}++)`);
  }
  for (const m of code.matchAll(/\.elements\(\s*0\s*[,)]/g)) errors.push(`line ${lineOf(source, m.index)}: page 0 doesn't exist: pages count from 1`);
  if (rights.ok && !rights.declared) warnings.push('no rights lines: the script may only read the open note');
  if (/sn\.plan\./.test(code) && rights.ok && rights.rights.change.length === 0 && rights.rights.delete.length === 0) {
    errors.push('sn.plan is used but the header declares no @change or @delete');
  }
  return {errors, warnings};
}

if (typeof require !== 'undefined' && require.main === module) {
  const fs = require('fs');
  const files = process.argv.slice(2);
  if (!files.length) {
    console.log(`SuperRunner ${STAMP.plugin}, sn ${STAMP.sn}: node validate.js <script.js> [...]`);
    process.exit(2);
  }
  let failed = false;
  for (const file of files) {
    const {errors, warnings} = validate(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    for (const w of warnings) console.log(`${file}: note: ${w}`);
    for (const e of errors) console.log(`${file}: error: ${e}`);
    if (errors.length) failed = true;
    else console.log(`${file}: ok`);
  }
  process.exit(failed ? 1 : 0);
}

if (typeof module !== 'undefined') module.exports = {validate, STAMP};
