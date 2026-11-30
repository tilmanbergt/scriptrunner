# Technical design: files you can see on the device (B17–B19)

Status: v3 (2026-11-30), built in one change (§15), device test pending. Scope set by Tilman on 2026-11-30 (backlog v5, B17–B19).
v2: the viewer shows every file as plain text lines, like a text editor: no formatted views (no Markdown,
table, JSON or HTML rendering), no view switch. v3: the viewer wraps lines itself into fixed-height rows
(§6.4), which also fixes the cut-off wrapped lines in the Scripts source seen on the A5 X (§6.5).

Builds on:
- `technical-design-0.2.md` ("0.2"): outputs (§5.1), native module (§9), screens (§10).
- `design-script-parameters.md` ("PA"): `listFiles`, `readTextFile`, `@param file accept:`, the Data folder,
  the source viewer (PA-R7, §12.9, §16 "source lines are estimated at 60 characters per line").
- `technical-design-examples-and-parsing.md` ("EX"): `Scripts/Examples/`, `Data/Examples/`, `listScripts`,
  `readScript`. The `std` text parsers are **not** part of this change.

## 1. Problem and idea

The device's text editor opens only `.txt` files, and a plugin can't open the text editor with a file.
So `.js`, `.csv`, `.json`, `.md` and `.html` files can't be looked at on the device, outside SuperRunner
or inside it.

Three answers, each small:

1. **Double extension (B17).** `name.js.txt` is a script, `name.csv.txt` a CSV file, and so on. The device
   opens them in its text editor; SuperRunner treats them by their inner extension.
2. **Outputs stay free (B18).** Scripts may write any extension. The AI skill strongly favours `.txt`
   (Markdown goes into `.txt`: plugins that connect to Obsidian turn `.txt` into `.md` in the vault).
3. **Data and Outputs tabs (B19).** Two flat, read-only lists next to Scripts, each with a viewer that
   shows the file's raw text in lines, as a text editor would.

No editing in the plugin (backlog, out of scope).

## 2. Requirements

**F-R1 One rule for file names.** How a name splits into base and extension lives in one function
(`domain/fileKinds.ts`), used by the Scripts list, `readScript`, `@param file accept:` and the output slug.
Kotlin applies the same rule where it checks names.

**F-R2 Both spellings work, neither is forced.** `a.js` and `a.js.txt` are both scripts; `a.csv` and
`a.csv.txt` both CSV. Nothing renames files.

**F-R3 Outputs: any extension.** `sn.out.write` accepts any safe file name with an extension. Limits
(20 files, 5 MB per run) and writing-at-the-end stay as in 0.2 §5.1.

**F-R4 Data and Outputs are flat lists**, like Scripts: no folder browsing. Read-only.

**F-R5 Plain text only.** Every file is shown as its raw text, line by line, whatever its extension. No
rendering, no reformatting. A file that isn't text, or is empty, gets one line saying so.

**F-R6 Paged, never scrolled, never cut** (MVP R6, PA-R7). Every character of the file appears on exactly
one page; no row is clipped. Row heights are never guessed from character counts (§6.4).

**F-R7 Reads stay root-locked.** The new native reads reach only `EXPORT/SuperRunner/Data/` and
`EXPORT/SuperRunner/Outputs/`, nothing else. No new write.

**F-R8 Settings stays in the tab bar.** The bar becomes `Scripts · Data · Outputs · Last run · Settings · ? · ✕`.

## 3. File names (`src/domain/fileKinds.ts`, new)

```ts
const INNER_EXTS = ['js', 'md', 'csv', 'tsv', 'json', 'html', 'htm'];   // before a trailing .txt

function splitName(name: string): { base: string; ext: string; viaTxt: boolean };
// "report.csv.txt" → {base: "report", ext: "csv", viaTxt: true}
// "notes.txt"      → {base: "notes",  ext: "txt", viaTxt: false}
// "a.b.txt"        → {base: "a.b",    ext: "txt", viaTxt: false}   (b is not an inner ext)
function isScriptName(name: string): boolean;       // ext === 'js', case-insensitive
function matchesAccept(name: string, accept: string[]): boolean;
```

- **Only one inner level.** `a.csv.txt` is CSV; `a.csv.txt.txt` is text. A trailing `.txt` after an inner
  extension is the only double extension.
