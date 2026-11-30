// @name    Keywords from folder and file name
// @desc    Adds the note's folder name and a date found in its file name as keywords, e.g. "Kunde A/2026-11-12 Kickoff" → "Kunde A", "2026-11-12".
// @read    param:folder
// @change  keywords in param:folder
// @use     std
// @param   folder  folder "Notes in" default:current-folder
// @param   name    bool   "Add the note's folder name" default:true
// @param   parents bool   "…and the folders above it, up to the one picked"
// @param   date    bool   "Add a date from the file name" default:true
// @param   page    number "On page" default:1 min:1

const std = sn.use('std');
const { folder, name, parents, date, page } = sn.params;

const notes = await sn.notes({ folder, recursive: true });
for (const note of notes) {
  if (page > note.pageCount) continue;
  const below = note.folder.slice(folder.length).split('/').filter(Boolean);   // folders under the picked one
  const wanted = [];
  if (parents) wanted.push(...below.slice(0, -1));
  if (name && below.length) wanted.push(below[below.length - 1]);
  const d = date ? std.date.fromName(note.name) : null;
  if (d) wanted.push(d);
  for (const text of wanted) {
    if (await std.ensureKeyword(note, page, text, `from ${note.path}`)) sn.count('keywords');
  }
}
sn.log(`${notes.length} notes looked at.`);
