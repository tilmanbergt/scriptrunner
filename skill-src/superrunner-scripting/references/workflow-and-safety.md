# Workflow and safety

## Talking to someone who doesn't program

- Ask about the result, not the code: "When it's done, what should be different in your notes?"
- Ask for real examples: two or three keyword spellings, a folder path as the device shows it
  ("Note/Work/Kunde A"), a file name with a date.
- Say what the script will **not** touch. People worry about losing handwriting; a SuperRunner script
  can't change or delete handwriting, text boxes or titles in this version.
- Put everything they may want to change into `// @param` settings (header-and-rights.md): they fill them in
  on the device before each run, with their last values kept. Constants in an "edit these lines" block are
  for things that never change.
- Lists they keep (a spelling list, words to remove) go into a plain `.txt` file in
  `EXPORT/SuperRunner/Data/`, picked with a `file` setting and read with `std.parseLines`,
  `std.parseMapping` or `std.parseKeyValues`: they can edit it on the Supernote without touching the
  script. Use .csv or .json only for files made on a computer.

## Safe order of steps

1. **Report first.** For any change across many notes, write a script that only reports: `sn.report.add`
   rows (tap a row to jump to the page) or `sn.log` lines. Rights: `@read` only.
2. **Try on a copy.** Suggest copying a few notes into a test folder (e.g. `Note/SuperRunner-Test`) and
   pointing the script there first.
3. **Then the change script**, with the smallest rights: `@change keywords in folder:Note/Work`, not `all`.
4. **Review on the device.** After Run, Last run shows every proposed change, grouped by note, each with
   its script line and the `why` text the script gave. The person can untick single changes or whole notes.
5. **Apply.** Removals are listed once more and must be confirmed. Before writing, SuperRunner checks that
   no note changed since the run; if one did, Apply is refused and they run the script again.
6. **Undo.** Every keyword apply writes an undo journal first (`EXPORT/SuperRunner/Undo/`). Last run → **Undo**
   proposes the reverse changes as a new plan, reviewed and applied the same way. SuperRunner makes no copies
   of notes (they can be hundreds of MB).

## Rights and the runner policy

A script's header declares what it may do; SuperRunner's **Settings → What scripts may do** (the runner
policy) says what any script may do. A script that declares more than the policy allows doesn't start, and
the Scripts tab says what is missing. The defaults: read the open note, add content elements to it, write
output files to its own folder. Keyword changes, deletions and folders must be allowed by the person in
Settings first - tell them so, and which line to allow.

Never suggest loosening the policy more than the script needs (e.g. `all` when one folder will do).
With a `folder` setting and `@read param:source`, the person picks the folder at Run, inside what the
policy allows; that is usually better than naming a folder in the header.

## Checked scripts: what SuperRunner refuses

Every script is checked before it runs, and again while it runs (people share scripts, and the person
running one usually doesn't read it). Write plain JavaScript that talks to the device only through `sn`:

- Never use `Function`, `eval`, `globalThis`, `global`, `window`, `self`, `require`, `Reflect`, `Proxy`,
  names starting with `__`, or the properties `.constructor`, `.prototype`, `.__proto__`, `.caller`,
  `.callee`. Don't assign to globals; declare your own variables with `let`/`const`. Getters,
  generators, `Map`/`Set`, `JSON`, `Object.keys` and the like are fine; `class` isn't (the device's
  engine refuses it): use functions and plain objects.
- A script that breaks these rules doesn't run. The message starts with "This script tries to get around
  SuperRunner's checks." and names the line. A shared script with that message should not be used.
- If a task seems to need direct access to the device, it can't be done with a script in this version: say
  so, and suggest asking for a new `sn` call instead of working around `sn`.
- Built-in objects are frozen while scripts run: `Array.prototype.x = …` fails. Setting `toString`,
  `name` or `message` on your own objects and errors works.
- A script nobody has run yet in its current version is marked **new** in the Scripts tab, with a hint to
  read what it declares. When you hand someone a script, tell them what its header declares and why.

## Output files

`sn.out.write` writes text files into `EXPORT/SuperRunner/Outputs/<script>/` when the run ends without an
error. Good for indexes and lists the person wants to read or keep.

- **Write `.txt`.** The Supernote's text editor opens only `.txt` files, and SuperRunner's Outputs tab shows
  every output as plain text, line by line. Markdown goes into a `.txt` as it is (`report.txt`, not
  `report.md` or `report.md.txt`): Obsidian sync turns `.txt` into `.md`. Keep lines short and the Markdown
  simple, so it reads well as plain text.
- Use another extension (any, like `.csv`, `.json`, `.html`) only when the person asks for it or the file is
  for another program, such as a `.csv` for a spreadsheet.
- A script can be saved as `name.js.txt` so the person can open and edit it in the Supernote's text editor.
  Offer that when they want to change a script on the device. `.js` and `.js.txt` both run.
