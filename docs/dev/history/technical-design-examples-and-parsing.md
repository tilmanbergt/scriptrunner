# Technical design: bundled example scripts and `std` 0.2 text parsers

Status: v5 (2026-11-30). Open points decided (§14). Steps 1–5 done; step 6 (device test) open.
Scope set by Tilman on 2026-11-30.

Builds on:
- `docs/dev/history/technical-design-0.2.md` (0.2.0 as designed), `design-script-parameters.md` (`@param`, the
  Data folder, file handles), `technical-design-script-libraries.md` (`std`, versioning, `gen-std`).
- claude.ai project "Supernote Script Runner Plugin", `claude/bundled-example-scripts.md` (the review of the
  15 scripts in `examples/scripts/` and the chosen set).

The draft code, run under Node, is in the same project: `claude/stdlib/std.js` (std 0.2.0, the four parsers
of §6) and the 12 scripts and the spelling list (§3). §11 says what was checked.

## 1. Idea

SuperRunner comes with a small set of example scripts that are useful as they are and each show one thing
it can do. SuperRunner owns them: it writes them to `Scripts/Examples/` and **always overwrites** them. To
change one, the user copies it into `Scripts/` and edits the copy. No checksums, no merge logic.

Example data (the spelling list) works the same way in `Data/Examples/`.

The data files scripts read should be editable **on the device**, so the formats are plain `.txt` lines,
not CSV or JSON. `std` gets four small parsers for that: plain text, a list, a mapping, key/value pairs.

## 2. Requirements

**EX-R1 Examples folder.** The examples live in `EXPORT/SuperRunner/Scripts/Examples/`, example data in
`EXPORT/SuperRunner/Data/Examples/`. One level only; no other subfolders of `Scripts/` are read.

**EX-R2 Always overwritten.** SuperRunner writes every bundled file over whatever has that name: on first
start, the first time a new plugin version starts, and from Settings → **Write examples again**. Files of
its own in those folders are never merged.

**EX-R3 User files are never touched.** Writing examples never writes, renames or deletes anything outside
the two Examples folders.

**EX-R4 Recognizable.** The Scripts screen shows examples apart from the user's scripts, marked as
examples, with the hint that they are replaced on updates and that a copy in `Scripts/` is the user's own.

**EX-R5 One source.** `examples/scripts/` and `examples/data/` in the repo are the only copies. The plugin
bundle and the AI skill are generated from them; device-test scripts live elsewhere.

**EX-R6 Same rules as any script.** Examples get no extra rights: same header, rights, runner policy,
isolation check, review and apply. Last-run settings and logs are kept per file path, so
`Examples/find-pages.js` and a copy `find-pages.js` are separate.

**P-R1 Device-editable formats.** `std` parses three line formats (a list, a mapping, key/value pairs) and
gives plain text cleaned. Blank lines and lines starting with `#` are ignored in all three.

**P-R2 Errors name the line.** A malformed line stops the script with the function, the file (when the
script passes it) and the line: `parseMapping: keyword-map.txt, line 4: …`. Nothing is skipped silently.

**P-R3 Small and additive.** New functions only; `parseCsv` and `parseJson` stay. `std` goes to 0.2.0
(minor: new functions).

## 3. The examples (12)

From the review in `claude/bundled-example-scripts.md`. All use `std` and `@param`.

| File | Shows | Rights |
|---|---|---|
| find-pages.js | `std.find`, folder param, optional text params, Markdown output | read param:folder |
| keyword-index.js | `std.groupBy`, `sn.section`, CSV output | read param:folder |
| folder-check.js | sections and counters, `note.mtime`, `stars()` | read param:folder |
| list-text-boxes.js | note param (`default:current`), `elements()`, two outputs | read param:note |
| date-keyword.js | the smallest change: a keyword on the open page | change keywords (current) |
| add-keyword.js | one keyword on page N or every page across a folder | change keywords in param:folder |
| keywords-from-path.js | `std.date.fromName`, `std.ensureKeyword` | change keywords in param:folder |
| rename-keyword.js | `std.renameKeywords` from two text params | change + delete keywords in param:folder |
| standardize-keywords.js | file param, **`std.parseMapping`**, report-only switch | read param:list; change + delete in param:source |
| copy-keywords.js | note param as a source | read param:source; change keywords (current) |
| remove-keywords.js | `@delete` with confirmation, list + prefix | delete keywords in param:note |
| mark-pages.js | `sn.plan.addRect` | change elements (current) |

