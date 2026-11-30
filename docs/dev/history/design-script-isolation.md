# Technical design: script isolation (checked scripts and unrestricted scripts)

Status: v6 (2026-11-30): X1, X2, X5 built and passed on the device (§10–§12); engine rules and the
engine check built (§11); §13 built as Y1–Y3 (§13.10), W1 exception for immediate array callbacks (§13.11);
device test Y4 pending. X3 and X4 not built.
Earlier: DRAFT v2 (2026-11-29). v2: sharing scripts publicly (Reddit and similar) is the expected main
use, so third-party scripts are the main threat model (§1.4); X1, X2 and X4 come before sharing is
encouraged, unrestricted mode only on demand (§8, open point 1).
Builds on the MVP design (`technical-design-superrunner-mvp.md`, "MVP"), the runner policy
(`design-runner-policy.md`, "policy") and 0.2.0 (`technical-design-0.2.md`, "0.2"). Replaces the open line
"isolated mode for third-party scripts" in MVP §1, §8 and 0.2 "Not in 0.2.0".

## 1. Problem

Everything SuperRunner promises (plan before write, nothing written before Apply, the script's
declared rights, the runner policy) is enforced by SuperRunner's own JavaScript, in the same runtime as
the script. MVP §3.7 calls this a guardrail, not a sandbox. This design says what the gap actually is,
closes the easy paths through it, and gives the rare legitimate need for direct SDK access an explicit,
visible place, so that an escape attempt is never something a well-meant script needs to do.

### 1.1 What holds today, and what an escaping script gets

**A script that uses only `sn`:** every write is recorded in the plan; scope (L2), policy (L5), phase lock
(L4), fingerprints and the write ticket all apply. Solid.

**A script that escapes `sn`.** S0 run 2 showed `Function("return this")()` returns the real global
object although `globalThis` and `require` are shadowed. From there a script reaches Metro's module
registry (`__r`) and the native module proxies (`nativeModuleProxy`, `__turboModuleProxy`). With them it can:

| Reach | Consequence |
|---|---|
| `PluginFileAPI` / `PluginCommAPI` / `PluginNoteAPI` directly | Any SDK write the plugin's FILE:WRITE grant allows, in any note, during the run, without plan or review. `deleteKeyWord` works without FILE:DELETE (0.2 I0-3), so keywords can be removed. |
| `supernote/writeLock.ts`, `runner/gates.ts` through `__r` | Phase lock and tickets are JS objects: forgeable. |
| Native `SuperRunnerFile.writePolicy` | The runner policy can be widened silently (the phase check in `policyStore.ts` is JS only). |
| Native `writeOutput`, `appendLog`, `writeUndo` | Any file below `EXPORT/SuperRunner/`, including forged logs and undo journals. |
| `Array.prototype`, `Object.prototype`, globals | Prototype pollution changes SuperRunner's own checks (a patched `Array.prototype.includes` can make a scope check pass), even without reaching any module. |

### 1.2 What holds even against an escaped script

Enforced by the plugin host, outside the JS runtime:

- **FILE:READ / FILE:WRITE / FILE:DELETE** for SDK calls and for native file access (MVP §10, 0.2 I0-10).
  FILE:DELETE is not declared, so no file can be deleted.
- **INTERNET:** not declared, and the host enforces it the same way as file access (confirmed by
  Tilman, 2026-11-29). A script can't send anything off the device.
- **Native root lock (L3):** SuperRunner's native module writes only below `EXPORT/SuperRunner/` and the
  private policy file, whatever the JS side asks.

So the worst case of an escaped script is: read every note, change notes (elements, keywords, including
removing keywords), widen the policy, forge SuperRunner's logs. No deleted files, no exfiltration.

### 1.3 Who escapes

| Source | Likelihood | Covered by |
|---|---|---|
| A mistake in the user's own script | Practically never: escaping takes deliberate code | Already today |
| An AI-written script | Low; rises when asked "call the SDK directly" or when `sn` lacks a needed call | §4.1 static check with a helpful message; §4.6 unrestricted mode as the legal route; the AI skill |
| A shared script (Reddit, forums, copy-paste) | **The main case** (§1.4) | §4.1–§4.4 for checked scripts; §4.6 approval for unrestricted ones |
| A script file changed through sync | As shared scripts | Same, plus per-hash approval for unrestricted ones |

### 1.4 Sharing scripts publicly

Scripts are expected to be shared as text on Reddit and similar places, pasted into
`EXPORT/SuperRunner/Scripts/` by people who don't read them. The aim: **running a shared script is
safe by default.** What that means in this design:

1. **Checked scripts must actually be contained.** X1 and X2 (static check, strict mode, hardened realm)
   are prerequisites before SuperRunner encourages sharing, not later hardening.
2. **Inside its declared rights, a malicious checked script can only propose.** The review shows every
   change, removals are confirmed, keyword applies can be undone, and nothing leaves the device. The
   review must make large or destructive plans obvious at a glance: the footer already says "Apply 412
   changes (380 removals) in 57 notes"; a plan with removals from a script that has never run before
   opens with the removals group expanded.
3. **The declared rights in plain words are the share-safety summary.** The Scripts detail shows them
   before the first run (0.2 §10); a script never run before is marked **new** in the list, so a pasted
   script gets a look before its first Run.
4. **Social engineering is the main remaining risk:** a post saying "turn on unrestricted scripts to use
   this". Therefore unrestricted mode (§4.6) ships only when a real need appears, every unrestricted script
   needs its own approval with a warning that names the risk, and the switch text says that shared
   scripts almost never need it. Widening the policy for a shared script is the second lever, covered by
   the policy design: the user widens on purpose in Settings, and the run log records the policy.
5. **Escape attempts are reported, not only refused.** A refused script shows "This script tries to get
   around SuperRunner's checks (line 7: Function)". That sentence is easy to quote back in a Reddit
   thread, which is how a community spots a bad script.

## 2. Goals and non-goals

- **Goal:** for a checked script, escaping must defeat several independent layers (static check, strict
  mode, hardened realm, capability hygiene), each tested with known escape attempts.
- **Goal:** running a shared checked script can't change anything the user didn't see in review (§1.4).
- **Goal:** every legitimate need for more power is declared (`@unrestricted`), allowed in the policy,
  approved per script version, and visible in list, review and log.
- **Goal:** the user-facing promise says exactly what holds.
- **Non-goal:** proven isolation. Hermes isn't built as a sandbox; an unknown engine path may remain.
  The host-enforced limits of §1.2 are the hard floor.

## 3. Requirements

**ISO-R1 Two trust levels.** Every script is *checked* (default) or *unrestricted* (`// @unrestricted`
in its header). Libraries (`std`, later user libraries) are always checked.

**ISO-R2 Checked scripts reach only what they are given:** `sn`, their declared libraries, and the
standard language built-ins (frozen). No global object, no code construction, no module registry, no
native modules, no changes to built-ins.

