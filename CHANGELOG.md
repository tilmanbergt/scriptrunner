# Changelog

## [0.1.0] - unreleased (device test pending)

### Added
- Scripts screen: the `.js` files in `EXPORT/SuperRunner/Scripts` with name, description, last run
  and a "● error" mark for scripts that wouldn't start; the selected script's source, what it reads
  and proposes, and Run.
- Running a script on the open note, with `sn.note()`, `sn.elements(page, {type})`, `sn.log()` and
  `sn.plan.addRect(page, rect)`. async/await works; scripts stop after 5 minutes of
  their own time or on Cancel, even in a busy loop. Time spent reading the note for the script
  doesn't count.
- Progress while a script runs: "Running… 0:42 · page 37 of 300 read".
- Review: uncheck changes, see a change's details, Select all/none, Discard, Apply N changes.
- Apply writes the checked changes into the open note, page by page, and shows ✓ / – / ✗ per change
  with "Go to p. N". Apply refuses when another note is open, writing isn't allowed, or the note
  changed on a page it would write since the run (and says which page).
- Settings tab with "Trace every sn call in the run log" (saved in `EXPORT/SuperRunner/settings.json`).
- Last run screen: the run's log, the proposed changes and the result of Apply. Every run's log is saved to
  `EXPORT/SuperRunner/Logs/<date>_<time>_<script>.log`.
- First start: what SuperRunner reads and writes, before the Supernote asks for reading and writing.
- Help ("?").
