// @name List text boxes
// @desc Lists every text box with its page, in Results and as text-boxes.csv. Changes nothing.

const { pageCount, name } = sn.note();
const rows = ['page,text'];
for (let p = 1; p <= pageCount; p++) {
  for (const box of await sn.elements(p, { type: 'textbox' })) {
    const text = (box.text || '').replace(/\s+/g, ' ').trim();
    sn.report.add({ page: p, text: text || '(empty)' });
    rows.push(`${p},"${text.replace(/"/g, '""')}"`);
    sn.count('text boxes');
  }
}
sn.out.write('text-boxes.csv', rows.join('\n') + '\n');
sn.log(`${rows.length - 1} text boxes in ${name}`);