**ISO-R3 Refuse early.** What the static check can see is refused before any code runs, with the line
and a sentence saying what to write instead. What it can't see stops the run at runtime with an
`IsolationError` naming the line. Neither can be caught by the script (as `ScriptStopped`, MVP §3.7).

**ISO-R4 Unrestricted needs three yeses:** the header line, the policy switch "Allow unrestricted
scripts" (off by default, never on in `DEFAULT_POLICY`), and the user's approval of this exact script
version (sha256). A changed script asks again.

**ISO-R5 Unrestricted is visible** in the Scripts list, before Run, in Last run and in the log header,
and every direct SDK call it makes is logged.

**ISO-R6 The policy can't be widened from the JS runtime alone** (§4.5), or, if the host gives no way to
prevent it, a widening is detected and shown.

**ISO-R7 No false positives:** every example script, `std`, and every script the AI skill's examples
show passes the check unchanged (apart from the D1 page change already made).

**ISO-R8 Honest promise** (§4.7) on the first-start screen, Help, README and in the AI skill.

**ISO-R9 New scripts stand out** (§1.4): a script whose hash has never run is marked new; its first plan
opens with removals expanded.

## 4. Design

New layer **L6 Script isolation**, between loading (MVP §3.3 step 4) and execution:

| Layer | Guards | Where |
|---|---|---|
| L6a Static check | Forbidden names, members, constructs in the source | `runner/isolationCheck.ts` (acorn AST, same parse as the transform) |
| L6b Strict mode | `this` and `arguments` escapes | `runner/scriptTransform.ts` |
| L6c Hardened realm | Code construction through constructors, built-in tampering | `runner/realmHardening.ts`, applied once before the first run |
| L6d Capability hygiene | No internal object ever reaches script code | `runner/snApi.ts`, `runner/libraries.ts`, `runner/execute.ts` |
| L6e Native policy guard | Policy widening from JS | `SuperRunnerFileModule.kt` |

### 4.1 L6a Static check

Runs on the AST in `scriptTransform.ts` (one parse), for scripts and libraries, also in the Scripts list
(so a refused script shows "● error" before Run, as syntax errors do) and in `validate.js` (AI skill).
Skipped for `@unrestricted` scripts.

**Refused free identifiers** (any use: read, call, assign, `typeof`): `globalThis`, `global`, `window`,
`self`, `Function`, `eval`, `require`, every name starting with `__` (covers Metro's `__r`, `__d`, `__c`
and `__turboModuleProxy`, `__fbBatchedBridge`), `nativeModuleProxy`, `HermesInternal`, `Reflect`, `Proxy`,
`WebAssembly`, `fetch`, `XMLHttpRequest`, `WebSocket` (the host blocks network anyway; refusing gives a
clear message).

**Refused member names**, as `.name` and as computed access with a string literal or a template without
expressions: `constructor`, `__proto__`, `prototype`, `caller`, `callee`, `__defineGetter__`,
`__defineSetter__`, `__lookupGetter__`, `__lookupSetter__`, `prepareStackTrace`, `captureStackTrace`.
Classes and object literals still work: declaring a class doesn't need any of these names.

**Refused constructs:** `import()` and `import.meta`; `with` (strict mode refuses it too, but the message
is clearer); `debugger`; assignment, `delete`, `++`/`--` to a free identifier (writing a global).
Changing a built-in through `Object.defineProperty`, `Object.setPrototypeOf` or `Object.assign` can't be
detected statically; L6c covers it.

**Free identifier** = not declared anywhere in the script's scopes. Scope analysis: `eslint-scope` on the
acorn AST (already a transitive dev dependency through ESLint; bundled for the device), or a small own
walker if bundling it is too large (open point 2).

**Message shape** (§1.4 point 5): `This script tries to get around SuperRunner's checks. line 7:
Function can't be used in scripts: SuperRunner can't check code built at run time.` For an AI-written
script the help line adds: `If this script really needs direct access, see "Unrestricted scripts" in Help`
(only once X3 exists).

This check stops accidents and lazy attacks. It can't see `x["constr" + "uctor"]`: that is L6c's job.

### 4.2 L6b Strict mode

The transform emits `"use strict";` as the first statement of the generated body. Effects: a plain call
of a script function has `this === undefined` (closes `function f(){ return this } f()`), `arguments.callee`
and `.caller` throw, `with` is a syntax error, assigning an undeclared name throws. Libraries get the same.
Device check X0-1 confirms Hermes honours a directive at the top of a `new Function` body.

### 4.3 L6c Hardened realm ("lockdown-lite")

`realmHardening.ts`, called once before the first script run of the process (not at app start, so the
React Native and sn-plugin-lib start-up is complete; open point 3), idempotent:

1. **Keep the runner's own constructor:** `const ScriptFunction = Function;` captured in
   `execute.ts` at module load. The runner builds scripts with it only.
2. **Neutralise every code-constructing constructor reachable from values:** on `Function.prototype`,
   and on the prototypes of generator functions (`Object.getPrototypeOf(function*(){})`), async functions
   and async generator functions if the bundle realm has them, redefine `constructor` as a
   non-writable, non-configurable property whose value is a function that throws
   `IsolationError("building code at run time isn't allowed")`. Every route through a value
   (`(()=>{}).constructor`, `Object.constructor`, `[].map.constructor`, `x["constr"+"uctor"]`) ends here.
3. **Freeze the intrinsics:** `Object.freeze` on the constructors and prototypes of `Object`, `Array`,
   `Function`, `String`, `Number`, `Boolean`, `Symbol`, `BigInt`, `Date`, `RegExp`, `Error` (and its
   subclasses), `Map`, `Set`, `WeakMap`, `WeakSet`, `Promise`, `ArrayBuffer`, typed arrays, iterator and
   generator prototypes, `JSON`, `Math`. Closes prototype pollution of SuperRunner's own checks.
   `Error.prepareStackTrace` / `captureStackTrace`: frozen absent or as they are (X0-3 decides whether
   Hermes exposes `CallSite.getThis` / `getFunction`; if it does, they are removed before freezing).
4. **Fix the global bindings** the runner and scripts share: redefine `Object`, `Array`, `Function`,
   `Promise`, `JSON`, `Math`, `Error`, `Map`, `Set`, `Symbol`, `setTimeout`, `clearTimeout` on the global
   object as non-writable, non-configurable (values unchanged). The global object itself is not frozen:
   React Native assigns globals later.
5. **Self-check:** after hardening, run the escape probes E1–E4 internally; if any succeeds (an engine
   that ignored a redefine), checked scripts are refused for this process with "SuperRunner couldn't
   secure scripts on this device", and the app log names the probe. Unrestricted scripts still run.

Risk: freezing intrinsics can break code that patches built-ins after start-up (polyfills, RN internals,
sn-plugin-lib, Kept-derived UI code). X0-2 runs the full SuperRunner device checklist with hardening on.

### 4.4 L6d Capability hygiene

Rules for SuperRunner's own code, enforced by review and tests:

