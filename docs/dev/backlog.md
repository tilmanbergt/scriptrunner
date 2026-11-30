# SuperRunner backlog (after 0.2.0)

Status: v4 (2026-11-30), set by Tilman. v2: text box sizing from Kept GTD, lasso and documents deprioritized. v3: geometry with optional custom userData (B16), from the InkStamp comparison. v4: "Next" with the follow-ups of the bundled examples (B17–B24). Versions are counted after 0.2.0: **x+1** is the first release after
it. Each item gets requirements and a technical design before code (CLAUDE.md). SDK names refer to
docs.supernote.com (API reference index, 140 entries). "Device check" = a question for that version's spike.

## Next: follow-ups of the bundled examples (2026-11-30)

From `docs/dev/history/technical-design-examples-and-parsing.md` (steps 1–5 built; §14 decisions). Before
the next release where marked.

| ID | Item | Notes and open questions |
|---|---|---|
| B17 | **Default policy: everything in the current note** (decided by Tilman, before release) | Defaults today: read the current note and add content elements to it. New: also **change and delete keywords** in the current note, and later every other change scripts can make there. Anything beyond the current note (folders, all notes) stays explicitly allowed in Settings. Effect: of the 12 examples, Mark pages and List text boxes run today; Date keyword, Copy keywords and Remove keywords would too (Remove keywords' default note is the open one); the 8 folder examples still need a folder allowed. Open: (1) an existing `runner-policy.json` equal to the old default: upgrade it, or keep it (the person may have chosen it)? (2) Deleting keywords in the current note without the extra "allow deletes?" confirmation, since Apply already confirms removals and Undo exists. (3) The first-start text and `docs/user/settings.md` ("The defaults: …") say what is allowed. Changes `defaultPolicy()` (`domain/policy.ts`) and `design-runner-policy.md`. |
| B18 | **Examples tab: a line when examples need more than allowed** | After B17 only folder examples are blocked. A line above the list when any example exceeds the policy: "Some examples read or change folders: Settings → What scripts may do." Small; can go with B17. |
| B19 | **"Allow what this script needs"** on a blocked script | One tap from "● too much" to a confirmation naming exactly what gets widened (e.g. "Change keywords in Note/Work"), then saved to the policy. Policy flow change: needs its own design (who may widen, what the confirmation says, deletes asking once more). |
| B20 | **Examples a later bundle drops** | Today they stay in `Scripts/Examples/` and their names are logged (decision 1). Options: overwrite with a stub whose `@desc` says it was removed, or a delete limited to `Scripts/Examples/` confirmed in Settings (FILE:DELETE). |
| B21 | **Optional `file` parameters** | `file` has no `optional`, so a script can't offer "or a list file". Small grammar change in `params.ts` (+ skill, docs); decide when a script needs it. |
| B22 | **"Copy to my scripts"** on an example | Saves the file-manager step: writes `Scripts/<name>.js` (a new name if it exists). Needs a native write into `Scripts/` limited to that (today only `Scripts/Examples/`). |
| B23 | **Device test for the examples** (step 6, before release) | Write `docs/dev/device-test-examples.md` and run it: first install; an update over an edited example; a copy under My scripts; the tab kept after Done and the faster return; Settings → Write examples again, and the Settings page still fitting on screen with the new section; every example run once. Also confirm `device-test-0.2.md` #27 (the file picker opens `Data/Examples`). Gradle unit test and `npm run check` pass (Tilman, 2026-11-30). |
| B24 | **Automated test for gen-examples refusing an example** (scenario E8) | Checked by hand only: a test that runs the generator on a copy with a broken example and expects exit 1 naming the line. |

## x+1: adding things to notes, note and element details

All items here only **add** to notes or **read**. They fit plan → review → apply unchanged.

| ID | Item | SDK | Notes and open questions |
|---|---|---|---|
| B1 | **Add text boxes**: `sn.plan.addTextBox(note, page, {rect, text, fontSize, bold, align})` | `insertText` (open note); text element (type 500) via `insertPageElements` / `PluginFileAPI.insertElements` (any note) | Kept GTD writes text boxes into closed notes this way. Each added element carries a SuperRunner `userData` marker (as Kept does) so it can be found again. Text boxes only in NOTE, not DOC. **Sizing: reuse Kept GTD's code** (see below). |
| B2 | **Make headings**: a title over a text box from the same plan, or over existing strokes or text boxes: `sn.plan.addHeading(note, page, {covers, style})` | Title element (type 100), `title.controlTrailNums` (Kept GTD `noteTitles.ts`) | Over a new text box: apply inserts the text box, reads it back by marker, then inserts the title (Kept's order). Titles only on the main layer. Style 1–4. |
| B3 | **Add links to pages** (and notes): `sn.plan.addLink(note, page, {rect, text, to: {note, page}})` | `insertTextLink` (main layer) | Use cases: table-of-contents page, "see also" links, index pages. Device check: link types besides page links (other notes, web?), and whether `insertTextLink` works on a closed note or only the open one. |
| B4 | **Add five-stars**: `sn.plan.addStar(note, page, {x, y, size})` | `insertFiveStar`; star element (type 800) | The index says `insertFiveStar` works on the **current page and layer**. Device check: inserting a star element into another page or a closed note with `insertPageElements` / `insertElements`. If not possible: stars only on the page on screen, or apply turns pages. |
| B5 | **Add stickers**: `sn.plan.addSticker(note, page, {sticker, x, y})` | `insertSticker`, `getStickerSize`, `generateStickerThumbnail` | Open: where scripts take stickers from (the device's sticker library, or a SuperRunner folder), and which read right covers that. Same "current page" question as B4. |
| B6 | **Note details on handles**: `note.type`, `note.machine`, `note.pageSize(page)` | `getNoteType`, `getFileMachineType`, `getPageSize` | Reads only; cached per run like `keywords()`. |
| B7 | **Element details**, first **link targets**: `note.links(page)` → `[{num, rect, text, to: {note, page} \| {url}}]`; title style and covered elements on title elements | `getElements` (`Link`, `Title`), `getElement`, `getElementNumList` | Reads only. First use case: report links whose target note or page no longer exists. |
| B16 | **Add geometry** (polygons, lines, circles, ellipses) with an optional custom `userData`: `sn.plan.addPolygon(note, page, points, {color, width, userData})`, `addLine`, `addCircle`, `addEllipse`; `addRect` becomes a polygon with a shortcut | Geometry element (type 700), `geometry.type` `GEO_polygon` / `straightLine` / `GEO_circle` / `GEO_ellipse`, via `insertPageElements` (open note) / `PluginFileAPI.insertElements` (any note) | Right: `@change elements` (no new kind). **Reuse InkStamp's code** (see below). First use case: InkStamp drawings in notes, one script per drawing (drawing data in the script) or one "Stamp" script with a `file` parameter. Open points below. |

**Text box sizing (B1, decided).** Kept GTD has already solved sizing; the technical design for B1 starts
from its code, adapted, not rewritten:
- `src/supernote/textboxMetrics.ts` + native `TextboxMetricsModule.kt`: real Android `StaticLayout` text
  heights, with the width adjustment calibrated on the device (the NOTE app wraps a little earlier).
- `src/storage/notePieceMetrics.ts`: max width + text → a text box rect that fits the content.
- `src/domain/pageFrame.ts`: A5 X reference pixels scaled to other page sizes (Manta, landscape); a box that
  would end past the page is left out, never clipped or moved.
- Kept's design docs: `technical-design-textbox-metrics.md`, `technical-design-launch-ready.md` §5.

For scripts this suggests `rect` with an optional height: given `{x, y, w}`, SuperRunner measures the text
and sets the height; a box that doesn't fit on the page is a recorder error naming the line.

**Geometry (B16).** Comes from comparing InkStamp with SuperRunner (2026-11-29): InkStamp only adds
polygons with a pen and `userData`, so for notes it can become scripts once B16 exists. InkStamp stays only
if inserting into documents (PDF margins) matters, since SuperRunner doesn't run from documents.
- **Reuse:** InkStamp `src/supernote/insertDrawing.ts` (create element 700 per path, `userData` set before
  insert, one `insertPageElements` call, one retry on 105, `saveCurrentNote`, recycle in `finally`) and
  `src/domain/inkstamp.ts` (pen colors, width mapping, `HOST_MIN_PEN_WIDTH`). Host facts in InkStamp's
  `docs/dev/supernote-host-facts.md`: `penWidth` must be ≥ 100; FILE:WRITE needed for inserts.
- **Pens for scripts:** `color` as a name (`black | darkGray | lightGray | white`, InkStamp's values
  0x00 / 0x9d / 0xc9 / 0xfe), `width` in page pixels mapped to `penWidth` with one factor (InkStamp's
  calibration test decides it), never below 100. Raw `penWidth` only if a use case needs it.
- **Custom `userData` is optional.** Given: a string, written to the element unchanged (length limit to
  decide, in `limits.ts`). Not given: SuperRunner's own marker only.
- **Open: one `userData` field, two users.** SuperRunner wants to mark its own adds for undo (see *Undo for
  adds*), the script wants its own value (InkStamp: `superchess:1:piece:bN`). Options: (a) an envelope,
  e.g. `sr1:<runId>|<script's value>`, with `note.elements()` returning only the script's part; (b) undo
  finds SuperRunner's adds by element number or uuid read back after the insert and stored in the undo
  journal, so `userData` stays wholly the script's. (b) keeps the script's value clean; device check: are
  element numbers stable after inserts, saves and closing the note?
- **Open: many elements in one change list.** A chess board is 34 polygons → 34 review rows. Proposed: calls
  with the same `why` on one page are one review row ("p. 3 + 34 shapes: Chess board M"), checked or
  unchecked together.
- **Limits:** points per polygon (InkStamp's grid has ~600; device check of a maximum), elements per plan
  (`MAX_CHANGES` counts elements or rows?).
- **Device checks:** geometry into a **closed** note with `PluginFileAPI.insertElements`; `straightLine`,
  `GEO_circle` and `GEO_ellipse` fields (center/radius/angle) as the host takes them; `userData` kept after
  lasso move, save as sticker and reopening (InkStamp S0 check 4).

**Undo for adds (decision needed for x+1).** The undo journal (0.2.0 §7.7) undoes an add by removing the
added element. Deleting elements is out of scope **for scripts**, but undo needs the apply engine to delete
**the elements SuperRunner itself added**, found by run id + `userData` marker (or element number, see B16),
never anything else. Proposed: allowed, engine-internal only, through the same ticket. Device check: does
`deletePageElements` / `deleteElements` need FILE:DELETE (keywords didn't, I0-3)?

**Placement.** Without a selection, a script has to compute where a text box, heading or link goes (from
existing elements, margins, page size). That is workable for "table of contents on a new page" or "heading
at the top", awkward for "make *this* a heading". See *Lasso* below.

## x+2: recognition

| ID | Item | SDK | Notes |
|---|---|---|---|
| B8 | **Handwriting → text** as a read: `note.recognize(page, nums)` or `page.text()`, opt-in, not cached across runs | `recognizeElements`, `cancelRecognize` | Slow per page: never implicit, never over a whole folder by default; counts as reading (doesn't use script time), Cancel stops it. |
| B9 | **First use case: text-box headings from handwritten headings** (U6) | B1 + B2 + B8 | Without deleting elements (out of scope), the handwriting **stays**: the recognized text box heading goes next to or above it, or the handwritten title is kept and only a keyword with the recognized text is added. Replacing handwriting needs element deletion, which comes back to this backlog only if deletes come in scope. |

## x+3: pages, notes, templates, layers

| ID | Item | SDK | Notes |
|---|---|---|---|
| B10 | **Insert pages** with a template: `sn.plan.insertPage(note, at, {template})` | `insertNotePage`, `getNoteSystemTemplates` | Use case: daily page with date heading and date keyword (with B1, B2). Page numbers after the insert shift: the plan must apply page inserts last per note, or renumber later changes. |
| B11 | **Remove empty pages**: `sn.plan.removePage(note, page)` with its own right `@delete pages` | `removeNotePage`, `getElementCounts`, `getKeyWords`, `getTitles` | Only pages that are **empty** at Apply (0 elements, no keywords, no titles; checked again in gate W), so undo is exact: re-insert an empty page with the same template at the same place. Removal confirmation as for keywords. |
| B12 | **Create notes**: `sn.plan.createNote(path, {template, portrait})` with a right `@create notes in folder:…` | `createNote` | Undo can't delete the note file (no native delete, FILE:DELETE). Proposed: undo lists created notes for the user to delete, or created notes are excluded from undo and the confirmation says so. |
| B13 | **Report templates**: `page.template` / `note.templates()` | `getNotePageTemplate`, `generateNoteTemplatePng` (PNG is out of scope) | Read only. Use case: "pages still on the old meeting template". |
| B14 | **Set template** | — | **No SDK function found** in the index to change an existing page's template. Only `insertNotePage(template)` for new pages. Check the detail pages / ask Ratta before designing. |
| B15 | **Layers**: read (`note.layers(page)`), add, rename/show/hide, reorder | `getLayers`, `insertLayer`, `modifyLayers`, `sortLayers` | `deleteLayers` and `clearLayerElements` delete content: out of scope with element deletion. Custom layers hold only strokes, pictures, text boxes and geometry (no titles, links, stars). |

## Out of scope for now

- **Moving and modifying elements** (`modifyPageElements`, `modifyElements`, `batchUpdatePageElements`).
- **Deleting elements** by scripts (`deletePageElements`, `deleteElements`, `replaceElements`, `clearLayerElements`, `deleteLayers`). Exception: undo of SuperRunner's own adds (x+1 decision above).
- **Pictures**: `insertImage`, PNG output (`generateNotePng`, previews, thumbnails).
- **Moving and deleting files** (decided 2026-11-29, from the Tidy comparison): that stays with Tidy, behind its
  native guards and review. Scripts can report candidates (notes with marker keywords, in archive folders,
  unchanged for months, mostly blank), with **Go to** in Results.

## Deprioritized

- **Documents (PDF, EPUB) as the starting point or as data** (`getCurrentDocText`, `getLastSelectedText`,
  `getMarkPages`, document keywords, the DOC text-selection button). A plugin opened from a document can't
  create or write into a note, so most "use what's in this document" cases don't lead anywhere useful.
  SuperRunner keeps refusing to run from a document (MVP S14).
- **Lasso-triggered scripts**: kept out for now (decided 2026-11-29). The notes below stay for later.

## Under consideration

### Lasso-triggered scripts (deprioritized, notes kept)

The SDK has a lasso toolbar button type and a full lasso API (`getLassoElements`, `getLassoRect`,
`lassoElements`, `getLassoText`, `getLassoTitles`, `getLassoLinks`, `saveStickerByLasso`, …). Idea: the
selection becomes a read place (`@read selection`), fixed when the button is tapped; scripts that declare
it appear in a small picker from the lasso menu; changes still go through review and apply.

Candidate use cases, mostly building on x+1:
- **Make this a heading** (B2) with the house style, plus a keyword with its text.
- **Selection's text box text as page keyword** (no recognition needed).
- **Link this to …** (B3): pick a target from a list (a note in a folder, a page with keyword X).
- **Collect to a note**: copy the selected strokes and text boxes into an inbox or project note (insert
  only; the original stays). Possibly via stickers (`saveStickerByLasso` + `insertSticker`).
- **Frame or star the selection** (B4, rectangles around `getLassoRect`).
- **Stamp here** (B16): a drawing placed at the lasso (InkStamp's planned S3).
- **Report on the selection**: element counts by type, text of the selected text boxes.
- **Translate selected text boxes** into a new text box below (needs internet, see next).

Open: whether review/apply feels too slow for one-tap actions; an "add-only changes on the selection apply
after one confirmation" mode would be a policy question.

### Script isolation: the parts not built yet

From `history/design-script-isolation.md` (X1, X2, X5 are in 0.2.0):
- **X4 policy guard:** an escaped script could call native `writePolicy`. Spike X0-4 first: can the
  plugin's native code show a dialog (prevent), otherwise detect a policy written outside Settings.
- **X3 unrestricted scripts** (`@unrestricted`, `sn.raw`, approval per script version): only when a real
  need appears; first ask whether a new `sn` call covers it.
- **X0-7:** does `ses` (lockdown, Compartment) run on Hermes? It would give each script its own global.
- Public "try to break it" thread once 0.2.0 is out.

### Internet access

Idea: scripts may send data and use the answer (translation, sync, look-ups). Mechanically small; the
**safety impact is the largest of any item**, so it gets its own design before it is scheduled:
- Today's guarantee "the worst a script can do is a wrong keyword, and that can be undone" becomes
  "a script can send any note it can read to any server". Data that has left can't be undone.
- SuperRunner declares no INTERNET permission, so today even a script that escapes `sn` can't reach the
  network (the host enforces it). Once the plugin has the grant, an escaped script could use `fetch`
  directly; then the isolation layers (design-script-isolation.md) are all that stands between a shared
  script and the network, and they are strong, not proven.
- Needed at least: `sn.net.fetch` only to hosts declared in the header (`@net api.deepl.com`) and allowed in
  the runner policy; a confirmation before the run naming the hosts and what the script reads; every request
  in the log (host, method, bytes, status), bodies optionally; a secret store for API keys in the private
  folder, never in scripts, outputs or logs; responses treated as data; request count and size limits.
- The translation example also needs B1 (translations as **new** text boxes), since modifying text boxes is
  out of scope.