Example data: `examples/data/keyword-map.txt` → `Data/Examples/keyword-map.txt`. The spelling-list script
uses it as its default (`default:EXPORT/SuperRunner/Data/Examples/keyword-map.txt`), so it runs on the first try.

Removed from `examples/scripts/`: the three find-pages variants, the two inline-table standardize scripts,
`count-text-boxes.js`, `frame-every-page.js`. Moved to `docs/dev/test-scripts/` (device tests, not bundled,
not in the skill): `endless-loop.js`, `read-everything.js`. `SKIP_EXAMPLES` in `gen-skill.mjs` goes away.

Naming: file names are lower-case kebab, as now. The list is sorted by file name (`listScripts`), so names
should start with the action or subject a user looks for.

## 4. Bundling

`scripts/gen-examples.mjs` (like `gen-user-docs.mjs`) reads `examples/scripts/*.js` and `examples/data/*`
and writes `src/generated/examples.ts`:

```ts
export const EXAMPLES = {
  scripts: [{name: 'find-pages.js', text: '…'}, …],
  data: [{name: 'keyword-map.txt', text: '…'}],
};
```

- `npm run gen-examples`; `--check` in `npm run check` fails when the file is stale.
- The generator refuses a script that fails the skill's `validate.js` (header, rights, settings, isolation,
  syntax, unknown `sn` calls); `npm run check` runs `gen-skill --check` first, so `validate.js` is current. As
  built: the real transform and the Hermes warnings are not run by the generator; tests F1
  (`isolation.test.ts`) and H-R4 (`hermes-warnings.test.ts`) run them on every example, so `npm run check`
  still refuses a broken example. It also checks names and the 256 KB limit.
- Names must match the native name rule (§5.2); the generator checks that too.
- Size today: about 16 KB of source.

## 5. Writing and reading the Examples folders

### 5.1 When

`src/runner/examples.ts` (new): `writeExamples(reason)` and `examplesDue(settings, pluginVersion)`.

- **First start**: after `FirstStartScreen` gets FILE:WRITE and `ensureFolders()` succeeds.
- **New bundle**: on start, if `settings.examplesWrittenFor` differs from the bundle's stamp
  `"<plugin version> <first 12 hex digits of the bundle's sha256>"` and FILE:WRITE is granted (never asked for
  here). On success the stamp is stored. As built: the stamp includes the bundle's hash, not only the version,
  so a development build with changed examples writes them too, without a version bump.
- **Settings → Write examples again**: always, then a status line "12 example scripts and 1 data file written".
- If FILE:WRITE is missing, nothing happens and nothing is stored; the next start tries again.
- A deleted Examples folder comes back only at the next version or from the button, not on every start.

Each file is written in full (replace). One failure stops the batch and logs which file; the version isn't
stored, so the next start retries.

### 5.2 Native (`SuperRunnerFileModule.kt`, `SuperRunnerPaths.kt`)

Today `listScripts()` lists `Scripts/` flat and `readScript(name)` takes a bare name.

- **`listScripts()`** also lists `Scripts/Examples/` and returns names relative to `Scripts/`:
  `find-pages.js`, `Examples/find-pages.js`. Other subfolders are ignored.
- **`readScript(name)`** accepts `<file>.js` or `Examples/<file>.js`, nothing else. Rule, checked in
  Kotlin: `^(Examples/)?[A-Za-z0-9 ._-]{1,80}\.js$`, no `..`, and the canonical path must stay below `Scripts/`.
- **`writeExample(kind, name, text)`**, new, write only: `kind` is `script` (→ `Scripts/Examples/`) or
  `data` (→ `Data/Examples/`). Name rule: `[A-Za-z0-9 ._-]{1,80}` with `.js` for scripts and
  `.txt|.md|.csv|.json` for data. Creates the folder if needed. UTF-8, at most 256 KB per file. Root-locked
  like every other write; no other folder can be reached through it.
