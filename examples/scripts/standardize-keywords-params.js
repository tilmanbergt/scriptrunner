// @name    Standardize keywords (mapping table)
// @desc    Renames keyword variants to one spelling, using a mapping table you pick: one "old,new" pair per line, in a .csv file in EXPORT/SuperRunner/Data. Report only, unless Rename is on.
// @read    param:source, param:mapping
// @change  keywords in param:source
// @use     std
// @param   source  folder "Notes to scan" default:current-folder
// @param   deep    bool   "Include subfolders" default:true
// @param   mapping file   "Mapping table" accept:.csv in:EXPORT/SuperRunner/Data
// @param   rename  bool   "Rename (off: only report)"
// @param   prefix  text   "Only keywords starting with" optional

const std = sn.use('std');
const { source, deep, mapping, rename, prefix } = sn.params;
const map = std.parseCsv(await mapping.text()).map;
sn.log(`${map.size} mappings from ${mapping.name}`);

for (const note of await sn.notes({ folder: source, recursive: deep })) {
  for (const { page, text } of await note.keywords()) {
    if (prefix && !text.startsWith(prefix)) continue;
    const to = map.get(text);
    if (!to || to === text) continue;
    sn.count('variants found');
    sn.report.add({ note, page, text: `${text} → ${to}` });
    if (rename) sn.plan.renameKeyword(note, page, text, to, { why: `mapping table ${mapping.name}` });
  }
}
