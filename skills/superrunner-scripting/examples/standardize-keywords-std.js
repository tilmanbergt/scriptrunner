// @name Standardize keywords (with std)
// @desc Renames keyword variants to one spelling, using the std library. You review every change.
// @use std
// @read folder:Note
// @change keywords in folder:Note
// @delete keywords in folder:Note
const { renameKeywords } = sn.use('std');

const TABLE = {
  'GTD': ['getting things done'],
  'Projekt-X': ['projekt x', 'projektx', 'proj-x'],
  'Meeting': ['besprechung', 'mtg'],
};

for (const note of await sn.notes({ folder: 'Note', recursive: true })) {
  const { renamed, removed } = await renameKeywords(note, TABLE);
  sn.count('renamed', renamed);
  sn.count('duplicates removed', removed);
}
