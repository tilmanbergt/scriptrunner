# Technical design: SuperRunner 0.2.0 (iteration 2)

Status: v1 (2026-11-29). Accepted by Tilman, D1 and D2 confirmed. Step I0 done (device spike, §17), I1 built and tested (§18), I2 built (§20, device test pending); I3 onwards not implemented. v2 after I0: undo journal instead of note copies (§7.7), no FILE:DELETE for keywords (D6).

This is the umbrella design for the next release. It covers steps 1–4 of the plan after the MVP and
takes in two designs that already exist, with the amendments listed in §2.3:

| Document | Role in 0.2.0 |
|---|---|
| `technical-design-mvp.md` (as built through S7, §13–§14) | The base. Everything not changed here stays. |
| `design-runner-policy.md` | Adopted: layer L5, the rights grammar, the policy editor. Amendments §2.3. |
| `technical-design-script-libraries.md` | Adopted: bundled `std`, the loader, error lines. Amendments §2.3. |
| claude.ai project, `claude/use-cases-and-example-scripts.md` | Source of the use cases U1–U5 and the proposed `sn` API, now settled in §3. |
| `design-ai-skill.md` | Adopted: the AI skill for writing scripts, steps A0–A2 in 0.2.0 (in I7), export in the plugin in 0.2.1. Pure documentation and tooling; no change to the core. |

In 0.2.0 means steps 1–4:

1. **Output files and results:** `sn.out.write`, `sn.report`, a Results tab with Go to.
2. **Reading across notes:** `sn.notes`, keywords, titles, stars (U4, U5).
3. **Keyword changes on the current note:** add, rename, remove (U1–U3 on one note).
4. **Keyword changes across folders:** the same in notes that aren't open, with an undo journal.

Plus the runner policy, the `std` library, the time limit as a setting, and the AI skill (generated from the code, published on GitHub; `design-ai-skill.md`).

**Not in 0.2.0:** handwritten headings → text boxes (U6, needs recognition and a renumbering test),
changing titles or text boxes, deleting elements, user libraries or replacing `std`, `@param` forms,
the lasso trigger, undo, script subfolders, isolated mode for third-party scripts.

## 1. Requirements

**I-R1 One rights model.** A script declares what it reads, changes, deletes and outputs in its header
(policy design §3). The user's runner policy is the ceiling (L5). The run gets exactly what the script
declared (L2). Nothing else grants rights.

**I-R2 The plan/apply model holds for every new change kind.** A script never writes to a note. Keyword
changes are recorded, reviewed, and applied by the apply engine with a ticket, as rectangles are today.

**I-R3 Writes during a run stay inside `EXPORT/SuperRunner/`** (MVP R5). Output files are SuperRunner's
own files and are written there at the end of a successful run, never into `Note/` or anywhere else.

**I-R4 Removals are confirmed.** A plan that removes anything shows what goes before Apply. (No host
FILE:DELETE is needed for keywords, I0-3.)

**I-R5 Every keyword apply can be undone.** Before the first write, an undo journal (the inverse of each
change) is saved to `EXPORT/SuperRunner/Undo/`; the Applied view offers **Undo**, which goes through review
and Apply like any plan (§7.7). Whole-note copies were dropped after I0: the largest note is 194 MB.

**I-R6 A changed note is never written.** Every note an apply writes to is checked against its
fingerprint at Apply. If one changed, nothing at all is applied.

**I-R7 Libraries only shorten scripts.** Safety lives in the core (libraries design §2).

**I-R8 Every log tells the whole story:** policy, declared rights, libraries used, notes read, outputs
written, undo journal, per-change results.

## 2. Assessment: how the parts fit

### 2.1 What fits without change

- **Policy and libraries:** `std` acts only through `sn`, so it can never exceed what the script declared.
  The policy can't be bypassed through a library (libraries LR4).
- **Policy and the MVP layers:** L5 is checked before L2 is built, and the gates have a clear place for it.
  The phase lock (L4) and the root lock (L3) are unchanged in kind; they get new allowed targets (§9).
- **Steps 1–4 and the policy grammar:** `@read folder:…` covers step 2. `@change keywords in …` covers
  step 3 (`current`) and step 4 (`folder:`). `@delete keywords in …` covers removals. `@output` covers step 1.
- **The libraries design already assumes the step 1–4 core API** (its §10). Its open point 3, a per-run
  read cache in the core, is adopted (§6.3).
- **The MVP's content fingerprint** extends naturally to keywords and to several notes (§7.5).

### 2.2 Conflicts and decisions

