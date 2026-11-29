# Design: script parameters (`@param`)

Status: v5 (2026-11-29), built (§16), device test pending. v2: Tilman's answers to v1's open points (§15 "Decided"); no `choice`
type; `EXPORT/SuperRunner/Data/` always readable; two-step Run; Kept GTD's text field and clipboard strip;
`default:current-folder`. v3: the picker is a right-hand column of the settings panel and opens at the
field's current value; Outputs not readable by default; Data is input only. v4: implementation details checked against main (§12), Skill and user-docs impact (§13, §14). Ships in the same release as the isolation work (`design-script-isolation.md`),
after its steps. Builds on 0.2.0 as built (`technical-design-0.2.md`, "0.2"), the runner policy
(`design-runner-policy.md`, "policy") and the MVP design ("MVP"). Screens: canvas
https://claude.ai/artifact/4omXpkc7J6xN4nS1uTmFmf, row *Parameters* (P1 script, P2 settings with the
folder picker, P3 the same panel with the file picker).

## 1. Idea

A script declares its inputs in its header. The Scripts detail shows the script as before, with **Run…**
instead of **Run**. Run… opens a form for the inputs, filled with the values of the script's last run;
**Run** there starts it. The values reach the script as `sn.params`. A folder, note or file input can
also be a **place in the script's rights** (`@read param:source`): the user's pick decides what the run
may read or change, and the policy stays the ceiling.

Decided with Tilman (2026-11-29):
- **No presets.** The form remembers the last values per script; **Reset to defaults** restores the header's.
- **No first-run question.** The policy is the consent (0.2 D2); a pick can never give more than the policy.
- **Fields that set rights carry a tag** (**READ RIGHTS**, **CHANGE RIGHTS**; a word, not `*`), and a box
  "Rights for this run" above Run names, per line, the field it comes from. It updates as the form changes.
- **Two steps:** first the script, fully readable; then the values.

## 2. Requirements

**PA-R1 One header grammar.** `@param` lines are parsed by `parseScriptHeader` with the rights: one line
per parameter, same error style (the line, and what to write instead).

**PA-R2 Parameters resolve to ordinary places before anything checks rights.** `param:<name>` is replaced
by the value's place. After that, the policy fit (L5), the scope (L2), the gates, the plan and the log
work as in 0.2. No second rights path.

**PA-R3 The policy is the ceiling for picks too**, with one fixed exception: files in
`EXPORT/SuperRunner/Data/` are always readable through a `file` parameter (SuperRunner's own folder, like
the own output folder in 0.2 D5). Pickers offer only what fits; the rest is greyed with the reason
(`describeExcess`). A remembered or default value that no longer fits shows the problem in its field and
is never replaced silently. Run stays disabled while any field has a problem.

**PA-R4 Values are plain, frozen data** and follow the isolation design's capability rules (L6d): text,
number and bool as values, a folder as a path string, a note as a note handle, a file as a file handle
whose content is read through `sn`, inside the read scope.

**PA-R5 Every value is in the log** (`params:` line); the `declared:` line shows the resolved places with
the parameter they came from.

**PA-R6 Last values, best effort.** Kept per script file in `settings.json`. Values of a parameter that
is gone or changed type are dropped. If saving fails, nothing else happens.

**PA-R7 The script is fully readable before Run.** Source lines wrap; nothing is cut off; the source is
paged, never scrolled. A script without `@param` behaves as in 0.2 (Run, no form).

**PA-R8 The AI skill and the user docs** describe `@param` in the same change (CLAUDE.md, 0.2 §21).

## 3. Header grammar

```js
// @param <name> <type> "<label>" [option …]
```

- `<name>`: `^[a-z][A-Za-z0-9_]{0,30}$`, unique in the script; the key in `sn.params`.
- `<label>`: shown in the form, 1–60 characters.
- Options, each `key:value` or a bare word, in any order:

| Type | Value in `sn.params` | Options | Without `default:` |
|---|---|---|---|
| `text` | string, trimmed, ≤ 200 characters | `default:"…"`, `optional` | `""`; required unless `optional` |
| `number` | number | `default:N`, `min:N`, `max:N`, `step:N` (default 1) | required |
| `bool` | boolean | `default:true\|false` | `false` |
| `folder` | path string, e.g. `Note/Work` | `default:<path>\|current-folder`, `in:<path>` (picker root) | required |
| `note` | note handle | `default:current`, `in:<path>` | required |
| `file` | file handle | `accept:.csv,.json` (from `txt md csv json`), `in:<path>`, `default:<path>` | required |

- **`current-folder`** is the folder of the note SuperRunner was opened from; `current` (note) that note.
  Opened from a document or without a note, the field starts empty (and is required).
- **Rights** take the place form `param:<name>` in `@read`, `@change … in` and `@delete … in`, for `folder`
  and `note` parameters, and in `@read` for `file` parameters. Not in `@output`.
- A `folder` place always includes subfolders (policy §3). A "deep" switch is the script's own business
  (`sn.notes({folder, recursive: deep})`), not a right, so it gets no tag.

```js
// @name    Standardize keywords
// @read    param:source, param:mapping
// @change  keywords in param:source
// @use     std
// @param   source  folder "Notes to scan" default:current-folder
// @param   deep    bool   "Include subfolders" default:true
// @param   mapping file   "Mapping table" accept:.csv,.json in:EXPORT/SuperRunner/Data
// @param   rename  bool   "Rename (off: only report)"
// @param   prefix  text   "Only keywords starting with" optional
```

Header errors (each names the line): unknown type or option; a default that isn't valid for its type;
`param:x` naming an unknown parameter or one of the wrong type; a parameter named twice; more than
`MAX_PARAMS`. `validate.js` reports the same (it is `scriptHeader.ts` transpiled).

## 4. Resolution: parameters become places

Pure, in a new `src/domain/params.ts`, on top of `rights.ts` and `policy.ts`:

```ts
type ParamType = 'text'|'number'|'bool'|'folder'|'note'|'file';
interface ParamDef { name; type; label; line; optional; default?; min?; max?; step?; accept?; inRoot? }
type ParamValues = Record<string, string|number|boolean>;   // folder, note, file as paths

function parseParamLine(line: HeaderLine): ParamDef | HeaderError;      // called by parseScriptHeader
function initialValues(defs, remembered: unknown, boundNote?: string): ParamValues; // last values, else defaults; current-folder resolved
function resolveRights(declared: Rights, defs: ParamDef[], values: ParamValues): Rights;
function validateValues(defs, values, declared, policy, boundNote?): Record<string, FieldProblem>;
function describeParamSources(declared, defs, values): RightsLine[];    // the "Rights for this run" box
```

- **`Place`** (`rights.ts`: `current | all | folder`) gains two kinds: `{kind: 'param', name}` (made only by
  the header parser; `parsePolicy` refuses it) and `{kind: 'file', path}` (made only by `resolveRights`).
  `placeCoversNote` stays as it is; a new `placeCoversFile(place, path)` treats a file like a note path
  (covered by `all` or a `folder:` it lies in; `current` never covers it).
- **`fitsPolicy`** gets one rule: a `file` place below `EXPORT/SuperRunner/Data/` fits without a policy
  entry (PA-R3). Before values are known (Scripts list), a `param` place gives `depends`, like `current`
  before binding; the caption reads "reads the folder you pick".
- **The form** calls `fitsPolicy(resolveRights(…), policy, boundNote)` on every change; an excess marks the
  field it came from (`describeParamSources` maps each resolved place back to its parameter).
- **The picker** greys a candidate when `fitsPolicy(resolveRights(declared, defs, {...values, [name]:
  candidate}), policy)` exceeds; `describeExcess` gives the reason. The picker has no rules of its own.

## 5. Where it plugs into 0.2 (as built)

