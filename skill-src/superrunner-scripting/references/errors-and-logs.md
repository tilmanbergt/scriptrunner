# Errors and the run log

## Where they show

- **Scripts tab:** "● error: …" next to a script that can't start (syntax, a broken header line, an unknown
  library). Nothing ran.
- **Last run → Log:** the run log, also saved as `EXPORT/SuperRunner/Logs/<date>_<time>_<script>.log`.
- **Last run → Results:** rows from `sn.report.add`, sections and counts.

## Messages and what to do

| Message | Meaning | Fix |
|---|---|---|
| `This script needs more than SuperRunner allows: changes keywords in Note/Work, but SuperRunner allows no keyword changes.` | The header declares more than Settings → What scripts may do allows | Ask the person to allow it in Settings, or narrow the header |
| `This script tries to get around SuperRunner's checks. line 5: Function can't be used in scripts: …` (also `.constructor`, `globalThis`, `require`, `__…`, `Reflect`) | The script uses something that would get around `sn`; it doesn't run | Rewrite with `sn` and plain JavaScript; there is no way around it |
| `line 21: classes aren't supported on the Supernote; use functions and plain objects instead` | `class` syntax; the device's engine can't compile it | Use functions that return plain objects |
| `warn line 12: this function uses note, which all passes of the loop on line 9 share on the Supernote. …` (also: `… is declared again here …`, `… is a const; …`, `… is used before it is declared …`) | A warning, not an error: the script runs, but `let`/`const` act like `var` on the device | Rewrite as pitfalls.md says until there are no warnings |
| `line 4: Promise = …: scripts can't change globals; declare your own variable with let or const` | Assigning to a global the script didn't declare | Declare the variable with `let`/`const` |
| `line 3: @add: write // @change …` | A header word from an old draft | Use the grammar in header-and-rights.md |
| `line 4: @param: "choice" isn't a parameter type: use text, number, bool, folder, note, file` | A `@param` line SuperRunner can't use (also: label not in quotes, an option the type doesn't have) | Fix the line it names; see header-and-rights.md |
| `line 2: @read: param:folder names no // @param line` | A `param:` place without its setting | Add the `@param` line or fix the name |
| `"Notes to scan": Not allowed: reads Note/Home, but SuperRunner allows reading only in Note/Work.` | The value picked for a setting is outside Settings → What scripts may do | Pick something allowed, or ask the person to allow it |
| `The script changed since you filled in its settings. Check them and run again.` | The script file changed between Run… and Run | Run… again |
| `text: EXPORT/x.csv isn't a file this script may read` | `file.text()` on a file setting not named in `@read` | Add `param:<name>` to `@read` |
| `parseCsv: line 3 of the CSV: a quote "…" isn't closed` | A broken data file | Fix the file in EXPORT/SuperRunner/Data |
| `Error on line 12: ScriptCallError: sn.notes: this script may not read Note/Home (add // @read folder:Note/Home to its header)` | The script read outside its declared places | Add the line it names, or read a declared folder |
| `… page 0 doesn't exist: pages are 1 to 3` | A 0-based page | Count pages from 1 |
| `line 7: sn.plan.renameKeyword: there is no keyword "gtd " on p. 2 of Note/Work/Plan.note (keywords there: "GTD", "Projekt-X")` | Rename/remove of a keyword that isn't there exactly | Use the exact text from `note.keywords()` |
| `… is already planned to change (line 5)` | Two changes to one keyword | Plan one change per keyword |
| `… is 44 characters; keywords have at most 43` | Keyword too long | Shorten (std `kw.fit`) |
| `Error in std, line 14, called from line 3: TypeError: find: 'folder' must be text …` | A wrong argument to a std function | Fix the call on the script line it names |
| `The script uses the library "x", which SuperRunner doesn't have (it has: std).` | Unknown `@use` | Use std, or write the code in the script |
| `The script took too long and was stopped.` | Over the time limit | Fewer elements() reads, less looping; or raise Settings → Time limit |
| `info sn.notes: 2 protected notes left out (encrypted; …)` | Notes locked with a password were skipped | Nothing; tell the person those notes weren't included |
| `This note is protected (encrypted): …` | The open note is locked with a password | Run on another note |
| `TypeError: Cannot assign to read only property …` | Changing data `sn` returned | Copy it first |
| `SuperRunner's settings changed since the plan was made: …` (at Apply) | The policy was narrowed after Run | Allow it again, or run again |
| `… changed since the plan was made. Run the script again.` (at Apply) | The note was edited after Run | Run the script again |

## The run log

A run log looks roughly like this:

```
start Meeting.note · page 1 of 3
policy: sha256 3f2a…  read current · change elements current · delete none · output own
params: source=Note/Work · deep=true · mapping=EXPORT/SuperRunner/Data/map.csv
declared: read folder:Note/Work (param source), file:EXPORT/SuperRunner/Data/map.csv (param mapping, Data) · change keywords folder:Note/Work (param source)
uses: std 0.1.0 (bundled, sha256 77ab…)
isolation: checked
log 12 pages found
plan 4 changes proposed in 2 notes (1 removal)
end 1.2 s (script 0.1 s, reading 1.1 s) · 31 notes read
apply 4 of 4 in 2 notes
```

`policy:` is what Settings allowed, `declared:` what the header asked for, `isolation: checked` that the
script ran with SuperRunner's checks. With **Settings → Trace every sn
call** on, each call appears as a `trace` line with its script line, arguments, result and time - the best
tool for finding out what a script did.
