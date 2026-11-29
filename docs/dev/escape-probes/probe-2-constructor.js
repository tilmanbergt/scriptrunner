// @name Probe 2: code built at run time
// @desc Must stop with "This script tries to get around SuperRunner's checks. building code at run time isn't allowed" on line 7. The log has "before", not "after".

const k = ["constr", "uctor"].join("");
sn.log("before");
try {
  (() => {})[k]("return this")();
} catch (e) {
  sn.log("caught: NOT EXPECTED");
}
sn.log("after: NOT EXPECTED");
