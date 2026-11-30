# Device test: 0.2.0 (I3–I7: reading across notes, keywords, Undo, std, standard folders, time limit)

For steps I3–I7 of `history/technical-design-0.2.md` (as built §22). Tick each line; note times and
anything that reads oddly.

## Prepare

1. `npm run check` passes; build, push, update the plugin (the Supernote's plugin list shows 0.2.0).
2. Push the examples, the spelling list and the endless loop:
   `adb push examples\scripts\. /storage/emulated/0/EXPORT/SuperRunner/Scripts/`
   `adb push examples\data\keyword-map.txt /storage/emulated/0/EXPORT/SuperRunner/Data/Examples/keyword-map.txt`
   `adb push docs\dev\test-scripts\endless-loop.js /storage/emulated/0/EXPORT/SuperRunner/Scripts/`
3. A **test folder** with copies of 3–5 notes: `Note/SR-Test/` with one subfolder `Note/SR-Test/Kunde A/`
   holding a note named like `2026-11-12 Kickoff.note`. Give the notes a few keywords, including variants
   (`gtd`, `GTD`, `Gtd `) and one `todo-old`.
4. The examples have settings: in **Run…** pick `Note/SR-Test` as their folder (it is the default when a
   note in that folder is open).
5. Settings → What scripts may do: Read **Note/SR-Test**; Change keywords **Note/SR-Test**;
   Delete keywords **Note/SR-Test** (confirm).

## Standard folders and settings

| # | Do | Expect | Scenario |
|---|---|---|---|
| 1 | Settings → Read → Edit → Folder | The picker starts at the list of roots (Note, Document, INBOX, EXPORT, SCREENSHOT, MyStyle - those that exist); **Use** is off there; Up goes back to the list | storage roots |
| 2 | Pick a folder in **Document**, save, then set Read back to Note/SR-Test | Saved and shown like a Note folder | storage roots |
| 3 | Settings → Time limit: tap **+** twice, **−** once | "Scripts stop after 6 minutes"; leave Settings and come back: still 6 | I7 |

## Reading across notes

| # | Do | Expect | Scenario |
|---|---|---|---|
| 4 | Run **Keyword index** | Results: section "Keywords", one row per keyword with count; section "Spelling variants" (`gtd`, `GTD`, `Gtd `); "N keywords in M notes"; head while running "note X of Y read"; `Outputs/keyword-index/keywords.csv` | M1, M3 |
| 5 | Same with Read = **All notes** and the folder line `Note` (or a script reading `Note` recursively), all ~626 notes | Note the time in the `end` line (`reading …` part) and whether the screen stays responsive. Expect roughly 0.1 s per note | M timing |
| 6 | Run **Find pages** with a keyword of your test notes, then with a date range, then with no filter | Rows "note · p. N · keywords"; tapping a row opens that note at the page; no filter: "Give at least one filter…" | M4, S-L1 |
| 7 | A script `// @read folder:Note/SR-Test` with `await sn.notes({ folder: "Note" });` | "this script may not read Note (add // @read folder:Note …)" | M2 |

## Keyword changes, confirm, Undo

| # | Do | Expect | Scenario |
|---|---|---|---|
| 8 | Run **Standardize keywords (spelling list)** with **Change** on (the list maps `gtd` to `GTD`) | Changes grouped by note; each note row has a checkbox and "x of y"; details show Before/After, Why, the script line | K2 |
| 9 | Uncheck one note, Apply | Only the checked notes change; log "… (Note.note p. N skipped by you)"; the undo journal path is shown | K6 |
| 10 | Open a changed note **that was closed** during Apply | The keywords are renamed (keyword list / search) | K2 |
| 11 | Back in SuperRunner, tap **Undo**, then Apply | A new plan with the reverse changes; after Apply the keywords are as before | K8 |
| 12 | Open the **open note**'s keyword list after a rename in it, then save the note (switch page or close it) and reopen | The new keywords are kept after saving (I0 showed them without reload; check they survive a save) | K open note |
| 13 | Run **Remove keywords** on a note with `todo-old`, prefix `todo-` | Apply shows "Remove 1 keyword in 1 note: …" with **Remove and apply** / **Cancel**; Cancel keeps the plan; Remove and apply removes it | K4 |
| 14 | Run Standardize again, then before Apply add a keyword by hand to a note in the plan, then Apply | Refused: "… changed since the plan was made. Run the script again."; nothing changed | K5 |
| 15 | Run **Keywords from folder and file name** | Proposes "Kunde A" and "2026-11-12" on page 1 of the Kickoff note; Apply adds them | K, examples |
| 16 | `EXPORT/SuperRunner/Undo/` | One `.json` per keyword apply (and `undo-…` for the Undo); readable | journal |

## Libraries

| # | Do | Expect | Scenario |
|---|---|---|---|
| 17 | Run **Rename a keyword** `gtd` → `GTD` | Same proposals as #8; details show "Via std line N" and the script line; log has `uses: std 0.2.0 (bundled, sha256 …)` | S-L5 |
| 18 | A script with `// @use nope` | Scripts tab: "● error … doesn't have (it has: std)"; Run refuses before anything runs | S-L3 |
| 19 | A script `// @use std` + `const std = sn.use("std"); await std.find({});` | "Error in std, line …, called from line 2: … 'folder' must be text …" | S-L6 |
| 20 | **Endless loop** (from `docs/dev/test-scripts`) with the time limit at 1 minute | Stopped after about 1 minute; set it back to 5 afterwards | I7 |

## Help and skill

| # | Do | Expect |
|---|---|---|
| 21 | **?** → Scripts and runs | Sections "Reviewing and applying" (removals, note checkboxes) and "Undo" |
| 22 | **?** → Settings | Time limit with − / +, the standard folders |
| 23 | On the PC: `node skills/superrunner-scripting/scripts/validate.js examples/scripts/*.js` | Every script "ok" |
| 24 | Optional: give `skills/superrunner-scripting.md` to an AI and ask for "a script that lists all pages with a five-star in Note/SR-Test" | A read-only script with `// @read folder:Note/SR-Test`, pages from 1, that validates and runs |

## Script settings (`@param`, design-script-parameters.md)

Uses the examples from Prepare and `Data/Examples/keyword-map.txt`. Policy: read, change and delete keywords
in `Note/SR-Test` (or the test folder used above). Open a note in that folder.

| # | Do | Expect | Scenario |
|---|---|---|---|
| 25 | Scripts tab: select **Standardize keywords (spelling list)** | Caption "4 settings to fill in"; "This script reads the folder you pick, the file you pick; changes and deletes keywords in the folder you pick"; long lines wrap, none cut off; button **Run…** | PA3, PA13 |
| 26 | **Run…** | Own panel with ‹ Back; "Defaults"; Notes to scan = the open note's folder ("folder of the open note"), tagged READ RIGHTS + CHANGE RIGHTS; Spelling list = `Data/Examples/keyword-map.txt`; Run on | PA8, PA17 |
| 27 | Tap Spelling list | The column turns into a file picker in Data, showing only .txt files; **Examples** opens; keyword-map.txt is marked "current value"; the box says "✓ Within what SuperRunner's Settings allow" | PA18 |
| 28 | Tap Notes to scan, then **‹ Up** to `Note`, open a folder outside the policy | "Choose …" disabled, the reason shown below the list | PA4 |
| 29 | **Find pages** → Run…: copy some text elsewhere, tap a keyword field, **Paste** | The All · Copy · Cut · Paste strip shows while the field has focus; Paste inserts at the cursor | PA14 |
| 30 | Standardize: **Run** (Change off) | Results list the variants (`gtd → GTD`); no changes; log has `params:`, `declared: … (param source)` and "3 spellings from keyword-map.txt" | PA11 |
| 31 | Last run → **Run again** | Opens the settings again, filled "From your last run · <time>" | PA-R6 |
| 32 | Change on → Run → Apply | Keywords renamed in the folder; Undo works as in #13 | PA2 |
| 33 | **Reset to defaults** | Values back to the header's defaults, picker back at the open note's folder | PA17 |
| 34 | Edit the script on the PC (add a comment line), Reload is NOT tapped, Run in the open form | "The script changed since you filled in its settings. Check them and run again." | §12.4 |
| 35 | Narrow the policy so the test folder isn't allowed, Run… | The folder field shows "Not allowed: …"; Run off; no run starts | PA6 |
| 36 | **Find pages**: "Date keyword in the last … days" | Number field with − / + in steps of 7; with 30, the pages with a date keyword of the last 30 days | PA10 |
| 37 | **Copy keywords from another note**: pick a note in the test folder (note picker shows only .note files), page 1 | Proposes the keywords the open note's page 1 doesn't have; picking the open note itself → "Pick another note than the open one." | PA10 |
| 38 | Add a line `gtd => Getting` to `Data/Examples/keyword-map.txt` (on the PC), run Standardize | Stops: "parseMapping: keyword-map.txt, line …: "gtd" already maps to "GTD""; push the original list back afterwards | P-R2 |

## Also note

- Times: #5 (626 notes), and any Apply over many notes.
- Whether the note-grouped Changes list reads well with many notes.
- Leftovers from I0: the 194 MB backup of `spike-i2` can be deleted; the spike plugin can be uninstalled.
