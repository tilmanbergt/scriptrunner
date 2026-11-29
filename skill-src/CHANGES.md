# Changes that matter to script authors

The top section is copied into the skill's SKILL.md as "What changed in this version". One line per change.

## 0.2.0

- Pages count from 1 (`sn.version` 2). 0.1 scripts counted from 0.
- Rights in the header: `@read`, `@change elements|keywords [in places]`, `@delete keywords [in places]`,
  `@output`; places `current`, `all`, `folder:<path>` in Note, Document, INBOX, EXPORT, SCREENSHOT, MyStyle.
- The runner policy (Settings → What scripts may do) limits every script.
- Reading across notes: `sn.notes()`, note handles with `keywords()`, `titles()`, `stars()`, `elements()`.
- Keyword changes: `sn.plan.addKeyword`, `renameKeyword`, `removeKeyword`; removals confirmed; Undo.
- Results and outputs: `sn.report.add`, `sn.section`, `sn.count`, `sn.out.write`.
- The bundled `std` library (`// @use std`).
- Time limit adjustable in Settings (1-30 minutes).
- Protected (encrypted) notes are left out of `sn.notes()` and never read or changed.
- The description (`// @desc`, may take several lines) is shown in full above the script.
