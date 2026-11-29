// @name Endless loop (test)
// @desc Never ends on purpose: tests Cancel and the 5-minute stop. Changes nothing.
sn.log('spinning - tap Cancel, or wait 5 minutes');
let n = 0;
while (true) {
  n++;
}
