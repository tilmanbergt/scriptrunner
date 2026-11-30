// @name    Keyword index
// @desc    Lists every keyword in a folder with how often it occurs, and spellings that differ only in case or spaces. Writes keywords.csv. Changes nothing.
// @read    param:folder
// @use     std
// @param   folder folder "Folder" default:current-folder
// @param   deep   bool   "Include subfolders" default:true
// @param   min    number "Only keywords used at least … times" default:1 min:1

const std = sn.use('std');
const { folder, deep, min } = sn.params;

const all = [];   // {note, page, text}
const notes = await sn.notes({ folder, recursive: deep });
for (const note of notes) {
  for (const { page, text } of await note.keywords()) all.push({ note, page, text });
}

const byText = std.groupBy(all, k => k.text);
const rows = [...byText].sort((a, b) => b[1].length - a[1].length);
const csv = ['keyword,count,notes'];

sn.section('Keywords');
for (const [text, uses] of rows) {
  const noteCount = new Set(uses.map(u => u.note.path)).size;
  csv.push(`"${text.replace(/"/g, '""')}",${uses.length},${noteCount}`);
  if (uses.length < min) continue;
  sn.report.add({ note: uses[0].note, page: uses[0].page, text: `${text} · ${uses.length}× in ${noteCount} notes` });
}

sn.section('Spelling variants');
for (const variants of std.groupBy(byText.keys(), std.kw.norm).values()) {
  if (variants.length < 2) continue;
  const first = byText.get(variants[0])[0];
  sn.report.add({ note: first.note, page: first.page, text: variants.map(v => `"${v}"`).join(', ') });
  sn.count('variant groups');
}

sn.out.write('keywords.csv', csv.join('\n') + '\n');
sn.log(`${byText.size} keywords in ${notes.length} notes.`);
