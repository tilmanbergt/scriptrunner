# Device test: S5–S7 (review, Apply, time budget, progress, tracing)

For the build of steps S5–S7 (design `history/technical-design-mvp.md` §3.7, §3.8, §14). Scenario
numbers (S5, S7, …) are the design's test scenarios in §5. Tick each line; note anything odd with
the time, so it can be found in the log.

## Prepare

1. `npm run check` passes.
2. `.\buildPlugin.ps1`, push `build\outputs\superrunner.snplg` to `MyStyle/`, update the plugin.
3. `adb push examples\scripts\. /storage/emulated/0/EXPORT/SuperRunner/Scripts/`
4. The 3-page test note from S1–S4, open on **page 2**.

## Review and Apply

| # | Do | Expect | Scenario |
|---|---|---|---|
| 1 | Run Frame every page | Changes tab: 3 rows with filled checkboxes; details panel shows change 1 (page 1, x 20, y 20, 100 × 100 px, line 3); "3 of 3 selected"; **Apply 3 changes** | S5 |
| 2 | Tap row p. 3 (not its checkbox) | Details panel switches to change 3; checkboxes unchanged | |
| 3 | Tap the checkbox of p. 2 | It empties, the row is struck through, "2 of 3 selected", **Apply 2 changes** | S5 |
| 4 | Select none, then Select all | Apply disabled at 0; all checked again; uncheck p. 2 again | |
| 5 | Tap Apply 2 changes | Applied: ✓ p. 1, – p. 2, ✓ p. 3; "Applied 2 · skipped 1"; log has "apply 2 of 3 (p. 2 skipped by you)" and two ✓ lines | S5, S18 |
| 6 | Tap Go to p. 1 | The panel closes, the note is on page 1 with a rectangle at the top left | |
| 7 | Turn to page 3 | Rectangle there too (**page 3 was not on screen when applied**: open point 3). Page 2: none | |
| 8 | Close and reopen the note; reopen SuperRunner | Rectangles still on p. 1 and 3; Last run shows the applied result, no "●" | |

## Refusals

| # | Do | Expect | Scenario |
|---|---|---|---|
| 9 | Run Frame every page; open another note; reopen SuperRunner, Apply | "Open Meeting.note to apply these changes." Plan still there | S8 |
| 10 | Back to the test note; write a stroke on page 1; SuperRunner → Apply | "… changed since the plan was made (page 1 has N elements now, M before). Run the script again." Plan gone | S7 |
| 11 | Run Frame every page; close SuperRunner, **only** let the note save (turn a page, wait); reopen, Apply | **Applied** (a save without a content change doesn't refuse): open point 4 | S7b |
| 12 | Run Frame every page, uncheck p. 2, write a stroke on p. 2, Apply | Applied (p. 2 isn't written, so it isn't compared) | |
| 13 | Run Frame every page; Settings → Plugins → SuperRunner: revoke writing; Apply | Host dialog asks; refuse → "Writing isn't allowed …", plan kept; allow → applied | S6 |

## Time and progress

| # | Do | Expect | Scenario |
|---|---|---|---|
| 14 | On a long note (100+ pages), run Count text boxes | Head shows "Running… 0:0x · page N of M read · N pages so far", updating about every second; end line splits "script … s, reading … s" | |
| 15 | Run Endless loop; watch the head | Time counts up; Cancel ends within a second | S11 |
| 16 | Run Endless loop and wait 5 minutes (optional, long) | "The script took too long and was stopped." at about 5:00 | S11 |

## Tracing

| # | Do | Expect |
|---|---|---|
| 17 | Settings tab: switch "Trace every sn call" on | Shows On; `EXPORT/SuperRunner/settings.json` contains `"traceSnCalls": true` |
| 18 | Run Count text boxes | Start line ends "· tracing sn calls"; one `trace line 2 sn.note() → …` and one `trace line 4 sn.elements(p, {type: "textbox"}) → N elements · X ms` per page, in grey |
| 19 | Run Frame every page | One trace line per `sn.plan.addRect(…) → change N` |
| 20 | Close and reopen SuperRunner (or restart the device) | Setting still On; switch it Off; next run has no trace lines |
| 21 | Is the "line N" in trace lines right? | Lines match the script file; if off by a fixed number, note it (engine offset) |

## Also note

- How long Apply took for 3 pages, and for Frame every page on the long note (log times).
- Anything that looked stale on screen until you touched it (progress head, Applied list).
