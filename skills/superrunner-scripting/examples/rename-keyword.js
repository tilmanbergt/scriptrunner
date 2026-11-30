// @name    Rename a keyword
// @desc    Renames a keyword in a folder, in every spelling (case and spaces don't matter). Where the new name is already on the page, the old one is removed.
// @read    param:folder
// @change  keywords in param:folder
// @delete  keywords in param:folder
// @use     std
// @param   from   text   "Old keyword"
// @param   to     text   "New keyword"
// @param   folder folder "Notes in" default:current-folder
// @param   deep   bool   "Include subfolders" default:true

const std = sn.use('std');
const { from, to, folder, deep } = sn.params;
if (to.length > std.kw.MAX) throw new Error(`"${to}" is longer than ${std.kw.MAX} characters.`);

const table = {};
table[to] = [from];
for (const note of await sn.notes({ folder, recursive: deep })) {
  const { renamed, removed } = await std.renameKeywords(note, table, `"${from}" → "${to}"`);
  sn.count('renamed', renamed);
  sn.count('removed as duplicates', removed);
}
