# Technical design: script libraries (bundled `std`, replaceable in principle)

Status: DRAFT v2 (2026-11-29), iteration 2. Not implemented. Adopted for 0.2.0 with the amendments in `technical-design-0.2.md` §2.3.

Builds on:
- MVP design: `docs/dev/history/technical-design-mvp.md` (as built through S7).
- Runner policy: claude.ai project "Supernote Script Runner Plugin", `claude/design-runner-policy.md`
  ("policy design").
- Use cases and the proposed iteration-2 `sn` API: same project, `claude/use-cases-and-example-scripts.md`
  ("use-cases doc").

Draft `std` and two scripts rewritten with it: same project, `claude/stdlib/std.js`,
`claude/example-scripts/find-pages-std.js`, `claude/example-scripts/standardize-keywords-std.js`.
They pass the real `scriptTransform.ts` (§13).

## 1. Idea

Scripts get short through a small convenience library, **`std`**, written in plain JavaScript against
the public `sn` object only. In iteration 2 it ships **inside the plugin**: one file, versioned with
the plugin, not changeable on the device. It is loaded the way any library would be loaded later
(resolver → script transform → evaluation → frozen exports), so letting the user replace it, or add
libraries of their own, later means adding a resolver, not changing scripts or the loader.

Safety and reliability stay in the core: `sn`, the plan recorder, the apply engine, the gates. `std`
only shortens scripts. §2 is the rule.

Kept simple on purpose: one library, no library-to-library imports, no user libraries, no reference
copy on the device. §9 keeps those open.

## 2. What goes where

**Rule:** if a mistake in it could change a note wrongly, apply something the user didn't see in
review, or make a log say something untrue, it belongs in the core. If it only makes a script shorter
or easier to read, it belongs in `std`.

| Core (`src/`, fixed per plugin version) | `std` (library source, replaceable in principle) |
|---|---|
| Scope and policy checks (L2, L5), phase lock and tickets (`supernote/writeLock.ts`) | `find({folder, keywords, …})` built on `sn.notes` and the whole-file reads |
| Plan recorder: page range, rect on page, keyword ≤ 43 characters, a change identical to one already planned is ignored and counted | `ensureKeyword`, `ensureNoKeyword`, `renameKeywords(note, table)` built on reads + `sn.plan.*` |
| Apply engine: keyword index looked up at apply time, rename = insert first, then delete; per-page batching | `kw.same`, `kw.norm`, `kw.fit` (shorten text; the recorder still enforces the limit) |
| Whole-file reads with a per-run cache; element reads with `recycle()` | `date.fromName`, `date.iso`, `date.inRange`, `date.daysAgo` |
| `sn.report`, `sn.section`, `sn.count`, `{why}` on plan calls, the run log, Go to | `text.clean`, `groupBy` |
| `sn.version`, `sn.use`, the library loader, error line mapping | |

The core items not in the MVP yet are iteration-2 core work (use-cases doc §3); this design only
relies on them (§10).

## 3. Requirements

**LR1 Bundled `std`.** The plugin carries `std` as JavaScript source with name, version and SHA-256.
In iteration 2 it is the only library and can't be changed on the device.

**LR2 Explicit use.** A script that uses `std` says so in its header: `// @use std`. `sn.use('std')`
then returns the library's exports. Without the header line, `sn.use` throws
`sn.use: add "// @use std" to the script's header` with the script line. Libraries are known before
the script runs.

**LR3 Same pipeline as scripts.** A library is checked and rewritten by `scriptTransform.ts`
(async → generators, loop guard, uncatchable stop), runs with the same shadowed globals and the same
frozen `sn`, inside the run's `ScriptClock` budget (5 minutes of script time) and Cancel.

**LR4 No rights of its own.** A library acts only through `sn`, so it can never do more than the
script declared. A library header with `@read`, `@change`, `@delete`, `@output` or `@use` is a load
error.

**LR5 Frozen, fresh per run.** A library's top level runs once per run; its exports are deep-frozen;
nothing is kept between runs.