| Part | Change |
|---|---|
| `domain/scriptHeader.ts` | `parseParams(h)` next to `parseRights`/`parseUses`, same result shape (`{ok, …} \| {ok: false, error, line}`); `parseRights` accepts `param:` places |
| `domain/rights.ts` | place kinds `param` and `file`, `placeCoversFile`, plain words for both; `impliedReads` unchanged |
| `domain/policy.ts` | `depends` for `param` places; the Data rule; `parsePolicy` refuses `param`/`file` |
| `domain/limits.ts` | `MAX_PARAMS` 12, `MAX_PARAM_TEXT` 200, `MAX_PARAM_FILE_BYTES` 1 MB, `PARAM_FILE_TYPES`, `DATA_FOLDER` |
| `domain/settings.ts` | `lastParams` read from and written to `extra` (it already keeps unknown keys): no change to `Settings` itself |
| `domain/runLogFormat.ts` | `params:` line; `declared:` with `(param source)` |
| `domain/plan.ts` | `Plan.rights`: the resolved rights of the run, so gate W checks what the run had |
| `runner/gates.ts` | gate R takes `values`: `validateValues` → `resolveRights` → the existing steps. Gate W uses `plan.rights` |
| `runner/snApi.ts` | `sn.params` (frozen, copied at the edge); note values through `noteHandles`; file handles (§6) |
| `runner/runController.ts` | `run(script, values)`; writes `lastParams` after gate R passes |
| `runner/scriptCatalog.ts` | params parsed with the header; a `@param` error is "● error" like a rights error |
| `screens/ScriptsScreen.tsx` | source rows wrap (drop `numberOfLines={1}` on the code rows; `PagedSection` already pages by measured height); **Run…** when the script has parameters, opening `ParamsScreen` |
| `screens/PolicyEditPane.tsx` | its inner `FolderPicker` moves to `ui/FolderPicker.tsx`, behaviour unchanged |
| `supernote/superRunnerFile.ts` + Kotlin | `listFolders(relative, exts?)` also returns files with those extensions; new `readTextFile(relative)` (§7); `ensureFolders` creates `Data/` |
| skill, `docs/user/` | `@param` page; a pitfall: rights from a folder parameter always include subfolders |

Unchanged: `ResolvedScope`, `readProblem`/`changeProblem`, the plan recorder, the apply engine, Undo,
fingerprints, the write lock, the isolation layers. They only see resolved places and frozen values.

## 6. `sn.params` and file handles

```js
const { source, deep, mapping, rename, prefix } = sn.params;
const notes = await sn.notes({ folder: source, recursive: deep });   // folder: a path string
const map = std.parseCsv(await mapping.text());                      // file: a handle
```

File handle (frozen, valid during its run, like note handles):

```js
file.name  file.path  file.folder  file.size  file.mtime /* Date */
await file.text()      // the whole file, ≤ 1 MB, UTF-8; cached per run; read through clock.hostCall
```

`file.text()` checks the read scope like every read. There is no `sn.readText(path)`: a script reads a
file only when the user picked it. `std` gets `parseCsv(text, {separator})` → `Map` of the first two
columns plus `rows`, and `parseJson(text)`, both with error lines naming the file line.

A `note` value is the same frozen handle `sn.notes()` returns (same `WeakMap`), so `sn.plan.*` and
`sn.report.add` accept it.

## 7. Native additions (root-locked, read-only)

| Function | Reads | Lock |
|---|---|---|
| `listFolders(relative, exts?)` (extended) | subfolders, plus files with one of `exts` | as today; `exts` ⊆ `PARAM_FILE_TYPES ∪ {note}`; ≤ 2 000 entries |
| `readTextFile(relative)` | one file | below a storage root (0.2 §22), canonical, no symlinks out; extension in `PARAM_FILE_TYPES`; ≤ 1 MB |

No write is added. FILE:READ covers both (MVP §10).

## 8. Screens

**Step 1, Scripts detail** (P1). As in 0.2, with two changes: the source is fully readable (rows wrap,
paged by real height, line numbers on the first row of each source line), and a script with parameters
shows "N settings to fill in" in its caption and **Run…** instead of **Run**. The facts block says what
the script declares in words ("Reads the folder you pick").

