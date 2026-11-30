// @name    Mark pages
// @desc    Draws a small square in a corner of the pages of the open note that carry a keyword or a five-star (or of every page). Shows how a script draws.
// @change  elements
// @use     std
// @param   keyword text   "Pages with this keyword (empty: all)" optional
// @param   starred bool   "Or with a five-star"
// @param   size    number "Square size (pixels)" default:60 min:10 max:400 step:10
// @param   x       number "Distance from the left" default:20 min:0
// @param   y       number "Distance from the top" default:20 min:0

const std = sn.use('std');
const { keyword, starred, size, x, y } = sn.params;
const note = sn.note();

const pages = new Set();
if (keyword) for (const k of await note.keywords()) if (std.kw.same(k.text, keyword)) pages.add(k.page);
if (starred) for (const p of await note.stars()) pages.add(p);
const all = !keyword && !starred;

for (let page = 1; page <= note.pageCount; page++) {
  if (!all && !pages.has(page)) continue;
  sn.plan.addRect(page, { x, y, w: size, h: size }, { why: all ? 'every page' : keyword || 'five-star' });
  sn.count('pages');
}