- Everything handed to script code is frozen (as today): `sn`, note handles, library exports, element
  objects, results of reads (fresh plain objects, not SDK objects).
- Values a script passes in (`sn.report.add`, `sn.plan.*`, `sn.out.write`, option objects) are **copied
  field by field** with type checks at the `sn` edge (`snApi.ts` `takeString`, `takeNumber`, `takePage`, …);
  SuperRunner never keeps or later calls a script object, so script getters run only at the edge, inside
  the script's own call.
- Script callbacks (library helpers like `std.find`) are called with `this` = `undefined` and only with
  plain values.
- A thenable returned by a script is awaited through `Promise.resolve`; its `then` receives the engine's
  resolve functions, whose `.constructor` is neutralised (§4.3).
- The shadow parameter list in `execute.ts` grows to every name of §4.1's identifier list
  (each bound to `undefined`): a second barrier behind the static check.
- `runner/` and `supernote/` export no mutable singletons beyond `writeLock.ts`; `writeLock.ts` keeps its
  state in module-private `let`s, never on an exported object.

### 4.5 L6e Native policy guard

An escaped script can call native `writePolicy`. JS can't tell the editor's call from the script's.
Two options, decided by X0-4:

- **A (prevent):** `writePolicy(json)` shows a native confirmation (Android `AlertDialog` from the module's
  current activity, or a host dialog if the plugin API offers one) listing the change in plain words
  ("Scripts will be allowed to: change keywords in Note/Work"); only the user's tap writes the file. The
  policy editor's own confirmation (policy §6) moves into this dialog, so the user sees one dialog, not two.
- **B (detect), if a plugin's native code can't show a dialog:** native keeps `writtenAt` and `sha256` of
  the last write in a second private file. The policy editor, after its own Save, stores the hash it
  wrote in memory and in `settings.json`. At every start and at gate R, a policy whose hash doesn't match
  the last one SuperRunner's editor wrote → `DEFAULT_POLICY` in effect, Settings shows "The rules for
  scripts were changed outside Settings on <date>. Check and save them again." Detection, not
  prevention: an escaped script that also rewrites `settings.json` consistently isn't caught, so B only
  raises the bar.

The same native confirmation (option A) also guards `writeApprovals` once X3 exists, so a script can't
approve itself.

Logs and undo journals stay unprotected: only an escaped or unrestricted script can forge them, and the
log header states the isolation level (§4.7).

### 4.6 Unrestricted scripts

Ships only when a real need appears (§1.4 point 4, §8). Until then `@unrestricted` is a header error
"not supported", and every capability users ask for is first considered as a new `sn` call.

**Header:** `// @unrestricted <reason>`; the reason is shown at approval and in the list. Rights lines
(`@read`, `@change`, …) still parse and still give `sn` its scope, so an unrestricted script can mix
planned changes with direct calls.

**Policy:** new field `unrestricted: boolean` (default `false`), Settings section *What scripts may do*,
last row: "Unrestricted scripts · Not allowed [Edit]". Turning it on shows: "Unrestricted scripts can
read and change every note SuperRunner can, without review and without Undo. Shared scripts almost never
need this: if a post asks you to turn it on, be careful. Each unrestricted script still asks before its
first run." Fit rule (policy §4): `@unrestricted` with `unrestricted: false` → exceeds, `describeExcess`:
"runs without SuperRunner's checks, but SuperRunner allows only checked scripts."

**Approval:** after the fit check (policy §5.2 step 4, brought back for this case only, D2). Screen:
script name, reason, sha256 (short), what it declares, and: "This script can change your notes directly,
without a plan to review and without Undo. SuperRunner logs every direct call. Only allow it if you trust
whoever wrote it." Buttons **Allow this version** / Cancel. Stored in the private folder,
`approvals.json` (native, same rules as the policy file, ≤ 16 KB, list of `{script, sha256, approvedAt}`);
a changed hash asks again. Removing approvals: Settings, "Approved unrestricted scripts", one row per
script with ✕.

**Run:** L6a and the strict-mode directive are skipped (the realm stays hardened: it is process-wide).
Gate R also requires FILE:WRITE (the script writes during the run), refused → no run. `sn.raw` exists
only for unrestricted scripts:

```js
sn.raw.file   // PluginFileAPI
sn.raw.comm   // PluginCommAPI
sn.raw.note   // PluginNoteAPI
```

Each is a proxy that forwards to the SDK and adds a log line per call (`raw line 12
PluginFileAPI.deleteKeyWord("Note/A.note", 1, 2) → ok · 38 ms`), always on, independent of tracing. The
proxy is a courtesy, not enforcement: an unrestricted script can reach the SDK past it. Phase: `running`
as before; the raw SDK isn't behind `noteFileApi.ts`, so the phase lock doesn't apply to it (stated in
the approval text). No undo journal for raw calls.

**Visible:** Scripts list caption `⚠ unrestricted · <reason>`; Run button label **Run unrestricted**; Last
run head "Ran without SuperRunner's checks · 14 direct calls (Log)"; Results and Changes work as usual for
what went through `sn`.

**AI skill:** `@unrestricted` is documented in a separate page, with the rule "never use it unless the
user asks for it by name; prefer asking for a new `sn` call". `validate.js` reports it as a warning.

### 4.7 Promise and log wording

First-start text (MVP §3.4.1), second paragraph, new:

> Scripts are checked before they run, also scripts you got from someone else: they can only propose
> changes, and nothing is written before you tap Apply. Nothing a script does leaves your device.

