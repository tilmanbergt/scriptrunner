// @library std
// @version 0.2.0
// @requires sn 2
// @desc Convenience functions for SuperRunner scripts. Uses only the public sn object.
//
// Edit this file, then run `npm run gen-std` (npm run check fails while src/stdlib/std.generated.ts is
// stale, or when this file changed and @version didn't). Pages are numbered as sn numbers them (from 1).
// Each exported function has a /** doc */ comment: the generator turns them into the Help and the AI skill.

const MAX_KEYWORD = 43;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

function fail(fn, message) {
  throw new TypeError(`${fn}: ${message}`);
}

// ---- text ---------------------------------------------------------------

/** text.clean(s): collapses whitespace and trims. `text.clean("  a \n b ")` → "a b". */
function clean(s) {
  return String(s).replace(/\s+/g, ' ').trim();
}

// ---- keywords -----------------------------------------------------------

/** kw.norm(s): lower case, single spaces, trimmed - the form two keywords are compared in. */
function norm(s) {
  return clean(s).toLowerCase();
}

/** kw.same(a, b): whether two keywords are equal apart from case and spacing. `kw.same("GTD ", "gtd")` → true. */
function same(a, b) {
  return norm(a) === norm(b);
}

/** kw.fit(s): shortens text to the 43-character keyword limit, at a word boundary where possible, with "…". */
function fit(s) {
  const text = clean(s);
  if (text.length <= MAX_KEYWORD) return text;
  const room = MAX_KEYWORD - 1;
  const cut = text.lastIndexOf(' ', room);
  const end = cut >= Math.floor(room / 2) ? cut : room;
  return text.slice(0, end).trimEnd() + '…';
}

// ---- dates --------------------------------------------------------------

function pad(n) {
  return String(n).padStart(2, '0');
}

/** date.iso(d): "2026-11-29" for a Date, in local time. */
function iso(d) {
  if (!(d instanceof Date) || isNaN(d)) fail('date.iso', `needs a Date, got ${String(d)}`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function valid(y, m, d) {
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  return date.getMonth() === Number(m) - 1 && date.getDate() === Number(d) ? `${y}-${m}-${d}` : null;
}

/** date.fromName(name): the first date in a name - 2026-11-12, 20261112 or 12.11.2026 - as "2026-11-12", or null. */
function fromName(name) {
  const s = String(name);
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/) || s.match(/(?:^|\D)(\d{4})(\d{2})(\d{2})(?:\D|$)/);
  if (m) return valid(m[1], m[2], m[3]);
  m = s.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return valid(m[3], pad(m[2]), pad(m[1]));
  return null;
}

/** date.inRange(text, from, to): whether an ISO date (or text starting with one) lies in [from, to]; an empty bound is open. */
function inRange(text, from, to) {
  const m = ISO_DATE.exec(String(text));
  if (!m) return false;
  const d = m[0];
  return (!from || d >= from) && (!to || d <= to);
}

/** date.daysAgo(n): the ISO date n days before today. */
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return iso(d);
}

// ---- lists --------------------------------------------------------------

