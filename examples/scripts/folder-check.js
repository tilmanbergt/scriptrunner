// @name    Folder check
// @desc    Looks through a folder for notes without keywords, pages without keywords and notes not changed for a long time. Changes nothing.
// @read    param:folder
// @use     std
// @param   folder folder "Folder to check" default:current-folder
// @param   deep   bool   "Include subfolders" default:true
// @param   days   number "Not changed for at least … days" default:180 min:1 step:30
// @param   pages  bool   "Also list single pages without keywords"

const std = sn.use('std');
const { folder, deep, days, pages } = sn.params;
const before = std.date.daysAgo(days);

const notes = await sn.notes({ folder, recursive: deep });
const noKeywords = [];
const stale = [];
const bare = [];   // {note, page}

for (const note of notes) {
  sn.count('notes');
  sn.count('pages', note.pageCount);
  const kws = await note.keywords();
  sn.count('keywords', kws.length);
  sn.count('five-star pages', (await note.stars()).length);
  if (!kws.length) noKeywords.push(note);
  else if (pages) {
    const tagged = new Set(kws.map(k => k.page));
    for (let page = 1; page <= note.pageCount; page++) if (!tagged.has(page)) bare.push({ note, page });
  }
  if (std.date.iso(note.mtime) < before) stale.push(note);
}

sn.section('Notes without any keyword');
for (const note of noKeywords) sn.report.add({ note, page: 1, text: `${note.path} · ${note.pageCount} pages` });

sn.section(`Not changed since ${before}`);
stale.sort((a, b) => a.mtime - b.mtime);
for (const note of stale) sn.report.add({ note, page: 1, text: `${note.path} · ${std.date.iso(note.mtime)}` });

if (pages) {
  sn.section('Pages without keywords');
  for (const { note, page } of bare) sn.report.add({ note, page, text: `${note.name} · p. ${page}` });
}

sn.log(`${notes.length} notes: ${noKeywords.length} without keywords, ${stale.length} unchanged for ${days}+ days.`);
