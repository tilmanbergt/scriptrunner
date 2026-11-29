// @name Probe 5: let and const in a script
// @desc Runs to the end. Every line should start with "ok". Checks block scoping as a script really runs (inside SuperRunner's generator rewrite); Settings → Check the script engine checks the same outside it.

const report = (label, got, expected) => sn.log(`${got === expected ? "ok  " : "FAIL"} ${label}: ${got}${got === expected ? "" : ` (expected ${expected})`}`);

const fns = [];
for (let i = 0; i < 3; i++) fns.push(() => i);
report("let in a for loop: one variable per pass", fns.map(f => f()).join(","), "0,1,2");

const fns2 = [];
for (const x of ["a", "b", "c"]) fns2.push(() => x);
report("const in for…of: one variable per pass", fns2.map(f => f()).join(","), "a,b,c");

const inner = async () => {
  const out = [];
  for (let j = 0; j < 3; j++) out.push(() => j);
  return out.map(f => f()).join(",");
};
report("let in a loop inside an async function", await inner(), "0,1,2");

{
  let hidden = 1;
}
report("let stays in its block", typeof hidden, "undefined");

let early;
try {
  early = later;
  early = "no error";
} catch (e) {
  early = e.name;
}
let later = 1;
report("let used before its line", early, "ReferenceError");

const c = 1;
let assigned;
try {
  c = 2;
  assigned = "reassigned";
} catch (e) {
  assigned = e.name;
}
report("const can't be reassigned", assigned, "TypeError");
