/**
 * The script API as documentation (design-ai-skill.md §3, AS-R2): one entry per member of `sn` and of a
 * note handle. The AI skill's references/api.md is generated from this table, and a test checks that
 * it names every member the real `sn` has and nothing more (skill test 2). Edit it in the same change
 * as src/runner/snApi.ts. Pure data.
 */

export interface ApiEntry {
  /** The member path below `sn` or below a note handle: "notes", "plan.addKeyword", "keywords". */
  key: string;
  /** How a script writes the call. */
  signature: string;
  /** What it returns. */
  returns: string;
  /** What it does, its errors and what it needs; plain sentences. */
  text: string;
  /** The header line it needs, if any. */
  needs?: string;
}

/** Members of `sn`. */
export const SN_API: ApiEntry[] = [
  {key: 'version', signature: 'sn.version', returns: 'number', text: 'The script API level: 2 since SuperRunner 0.2.0 (pages count from 1). 0.1 scripts (level 1) counted pages from 0.'},
  {
    key: 'params',
    signature: 'const {source, deep} = sn.params',
    returns: 'the values of the // @param lines (frozen)',
    text: 'What the person filled in before Run: text (trimmed), number and bool as they are; a folder as a path string like "Note/Work" (use it with sn.notes); a note as a note handle; a file as a file handle {name, path, folder, text()} where `await file.text()` reads the whole file (UTF-8, at most 1 MB). Fixed for the whole run. A script reads a file only through a file parameter.',
    needs: '// @param <name> <type> "<label>" [options]',
  },
  {key: 'note', signature: 'sn.note()', returns: 'note handle with .page', text: 'The open note, as a note handle (see below), plus `page`: the page that was open when the run started, from 1.'},
  {
    key: 'notes',
    signature: 'await sn.notes({folder, recursive = true})',
    returns: 'note handles, sorted by path',
    text: '`.note` files in a folder, like "Note/Work" or "Document/Scans". The folder must be one the script may read; `current` doesn\'t cover folders. Page counts are read up front. Protected (encrypted) notes are left out and named in the log. At most 5 000 notes.',
    needs: '// @read folder:<folder> (or a @change/@delete line on that folder)',
  },
  {key: 'elements', signature: 'await sn.elements(page, {type})', returns: '[{kind, num, layer, rect, text}]', text: 'The same as sn.note().elements(page, {type}).'},
  {key: 'log', signature: 'sn.log(...values)', returns: 'nothing', text: 'A line in the run log (Last run → Log). Objects are shown as JSON, shortened.'},
  {key: 'section', signature: 'sn.section(title)', returns: 'nothing', text: 'A heading in the Results tab and the run log; the rows and counts after it belong to it.'},
  {key: 'count', signature: 'sn.count(key, n = 1)', returns: 'nothing', text: 'Adds n to a named counter shown in the Results tab (per section).'},
  {
    key: 'report.add',
    signature: 'sn.report.add({note, page, text})',
    returns: 'nothing',
    text: 'A row in the Results tab. With a page (from 1), tapping the row goes there; `note` is a note handle (default: the open note). At most 2 000 rows; text is shortened to 500 characters.',
  },
  {
    key: 'out.write',
    signature: 'sn.out.write(name, text, {folder})',
    returns: 'the path it will be written to',
    text: 'A text file (any extension; write .txt, which the Supernote opens) written to EXPORT/SuperRunner/Outputs/<script>/ - or to the declared output folder - when the run ends without an error. The same name again replaces the text. At most 20 files and 5 MB per run.',
    needs: '// @output folder:<name> for a folder of its own',
  },
  {
    key: 'plan.addRect',
    signature: 'sn.plan.addRect(page, {x, y, w, h}, {why})',
    returns: 'nothing',
    text: 'Plans a rectangle (pixels) on a page of the open note. Content elements can only be added to the open note.',
    needs: '// @change elements',
  },
  {
    key: 'plan.addKeyword',
    signature: 'sn.plan.addKeyword(note, page, text, {why})',
    returns: 'nothing',
    text: 'Plans a keyword on a page. At most 43 characters, no line breaks. Adding a keyword the page already has, or the same add twice, is ignored.',
    needs: '// @change keywords [in <places>]',
  },
  {
    key: 'plan.renameKeyword',
    signature: 'sn.plan.renameKeyword(note, page, from, to, {why})',
    returns: 'nothing',
    text: 'Plans renaming a keyword on a page: `from` must be on that page exactly (else the run fails and names the keywords there). Applied as add `to`, then delete `from`, so a failure never loses the keyword.',
    needs: '// @change keywords [in <places>]',
  },
  {
    key: 'plan.removeKeyword',
    signature: 'sn.plan.removeKeyword(note, page, text, {why})',
    returns: 'nothing',
    text: 'Plans removing a keyword that is on that page. Removals are listed and confirmed before Apply, and can be undone with Undo.',
    needs: '// @delete keywords [in <places>]',
  },
  {key: 'use', signature: 'sn.use(name)', returns: 'the library\'s exports (frozen)', text: 'A library the header names with // @use. 0.2.0 has one: std.', needs: '// @use <name>'},
];

