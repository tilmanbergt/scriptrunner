# Pitfalls

- **Pages from 1.** `sn` counts pages 1 to `pageCount`, as the device shows them. Scripts written for
  SuperRunner 0.1 (`sn.version` 1) counted from 0; a 0-based loop now fails with "page 0 doesn't exist".
- **Time.** A script stops after its time limit (Settings → Time limit, default 5 minutes). Reading notes
  doesn't count; loops, string work and waiting do. Cancel stops it any time.
- **Reading many notes.** Listing a folder and reading keywords takes about 0.13 s per note (about 80 s
  for 600 notes; a few large notes take several seconds each). Keywords, titles and stars are read once per
  run and cached. Name the narrowest folder the task allows. `elements()` reads one page at a time and is not cached: across hundreds
  of notes, use keywords, titles and stars, and read elements only where needed.
- **The plan isn't visible to the script.** `sn.plan.*` only records; `note.keywords()` keeps returning
  what is in the file. Keep your own list if later decisions depend on earlier plans, as
  `std.renameKeywords` does (rename-keyword.js, standardize-keywords.js).
- **Returned data is read-only.** Keywords, titles and elements are frozen; copy them
  (`.map(k => ({...k}))`) to change fields.
- **Renames and removals must match.** The keyword must be on that page with exactly that text (case and
  spaces count). Otherwise the run fails and lists the keywords that are there.
- **One change per keyword.** Two changes to the same keyword on the same page are an error; a repeated
  add, or adding a keyword the page already has, is ignored.
- **Edited between Run and Apply.** If a note changes after the run (someone writes on it, or the keywords
  change), Apply is refused for safety: run the script again.
- **Rectangles only on the open note**, and keyword changes only in places the header names.
- **Protected notes.** Notes locked with a password are left out of `sn.notes()` (one log line names
  them) and never read or changed. A script can't reach them; a run on a protected open note doesn't start.
- **Output files** are written only if the run ends without an error. `a.js` and `a.js.txt` share one output
  folder, `Outputs/a/`.
- **Keywords** have at most 43 characters and no line breaks; `std.kw.fit` shortens text to fit.
- **No tricks around `sn`.** `Function`, `eval`, `globalThis`, `.constructor`, `.prototype`, `Reflect`,
  `__` names and writes to globals are refused before the run; built-ins are frozen. A variable you name
  `self` or `window` yourself is fine; the global of that name isn't.
- **No classes.** The Supernote's script engine refuses `class` (like async methods); SuperRunner says so
  with the line. Use functions that return plain objects.
- **`let` and `const` behave like `var`** on the Supernote: one variable per function, not per block or
  loop pass, and a `const` can be reassigned. SuperRunner warns (the script still runs) where that can
  change a result; write so that there are no warnings:
  - no function created inside a loop that uses the loop's variables and may run later: callbacks kept
    in an array, `.then(…)`, an `async` callback. A callback passed straight to `some`, `every`, `map`,
    `filter`, `find`, `findIndex`, `findLast`, `findLastIndex`, `forEach`, `reduce`, `reduceRight`,
    `flatMap` or `sort` is fine (it runs at once), unless it is `async`. For the rest, use a helper
    defined before the loop that takes the value as a parameter;
  - no name declared twice in one function (an inner `const page` under an outer `page`);
  - no assignment to a `const`, no use of a `let`/`const` before its line.
- **`await` every read and every async `std` call** (`std.find`, `std.ensureKeyword`, `std.ensureNoKeyword`,
  `std.renameKeywords`, `note.keywords()`, `file.text()`). A call without `await` may still be running when the
  script ends; SuperRunner then stops it, and what it would have planned is lost.
- **Settings (`@param`).** A folder setting's rights include its subfolders; a `deep` switch only narrows
  what the script itself reads (`sn.notes({folder, recursive: deep})`). `sn.params` is fixed for the run.
  Read a file with `await sn.params.f.text()` (at most 1 MB) and parse it with `std.parseLines` (a list),
  `std.parseMapping` (`a, b => X`) or `std.parseKeyValues` (`key: value`) - plain `.txt` the person can edit on
  the Supernote - or with `std.parseCsv` / `std.parseJson` for files made on a computer. Pass `{name: f.name}`
  so a bad line is reported with the file's name.
  `default:current-folder` is empty when SuperRunner was opened from a document; the person then picks.
