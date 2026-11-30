// @name Probe 6: Hermes warnings
// @desc Must show "4 warnings" in the Scripts tab (W1 line 7, W2 line 11, W3 line 14, W4 line 16; the panel lists two, the run log all four) and still run. The log ends with "done".

const fns = [];
for (let i = 0; i < 3; i++) {
  // W1: a function created in the loop that uses the loop variable
  fns.push(() => i);
}
const page = 1;
if (fns.length) {
  const page = 5; // W2: declared again in the same function
}
const limit = 1;
limit = 2; // W3: assigned to a const
sn.log(`loop: ${fns.map(f => f()).join(",")} · page: ${page} · limit: ${limit}`);
sn.log(`before: ${typeof later}`); // W4: used before its declaration
let later = 1;
sn.log("done");