- **`accept:` matches the real or the inner extension:** `accept:.csv` takes `a.csv` and `a.csv.txt`;
  `accept:.txt` takes every `.txt`, including `a.csv.txt`. So PA's `PARAM_FILE_TYPES` (`txt md csv json`)
  and `readTextFile`'s extension check (real extension) need no change; `listFiles` callers filter with
  `matchesAccept` on the TS side (the native filter gets `txt` added whenever an inner type is accepted).
- **Script slug** (`Outputs/<slug>/`; log names, `seenScripts`, `lastParams` keys stay by file path):
  `base` of `splitName`. `a.js` and `a.js.txt` give the same slug: see §4.
- The viewer doesn't use the extension at all (F-R5).

## 4. Scripts: `.js.txt` (B17)

- **Native.** `listScripts()` and `readScript(name)` take `\.js(\.txt)?$` (EX §5.2's rule becomes
  `^(Examples/)?[A-Za-z0-9 ._-]{1,80}\.js(\.txt)?$`, case-insensitive on the extension, no `..`, canonical
  below `Scripts/`). `writeExample` keeps `.js` (bundled examples, see open point 2).
- **Catalog** (`scriptCatalog.ts`): entries keep their full file name; the list shows the name without
  `.js`/`.js.txt` as today, and a small grey `.txt` after it for `.js.txt` files, so both of a pair are
  distinguishable.
- **Pair warning.** `a.js` and `a.js.txt` in the same folder: both listed; each detail shows one line
  "a.js and a.js.txt both exist and share the output folder Outputs/a/". Nothing is refused.
- **Header and source.** `parseScriptHeader` and the transform strip a leading BOM and accept CRLF/CR line
  ends (check; add a test if not yet covered). The sha256 is taken over the file as read, so a script
  re-saved by the device's editor counts as changed (`seenScripts`, gate R's re-read): **test**.
- **Help and Examples hint.** "To change it, copy it to EXPORT/SuperRunner/Scripts and edit the copy" gets
  ", or name the copy `….js.txt` to edit it in the device's text editor".

## 5. Outputs: any extension (B18)

- **Name rule** (`limits.ts` `OUTPUT_NAME`, mirrored in `SuperRunnerPaths.kt`):
  `^[A-Za-z0-9_-][A-Za-z0-9 ._-]{0,79}\.[A-Za-z0-9]{1,10}$`, so: no leading dot or space, an extension
  required, no path separators. Replaces 0.2 §5.1's `\.(txt|md|csv|json)$`.
- Content stays a JS string written as UTF-8 (no binary outputs; nothing changes in `writeOutput`).
- An error for a bad name names the line and says what is allowed ("a name like report.txt: letters,
  digits, space, . _ -, and an extension").
- Log, Last run's file list and the 20 files / 5 MB limits: unchanged.

## 6. Data and Outputs tabs (B19), and the text view

### 6.1 Tab bar

`Scripts · Data · Outputs · Last run · Settings · ? · ✕` (F-R8). `App.tsx` tab ids gain `data` and
`outputs`; `helpTopics.ts` maps both to a new help page (§10). Both tabs need FILE:READ like Scripts; if
it is missing they show the same one-line state with **Allow**.

### 6.2 Lists

Both are `PagedSection`s on the left, the detail on the right, like Scripts.

**Data:** every file below `EXPORT/SuperRunner/Data/`, recursively (depth ≤ 3), sorted by relative path.
Files in `Examples/` come last under a section header **Examples**, as in the Scripts list (EX §7). Row:
name (relative path without `Examples/`), size, modified date. Hidden files (`.` first) are left out.

**Outputs:** every file below `EXPORT/SuperRunner/Outputs/` (the scripts' own folders and declared
`@output` folders; one folder level, as `writeOutput` writes), **newest first**, one list. Row: file
name, then in grey the folder (= script slug or `@output` name), time ("today 11:24", "28 Nov"), size.
Files written by the last run carry a `NEW` tag until the next run.

Both lists are read when the tab is opened and after each run (Outputs), and keep the selection by path.
At most 1 000 entries each; beyond that the list ends with "+ N more files" (count from native).

**Empty states.** Data: "Put files your scripts read here: EXPORT/SuperRunner/Data. Plain .txt files can
be edited in the device's text editor." Outputs: "Files your scripts write appear here."

### 6.3 Detail panel

```
┌ keyword-index.txt ─────────────────────────────────────────────────────┐
│ Outputs/keyword-index · 14 KB · today 11:24 · written by the last run  │
├────────────────────────────────────────────────────────────────────────┤
│ # Keyword index                                                        │
│                                                                        │
│ ## GTD                                                                 │
│ - Work/Meeting p. 3                                                    │
│ …                                                                      │
│                                                          ‹ 1 / 6 ›     │
└────────────────────────────────────────────────────────────────────────┘
```

- **Head:** name, folder, size, modified; for Outputs "written by the last run" when it was; for Data
  files "Used by: <script>, …" when a script's `@param file default:` names this path (from the catalog,
  already parsed; no extra reads).