**Step 2, `ParamsScreen`** (P2, P3), its own panel, opened by Run…: tab bar replaced by **‹ Back** and
"Run <name>". Two columns above a full-width bottom:

- **Left, the settings:** "From your last run · <time>" (or "Defaults") and **Reset to defaults**, then one
  field per parameter in header order. A `PagedSection` when it doesn't fit (no scrolling).
- **Right, the picker column** (`ui/FolderPicker.tsx`, about 600 px): it serves the selected folder, note
  or file field. That field is drawn filled black with "Choosing →"; tapping another such field switches
  the column to it. On opening, the first folder/note/file field is selected. A script with none of these
  types has no right column; its fields use the full width.
- **Bottom:** the rights box, then **Back to script** and **Run**.

**The picker always opens at the field's current value** (the default at the start and after Reset): a
folder field at that folder, a note or file field at its folder with the item highlighted as "current
value". An empty value opens at the parameter's `in:` root, else at the list of storage roots. **‹** goes
up one folder (not above `in:`). Tapping a folder opens it; a folder field is set with **Choose <folder>**,
a note or file field by tapping the item.

| Type | Control | Taken from |
|---|---|---|
| text | one-line field with the Select all · Copy · Cut · Paste strip while focused | Kept GTD `ui/ClipboardTextInput.tsx`, `ui/ClipboardStrip.tsx`, `domain/clipboardText.ts` (copied, "Adapted from Kept GTD" header, MVP §2); `@react-native-clipboard/clipboard` as in Kept |
| number | the same field with the numeric keyboard, `−`/`+` pills by `step` | Settings → Time limit (I7) |
| bool | square checkbox | review checkboxes (S5) |
| folder, note, file | bordered row: value, a grey hint ("folder of the open note"), **Change…** | — |

Each field with a problem shows it in one line below; Run is disabled. The rights box: one line per
resolved right with "from <label>", "Data is always readable" for Data files, and "✓ Within what
SuperRunner's Settings allow" or the excess with a **Settings** pill (0.2 §10).