/** Members of a note handle (from sn.note() or sn.notes()). Handles are frozen; what they return too. */
export const NOTE_API: ApiEntry[] = [
  {key: 'name', signature: 'note.name', returns: 'text', text: 'The file name, like "2026-11-12 Kickoff.note".'},
  {key: 'path', signature: 'note.path', returns: 'text', text: 'The path below the storage root, like "Note/Work/Kunde A/2026-11-12 Kickoff.note".'},
  {key: 'folder', signature: 'note.folder', returns: 'text', text: 'The folder, like "Note/Work/Kunde A".'},
  {key: 'folderName', signature: 'note.folderName', returns: 'text', text: 'The last part of the folder, like "Kunde A".'},
  {key: 'mtime', signature: 'note.mtime', returns: 'Date', text: 'When the file was last changed.'},
  {key: 'pageCount', signature: 'note.pageCount', returns: 'number', text: 'Number of pages; pages are 1 to pageCount.'},
  {key: 'isCurrent', signature: 'note.isCurrent', returns: 'boolean', text: 'Whether this is the open note.'},
  {key: 'page', signature: 'sn.note().page', returns: 'number', text: 'Only on sn.note(): the page open at the start of the run, from 1.'},
  {key: 'keywords', signature: 'await note.keywords()', returns: '[{page, text}]', text: 'All keywords of the note, in file order. Read once per run (cached); fast.'},
  {key: 'titles', signature: 'await note.titles()', returns: '[{page, rect, style, covers}]', text: 'All titles (headings) of the note. Cached; fast.'},
  {key: 'stars', signature: 'await note.stars()', returns: '[page]', text: 'Pages with a five-star. Cached; fast.'},
  {
    key: 'elements',
    signature: 'await note.elements(page, {type})',
    returns: '[{kind, num, layer, rect, text}]',
    text: 'The elements on one page; `type` filters by kind. Not cached and slow across many notes: prefer keywords, titles and stars there.',
  },
];

/** Element kinds `elements()` reports (src/supernote/noteFileApi.ts ElementKind). */
export const ELEMENT_KINDS = ['stroke', 'title', 'picture', 'textbox', 'link', 'geometry', 'star', 'other'] as const;

/**
 * Globals a script must not use beyond the isolation rules (isolationRules.ts, which SuperRunner
 * refuses before a script runs): timers and Node's process. validate.js flags both lists.
 */
export const FORBIDDEN_GLOBALS = ['setTimeout', 'setInterval', 'process'] as const;

export {FORBIDDEN_IDENTIFIERS, FORBIDDEN_MEMBERS, RESERVED_PREFIX} from './isolationRules';