- **Body:** the file's text (§6.4), paged.
- **Read limit:** the first 1 MB is read (`VIEW_MAX_BYTES`). A larger file shows "Showing the first 1 MB
  of 3.2 MB." above the body. Outputs can be up to 5 MB.

### 6.4 The text view: the viewer wraps, the screen doesn't (`src/ui/TextFileView.tsx`, `src/domain/textRows.ts`)

One view for every file, Markdown, CSV, JSON and HTML included, and for the Scripts source: the raw
text in lines, as the device's text editor would show it.

**The rule:** the viewer decides where every line wraps, before rendering. Each *visual row* is its own
one-line `Text` with a fixed height, so the number of rows is the layout and pages are exact. Android's
own wrapping is never relied on, and no row height is estimated (F-R6, §6.5 for why).

**Model (`textRows.ts`, pure, Jest):**

```ts
interface TextRow { lineNo: number | null; text: string }   // lineNo only on a line's first row
function toRows(text: string, cols: number): TextRow[];
function pageRows(rows: TextRow[], rowsPerPage: number): TextRow[][];
```

1. **Lines:** split at `\n`, `\r\n` or `\r`; a leading BOM is dropped; tabs become spaces to the next
   multiple of 4; empty lines stay. Nothing else changes.
2. **Columns per row** (`cols`) comes from the measured width (step 5). Each line is cut into rows of at
   most `cols` columns: at the last space that fits if there is one in the row's second half, else hard at
   `cols`. A continuation row has no line number. The space a row breaks at stays at the end of the row
   it belongs to, so joining the rows gives the line back exactly (test).
3. **Column widths:** the font is monospace. Characters of the East Asian wide/fullwidth ranges and emoji
   count 2 columns, combining marks 0, everything else 1 (`charColumns(ch)`, a small range table, no
   library). A row never exceeds `cols`.
4. **Pages:** `rowsPerPage = floor(bodyHeight / ROW_HEIGHT)`. A long line may continue on the next page;
   its continuation rows keep the indentation under the text, without a number. Nothing else to measure.
5. **Measuring, once per layout:** `bodyWidth` and `bodyHeight` from the body's `onLayout`; the width of
   one character from a hidden one-line `Text` of 100 characters in the same font, size and
   `letterSpacing` (`charWidth = width / 100`). `cols = floor((bodyWidth − numberColumn − padding) /
   charWidth) − 1` (one column of safety). Re-measured when the panel's size changes (rotation, Manta).
   Until measured, the body shows nothing (no flash of a wrong layout on e-ink).
6. **Row style, fixed:** monospace font, `fontSize` and `lineHeight` from one constant
   (`ROW_HEIGHT = lineHeight`), `numberOfLines={1}`, `ellipsizeMode="clip"`, `allowFontScaling={false}`,
   `includeFontPadding={false}`, `textAlignVertical="center"`, `height: ROW_HEIGHT` on the row view. A row
   that still didn't fit would lose a trailing character rather than push the next row down.
7. **Line numbers:** off in Data and Outputs (a plain text file); on in Scripts, where error messages name
   lines. A fixed-width number column (width for the largest number), right-aligned, as today.
8. **Not text:** a NUL byte in the first 8 KB, or more than 10 % replacement characters after UTF-8
   decoding → "This file isn't text and can't be shown here." **Empty file:** "Empty file."