**`ui/FolderPicker.tsx`**: the policy editor's inner `FolderPicker`, extracted, with props `mode` (`folder
| note | file`), `exts`, `root` (the `in:` path or none), `start` (the current value), and
`isAllowed(path) → {ok} | {ok: false, reason}`. The policy editor keeps using it as a pane with
`mode: 'folder'` and no `start`; behaviour there is unchanged. Greyed rows show the `describeExcess` reason.

**Last run.** The head shows the values in one trimmed line under the script name; the log has them all.

## 9. Run log

```
script: standardize-keywords.js (sha256 1f3a…)  note: Note/Work/Meeting.note
params: source=Note/Work · deep=true · mapping=EXPORT/SuperRunner/Data/keyword-map.csv · rename=true · prefix="proj-"
policy: sha256 9c2e…  read current, Note · change keywords Note
declared: read folder:Note/Work (param source), file:EXPORT/SuperRunner/Data/keyword-map.csv (param mapping, Data) · change keywords folder:Note/Work (param source)
```

## 10. Test scenarios

- PA1 **Grammar.** Each header error of §3 names its line; `validate.js` the same; `choice` is an unknown type.
- PA2 **Resolution.** `param:source` = `Note/Work` behaves exactly like a written `folder:Note/Work`
  (policy P1–P13 re-run with parameters).
- PA3 **List before values.** A `param` place gives `depends`; caption "reads the folder you pick"; Run… enabled.
- PA4 **Picker filter.** Policy read `folder:Note/Work`: `Note/Private` greyed with the `describeExcess` text.
- PA5 **Data always readable.** Policy read `current` only; a `file` in `EXPORT/SuperRunner/Data/` fits; the same
  file in `EXPORT/other/` doesn't.
- PA6 **Stale last value.** Remembered `Note/Old`, policy narrowed → the field shows the problem, Run disabled, value kept.
- PA7 **Type changed.** Remembered `rename="x"` for a `bool` → default used, nothing thrown.
- PA8 **current-folder.** Opened from `Note/Work/A.note` → `Note/Work`; from a document → empty, required.
- PA9 **Gate W uses the run's rights.** Values changed after the run → Apply checks `plan.rights`; policy narrowed → refused (P9).
- PA10 **File handle.** `mapping.text()` reads the file; a handle kept into a later run fails "from an earlier run".
- PA11 **Log.** `params:` and `declared:` lines as in §9.
- PA12 **No parameters.** A 0.2 script shows Run and runs as before (all 0.2 scenarios unchanged).
- PA13 **Readable source.** A 200-character line shows whole (wrapped); the page count follows the measured heights.
- PA14 **Clipboard.** Paste into the text field inserts at the cursor; the strip hides on blur (Kept's tests, copied).
- PA15 **Native locks.** `listFolders('../x', …)`, `readTextFile` on a `.note`, a 2 MB file, a symlink out → refused (Kotlin).
- PA17 **Picker start.** Value `Note/Work` → the column opens at `Note/Work`; file value
  `EXPORT/SuperRunner/Data/a.csv` → opens at `Data` with `a.csv` marked; after **Reset to defaults** →
  opens at the default; empty value with `in:` → opens at `in:`; ‹ stops at `in:`.
- PA18 **Picker column follows the field.** Tapping "Mapping table" switches the column to the file picker;
  a script without folder/note/file parameters has no column.
- PA16 **Isolation.** `sn.params` and file handles are frozen; E10-style prototype walks from them reach no `Function`.

## 11. Steps

| Step | Content | Device |
|---|---|---|
| PA-1 | Grammar, `domain/params.ts`, rights/policy/limits/settings changes, log lines; PA1–PA3, PA5–PA9, PA11, PA12 | — |
| PA-2 | Wrapped source in Scripts, Run…, `ParamsScreen`, `ui/FolderPicker.tsx` extracted, Kept's text field and clipboard strip copied, `listFolders` with files, `Data/`; PA4, PA13, PA14, PA15 (list), PA17, PA18 | form, picker, paste on the A5 X |
| PA-3 | `sn.params`, note and file handles, `readTextFile`, `std.parseCsv`/`parseJson`, `examples/scripts/standardize-keywords-params.js`; PA10, PA15 (read), PA16 | a run with a CSV mapping |
| PA-4 | Help page, skill (`@param` reference, pitfalls), `CHANGES.md` | skill eval |

## 12. Implementation details (checked against the code on main, 2026-11-29)

Main has 0.2.0 plus isolation X1, X2, X5 (`design-script-isolation.md` §10). These points fix what the
sections above leave to the implementer.

**12.1 Tokenizer for `@param`.** In `params.ts`, not a regex per type. Tokens are separated by spaces;
a token starting with `"` runs to the next unescaped `"` (`\"` and `\\` are the only escapes); `key:value`
splits at the first `:`, and the value may itself be quoted (`default:"two words"`). Bare words are flags
(`optional`). An unknown flag or key is an error naming it; so is a key that doesn't belong to the type
("`accept:` only works for file parameters"). The `param:` place inside rights lines goes through
`rights.ts` `parsePlace`, which accepts `param:<name>` and leaves the name check to `parseParams`
(it runs after `parseRights` and checks every `param` place against the defs).

**12.2 Last values follow `seenScripts`.** `settings.ts` already keeps `seenScripts` in `extra` with
`seenScriptsOf(extra)`. Same pattern: `lastParamsOf(extra) → {[file]: {at: number; values: ParamValues}}`
and `withLastParams(extra, file, values, now)`, at most 100 scripts (oldest `at` dropped), values
JSON-only. The run already writes `settings.json` once for `seenScripts` (X5, S17 adjusted): both go into
**that one write**, no second write. A failed write is ignored (PA-R6).

**12.3 Navigation.** `App.tsx` gets a mode `params` next to `list | running | review | result`.
`ScriptsScreen`'s `onRun(file)` stays for scripts without parameters; a new `onFill(file)` opens
`ParamsScreen`; its Run calls `onRun(file, values)`. `ParamsScreen` gets `boundNote` from the same
`hostContext` read Run uses, and passes it on, so `current-folder` and the run's note are the same note.

