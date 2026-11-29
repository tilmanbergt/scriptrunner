# Technical design: SuperRunner MVP (script runner with plan, review and apply)

Status: v7 (2026-11-29): S0 done (§10–§12), S1–S4 built and passed on the device (§13), S5–S7 built (§14, device test pending); 5-minute script-time budget with the clock paused for reads, progress, sn-call tracing (§3.7); content fingerprint (§3.4.3); apply writes through the open note (`insertPageElements`, §3.8); loop guard §3.7; FILE:WRITE at Run only for the log (§3.4.5). New project, parallel to Kept GTD (`AndroidStudioProjects/gtdpara`), in
`AndroidStudioProjects/superrunner`. Screens: https://claude.ai/artifact/4omXpkc7J6xN4nS1uTmFmf.
Concept and post-MVP permission model: claude.ai project "Supernote Script Runner Plugin",
`claude/script-runner-mvp-and-permissions.md`.

## 1. Requirements as decided

**R1 Scripts.** Plain JavaScript files in `EXPORT/SuperRunner/Scripts/`. A script sees only the
`sn` object; it never imports the SDK. Header comments carry metadata (`// @name`, `// @desc`).

**R2 Plan, review, apply.** A script never writes. Its write calls record changes into a plan. The
user reviews the plan (one row per change, checkbox, details panel) and taps Apply. Apply runs
the plan, not the script.

**R3 MVP scope, deliberately small.**
- Current note only: the note open when Run was tapped. Scripts get no paths.
- Add only: one change kind, `addRect`. No modify, no delete, no output files.
- One plan at a time, in memory.
- `sn` has four functions: `note()`, `elements(page, {type})`, `log(...)`, `plan.addRect(page, rect)`.

**R4 Logs.** Every run writes a log file to `EXPORT/SuperRunner/Logs/`, named
`YYYY-MM-DD_HHMM_<script>.log`. Plan, apply and result of one run go into the same file.

**R5 Permissions are secured at two moments** (this design's main subject, §3.4):
- **Run**: before the script starts, the host's FILE:READ grant, the script's read scope, and the
  host's FILE:WRITE grant **for the run log only**. During the run, writing is possible only into
  SuperRunner's own places: `EXPORT/SuperRunner/` and the plugin's private folder. Notes, documents
  and every other file can't be written, changed or deleted while a script runs (§3.4.5).
- **Apply (write, later delete)**: before the first change, the host's FILE:WRITE grant (FILE:DELETE
  only once delete changes exist, only after a confirmation naming what is deleted), a re-check of
  every change against the script's write scope, and a check that the note hasn't changed since the
  plan was made. Only the apply engine can write to a note, and only with a ticket gate W issues.

**R6 Look and feel** of Kept GTD: black tab bar, black only as fill or border, grey captions,
pill buttons with one black main action, count tabs (`Changes 8 · Log 2`).

**Not in the MVP:** script-declared rights (`@read`/`@add`/…, §8), other notes and folders,
modify/delete/output changes, saved plans, undo and backups, parameters, lasso trigger,
a progress bar, script subfolders, sandboxed interpreter for third-party scripts.

## 2. What Kept GTD already has (reused, not shared)

SuperRunner copies these from Kept GTD (base: gtdpara 0.25.1). Each copied file starts with
`Adapted from Kept GTD src/<path>` so later fixes can be carried over by hand. No shared package:
two repositories, one maintainer, and the copies stay small.

| Kept GTD | What it gives | SuperRunner |
|---|---|---|
| `supernote/pluginPermissions.ts` | `ensurePluginPermission` with 8 s `hasPermission` bound, 120 s dialog bound, one open request per permission, session grant cache, `forgetPermissionGrants` on a failed native call, `hasPluginPermission` (never prompts), `ensureFileDeletePermission(description)` only after a confirmation | Copied as is; texts and the INTERNET part removed. |
| `supernote/hostCall.ts` (`callHost`) | One shape for every SDK call: permission check → start line → call under timeout → failed/done line | Copied, `recordDebugLogEntry` dropped; log lines go into the run log (§3.6). |
| `supernote/noteFileApi.ts` | `getElements`, `insertElements`, `createElement`, `getNoteTotalPageNum` through `callHost` | `getElements`, `createElement`, `getNoteTotalPageNum`; writes go through a new `insertPageElements` wrapper (§3.8). |
| `GtdParaFileModule.kt` | Native file access: atomic `writeTextFile`, `appendTextFile(maxBytes)`, `statFiles`, delete functions that refuse anything outside Kept's own names (`deleteKeptTree`, `deleteKeptFile`) | New, smaller module `SuperRunnerFile` built on the same pattern: **root-locked**, §3.5. |
| `supernote/devicePaths.ts` | `INTERNAL_STORAGE`, `EXPORT/kept-gtd`, `displayPath` | `SUPERRUNNER_ROOT = /storage/emulated/0/EXPORT/SuperRunner`. |
| `supernote/hostContext.ts` | Launch file and current page | Current note path at Run. |
| `ui/theme.ts`, `ui/PillButton.tsx`, `ui/CountTabs.tsx`, TabBar look | Tokens and components | Copied; TabBar reduced to Scripts / Last run / ? / ✕. |
| `ui/pagination.ts` (`usePagedByHeight`), `ui/PagedSection.tsx` | No list scrolls: a fixed-height box filled greedily by each row's real height, `‹`/`›` arrows only when needed, `+N` hidden count, page kept across reloads, `resetKey`/`jumpTo` | Copied; every list in SuperRunner uses it (§3.9). |
| `ui/FileBrowserPane.tsx` | Paged folder browser with roots, drill-down and `locating` | Reference for the script list once subfolders arrive; the MVP lists one folder with `PagedSection`. |
| `utils/log.ts`, `utils/logSink.ts` | Ring buffer and file sink | App log as in Kept; the run log is separate (§3.6). |
| `docs/dev/supernote-host-facts.md` §4 | Bridge can hang; dialog shows the host's own text, so say why before asking; button event can arrive again after a dialog closes | Same handling (§3.4.1). |
| `PluginRuntimeGuard.kt`, `buildPlugin.ps1`, release scripts | Build and identity guards | Copied with SuperRunner's identity. |

