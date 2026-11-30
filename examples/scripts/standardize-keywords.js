// @name Standardize keywords
// @desc Renames keyword variants to one spelling (e.g. "gtd", "Gtd " -> "GTD"). You review every change.
// @read folder:Note
// @change keywords in folder:Note
// @delete keywords in folder:Note
// Run "Keyword index" first to see which variants exist. With std: standardize-keywords-std.js.

// ---- edit these lines ----
const FOLDER = 'Note';
// canonical spelling -> variants. Variants match in any case, ignoring outer spaces.
const MAP = {
  'GTD': ['gtd', 'getting things done'],
  'Projekt-X': ['projekt x', 'projektx', 'proj-x'],
  'Meeting': ['meeting', 'besprechung', 'mtg'],
};
// Also fix pure case/space variants of the canonical names themselves ("gtd " -> "GTD").
const FIX_CASE = true;
// --------------------------

const lookup = new Map();   // normalized variant -> canonical
for (const [canonical, variants] of Object.entries(MAP)) {
  for (const v of variants) lookup.set(v.trim().toLowerCase(), canonical);
  if (FIX_CASE) lookup.set(canonical.toLowerCase(), canonical);
}

// Another keyword than kw on its page with the given text. A helper taking its values as parameters, so
// the loop below creates no function that uses the loop's variables (SuperRunner would warn).
const otherOnPage = (list, kw, text) => list.some(o => o !== kw && o.page === kw.page && o.text === text);

const notes = await sn.notes({ folder: FOLDER, recursive: true });
let renamed = 0, removed = 0;

for (const note of notes) {
  // What sn returns is read-only: copy, so a rename can be noted for the next keyword on the page.
  const keywords = (await note.keywords()).map(k => ({ page: k.page, text: k.text }));
  for (const kw of keywords) {
    const canonical = lookup.get(kw.text.trim().toLowerCase());
    if (!canonical || canonical === kw.text) continue;

    const alreadyThere = otherOnPage(keywords, kw, canonical);
    if (alreadyThere) {
      sn.plan.removeKeyword(note, kw.page, kw.text, { why: `duplicate of "${canonical}"` });
      removed++;
    } else {
      sn.plan.renameKeyword(note, kw.page, kw.text, canonical);
      kw.text = canonical;   // a second variant on the same page becomes a duplicate
      renamed++;
    }
  }
}

sn.log(`${renamed} renames, ${removed} duplicates removed, in ${notes.length} notes`);