**12.4 Gate R reads the script again** (as since I1). If its sha256 differs from the one the form was
built from: "The script changed since you filled in its settings. Check them and run again." Back to the
form with the values kept (`initialValues` drops what no longer fits). `validateValues` runs again in gate
R; a problem refuses with the field's label.

**12.5 Values into `sn`.** `buildSn(ctx)` gets `params: ParamValues` and `paramDefs`. `sn.params` is built
by SuperRunner from its own values (no script input, so no `takeFields`), frozen: strings, numbers and
booleans as they are; folder as a string; note through `makeHandle` (the `sn.notes` factory, which needs
`statNote` and the page count: done in gate R, so a missing note refuses before code runs); file as a
frozen handle whose `text` is a frozen function. The file handle is registered in a `WeakMap` like note
handles; `text()` checks that the handle belongs to this run. Isolation tests: E10-style prototype walks
from `sn.params`, a file handle and `file.text` reach no `Function` (add to `__tests__/runner/isolation.test.ts`).

**12.6 `std` additions.** `parseCsv(text, {separator = ','})` → `{rows: string[][], map: Map<first, second>}`,
quotes per RFC 4180, error lines `line 7 of the CSV: …`; `parseJson(text)` wraps `JSON.parse` with the
position as a line. `std` stays 0.x: minor version bump, `std.released.json`, `gen-std`.

**12.7 Native.** `SuperRunnerFileModule.kt`: `listFolders(relative, exts: ReadableArray?)` returns
`{name, type: 'dir'|'file', size?, mtimeMs?}`; the old call (no `exts`) returns only folders, so the policy
editor keeps working unchanged. `readTextFile(relative)`: `SuperRunnerPaths` gets
`textFile(relative)` (storage roots, extension list, canonical, no symlinks out); size checked before
reading. Kotlin tests next to the existing 9 in `SuperRunnerPaths`. `ensureFolders` adds `Data/`.

**12.8 Clipboard package.** `@react-native-clipboard/clipboard` ^1.16.3 as in Kept GTD. The build script
finds ReactPackages the same way in both projects; Kept ships the clipboard with it, so no build change is
expected. Device check in PA-2: Paste works in the plugin view.

**12.9 Source wrapping.** `ScriptsScreen` code rows: drop `numberOfLines={1}`; keep the line number in a
fixed-width first column (`flexDirection: 'row'`, number `width` fixed, text `flex: 1`) so wrapped lines
indent under the text, not under the number. `PagedSection` measures real heights already.

**12.10 Where the design lives.** This file goes to `docs/dev/history/design-script-parameters.md` in the
repo (CLAUDE.md: designs before code) and stays mirrored in the claude.ai project.

## 13. Skill impact

**Generated** (`npm run gen-skill`): `@param` grammar and types from `params.ts` (the same tables the parser
uses), `param:` places, `sn.params` and the file handle in `snApiDocs.ts` (the test that compares it with the
real `sn` covers them), new limits (`MAX_PARAMS`, `MAX_PARAM_TEXT`, `MAX_PARAM_FILE_BYTES`, `PARAM_FILE_TYPES`),
`std.parseCsv`/`parseJson`. `validate.js` gets the grammar for free (transpiled `scriptHeader.ts`).

**Hand-written:**
- *workflow-and-safety:* ask the user for inputs as `@param`s instead of constants at the top; prefer
  `param:` places over wide rights ("let the user pick the folder" beats `@read all`); files the script
  needs go into `EXPORT/SuperRunner/Data/`.
- *pitfalls:* a folder parameter's rights include subfolders, a `deep` switch only narrows what the script
  reads; `sn.params` values are fixed for the run; a file is read with `await file.text()`, there is no
  reading by path; `current-folder` is empty when SuperRunner was opened from a document.
- *errors-and-logs:* the header errors of §3, "The script changed since you filled in its settings", field
  problems as shown in gate R, the `params:` log line.
