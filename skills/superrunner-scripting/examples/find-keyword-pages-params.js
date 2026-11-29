// @name    Find pages with a keyword
// @desc    Lists the pages in a folder that carry a keyword (case and spacing don't matter). Tap a result to go to the page. Changes nothing.
// @read    param:folder
// @use     std
// @param   keyword text   "Keyword"
// @param   folder  folder "Folder to search" default:current-folder
// @param   limit   number "At most this many results" default:50 min:1 max:2000 step:10

const std = sn.use('std');
const { keyword, folder, limit } = sn.params;
let found = 0;

for (const note of await sn.notes({ folder })) {
  for (const { page, text } of await note.keywords()) {
    if (!std.kw.same(text, keyword)) continue;
    sn.report.add({ note, page, text: `${note.name} · p. ${page}` });
    found++;
    if (found >= limit) break;
  }
  if (found >= limit) break;
}

sn.log(found >= limit ? `Stopped at ${limit} results.` : `${found} pages with "${keyword}".`);