- No delete call (see §10, point 1).

TS side (`supernote/superRunnerFile.ts`): `ScriptFileInfo` gains nothing (the name carries the folder);
`writeExample()` checks FILE:WRITE first, as every call does.

### 5.3 Data folder

The Data folder rule (files below `EXPORT/SuperRunner/Data` are always readable through a file parameter)
already covers subfolders (`isInside`). The file picker opens at `Data/` and can go into `Examples/`.
Nothing changes in rights.

## 6. `std` 0.2.0: text parsers

All take the text of a file (`await sn.params.x.text()`), and an optional `{name}` used in error messages.
`#` lines and blank lines are ignored by the three line formats. Errors are `TypeError`s:
`<fn>: [<name>, ]line <n>: <message>`.

| Function | Input | Returns |
|---|---|---|
| `parseText(text)` | anything | the text without a byte-order mark, line ends as `\n` |
| `parseLines(text)` | one entry per line | `["a", "b c"]`: trimmed |
| `parseMapping(text, {arrow = "=>", name})` | `gtd, getting things done => GTD` | `{map, table}` |
| `parseKeyValues(text, {name})` | `folder: Note/Work` or `days = 30` | `Map` key → value (text) |

`parseMapping`:
- Left of the arrow: variants, comma-separated; right: the target. One arrow per line.
- `map`: a `Map` from `kw.norm(variant)` **and** `kw.norm(target)` to the target, so the target also fixes
  its own case variants. Look up with `map.get(std.kw.norm(text))`.
- `table`: `{target: [variants…]}`, the form `renameKeywords` takes (variants equal to the target left out).
- Errors: no arrow or two arrows, an empty side, a variant that maps to two targets, `__proto__` as a target,
  an `arrow` option that is empty or contains a comma.
- Limitation: a variant can't contain a comma (or the arrow).

`parseKeyValues`: split at the first `:` or `=`; key and value trimmed; values stay text. Errors: no
separator, an empty key, a key given twice. A `Map`, not an object, so any key is safe.

Why no list-of-lists format or quoting: CSV and JSON remain for files made on a computer. The `.txt`
formats are meant to be typed on the device and stay obvious.

Doc comments follow the `name(args): text` form, so `gen-std` puts them into Help and the AI skill's
`std.md`. `std.released.json` stays 0.0.0 (nothing released yet).

## 7. Screens

**Scripts** (`ScriptsScreen.tsx`, `scriptCatalog.ts`):
- `ScriptEntry` gains `example: boolean` (name starts with `Examples/`).
- The list shows the user's scripts first, then a section **Examples** (both are `PagedSection`s, as now).
  An example's row has the tag `EXAMPLE`.
- Selecting an example shows above its code: "Example: replaced when SuperRunner is updated. To change it,
  copy it to EXPORT/SuperRunner/Scripts (file manager) and edit the copy on a computer." The Supernote's
  file manager shows and copies `.js` files but its text viewer can't open them (device check 2026-11-30), so
  scripts are edited on a computer; the `.txt` data files are what the person edits on the device.
- Empty state (no own scripts) points at the Examples section.

**Settings** (`SettingsScreen.tsx`): a button **Write examples again** with the one-line explanation
"Writes the example scripts and data again, replacing the Examples folders."

**Run log / Last run**: the script is named by its path (`Examples/find-pages.js`); no other change.

## 8. Test scenarios

- **E1** First start with FILE:WRITE → 12 scripts in `Scripts/Examples`, 1 file in `Data/Examples`,
  `examplesWrittenFor` set.
- **E2** Same version, next start → nothing written.
- **E3** New version → all files rewritten; a user-edited `Examples/find-pages.js` is replaced; a user's
  `Scripts/find-pages.js` is untouched.
