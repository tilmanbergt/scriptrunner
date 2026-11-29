# SuperRunner backlog (after 0.2.0)

Status: v1 (2026-11-29), set by Tilman. Versions are counted after 0.2.0: **x+1** is the first release after
it. Each item gets requirements and a technical design before code (CLAUDE.md). SDK names refer to
docs.supernote.com (API reference index, 140 entries). "Device check" = a question for that version's spike.

## x+1: adding things to notes, note and element details

All items here only **add** to notes or **read**. They fit plan → review → apply unchanged.

| ID | Item | SDK | Notes and open questions |
|---|---|---|---|
| B1 | **Add text boxes**: `sn.plan.addTextBox(note, page, {rect, text, fontSize, bold, align})` | `insertText` (open note); text element (type 500) via `insertPageElements` / `PluginFileAPI.insertElements` (any note) | Kept GTD writes text boxes into closed notes this way. Each added element carries a SuperRunner `userData` marker (as Kept does) so it can be found again. Text boxes only in NOTE, not DOC. |
| B2 | **Make headings**: a title over a text box from the same plan, or over existing strokes or text boxes: `sn.plan.addHeading(note, page, {covers, style})` | Title element (type 100), `title.controlTrailNums` (Kept GTD `noteTitles.ts`) | Over a new text box: apply inserts the text box, reads it back by marker, then inserts the title (Kept's order). Titles only on the main layer. Style 1–4. |
| B3 | **Add links to pages** (and notes): `sn.plan.addLink(note, page, {rect, text, to: {note, page}})` | `insertTextLink` (main layer) | Use cases: table-of-contents page, "see also" links, index pages. Device check: link types besides page links (other notes, web?), and whether `insertTextLink` works on a closed note or only the open one. |
| B4 | **Add five-stars**: `sn.plan.addStar(note, page, {x, y, size})` | `insertFiveStar`; star element (type 800) | The index says `insertFiveStar` works on the **current page and layer**. Device check: inserting a star element into another page or a closed note with `insertPageElements` / `insertElements`. If not possible: stars only on the page on screen, or apply turns pages. |
| B5 | **Add stickers**: `sn.plan.addSticker(note, page, {sticker, x, y})` | `insertSticker`, `getStickerSize`, `generateStickerThumbnail` | Open: where scripts take stickers from (the device's sticker library, or a SuperRunner folder), and which read right covers that. Same "current page" question as B4. |
| B6 | **Note details on handles**: `note.type`, `note.machine`, `note.pageSize(page)` | `getNoteType`, `getFileMachineType`, `getPageSize` | Reads only; cached per run like `keywords()`. |
| B7 | **Element details**, first **link targets**: `note.links(page)` → `[{num, rect, text, to: {note, page} \| {url}}]`; title style and covered elements on title elements | `getElements` (`Link`, `Title`), `getElement`, `getElementNumList` | Reads only. First use case: report links whose target note or page no longer exists. |

**Undo for adds (decision needed for x+1).** The undo journal (0.2.0 §7.7) undoes an add by removing the
added element. Deleting elements is out of scope **for scripts**, but undo needs the apply engine to delete
**the elements SuperRunner itself added**, found by run id + `userData` marker, never anything else.
Proposed: allowed, engine-internal only, through the same ticket. Device check: does `deletePageElements` /
`deleteElements` need FILE:DELETE (keywords didn't, I0-3)?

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

## Under consideration

### Lasso-triggered scripts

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
- **Report on the selection**: element counts by type, text of the selected text boxes.
- **Translate selected text boxes** into a new text box below (needs internet, see next).

Open: whether review/apply feels too slow for one-tap actions; an "add-only changes on the selection apply
after one confirmation" mode would be a policy question.

### Internet access

Idea: scripts may send data and use the answer (translation, sync, look-ups). Mechanically small; the
**safety impact is the largest of any item**, so it gets its own design before it is scheduled:
- Today's guarantee "the worst a script can do is a wrong keyword, and that can be undone" becomes
  "a script can send any note it can read to any server". Data that has left can't be undone.
- SuperRunner declares no INTERNET permission, so today even a script that escapes `sn` can't reach the
  network. Once the plugin has the grant, an escaped script could use `fetch` directly; a host allowlist in
  `sn` is then a guardrail, not a wall (as with the globals, MVP §3.7).
- Needed at least: `sn.net.fetch` only to hosts declared in the header (`@net api.deepl.com`) and allowed in
  the runner policy; a confirmation before the run naming the hosts and what the script reads; every request
  in the log (host, method, bytes, status), bodies optionally; a secret store for API keys in the private
  folder, never in scripts, outputs or logs; responses treated as data; request count and size limits.
- The translation example also needs B1 (translations as **new** text boxes), since modifying text boxes is
  out of scope.
