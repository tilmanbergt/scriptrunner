// @name Remove keywords
// @desc Removes keywords that match a pattern from the open note. Asks for confirmation at Apply; Undo afterwards.
// @read current
// @delete keywords
// For a whole folder: // @read folder:…, // @delete keywords in folder:…, and sn.notes() instead of sn.note().

// ---- edit these lines ----
const PATTERNS = [
  /^todo-/i,          // an old prefix
  /^(test|tmp)$/i,
];
// --------------------------

const note = sn.note();
let count = 0;

for (const kw of await note.keywords()) {
  if (PATTERNS.some(p => p.test(kw.text))) {
    sn.plan.removeKeyword(note, kw.page, kw.text);
    count++;
  }
}

sn.log(`${count} keywords to remove in ${note.name}`);