Host facts that matter here: the device folder is `EXPORT` in capitals (host facts §7); coordinates
are page pixels from `getPageSize`, 1404 × 1872 on the A5 X (§3); `PluginFileAPI` file-level writes
need `saveCurrentNote()` first.

## 3. Design

### 3.1 Project setup

```
AndroidStudioProjects/superrunner/
  PluginConfig.json      name "SuperRunner", pluginKey "superrunner", uses-permissions FILE:READ, FILE:WRITE
  app.json, index.js     registered as "superrunner" (must equal pluginKey, host facts §8)
  App.tsx                shell: mode 'list' | 'running' | 'review' | 'result'
  android/.../superrunner/SuperRunnerFileModule.kt, SuperRunnerFilePackage.kt, PluginRuntimeGuard.kt
  src/domain/            pure: header parsing, scope rules, plan model, log formatting, fingerprint compare
  src/runner/            script loading, execution context, the sn object, plan recorder, apply engine
  src/supernote/         permissions, host calls, note API, native file binding, device paths
  src/ui/                theme, PillButton, CountTabs, TabBar, ChangeRow, DetailsPanel, LogList
  src/screens/           ScriptsScreen, LastRunScreen (log or review), AppliedScreen
  __tests__/, __tests__/scenarios/
  docs/dev/              design-overview.md (living), history/ (this file), supernote-host-facts.md (pointer to Kept's)
  CLAUDE.md, DEVELOPMENT-POLICY.md   same rules as Kept GTD (domain stays pure, ≤ 1,000 lines per file, designs before code)
```

Scaffold: `npx @react-native-community/cli init superrunner --template @supernote-plugin/sn-plugin-template --version 0.79.2`,
`sn-plugin-lib` pinned to Kept's version. Android package `eu.embodyagile.superrunner`. No INTERNET
permission is declared: SuperRunner never connects anywhere, so a script can't either.

### 3.2 Device folders

```
EXPORT/SuperRunner/
  Scripts/   *.js, read only by SuperRunner, written by the user (USB, sync, PC)
  Logs/      one file per run, written by SuperRunner
  Backups/   later
  Outputs/   later
```

Created on first start (`ensureFolders`, native) once FILE:WRITE is granted; the Scripts list
shows "No scripts yet: put .js files into EXPORT/SuperRunner/Scripts" when empty.

### 3.3 Run lifecycle

```
Scripts list ──Run──► [gate R] ──► execute script ──► plan + log ──► Last run (review)
                                                                       │
                                                         Apply ──► [gate W] ──► apply engine ──► Applied
                                                         Discard ──► plan dropped, log line written
```

1. **Bind.** `hostContext` gives the current note path. Not a `.note` (opened from a PDF) →
   "SuperRunner works on notes. Open a note and start it from there." The path is fixed into the
   run as `boundNote`; nothing later reads the current note again.
2. **Gate R** (§3.4.2). Refused → the run doesn't start; the reason is shown and logged.
3. **Save and fingerprint.** `PluginNoteAPI.saveCurrentNote()`, then `fingerprint = {path, mtimeMs,
   size, pageCount}` (`statFiles` + `getNoteTotalPageNum`).
4. **Load.** `SuperRunnerFile.readScript(name)` (native, Scripts folder only, ≤ 256 KB, `.js` only).
5. **Execute** (§3.7) with `sn` bound to `boundNote`, a fresh `PlanRecorder` and the run log.
   Time limit 120 s; an exceeded limit or a thrown error ends the run, keeps the log, drops the plan.
6. **Result.** Empty plan → Last run shows the log ("no changes proposed"). Otherwise → review.
7. **Apply** (§3.4.3) or **Discard**.

### 3.4 Permissions: four layers, two gates

| Layer | What it guards | Where it is enforced |
|---|---|---|
| L1 Host grants | Whether SuperRunner may read/write/delete files at all (`plugin.permission.FILE:*`) | `supernote/pluginPermissions.ts`, at the gates and again in `callHost` before every SDK call |
| L2 Script scope | What this run may read and change. MVP: one fixed scope `{read: boundNote, add: boundNote, modify: none, delete: none, output: none}` | `runner/scopeGuard.ts`: every `sn` read, every recorded change, and again in the apply engine |
| L3 Native root lock | Which files SuperRunner's own native code can touch at all | `SuperRunnerFileModule.kt`: takes names, not paths (§3.5) |
| L4 Phase lock | That a note can only be written while applying, never while a script runs | `supernote/writeLock.ts` (phase + tickets), checked in `supernote/noteFileApi.ts` (§3.4.5) |

L2 is built as a real object now, even with one scope, so §8's header rights only add a parser.

