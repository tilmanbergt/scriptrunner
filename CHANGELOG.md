# Changelog

## [0.2.0] - device test pending

### Changed
- **Scripts count pages from 1**, as the device shows them (`sn.note().page`, `sn.elements(page)`,
  `sn.plan.addRect(page, …)`). Scripts written for 0.1 need `p = 1; p <= pageCount`.
- A script declares what it needs in its header (`// @read`, `// @change`, `// @delete`, `// @output`).
  Without these lines it may only read the current note; `sn.plan.addRect` needs `// @change elements` (adding content elements: shapes,
  handwriting, text boxes, pictures are one right).

### Added
- **Data and Outputs tabs** (`docs/dev/history/technical-design-files-on-device.md`): the files in
  `EXPORT/SuperRunner/Data/` and `…/Outputs/` as flat lists (Data by name with the examples last, Outputs
  newest first with the last run's files tagged NEW), each file shown as plain text, line by line, whatever
  its extension. Read-only. Last run's output files are tappable and open in Outputs; a file setting has
  **View**.
- **`.txt` double extension**: `name.js.txt` is a script and `name.csv.txt` a CSV file for `accept:`, so the
  Supernote's text editor can open them. A `.js` and `.js.txt` of one name share an output folder.
- **Output files may have any extension**; the AI skill favours `.txt` (Markdown goes into `.txt`). The
  examples Find pages and List text boxes write `.txt` instead of `.md`.

- **Script settings** (`docs/dev/history/design-script-parameters.md`): `// @param <name> <type> "<label>"`
  (text, number, bool, folder, note, file). Such a script shows **Run…**: the script first, fully readable
  (long lines wrap), then a settings panel filled with the last run's values, a picker column for folders,
  notes and files, and the rights this run would get. Values reach the script as `sn.params`;
  `param:<name>` in `@read`/`@change`/`@delete` makes a pick a place in the rights, always within the
  runner policy. File settings give a handle with `await text()`; files in `EXPORT/SuperRunner/Data/`
  (created at start) are always readable through one. `std.parseCsv`, `std.parseJson`. The run log has
  a `params:` line. Text fields have Kept GTD's Select all · Copy · Cut · Paste strip.
- **Scripts tab: My scripts and Examples** (`technical-design-examples-and-parsing.md` §7): two tabs with
  counts; the Examples tab shows first only while there are no own scripts, and the tab chosen stays. An
  example shows how to change it (copy it to `Scripts/`); one edited on a computer says so and is marked
  "new", an unchanged one isn't. **Settings → Examples → Write examples again** writes them again.
- **Faster Scripts tab**: the checked script list is kept in memory by file name, size and modified time, so
  coming back to the tab (Done after a run, closing a script's settings, reopening SuperRunner) lists the folder
  and checks only new or changed scripts; the bundled `std` is checked once, not once per script. **Reload**
  checks every script again.
- **Examples on the device** (`docs/dev/history/technical-design-examples-and-parsing.md` §4–§5): SuperRunner
  writes the bundled examples to `EXPORT/SuperRunner/Scripts/Examples/` and `Data/Examples/` on first start and
  whenever the bundle changed, replacing files of the same name; nothing else is written. Scripts in
  `Scripts/Examples/` are listed and run like any other (`Examples/<name>.js`); no other subfolder is read.
  Native: `listScripts` and `readScript` take `Examples/`, new `writeExample` writes only into the two Examples
  folders. `npm run gen-examples` builds `src/generated/examples.ts`; each example must pass `validate.js`.
- **New example scripts** (`docs/dev/history/technical-design-examples-and-parsing.md` §3): 12 scripts, all
  with settings and `std`: Find pages, Keyword index, Folder check, List text boxes, Date keyword on this
  page, Add a keyword to many notes, Keywords from folder and file name, Rename a keyword, Standardize
  keywords (a `.txt` spelling list, `examples/data/keyword-map.txt`), Copy keywords, Remove keywords, Mark
  pages. They replace the 0.1 examples; scripts only used for tests moved to `docs/dev/test-scripts/`.
- **`std` 0.2.0 text parsers** (`docs/dev/history/technical-design-examples-and-parsing.md` §6):
  `std.parseText`, `std.parseLines` (one entry per line), `std.parseMapping` (`a, b => X`) and
  `std.parseKeyValues` (`key: value`) read plain `.txt` files that can be edited on the Supernote; blank and
  `#` lines are ignored, a bad line stops the script naming the file and line.
- **Checked scripts** (`docs/dev/history/design-script-isolation.md`): before a script runs, SuperRunner
  refuses what would get around `sn` (`Function`, `eval`, `globalThis`, `require`, `Reflect`, `Proxy`,
  `__` names, `.constructor`, `.prototype`, `.__proto__`, writes to globals, `import()`, `with`,
  `debugger`), with the line and "This script tries to get around SuperRunner's checks." While it runs,
  built-ins are frozen and code built from text is refused; such a refusal can't be caught and keeps no
  plan. If the device's self-check fails, no script runs. Values passed to `sn` are read once. The run
  log says `isolation: checked`.
- **Warnings for Hermes scoping** (design-script-isolation.md §13): on the Supernote `let` and `const` act like
  `var`. The Scripts tab and the run log (`warn` lines) say where that can change a result: a function created
  in a loop that uses the loop's variables and may run later (not one passed straight to `some`, `map`,
  `filter` and the like, unless it is `async`), a name declared twice in one function, an assignment to a `const`,
  a variable used before its line. The script still runs. The isolation check now resolves names by standard
  scoping (a block-local declaration no longer covers the same name outside the block).
- `**`, `??=`/`||=`/`&&=`, numeric separators (`1_000`), named regex groups and the regex flag d work in
  scripts (checked on the device); `class` and the flag v are refused with the line.
- Settings → **Check the script engine**: tries which JavaScript features scripts can use on this
  Supernote and saves the result to `EXPORT/SuperRunner/Logs/…_engine-check.log`.
- `class` in a script is refused with its line (the device's engine can't compile it); a compile error
  from the device names the script line instead of a position in SuperRunner's wrapper.
- Scripts that haven't run in their current version are marked **new**, with a hint to read what they
  declare; help page **Scripts from others**.
- Settings → **What scripts may do**: where scripts may read, add content elements, change and delete
  keywords, and whether they may write to other output folders. A script that declares more doesn't
  run; the Scripts tab says what is too much and links to Settings. Folders are picked by browsing
  `Note/`. Saved in the plugin's private folder; the defaults are what 0.1 allowed.
- Every run log names the policy in effect and what the script declared.
- `sn.version` (2).
- **Output files**: `sn.out.write(name, text)` writes `.txt`, `.md`, `.csv` or `.json` files to
  `EXPORT/SuperRunner/Outputs/<script>/` (other folders with `// @output folder:<name>` and the setting).
  SuperRunner writes them when the script ends without an error; a failed run writes none.
- **Results** tab: `sn.report.add({page, text})`, `sn.section(title)`, `sn.count(key, n)`; each row has
  **Go to** (turns the page, or opens another note at that page).
- `sn.note()` also gives `path`, `folder`, `folderName`, `isCurrent`.
- Example `list-text-boxes.js`.
- **Help** (**?**) is now the user guide, the same pages as `docs/user/` on GitHub: topics on the left,
  links between pages and **‹ Back**, opening at the page for the tab you are on. The README is written
  for users.
- Example `read-everything.js`, refused with the default settings.
- **Reading across notes**: `sn.notes({folder, recursive})` gives note handles (`name`, `path`, `folder`,
  `folderName`, `mtime`, `pageCount`, `isCurrent`) with `keywords()`, `titles()`, `stars()` and
  `elements(page)`. Keywords, titles and stars are read once per run. Progress shows "note X of Y read".
- Rights and settings can name folders in all standard folders: Note, Document, INBOX, EXPORT,
  SCREENSHOT and MyStyle; the folder picker starts at the top.
- **Keyword changes**: `sn.plan.addKeyword`, `renameKeyword`, `removeKeyword` in any note the script may
  change (`// @change keywords in …`, `// @delete keywords in …`). Changes are grouped by note, with a
  checkbox per note and the script's `why`. Removals are confirmed before Apply. Apply checks every
  note's pages and keywords against the run and refuses if they changed.
- **Undo**: before keyword changes SuperRunner writes an undo journal to `EXPORT/SuperRunner/Undo/`;
  **Undo** after Apply proposes the reverse changes as a new plan.
- **Libraries**: `// @use std` and `sn.use('std')` give the bundled `std` 0.1.0 (`find`, `ensureKeyword`,
  `ensureNoKeyword`, `renameKeywords`, `kw`, `date`, `text`, `groupBy`). Errors inside it name the script
  line that called it; the run log names the library version. An unknown library shows "● error".
- Settings → **Time limit**: 1 to 30 minutes (default 5).
- Protected (encrypted) notes are left out of folder reads, named once in the log, and never read or
  changed. A run on a protected open note doesn't start; a note protected between Run and Apply stops
  the apply before anything is written.
- While a script runs, the Log tab shows its newest 40 lines; the whole log appears when the run ends.
  Watching the log no longer slows long runs (~11 s on 625 notes).
- The Scripts tab shows a script's whole description above its code; a long description may take
  several `// @desc` lines.
- **AI skill** `skills/superrunner-scripting/` (and one-file `skills/superrunner-scripting.md`), generated
  from `skill-src/` and the code by `npm run gen-skill`, with `scripts/validate.js`; README section
  "Write scripts with AI". `ci/release-skill.yml` attaches it to releases.
- Examples `keyword-index.js`, `find-pages.js`, `find-pages-std.js`, `standardize-keywords.js`,
  `standardize-keywords-std.js`, `keywords-from-path.js`, `remove-keywords.js`.

### Fixed
- **Wrapped script lines were cut off** in the Scripts source (and long lines in the Log): row heights were
  guessed from 60 (95) characters per line, but the A5 X fits about 44. SuperRunner now wraps the text itself
  into one-line rows from the measured width, so every row fits (`ui/WrappedTextView.tsx`).

## [0.1.0] - unreleased (device test pending)

### Added
- Scripts screen: the `.js` files in `EXPORT/SuperRunner/Scripts` with name, description, last run
  and a "● error" mark for scripts that wouldn't start; the selected script's source, what it reads
  and proposes, and Run.
- Running a script on the open note, with `sn.note()`, `sn.elements(page, {type})`, `sn.log()` and
  `sn.plan.addRect(page, rect)`. async/await works; scripts stop after 5 minutes of
  their own time or on Cancel, even in a busy loop. Time spent reading the note for the script
  doesn't count.
- Progress while a script runs: "Running… 0:42 · page 37 of 300 read".
- Review: uncheck changes, see a change's details, Select all/none, Discard, Apply N changes.
- Apply writes the checked changes into the open note, page by page, and shows ✓ / – / ✗ per change
  with "Go to p. N". Apply refuses when another note is open, writing isn't allowed, or the note
  changed on a page it would write since the run (and says which page).
- Settings tab with "Trace every sn call in the run log" (saved in `EXPORT/SuperRunner/settings.json`).
- Last run screen: the run's log, the proposed changes and the result of Apply. Every run's log is saved to
  `EXPORT/SuperRunner/Logs/<date>_<time>_<script>.log`.
- First start: what SuperRunner reads and writes, before the Supernote asks for reading and writing.
- Help ("?").