Rows are built when the text or `cols` changes (memoised); 1 MB of text is ~25 000 rows, built in one
pass. Reading happens when a file is selected, through the native read (§7); the last 5 files' contents
are kept in memory by path + mtime.

`TextFileView` replaces the Scripts source rows (PA §12.9) and is used by Scripts, Data, Outputs and the
parameter form's **View** (§6.6). Its paging uses the same `‹ 1 / 6 ›` control as `PagedSection`, but no
height measuring of rows.

### 6.5 Why: the cut-off lines in the Scripts source (A5 X, 2026-11-30)

Two screenshots of the Scripts detail (Probe 2, Probe 4) show wrapped source lines cut off:

- Probe 2, line 2 (the `@desc`, ~150 characters) wraps to four rows on screen; only two and a half show,
  the third row is cut through the middle of its letters and the fourth is missing.
- Probe 4, lines 14–21: each long line shows two rows; the rest of the line is missing, and lines 18, 20
  and 21 are cut through the middle of a row. Short lines (4, 5, 23, 24) are fine; line 25 at the page end
  is cut too.

**What happens:** the source rows get a height from an estimate, "60 characters per line" (PA §16), and
the row is clipped to that height. On the A5 X in this panel the monospace font fits about **44
characters** per row (counted on the screenshots: `// @desc Must stop with "This script tries` is 42,
the following row of line 4 is 44). So every line longer than ~44 characters is estimated too short:
a 150-character line is estimated at 3 rows and needs 4; a 90-character line at 2 rows and needs 3.
Android then wraps the text into the too-small box and clips the rest. The estimate also can't know
where Android breaks at spaces, so even a right character count would miss by a row now and then.

**What this means for any viewer:**

1. **A height guessed from a character count is wrong on some device, font size or panel width.** The
   A5 X and the Manta differ in width, and portrait and landscape differ again. A guess that
   "over-predicts" on one width under-predicts on another.
2. **Two ways are safe:** (a) measure every row after layout and page by the measured heights, or
   (b) make every row the same height by wrapping yourself into one-line rows (§6.4). (a) needs a hidden
   render pass of the whole file before the first page can show (slow for 25 000 rows, and visible on
   e-ink if not hidden well). For monospace text, (b) is exact and cheap, so the text view uses (b).
3. **Never clip silently.** If a row ever doesn't fit, lose a character at its end, never a row in the
   middle of a page, and never cut through the letters of a row.
4. **Other lists with free text:** the Log list (long log lines wrap) and the Changes and Results rows use
   proportional fonts. They page by measured height today (MVP §3.9 "real row height"); check in step F-2
   that none of them uses the character estimate (`textLineEstimator.ts` from Kept is such an estimate).
   Any that does gets either `TextFileView` (the Log is plain text: monospace rows fit it well) or
   measured heights. Help's Markdown pager uses `textLineEstimator` too: check it on the device with a
   long paragraph; fix it the same way if it cuts.

### 6.6 Ways in

- **Last run:** each file in the head's output list is tappable and opens the Outputs tab with that file
  selected.
- **Parameter form:** a `file` field with a value gets a **View** pill next to **Change…**. It shows the
  file in the right-hand column (where the picker is) with `TextFileView` and **‹ Back to picker**; the form
  keeps its values. Reading goes through `readTextFile` (already root-locked to storage roots and
  `PARAM_FILE_TYPES`).

## 7. Native (`SuperRunnerFileModule.kt`, `SuperRunnerPaths.kt`)

Two new read-only calls, root-locked to SuperRunner's own areas:

| Function | Returns | Lock |
|---|---|---|
| `listOwnFiles(area)` | `{files: [{path, size, mtimeMs}], more: number}`; `path` relative to the area | `area` ∈ `data`, `outputs`; canonical; no symlinks followed out of the area; regular files only; hidden files left out; depth ≤ 3; ≤ 1 000 entries (`more` counts the rest) |
| `readOwnFile(area, path, maxBytes)` | `{text, size, mtimeMs, truncated, binary}` | same area rule; `path` canonical and below the area; regular file; reads at most `maxBytes` (≤ 1 MB) and decodes UTF-8 with replacement; `binary` = NUL in the first 8 KB |

