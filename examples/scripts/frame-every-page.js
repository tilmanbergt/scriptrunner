// @name Frame every page
// @desc Proposes a small rectangle in the top left corner of every page.
// @change elements

const { pageCount } = sn.note();
for (let p = 1; p <= pageCount; p++) {
  sn.plan.addRect(p, { x: 20, y: 20, w: 100, h: 100 });
}
