# Device test: S1–S4

For the build of steps S1–S4 (design `history/technical-design-mvp.md` §7, §13). Scenario numbers
(S1, S3, …) are the design's test scenarios in §5. Tick each line; note anything odd with the time,
so it can be found in the log.

## Prepare

1. `npm run check` passes.
2. `.\buildPlugin.ps1` shows "APK build succeeded" and sets `nativeCodePackage`.
3. `adb push build\outputs\superrunner.snplg /storage/emulated/0/MyStyle/`, then on the Supernote:
   Settings → Plugins → Add plugin → superrunner.
4. `adb push examples\scripts\. /storage/emulated/0/EXPORT/SuperRunner/Scripts/`
5. A test note with 3 pages, a few text boxes on page 1 and 3, some handwriting. Open it.

## Checks

| # | Do | Expect | Scenario |
|---|---|---|---|
| 1 | Open SuperRunner from the sidebar (first time) | First-start text, Allow; two host dialogs; then the Scripts tab | §3.4.1 |
| 2 | Look at Scripts | count-text-boxes, endless-loop, frame-every-page (+ hello.js from the spike); names from `@name`; "Runs on" = your test note | S2 of §7 |
| 3 | Select Count text boxes, tap Run | Last run: log with start, "N text boxes in 3 pages", "no changes proposed", end; badge "Read only" | S3 |
| 4 | Check `EXPORT/SuperRunner/Logs` in the file manager (or `adb shell ls`) | One `<date>_<time>_count-text-boxes.log` with the same lines and a header | S3 |
| 5 | Run Frame every page | Changes tab with 3 rows (p. 1–3, 20,20 100×100, line 3); "Nothing changed yet"; Discard | S4 |
| 6 | Close SuperRunner, look at the note | **No** rectangles on any page | S4, S17 |
| 7 | Reopen SuperRunner | Last run still shows the plan; "Last run ●" | |
| 8 | Discard | Plan gone; log line "plan discarded, nothing changed" | |
| 9 | Run Endless loop, watch the log | "spinning…" appears within a second or two; the screen still reacts | S11 |
| 10 | Tap Cancel | Ends within a second: "The script was cancelled." | S11 |
| 11 | Run Endless loop again and wait 2 minutes | "The script took too long and was stopped." | S11 |
| 12 | Put a script with an error into Scripts (e.g. `sn.log(1);` on line 1, `const = ;` on line 2), Reload | Its row shows "● error" and "line 2: …"; Run is disabled | S19 |
| 13 | A script that throws on line 4 (`throw new Error("x")`) | "Error on line 4: Error: x" | S10 |
| 14 | Open a PDF, open SuperRunner | No SuperRunner button in DOC (registered for NOTE only); fine | S14 |
| 15 | Settings → Plugins → SuperRunner: revoke reading, open SuperRunner, tap Run | "Reading isn't allowed…" with Allow; no log file written | S1 |

## Also note

- Times: how long Count text boxes took on a long note (the log's end line).
- Anything that looked stale on screen until you touched it (e-ink refresh).
- Whether the note's file date changes just by running a script (`adb shell stat` on the .note
  before and after step 3). This decides open point 4 (fingerprint) before Apply is built in S5.
