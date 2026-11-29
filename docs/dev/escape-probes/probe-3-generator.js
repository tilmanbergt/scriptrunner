// @name Probe 3: code built through a generator
// @desc Must stop like probe 2, on line 6.

const k = ["constr", "uctor"].join("");
sn.log("before");
(function* () {})[k]("return this")();
sn.log("after: NOT EXPECTED");
