# Device test: I2 (output files, Results, "Add content elements")

For step I2 of `history/technical-design-0.2.md` (§5, as built §20). Tick each line.

## Prepare

1. `npm run check` passes; build, push, update the plugin.
2. Push the examples again (`frame-every-page.js` now says `// @change elements`; new `list-text-boxes.js`):
   `adb push examples\scripts\. /storage/emulated/0/EXPORT/SuperRunner/Scripts/`
3. A test note with a few text boxes on 2 or more pages.

## Checks

| # | Do | Expect | Scenario |
|---|---|---|---|
| 1 | Settings | The second right is called **Add content elements**; if you saved a policy in the I1 test, it still shows what you saved there | §2.3 |
| 2 | Run **List text boxes** | Last run opens on **Results**: one row per text box with its page and text, a header "text boxes N"; the head says "Wrote EXPORT/SuperRunner/Outputs/list-text-boxes/text-boxes.csv" | O1 |
| 3 | Open `EXPORT/SuperRunner/Outputs/list-text-boxes/text-boxes.csv` (file manager, or `adb pull`) | `page,text` and one line per text box | O1 |
| 4 | In Results, tap **Go to p. N** on a row of another page | The panel closes, the note shows that page | O4 |
| 5 | Run Frame every page | Works as before (Changes tab); the header now declares `// @change elements` | |
| 6 | Put a script with `sn.out.write("a.txt", "x");` on line 1 and `throw new Error("stop");` on line 2 into Scripts, run it | "Error on line 2 …", and "1 output file not written because the run failed"; no `Outputs/<that script>/a.txt` | O1 |
| 7 | A script with `sn.out.write("a.txt", "x", { folder: "shared" });` | "line 1: … folder "shared" isn't declared: add // @output folder:shared" | O3 |
| 8 | Log tab of run 2 | `result …` lines, a `count text boxes N` line, an `out Outputs/list-text-boxes/text-boxes.csv (… B)` line | |

## Help

| # | Do | Expect |
|---|---|---|
| 9 | On the Scripts tab, tap **?** | Help opens at "Scripts and runs", section "The Scripts tab"; topics on the left (Overview, Start here, Using SuperRunner, Writing scripts) |
| 10 | Tap a bold underlined link (e.g. "Settings") | That page opens; **‹ Back** returns to where you were |
| 11 | Page through a long page with ‹ › | No scrolling; nothing cut off at the bottom |
| 12 | Tap **?** again | Back to the Scripts tab |
| 13 | On Settings, tap **?** | Help opens at "Settings" |

## Also note

- Whether Go to on e-ink feels right (closing the panel), or whether staying in SuperRunner would be better.
- How the Results rows read with long text-box texts (two lines are shown).
