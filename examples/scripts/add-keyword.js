// @name    Add a keyword to many notes
// @desc    Adds one keyword to a page (or every page) of the notes in a folder. Pages that already have it are skipped.
// @read    param:folder
// @change  keywords in param:folder
// @use     std
// @param   keyword text   "Keyword"
// @param   folder  folder "Notes in" default:current-folder
// @param   deep    bool   "Include subfolders" default:false
// @param   page    number "On page" default:1 min:1
// @param   every   bool   "On every page instead"
// @param   named   text   "Only notes whose name contains" optional

const std = sn.use('std');
const { keyword, folder, deep, page, every, named } = sn.params;
if (keyword.length > std.kw.MAX) sn.log(`The keyword is longer than ${std.kw.MAX} characters and will be shortened.`);

for (const note of await sn.notes({ folder, recursive: deep })) {
  if (named && !std.kw.norm(note.name).includes(std.kw.norm(named))) continue;
  const first = every ? 1 : page;
  const last = every ? note.pageCount : Math.min(page, note.pageCount);
  if (first > last) { sn.count('notes too short'); continue; }
  for (let p = first; p <= last; p++) {
    if (await std.ensureKeyword(note, p, keyword)) sn.count('pages');
  }
}