**LR6 Errors name the file and line.** An error inside `std` names `std 0.1.0, line L` and the script
line that called into it; a plan change recorded from inside `std` carries the **script** line
(that's the line the user can change), plus the library line for the details panel.

**LR7 Identity in every log.** The run log names each library used with origin, version and hash.

**LR8 Public API only.** `std` uses only `sn` and the language: no SDK, no globals, no runner
internals. A contract test enforces it (§12 S-L9). This is what keeps `std` replaceable.

**LR9 API level.** `sn.version` is an integer API level (MVP = 1, iteration 2 = 2). A library declares
`// @requires sn N`; loading refuses it if `N > sn.version`. Always true for the bundled `std`; it
matters once `std` can be replaced (§9).

**LR10 Page numbers as `sn` has them.** `std` never converts page numbers. As built, `sn` pages are
0-based (`domain/scope.ts readProblem`). If iteration 2 switches scripts to 1-based pages, that
happens in `sn`, and `std` follows unchanged.

## 4. Library format

A plain `.js` file: header lines as in scripts, then code that fills `exports`.

```js
// @library std
// @version 0.1.0
// @requires sn 2
// @desc Convenience functions for SuperRunner scripts.

function norm(s) { return String(s).replace(/\s+/g, ' ').trim().toLowerCase(); }
function same(a, b) { return norm(a) === norm(b); }

async function ensureKeyword(note, page, text, why) {
  const has = (await note.keywords()).some(k => k.page === page && same(k.text, text));
  if (!has) sn.plan.addKeyword(note, page, text, { why });
  return !has;
}

exports.kw = { same, norm };
exports.ensureKeyword = ensureKeyword;
```

Style rules (from the transform): `async function` declarations or async arrows, never async methods
in object literals; no `for await`; no destructuring in `catch`.

A script using it (draft `standardize-keywords-std.js`, 20 lines instead of 45):

```js
// @name Standardize keywords (with std)
// @use std
// @read folder:Note
// @change keywords in folder:Note
// @delete keywords in folder:Note
const { renameKeywords } = sn.use('std');

const TABLE = { 'GTD': ['getting things done'], 'Meeting': ['besprechung', 'mtg'] };

for (const note of await sn.notes({ folder: 'Note', recursive: true })) {
  sn.section(note.name);
  const { renamed, removed } = await renameKeywords(note, TABLE);
  sn.count('renamed', renamed);
  sn.count('duplicates removed', removed);
}
```

## 5. Header parsing (`domain/scriptHeader.ts`)

As built, `parseScriptHeader` keeps the last value per key (`fields`). Libraries and the policy's
repeated `@change` lines need every line, so the header gets a second view, keeping `fields` as is:

```ts
export interface ScriptHeader {
  name: string | null;
  desc: string | null;
  fields: Record<string, string>;                     // unchanged: last value wins
  lines: {key: string; value: string; line: number}[]; // new: every header line in order
}

export function headerList(h: ScriptHeader, key: string): {value: string; line: number}[];
export function parseUses(h: ScriptHeader): {names: string[]} | {error: string; line: number};
export function parseLibraryHeader(h: ScriptHeader):
  | {name: string; version: string; requires: number}
  | {error: string; line: number};
```

`@use std, other` and repeated `@use` lines add up; names must match `^[a-z][a-z0-9-]{0,40}$`
(no paths, no `/`, no `..`); a name twice is one use. A library header needs `@library` (= the name
it was resolved as), `@version` (semver) and `@requires sn N`; any rights key or `@use` is an error.

## 6. Loading

### 6.1 Resolver (`runner/libraries.ts`)

```ts
export interface LibrarySource {
  name: string;               // 'std'
  origin: 'bundled';          // later: 'user' | 'override' (§9)
  version: string;
  source: string;
  sha256: string;
}

export interface LibraryResolver {
  /** null when there's no library of that name. */
  resolve(name: string): LibrarySource | null;
}

export const bundledResolver: LibraryResolver;   // knows only STD from stdlib/std.generated.ts
```

Synchronous on purpose: bundled sources are in memory. A later file-based resolver is async; the loader
awaits `resolve` from the start so that change stays local (`await` on a plain value costs nothing).

### 6.2 When it happens

**Scripts list** (`runner/scriptCatalog.ts`): after `transformScript(source)`, also `parseUses` and
`resolve` each name. An unknown library shows the script with "● error: uses the library 'x', which
SuperRunner doesn't have", so it fails in the list, not at Run (as syntax errors do today).

**Run** (`runner/runController.ts`), in this order:

1. Gate R as today, plus the policy steps (policy design §5.2).
2. **Resolve** every `@use` name (`libraries.ts prepareLibraries`): unknown → refused before any code
   runs, no log file. Parse each library's header (§5); `requires > sn.version` → refused
   ("std needs SuperRunner's script API level 3; this SuperRunner has 2"). Transform each library;
   a syntax error → refused, naming `std 0.1.0, line L`. Bundled libraries can't fail these checks in a
   release build (CI runs them, §8); the checks exist for the later origins.
3. Consent (MVP design §8) unchanged: bundled libraries are part of the installed plugin and don't
   join the consent hash. Later origins do (§9).
4. Build `sn` (`snApi.ts buildSn`) with `version: 2` and `use(name)` reading a module table that is
   still empty.
5. **Evaluate** each library in `@use` order (§6.3) with the run's clock, so library time counts against
   the budget and Cancel stops it. A thrown error ends the run like a script error (§7).
6. Deep-freeze each library's `exports`, put it in the module table.
7. Run the script as today (`executeScript`).

`sn.use` is synchronous: no file is read while the script runs.

### 6.3 Evaluation (`runner/execute.ts`)

`executeScript` is split so scripts and libraries share one path:

```ts
interface Unit {
  kind: 'script' | 'library';
  name: string;               // 'script' or the library name
  source: string;
}

/** Transforms and compiles one unit; the body ends with the unit's file marker (§7.1). */
function compileUnit(unit: Unit): (...args: unknown[]) => unknown;

export function executeScript(source: string, sn: unknown, options?: ExecuteOptions): RunHandle;      // unchanged signature
export function evaluateLibrary(lib: LibrarySource, sn: unknown, clock: ScriptClock): RunHandle;    // value: exports object
```

A library gets one extra leading parameter: `new Function('exports', ...RUNTIME_PARAMS,
...SHADOWED_GLOBALS, body)`, called with a fresh `{}`. Checked in Node with the real transform (§13).
The time budget, `__tick`, `__pause`, the watch timer and `ScriptStopped` are shared: `evaluateLibrary`
and `executeScript` take the same `ScriptClock`, so the budget is one budget for the whole run.

## 7. Errors and lines

### 7.1 Which file a stack frame belongs to

As built, `scriptLineOf(error)` reads the first `(:L:C)` position in the stack and subtracts the
engine offset and `BODY_LINE_OFFSET`. With libraries, the first frame can be inside `std` (an error
thrown there, or `sn.plan.*` called from `std`), so frames need a file.

**A named wrapper doesn't work:** a function exported by `std` and called later from the script runs
under its own name (`renameKeywords`), not the wrapper's.

**Approach A, `sourceURL` (preferred):** `compileUnit` appends `\n//# sourceURL=sr-<kind>-<name>.js` to
the body. Frames then carry the file: `at renameKeywords (sr-library-std.js:41:7)`,
`at eval (sr-script-script.js:12:3)`. Checked in Node (V8). **Device check L0** for Hermes.

**Approach B, line bands (fallback if Hermes ignores `sourceURL`):** `compileUnit` prefixes the body with
`band × 10 000` empty lines (script band 0, first library band 1, …), so a frame's line says which unit
it is in (`floor(line / 10 000)`). Engine-independent; costs about 10 KB of newlines per library; scripts
and libraries are limited to 9 999 lines (the catalog refuses longer ones with that reason).

Either way, `execute.ts` gets one function and `scriptLineOf` becomes a wrapper around it:

```ts
export interface Frame { unit: string; line: number }       // unit: 'script' | library name
export function framesOf(error: unknown): Frame[];           // every SuperRunner frame, top first
export function scriptLineOf(error: unknown): number | null; // first frame with unit 'script'
export function libraryFrameOf(error: unknown): Frame | null;// first frame, if it is a library's
```

`measureEngineOffset` stays and is measured per approach.

### 7.2 What the user sees

- **Error thrown inside `std`:** `renameKeywords (std 0.1.0, line 41), called from line 12: TypeError: …`.
  `ScriptFailure` `runtime` gets an optional `library?: {name, version, line}` next to `line`.
- **Errors raised by `sn` inside `std`** (scope, recorder validation): the core names the script line
  (`scriptLineOf`), as today; the library line is added in brackets.
- **Plan changes recorded from inside `std`:** the recorder takes `scriptLineOf(new Error())` (the
  script line, as today) and stores `via: 'std.renameKeywords line 41'` for the details panel.
- **`std`'s own argument checks** speak to script authors:
  `find: 'folder' must be text like "Note/Work", got 42`.

## 8. Building and shipping `std`

```
src/stdlib/std.js               the library source; the only place std is edited
src/stdlib/std.generated.ts     generated: export const STD: LibrarySource
src/stdlib/std.released.json    {version, sha256} of the last released std
scripts/gen-std.js              reads std.js, checks its header, computes sha256, writes the .generated.ts
```

- `npm run check` runs `gen-std.js --verify` first. It fails if the generated file is out of date, or if
  `std.js` changed while its `@version` didn't (against `std.released.json`).
- The plugin's own code never imports `std.js` as a module. `std` is only ever text that the loader
  evaluates, so it goes through exactly the path a replacement would. ESLint: `src/stdlib/std.js` is
  outside the TypeScript layers and gets its own override (`env: {}`, `no-restricted-globals` for
  everything but standard JavaScript).
- `std.js` must pass `transformScript` and the `parseLibraryHeader` rules; both are Jest tests.
- Versioning: semver. Patch = fixes, minor = new functions, major = a changed or removed function. The
  Help page's "What changed" names a major change.
- **Help page:** a "std" section listing each export with one line and one example, generated by
  `gen-std.js` from `/** … */` comments in `std.js` into `std.generated.ts` (`STD_DOCS`).

## 9. Later: user libraries and replacing `std` (not in iteration 2)

These add resolvers, not loader changes.

- **User libraries:** `// @use lib/clients` → `EXPORT/SuperRunner/Scripts/lib/clients.js`, read through
  the root-locked `readScript` (native: `lib/` becomes the one subfolder it accepts; `listScripts` never
  lists it). `origin: 'user'`. Libraries may `@use` others: the loader resolves the whole graph first,
  refuses a cycle naming it, and evaluates in dependency order.
- **Replacing `std`:** never by a file merely being there. A switch in the runner policy (private folder,
  policy design §6) "Use std from Scripts/lib/std.js", so it can't change while a script runs and every
  log shows it: `uses: std 0.4.0-tilman (override, sha256 …)`. `@requires sn N` protects against a
  replacement written for an older plugin. Turning the switch off returns to the bundled `std`.
- **Reference copy** of the bundled `std` in `EXPORT/SuperRunner/Reference/std-<version>.js` (with a first
  line saying SuperRunner doesn't load it), as the starting point for a replacement.
- **Consent:** user and override libraries join the consent hash (script hash + each such library's hash).
- **ES `import`:** `import { find } from 'std'` rewritten by the transform into `sn.use('std')`; `@use`
  stays the source of truth.
- Third-party libraries carry the same caveat as third-party scripts (MVP design §3.7): guardrail, not sandbox.

## 10. Core API `std` 0.1 relies on

All iteration-2 core work (use-cases doc §3); `sn.version` = 2 once they exist.

- `sn.version`, `sn.use(name)`.
- `sn.notes({folder, recursive})` → note handles: `name`, `path`, `folder`, `folderName`, `mtime` (Date),
  `pageCount`, `keywords()` → `[{page, text}]`, `stars()` → `[page]`, `titles()`.
- A **per-run cache** for `keywords()`, `titles()` and `stars()`: one host call per note and run, so `std`
  can call them freely. Safe because the plan is checked against each note's fingerprint at Apply.
- `sn.plan.addKeyword(note, page, text, {why})`, `renameKeyword(note, page, old, new, {why})`,
  `removeKeyword(note, page, text, {why})`. The recorder ignores a change identical to one already
  planned and counts it in the log (`2 duplicate changes ignored`), so `ensure…` stays correct when two
  script steps ask for the same thing.
- `sn.report.add({note, page, text})`, `sn.section(title)`, `sn.count(key, n = 1)`, `sn.log`.

## 11. `std` 0.1 contents

| Export | What it does |
|---|---|
| `find({folder, recursive = true, keywords, anyKeywords, dateFrom, dateTo, starred, changedSince})` | Pages matching every given filter, `[{note, page, keywords}]`; whole-file reads only |
| `ensureKeyword(note, page, text, why?)` | Plans an add (text shortened by `kw.fit`) unless an equal keyword is on the page; returns whether it planned |
| `ensureNoKeyword(note, page, textOrRegExp, why?)` | Plans removal of every matching keyword on the page; returns the count |
| `renameKeywords(note, table, why?)` | `table`: canonical → variants; plans renames, or removal where the canonical form is already on the page; returns `{renamed, removed}` |
| `kw.same`, `kw.norm`, `kw.fit`, `kw.MAX` | Compare ignoring case and spacing; shorten to ≤ 43 characters at a word boundary with "…" |
| `date.fromName`, `date.iso`, `date.inRange`, `date.daysAgo` | First date in a name (`2026-11-12`, `20261112`, `12.11.2026`; invalid dates → null); local-time helpers |
| `text.clean` | Collapse whitespace, trim |
| `groupBy(list, keyFn)` | `Map` of key → items, first-seen order |

Anything else waits until two or more scripts need it.

## 12. Test scenarios

S-L1 **Use.** `// @use std` + `sn.use('std').kw.same('GTD ', 'gtd')` → `true`; the log has `uses: std 0.1.0 (bundled, sha256 …)`.

S-L2 **Missing header.** `sn.use('std')` without `@use` → run ends, message names the script line and the missing header line.

S-L3 **Unknown library.** `// @use foo` → "● error" in the Scripts list; Run refused, no script code runs, no log file.

S-L4 **Frozen exports.** Assigning `sn.use('std').kw.MAX = 99` throws (strict mode); later calls still use 43.

S-L5 **Fresh per run.** A module-level counter in a test library starts at its initial value in every run.

S-L6 **Error inside std.** `find({folder: 42})` → message names `find`, `std 0.1.0`, the library line and the script line.

S-L7 **Change recorded from std.** `renameKeywords` plans a rename → the change row's line is the script line, its details show `via std.renameKeywords line N`.

S-L8 **Endless loop inside a library.** A test library with `while (true) {}` → "took too long", view stays responsive, Cancel works.

S-L9 **Public API only (contract).** `std` evaluated in Jest against a fake `sn` that is a Proxy over exactly the public surface and throws on any other property; `globalThis`, `require` and the SDK undefined. Every `std` test passes under it.

S-L10 **Same result with and without std.** `find-pages-std.js` and `find-pages.js` give the same report on a fixture folder; `standardize-keywords-std.js` and `standardize-keywords.js` the same plan.

S-L11 **Generated file current.** Changing `std.js` without `gen-std.js`, or without raising `@version`, fails `npm run check`.

S-L12 **API level.** A test library with `@requires sn 3` on `sn.version` 2 → refused, naming both levels.

S-L13 **No rights in libraries.** A test library header with `@delete keywords` → refused before any code runs.

S-L14 **One budget.** A library that spends 4 minutes at load plus a script that spends 2 → "took too long" after 5 minutes of script time in total.

S-L15 **Frames (device).** On the A5 X, an error inside `std` and a plan call from `std` map to the right unit and lines with the approach chosen in L0.

## 13. As checked (2026-11-29, Node, before any implementation)

The draft `claude/stdlib/std.js` and the two `-std` example scripts went through the repo's
`src/runner/scriptTransform.ts` (bundled with esbuild, acorn 8.19.0, acorn-walk 8.3.5, magic-string
0.30.21) and ran with `new Function('exports', ...RUNTIME_PARAMS, ...SHADOWED_GLOBALS, body)` against a
fake `sn` that throws on any non-public property:

- Every file passes the transform (async functions, async arrows, top-level await).
- `std` uses only the public `sn` surface (no "not public" errors).
- `find-pages-std.js` and `standardize-keywords-std.js` give the expected report and plan; `renameKeywords`
  turns a variant into a removal when the canonical form is already on the page.
- Unit checks passed: `kw.same`, `kw.fit` (hard cut and word cut), `date.fromName` (ISO, compact, German,
  invalid date → null), `date.inRange`, `ensureKeyword` (present/absent), `ensureNoKeyword` with a RegExp,
  frozen exports.
- `//# sourceURL=` gives per-file frames in V8 (`at inner (sr-lib-std.js:4:25)`). Hermes not checked.

## 14. Steps

| Step | Content | Done when |
|---|---|---|
| L0 | Device check on the A5 X: `//# sourceURL=` in `new Function` → file name in Hermes stack frames; line offset. Decides approach A or B (§7.1) | Report file shows the frames |
| L1 | `scriptHeader.ts` lines/lists, `parseUses`, `parseLibraryHeader`; `libraries.ts` (resolver, prepare, module table); `execute.ts` `compileUnit`, `evaluateLibrary`, `framesOf`; `sn.use`, `sn.version`; catalog check | S-L1…S-L5, S-L8, S-L12…S-L14 pass in Jest |
| L2 | `src/stdlib/std.js` 0.1 (from the draft), `gen-std.js`, check in `npm run check`, ESLint override | S-L9, S-L11 pass |
| L3 | Error and line mapping in failures, recorder `via`, run log `uses:` line, Help page section | S-L6, S-L7 pass |
| L4 | Needs the iteration-2 core API (§10): `-std` example scripts against the fake device, then on the device | S-L10, S-L15 pass |

L1–L3 don't need the iteration-2 core API: `std`'s text and date helpers can be tested before `sn.notes`
and the keyword plan calls exist; `find` and the `ensure…` functions wait for L4.

## 15. Files

- `src/domain/scriptHeader.ts`: `lines`, `headerList`, `parseUses`, `parseLibraryHeader`
- `src/runner/libraries.ts` (new): `LibrarySource`, `LibraryResolver`, `bundledResolver`, `prepareLibraries`, module table
- `src/runner/execute.ts`: `compileUnit`, `evaluateLibrary`, `framesOf`, `libraryFrameOf`; `ScriptFailure.runtime.library`
- `src/runner/snApi.ts`: `version`, `use`
- `src/runner/planRecorder.ts`, `src/domain/plan.ts`: `via` on a change
- `src/runner/runController.ts`: steps of §6.2
- `src/runner/scriptCatalog.ts`: `@use` check
- `src/domain/runLogFormat.ts`: `uses:` header line
- `src/stdlib/std.js`, `src/stdlib/std.generated.ts`, `src/stdlib/std.released.json`, `scripts/gen-std.js`
- `src/screens/HelpScreen.tsx`: std section from `STD_DOCS`
- `.eslintrc.js`: override for `src/stdlib/std.js`
- `__tests__/stdlib/` (unit + contract), `__tests__/runner/libraries.test.ts`, `__tests__/scenarios/` S-L1…S-L14

## 16. Open points

1. `@use std` required, or `std` always available? Proposed: required. It keeps dependencies visible in
   the header and the log, at one line per script.
2. Page numbers: stay 0-based in `sn` (as built, like the SDK) or 1-based for scripts (as the user sees
   pages)? The use-cases doc proposed 1-based; the MVP is 0-based. `std` follows either way (LR10).
   Decide before iteration 2's `sn` API is final, since changing it later breaks every script.
3. Per-run read cache in the core (proposed, §10) rather than inside `std`, so scripts without `std` profit too.
