// @name    List text boxes
// @desc    Lists the text boxes of a note with their page, in Results and as text-boxes.csv / .md. Changes nothing.
// @read    param:note
// @use     std
// @param   note     note "Note" default:current
// @param   contains text "Only text boxes containing" optional

const std = sn.use('std');
const { note, contains } = sn.params;

const csv = ['page,text'];
const md = [`# Text boxes in ${note.name}`, ''];
for (let page = 1; page <= note.pageCount; page++) {
  for (const box of await note.elements(page, { type: 'textbox' })) {
    const text = std.text.clean(box.text || '');
    if (contains && !std.kw.norm(text).includes(std.kw.norm(contains))) continue;
    sn.report.add({ note, page, text: text || '(empty)' });
    csv.push(`${page},"${text.replace(/"/g, '""')}"`);
    md.push(`- p. ${page}: ${text}`);
    sn.count('text boxes');
  }
}
sn.out.write('text-boxes.csv', csv.join('\n') + '\n');
sn.out.write('text-boxes.txt', md.join('\n') + '\n');
sn.log(`${csv.length - 1} text boxes in ${note.name}.`);