- **E4** FILE:WRITE missing → no write, version not stored; next start with the grant writes.
- **E5** A write fails halfway → error logged with the file name, version not stored.
- **E6** Catalog lists `x.js` and `Examples/x.js` as two entries; last-run params are kept separately.
- **E7** `readScript('Examples/../settings.json')`, `readScript('Other/x.js')`, `writeExample('script',
  '../x.js', …)` → refused (Kotlin unit tests).
- **E8** `gen-examples --check` fails when an example changed without regenerating, and when an example
  fails validation.
- **E9** Each bundled example runs against `test-helpers/fakeDevice.ts` with its default params (where
  defaults suffice) without a runtime error.
- **P1–P6** Parser unit tests (`__tests__/stdlib/parsers.test.ts`), as checked in §11: BOM and CRLF; comments
  and blanks; mapping lookup incl. the target's own case; `table` shape; every error message with and
  without `name`; key/value split at the first separator, duplicates, empty values.
- **P7** `gen-std --check` passes with `@version 0.2.0`.

## 9. Skill impact

- `references/std.md`: regenerated (four new entries).
- `pitfalls.md` (hand-written in `skill-src`): the "Settings (`@param`)" point names the parsers:
  "parse it with `std.parseLines`, `std.parseMapping`, `std.parseKeyValues` (.txt, editable on the device),
  or `std.parseCsv` / `std.parseJson`".
- `workflow-and-safety.md`: data files a script reads are best plain `.txt` in the three formats, so the
  person can edit them on the device; put an example file in `Data/`.
- `SKILL.md` / examples list: regenerated from the new `examples/scripts/`. Add one line: on the device the
  examples are in `Scripts/Examples` and get replaced; scripts for the person go into `Scripts/`.
- `skill-src/CHANGES.md`: one line for std 0.2.0 and the new examples.

## 10. User docs impact

- `getting-started.md`: "Try the examples in Scripts → Examples; copy one to `Scripts/` to change it."
- `scripts-and-runs.md`: the Examples section and the tag.
- `scripts-with-settings.md` → "Your own data files": the three `.txt` formats with one example each.
- `settings.md`: the button.

## 11. As checked (2026-11-30, Node, before any implementation)

- The 12 scripts pass the skill's `validate.js` and run against a fake `sn` (with std 0.2.0 loaded through
  `new Function`) with the expected rows, counts, plans and outputs, including both error lines of a bad
  spelling list.
- `std.js` 0.2.0 and the 12 scripts pass the real `transformScript` and have no Hermes warnings
  (`scriptWarnings`, the code on main of 2026-11-30 12:56).
- Step 1: `gen-std` gives 19 documented functions and `--check` passes; `__tests__/stdlib/parsers.test.ts`
  (P1–P6, 20 tests) passes under Jest.
- Step 2: `__tests__/scenarios/notes-keywords.test.ts` runs every example with its header's defaults (E9,
  values only where a setting has none) and checks find-pages, keywords-from-path, rename-keyword,
  standardize-keywords (list, Change, a bad line) and remove-keywords in detail; `params.test.ts` uses an
  inline script for `parseCsv` and `copy-keywords.js` for the note setting. Scripts only for tests live in
  `docs/dev/test-scripts/` (linted like examples, never bundled). `device-test-0.2.md` uses the new examples.

## 11a. As built: steps 3 and 4 (2026-11-30)

- **Native** (`SuperRunnerPaths.kt`): `EXAMPLES = "Examples"`; `scriptFile` takes `Examples/<name>`;
  `exampleFile(kind, name)` for `script` / `data`; `examplesIn` refuses an `Examples` symlink that resolves out
  of its parent. `SuperRunnerFileModule.kt`: `listScripts` adds `Scripts/Examples` as `Examples/<name>`;
  `writeExample(kind, name, text)` (256 KB). `SuperRunnerExamplesTest.kt` (E7): compiled and run with Kotlin
  2.1 and a JUnit stand-in, 5/5 incl. the symlink case; the module type-checked against bridge stubs. Not
  built with Gradle yet.
