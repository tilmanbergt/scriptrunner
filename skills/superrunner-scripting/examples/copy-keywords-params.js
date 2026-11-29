// @name    Copy keywords from another note
// @desc    Adds the keywords of a note you pick to the open note, on the page you choose. Keywords that page already has are skipped.
// @read    param:source
// @change  keywords
// @use     std
// @param   source note   "Copy keywords from"
// @param   page   number "Add them to page" default:1 min:1
// @param   only   text   "Only keywords containing" optional

const std = sn.use('std');
const { source, page, only } = sn.params;
const target = sn.note();

if (source.path === target.path) throw new Error('Pick another note than the open one.');
if (page > target.pageCount) throw new Error(`${target.name} has ${target.pageCount} pages: pick a page from 1 to ${target.pageCount}.`);

const seen = new Set();
for (const { text } of await source.keywords()) {
  const key = std.kw.norm(text);
  if (only && !key.includes(std.kw.norm(only))) continue;
  if (seen.has(key)) continue;
  seen.add(key);
  await std.ensureKeyword(target, page, text, `from ${source.name}`);
}

sn.log(`${seen.size} keywords from ${source.name}.`);
