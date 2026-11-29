// @name Keyword index
// @desc Lists every keyword in a folder with how often it occurs. Changes nothing.
// @read folder:Note

// ---- edit these lines ----
const FOLDER = 'Note';
const SHOW_VARIANTS = true;   // log keywords that differ only in case or spaces
// --------------------------

const notes = await sn.notes({ folder: FOLDER, recursive: true });
const byKeyword = new Map();   // keyword -> {count, notes: Set, first: {note, page}}

for (const note of notes) {
  for (const kw of await note.keywords()) {
    const entry = byKeyword.get(kw.text) || { count: 0, notes: new Set(), first: { note, page: kw.page } };
    entry.count++;
    entry.notes.add(note.path);
    byKeyword.set(kw.text, entry);
  }
}

const sorted = [...byKeyword.entries()].sort((a, b) => b[1].count - a[1].count);
for (const [text, e] of sorted) {
  sn.report.add({ note: e.first.note, page: e.first.page, text: `${text} · ${e.count}× in ${e.notes.size} notes` });
}

if (SHOW_VARIANTS) {
  const groups = new Map();
  for (const [text] of sorted) {
    const key = text.toLowerCase().replace(/\s+/g, '');
    groups.set(key, [...(groups.get(key) || []), text]);
  }
  for (const variants of groups.values()) {
    if (variants.length > 1) sn.log(`variants: ${variants.map(v => `"${v}"`).join(', ')}`);
  }
}

sn.log(`${byKeyword.size} keywords in ${notes.length} notes`);
