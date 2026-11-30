# Changes that matter to script authors

The top section is copied into the skill's SKILL.md as "What changed in this version". One line per change.

## 0.2.0

- Pages count from 1 (`sn.version` 2). 0.1 scripts counted from 0.
- Rights in the header: `@read`, `@change elements|keywords [in places]`, `@delete keywords [in places]`,
  `@output`; places `current`, `all`, `folder:<path>` in Note, Document, INBOX, EXPORT, SCREENSHOT, MyStyle.
- The runner policy (Settings → What scripts may do) limits every script.
- Reading across notes: `sn.notes()`, note handles with `keywords()`, `titles()`, `stars()`, `elements()`.
- Keyword changes: `sn.plan.addKeyword`, `renameKeyword`, `removeKeyword`; removals confirmed; Undo.
- Results and outputs: `sn.report.add`, `sn.section`, `sn.count`, `sn.out.write`.
- The bundled `std` library (`// @use std`).
- Time limit adjustable in Settings (1-30 minutes).
- Protected (encrypted) notes are left out of `sn.notes()` and never read or changed.
- The description (`// @desc`, may take several lines) is shown in full above the script.
- Scripts are checked before they run: `Function`, `eval`, `globalThis`, `require`, `Reflect`, `Proxy`,
  `__` names, `.constructor`, `.prototype`, `.__proto__`, writes to globals, `import()`, `with` and
  `debugger` are refused with the line; built-ins are frozen. `validate.js` checks the same.
- A script that hasn't run in its current version is marked "new" in the Scripts tab.
- Settings before Run: `// @param <name> <type> "<label>"` (text, number, bool, folder, note, file),
  `sn.params`, `param:<name>` as a place in the rights, file handles with `await text()`, files in
  EXPORT/SuperRunner/Data always readable, `std.parseCsv` and `std.parseJson`.
- `std` 0.2.0: `std.parseText`, `std.parseLines`, `std.parseMapping` and `std.parseKeyValues` read plain `.txt`
  files (blank and `#` lines ignored) that can be edited on the Supernote; a bad line stops the script with its number.
- New examples: 12 scripts with settings and `std` (see the list in references/api.md). On the device they
  are in `Scripts/Examples/` (tab Examples) and get replaced; scripts for the person go into `Scripts/`.
  Data files: plain `.txt` read with the `std` parsers.
- Warnings (the script still runs) where `let`/`const` acting like `var` can change a result: functions
  created in a loop that use its variables and may run later (callbacks passed straight to `some`, `map`,
  `filter` and the like are fine unless `async`), a name declared twice in one function, assigning to a `const`,
  using a variable before its line. Shown in the Scripts tab and as `warn` lines in the run log.
- `**`, `??=`/`||=`/`&&=`, `1_000`, named regex groups and the regex flag d are fine on the device;
  `class` and the flag v are refused with the line. Settings → Check the script engine tests a device.
- `class` is refused with the line: the device's engine can't compile it. A compile error the device
  reports names the script line.
- Output files may have any extension (`sn.out.write("report.html", …)`); write `.txt` unless the person asks
  otherwise: the Supernote opens only `.txt`, and the Outputs tab shows every file as plain text.
- Scripts may be named `name.js.txt` (the Supernote's text editor opens them); data files `name.csv.txt` count
  as `.csv` for `accept:`.