- `skill-src/CHANGES.md`: one line. Example: `standardize-keywords-params.js`.

## 14. User docs impact

`docs/user/`: a short page "Scripts with settings" (Run…, the form, the tags and the rights box, the
picker, Reset, the Data folder), linked from the scripts page; the permissions page gets one sentence on
rights from settings and that Data is always readable. `npm run gen-docs`.

## 15. Open points

**Decided (2026-11-29):** same release as isolation, after it · one line per parameter · Data always
readable, elsewhere the policy · types text, number, bool, folder, note, file (no `choice`) · last values in
`settings.json`, best effort · Kept GTD's text field and clipboard strip · two steps, Run… · `current-folder`
as a default only · step 2 is its own panel, settings left, picker column right · the picker opens at the
current value · `Outputs/` is **not** readable without a policy entry (a script's output feeds another
only if the user allows that folder in Settings) · Data is input only: the user puts files there, no
`sn.out.write` into it.

**Open:**
1. **Version.** Isolation X1, X2, X5 went into 0.2.0 (not released yet). "Same release, after isolation"
   then means parameters also go into 0.2.0, before its device test, or 0.2.0 ships first and parameters
   become 0.3.0. Proposed: 0.3.0, so the pending 0.2.0 device test isn't reopened.

## 16. As built (2026-11-29)

Built in one go (PA-1 to PA-4) on top of the engine-check change. Checked off the device: TypeScript, ESLint
(no new warnings), 271 Jest tests (61 new: `__tests__/domain/params.test.ts`, `__tests__/scenarios/params.test.ts`,
`__tests__/screens/params-screen.test.tsx`, the example), `gen-docs`, `gen-std`, `gen-skill` current, the release
JS bundle compiled with hermesc. Kotlin: `SuperRunnerPaths.textFile`/`filesIn` compiled with kotlinc 2.0 and
checked against a temporary folder tree (traversal, absolute path, wrong type, symlink out, hidden file);
the JUnit version is `SuperRunnerTextFileTest.kt`. Device test: `docs/dev/device-test-0.2.md` #25-#35.

Differences from the sections above:
- **No `Plan.rights`.** Gate R resolves the parameters before `resolveScope`, and gate W already checks
  `scope.rights`, so Apply checks the rights the run had without a new field.
- **`parseParams` lives in `domain/params.ts`**, not in `scriptHeader.ts`; `parseRights` accepts `param:`
  places (`parsePlace(text, allowParams)`), and `parsePolicy` keeps refusing them. `validate.js` bundles
  `policy.ts` and `params.ts` too, so it reports `@param` errors with the plugin's own words.
- **Native: a separate `listFiles(relative, exts)`** instead of an extended `listFolders` (no optional array
  argument across the bridge); `listFolders` is unchanged. `readTextFile(relative)` as designed.
  `ensureFolders` creates `Data/`.
- **File handle: `name`, `path`, `folder`, `text()`.** No `size`/`mtime`: there is no native stat for plain
  files, and `text()` refuses files over 1 MB anyway.
- **`std` stays 0.1.0** (not released yet) with `parseCsv` (→ `{rows, map}`) and `parseJson`.
- **Picker:** `ui/FolderPicker.tsx` (the policy editor's inner picker, extracted). Opening folders is never
  blocked, so a person can walk through a folder they may not pick to one they may; only Choose (folders)
  and tapping (notes, files) are. A file's "not allowed" reason comes from `validateValues` for that value.
- **Run again** in Last run opens the settings panel again for a script with settings, filled with the last
  values; it never runs with values the person didn't see.
- **Field heights** are fixed per type (plus one line for a problem) so the settings column pages like every
  list; source lines are estimated at 60 characters per line, over-predicting rather than cutting.

Found on the way (not changed): `SuperRunnerPaths.storageFolder` canonicalises the storage root too, so if
a whole standard folder (`Note`) were a symlink elsewhere, it would follow it. This already applies to
`listNotes`/`listFolders`; on the device these folders are real directories.
