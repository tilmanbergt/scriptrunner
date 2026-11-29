// @name Find pages (with std)
// @desc Finds pages by keyword and date keyword, using the std library. Changes nothing.
// @use std
// @read folder:Note/Work
const { find } = sn.use('std');

const hits = await find({
  folder: 'Note/Work',
  keywords: ['Projekt-X'],
  dateFrom: '2026-11-01',
  dateTo: '2026-11-30',
});

for (const hit of hits) {
  sn.report.add({ note: hit.note, page: hit.page, text: hit.keywords.join(' · ') });
}
sn.log(`${hits.length} pages found`);
