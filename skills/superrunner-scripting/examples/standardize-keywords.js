// @name    Standardize keywords (spelling list)
// @desc    Brings keyword variants to one spelling, using a .txt list from EXPORT/SuperRunner/Data with lines like "gtd, getting things done => GTD". Report only, unless Change is on.
// @read    param:source, param:list
// @change  keywords in param:source
// @delete  keywords in param:source
// @use     std
// @param   source folder "Notes to scan" default:current-folder
// @param   deep   bool   "Include subfolders" default:true
// @param   list   file   "Spelling list" accept:.txt in:EXPORT/SuperRunner/Data default:EXPORT/SuperRunner/Data/Examples/keyword-map.txt
// @param   change bool   "Change (off: only report)"

const std = sn.use('std');
const { source, deep, list, change } = sn.params;

// Lines like "gtd, getting things done => GTD"; the right spelling also fixes its own case variants.
const { map, table } = std.parseMapping(await list.text(), { name: list.name });
sn.log(`${Object.keys(table).length} spellings from ${list.name}`);

for (const note of await sn.notes({ folder: source, recursive: deep })) {
  if (change) {
    const { renamed, removed } = await std.renameKeywords(note, table, `list ${list.name}`);
    sn.count('renamed', renamed);
    sn.count('removed as duplicates', removed);
    continue;
  }
  for (const { page, text } of await note.keywords()) {
    const right = map.get(std.kw.norm(text));
    if (!right || right === text) continue;
    sn.report.add({ note, page, text: `${text} → ${right}` });
    sn.count('variants found');
  }
}
