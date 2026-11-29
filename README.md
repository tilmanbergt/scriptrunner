# SuperRunner

A plugin for the Supernote (A5 X, A6 X and newer, with plugin support) that runs small JavaScript
scripts on your notes. A script reads a note and proposes changes; **nothing in your notes changes
until you have looked at the changes and tapped Apply**. Scripts can also list what they find and
write text files for you.

You don't need to know JavaScript: an AI assistant with the SuperRunner skill can write scripts for you
(see [Write scripts with AI](#write-scripts-with-ai)).

Status: **0.2.0**, being tested on the device ([design](docs/dev/history/technical-design-0.2.md)).

## What a script can do (0.2)

- Read the open note, or every note in folders you allow (in Note, Document, INBOX, EXPORT, SCREENSHOT,
  MyStyle): keywords, titles, five-stars, elements, file names and dates.
- Propose changes - add, rename and remove keywords anywhere it may; add rectangles to the open note -
  that you review note by note and apply. Removals are confirmed once more, and every keyword change
  can be undone with **Undo**.
- Report what it found: a Results list where each row opens the note at that page.
- Write `.txt`, `.md`, `.csv` or `.json` files to `EXPORT/SuperRunner/Outputs/`.
- Use the bundled `std` library for common jobs (finding pages, keyword spellings, dates).

Not possible yet: changing or deleting handwriting, text boxes or titles; adding anything but rectangles.

What a script may read and change is limited twice: by what its first lines declare, and by
**Settings → What scripts may do**, which you control.

## Documentation

The same pages are the plugin's help (**?**):

- [Overview](docs/user/index.md)
- [Getting started](docs/user/getting-started.md): install, folders, your first run
- [Scripts and runs](docs/user/scripts-and-runs.md): running, reviewing, applying, results, files
- [Scripts with settings (parameters)](docs/user/scripts-with-settings.md): Run…, filling in a script's settings (`// @param`), the Data folder
- [Settings](docs/user/settings.md): what scripts may do, tracing, the time limit
- [Writing scripts](docs/user/writing-scripts.md): the broad strokes, and writing scripts with an AI

For script authors, the AI skill in [skills/superrunner-scripting](skills/superrunner-scripting/SKILL.md)
is the full reference: every `sn` call ([api](skills/superrunner-scripting/references/api.md)), the
[header rights](skills/superrunner-scripting/references/header-and-rights.md),
[limits](skills/superrunner-scripting/references/limits.md), the
[std library](skills/superrunner-scripting/references/std.md),
[pitfalls](skills/superrunner-scripting/references/pitfalls.md) and
[error messages](skills/superrunner-scripting/references/errors-and-logs.md).

Example scripts: [examples/scripts](examples/scripts).

## Write scripts with AI

The skill `superrunner-scripting` teaches an AI assistant to write SuperRunner scripts carefully: it asks
what you want, declares the smallest rights, writes a report script before a changing one, and explains
how to run it. Three ways to use it:

- **Coding agents** (Claude Code, Codex, Cursor, Gemini CLI and others):
  `npx skills add tilmanbergt/scriptrunner --skill superrunner-scripting`
- **Claude or ChatGPT apps:** download `superrunner-scripting.zip` from the
  [latest release](https://github.com/tilmanbergt/scriptrunner/releases/latest) and add it as a skill.
- **Any chat:** give it [skills/superrunner-scripting.md](skills/superrunner-scripting.md) (also attached to
  each release), the whole skill in one file.

Then describe what you want in your own words, e.g. *"Rename the keywords 'gtd' and 'Gtd ' to 'GTD' in
all notes under Note/Work."* Save the script it writes in `EXPORT/SuperRunner/Scripts/` on the Supernote.
An assistant that can run code checks the script with the skill's `scripts/validate.js` first.

## Install

Until the first release with downloads, build the plugin yourself (Windows, PowerShell; Android SDK and
Node 18+):

```powershell
npm install
npm run check
.\buildPlugin.ps1
adb push build\outputs\superrunner.snplg /storage/emulated/0/MyStyle/
adb push examples\scripts\. /storage/emulated/0/EXPORT/SuperRunner/Scripts/
```

Then on the Supernote: **Settings → Plugins → Add plugin → SuperRunner**, and see
[Getting started](docs/user/getting-started.md).

## Safety in short

- Scripts never write to notes: they propose, you apply. Apply refuses if the note changed meanwhile.
- While a script runs, SuperRunner writes only inside `EXPORT/SuperRunner/`.
- A script gets only what it declares, and only if your settings allow it.
- Scripts are checked before and while they run: a script that tries to get around these rules
  (code built from text, SuperRunner's internals, changing JavaScript's built-ins) doesn't run, and the
  message says "This script tries to get around SuperRunner's checks." with the line.
- Nothing leaves the device (no network) and no files are deleted; the Supernote itself enforces both.
- The checks are strong layers, not a proof: read what a shared script declares and look at its changes
  before Apply. See [Scripts from others](docs/user/scripts-from-others.md).

## For developers

[CLAUDE.md](CLAUDE.md) has the working rules; designs and "as built" notes are in
[docs/dev/history](docs/dev/history); device test checklists in [docs/dev](docs/dev). The help pages are
`docs/user/*.md`; after editing them run `npm run gen-docs` (`npm run check` fails while
`src/generated/userDocs.ts` is out of date). The AI skill is generated from `skill-src/` and the code by
`npm run gen-skill`; `std` from `src/stdlib/std.js` by `npm run gen-std`.
