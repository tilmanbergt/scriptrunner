# Device test: I1 (rights, runner policy, pages from 1)

For step I1 of `history/technical-design-0.2.md` (§14, as built §18). Scenario numbers P1–P13 are in
`history/design-runner-policy.md` §9, G1 in the 0.2 design §12. Tick each line; note anything odd
with the time, so it can be found in the log.

## Prepare

1. `npm run check` passes.
2. `.\buildPlugin.ps1`, push `build\outputs\superrunner.snplg` to `MyStyle/`, update the plugin.
3. Push the examples again: they count pages from 1 now, and `frame-every-page.js` declares `// @change elements`.
   `adb push examples\scripts\. /storage/emulated/0/EXPORT/SuperRunner/Scripts/`
4. A test note with 3–4 pages in a folder you know (e.g. `Note/2 Areas/Supernote Plugins/Superrunner Test.note`),
   and a second note in **another** folder.

## Checks

| # | Do | Expect | Scenario |
|---|---|---|---|
| 1 | Settings tab | "What scripts may do": Read = the current note · Add content elements = the current note · Change keywords = nowhere · Delete keywords = nowhere · Write files = its own folder, Off | P-R6 |
| 2 | Scripts → Count text boxes → Run | Right count; Last run log ends normally. With trace on: `sn.elements(1, …)` … `sn.elements(4, …)` | G1 |
| 3 | Run Frame every page, look at Changes | Rows p. 1 … p. 4; details "From line 7"; Apply works as in 0.1 | G1 |
| 4 | Scripts → Read every note | Row says "● too much", "needs more than allowed: reads all notes"; detail: "Won't run: …" with **Settings**; Run disabled | P2 |
| 5 | Tap **Settings** there | Settings tab opens | |
| 6 | Read → Edit → tick **All notes** → Save | Read = the current note, all notes | |
| 7 | Scripts → Read every note → Run | Runs; log line "this line only appears …"; the log file's header has `policy: sha256 …  read current, all · …` and `declared: read all · …` | P13 |
| 8 | Read → Edit → untick All notes and **the current note** → Add folder → browse to the test note's folder → **Use …** → Save | Read = that folder only. Folder browsing pages, no scrolling | |
| 9 | With the test note open: Scripts → Frame every page | Runs (the current note is inside the allowed folder) | P4 |
| 10 | Open the note in the other folder, open SuperRunner → Scripts (tap Reload if "Runs on" still shows the old note) | Frame every page and Count text boxes: "● too much", "…only in <folder>, and that note isn't in it" | P4 |
| 11 | Back to the test note. Delete keywords → Edit → tick the current note → Save | A confirmation: "Scripts will be allowed to delete keywords in the current note…" → **Allow and save** | §6 |
| 12 | Run Frame every page (plan waits). Settings → Add content elements → Edit → untick everything → Save. Last run → Apply | "SuperRunner's settings changed since the plan was made: …" with **Settings**; nothing applied, plan still there | P9 |
| 13 | Give the right back: Settings → Add content elements → Edit → tick **The current note** → Save. Then Last run → Apply | Applied (the plan refused in 12) | P9 |
| 14 | Close SuperRunner, restart the Supernote, open SuperRunner → Settings | The policy as you left it (Read = folder, Delete keywords = current note) | §6 |
| 15 | Plugin update: in `PluginConfig.json` set `"versionCode": "3"`, build, push, update the plugin. Settings | Still the policy as you left it (stored outside the plugin's bundle folder, D7) | D7 |
| 16 | Restore: Read = the current note, Delete keywords = nowhere, Save | | |

## Also note

- Anything that looked stale until touched (Settings after Save, the Scripts list after changing the policy).
- Whether typing-free folder picking is enough, or whether typing a path would help.