| # | Conflict | Decision |
|---|---|---|
| D1 | **Page numbers.** The MVP `sn` is 0-based (like the SDK). The use-cases doc proposes 1-based, and `find-pages.js` loops 1…pageCount. The draft `std.js` loops 0…pageCount−1. The libraries design says `std` follows `sn`. | **1-based in `sn` from API level 2 (confirmed).** Pages as the user sees them; the log and review already say "p. 1". The plan keeps SDK pages (0-based) inside; `sn` converts at its edge. Breaking: the three MVP example scripts change (`for (let p = 1; p <= pageCount; p++)`); `std.find` changes its loop. Now is the cheapest moment: only your own scripts exist. |
| D2 | **Per-script consent** (MVP §8, approval per script hash) vs. **the policy as the real consent** (policy open point 1). Libraries §6.2 step 3 refers to consent. | **No per-script consent in 0.2.0 (confirmed).** The policy is the consent. The Scripts detail always shows what the script declares, in plain words, and whether it fits. Libraries §6.2 step 3 falls away. Per-script approval can come back with third-party scripts. |
| D3 | **Rights grammar.** The concept doc has `@add`/`@modify`. The use-cases example scripts write `@change keywords` without `in`, which under the policy grammar means `current`, but they read `folder:Note`. | **The policy grammar (policy §3) is the only grammar.** The example scripts get `in folder:…` (the `-std` versions already have it). `@add`/`@modify` are a parse error naming the line and the replacement. |
| D4 | **Kinds the grammar names but 0.2.0 can't do:** `textboxes`, `titles` (change), `elements` (delete). | **Parse error "not supported yet"** for `delete elements`, not offered in the policy editor, so nobody gets a right that does nothing. Adding is one kind, `elements` (§2.3): `textboxes`/`titles` name it. |
| D5 | **Output without `@output`.** The policy requires an output place; its open point 3 asks for a default. My step 1 proposed `Outputs/<script>/`. | **Every script may write to its own folder `Outputs/<script-slug>/` without declaring it**, and `DEFAULT_POLICY` allows it (`output: own`). Other output folders need `@output folder:<name>` and the policy. Outputs are SuperRunner's own files, inside R5. |
| D6 | **Is rename a change or a delete?** Technically it is insert + delete (use-cases §2.1). | **A rename is a change** (`@change keywords`); only `removeKeyword` is a delete. I0-3: `deleteKeyWord` works with FILE:DELETE never granted, so keyword changes need **no** FILE:DELETE; the removal confirmation (I-R4) stays, without a host dialog. FILE:DELETE is not declared in 0.2.0. |
| D7 | **Where the policy lives.** Policy §6: plugin private folder. `settings.json` (trace) is in `EXPORT/SuperRunner/`. | **Both stay.** Harmless settings (trace, time limit) in `settings.json`, the policy in the private folder. I0-5: `getPluginDirPath` is `<pluginhost filesDir>/plugins/<pluginID>`, where the plugin's bundle lives (an update may replace it), and Kotlin's `filesDir` is the plugin host's, shared by all plugins. So the policy goes to `<filesDir>/plugin-data/<pluginID>/runner-policy.json`, with the pluginID a Kotlin constant checked against `getPluginDirPath` at start. Device test in I1: the policy survives a plugin update. |
| D8 | **Writing to the open note.** The MVP writes rectangles through the open note (`insertPageElements`). Keywords are file-level calls only (`PluginFileAPI`). For the open note that needs `saveCurrentNote()` first, and possibly `reloadFile()` after. | **Rectangles as in the MVP. Keywords always file-level, in every note.** For the open note: `saveCurrentNote()` before. I0-2: the keywords show in the open note's keyword list without `reloadFile()`; whether the NOTE app's next save keeps them is still to confirm (§17). |
| D9 | **Steps.** Libraries L0–L4, the policy has none, the use-cases doc has its own order, and steps 1–4. | **One step plan, §14.** The libraries' L0 joins one device spike with the other device checks. |
| D10 | **Time limit.** You said 5 minutes for now, a setting later. Folder runs read many notes. | **5 minutes stays the default.** Reading still doesn't count. The setting (1–30 min, `settings.json`) comes in the last step, after timing on the device. |
| D11 | **Several notes in one plan.** The MVP plan has one `note` and one fingerprint; the ticket is bound to one note. | **Each change carries its note.** The plan holds one fingerprint per note, and the ticket a set of notes (§7). |

### 2.3 Amendments to the two designs

**Runner policy** (`design-runner-policy.md`):
- Open point 1 → D2 (policy is the consent). Open point 2 → no exclusions in 0.2.0. Open point 3 → D5.
  Open point 4 ("Allow what this script needs" shortcut) → not in 0.2.0.
- §3 kinds → D4. §6 storage → D7.
- P-R6 `DEFAULT_POLICY` = read current, change elements in current, output own.
- §3 kinds (decided 2026-11-29, after I1): one change kind **`elements`** for adding content elements of
  any sort (shapes, handwriting, text boxes, pictures) instead of `rect`, `textboxes`, `titles`; Settings
  calls it "Add content elements". `rect`, `textboxes`, `titles` in a header are an error that names
  `elements`; a stored policy with `rect` is read as `elements`. Change kinds: `elements`, `keywords`;
  delete kinds: `keywords` (`elements` later).
- §5.3 gate W runs once per plan, with all of the plan's notes (§7.4).

**Script libraries** (`technical-design-script-libraries.md`):
- LR10 and §11: pages are 1-based (D1); `std.find` loops 1…pageCount.
- §6.2 step 3: no consent (D2).
- §14 step L0 becomes part of device spike I0; L1–L4 become step I4 (§14).
- Open point 1 (`@use std` required) → adopted. Open point 3 (cache in the core) → adopted, §6.3.

## 3. The `sn` API, level 2

This is the authoritative list for 0.2.0. Pages are 1-based. `note` arguments are note handles.

```js
sn.version                                   // 2
sn.note()                                    // handle of the bound note; adds .page (1-based, the page on screen)
sn.notes({ folder, recursive = true })       // handles in the folder, sorted by path; folder must be readable (L2)
sn.elements(page, { type })                  // shortcut for sn.note().elements(...)

// note handle (frozen)
note.name  note.path  note.folder  note.folderName  note.mtime /* Date */  note.pageCount  note.isCurrent
note.keywords()                              // [{ page, text }], whole note, cached per run
note.titles()                                // [{ page, rect, style, covers: [num] }], cached per run
note.stars()                                 // [page], cached per run
note.elements(page, { type })                // as the MVP's sn.elements

// output and results (§5)
sn.log(...values)
sn.section(title)                            // a heading in the log and in Results
sn.count(key, n = 1)                         // tallies, listed at the end of the log and in Results
sn.report.add({ note, page, text })          // one Results row; note and page optional
sn.out.write(name, text, { folder })         // an output file; folder defaults to the script's own (§5.1)

// plan (§7)
sn.plan.addRect(page, rect, { why })         // current note only, as in the MVP
sn.plan.addKeyword(note, page, text, { why })
sn.plan.renameKeyword(note, page, oldText, newText, { why })
sn.plan.removeKeyword(note, page, text, { why })

sn.use(name)                                 // libraries design LR2
```

- The handle of the bound note from `sn.notes()` is the same object as `sn.note()`.
- Handles are only valid during their run; `path` is relative to the storage root (`Note/Work/A.note`).
- Every function checks its arguments and names the script line in its error (as the MVP does).
- Tracing (MVP §3.7) covers every new call. The progress line counts notes:
  `Running… 1:12 · note 37 of 200 read`.

## 4. Rights, policy and scope

The policy design applies as written, with the amendments in §2.3. What 0.2.0 adds to the MVP's L2:

