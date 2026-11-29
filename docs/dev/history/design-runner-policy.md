# Design: runner policy (the user's ceiling on what scripts may do)

Status: DRAFT v1 (2026-11-29), for iteration 2. Adopted for 0.2.0 with the amendments in `technical-design-0.2.md` §2.3. Builds on the implemented MVP
(`docs/dev/history/technical-design-mvp.md`, called "MVP design" here) and goes together with the
script-declared rights (MVP design §8) and the use cases (claude.ai project "Supernote Script Runner
Plugin", `claude/use-cases-and-example-scripts.md`).

## 1. Idea

Two sides decide what a run may do:

- **The script declares** what it needs (`// @read`, `// @change`, …), like a plugin declaring permissions.
- **The user sets a runner policy**: what SuperRunner as a whole may do right now, independent of any script.

A script runs only if **everything it declares fits inside the policy**. If it needs more, the runner
refuses it before any script code runs and says what is too much. It doesn't trim the rights and it
doesn't offer to widen them for one run: widening means changing the policy, on purpose, in Settings.

The run then gets exactly what the script declared (MVP design L2), never the whole policy. The
policy is a ceiling, not a grant.

## 2. Requirements

**P-R1** The policy has the same rights as a script header: read, change, delete, output.
Each right lists the places it applies to and, for change and delete, the kinds.

**P-R2** `current` is a place in the policy too. It means "whatever note is open when Run is tapped".

**P-R3** A script declaring `current` fits a right if the policy has `current` for that right, **or** the
bound note lies inside a folder the policy allows for that right, or the policy has `all`. So whether it
fits can depend on the open note, and is decided at Run, after the note is bound.

**P-R4** A script that doesn't fit doesn't run. The message names each excess in plain words.

**P-R5** The policy is checked again at Apply. If it was narrowed in the meantime so that the
script no longer fits, nothing is applied and the plan stays.

**P-R6** Without a stored policy (first start of iteration 2, a lost or broken file), the policy is the MVP
scope: read current, change elements in current, nothing else. Never `all`.

**P-R7** Only the user changes the policy, in Settings, while no script runs. Scripts can't read or change
it through `sn`.

**P-R8** Every run log records the policy in effect, so a later reader knows what was allowed.

## 3. Rights grammar (header and policy)

Iteration 2 settles the header grammar. It replaces the concept doc's `@add` / `@modify` and gives the
use-cases doc's `@change` / `@delete` a place:

```js
// @read    current, folder:Note/Work
// @change  keywords, elements in current
// @change  keywords in folder:Note/Work/Projects
// @delete  keywords in folder:Note/Work
// @output  folder:keyword-index
```

- **Places:** `current` | `folder:<path below the storage root>` (includes subfolders) | `all` (every note).
- **Kinds:** change: `elements` (adding content elements of any sort: shapes, handwriting, text boxes, pictures), `keywords`; delete: `keywords`, `elements` (later). Amended 2026-11-29: `rect`, `textboxes`, `titles` became `elements`.
- `in <places>` is optional; without it the place is `current`.
- A right can appear on several lines; the lines add up.
- **Output** places are folders below `EXPORT/SuperRunner/Outputs/` (the native root lock allows no other).
  `current` and `all` aren't valid there.
- **Implied reads:** places a script changes or deletes in count as read places too (planning a change
  needs reading). They are checked against the policy's read right as well.
- Not declared → read current, nothing else (as in the MVP concept).

The policy is stored and shown in the same shape: per right a list of `{kinds, places}` entries.

```json
{
  "version": 1,
  "read":   [{ "places": ["current", "folder:Note/Work"] }],
  "change": [{ "kinds": ["elements", "keywords"], "places": ["current"] },
             { "kinds": ["keywords"], "places": ["folder:Note/Work"] }],
  "delete": [],
  "output": [{ "places": ["folder:keyword-index"] }]
}
```

## 4. Fit rules

All in `src/domain/policy.ts`, pure.

**Paths.** Normalised before any comparison: forward slashes, no trailing slash, no `.` or `..` (a path
with `..` is invalid, the header or policy entry is rejected), compared **by segment** and case-sensitively
(`Note/Work` covers `Note/Work/Projects`, not `Note/Workshop`).

**One declared place against the policy places of the same right (and kind):**

| Declared | Fits if the policy has … | Decided |
|---|---|---|
| `all` | `all` | always |
| `folder:X` | `all`, or `folder:Y` with X inside Y | always (`current` never covers a folder) |
| `current` | `current`, `all`, or `folder:Y` with the bound note inside Y | at Run; before binding: `depends` |

**A declared entry `{kinds, places}`** fits if, for every kind and every place, some policy entry of the
same right contains that kind and covers that place. Entries combine: kind `elements` may be covered by one
policy entry and `keywords` by another.

**Result:**

```ts
type Fit =
  | { kind: 'fits' }
  | { kind: 'depends'; on: Excess[] }   // only 'current' items, before a note is bound
  | { kind: 'exceeds'; excess: Excess[] };

interface Excess { right: 'read'|'change'|'delete'|'output'; kind?: string; place: Place;
                   reason: 'not-allowed' | 'current-outside-allowed-folders'; }

function fitsPolicy(declared: Rights, policy: Policy, boundNote?: string): Fit;
function describeRights(r: Rights): string[];   // plain words, shared by header consent, policy screen, errors
function describeExcess(e: Excess, boundNote?: string): string;
```

Examples of `describeExcess`:
- "deletes keywords, but SuperRunner allows no deletes."
- "changes keywords in all notes, but SuperRunner allows keyword changes only in Note/Work."
- "changes the current note (Inbox/Call.note), but SuperRunner allows adding content elements only in the current
  note… *(fits)*" / "…only in Note/Work, and Inbox/Call.note isn't in it."

## 5. Where it is checked

The MVP design's layers get a fifth one, checked before L2 is built:

| Layer | What it guards | Where |
|---|---|---|
| **L5 Runner policy** | Whether this script may run at all with what it declares | `domain/policy.ts` (rules), `runner/gates.ts` (gate R, gate W), Scripts list (hint) |
| L2 Script scope | What this run may read and change: exactly what the script declared | `runner/scopeGuard.ts`, unchanged |
| L1, L3, L4 | unchanged | |

**5.1 Scripts list (hint only).** Each row computes `fitsPolicy(declared, policy, currentNoteOrUndefined)`:
- `fits` → normal row.
- `depends` → caption "only on notes in Note/Work" (built from the policy's folders for that right).
- `exceeds` → caption "needs more than allowed: deletes keywords"; **Run** disabled; the detail panel lists every excess
  and a **Settings** pill.

**5.2 Gate R**, new step right after binding the note (MVP design §3.3 step 1) and before the read grant:

1. Parse the header → `declared` (a parse error refuses the run with the line number).
2. Load the policy (§6).
3. `fitsPolicy(declared, policy, boundNote)`. `exceeds` → the run doesn't start, Last run shows
   "This script needs more than SuperRunner allows:" + each excess + **Settings** pill. No script code runs,
   no log file (as with a refused read grant, MVP S1).
4. Consent per script hash (MVP design §8) only after the fit check, so the user is never asked to approve
   a script that can't run anyway.
5. `resolveScope(declared, boundNote)` as before; `current` becomes the bound note's path.

**5.3 Gate W**, new first step:

- Load the policy again and run `fitsPolicy(declared, policy, plan.note)`.
- `exceeds` → nothing applied, plan stays, "SuperRunner's settings changed since the plan was made: …"
  + each excess. Restoring the policy makes Apply possible again.
- The per-change re-check against the script scope (MVP design §3.4.3 step 1) stays.

The concept doc's "outside permissions" section with a widen-for-this-run option is dropped: a change
outside the script's scope stays not applicable, a script outside the policy doesn't run.

## 6. Storage and editing

**Store.** One JSON file `runner-policy.json` in the plugin's **private folder** (not in
`EXPORT/SuperRunner/`, which a script that escapes `sn` could reach through file sync or the user by
accident). Native functions in `SuperRunnerFile`:

```kotlin
readPolicy(): String?          // null if missing
writePolicy(json: String): Boolean   // atomic write; size ≤ 16 KB
```

`src/supernote/policyStore.ts`: `loadPolicy()` parses and validates (`domain/policy.ts parsePolicy`); a
missing, unparsable or invalid file → `DEFAULT_POLICY` (= MVP scope) plus one line in the app log and a
status line in Settings ("Settings were reset: the saved file couldn't be read"). `savePolicy()` refuses
unless the phase is `idle` or `review` (writeLock), so a running script's call path can't write it.

Honest limit, as in MVP design §3.7: this binds SuperRunner's own code. A hostile script that escapes
`sn` could call the native module directly. For the user's own scripts the policy is a guardrail against
running the wrong script; real enforcement against hostile scripts needs the isolated mode that is
still open.

**Edit.** Settings tab, new section **What scripts may do**, one block per right:

```
Read      Current note · Note/Work                       [Edit]
Change    Rectangles, keywords: current note             [Edit]
          Keywords: Note/Work
Delete    Nothing                                        [Edit]
Output    Outputs/keyword-index                          [Edit]
```

[Edit] opens a pane: places as rows (Current note toggle, All notes toggle, folders with ✕, **Add folder**
through Kept's `FileBrowserPane` rooted at `Note/`), kinds as checkboxes for change and delete. All lists
paged, no scrolling (MVP design §3.9). **Save** writes the file; widening delete shows one confirmation
("Scripts will be allowed to delete keywords in Note/Work. Each delete still asks before Apply.").

Editing is possible while a plan waits in review; gate W then checks the new policy (§5.3).

**Host grants.** The policy can't give more than the host allows. When it allows any delete,
`PluginConfig.json` declares FILE:DELETE (iteration 2) and gate W asks for it as in MVP design §3.4.3
step 3. Settings shows a line when the policy allows changes but FILE:WRITE is refused.

## 7. Run log

Header gets two lines:

```
policy: sha256 9c2e…  read current, Note/Work · change elements, keywords current; keywords Note/Work · delete none · output keyword-index
declared: read current · change keywords current
```

A refused run (§5.2 step 3) writes no file; Last run shows the same text.

## 8. Files

- `src/domain/policy.ts`: types `Place`, `Rights`, `Policy`, `DEFAULT_POLICY`, `parsePlace`, `normalisePath`,
  `parsePolicy`, `fitsPolicy`, `describeRights`, `describeExcess`
- `src/domain/scriptHeader.ts`: the grammar of §3 (shared parser for places and kinds with `policy.ts`)
- `src/supernote/policyStore.ts`; `SuperRunnerFileModule.kt` `readPolicy` / `writePolicy`
- `src/runner/gates.ts`: steps of §5.2 and §5.3
- `src/screens/SettingsScreen.tsx` section + `src/screens/PolicyEditPane.tsx`
- `src/screens/ScriptsScreen.tsx`: fit caption and disabled Run
- `docs/user/permissions.md`: policy vs. script rights, `current`, the guardrail sentence

## 9. Test scenarios

P1 **Fits.** Policy read current; script without header → runs as in the MVP.

P2 **Exceeds.** Policy delete none; script `@delete keywords` → Run disabled on the list; forcing gate R
refuses it, no script code runs, no log file, Last run names "deletes keywords".

P3 **Current allowed in general.** Policy change elements in `current`; script `@change elements` → runs on any note.

P4 **Current only through a folder.** Policy change keywords in `folder:Note/Work` (no `current`); script
`@change keywords in current`:
- on `Note/Work/Plan.note` → runs;
- on `Note/Inbox/Call.note` → refused: "…only in Note/Work, and Note/Inbox/Call.note isn't in it";
- on the list before a note is known → caption "only on notes in Note/Work".

P5 **Current doesn't cover a folder.** Policy read `current`; script `@read folder:Note/Work` → refused,
also when the open note is inside Note/Work.

P6 **Segment match.** Policy `folder:Note/Work`; script `folder:Note/Workshop` → refused;
`folder:Note/Work/Projects` → fits.

P7 **Implied read.** Policy read current, change keywords in `folder:Note/Work`; script `@change keywords in
folder:Note/Work` (no `@read`) → refused: reads Note/Work, but reading is allowed only for the current note.

P8 **Kinds split over entries.** Policy change elements in current + keywords in current (two entries);
script `@change elements, keywords` → fits.

P9 **Narrowed before Apply.** Plan made with change keywords allowed; user removes keywords from the policy;
Apply → nothing applied, plan stays, message names the excess; restoring the policy → Apply works.

P10 **Broken policy file.** Unparsable `runner-policy.json` → MVP scope in effect, status line in Settings,
a script declaring `@read all` is refused.

P11 **No policy write while running.** `savePolicy` during phase `running` → refused, file unchanged.

P12 **Invalid paths.** Header `folder:Note/../Private` → parse error naming the line; the policy editor
can't produce such a path.

P13 **Log.** Every run log has the policy and declared lines of §7.

Jest for P1–P13 except the device parts; P11 also as a Kotlin/JS integration check on the device.

## 10. Open points

1. Keep per-script consent (MVP design §8) next to the policy, or replace it by a one-time "this script
   declares …" notice, since the policy is the real consent?
2. Should a `folder:` in the policy also allow `current` notes **below** it only, or should there be a way to
   exclude a subfolder (`!folder:Note/Work/Private`)? Not in v1.
3. Output places: per script subfolder by default (`Outputs/<script>/`) so `@output` can be omitted?
4. Should the Scripts list offer "Allow what this script needs" as a shortcut into the policy editor,
   pre-filled with the excess (still an explicit Save)?