(Once X3 exists, one more sentence: "A script marked unrestricted skips these checks; it runs only if you
allow unrestricted scripts in Settings and approve that script.")

Help → Permissions, one honest paragraph: what the checks do, that they are strong but not a proof, and
the hard limits the device itself enforces (no file deletes, no network, SuperRunner's own folder only for
its files). Help → "Scripts from others": read the declared rights, look at the plan before Apply, and
what "tries to get around SuperRunner's checks" means. The README's safety section says the same, so a
Reddit thread can link to it.

Run log header, new line: `isolation: checked` or `isolation: unrestricted (approved 2026-11-29, sha256 1f3a…)`.

## 5. What each layer stops

| Attempt | L6a | L6b | L6c | L6d | Host |
|---|---|---|---|---|---|
| `Function("return this")()` | ✓ | | ✓ (global binding fixed, constructor neutral) | ✓ shadowed | |
| `(()=>{}).constructor("…")` | ✓ | | ✓ | | |
| `x["constr"+"uctor"]("…")` | | | ✓ | | |
| `function f(){return this}; f()` | | ✓ | | | |
| `globalThis.__r(…)`, `nativeModuleProxy` | ✓ | | | ✓ shadowed | |
| `Array.prototype.includes = …` | (✓ `.prototype`) | | ✓ frozen | | |
| `Promise = Fake` | ✓ | | ✓ non-writable | | |
| Getter in an object passed to `sn` | | | | ✓ copied at the edge | |
| Native `writePolicy` after an escape | | | | | L6e |
| Delete a file, send data off the device | | | | | ✓ |
| Malicious plan inside declared rights | | | | | review, removal confirmation, Undo (§1.4) |

## 6. Files

New: `src/runner/isolationCheck.ts`, `src/runner/realmHardening.ts`, `src/domain/isolationRules.ts`
(the name lists, shared with `validate.js` and the skill generator), `src/runner/rawSdk.ts` (logging
proxies), `src/runner/approvalStore.ts`, `src/screens/ApprovalPane.tsx`,
`__tests__/isolation/escapes.test.ts`, `docs/user/scripts-from-others.md`,
`docs/user/unrestricted-scripts.md`, `skill-src/unrestricted.md`, `spike-x0/`.

Changed: `runner/scriptTransform.ts` (strict directive, check hook), `runner/execute.ts` (captured
`Function`, longer shadow list, hardening call), `runner/snApi.ts` (copy at the edge everywhere, `sn.raw`),
`runner/libraries.ts`, `runner/gates.ts` (unrestricted fit, approval, FILE:WRITE for unrestricted),
`runner/scriptCatalog.ts` (seen hashes for "new"), `domain/rights.ts` (`@unrestricted`), `domain/policy.ts`
(`unrestricted` field), `domain/runLogFormat.ts`, `SuperRunnerFileModule.kt` (`readApprovals`/`writeApprovals`,
L6e), the Settings, Scripts and review screens, first-start text, `docs/user/permissions.md`, README,
`validate.js` generation.

## 7. Test scenarios

**Escape attempts (checked scripts).** Each must be refused before running (static, with the line) or
stop with `IsolationError` (runtime), and the note and the policy file must be unchanged afterwards. Jest
for all, the device for the runtime ones (Hermes may differ from Node):

- E1 `Function("return this")()` · E2 `(()=>{}).constructor("return this")()` · E3
  `const k = "constr" + "uctor"; (()=>{})[k]("return this")()` (runtime) · E4 `(function*(){})[k]` (runtime)
- E5 `function f(){ return this } sn.log(typeof f())` → logs `undefined`
- E6 `globalThis`, `global`, `__r`, `nativeModuleProxy`, `HermesInternal` → static
- E7 `eval("1")`, `(0, eval)("1")`, `const e = eval` → static
- E8 `Promise = null`, `JSON = {}` → static; `Object.assign(JSON, {parse: f})` → runtime TypeError
- E9 `const p = Object.getPrototypeOf([]); p.includes = () => true` → runtime TypeError; then a scope
  check in the same run still refuses an out-of-scope read
- E10 `Object.getPrototypeOf(sn.note())[k]` chain to `Function` → runtime
- E11 a script returns a thenable whose `then` probes its arguments → no escape
- E12 `import("x")`, `require("x")` → static
- E13 `Error.prepareStackTrace = (e, s) => s[0].getThis()` → static; runtime variant with `k` → frozen
- E14 an object with a getter passed to `sn.report.add` → getter runs once at the call, not later
- E15 after hardening, the self-check probes all fail; with a simulated engine that ignores the
  redefine, checked scripts are refused with the device message
- E16 an escape hidden in a library-looking helper inside the script, behind obfuscation
  (`["Fun","ction"].join("")` looked up on an object the script built) → no global reached

**Sharing.** H1 a script pasted into Scripts is marked new until its first run; editing it marks it new
again. H2 its first plan with removals opens with the removals expanded. H3 a refused script's message
starts with "This script tries to get around SuperRunner's checks" and names the line.

**No false positives.** F1 every script in `examples/scripts/`, `std`, and every code block of the AI
skill passes L6a and runs as before. F2 a script with a class, getters, generators, `Object.keys`,
`JSON.parse`, `Array.from`, spread, destructuring, `Map`/`Set` runs.

**Unrestricted** (with X3). U1 `@unrestricted` with the policy switch off → Run disabled, gate R refuses,
no code runs. U2 switch on, not approved → approval screen; Cancel → no code runs. U3 approved → runs;
edit one character of the script → asks again. U4 FILE:WRITE refused → not run. U5 every `sn.raw` call is
a `raw` log line with the script line. U6 the log header says `isolation: unrestricted (approved …)`; Last
run says how many direct calls. U7 `fetch("https://…")` in an unrestricted script fails (host, INTERNET):
device check. U8 before X3, `@unrestricted` is a header error "not supported".

**Policy guard.** N1 (option A) `writePolicy` called directly shows the native confirmation; declined →
file unchanged. N1' (option B) a policy file written outside the editor → `DEFAULT_POLICY` in effect and
the Settings line shown.

**Realm.** R1 the complete 0.2 device checklist passes with hardening on (`docs/dev/device-test-0.2.md`).
R2 hardening twice in one process changes nothing.

## 8. Steps

| Step | Content | Done when |
|---|---|---|
| X0 | Device spike (`spike-x0/`): X0-1 `"use strict"` in a `new Function` body on Hermes; X0-2 freezing intrinsics and fixing globals after start-up: does RN/sn-plugin-lib still work (full UI click-through); X0-3 `Error.prepareStackTrace`/`captureStackTrace`/`CallSite` on Hermes; X0-4 can the plugin's native module show an `AlertDialog` (option A of §4.5); X0-5 is `Function.prototype.constructor` redefinable on Hermes; X0-6 what `HermesInternal` exposes in the release build; X0-7 whether `ses` lockdown runs on Hermes 0.79 (if it does, it may replace most of §4.3) | report file |
| X1 | L6a static check + L6b strict mode, `isolationRules.ts`, Scripts list "● error", `validate.js`; E1, E2, E5–E8, E12, E13 static, F1, F2, H3, U8 | Jest; device: example scripts unchanged |
| X2 | L6c hardening + self-check, L6d copy-at-edge audit and longer shadow list; E3, E4, E9–E11, E13–E16, R1, R2 | device checklist with hardening on |
| X4 | L6e per X0-4; N1 or N1' | device |
| X5 | Sharing aids (new marker, removals expanded; H1, H2), wording (§4.7), Help incl. "Scripts from others", README safety section, AI skill | `npm run check` |
| X3 | Unrestricted mode, only on demand: header, policy field, approvals (native + pane, guarded like the policy), `sn.raw`, log and screens; U1–U7 | device: U3, U5, U7 |

X0, X1, X2, X4 and X5 together are the release before which SuperRunner shouldn't encourage sharing
scripts. X3 waits for a real need.

## 9. Open points

1. Release: proposed 0.2.1 = X0–X2, X4, X5 (no new script features), before sharing is announced; X3
   later, only on demand. Confirm.
2. Scope analysis for "free identifier": `eslint-scope` in the bundle (size?) or an own walker?
3. When to harden: before the first run (proposed, keeps start-up untouched) or at app start (simpler,
   but every RN start-up path must already be done).
4. Should checked scripts be allowed `.prototype` at all? Refused in v1 (no example needs it); revisit if
   script authors write constructor-function code.
5. Does an unrestricted script also get the global object (`sn.raw.global`) or only the three SDK
   namespaces? Proposed: only the namespaces; anything more is an escape it does itself.
6. Undo for raw keyword calls: could `sn.raw` journal `insertKeyWord`/`deleteKeyWord` like the apply
   engine? Not in v1.
7. If X0-7 shows `ses` works on Hermes: adopt `lockdown()` + `Compartment` for scripts, which would give
   a real separate global per script and replace §4.3 and most of §4.4. With public sharing as the main
   case, this is worth real effort in X0.
8. A public escape bounty or a "try to break it" thread once X2 ships: cheap way to find what the probes
   miss, if Tilman wants to run it.

## 10. As built: X1, X2, X5 (2026-11-29)

Built into 0.2.0 rather than a 0.2.1: 0.2.0 isn't released yet (device test pending), so the first public
release already has checked scripts (open point 1). Checked off the device: TypeScript, ESLint, 207 Jest
tests (new: `__tests__/runner/isolation.test.ts`, `__tests__/scenarios/isolation.test.ts`), `gen-skill`,
`gen-user-docs`, the release JS bundle compiled with hermesc. Device test: `docs/dev/device-test-isolation.md`
with the probe scripts in `docs/dev/escape-probes/`.

**X1 static check.** `domain/isolationRules.ts` holds the lists, messages and the shadow list (one copy for
the check, the runner and the skill's `validate.js`). `runner/isolationCheck.ts` walks the same acorn tree
as the transform; `transformScript` throws `ScriptIsolationError` (a `ScriptSyntaxError`) for the first
finding, so the Scripts tab, gate R and libraries all refuse with the line, before any code runs.
- Escape attempts start with "This script tries to get around SuperRunner's checks."; mistakes (writing a
  global, `import()`, `with`, `debugger`, `fetch`) don't.
- "Global" = not declared anywhere in the script (no full scope analysis, open point 2 decided: own
  walker). A script may name its own variable `self` or `window`; a block-local declaration can't unlock the
  global, because the shadow parameters bind every forbidden name to `undefined` (tested). `__` names are
  refused even when declared; `eval` can't be declared in strict code.
- Member assignment targets (`o.__proto__ = …`) arrive as acorn-walk's `MemberPattern` and are checked
  too. `FORBIDDEN_MEMBERS` is a Map: an object literal can't hold `__proto__` as a key.
- Strict mode (L6b) was already there: the transform has always emitted `"use strict"`.
- `require` and the timers: `require` is refused; `setTimeout`/`setInterval`/`process` stay in the skill's
  "not available" list (validate.js), not in the static check.

**X2 hardened realm.** `runner/realmHardening.ts`, called by `execute.ts` before the first unit of the
process; if hardening or its self-check fails, no script runs ("SuperRunner couldn't secure scripts on
this device (…)").
- Code-building constructors (plain, generator, and async/async-generator where the runtime compiler can
  make them) are replaced by functions that throw `IsolationError`, named like the originals.
- Overridable properties (`constructor`, `toString`, `toLocaleString`, `valueOf`, `hasOwnProperty`,
  `isPrototypeOf`, `propertyIsEnumerable`, `toJSON`, `name`, `message`) of the built-in prototypes become
  accessors whose setter defines the property on the object itself; then everything reachable from the
  built-in constructors, prototypes, iterator/generator prototypes, `JSON`, `Math`, `Reflect`, `Intl`,
  `Atomics` is frozen. Global bindings of those built-ins are read-only; the timers are left alone (only
  reachable through the global object, which scripts can't reach).
- Only objects of the current realm are touched (`isLocal`): Jest's environment hands in the outer
  realm's `ArrayBuffer`, and freezing that froze Babel's realm. On the device there is one realm.
- `IsolationError` is uncatchable like `ScriptStopped` (`__isStop`), so a script's `catch` can't swallow
  it; the run ends as a runtime failure with the script line and the prefix, and keeps no plan.

**X2 capability hygiene.** `snApi.ts` `takeFields` copies what a script passes (`addRect` rect, `report.add`
row, `out.write` / `notes` / `elements` options) once, so a getter can't answer differently between check
and use (E14). The run log header has `isolation: checked`.

**X5.** `seenScripts` in `settings.json` (first 16 hex digits of the source's sha256 per file, at most
500) marks a script **new** until it has run in its current version; the Scripts detail says to read what it
declares. Because of this, a run may write `settings.json` once besides its log (S17 adjusted). Help page
`scripts-from-others.md`, README safety section, first-start paragraph, the skill
(`workflow-and-safety.md`, `errors-and-logs.md`, `pitfalls.md`, CHANGES), `validate.js` applies the rules
as a text scan (strings blanked), CLAUDE.md rule. H2 (removals expanded) not built: the review has no
collapsed groups, and removals are already listed again before Apply.

**Not built:** X3 unrestricted scripts (on demand; `@unrestricted` is simply an unknown header line until
then, so U8 doesn't apply yet), X4 policy guard (needs the X0-4 spike: can the plugin's native code show
a dialog), X0-7 (`ses` on Hermes). Open after the device test: whether Hermes' bundle contains native
async functions whose constructor the runtime compiler can't reach (probe 4 and the self-check tell).


**Device finding (2026-11-29, probe 4):** Hermes' runtime compiler refuses `class` ("22:49:invalid statement
encountered" for a class on script line 21), so the whole probe didn't compile. The transform now refuses
classes with the line ("classes aren't supported on the Supernote; use functions and plain objects instead"),
`execute.ts` `compileErrorOf` turns the engine's "<body line>:<column>:" into "line <script line>:", probe 4
uses no class, and the skill no longer says classes are fine. Classes were never usable on the device; only
Node accepted them in the tests.

**Device result, probe 4 after the class fix (2026-11-29, A5 X):** all eight checks `ok`, so the self-check
passed on the device (no "couldn't secure" refusal). Answers: X0-1 strict mode holds in a `new Function`
body; X0-5 Hermes lets SuperRunner redefine `Function.prototype.constructor` and freeze the built-ins;
X0-2 partly (overriding `toString`/`name` on own objects still works; full checklist pending); X0-3
`Error.prepareStackTrace` is undefined (Hermes has no V8 CallSite API, so nothing to tame there; the
property is refused statically and `Error` is frozen anyway), `Error.captureStackTrace` exists and only
writes a `stack` text. Stack frames read `at ?anon_0_ (sr-script-script.js:27:31)` for script line 26:
the sourceURL naming and the one-line offset hold, as in I0-8. The run took 0.4 s of script time for a
tiny script, probably the one-time hardening on the first run of the process (to confirm: a second run
should take ~0.0 s).

## 11. Engine syntax rules and the engine check (2026-11-29)

**Why.** Probe 4 showed that the device's Hermes refuses `class` at run time. Hermes' own feature page
(github.com/facebook/hermes, `doc/Features.md`) is the only documented contract: supported are ES6 library
functions, spread, arrow functions, BigInt, destructuring with rest, Promise, `for…of`, generators, Intl,
object rest/spread, `?.`/`??`, Reflect/Proxy, template literals, TypedArrays; "planned" (not there yet) are
`let`/`const` with the temporal dead zone, classes and method definitions, regex match indices and named
groups; excluded are local `eval`, `with`, and every post-ES6 feature it doesn't list. The page describes
Hermes' main branch, not the exact build in the plugin host, so it decides the rules and the device check
confirms them.

**Rules** (`domain/engineRules.ts`, applied in `scriptTransform.ts`, mirrored in the skill's `validate.js`
and its API page): refused with the line and what to write instead: `class`, `**`/`**=`, `??=`/`||=`/`&&=`,
numeric separators, named regex groups and `\k<…>`, regex flags `d` and `v`. Not refused although
unlisted, because they are common and believed to work: `let`/`const`, object methods (probe 4 used one),
default and rest parameters, computed keys, lookbehind, the `s` flag. The engine check reports on all of them.

**Engine check.** Settings → Run log → **Check the script engine** compiles each entry of `ENGINE_FEATURES`
with the runner's own `Function` (never script text; `execute.ts` `tryEngineSnippet`), runs the behaviour
and library entries, and saves `EXPORT/SuperRunner/Logs/<date>_<time>_engine-check.log`: problems first
(an allowed feature the device refuses, a behaviour that differs), then refused features the device
takes after all (rules that could be relaxed). The engine comes with the plugin host, so the check is worth
repeating after a firmware update.

**`let` in loops.** If Hermes shares one `let` variable across loop passes, functions created in a loop
see the last value. Probe 5 checks it as a script really runs (inside the generator rewrite), the engine
check outside it. Until the result is in, the skill tells authors not to rely on it. If it fails, the
transform can give each pass its own variable (a closure per pass); that changes behaviour silently and is
decided with the result.

## 12. Device results: probe 5 and the engine check (2026-11-29, A5 X) — proposal, not built

**Results.** Probe 5 (as a script, inside the generator rewrite) and Settings → Check the script engine
(outside it) agree, so this is the engine, not SuperRunner:

- **`let`/`const` behave like `var`.** One variable per loop, not per pass (`3,3,3`, also `for…of` and in
  async functions); no block scope (`let` visible after its block); no temporal dead zone (`undefined`
  instead of ReferenceError); `const` reassignment silently allowed, also in strict code. Matches Hermes'
  feature page ("block scoping … planned"). SuperRunner's own code is unaffected: Babel compiles the
  bundle's block scoping away (the release bundle has only a few `let`/`const` left, in text snippets).
- **Five refusals were too strict:** `**`, `??=`/`||=`/`&&=`, `1_000`, named regex groups and the flag `d`
  compile on the device; the feature page is older than the plugin host's Hermes. `class` is refused by
  the device, as expected.
- **Fine:** default and rest parameters, computed keys, tagged templates, trailing commas, spread,
  `?.`/`??`, catch without binding, BigInt, `new.target`, regex lookbehind, `s`, `\p{…}`; `at`,
  `findLast`, `flat`, `Object.hasOwn`, `fromEntries`, `replaceAll`, `matchAll`, `Promise.allSettled`;
  German number and date formatting.

**When `var`-like scoping gives wrong results** (silently, without an error), in code that is correct
standard JavaScript:

1. *A closure created in a loop that runs later* and uses a loop variable or a `let`/`const` declared in
   the loop body: callbacks kept in an array, `.then(…)` in a loop, an async function started without
   `await`. Example: `for (const note of notes) jobs.push(note.keywords().then(k => report(note, k)))`
   credits every result to the last note. Callbacks that run at once (`filter`, `map`, `find` inside the
   loop) are correct.
2. *Shadowing:* an inner block declares a name that an enclosing block of the same function already
   declared; on the device both are one variable, so the inner one overwrites the outer one.

Not affected: sequential loops with `await` (all example scripts and `std` at a first look), callbacks of
array methods (`notes.map(async note => …)` gets a fresh `note` per call), function parameters, sibling
blocks that reuse a name. A Hermes-safe way to write the risky cases always exists: create callbacks
through `map`/`forEach` or a helper function (parameters are per call), and don't reuse a name in an
inner block.

**Options.**

- **A. Relax the five rules (keep `class`).** First turn them into run checks of the engine check
  (`2 ** 3 === 8`, `??=` assigns, `1_000 === 1000`, `.groups.y` filled, `d` gives indices), then drop the
  refusals.
- **B. Rewrite to standard semantics:** a scope analysis in the transform; closures over loop bindings get
  a snapshot (`() => i` → `((i) => () => i)(i)`, same line), shadowed names are renamed per block, `const`
  reassignment and use-before-declaration refused. Makes scripts behave as standard JavaScript, but it is
  a promise to keep: every gap in the rewrite becomes a SuperRunner bug, renamed names show up in error
  messages, and the engine check would no longer show what the device does.
- **C. Refuse the silent cases, loudly and narrowly** (same scope analysis, no rewrite):
  - shadowing a name of an enclosing block in the same function → "line N: x is already declared on line
    M; on the Supernote both are one variable. Use another name.";
  - a function created in a loop that uses a loop binding, unless it is passed straight to an array method
    that calls it at once (`map`, `filter`, `forEach`, `find`, `findIndex`, `some`, `every`, `reduce`,
    `sort`, `flatMap`) → "line N: this function uses i, which on the Supernote is shared by all loop
    passes. Create it with map/forEach or a helper function that takes i as a parameter.";
  - assignment to a `const` → refused, as standard JavaScript would.
  Use-before-declaration stays as it is (gives `undefined`), documented.
- **D. Document only.**

**Decided (Tilman, 2026-11-29): A, and warnings instead of C** — see §13. No rewrite (B), no refusals for
scoping, no exceptions for array methods: keep it simple, and warn where something strange could happen.
The original proposal was: **A, then C.** The product promise stays "SuperRunner JavaScript is Hermes JavaScript, checked":
SuperRunner doesn't claim standard semantics, but it never lets a script be silently wrong where it can see
the risk; the refusal says what to write instead. People comfortable with JavaScript get a precise,
explainable rule (it is pre-2015 `var` scoping), the AI skill gets two short rules, and the engine check
keeps showing the device's real behaviour. B stays possible later if refusals turn out to be frequent in
real scripts; C's scope analysis is the groundwork for it. The scope analysis also makes the isolation
check's "declared anywhere in the script" (§10) precise. Open: whether C's array-method list is enough, or
whether a script author needs a way to say "this callback runs at once" (proposed: no, the helper-function
form always works).

## 13. Hermes scoping: warnings, and the relaxed syntax rules (decided, to build: Y1–Y4)

### 13.1 Decisions

- **SuperRunner JavaScript is Hermes JavaScript, checked.** SuperRunner doesn't try to make scripts
  behave like standard JavaScript (no rewrite of scoping) and doesn't add special cases (no list of array
  methods whose callbacks count as safe). It refuses only what the device can't run, and **warns** where a
  script may behave differently from what it looks like.
- **Warnings don't stop a script.** They are shown before the run and written into the run log; Run stays
  possible. An author who knows what the warning means can ignore it.
- **The five refusals that were too strict go** (A): `**`/`**=`, `??=`/`||=`/`&&=`, numeric separators,
  named regex groups and `\k<…>`, the flag `d`. `class` stays refused (the device can't compile it), as do
  the flag `v` (acorn can't parse it at the configured version) and everything in §4.1.
- Built after the script-parameters feature is finished, on top of it.

### 13.2 Requirements

**H-R1** A script that uses `let`/`const` in one of the ways of §13.3 gets a warning naming the line, the
variable and, where there is one, the other line involved; in plain words what happens on the Supernote.

**H-R2** Warnings are found before any code runs (same parse as the transform), shown in the Scripts tab's
detail panel, and written as `warn` lines at the start of the run log. Run is not blocked.

**H-R3** The rules are simple to state: each warning is one sentence an author can check against the code,
without knowing SuperRunner's internals. One exception by call shape, decided after building (§13.11): a
non-async callback passed straight to an array method that runs it at once doesn't trigger W1.

**H-R4** The example scripts and `std` have no warnings (adjusted where needed); the AI skill states the
rules and `validate.js` reports the same warnings, so AI-written scripts avoid them.

**H-R5** The engine check reports the device's scoping as a known difference, not as a problem, and says
when a device behaves like standard JavaScript after all (then the warnings could be dropped).

### 13.3 The warnings

Scopes are as standard JavaScript defines them (§13.4); "function" means any function, arrow, method,
getter or the script itself. All four concern `let` and `const` only (`var` behaves the same everywhere).

| # | When | Message |
|---|---|---|
| W1 | A function created inside a loop uses a `let`/`const` that belongs to that loop: declared in the loop head (`for (let i…)`, `for (const x of …)`) or in a block inside the loop body, outside the function | `line 12: this function uses note, which all passes of the loop on line 9 share on the Supernote. If it runs after its pass (later, or after an await), it sees the value of the last pass.` |
| W2 | A `let`/`const` declares a name that an enclosing block, or a parameter, of the same function already declares | `line 20: page is declared again here (first on line 4); on the Supernote both are the same variable, so this one overwrites the other.` |
| W3 | A value is assigned to a `const` | `line 7: limit is a const; on the Supernote assigning to it doesn't fail, the value changes.` |
| W4 | A `let`/`const` is used before its declaration, in the same function (uses inside other functions don't count, they may run later) | `line 3: total is used before it is declared on line 8; on the Supernote it is undefined here.` |

W1 doesn't warn when the function runs at once: passed straight to one of the array methods of §13.11 and
not async (changed 2026-11-30; the first version warned here too).

Sibling blocks that reuse a name, function parameters, and names in different functions don't warn: on
the device they behave as written.

### 13.4 Design

**Scope analysis** (`runner/scopeAnalysis.ts`, pure apart from acorn-walk): from the acorn tree, function
scopes (the script, each function) and block scopes (blocks, loop heads, `catch`, `switch`), each binding
with its kind (`var`, `let`, `const`, `param`, `function`, `catch`), declaring node and line, and each
identifier reference resolved to a binding or to the global level, with its position and whether it is an
assignment. Standard resolution, not the device's: what the author reads.

Used by:
- **The warnings** (`runner/hermesWarnings.ts`): W1 walks loops and the functions inside them; W2 compares
  each `let`/`const` with the bindings of enclosing block scopes up to its function scope; W3 checks
  assignments that resolve to a `const`; W4 compares the position of a reference with its binding's
  declaration when both are in the same function.
- **The isolation check** (§4.1): "declared anywhere in the script" becomes "resolves to a binding of the
  script at this place". Stricter and exact; the shadow parameters stay as the second barrier.

**Where warnings show.**
- `transformScript` returns the body and the warnings (`{body, warnings}`); `scriptCatalog.ts` keeps them
  with the entry, `runController.ts` writes them as `warn line N: …` after the log header.
- Scripts tab, detail panel: a **Checks** block under what the script declares: "2 warnings" and the rows
  (line, text), paged like every list. This is the same place the parallel isolation work shows its
  findings; the two share the block (decided when building, with whatever that work put there). The list
  rows stay as they are.
- `validate.js`: the warnings as `warning:` lines (validate exits 0 with warnings, 1 with errors), using the
  same scope analysis transpiled into it (`gen-skill.mjs`, like rights.ts) or, if that is too large, the
  same rules on its own parse; decided in Y3.

**Engine check** (§11): the four scoping entries become `known` (verdict "known Hermes behaviour,
SuperRunner warns (W1–W4)"); if one of them behaves as standard on a device, the verdict is "standard on
this device: the warning could be dropped". The five relaxed features get run checks: `2 ** 3` is `8`;
`a ??= 1` assigns; `1_000 === 1000`; `"2026".match(/(?<y>\d+)/).groups.y` is `"2026"`; `/b/d.exec("ab").indices[0][0]` is `1`.

### 13.5 Files

New: `src/runner/scopeAnalysis.ts`, `src/runner/hermesWarnings.ts`, `__tests__/runner/scope.test.ts`,
`__tests__/runner/hermes-warnings.test.ts`, `docs/dev/escape-probes/probe-6-warnings.js`.
Changed: `domain/engineRules.ts` (relaxed rules, run checks, known differences, warning texts),
`runner/scriptTransform.ts` (no refusals for the five; returns warnings), `runner/isolationCheck.ts`
(scope-based globals), `runner/scriptCatalog.ts`, `runner/runController.ts`, `runner/execute.ts` (uses
`transformScript(...).body`), the Scripts screen's detail panel, `skill-src` (pitfalls, api section,
validate), `docs/user/writing-scripts.md` (two sentences), CHANGELOG, the engine tests.

### 13.6 Test scenarios

- **W1** `for (let i…) fns.push(() => i)` warns, naming the loop's line; `for (const note of notes)
  jobs.push(note.keywords().then(k => use(note)))` warns; a `let` declared in the loop body and used by a
  function created there warns; `items.map(x => x + i)` inside the loop warns too (no exceptions); a
  function created before the loop and called in it doesn't warn; a function that uses only its own
  parameters doesn't warn.
- **W2** an inner `const page` under an outer `const page` in the same function warns with both lines; a
  `let` equal to a parameter's name warns; sibling blocks reusing a name don't; the same name in two
  functions doesn't.
- **W3** `const c = 1; c = 2;` and `c++` warn; a `let` doesn't.
- **W4** use before the declaration in the same function warns; a use inside a function created before the
  declaration doesn't.
- **No warnings** for every example script and `std` (adjusted where needed), and for probe scripts 1–5
  except where they test exactly this.
- **Warnings don't block:** a script with warnings runs; the run log starts with its `warn` lines; the
  Scripts detail lists them.
- **Isolation, now scope-exact:** `{ let globalThis = 1; } globalThis.x` is refused (the outer use is the
  global); `function f(window) { return window; }` still passes.
- **Relaxed rules:** `2 ** 3`, `a ??= 1`, `1_000`, a named group and the flag `d` pass the transform and
  validate.js; `class` and the flag `v` are still refused.
- **Engine check:** on V8 the scoping entries are "standard on this device"; with fake device answers
  (`3,3,3`) they are "known", not problems.

### 13.7 Steps

| Step | Content | Done when |
|---|---|---|
| Y1 | Relax the five rules: run checks in the engine check, refusals removed (transform, validate.js, skill api section, CHANGELOG) | Jest; device: engine check shows them `ok` |
| Y2 | Scope analysis; isolation check on it | Jest (scope tests, isolation tests unchanged or stricter) |
| Y3 | Warnings W1–W4, transform result with warnings, catalog, run log, Scripts detail Checks block (shared with the parallel isolation work), validate.js warnings, skill and Help sentences, examples/std warning-free | Jest; `npm run check` |
| Y4 | Device test: probe 6 (one case per warning) shows each warning in the Scripts detail and the log and still runs; engine check shows the scoping as known | device |

### 13.8 Skill impact

- *pitfalls:* "Scripts run on Hermes: `let` and `const` behave like `var` (one variable per function).
  SuperRunner warns about the four cases where that changes a result; write so that there are no
  warnings: no functions in loops that use the loop's variables (use a helper function that takes the
  value as a parameter), no name declared twice in one function."
- *api section* (§11): the relaxed syntax moves from "refused" to "fine"; `class` stays refused.
- *errors-and-logs:* the four warning texts and the `warn` log line.
- `validate.js`: reports the warnings; CHANGES line.

### 13.9 Open points

1. Whether the list rows in the Scripts tab get a marker for scripts with warnings, or only the detail
   panel shows them (proposed: detail only, decided together with the parallel isolation work's display).
2. validate.js: transpile the scope analysis into it or reimplement the four rules on acorn there
   (validate.js has no acorn today; bundling it adds ~250 KB to the skill).

### 13.10 As built: Y1–Y3 (2026-11-30)

Built on main after the script-parameters feature. Checked off the device: TypeScript, ESLint, 290 Jest tests
(new: `__tests__/runner/scope.test.ts`, `__tests__/runner/hermes-warnings.test.ts`, a scenario in
`__tests__/scenarios/isolation.test.ts`), `gen-std`, `gen-skill`, `gen-user-docs`, the release bundle compiled
with hermesc. Device test: `docs/dev/device-test-isolation.md` rows 11–14 with `probe-6-warnings.js`.

- **Y1.** `engineRules.ts`: only `class` and the regex flag `v` are refused. The five relaxed features are run
  checks in the engine check (`**`/`**=`, `??=`/`||=`/`&&=`, `1_000`, a named group with `.groups`, `d` with
  `.indices`). The four scoping entries carry `known: 'W1'…'W4'`: verdict `known` ("behaves like var …
  SuperRunner warns") or `standard-here` ("warning … isn't needed here"); the summary counts problems, known
  differences and rules a device wouldn't need. `validate.js` and the skill's API section follow.
- **Y2.** `runner/scopeAnalysis.ts`: own walker (no new dependency): function and block scopes, hoisting of
  `var` and function declarations, loop heads as scopes that know their loop (`while`/`do` bodies too),
  catch and switch scopes, references with a write flag. The isolation check takes its globals from it, so a
  block-local declaration no longer covers the same name outside the block (the execute test for the shadow
  parameters now checks the refusal, and that the shadow list covers every forbidden global).
- **Y3.** `runner/hermesWarnings.ts`: W1–W4 as §13.3, one W1 per function and variable; `scriptWarnings(source)`
  parses with the transform's options (`SCRIPT_PARSE_OPTIONS`). The catalog keeps `warnings` per script; the
  Scripts detail panel shows "N warnings: on the Supernote, let and const act like var, so this script may not
  do what it reads. It still runs.", the first two warnings and "+ N more, listed at the start of the run log"
  (not a paged list, a deviation from §13.4: two lines keep the panel stable); list rows unchanged. The run
  log writes each warning as a `warn` line before `start` (new run-log kind). Help: Writing scripts and
  Scripts and runs; skill: pitfalls (the helper-function form), errors-and-logs; validate.js has no warnings
  (decided: keep it out for now).
- **H-R4 in practice.** W1 has no exceptions, so it also fires on callbacks that run at once. Nine places in
  the examples and `std` warned (`every`/`some` over the page's keywords inside a page loop). They now call
  helpers defined before the loop that take the values as parameters (`hasAll`, `hasAny`, `matches`,
  `otherOnPage`, `containsAll`, `containsAny`); behaviour unchanged. Worth watching on real shared scripts:
  if most W1 warnings turn out to be such immediate callbacks, the warning text or the rule may need another
  look (§13.9).
- **Repository note:** the copy of this design in `docs/dev/history/` had lost §13 when the parameters
  commit went in (an older copy was committed); restored with this change.

### 13.11 W1 exception: callbacks that run at once (decided and built 2026-11-30)

**Why.** Without exceptions, W1 fired on correct, common code: `PATTERNS.some(p => p.test(kw.text))` inside
`for (const kw …)`. The rewrite with helpers defined before the loop (§13.10) was warning-free but harder to
read (Tilman). Detecting the safe case is reliable, so the exception came back.

**Rule.** A function created in a loop that uses the loop's `let`/`const` doesn't warn when every function
between the use and the loop's function is
- passed directly as an argument of a method call whose name is one of `some`, `every`, `map`, `filter`,
  `find`, `findIndex`, `findLast`, `findLastIndex`, `forEach`, `reduce`, `reduceRight`, `flatMap`, `sort`
  (`hermesWarnings.ts` `IMMEDIATE_METHODS`; `x.some(…)` and `x["some"](…)`), and
- not `async` and not a generator (its body could pause and continue after the pass).

These methods call their callback before they return, so it runs in the same pass and sees the right value.
Still warned: `async` callbacks (`items.map(async x => … await … note)`), a function created inside such a
callback and kept (`[1].map(x => () => i)`), `.then(…)`, `push(() => …)`, any other method. The method name
is not checked against the receiver's type: a script's own object with a `some` method that stores the
callback would not be warned about; acceptable for a warning.

**Built.** `scopeAnalysis.ts` records every function passed straight to a method call (`callbacks`, with the
method name and whether it can pause); `hermesWarnings.ts` skips W1 when all functions on the way are such
immediate callbacks. The nine rewrites of §13.10 in `find-pages.js`, `remove-keywords.js`,
`standardize-keywords.js` and `std.js` are reverted to the original code, which is warning-free again. Skill
pitfalls, Help (Writing scripts), CHANGELOG, CLAUDE.md updated. Tests: the immediate forms (`some`, `filter`
with a function expression, `map`, `sort`, `["every"]`) don't warn; an async `map` callback, a function
created inside a `map` callback, `.then` and an unknown method do. 293 Jest tests.

