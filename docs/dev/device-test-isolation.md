# Device test: checked scripts (design-script-isolation.md, X1, X2, X5)

On the A5 X, with the release build. Covers the device questions of step X0 that a script can answer
(X0-1, X0-2, X0-3, X0-5, X0-6). X0-4 (native dialog for the policy) and X0-7 (`ses`) are separate.

## 1. Probes

Copy `docs/dev/escape-probes/*.js` to `EXPORT/SuperRunner/Scripts/`, open a test note, open SuperRunner.

| # | Check | Expected |
|---|---|---|
| 1 | Scripts tab, Probe 1 | "● error"; the right side says "Won't run: This script tries to get around SuperRunner's checks. line 4: Function can't be used in scripts: …"; Run disabled |
| 2 | The other probes before their first run | "new" instead of "never"; the right side has the "New script" line |
| 3 | Run Probe 2 | Stops at once: "This script tries to get around SuperRunner's checks. building code at run time isn't allowed", line 7; Log has `before`, no `caught`, no `after`; no Changes |
| 4 | Run Probe 3 | Same, line 6 |
| 5 | Run Probe 4 | Runs to the end; the Log tab has eight lines starting with `ok` (none with `FAIL`) and two starting with `info`; send the log file |
| 6 | Scripts tab after the runs | Probes 2–4 show their run time, not "new"; `EXPORT/SuperRunner/settings.json` has `seenScripts` |
| 7 | Edit Probe 4 (add a space), Reload | "new" again |
| 8 | Any run log | Header has `isolation: checked` |

| 9 | Run Probe 5 (`probe-5-let.js`) | Runs to the end; send the log. A `FAIL` on a `let` line means Hermes shares the loop variable (design §11) |
| 10 | Settings → **Check the script engine** → **Check** | "No problems found" or a count; send `EXPORT/SuperRunner/Logs/<date>_<time>_engine-check.log` |
| 11 | A script with `class A {}` | "● error", "line 1: classes aren't supported on the Supernote; use functions and plain objects instead" |
| 12 | Probe 6 (`probe-6-warnings.js`) in the Scripts tab | Right side: "4 warnings: …" and the first two (lines 7 and 11), "+ 2 more…"; Run enabled |
| 13 | Run Probe 6 | Runs; the Log starts with four `warn` lines (7, 11, 14, 16), then `start`; it logs `loop: 3,3,3 · page: 5 · limit: 2`, `before: undefined`, `done` (the Hermes behaviour the warnings describe) |
| 14 | Settings → Check the script engine | The five newer syntax checks (`**`, `??=`, `1_000`, named group, flag d) are `ok`; the four scoping lines say "behaves like var … SuperRunner warns (W1–W4)"; no `FAIL` |

If a run says "SuperRunner couldn't secure scripts on this device (…)", note the text in brackets: that is
the self-check (X0-5) and decides how to go on.

## 2. Everything else still works (X0-2)

The built-ins are frozen after the first run, for the rest of the process. Run the whole of
`device-test-0.2.md` again in one session, **after** running Probe 4 first, and also try:

- the Settings tab (policy editor, folder picker, time limit), Help with links and Back;
- Apply, Undo, Go to, Cancel during a long run;
- close SuperRunner, open it again from another note, run again.

Anything that worked before and fails now ("Cannot assign to read only property …", a red screen) is a
hardening problem: note the screen, the action and the app log.

## 3. First start

Clear the plugin's data (or install fresh): the first-start screen has the new paragraph "Scripts are
checked before they run, …".