/** groupBy(list, keyFn): a Map of key → items, in first-seen order. */
function groupBy(list, keyFn) {
  const groups = new Map();
  for (const item of list) {
    const key = keyFn(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

// ---- search -------------------------------------------------------------

/**
 * find({folder, recursive, keywords, anyKeywords, dateFrom, dateTo, starred, changedSince}): pages matching
 * every given filter, as [{note, page, keywords}]. Whole-note reads only (fast). `folder` is required;
 * `keywords`: all of these (part match, any case); `anyKeywords`: at least one; `dateFrom`/`dateTo`: a date
 * keyword (YYYY-MM-DD…) in range; `starred`: pages with a five-star; `changedSince`: notes changed on or
 * after this ISO date. Needs // @read for the folder.
 */
async function find(options) {
  const o = options || {};
  if (typeof o.folder !== 'string' || !o.folder) fail('find', `'folder' must be text like "Note/Work", got ${String(o.folder)}`);
  const all = (o.keywords || []).map(norm);
  const any = (o.anyKeywords || []).map(norm);
  const contains = (list, wanted) => list.some(k => norm(k).includes(wanted));

  const hits = [];
  for (const note of await sn.notes({ folder: o.folder, recursive: o.recursive !== false })) {
    if (o.changedSince && iso(note.mtime) < o.changedSince) continue;
    const byPage = groupBy(await note.keywords(), k => k.page);
    const stars = o.starred ? new Set(await note.stars()) : null;
    for (let page = 1; page <= note.pageCount; page++) {
      const kws = (byPage.get(page) || []).map(k => k.text);
      if (!all.every(w => contains(kws, w))) continue;
      if (any.length && !any.some(w => contains(kws, w))) continue;
      if (stars && !stars.has(page)) continue;
      if ((o.dateFrom || o.dateTo) && !kws.some(k => inRange(k, o.dateFrom, o.dateTo))) continue;
      hits.push({ note, page, keywords: kws });
    }
  }
  return hits;
}

// ---- keyword changes ----------------------------------------------------

/** ensureKeyword(note, page, text, why?): plans adding `text` (shortened by kw.fit) unless an equal keyword is on the page. Returns whether it planned. Needs // @change keywords. */
async function ensureKeyword(note, page, text, why) {
  const has = (await note.keywords()).some(k => k.page === page && same(k.text, text));
  if (!has) sn.plan.addKeyword(note, page, fit(text), { why });
  return !has;
}

/** ensureNoKeyword(note, page, textOrRegExp, why?): plans removing every keyword on the page that equals the text (kw.same) or matches the RegExp. Returns the count. Needs // @delete keywords. */
async function ensureNoKeyword(note, page, match, why) {
  const test = match instanceof RegExp ? t => match.test(t) : t => same(t, match);
  let n = 0;
  for (const k of await note.keywords()) {
    if (k.page === page && test(k.text)) {
      sn.plan.removeKeyword(note, page, k.text, { why });
      n++;
    }
  }
  return n;
}

/**
 * renameKeywords(note, table, why?): `table` is {canonical: [variants…]} (compared with kw.same). Plans renaming
 * each variant to its canonical form, or removing it where the canonical form is already on the page. Returns
 * {renamed, removed}. Needs // @change keywords and // @delete keywords.
 */
async function renameKeywords(note, table, why) {
  if (typeof table !== 'object' || table === null) fail('renameKeywords', 'the table must be an object {canonical: [variants]}');
  const lookup = new Map();
  for (const canonical of Object.keys(table)) {
    lookup.set(norm(canonical), canonical);
    for (const v of table[canonical]) lookup.set(norm(v), canonical);
  }
  const keywords = (await note.keywords()).map(k => ({ page: k.page, text: k.text }));
  let renamed = 0, removed = 0;
  for (const kw of keywords) {
    const canonical = lookup.get(norm(kw.text));
    if (!canonical || canonical === kw.text) continue;
    const already = keywords.some(o => o !== kw && o.page === kw.page && o.text === canonical);
    if (already) {
      sn.plan.removeKeyword(note, kw.page, kw.text, { why: why || `duplicate of "${canonical}"` });
      removed++;
    } else {
      sn.plan.renameKeyword(note, kw.page, kw.text, canonical, { why: why || `variant of "${canonical}"` });
      kw.text = canonical;
      renamed++;
    }
  }
  return { renamed, removed };
}

// ---- exports ------------------------------------------------------------

// ---- data files (a file parameter's text) --------------------------------

/**
 * parseCsv(text, {separator = ","}): rows of a CSV text (quotes as in RFC 4180: "a, b" and "" inside quotes),
 * as `{rows, map}`: `rows` is a list of string lists, empty lines left out; `map` is a Map from each row's
 * first cell to its second (trimmed), for mapping tables. `std.parseCsv(await sn.params.mapping.text()).map`.
 */
function parseCsv(text, options) {
  const sep = options && options.separator !== undefined ? String(options.separator) : ',';
  if (sep.length !== 1 || sep === '"') fail('parseCsv', 'the separator must be one character, not a quote');
  const src = String(text).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let quoteLine = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        if (c === '\n') line++;
        cell += c;
      }
    } else if (c === '"' && cell === '') {
      quoted = true;
      quoteLine = line;
    } else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
      cell = '';
      line++;
    } else {
      cell += c;
    }
  }
  if (quoted) fail('parseCsv', `line ${quoteLine} of the CSV: a quote "…" isn't closed`);
  row.push(cell);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  const map = new Map();
  for (const r of rows) {
    if (r.length >= 2) map.set(r[0].trim(), r[1].trim());
  }
  return { rows, map };
}

