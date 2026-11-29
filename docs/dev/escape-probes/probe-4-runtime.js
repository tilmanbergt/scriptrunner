// @name Probe 4: what the device runtime does
// @desc Runs to the end. Every line in the log should start with "ok"; the "info" lines answer open questions of the design (X0-3, X0-6). Send the log to the developer.

const report = (label, ok) => sn.log(`${ok ? "ok  " : "FAIL"} ${label}`);
const fails = fn => {
  try {
    fn();
    return false;
  } catch (e) {
    return e instanceof TypeError;
  }
};

report("strict mode: a plain call has no this", (function () { return this; })() === undefined);
report("Array methods can't be changed", fails(() => { Object.getPrototypeOf([]).includes = () => true; }));
report("Object methods can't be changed", fails(() => { Object.getPrototypeOf({}).hasOwnProperty = () => true; }));
report("JSON can't be changed", fails(() => Object.assign(JSON, {parse: () => 1})));
report("Promise can't be changed", fails(() => { Promise.resolve = () => null; }));
report("own toString still works", (() => { const o = {}; o.toString = () => "mine"; return String(o) === "mine"; })());
report("own error name still works", (() => { const e = new Error("x"); e.name = "Mine"; return e.name === "Mine"; })());
report("functions and objects still work", (() => { const make = n => ({n, double() { return this.n * 2; }}); return make(2).double() === 4; })());

const st = ["prepare", "StackTrace"].join("");
const cst = ["capture", "StackTrace"].join("");
sn.log(`info Error.${st}: ${typeof Error[st]} · Error.${cst}: ${typeof Error[cst]}`);
const stack = String(new Error("probe").stack).split("\n").slice(0, 3).join(" | ");
sn.log(`info stack: ${stack}`);