- **`ResolvedScope` v2** (`domain/scope.ts`): `read: Place[]`, `change: {kind, places}[]`,
  `delete: {kind, places}[]`, `output: string[]` (subfolder names, always including the script's own).
  `current` is resolved to the bound note's path at Run.
- **Place checks** use the policy design's path rules (normalised, segment match, case-sensitive). One
  function, `placeCovers(place, notePath)`, is shared by the policy fit and the scope guard.
- **`readProblem(scope, notePath, page)`** applies to every handle call. `sn.notes({folder})` itself must
  be covered by a read place (`folder:` or `all`); `current` never covers a folder (policy P5).
- **`changeProblem(scope, change)`** checks kind and note at record time and again at Apply.
- **The script header** is parsed once by `parseScriptHeader` v2 (libraries §5: `lines`, `headerList`,
  plus `parseRights`). Errors name the header line. The Scripts list shows them as "● error", as with
  syntax errors.
- **Run log header:** `policy:` and `declared:` lines (policy §7) and `uses:` (libraries LR7).

## 5. Output files and results (step 1)

### 5.1 Output files

`sn.out.write(name, text, {folder})`:

- `name`: `^[A-Za-z0-9 ._-]{1,80}\.(txt|md|csv|json)$`. `folder`: omitted = the script's own folder
  `Outputs/<script-slug>/`; otherwise the name of a declared `@output` folder.
- Files are **collected in memory** during the run (at most 20 files and 5 MB in total per run; more
  throws naming the line). A second write to the same name replaces the first.
- They are **written when the run ends without an error**, before the log is flushed, through the
  root-locked native `writeOutput(folder, name, text)` (§9). A failed or cancelled run writes no outputs
  and says so: "2 output files not written because the run failed".
- An existing file of the same name is replaced. Scripts that want one file per run put a date in the
  name (`std.date.iso(new Date())`).
- Last run lists the files written with their paths, and the log has one `out` line per file.

Writing at the end keeps "a script never writes" true and keeps the phase lock unchanged: SuperRunner
writes, into its own folder, after the script has finished.

### 5.2 Results

- `sn.report.add({note, page, text})` adds a row; `sn.section(title)` adds a header row; `sn.count`
  adds tallies shown at the end. Results are kept with the run (like the plan) and also go into the log.
- A **Results** tab in Last run (`Changes · Results · Log`), paged like every list. A row is
  `note · p. N · text`; tapping it shows the row with a **Go to** pill.
- **Go to:** the bound note → `jumpToPage`. Another note → `PluginFileAPI.openFile(path, page - 1)`,
  then the plugin view closes (device check I0-6).
- Results are capped at 2 000 rows; more are counted ("+ 340 more rows in the log").

## 6. Reading across notes (step 2)

### 6.1 Listing notes

The native `listNotes(folder, recursive)` (§9) returns `{path, mtimeMs, size}` for every `.note` below a
folder. It accepts only folders below `Note/` and refuses `..`, absolute paths and symlinks out. FILE:READ
covers native reads (MVP §10). `sn.notes` filters the result through the read scope (L2) and builds
handles. The page count is read lazily, on first use of `pageCount`.

### 6.2 Whole-note reads

| Handle call | SDK call | Note |
|---|---|---|
| `keywords()` | `PluginFileAPI.getKeyWords(path, allPages)` | page base of `KeyWord.page`: device check I0-1 |
| `titles()` | `PluginFileAPI.getTitles(path, allPages)` | |
| `stars()` | `PluginFileAPI.searchFiveStars(path)` | |
| `pageCount` | `PluginFileAPI.getNoteTotalPageNum(path)` | |
| `elements(page)` | `PluginFileAPI.getElements` (as the MVP), `recycle()` inside | |

Every call runs inside `clock.hostCall` (reads don't count against the time limit), is traced, and
updates the progress line (notes read, current note).

### 6.3 Per-run cache

`runner/readCache.ts`: `keywords`, `titles`, `stars`, `pageCount` per note path, filled on first call,
dropped at the end of the run. Element reads aren't cached (they can be large). The cache is safe
because every change is checked against a fresh fingerprint at Apply (§7.5).

**Open note:** before the first read of the bound note, gate R calls `saveCurrentNote()` (as the MVP
does) so file-level reads see what is on screen.

## 7. Keyword changes (steps 3 and 4)

### 7.1 Plan model v2 (`domain/plan.ts`)

```ts
interface ChangeBase { id: number; note: string; page: number /* SDK, 0-based */; line?: number; via?: string; why?: string; checked: boolean }
type Change =
  | ChangeBase & { kind: 'addRect'; rect: PxRect }
  | ChangeBase & { kind: 'addKeyword'; text: string }
  | ChangeBase & { kind: 'renameKeyword'; from: string; to: string }
  | ChangeBase & { kind: 'removeKeyword'; text: string };

interface Plan { runId; script; scriptHash; boundNote: string; notes: Record<string, NoteFingerprint>; changes: Change[]; createdAt }
```

`describeChange`: `p. 2 + keyword "GTD"`, `p. 2 gtd → GTD`, `p. 2 − keyword "todo-old"`,
`p. 2 addRect 20,20 100×100`. `isRemoval(change)` = `removeKeyword`.

### 7.2 Recorder rules (`runner/planRecorder.ts`)

Checked at once; a failure throws a script error naming the line:

- note and kind inside the change or delete scope (L2); page in range;
- keyword text: 1–43 characters after trimming, no line breaks;
- rename and remove name a keyword that is **on that page in the note as read** (the run's cache); the
  error says which keywords are there;
- two changes on the same existing keyword (`rename` + `remove`, or two renames): error
  "line 12 already plans to change "gtd" on p. 3 of A.note (line 9)";
- add of a keyword already on the page, or already planned: ignored and counted
  ("2 duplicate changes ignored", libraries §10). The same holds for an identical repeated change.

### 7.3 Review

- The changes list is grouped: **one header row per note** (`Meeting.note · 4 changes`) with its own
  checkbox (all / none of that note), then one row per change. Header rows aren't counted in `+N`
  (MVP §3.9, now built).
- Removals are marked `−`. The footer says `Apply 12 changes (3 removals)`.
- Details panel: note path, page, kind, before → after, `why`, script line, `via std.renameKeywords line 41`.
- A run can produce results and a plan; both tabs stay until the next run.

### 7.4 Gate W v2

In order; each failure stops Apply with its own sentence and changes nothing:

1. **Policy** fit again (policy §5.3). Exceeds → plan kept.
2. **Scope** re-check of every checked change (L2).
3. **FILE:WRITE** (`ensureFileWritePermission`). Refused → plan kept.
4. **Removals:** a confirmation that names them ("Remove 3 keywords in 2 notes: "todo-old" on p. 2 of
   A.note, …? You can undo it afterwards."). Cancel → nothing applied, plan kept. No host dialog (D6).
5. **Rectangles** need the bound note to be open (MVP). Keyword changes don't.
6. **`saveCurrentNote()`** if the open note is one of the plan's notes.
7. **Fingerprints** of every note with a checked change (§7.5). Any changed → "2 notes changed since the
   plan was made: A.note (p. 3 keywords changed), B.note (pages 12 → 13). Run the script again." Plan dropped.
8. **Undo journal** written (§7.7). A failure → nothing applied, plan kept, the reason named.
9. `beginApply` → a ticket for the set of notes and the approved kinds (`writeLock.ts`: `notes: ReadonlySet<string>`,
   `kinds: ReadonlySet<ChangeKind>`).
10. Apply engine (§7.6). It releases the ticket at the end.

### 7.5 Fingerprint v2

Per note: `{path, pageCount, pages: {[page]: {elements: number, keywords: string[] (sorted)}}}`, only for
the pages that have changes. `elements` now comes from `PluginFileAPI.getElementCounts`, which returns the page's total as a number
in about 40 ms (I0-9), instead of reading the elements as the MVP does. Taken when the plan is made, compared at gate W for checked
changes only (MVP §14). `mtime` and size are logged, not compared (MVP open point 4).

### 7.6 Apply engine v2 (`runner/applyEngine.ts`)

Notes in path order; the bound note first. Per note, per page, in this order:

1. **Adds and the insert half of renames:** `PluginFileAPI.insertKeyWord(path, page, text)`.
2. **Removes and the delete half of renames:** before **each** delete, `getKeyWords(path, [page])` again
   and look up the index of the keyword by text. Never computed, never reused: each delete shifts the
   rest (use-cases §2.1, as Kept GTD does it; I0 saw `SR-IDX-B` go from index 2 to 1). Not found → that
   change fails. I0-1: `KeyWord.page` and `insertKeyWord`'s page are 0-based like the SDK; `index` is
   1-based per page and is the right value for `deleteKeyWord` as given.
3. **Rectangles** (bound note only): `insertPageElements`, as the MVP.

A rename inserts first, so a failed insert leaves the old keyword, never none. A keyword made with the
lasso carries a picture that a rename drops; the device never shows that picture, so nothing visible
changes (I0). After the bound note's keyword changes: `requestEinkRefresh` (no `reloadFile`, I0-2).

Results per change as the MVP has them: `applied | skipped | failed | not applied`. The first failure
stops the apply; everything after it is `not applied`; the log and the Applied view list exactly what
went in.

### 7.7 Undo journal (replaces note copies)

I0-10 copied the largest note (194 MB) in 6.8 s with 2.5 GB free; a folder run touching 50 notes could
need gigabytes and minutes for copies. Keyword changes are exactly invertible instead, so 0.2.0 keeps
an **undo journal** and no note copies:

- Before any write, `Undo/<YYYY-MM-DD_HHMM>_<script-slug>.json` is written (native `writeUndo`, §9): run id,
  script, and for each checked change its inverse (`add` → remove, `remove` → add, `rename a→b` → rename
  b→a), with note and page. Each change's result is appended after the apply, so only applied changes
  are undone.
- The Applied view has **Undo**: it turns the journal's applied entries into a new plan (one change per
  inverse, `why: "undo of <run>"`), shown in review like any plan and applied through gate W, with the
  fingerprints taken when Undo is tapped. A note changed since then is refused like any other.
- Older journals are kept for the record (small JSON files); undoing them from a list comes later.
- Rectangle-only applies to the bound note get no journal (as in the MVP).
- File copies come back with deleting elements (U6), where nothing else can restore the content.

## 8. Libraries

As in `technical-design-script-libraries.md`, with §2.3's amendments. `std` 0.1 ships with 0.2.0;
`find` and the keyword helpers work once steps I3 and I5 are in. `sn.version` is 2.

## 9. Native module additions (`SuperRunnerFile`, root-locked)

| Function | Reads / writes | Lock |
|---|---|---|
| `listNotes(folder, recursive)` | reads `Note/**` | folder below `/storage/emulated/0/Note`, canonical, no symlinks out; `.note` only; max 5 000 entries |
| `writeOutput(folder, name, text)` | writes `EXPORT/SuperRunner/Outputs/<folder>/<name>` | folder `^[A-Za-z0-9 _-]{1,60}$`, name pattern §5.1, ≤ 5 MB |
| `writeUndo(name, json)`, `appendUndo(name, json)` | writes `EXPORT/SuperRunner/Undo/<name>` | name `^\d{4}-\d{2}-\d{2}_\d{4}_[a-z0-9-]{1,60}\.json$`, ≤ 1 MB |
| `readUndo(name)` | reads it back for Undo | same name rule |
| `readPolicy()`, `writePolicy(json)` | private folder (D7) | fixed file name, ≤ 16 KB, atomic |
| `readSettings`, `writeSettings` | as built | |

There is still no general write and no delete at all. (I0-10's cleanup of its copy failed without
FILE:DELETE: the host seems to guard native deletes in `EXPORT/` too, as it guards native reads.)

## 10. Screens

- **Scripts:** each row shows what the script declares in a few words, or "needs more than allowed:
  deletes keywords" with Run disabled (policy §5.1). The detail panel lists the declared rights, the
  libraries used, and each excess with a **Settings** pill.
- **Last run:** tabs `Changes · Results · Log`. Grouped changes (§7.3), the removal confirmation (§7.4),
  outputs and the undo journal listed under the head line; **Undo** after an apply with keyword changes.
- **Settings:** sections *What scripts may do* (policy editor, policy §6), *Run log* (trace, as built),
  *Time limit* (minutes, step I7).
- **Help:** the new `sn` calls, rights and policy, outputs, the undo journal and Undo, `std`.

## 11. Run log v2

```
# SuperRunner run log
script: standardize-keywords.js (sha256 1f3a…)  note: Note/Work/Meeting.note
policy: sha256 9c2e…  read current, Note · change elements current; keywords Note · delete keywords Note · output own
declared: read Note · change keywords Note · delete keywords Note
uses: std 0.1.0 (bundled, sha256 77ab…)
11:24:03 start Meeting.note · page 2 of 8
11:24:05 section Work/Projects
11:24:09 plan 14 changes in 6 notes (3 removals); 2 duplicate changes ignored
11:24:09 count renamed 11 · duplicates removed 3
11:24:09 out Outputs/standardize-keywords/report.csv (2.1 KB)
11:24:09 end 6.1 s (script 0.4 s, reading 5.7 s) · 214 notes read
11:26:10 apply 14 of 14 in 6 notes · undo: Undo/2026-11-29_1126_standardize-keywords.json
11:26:11 ✓ Work/A.note p. 2 gtd → GTD
…
11:26:14 applied 14, failed 0
```

## 12. Test scenarios

The policy design's P1–P13 and the libraries' S-L1…S-L15 apply as written. The MVP scenarios stay,
with pages counted from 1 in scripts. New:

**Output and results**
- O1 **Written at the end.** A script writes `a.csv` and then throws → no file, the message says so.
  The same script without the throw → `Outputs/<slug>/a.csv` exists after the run, the log has an `out` line.
- O2 **Root lock.** `writeOutput('../Note', 'x.txt', …)` and `writeOutput('x', '../x.txt', …)` are refused (Kotlin test).
- O3 **Undeclared folder.** `sn.out.write('a.txt', t, {folder: 'shared'})` without `@output folder:shared` → script error naming the line.
- O4 **Go to.** A Results row for another note opens it at that page; for the bound note it turns the page.

**Reading across notes**
- M1 **Read scope.** `@read folder:Note/Work`; `sn.notes({folder: 'Note'})` → ScopeError naming the line; `sn.notes({folder: 'Note/Work'})` lists only notes below it.
- M2 **No folder through `current`.** `@read current`; `sn.notes(...)` → ScopeError (policy P5).
- M3 **Cache.** `keywords()` called 5 times on one note → one host call (trace shows one).
- M4 **listNotes lock.** `listNotes('../Document')`, an absolute path and a symlink out of `Note/` → refused (Kotlin test).
- M5 **Reads don't count.** A folder run of 200 notes with fake 1 s reads finishes within a 5-minute budget.

**Keyword changes**
- K1 **Recorder.** A keyword of 44 characters, a rename of a keyword not on the page, and a second change to the same keyword each throw naming the line; an add of an existing keyword is ignored and counted.
- K2 **Rename order.** Insert fails → old keyword still there, change `failed`, the rest `not applied`.
- K3 **Fresh index.** Two removals on one page → each delete looks up its own index (fake device shifts indexes).
- K4 **Removal confirmation.** Cancel → nothing applied, plan kept. No FILE:DELETE dialog.
- K5 **Changed keywords.** A keyword added by hand on a planned page after the run → Apply refused, the message names the note and page, plan dropped.
- K6 **Changed unchecked note.** A note whose changes are all unchecked changed meanwhile → Apply goes ahead.
- K7 **Several notes.** Plan for 3 notes, insert fails in note 2 → note 1 applied, note 2 `failed`/`not applied`, note 3 `not applied`; ticket released.
- K8 **Journal first.** The journal can't be written → nothing applied; it holds the inverse of every checked change before the first write and each change's result after.
- K9 **Undo.** Undo of an apply with an add, a rename and a removal plans remove, reverse rename and add; applied, the keywords are as before the first apply. A note changed in between is refused.
- K10 **Ticket.** The ticket refuses a write to a note not in its set, and a kind not approved (S16 extended).
- K11 **Open note.** A keyword change to the bound note → saved before, (reloaded after, if I0-2), visible on screen.

**Pages**
- G1 `sn.note().page` is the page on screen counted from 1; `sn.plan.addRect(1, …)` adds to the first page; `sn.elements(0)` throws "pages are 1 to 8".

## 13. Device spike I0

One throwaway build (`spike-i2/`, like `spike-s0/`), one report file, before step I1:

| # | Question | Decides |
|---|---|---|
| I0-1 | Is `KeyWord.page` from `getKeyWords` 0- or 1-based? Is `deleteKeyWord`'s index 1-based (as Kept found)? | §6.2, §7.6 |
| I0-2 | `insertKeyWord` / `deleteKeyWord` on the **open** note after `saveCurrentNote()`: does the NOTE app show it, keep it after closing, or overwrite it on its next save? Is `reloadFile()` needed? | D8, §7.6 |
| I0-3 | Does `deleteKeyWord` need FILE:DELETE, or is FILE:WRITE enough? | D6, §7.4 |
| I0-4 | Keyword changes on a **closed** note: visible after opening it; `getKeyWords` right after sees them | §7.6 |
| I0-5 | Where Kotlin can put the policy file in the plugin's private folder (`getPluginDirPath` vs. `context.filesDir`) | D7 |
| I0-6 | `PluginFileAPI.openFile(path, page)` from the plugin view: opens the note at that page? Then `closePluginView` | §5.2 |
| I0-7 | Timing: `listNotes` over `Note/` and `getKeyWords` + `getTitles` for ~200 notes | D10, progress |
| I0-8 | `//# sourceURL=` in `new Function`: file names in Hermes stack frames, line offset (libraries L0) | libraries §7.1 |
| I0-9 | `getElementCounts(path, page)` result shape and speed | §7.5 |
| I0-10 | Copying a 50 MB note with `java.io` into `EXPORT/` | §7.7 |

## 14. Steps

| Step | Content | Scenarios | Device |
|---|---|---|---|
| I0 | Device spike §13 | | report file |
| I1 | **Rights and policy:** header grammar v2 (`lines`, rights, `@use` parsing; D3, D4), `domain/policy.ts`, policy store + native, Settings policy editor, L5 in gate R/W, Scripts list fit hint, `sn` level 2 with 1-based pages (D1), example scripts updated, log `policy:`/`declared:` | P1–P13, G1 | policy editor; refusals |
| I2 | **Output and results** (step 1): `sn.out`, `report`, `section`, `count`, Results tab, Go to, native `writeOutput` | O1–O4 | output file appears; Go to |
| I3 | **Reading across notes** (step 2): `listNotes`, handles, read cache, scope places, progress per note, `keyword-index.js`, `find-pages.js` | M1–M5 | timing on your notes |
| I4 | **std** (libraries L1–L3; L4 for `find`): loader, `std` 0.1, `gen-std`, error lines, `find-pages-std.js` | S-L1…S-L14 | S-L15 |
| I5 | **Keyword changes on the current note** (step 3): plan v2, recorder, grouped review, gate W v2 (single note), apply keywords, removal confirmation, undo journal and Undo, `keywords-from-path.js`, `remove-keywords.js`, `std.ensure…` | K1–K5, K8–K11 | on a test note |
| I6 | **Keyword changes across folders** (step 4): several notes per plan, per-note fingerprints, apply into closed notes, `standardize-keywords(-std).js` | K6, K7 | on a test folder |
| I7 | Time-limit setting, Help, `docs/user/`, **AI skill** A1–A2 (`skill-src/`, `gen-skill` + `--check` in `npm run check`, coverage tests, `validate.js`, `skills/` committed, README section), device test checklist, 0.2.0 | skill tests 1–5 (`design-ai-skill.md` §6) | full checklist; skill evals |

After I2, I3, I5 and I6 there is a build worth putting on the device; each is usable on its own.

## 15. Files

New:
- `src/domain/policy.ts`, `src/domain/rights.ts` (places, kinds, grammar shared by header and policy)
- `src/supernote/policyStore.ts`, `src/supernote/keywordApi.ts` (getKeyWords, insertKeyWord, deleteKeyWord, getTitles, searchFiveStars, getElementCounts, openFile, reloadFile)
- `src/runner/readCache.ts`, `src/runner/noteHandles.ts`, `src/runner/outputs.ts`, `src/runner/results.ts`, `src/runner/libraries.ts`
- `src/stdlib/std.js`, `std.generated.ts`, `std.released.json`, `scripts/gen-std.js`
- `src/screens/PolicyEditPane.tsx`, `src/screens/ResultsList.tsx`, `src/screens/RemovalConfirm.tsx`
- `docs/user/` (scripts, rights and policy, outputs and undo, std)
- `docs/dev/device-test-0.2.md`, `spike-i2/`

Changed: `domain/plan.ts`, `domain/scope.ts`, `domain/scriptHeader.ts`, `domain/runLogFormat.ts`,
`domain/settings.ts`, `runner/snApi.ts`, `runner/planRecorder.ts`, `runner/gates.ts`, `runner/applyEngine.ts`,
`runner/runController.ts`, `runner/execute.ts`, `runner/scriptCatalog.ts`, `supernote/writeLock.ts`,
`supernote/noteFileApi.ts`, `supernote/superRunnerFile.ts`, the Kotlin module and paths (+ tests), the
screens, `examples/scripts/*`.

## 16. Open points

1. ~~D1 and D2~~ → confirmed (2026-11-29).
2. Should an output file of the same name get a date suffix instead of replacing the old one? Proposed: replace (§5.1).
3. ~~Backups: keep 20 apply runs, or a size limit?~~ → undo journal instead (§7.7).
4. ~~Whether `reloadFile()` disturbs the user~~ → not needed (I0-2). Still open: does the NOTE app's next save keep keywords written into the open note (§17)?
5. Policy editor: browse folders below `Note/` with Kept's `FileBrowserPane` (policy §6). It needs `listNotes`-style folder
   listing, so it comes with I1's native work; or type the path in I1 and browse in I3?

## 17. As built: I0 device spike (2026-11-29, A5 X)

Report: `spike-i2/results/i0-report-20261129T135529.txt`. Test notes `SR-Open` (2 pages, lasso keyword
"SR2" on page 2) and `SR-Closed` (2 pages) in `Note/2 Areas/Supernote Plugins/`.

| # | Result | Consequence |
|---|---|---|
| I0-1 | `getKeyWords` → `[{index: 1, page: 1, keyword: "SR2"}]` for page 2: **`page` is 0-based**; `insertKeyWord(path, 0, …)` lands on page 1. `index` is 1-based per page; `deleteKeyWord(path, page, index)` with the index as given deletes the right keyword; after a delete the others on the page shift down (2 → 1). | `sn` converts pages at its edge (D1); the index is looked up before every delete (§7.6) |
| I0-2 | `insertKeyWord` into the **open** note after `saveCurrentNote()`: both keywords in the keyword list, on page 1, without `reloadFile()`. Not recorded: whether they survive the NOTE app's next save. | D8; one quick check left |
| I0-3 | `deleteKeyWord` succeeded with FILE:DELETE never granted (`hasPermission` 0). | D6: no FILE:DELETE for keywords |
| — | Rename of the lasso keyword (insert "SR2-renamed", delete "SR2"): the list shows the new text; the lasso picture is never shown on the device, so nothing visible is lost. | use-cases open point 2 closed |
| I0-4 | `insertKeyWord` into the **closed** `SR-Closed`: `getKeyWords` right after sees it; seen in its keyword list after opening it. | file-level writes into closed notes (§7.6) |
| I0-5 | `getPluginDirPath` = `/data/user/0/com.ratta.supernote.pluginhost/files/plugins/<pluginID>`; Kotlin `filesDir` = `…/pluginhost/files` (the host's, shared); both writable; `getExternalFilesDir` not writable. | D7 |
| I0-6 | `PluginFileAPI.openFile(path, 1)` then `closePluginView()`: `SR-Closed` opened on page 2. | Go to (§5.2) as designed |
| I0-7 | `Note/`: 626 notes in 439 folders, listed natively in 0.64 s. 200 notes (1 938 pages): `getNoteTotalPageNum` 21 ms, `getKeyWords` 39 ms, `getTitles` 24 ms, `searchFiveStars` 31 ms on average (max 680 ms); 24 s in total, ~120 ms per note for all four. | All of `Note/`: ~25 s for page counts + keywords, ~75 s for all four. Reads don't count against the budget; lazy reads and the per-note progress line matter (§6) |
| I0-8 | `//# sourceURL=` works in Hermes: `at inner (sr-library-std.js:2:29)`, `at anonymous (sr-script-script.js:3:17)`; without it `(:2:29)`. No extra line offset. | libraries §7.1 approach A; L0 done |
| I0-9 | `getElementCounts(path, page)` → a number (the page's total), ~41 ms. | fingerprint v2 (§7.5) |
| I0-10 | Largest note 194 MB, copied with `java.io` in 6.8 s, same size; 2.5 GB free. Deleting the copy afterwards failed (`deleteRecursively` → false), most likely because the host guards native deletes without FILE:DELETE. | §7.7 undo journal instead of copies; no native delete in 0.2.0 |

Spike bug: Cleanup ran while `SR-Closed` was open (after 5 openFile), so `SR-Open` still has
`SR-IDX-B` and `SR2-renamed`, which allows the I0-2 save check afterwards.

## 18. As built: I1 (2026-11-29)

Rights, runner policy and pages from 1. Checked off the device: TypeScript, ESLint, 93 Jest tests
(new: rights grammar, P1–P8, P10, P12 in `__tests__/domain/policy.test.ts`; P2, P4, P9, P10, P11, P13,
G1 and a broken-header refusal against the fake device), the release JS bundle, and `SuperRunnerPaths`
with kotlinc (6 tests: `policyFile`, `noteFolder` added). Device test: `docs/dev/device-test-i1.md`.

- `domain/rights.ts`: places, kinds, the grammar shared by header and policy, path rules, plain words.
  `domain/scriptHeader.ts` keeps every header line (`lines`, `headerList`) and has `parseRights`.
- `domain/policy.ts`: `defaultPolicy`, `parsePolicy`/`serializePolicy`, `fitsPolicy`, `describeExcess`,
  `widensDelete`. Output places in the policy: `own` (always), `all` (any folder below Outputs/),
  `folder:<name>`; the editor offers own + an "any other folder" switch.
- `domain/scope.ts`: `ResolvedScope` holds the declared rights; `readProblem`/`changeProblem` use them.
- Gate R reads the script itself, parses its rights (a broken header refuses with the line) and checks
  the policy before FILE:WRITE and before any script code; refusals write no log. Gate W checks the
  policy first.
- `runner/policyStore.ts`; native `readPolicy`/`writePolicy` (pluginID from `PluginConfig.json`,
  `<filesDir>/plugin-data/<pluginID>/runner-policy.json`, atomic write, ≤ 16 KB) and `listFolders`
  (read-only, below `Note/`).
- Screens: Scripts shows what a script declares and its fit ("● too much", Run disabled, Settings
  pill); Settings has *What scripts may do* with `PolicyEditPane` (toggles, folder list, folder browser,
  delete confirmation); Last run's refusal has a Settings pill.
- `sn.version` = 2; pages from 1 at the `sn` edge (D1); the plan keeps SDK pages.
- Not yet: the policy editor can't edit named output folders (only "any"); the per-kind editor stores
  one entry per kind.

## 19. Skill impact

What the AI skill (`design-ai-skill.md`) must say after 0.2.0. The generated parts come from the code;
the hand-written parts are listed here so I7 has a checklist.

**Generated** (A1): `sn` level 2 (§3) with handles, `sn.out`, `sn.report`, `sn.section`, `sn.count`, the
keyword plan calls; the header grammar with places, kinds and "not supported yet" kinds (`rights.ts`);
limits (keyword ≤ 43 characters, 20 output files / 5 MB, 2 000 result rows, output name pattern, 5-minute
script time, pages from 1); `std` 0.1.

**Hand-written:**
- *workflow-and-safety:* declare the smallest rights; `current` before folders; the user sets the
  policy in Settings → What scripts may do, and a script that needs more doesn't run (the Scripts tab
  says what); report script first; removals are listed and confirmed before Apply; every keyword apply
  can be undone with **Undo** (no note copies).
- *pitfalls:* reading doesn't count against the time limit, but a folder run reads ~120 ms per note
  (I0-7), so read keywords/titles/stars, not elements, across many notes; a script doesn't see its own
  planned changes; a rename or removal must name a keyword that is on that page; two changes to one
  keyword are an error, a repeated add is ignored; a note edited between Run and Apply refuses Apply;
  output files are written only if the run ends without an error; 0.1 scripts counted pages from 0.
- *errors-and-logs:* the refusal "This script needs more than SuperRunner allows: …", header errors
  ("line N: @add: write // @change …"), "page 0 doesn't exist: pages are 1 to N", the `policy:` and
  `declared:` log lines, trace lines.

**For the code:** limits live in one module (`src/domain/limits.ts`, from I2), exported, so the skill
generator and the code share one copy (`design-ai-skill.md` §4). `src/aiSkill/` (0.2.1) needs its own
ESLint layer entry.

## 20. As built: I2 (2026-11-29)

Output files and results. Checked off the device: TypeScript, ESLint, 102 Jest tests (O1, O3, O4, results,
limits), the release JS bundle, `SuperRunnerPaths` with kotlinc (7 tests, `outputFile` added).
Device test: `docs/dev/device-test-i2.md`.

- `src/domain/limits.ts`: every limit a script author meets, one copy (`SCRIPT_BUDGET_MS`, `MAX_CHANGES`,
  output files, results, keyword length); `scriptClock.ts`, `planRecorder.ts`, `rights.ts` re-export.
- `runner/outputs.ts` (`OutputCollector`): name and folder checks, 20 files / 5 MB, last write wins,
  `flush()` after a successful run, before the log is flushed; a failed run logs "N output files not
  written because the run failed". The own folder is the script's file-name slug (as in log names).
- `runner/results.ts` (`ResultsCollector`): rows, sections, counts; 2 000 rows kept, the rest counted
  and only in the log; every row also a `result` log line, counts as one `count` line at the end.
- `sn.section`, `sn.count`, `sn.report.add`, `sn.out.write`; `sn.note()` gains `path`, `folder`,
  `folderName`, `isCurrent` (the handle fields of §3; its methods come with I3).
- Native `writeOutput(folder, name, text)` (replaces, ≤ 5 MB, `Outputs/<folder>/<name>` only).
- Last run: tabs `Changes · Results · Log`, Results opens by itself after a run without changes but with
  results; the head lists the files written. Go to: `jumpToPage` for the open bound note, else
  `PluginFileAPI.openFile` (`noteFileApi.openNoteAt`), then the panel closes.
- Adding content elements is one kind, `elements` (§2.3).

## 21. User documentation (decided 2026-11-29, built with I2)

One set of pages, browsable on GitHub and shown by **?** in the plugin:

- `README.md`: for users first (what it is, what a script can do, install, safety, links), a short
  developer section last.
- `docs/user/*.md`: the user guide, short on purpose (the broad strokes and how the screens work;
  few people write scripts on the device). `index.md` lists the pages in groups.
- The AI skill (`skills/superrunner-scripting/`, I7) is the detailed reference for script authors;
  `writing-scripts.md` and the README point to it, and it reads fine on GitHub.
- In the plugin: `scripts/gen-user-docs.mjs` bundles `docs/user/*.md` into `src/generated/userDocs.ts`
  (committed; `npm run check` fails when it is out of date or a link between pages is broken). The **?**
  tab shows it with Kept GTD's help layout and Markdown pager (`ui/MarkdownBlocks.tsx`,
  `domain/markdownBlocks.ts`, `domain/helpLinks.ts`, `domain/textLineEstimator.ts`, adapted; no
  diagrams): topics on the left, the page on the right, links and ‹ Back, opening at the page for the
  tab "?" was tapped on (`domain/helpTopics.ts`).
- Rule (CLAUDE.md): a change a user would notice updates `docs/user/` in the same change, as a change a
  script author would notice updates the skill.


## 22. As built: I3–I7 (2026-11-29)

Built in one go, as asked. Checked off the device: TypeScript, ESLint, 151 Jest tests (M, K, S-L, the
example scripts, skill tests 2–5), `gen-user-docs`, `gen-std` and `gen-skill` checks, and
`SuperRunnerPaths` with kotlinc (9 tests). Device test: `docs/dev/device-test-0.2.md`.

**Storage roots (decided 2026-11-29).** Rights, the policy and the folder picker accept folders under
every standard folder of the device: `Note`, `Document`, `INBOX`, `EXPORT`, `SCREENSHOT`, `MyStyle`
(`limits.ts` `STORAGE_ROOTS`, the same list in `SuperRunnerPaths.kt`). `all` covers all of them. The
picker starts at the list of roots. Notes can be stored in any of them; reading other file types is not
part of 0.2.0.

**I3 reading across notes.** `sn.notes({folder, recursive = true})` checks the folder against the declared
reads (`placeCoversFolder` on `impliedReads`; `current` covers no folder), lists through the root-locked
native `listNotes` (≤ 5 000), and reads every page count up front, so `pageCount` is a plain field.
Handles are frozen and registered in a `WeakMap`, so `sn.report.add` and `sn.plan.*` accept them.
`runner/readCache.ts` keeps keywords, titles and stars per note for the run (failed loads aren't cached);
`elements()` is not cached. Reads go through `clock.hostCall`. Progress counts notes listed and read.

**I4 keyword changes.** `planRecorder.ts` checks synchronously (rights, page, length ≤ 43, no line breaks,
identical changes ignored) and at `finish()` against the keywords as the run read them: an add of an
existing keyword is ignored; rename/remove of a missing keyword fails with the keywords that are there;
two changes to one keyword fail naming the first line. The fingerprint per note holds, for each planned
page, its element count and keywords (`gates.ts` `noteFingerprint`). Gate W: removals need confirmation
(`confirm` state, "Remove and apply"); other notes need no open note unless elements are added; the
`WriteTicket` names notes and kinds (`elements`, `keyword-add`, `keyword-delete`).
`applyEngine.ts`: the undo journal is written first (no journal, no changes), then per note and page:
inserts (adds and rename targets), deletes (index looked up fresh before each delete, since indexes
shift), rectangles; the first failure stops the apply; the journal is rewritten with the results.

**I5 Undo.** `startUndo()` turns the applied keyword changes into their inverses as a new plan
(`undoOf`), with fingerprints taken now; it is reviewed and applied like any plan, and not limited by
the runner policy (it only touches notes of the applied plan). The undo journal of an undo is named
`undo-…`.

**I6 libraries.** `// @use` is parsed with the header; `prepareLibraries` resolves and checks before any
code runs (unknown name, library header, `@requires sn`, transform) and the Scripts tab shows the same
problem as "● error". Each library is evaluated once on the run's clock with the script's `sn` and its
own `sourceURL` (`sr-library-<name>.js`); its exports are frozen and wrapped so each call records the
calling script line. Reason: after an `await` inside a library the stack no longer shows the script, so
a change planned there is credited to the last script line that called the library (`via` names the
library line). A library unit is not stopped when its top level finishes (its functions run later); the
run cancels it with the script and when the script ends. `std` 0.1.0 is `src/stdlib/std.js`, bundled by
`gen-std`.

**I7.** Settings → Time limit (− / +, 1–30 minutes, `settings.json` `budgetMinutes`). The AI skill
(A1–A2): `skill-src/` (hand parts, `CHANGES.md`, `validate/main.js`), `scripts/gen-skill.mjs`,
`src/domain/snApiDocs.ts` (the API table the skill is generated from; skill test 2 compares it with the
real `sn`), generated `skills/` committed and checked in `npm run check`. `validate.js` is SuperRunner's
own `limits.ts`, `rights.ts` and `scriptHeader.ts` transpiled into one plain node file, plus checks for
unknown `sn` members, `@use`, forbidden globals and 0-based page loops. `ci/release-skill.yml` is to be
moved to `.github/workflows/`. `SN_API_LEVEL` lives in `limits.ts`.

**Protected notes (decided 2026-11-29, after the first folder run on the device).** A note locked with a
password answers every file call with "The file is encrypted and cannot be used". SuperRunner doesn't
try to read around it: `domain/protectedNotes.ts` recognises the refusal; the read cache remembers the
note as protected for the run and never asks again; `sn.notes()` leaves it out with one `info` line naming
it; handle reads of it fail with a clear message. Gate R refuses a protected open note; gate W stops before
any write if a planned note is protected by then. There is no SDK call to ask beforehand, so the first
read (the page count in `sn.notes()`) is the one refused call per protected note.

**Not in 0.2.0, as planned:** the skill export in the plugin (A3), personalisation (A4), user libraries.
