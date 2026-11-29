// @name Count text boxes
// @desc Counts the text boxes in this note. Reads only.

const { pageCount } = sn.note();
let n = 0;
for (let p = 1; p <= pageCount; p++) {
  n += (await sn.elements(p, { type: 'textbox' })).length;
}
sn.log(`${n} text boxes in ${pageCount} pages`);