The host's FILE:WRITE grant is one switch for the whole plugin: it can't tell a log write from a note
write. That is why the split between "write for the log" and "write to notes" is SuperRunner's own
job (L3 and L4), and why Run may ask for FILE:WRITE without giving the script any write power.

#### 3.4.1 First start

Like Kept's setup assistant: one screen says what SuperRunner reads and writes, in its own words,
before the host's dialog (whose text SuperRunner can't set, host facts §4):

> SuperRunner reads the scripts in EXPORT/SuperRunner/Scripts and the note you run a script on.
> While a script runs, it writes only its log, to EXPORT/SuperRunner/Logs. It changes a note only
> when you tap Apply, and only the changes you kept checked.

One button, **Allow**, asks FILE:READ, then FILE:WRITE. Both can be refused; SuperRunner still opens
(§3.4.4). A sidebar button event arriving while this screen is open returns to it (host facts §4).

#### 3.4.2 Gate R (Run)

In order, each failure stops the run with its own sentence:

1. `ensureFileReadPermission()` → false: "Reading isn't allowed. Allow it in Settings → Plugins →
   SuperRunner, then run again."
2. `boundNote` exists and is a `.note` (`statFiles`).
3. The script file is in `Scripts/` (guaranteed by L3, checked again by name pattern).
4. `ensureFileWritePermission()` → false: the run still starts (reading is enough to run), but the
   log stays in memory and Last run says "Log not saved: writing isn't allowed". Apply asks again.
   The grant is used only through `SuperRunnerFile` (L3) while the run lasts (§3.4.5).
5. `scopeGuard = resolveScope(MVP_SCOPE, boundNote)`: fixed paths, no wildcards left.
6. `phase.enter('running')` (§3.4.5).

During the run every `sn` read calls `scopeGuard.assertRead(path, page)`. In the MVP there is no
path argument, so this checks the page range; once §8 adds paths, a read outside the scope throws
`ScopeError("reads <path>, which this script may not read")`, the run ends, the log names it.

#### 3.4.3 Gate W (Apply)