- **TS**: `SCRIPT_FILE` and `isExampleFile` (`scriptHeader.ts`), the run gate uses `SCRIPT_FILE`;
  `writeExampleFile` (`superRunnerFile.ts`); `ScriptEntry.example`; `EXAMPLES_FOLDER` (`limits.ts`);
  `examplesWrittenFor` in settings.json (`settings.ts`, `settingsStore.ts`); `runner/examples.ts`
  (`writeExamples`, `writeExamplesIfDue`, `subscribeExamples`; one write at a time; left-over examples
  logged, decision 1). `App.tsx` writes after the settings load (start and first start); `ScriptsScreen`
  reloads when examples were written. The first-start text says SuperRunner puts examples into
  `Scripts/Examples`.
- **Logs and outputs** of an example: `examples-<name>` (`scriptSlug`), apart from a copy's `<name>`.
- **Tests**: `__tests__/runner/examples.test.ts` (E1–E7, left-overs, two calls at once, 13 tests). E8: the
  generator refuses an example `validate.js` rejects (checked by hand) and `--check` fails when stale.

## 11b. As built: step 5 and the faster Scripts tab (2026-11-30)

- **Two tabs instead of sections** (decided by Tilman): `CountTabs` "My scripts N · Examples N" above the
  list. Examples first only while there are no own scripts; the tab chosen is kept while SuperRunner runs.
  The list header names the folder (`Scripts` or `Scripts/Examples`). Empty hints point at the other tab or
  at Settings.
- **"new"**: an example whose sha256 is the bundled one isn't flagged (`isBundledExample`); an edited one is,
  and its hint says it was changed and will be replaced.
- **Settings → Examples → Write examples again** (`writeExamples('settings')`), status line with the result.
- **Catalog cache** (Tilman's device feedback: the list reloaded slowly after Done): entries kept in memory by
  file name, size and modified time; only new or changed files are read and checked; `std`'s transform runs
  once per session (`libraries.ts`); the last list shows at once. Reload checks all. Tests:
  `__tests__/runner/catalog.test.ts`, `__tests__/screens/scripts-screen.test.tsx`.

## 12. Steps

1. **std 0.2.0**: `std.js` from the project draft, `npm run gen-std`, parser tests (P1–P7). Commit.
2. **Examples in the repo** (done): replace `examples/scripts/` with the 12, add `examples/data/keyword-map.txt`,
   move the two test scripts, drop `SKIP_EXAMPLES`, `npm run gen-skill`. Commit.
3. **Native** (done): `listScripts`, `readScript` with `Examples/`, `writeExample`; Kotlin tests (E7). Commit.
4. **Bundle + writing** (done): `gen-examples.mjs`, `src/generated/examples.ts`, `runner/examples.ts`, settings
   field, first-start and version hooks (E1–E6, E8, E9). Commit.
5. **Screens + docs** (done): Scripts sections and hint, Settings button, user docs, skill hand-written parts. Commit.
6. **Device test**: first install, update over an edited example, run each example once.

## 13. Files

- New: `scripts/gen-examples.mjs`, `src/generated/examples.ts`, `src/runner/examples.ts`,
  `examples/data/keyword-map.txt`, `docs/dev/test-scripts/` (2 files), `__tests__/stdlib/parsers.test.ts`,
  `__tests__/runner/examples.test.ts`.
- Changed: `src/stdlib/std.js` (+ generated), `examples/scripts/*`, `scripts/gen-skill.mjs`,
  `android/…/SuperRunnerFileModule.kt`, `SuperRunnerPaths.kt`, `src/supernote/superRunnerFile.ts`,
  `src/runner/scriptCatalog.ts`, `src/domain/settings.ts`, `src/screens/ScriptsScreen.tsx`,
  `SettingsScreen.tsx`, `FirstStartScreen.tsx` (or `App.tsx`, wherever the start hook fits), `package.json`
  (scripts), `docs/user/*`, `skill-src/*`.

## 14. Decisions (2026-11-30)

1. **Examples dropped in a later version** stay in `Scripts/Examples/`; the names are logged when examples
   are written. No delete.
2. **Optional file parameters**: not now; decide when a script needs one.
3. **Copy to my scripts** (a button on an example): later.
4. **Device check done**: the Supernote's file manager shows and copies `.js` files in subfolders; its text
   viewer doesn't open them (see §7).