- No extension filter: any file is shown as text (F-R5).
- `SuperRunnerPaths.ownAreaFile(area, path)` does the checks; Kotlin tests next to the existing ones:
  `../`, absolute path, symlink out, a folder, an unknown area, a hidden file, a 2 MB file read with
  `maxBytes` 1 MB (truncated, size right).
- `readScript`/`listScripts` change their name rule (§4). `writeOutput` changes its name rule (§5).
- TS wrappers in `supernote/superRunnerFile.ts`, through `callHost` (permission check first, as every call).

## 8. Files

New:
- `src/domain/fileKinds.ts`, `src/domain/textRows.ts` (lines, tabs, BOM, `charColumns`, wrapping, pages, binary check)
- `src/ui/TextFileView.tsx` (replaces the Scripts source rows)
- `src/screens/OwnFilesScreen.tsx` (list + `TextFileView`, used for both tabs with `area` as a prop)
- `docs/user/files.md`
- `__tests__/domain/fileKinds.test.ts`, `__tests__/domain/textRows.test.ts`, `__tests__/screens/own-files.test.tsx`
- Kotlin: `SuperRunnerOwnFilesTest.kt`

Changed:
- `App.tsx` (tabs), `ui/TabBar` (seven items: check the width on the A5 X and the Manta's portrait), `domain/helpTopics.ts`
- `screens/ScriptsScreen.tsx` (uses `TextFileView`, drops the 60-character estimate; `.txt` tag; pair warning; Examples hint), `runner/scriptCatalog.ts` (slug via `splitName`, pair detection)
- `screens/LastRunScreen` (tappable output files; Log list checked, §6.5 point 4), `screens/ParamsScreen.tsx` (**View**)
- `domain/limits.ts` (`OUTPUT_NAME`, `VIEW_MAX_BYTES`, `OWN_FILES_MAX`), `runner/outputs.ts` (name rule), `domain/params.ts` (`matchesAccept`)
- `domain/scriptHeader.ts` / `runner/scriptTransform.ts` (BOM, CR/CRLF, if not covered)
- `supernote/superRunnerFile.ts`, `SuperRunnerFileModule.kt`, `SuperRunnerPaths.kt`
- `docs/user/*` (index, scripts, outputs), `skill-src/*` (§9), `snApiDocs.ts` (name rule text)

## 9. Skill impact

**Generated:** the output name rule (`OUTPUT_NAME` from `limits.ts`); `validate.js` gets it with the
transpiled limits. Script file names `.js` or `.js.txt`.

**Hand-written** (`skill-src`):
- *workflow-and-safety:* **write outputs as `.txt`**. Markdown goes into `.txt` as it is (no `.md`, no
  `.md.txt`): the person can open it on the device, and Obsidian sync turns it into `.md`. Use another
  extension only when the person asks for it or the file is meant for another program (a `.csv` for a
  spreadsheet). On the device every output is shown as plain text, so keep `.txt` outputs readable as text:
  short lines, simple Markdown.
- *workflow-and-safety:* a script can be saved as `name.js.txt` so the person can open and edit it in the
  device's text editor; offer that when the person wants to edit on the device.
- *pitfalls:* `a.js` and `a.js.txt` share one output folder.
- `CHANGES.md`: one line.
- Examples (EX §3) whose outputs are Markdown write `.txt` (`find-pages.js`); `keyword-index.js` keeps CSV
  only if it is meant for a spreadsheet, otherwise a Markdown list in `.txt`. To settle in the examples change.

## 10. User docs impact

- New `files.md` ("Data and Outputs"): what the two tabs show, that files are shown as plain text and not
  edited here, that `.txt` files open in the device's text editor and `name.csv.txt` / `name.js.txt` work.
- `index.md`: link. `scripts-and-runs.md`: output files open in Outputs; `.js.txt` scripts.
  `scripts-with-settings.md`: the **View** pill.

## 11. Test scenarios

- **F1 Names.** `splitName` for `a.js`, `a.JS.txt`, `a.csv.txt`, `a.b.txt`, `a.csv.txt.txt`, `a`,
  `.hidden.txt`, `a.html.txt`; `isScriptName`; `matchesAccept(['.csv'])` takes `a.csv`, `a.csv.txt`, not
  `a.txt`; `matchesAccept(['.txt'])` takes `a.csv.txt`.
- **F2 Scripts.** `x.js.txt` is listed and runs; its slug is `x`; `x.js` and `x.js.txt` both listed with the
  pair line; `readScript('x.txt')`, `readScript('../x.js.txt')` refused (Kotlin).
- **F3 BOM and line ends.** A `.js.txt` with BOM and CRLF parses its header and runs; its line numbers in
  errors are right.
- **F4 Changed by the editor.** Same script re-saved with other line ends → counted as changed (seenScripts),
  gate R's re-read refuses a filled form ("The script changed…").
- **F5 Output names.** `report.html`, `a.b.json`, `x.TXT` accepted; `.x.txt`, `noext`, `a/b.txt`,
  `a.toolongext12` refused naming the line; Kotlin refuses the same.
- **F6 Lists.** Data: nested file listed by relative path, `Examples/` last under its header, hidden file
  absent. Outputs: newest first across folders; last run's files tagged `NEW`; > 1 000 files → `+ N more`.
- **F7 Text view content.** A `.md`, a `.csv` and an `.html` file show exactly their lines (no rendering); BOM
  dropped, CRLF and CR split, tabs to the next multiple of 4, empty lines kept; a file with NUL → the
  "isn't text" line; an empty file → "Empty file."; a 1.5 MB output → first 1 MB and the notice. Line
  numbers in Scripts, none in Data and Outputs.
- **F8 Wrapping (`textRows`).** With `cols` 44: a 150-character line → 4 rows, the number on the first
  only; joining a line's rows gives the line back; no row longer than 44 columns; a 40-character word
  without spaces breaks hard; a line of 30 CJK characters → 2 rows (60 columns); a 3 000-character line
  spans pages; `pageRows` with 20 rows per page puts every row on exactly one page.
- **F9 No cut rows (device).** Probe 2 and Probe 4 from the screenshots of §6.5: every source line shows
  whole, the page ends between rows, `+N ›` reaches the last line. Same on the Manta and in landscape.
  A Data file with 200-character lines and a Log with long lines: nothing cut.
- **F10 Ways in.** Tapping an output in Last run opens Outputs with it selected; **View** in the form shows
  the file and returns to the picker with the values kept.
- **F11 Native locks.** `listOwnFiles('scripts')`, `readOwnFile('data', '../settings.json', …)`, a symlink in
  `Data/` pointing to `Note/`, a folder path → refused; `maxBytes` > 1 MB clamped.
- **F12 Permissions.** FILE:READ missing → both tabs show the Allow line, no native call made.

## 12. Steps

| Step | Content | Device |
|---|---|---|
| F-1 | `textRows.ts` + tests, `TextFileView`, Scripts switched to it (the line-height fix ships first, on its own); check Log, Changes, Results and Help for the character estimate (§6.5 point 4) and fix what uses it; F8 | F9: Probe 2 and 4, Manta, landscape |
| F-2 | `fileKinds.ts`, `.js.txt` in native + catalog + slug + pair line, BOM/CRLF, output name rule (TS + Kotlin), `matchesAccept`; F1–F5 | a `.js.txt` script edited in the device's editor, then run |
| F-3 | Native `listOwnFiles`/`readOwnFile` + tests; Data and Outputs tabs, tab bar, empty states, Last run links, **View** in the form; F6, F7, F10–F12 | tab bar width; lists; real outputs |
| F-4 | Help page, user docs, skill hand-written parts, `CHANGES.md` | skill eval: a request for a report yields a `.txt` output |

## 13. Device checks

1. Does the device's text editor keep a `.txt` file byte-for-byte when it is only opened? What does it
   write on save (BOM, CRLF, tabs, trailing spaces, a final newline)? Decides how often F4 will fire.
2. Can the device's file manager rename a file's extension (`x.js` → `x.js.txt`), and copy from
   `Scripts/Examples/` to `Scripts/`?
3. Does the device's text editor have a size limit or trouble with long lines?
4. Seven tabs fit on the A5 X and the Manta in portrait (and landscape, if the plugin view allows it).
5. The monospace font the plugin gets on the device: is it truly monospace for the characters in real
   files (umlauts, `–`, `…`, `→`)? If one of them renders wider, `charColumns` counts it 2 (F9 shows it).

## 14. Open points

1. **Tab order.** Proposed `Scripts · Data · Outputs · Last run · Settings · ? · ✕`. Alternative: Last run
   right after Scripts (`Scripts · Last run · Data · Outputs · …`), since a run leads to it. Easy to change.
2. **Examples as `.js.txt`?** Writing the bundled examples as `.js.txt` would let a person open them in the
   device's editor and edit a copy without renaming. Against: on a computer `.js.txt` is odd, and examples
   are readable in the plugin anyway. Proposed: keep `.js`; decide after device check 2.
3. **Deleting old outputs.** Outputs grow (a file per run when scripts put a date in the name). No delete
   in this change (no native delete, FILE:DELETE). Later, with Tidy or a confirmed delete inside
   `Outputs/` only.

## 15. As built (2026-11-30)

All four steps in one change. Checked off the device: TypeScript, ESLint (no new warnings), 361 Jest tests
(new: `__tests__/domain/files.test.ts` F1, F5, F7, F8 and the list order; `__tests__/screens/own-files.test.tsx`
F6, F7, F9, F11; catalog F2–F4; run F2, F5), `gen-docs`, `gen-skill`, `gen-examples` current. Kotlin:
`SuperRunnerPaths` and `SuperRunnerFileModule` compiled with kotlinc 2.0 (the module against stubs of the RN
bridge), 22 JUnit tests pass (new: `SuperRunnerOwnFilesTest.kt`).

Names as built:
- `src/domain/textRows.ts` (lines, tabs, `charColumns`, `wrapLine`, `toRows`, `textProblem`, `columnsFor`),
  `src/ui/WrappedTextView.tsx` (the text view of §6.4), `src/domain/ownFiles.ts` (list order, sizes, times),
  `src/screens/OwnFilesScreen.tsx` (both tabs, `area` prop).
- The Scripts source, the Data and Outputs files, the parameter form's **View** and the **Log** tab all use
  `WrappedTextView`. The Log tab estimated its row heights from 95 characters per line (same fault as §6.5);
  it is plain text, so it moved to the wrapped rows (errors bold, trace lines grey).
- Changes and Results rows have fixed heights with `numberOfLines`, so they never relied on an estimate.
  Help's Markdown pager still uses `textLineEstimator`: device check below.
- `SCRIPT_NAME` / `SCRIPT_FILE`: `\.js(\.txt)?$`, case-sensitive like before. Bundled examples stay `.js`
  (`EXAMPLE_SCRIPT_NAME` in Kotlin).
- A leading BOM is dropped where scripts are read (`superRunnerFile.readScript`); the header parser already
  took CRLF.
- No 2 000-character cut: `wrapLine` handles a line of any length, and a page holds whole rows.
- The file pickers (`ui/FolderPicker.tsx`) list `.txt` files too when an inner extension is accepted and keep
  those that `matchesAccept`; `validateValues` checks with `matchesAccept`.
- `find-pages.js` writes `pages.txt` and `list-text-boxes.js` `text-boxes.txt` (was `.md`); the CSV outputs
  stay `.csv` (for spreadsheets).

Device test (A5 X, then Manta if at hand):
1. Scripts → Examples → any script with a long `@desc` and Probe 2 / Probe 4 from §6.5: every line whole,
   wrapped lines continue under the text, nothing cut at the page end; `›` reaches the last line.
2. Rotate (if the plugin view allows it): the source re-wraps, still nothing cut.
3. Copy an example to `Scripts/` as `x.js.txt` with the file manager; open it in the text editor, change the
   `@name`, save; Reload: the new name, "new", the grey `.txt`; run it.
4. Run Find pages with "Also write the list as pages.txt": Last run lists the file; tap it → Outputs with
   the file selected and tagged NEW; its lines shown as written.
5. Data tab: the example keyword map under Examples; a `.csv` copied there shows as lines.
6. A script with a file setting: **View** shows the picked file, **‹ Back to picker** returns.
7. Log tab of a run with long lines (trace on): nothing cut.
8. Help (?): a page with a long paragraph; if a line is cut, Help gets the same fix.
9. Device checks of §13 (editor byte-for-byte, renaming extensions, seven tabs' width, monospace widths).