1. Only the checked changes go on. Each is re-checked: `scopeGuard.assertChange(change)`. A change
   outside the scope can't be applied: it is listed under "Outside this script's rights", unchecked
   and disabled (MVP: can't happen, the recorder already refuses it; the check is defence in depth).
2. `ensureFileWritePermission()` → false: nothing is applied, "Writing isn't allowed …", the plan stays.
3. Delete changes (not in the MVP): a confirmation naming them ("Delete 3 elements on pages 2, 5
   and 7 of Meeting.note? This can't be undone.") and only then `ensureFileDeletePermission(that
   text)`. Refused → no change at all is applied, not even the adds.
4. The bound note must be the note open now (`getCurrentFilePath`), because apply writes through
   the open note (§3.8). Another note open → "Open Meeting.note to apply these changes." Nothing
   applied, the plan stays.
5. `saveCurrentNote()`, then the fingerprint again, for the pages about to be written. The
   fingerprint is the page count plus the number of elements on each page the plan changes (taken
   when the plan is made). File date and size are logged but not compared: a save may rewrite the
   file without a content change (open point 4). A page the person unchecked isn't compared.
   Different → "Meeting.note changed since the plan was made (page 2 has 5 elements now, 4 before).
   Run the script again." Nothing applied, plan dropped.
6. `phase.enter('applying')` and a `WriteTicket` for this run, the bound note and the approved kinds (§3.4.5).
7. Apply engine (§3.8); it releases the ticket at the end.

#### 3.4.4 Refused or revoked grants

- Refused READ: the Scripts list can't be read either; it shows "Reading isn't allowed" and an
  **Allow** pill that asks again.
- Refused WRITE: running and reviewing work; Apply is disabled with "Writing isn't allowed" and an
  **Allow** pill; logs stay in memory.
- A native file call failing forgets the session's grants (`forgetPermissionGrants`), so a grant
  revoked in Settings is asked for again at the next gate (as in Kept).

#### 3.4.5 Phase lock: what can be written when

`supernote/writeLock.ts` holds one module-level phase: `idle | running | review | applying`. (It sits in
`supernote/` because `noteFileApi.ts` checks it there and `supernote/` may not import from `runner/`.)

| Phase | Allowed writes | How it is enforced |
|---|---|---|
| `running` | `EXPORT/SuperRunner/**` (in the MVP only `Logs/`), the plugin's private folder | Only `SuperRunnerFile` writes; it is root-locked (§3.5). Every note-writing function refuses. |
| `review` | Same as running (the log line for Discard) | Same |
| `applying` | The bound note, through `insertPageElements`, plus the log | A `WriteTicket` from gate W |
| `idle` | Logs only (Discard after closing, first-start folder creation) | Same as running |

Note writes go only through `supernote/noteFileApi.ts`'s `insertPageElements` (later
`modifyPageElements`, `deletePageElements`, and `PluginFileAPI.insertElements` for notes that aren't
open). Each takes a `WriteTicket` as its first argument:

```ts
interface WriteTicket { readonly runId: string; readonly note: string; readonly allows: 'add' | 'add+delete'; }
```

- Only `runner/gates.ts`'s gate W creates a ticket (`beginApply`, lint rule), after every check of
  §3.4.3 passed, bound to the run, the bound note and the change kinds the user approved. Tickets are
  recognised by identity (a WeakSet), so a copied ticket object doesn't work.
- `noteFileApi` refuses a write when the phase isn't `applying`, the ticket is missing or for another
  run, or the path isn't the ticket's note: `PhaseError("note writes are only possible while applying")`,
  logged, nothing written.
- The apply engine releases the ticket when it ends (success or failure) and the phase goes to `idle`.
- Other SDK writes the plugin doesn't need (`createNote`, `insertKeyWord`, `saveStickerByLasso`,
  …) aren't wrapped at all, so SuperRunner's own code has no path to them.
- A lint rule (`no-restricted-imports`) allows `PluginFileAPI`/`PluginNoteAPI`/`PluginCommAPI` imports
  only in `src/supernote/`, so a write can't bypass the wrappers.

This binds SuperRunner's own code. A hostile script that escapes `sn` (§3.7) could still call the
SDK directly with the plugin's grant; the phase lock doesn't stop that, the guardrail note in §3.7
applies. For the user's own scripts it means: during a run, a mistake in a script or in SuperRunner
can't change a note.

### 3.5 Native module `SuperRunnerFile` (root-locked)

Every function takes names below `EXPORT/SuperRunner` (or the plugin's private folder), never a
path. The Kotlin side builds the path, canonicalises it and refuses anything not below its folder
(`..`, `/`, absolute, symlink out). These two roots are the only places SuperRunner's native code
can write; it holds no other write function.

```kotlin
ensureFolders(): Boolean                              // Scripts, Logs
listScripts(): Array<{name, size, mtimeMs}>          // Scripts/*.js, no subfolders in the MVP
readScript(name: String): String                     // ^[A-Za-z0-9 ._-]{1,80}\.js$, ≤ 256 KB
appendLog(name: String, text: String): Int           // ^\d{4}-\d{2}-\d{2}_\d{4}_[a-z0-9-]{1,60}\.log$, file ≤ 1 MB
statNote(path: String): {exists, mtimeMs, size}      // read-only; path must end in .note
```

There is no delete and no general write. Note changes go only through `PluginCommAPI.insertPageElements`
(L1-checked through `callHost`). This is the part that holds even if a script gets around `sn`:
the native module can't be pointed outside its folder.

### 3.6 Run log

`runner/runLog.ts` collects lines in memory (`{time, kind: 'start'|'log'|'plan'|'apply'|'error'|'end', text}`)
and appends them to the file at three points: end of run, end of apply, discard. Format:

```
# SuperRunner run log
script: frame-every-page.js (sha256 1f3a…)  note: Note/Work/Meeting 2026-11.note
fingerprint: mtime 1764410000000 size 482113 pages 8
11:24:03 start
11:24:04 plan 8 changes (addRect ×8)
11:24:04 end 1.1 s
11:26:10 apply 7 of 8 (p. 4 skipped by user)
11:26:11 ✓ p. 1 addRect 20,20 100×100
…
11:26:12 applied 7, failed 0
```

The script's hash is in the log so a later reader knows which version ran. The app's own debug log
(Kept's `logSink` pattern) stays separate and off by default.

### 3.7 Execution and the `sn` object

Hermes' runtime compiler accepts `new Function` but refuses async functions (S0, §10). Scripts
still use `async`/`await`; `runner/scriptTransform.ts` parses them with acorn and rewrites them to
generators driven by a small `__co` runner, keeping every line where it was:

```ts
const body = transformScript(source);   // await x → (yield x); async fn → fn returning __co(function* …)
const fn = new Function('sn', '__co', 'globalThis', 'global', 'require', '__r', 'nativeModuleProxy', body);
const clock = new ScriptClock();         // 5 minutes of the script's own time (below)
await run(fn.call(undefined, sn, __co), clock);
```

The transform refuses, with the script line, what it doesn't rewrite: async methods, async
generators, `for await`. Parse errors are reported by acorn with line and column before anything
runs. A runtime error's stack names `(:L:C)` of the body; the script line is `L − 1`. The sval
interpreter was tried as an alternative and dropped (S0 run 2, §11).

**Time budget.** One limit for every script: `SCRIPT_BUDGET_MS` = 5 minutes of the script's *own*
time (`runner/scriptClock.ts`), one constant so it can become a setting later. `ScriptClock` stops
while SuperRunner works for the script: each `sn.elements()` read runs inside `clock.hostCall()`,
overlapping reads (`Promise.all`) count once. So a 300-page note read page by page doesn't use up the
budget; a busy loop, a `setTimeout` wait or an endless `await` on something else does. A watchdog
interval (250 ms) and the loop guard both check `clock.overBudget()`. The log's end line splits the
time: `12.4 s (script 0.8 s, reading 11.6 s)`.

**Progress.** `sn` reports each read (`onProgress`: reads, distinct pages read, last page). The Last
run head redraws every second while running, with an e-ink refresh: `Running… 0:42 · page 37 of 300
read · 37 pages so far`. The time shown is the script's own time, the one the budget counts.

**Tracing.** Settings → "Trace every sn call in the run log" (`traceSnCalls` in
`EXPORT/SuperRunner/settings.json`, written by the native module next to the Scripts and Logs folders,
read at start). When on, every `sn` call adds a `trace` line: script line, call with arguments, a
short result or `✗ error`, and for reads the time: `line 4 sn.elements(2, {type: "textbox"}) → 3
elements · 41 ms`. `sn.log` isn't traced (it is already in the log). The calling line is only looked
up when tracing (a stack per call costs). The start line says "tracing sn calls".

**Loop guard.** The time limit is checked by a timer, and a timer can't fire while the script keeps the
JavaScript thread busy: `while (true) {}` would freeze SuperRunner and the plugin view for good
(S0 run 2 froze this way in sval's interpreter loop). So the transform also inserts a call at the
top of every loop body (`for`, `for…of`, `for…in`, `while`, `do…while`) and at the start of every
function body:

- `__tick()` everywhere: counts, and every ~1,000 calls checks the clock; past the run's budget, or
  after Cancel was tapped, it throws `ScriptStopped("took too long" | "cancelled")`.
- Inside the script generator and async functions (where `yield` is allowed) the loop guard is
  `(yield __pause())` every ~100 ms of work instead, which hands the thread back for a moment, so
  the log updates on screen and Cancel can be tapped.

`ScriptStopped` can't be caught by the script: the transform rewrites each `catch (e)` to rethrow
it first. S11 covers both a `while (true)` loop and an endless `await` loop.

`sn` is frozen (`Object.freeze`, nested too) and built per run:

```ts
sn.note()                       → {name, page, pageCount}      // no path: the bound note
sn.elements(page, {type})       → plain objects; recycle() done inside; scopeGuard.assertRead
sn.log(...args)                 → run log + console
sn.plan.addRect(page, {x,y,w,h})→ PlanRecorder.add({kind:'addRect', page, rect, line})
```

The recorder validates at once (page in range, rect on the page, numbers finite) and throws a
script error naming the line. It takes the calling line from the error stack for the details panel.

Shadowing the globals is a **guardrail against mistakes, not a sandbox**: a hostile script can
still reach the runtime (for example through `Function('return this')()`) and call the SDK
directly. This is acceptable while users run their own scripts and is stated on the Help page.
Third-party scripts need real isolation (§8); sval, the obvious interpreter, is far too slow here (§11).

### 3.8 Plan and apply engine

```ts
interface Change { id: number; kind: 'addRect'; page: number; rect: Rect; line?: number; checked: boolean }
interface Plan { script: string; scriptHash: string; note: string; fingerprint: Fingerprint; changes: Change[]; createdAt: number }
```

Apply groups the checked changes by page and, per page, builds the geometry elements
(`createElement(700)`, `geometry = {type: 'GEO_polygon', points: the rect's 5 corners, pen from
getPenInfo}`, page pixels) and calls `PluginCommAPI.insertPageElements(elements, page, null)` once
(one call per page, so a page is all or nothing). Pages are applied in order; the result per change
is `applied | skipped | failed | not applied` (`runner/applyEngine.ts`). A failed page stops the
run: later pages are `not applied`, the Applied screen and the log list exactly what went in. The
created elements are recycled after each page (`recycleElement`), inserted or not; the ticket is
released in `finally`.

Why `insertPageElements` (S0 run 3, §12): it writes through the NOTE app into the open note, the
shape shows at once without `reloadFile`, a file read right after counts it, and it survives
closing and reopening the note. The file-level `PluginFileAPI.insertElements` also works and
persists, but a file read right after doesn't see the element yet, and it needs `saveCurrentNote()`
first; it stays for later scopes that change notes which aren't open. `insertGeometry` only draws on
the page on screen. No `reloadFile` is needed; `requestEinkRefresh` after the last page.

### 3.9 Screens

As on the canvas: **Scripts** (list + detail + Run), **Last run** (log, or review with checkboxes,
details panel, Discard, **Apply N changes**), **Applied** (✓/–/✗ per change, log path, Go to p. 1).
Permission states from §3.4.4 appear as one line plus an **Allow** pill, in Kept's status-line style.

**No scrolling, as in Kept GTD.** Every list is a `PagedSection` with `usePagedByHeight`, so e-ink
redraws one fixed box:

| List | Rows | Paging details |
|---|---|---|
| Scripts | one per `.js` (name, what it touches, last run) | `resetKey` = folder; `jumpTo` the script that just ran |
| Changes (review) | one per change, grouped by page with `{kind:'header'}` rows | header rows not counted in `+N`; page kept while toggling checkboxes; tapping a row fills the details panel |
| Applied | one per change with ✓/–/✗ | `jumpTo` the first ✗ |
| Log | one per log line, long lines wrap (real row height) | opens on the last page; while a script runs, new lines are flushed to the screen at most every 500 ms with an explicit e-ink refresh (Kept's `requestEinkRefresh`, native `invalidatePluginView`): without it the panel kept showing an old state (S0 run 2) |
| Script source (detail panel) | one row per source line, numbered | `resetKey` = script file |

## 4. Files

New in `superrunner/`:
- `src/domain/scope.ts` (types, `MVP_SCOPE`, `resolveScope`, `allowsRead`, `allowsChange`), `src/domain/plan.ts`,
  `src/domain/scriptHeader.ts`, `src/domain/runLogFormat.ts`, `src/domain/fingerprint.ts`
- `src/runner/scriptTransform.ts` (acorn + magic-string: async/await → generators, `__co`)
- `src/runner/execute.ts`, `src/runner/snApi.ts`, `src/runner/scopeGuard.ts`, `src/runner/planRecorder.ts`,
  `src/runner/applyEngine.ts` (S5–S6), `src/runner/runLog.ts`, `src/runner/gates.ts` (gate R, gate W),
  `src/runner/runController.ts`, `src/runner/scriptCatalog.ts`, `src/supernote/writeLock.ts` (phase and tickets)
- `.eslintrc.js` with `no-restricted-imports` for the SDK's write APIs outside `src/supernote/`
- `src/supernote/pluginPermissions.ts`, `hostCall.ts`, `noteFileApi.ts`, `hostContext.ts`, `devicePaths.ts`, `superRunnerFile.ts`
- `android/.../SuperRunnerFileModule.kt`, `SuperRunnerFilePackage.kt`, `PluginRuntimeGuard.kt`
- `src/ui/*` (incl. `pagination.ts`, `PagedSection.tsx` from Kept), `src/screens/*`, `App.tsx`, `index.js`
- `docs/user/` help pages: scripts, permissions (incl. the guardrail sentence), logs

## 5. Test scenarios

S1 **Read gate refused.** Given FILE:READ is refused, when I tap Run, then no script code runs,
Last run says reading isn't allowed and offers Allow, and no log file is written.

S2 **Run with write refused.** Given READ granted and WRITE refused at Run, when "Count text boxes"
runs, then the count shows in the log and Last run says the log wasn't saved.

S3 **Log saved.** Given READ and WRITE granted, when a script runs, then
`EXPORT/SuperRunner/Logs/<date>_<time>_count-text-boxes.log` exists with start, output and end.

S4 **Nothing before Apply.** Given "Frame every page" ran on an 8-page note, when the review shows
8 changes, then the note file's mtime and size are unchanged.

S5 **Selective apply.** Given 8 planned changes and p. 4 unchecked, when I tap Apply, then pages
1–3 and 5–8 have the rectangle, p. 4 doesn't, and the log lists p. 4 as skipped by the user.

S6 **Write gate refused.** Given WRITE is refused at Apply, then no page changes, the plan stays,
Apply is disabled with an Allow pill.

S7 **Note changed meanwhile.** Given a plan for Meeting.note, when I write on the note and then tap
Apply, then nothing is applied and SuperRunner asks to run the script again.

S8 **Switched note.** Given a plan made on A.note, when I open B.note and reopen SuperRunner and
tap Apply, then nothing is applied, SuperRunner says "Open A.note to apply these changes", and the
plan stays; reopening A.note and tapping Apply applies it (unless S7 applies).

S9 **Out-of-range change.** Given a script calls `sn.plan.addRect(99, …)` on an 8-page note, then
the run ends with an error naming the line, no plan is shown, the log has the error.

S10 **Script error.** Given a script throws at line 4, then the run ends, the log names line 4,
no plan is kept.

S11 **Runaway script.** Given a script with an endless `await` loop, or a `while (true) {}` loop,
or endless recursion inside a plain function, then after 120 s the run ends with "took too long",
no plan is kept, and the plugin view answered taps throughout (Cancel works earlier); a
`try { … } catch {}` around the loop doesn't stop that.

S12 **Root lock.** Given a call `readScript('../Note/x.js')` or `appendLog('../../x.log', …)`, then
the native module refuses it and writes nothing (Kotlin unit test).

S13 **Failure mid-apply.** Given insertPageElements fails on p. 5, then pp. 1–3 are ✓, p. 5 ✗, pp. 6–8
"not applied", and the log says the same.

S14 **Opened from a PDF.** Given SuperRunner is opened from a document, when I tap Run, then it
explains it works on notes, and nothing is read.

S15 **No note write while running.** Given phase `running` (or `review`), when any code calls
`insertPageElements` (with or without a ticket), then it is refused with a PhaseError, the note is
unchanged, and the log names the refused call.

S16 **Ticket bound to its run and note.** Given a ticket for run A on A.note, when the apply engine
of run B, or a write to B.note, uses it, then the write is refused and nothing changes.

S17 **Write grant used only for the log.** Given READ and WRITE granted, when a script runs and its
plan is discarded, then the only file whose mtime changed on the device is the new log in
`EXPORT/SuperRunner/Logs/`.

S18 **Ticket released.** Given an apply that fails on p. 5, when it ends, then the phase is `idle`,
the ticket is gone, and a second Apply without a new gate W is refused.

S19 **async/await in scripts.** Given a script with top-level `await`, async functions, async
arrows and `Promise.all`, when it runs, then it gives the same result as in Node; given an async
method or `for await`, then the run stops before execution with the script line and a sentence
saying what to write instead.

## 6. Test plan

- Jest: domain (scope rules, plan validation, log format, header parse, fingerprint compare) and
  runner (gates with mocked permissions, phase and tickets, recorder, apply engine with mocked
  `noteFileApi`), scenario tests for S1–S11, S13–S16, S18, S19 (the transform runs in Node too).
- Kotlin unit test for `SuperRunnerFile`'s name and path checks (S12).
- Device test on the A5 X: S0 spike result, S1–S8, S11, S13 (by making p. 5 fail with an invalid rect
  under a debug switch), S17 (mtimes of the note and the log folder before and after), log files
  checked in the file manager.

## 7. Steps

| Step | Content | Done when |
|---|---|---|
| S0 | Spike in a throwaway plugin: runtime eval, files below `EXPORT/`, note-write calls | Done (§10–§12) |
| S1 | Scaffold, identity, copied foundations (§2), CLAUDE.md, policy, CI | Built (§13); device: empty plugin opens with the tab bar |
| S2 | `SuperRunnerFile` native module + tests (S12) | Built (§13); device: Scripts list shows files |
| S3 | Permissions, first-start screen, gates, phase lock and tickets without the runner (S1, S6, S15, S16 stubs) | Built (§13); device: first start asks, refusals show |
| S4 | Runner, `sn`, scope guard, run log (S2, S3, S9–S11, S14) | Built (§13); device: Count text boxes works |
| S5 | Plan recorder, review screen | Built (§14) |
| S6 | Apply engine, gate W, fingerprint (S5–S8, S13) | Built (§14); device: Frame every page works |
| S7 | Help, settings (trace), time budget and progress, device test, 0.1.0 | Built (§14); device checklist passed |

## 8. Later: script-declared rights

Header lines `// @read current|folder:<path>|all`, `// @add`, `// @modify`, `// @delete`, `// @output
folder:<path>` feed `resolveScope` instead of `MVP_SCOPE`. Shown in plain words before the first
run, approved per script hash, asked again when the script changes. Out-of-scope reads fail at
once; out-of-scope changes are listed separately in review and can't be applied. FILE:DELETE is then
declared in `PluginConfig.json`. Third-party scripts need real isolation; how is open (sval is too slow on the device, §11).

## 9. Open points

1. ~~S0: Hermes `new Function` in the release build~~ → works without async; the generator rewrite
   passes every check on the device; sval dropped (§11).
2. ~~Which note-write call shows a shape at once~~ → all three; apply uses `insertPageElements` (§3.8, §12).
3. `insertPageElements` was tested only on the page on screen. First check in the S5–S7 device test: a page that isn't
   shown (page 1 while page 2 is open) gets the shape too, and it is there after turning to it.
   If not: apply page by page with `jumpToPage` first.
4. ~~Whether a `statFiles` mtime is a reliable fingerprint~~ → not relied on: the fingerprint is
   the page count plus element counts of the planned pages (§3.4.3); mtime and size are logged only.
   Device test checks that a plain save doesn't refuse Apply.
6. The time budget becomes a setting (Settings tab), per run or per script.
5. Name: SuperRunner (folder `EXPORT/SuperRunner`) confirmed? pluginKey `superrunner`.

## 10. As built: S0 spike, run 1 (2026-11-29, A5 X, plugin host Hermes for RN 0.79.2)

Report: `spike-s0/results/s0-report-20261129T112205.txt`.

**P1 runtime eval.** Engine: Hermes, release build, bytecode version 96. `new Function('return 1 + 1')`
works. Any async function in runtime-compiled source fails: `SyntaxError: 2:9:async functions are
unsupported`. The bundle itself runs async code because Metro's Babel preset turns it into
generators before Hermes sees it (stacks show `next (native)`). Consequence: §3.7 now rewrites
`async`/`await` to generators before `new Function`. The error position is `line:column` of the
function body, so script lines can be mapped back. The other P1 checks (shadowing, speed, time
limit) didn't run because they used the async wrapper; S0 v2 repeats them.

**P2 files.**
- The host enforces FILE:READ for **native** file access too: listing `Note/` with `java.io.File`
  before the grant failed with "Plugin [id] has no READ permission on sdcard". So L1 also binds
  SuperRunner's native module, not only SDK calls; L3 (root lock) narrows it further.
- `requestPermission` returned 2 ("always allow") for READ and WRITE.
- `FileUtils.getExportPath()` is `/storage/emulated/0/EXPORT` (capitals, as Kept's host facts say).
- Native `ensureDir`, `listDir`, `writeText`, `readText`, `appendText` below `EXPORT/SuperRunner`
  work; the root lock refused a write into `Note/`.
- `FileUtils.listFiles` on an empty folder returns `null`, not `[]`.

**P3 note writes** (on the page `getCurrentPageNum` reported as 1, i.e. page 2: the index is 0-based).
- `PluginCommAPI.insertGeometry`, `PluginCommAPI.insertPageElements` and `saveCurrentNote` +
  `PluginFileAPI.insertElements` all returned success. All three squares are in the note afterwards
  (seen on page 2 after reopening it).
- `PluginFileAPI.getElements` counted A and B at once (4 → 5 → 6) but not C (still 6), so a file
  read right after a file-level insert into the open note doesn't see it yet.
- Polygon geometry in page pixels with the pen from `getPenInfo` (`type 10, color 0, width 400`)
  draws correctly.
- Not settled: which variant is visible immediately; v1 ran them back to back. S0 v2 runs one per tap.

## 11. As built: S0 spike, run 2 (2026-11-29, v2: generator rewrite and sval)

Source: two screenshots of the spike's log (12:36); no report file, because the v2 spike only starts
writing its report in P2, and P2 wasn't run yet.

**Generator rewrite (`[gen]`): every check passed on the device.**

| Check | Result |
|---|---|
| Generators in `new Function` | work (`7`) |
| Top-level `await` | `42` |
| Async functions, async arrows, `Promise.all`, try/catch around a rejected await | `[6,[20,20]]`, "caught boom" |
| Runtime error on script line 3 | stack `?anon_0_ (:4:5)`: body line 4, so script line = reported line − 1 |
| Syntax error on script line 2 | acorn: "line 2: Unexpected token", before anything ran |
| Shadowing | `globalThis` and `require` are `undefined`; `Function("return this")()` still returns the real global (`object`): guardrail, not sandbox, as §3.7 says |
| 1e6-iteration loop | 558 ms |
| Time limit on an endless `await` | "script timed out after 2000 ms" |

**sval: dropped.**
- It runs the same async scripts (`42`, `[6,[20,20]]`).
- A runtime error's stack points into SuperRunner's bundle, not the script line; a syntax error's
  line is off by its wrapper line.
- `globalThis` inside sval is an object (its own sandbox global), so it isolates no better here.
- The 1e6 loop never finished: the view still said "running…" more than 4 minutes later. sval
  interprets synchronously, so the 30 s timer couldn't fire and the plugin view didn't answer.
  Roughly two orders of magnitude slower than the rewrite.

**Two new findings for the design:**
- A busy script blocks the timer: the time limit only stops scripts that wait. → §3.7 loop guard,
  S11 extended.
- The e-ink panel didn't show log lines that arrived while the script was running (first screenshot
  stopped at "P1b [sval]", the second, after switching to another app and back, showed up to
  P1f [sval], all logged within the same second). → §3.9: flush the log with an explicit refresh.

## 12. As built: S0 spike, run 3 (2026-11-29, v2 build after a restart; P2 and P3 only)

Report: `spike-s0/results/s0-report-20261129T114324.txt`.

**P2 files.**
- `hasPermission` answers 1 for both grants after "always allow" (the dialog itself answered 2).
- `FileUtils.listFiles` returns objects (`{type: 1, path}`), not names; on an empty folder `null`.
- The script file `hello.js`, read natively and run through the generator rewrite with a minimal
  `sn`, logged "note: Superrunner Test.note page 2 of 3" and returned 3: the whole path from file to
  result works on the device.
- The root lock refused a write into `Note/` again.

**P3 note writes**, one per tap, on page 2 of 3 (`getCurrentPageNum` = 1, 0-based):

| Variant | Call | Visible at once | File read after | After reopening the note |
|---|---|---|---|---|
| A | `PluginCommAPI.insertGeometry` (page on screen only) | yes | counted (11 → 12) | there |
| B | `PluginCommAPI.insertPageElements(elements, page, null)` | yes | counted (12 → 13) | there |
| C | `saveCurrentNote` + `PluginFileAPI.insertElements(path, page, elements)` | yes | **not** counted (13 → 13) | there |

No `reloadFile` was needed for any of them. → §3.8 uses B.

## 13. As built: S1–S4 (2026-11-29)

Built in `AndroidStudioProjects/superrunner` from the Supernote template (RN 0.79.2), package
`eu.embodyagile.superrunner`, pluginKey and app name `superrunner`, `sn-plugin-lib` 0.2.3. Checked off
the device: TypeScript, ESLint (layers and write rules), 48 Jest tests (unit + scenarios S1–S4, S6–S11,
S14–S18 against `test-helpers/fakeDevice.ts`), the release JS bundle, the build script finding
`SuperRunnerFilePackage`, and `SuperRunnerPaths` compiled with kotlinc and run against traversal,
absolute paths, wrong names and a symlink out of the folder (S12). Not checked yet: the Gradle build
and everything on the device.

Differences from the design above:
- The phase and tickets live in `supernote/writeLock.ts` (not `runner/phase.ts`), see §3.4.5.
- No `textPagination`: the script source pages as numbered rows in a `PagedSection`.
- `sn.elements()` returns `{kind, num, layer, rect, text}`; kinds: stroke, title, picture, textbox
  (500–502), link, geometry, star, other.
- The page size is read once per run (page 0) and used for every page's bounds check.
- The Scripts screen checks every script with the transform when it lists them, so a script that
  wouldn't start shows "● error" and its reason before Run.
- No `PluginRuntimeGuard` yet (Kept's guard against two builds in one process); add it if the
  host-update crash shows up.
- Last run shows the proposed changes read-only with Discard; checkboxes, details panel and Apply are
  S5.
- Apply depends on open point 4: if `saveCurrentNote()` rewrites the file every time, the mtime part of
  the fingerprint changes and gate W would always refuse (S7). First thing to check on the device in S5.

## 14. As built: S5–S7 (2026-11-29)

Checked off the device: TypeScript, ESLint, 68 Jest tests (new: S5 selective apply, S7 content change,
S7b save without content change, a change on an unchecked page, S13 failure mid-apply, S18 ticket
released, Discard, script clock with fake time and with slow reads in a real run, tracing on/off,
progress counts, settings parse/save and refused save), the release JS bundle. Device test:
`docs/dev/device-test-s5-s7.md`.

- Review: square checkboxes (tap toggles), row tap shows the details panel on the right (change N of
  M, page, position, size, layer, pen, script line), "N of M selected", Select all/none, Discard,
  **Apply N changes** (disabled at 0). No separate Allow pill: gate W asks the host dialog itself.
- Applied: the same list with ✓ / – / ✗ / · per change, the error, "Go to p. N" (first changed
  page: `jumpToPage`, then the panel closes so the note shows), Done. A refusal (another note open,
  writing refused) keeps the plan; a changed note drops it and says which page changed.
- Fingerprint: content-based (§3.4.3), taken when the plan is made (`fingerprintOf(note, plannedPages)`).
- Time budget, progress, tracing: §3.7. `budgetMs` remains an execute option for tests.
- Settings: `domain/settings.ts` (parse, keeps unknown keys), `runner/settingsStore.ts`, native
  `readSettings`/`writeSettings` (fixed file `settings.json` in the plugin root, max 64 KB). Without
  FILE:WRITE a change holds until restart and the Settings screen says so.
- Not done in the MVP: change rows grouped by page with header rows (§3.9); one row per change is
  enough for now.

