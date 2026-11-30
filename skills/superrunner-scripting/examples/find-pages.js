// @name    Find pages
// @desc    Finds pages by keywords, date keyword and five-star in a folder. Tap a result to go to the page. Changes nothing.
// @read    param:folder
// @use     std
// @param   folder   folder "Folder to search" default:current-folder
// @param   deep     bool   "Include subfolders" default:true
// @param   all      text   "Keywords, all of these (a, b, …)" optional
// @param   any      text   "At least one of these (a, b, …)" optional
// @param   days     number "Date keyword in the last … days (0: any)" default:0 min:0 max:3650 step:7
// @param   from     text   "…or date keyword from (YYYY-MM-DD)" optional
// @param   to       text   "…to (YYYY-MM-DD)" optional
// @param   starred  bool   "Only pages with a five-star"
// @param   markdown bool   "Also write the list as pages.txt"

const std = sn.use('std');
const { folder, deep, all, any, days, from, to, starred, markdown } = sn.params;

const list = s => (s ? s.split(',').map(std.text.clean).filter(Boolean) : []);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
for (const d of [from, to]) {
  if (d && !ISO.test(d)) throw new Error(`"${d}" isn't a date like 2026-11-30.`);
}
const dateFrom = days > 0 ? std.date.daysAgo(days) : from;
const dateTo = days > 0 ? std.date.iso(new Date()) : to;
if (!list(all).length && !list(any).length && !dateFrom && !dateTo && !starred) {
  throw new Error('Give at least one filter: a keyword, a date or "five-star".');
}

const hits = await std.find({
  folder, recursive: deep,
  keywords: list(all), anyKeywords: list(any),
  dateFrom, dateTo, starred,
});

const md = [`# Pages in ${folder}`, ''];
for (const [note, pages] of std.groupBy(hits, h => h.note)) {
  md.push(`## ${note.name}`, '');
  for (const { page, keywords } of pages) {
    const why = keywords.join(' · ') || '(no keywords)';
    sn.report.add({ note, page, text: `${note.name} · p. ${page} · ${why}` });
    md.push(`- p. ${page}: ${why}`);
  }
  md.push('');
}
if (markdown && hits.length) sn.out.write('pages.txt', md.join('\n'));
sn.log(`${hits.length} pages found.`);
