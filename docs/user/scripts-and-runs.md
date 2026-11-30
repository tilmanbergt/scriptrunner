# Scripts and runs

## The Scripts tab

The left side lists the scripts in two tabs: **My scripts**, the ones in `EXPORT/SuperRunner/Scripts/`, and
**Examples**, the ones SuperRunner comes with, in `Scripts/Examples/`. Tap **Reload** after copying new
scripts. The right side shows the chosen script: its description, the note it will run on, what it may do,
and its code.

The examples are replaced when SuperRunner is updated, and with **Settings → Write examples again**. To
change one, copy it from `Scripts/Examples/` to `Scripts/` with the file manager and edit the copy on a
computer. The Supernote's text editor opens only `.txt` files: name the copy `….js.txt` (for example
`find-pages.js.txt`) to edit it on the Supernote. SuperRunner runs both `.js` and `.js.txt` scripts. The
copy is then under My scripts.

- A script runs on the note that is open when you tap **Run** (the current note). Scripts that may read
  folders can also read every note in them.
- "● error" means the script can't start (a mistake in its code or header, or a library SuperRunner
  doesn't have); the reason is shown. A reason that starts with "This script tries to get around
  SuperRunner's checks" means the script uses something scripts may not use: see
  [Scripts from others](scripts-from-others.md).
- "new" means the script hasn't run on this device in this version yet: read what it declares first.
- "N warnings" on the right means the script may not do what it reads, because on the Supernote `let` and
  `const` act like `var` (see [Writing scripts](writing-scripts.md)). It still runs; the warnings are also
  at the start of its run log.
- **Run…** instead of Run: the script asks for [settings](scripts-with-settings.md) first.
- "● too much" means it needs more than [Settings](settings.md#what-scripts-may-do) allow; the reason is
  shown, and **Settings** takes you there. It doesn't run until you allow it.

## Last run

While a script runs, the head shows its time and what it has read: "Running… 0:42 · page 37 of 300 read",
or "note 120 of 626 read" when it reads a folder. **Cancel** stops it. A script stops by itself after
5 minutes of its own time, or what you set in [Time limit](settings.md#time-limit).

After the run, Last run has three tabs:

- **Changes**: what the script proposes. Nothing has changed yet.
- **Results**: what the script found, one row per finding. **Go to p. N** opens the note at that page.
- **Log**: everything the run did, also saved in `EXPORT/SuperRunner/Logs/`. While a script runs, it
  shows only the newest lines, so watching doesn't slow the run; the whole log appears when it ends.

## Reviewing and applying

- Changes are grouped by note. Each change, and each note, has a checkbox: uncheck what you don't want.
  Tap a row to see its details on the right: the note, the page, before and after, and why the script
  proposes it.
- **Apply N changes** writes the checked changes. **Discard** drops them.
- If the plan removes keywords, Apply lists them once more: **Remove and apply** or **Cancel**.
- After Apply, each change shows ✓ applied, – skipped, ✗ failed or · not applied. **Go to p. N** opens
  the first changed page.

Apply refuses, and changes nothing, when:

- the script adds content elements and another note is open: open the note the script ran on;
- a note changed since the run on a page the plan would change (new strokes, other keywords): run the
  script again;
- the [settings](settings.md#what-scripts-may-do) no longer allow the change.

## Protected notes

Notes locked with a password are never read or changed. A script reading a folder skips them, and the
log names them. SuperRunner doesn't run on a protected open note.

## Undo

Before SuperRunner changes keywords, it writes an undo journal to `EXPORT/SuperRunner/Undo/`. After Apply,
**Undo** proposes the opposite changes - removed keywords back, added ones removed, renames reversed - as a
new plan that you review and apply like any other. SuperRunner makes no copies of your notes.

## Files a script writes

A script can write text files for you, for example a list of all text boxes. Most write `.txt`, which the
Supernote's text editor opens. They go to `EXPORT/SuperRunner/Outputs/<script name>/` and are written only
when the script ends without an error. Last run lists the files written; tap one to see it in the
[Outputs](data-and-outputs.md) tab.

## When something goes wrong

- The message names the line of the script, for example "Error on line 4: …".
- The **Log** tab and the log file show every step. For more detail, switch on
  [Trace every sn call](settings.md#run-log).
