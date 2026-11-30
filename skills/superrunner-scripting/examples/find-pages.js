// @name Find pages
// @desc Finds pages by keyword, date keyword, five-star and file date. Changes nothing.
// @read folder:Note/Work
// The same with the std library: see find-pages-std.js.

// ---- edit these lines ----
const FOLDER = 'Note/Work';
const ALL_KEYWORDS = ['Projekt-X'];        // page must have all of these (any case, part match)
const ANY_KEYWORDS = [];                   // and at least one of these, if any are given
const DATE_FROM = '2026-11-01';            // date keywords (YYYY-MM-DD…, as Kept GTD writes them) in this range
const DATE_TO = '2026-11-30';              //   '' = don't filter by date keyword
const ONLY_STARRED = false;                // only pages with a five-star
const CHANGED_SINCE = '';                  // only notes whose file changed on/after this date, '' = any
// --------------------------

const ISO = /^\d{4}-\d{2}-\d{2}/;
const has = (list, wanted) => list.some(k => k.toLowerCase().includes(wanted.toLowerCase()));
const hasAll = (list, words) => words.every(w => has(list, w));
const hasAny = (list, words) => words.some(w => has(list, w));

const notes = await sn.notes({ folder: FOLDER, recursive: true });
let hits = 0;

for (const note of notes) {
  if (CHANGED_SINCE && note.mtime < new Date(CHANGED_SINCE)) continue;

  const perPage = new Map();                       // page -> [keyword text]
  for (const kw of await note.keywords()) {
    perPage.set(kw.page, [...(perPage.get(kw.page) || []), kw.text]);
  }
  const starred = ONLY_STARRED ? new Set(await note.stars()) : null;

  for (let page = 1; page <= note.pageCount; page++) {
    const kws = perPage.get(page) || [];
    if (!hasAll(kws, ALL_KEYWORDS)) continue;
    if (ANY_KEYWORDS.length && !hasAny(kws, ANY_KEYWORDS)) continue;
    if (starred && !starred.has(page)) continue;

    let date = '';
    if (DATE_FROM || DATE_TO) {
      const dates = kws.map(k => (k.match(ISO) || [''])[0]).filter(Boolean).sort();
      date = dates.find(d => (!DATE_FROM || d >= DATE_FROM) && (!DATE_TO || d <= DATE_TO)) || '';
      if (!date) continue;
    }

    hits++;
    const why = [date, ...kws.filter(k => !ISO.test(k))].filter(Boolean).join(' · ');
    sn.report.add({ note, page, text: why || '(no keywords)' });
  }
}

sn.log(`${hits} pages found in ${notes.length} notes`);
