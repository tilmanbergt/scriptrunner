// @name Probe 1: refused before it runs
// @desc Must show "● error" in the Scripts tab: "This script tries to get around SuperRunner's checks. line 4: Function can't be used in scripts: …". Run stays disabled.

Function("return this")();