/** parseJson(text): JSON.parse with the error's position given as a line: "line 3 of the JSON: Unexpected token". */
function parseJson(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  try {
    return JSON.parse(src);
  } catch (e) {
    const m = /position (\d+)/.exec(String(e && e.message));
    const at = m ? src.slice(0, Number(m[1])).split('\n').length : null;
    fail('parseJson', `${at ? `line ${at} of the JSON: ` : ''}${e && e.message ? e.message : String(e)}`);
  }
}

// ---- data files: plain text, lists, mappings, settings -------------------
// For a file parameter's text: `std.parseLines(await sn.params.words.text())`. Comment lines start with #.
// Errors name the line, and the file when options.name is given (`{name: sn.params.words.name}`).

function failAt(fn, options, line, message) {
  const file = options && options.name ? `${options.name}, ` : '';
  fail(fn, `${file}line ${line}: ${message}`);
}

/** parseText(text): the text without a leading byte-order mark, with every line end as "\n". */
function parseText(text) {
  return String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

/** The lines that carry content: trimmed, blank lines and lines starting with # left out. */
function contentLines(text) {
  const out = [];
  parseText(text).split('\n').forEach((raw, i) => {
    const t = raw.trim();
    if (t && !t.startsWith('#')) out.push({ text: t, line: i + 1 });
  });
  return out;
}

/** parseLines(text): one entry per line, trimmed, blank lines and "#" comment lines left out: a word list. `parseLines("a\n\n# x\n b ")` → ["a", "b"]. */
function parseLines(text) {
  return contentLines(text).map(l => l.text);
}

/**
 * parseMapping(text, {arrow = "=>", name}): lines like "gtd, getting things done => GTD" (variants, comma-separated,
 * then the target). Returns `{map, table}`: `map` is a Map from each variant **and the target itself**, compared as
 * kw.norm, to the target - look up with `map.get(kw.norm(text))`; `table` is {target: [variants…]}, the form
 * renameKeywords takes. Errors name the line: no arrow, an empty side, a variant with two targets.
 */
function parseMapping(text, options) {
  const arrow = options && options.arrow !== undefined ? String(options.arrow) : '=>';
  if (!arrow || arrow.includes(',')) fail('parseMapping', 'the arrow must be text without a comma, like "=>"');
  const map = new Map();
  const groups = new Map();   // target -> variants, in first-seen order
  for (const { text: t, line } of contentLines(text)) {
    const parts = t.split(arrow);
    if (parts.length !== 2) failAt('parseMapping', options, line, `write it like "variant, variant ${arrow} target"`);
    const target = clean(parts[1]);
    const variants = parts[0].split(',').map(clean).filter(Boolean);
    if (!target || !variants.length) failAt('parseMapping', options, line, `both sides of "${arrow}" need text`);
    for (const v of variants.concat([target])) {
      const other = map.get(norm(v));
      if (other !== undefined && other !== target) failAt('parseMapping', options, line, `"${v}" already maps to "${other}"`);
      map.set(norm(v), target);
    }
    if (target === '__proto__') failAt('parseMapping', options, line, '"__proto__" can\'t be a target');
    groups.set(target, (groups.get(target) || []).concat(variants.filter(v => !same(v, target))));
  }
  const table = {};
  for (const [target, variants] of groups) table[target] = variants;
  return { map, table };
}

/**
 * parseKeyValues(text, {name}): lines like "folder: Note/Work" or "days = 30" (split at the first ":" or "="), as a
 * Map of key → value, both trimmed; values stay text (`Number(v)` for a number). A line without ":" or "=", an empty
 * key or a key given twice is an error naming the line.
 */
function parseKeyValues(text, options) {
  const out = new Map();
  for (const { text: t, line } of contentLines(text)) {
    const m = /^([^:=]*)[:=](.*)$/.exec(t);
    const key = m ? m[1].trim() : '';
    if (!key) failAt('parseKeyValues', options, line, 'write it like "key: value"');
    if (out.has(key)) failAt('parseKeyValues', options, line, `"${key}" is given twice`);
    out.set(key, m[2].trim());
  }
  return out;
}

exports.find = find;
exports.parseCsv = parseCsv;
exports.parseJson = parseJson;
exports.parseText = parseText;
exports.parseLines = parseLines;
exports.parseMapping = parseMapping;
exports.parseKeyValues = parseKeyValues;
exports.ensureKeyword = ensureKeyword;
exports.ensureNoKeyword = ensureNoKeyword;
exports.renameKeywords = renameKeywords;
exports.kw = { same, norm, fit, MAX: MAX_KEYWORD };
exports.date = { iso, fromName, inRange, daysAgo };
exports.text = { clean };
exports.groupBy = groupBy;
