# SuperRunner

A plugin for the Supernote (A5 X, A6 X and newer, with plugin support) that runs small JavaScript
scripts on your notes. A script reads a note and proposes changes; **nothing in your notes changes
until you have looked at the changes and tapped Apply**. Scripts can also list what they find and
write text files for you.

You don't need to know JavaScript: an AI assistant with the SuperRunner skill can write scripts for you
(see [Write scripts with AI](#write-scripts-with-ai)).

**[Read the full help](docs/user/index.md)** - the same pages the plugin shows under **?**, readable here
on GitHub - and the [guidelines for script writers](#for-script-writers-the-ai-skill) (the AI skill). All
pages are [listed below](#help).

Status: **0.2.0**, being tested on the device ([design](docs/dev/history/technical-design-0.2.md)).

## What a script can do (0.2)

- Read the open note, or every note in folders you allow (in Note, Document, INBOX, EXPORT, SCREENSHOT,
  MyStyle): keywords, titles, five-stars, elements, file names and dates.
- Propose changes - add, rename and remove keywords anywhere it may; add rectangles to the open note -
  that you review note by note and apply. Removals are confirmed once more, and every keyword change
  can be undone with **Undo**.
- Report what it found: a Results list where each row opens the note at that page.
- Write `.txt`, `.md`, `.csv` or `.json` files to `EXPORT/SuperRunner/Outputs/`.
- Ask you for inputs before each run (**Run…**): a folder, a note, a file, a word, a number, a switch.
  The settings panel remembers the last values, and a folder you pick can be exactly the folder the script
  may read. Lists a script uses (say a table of keyword spellings) live as .csv or .json files in
  `EXPORT/SuperRunner/Data/`. See [Scripts with settings (parameters)](docs/user/scripts-with-settings.md).
- Use the bundled `std` library for common jobs (finding pages, keyword spellings, dates, reading CSV and JSON).

Not possible yet: changing or deleting handwriting, text boxes or titles; adding anything but rectangles.

What a script may read and change is limited twice: by what its first lines declare, and by
**Settings → What scripts may do**, which you control.

## Help

The full user guide, page by page. These are the same pages the plugin shows under **?**:

- [Overview](docs/user/index.md): the tabs at a glance, and all pages
- [Getting started](docs/user/getting-started.md): install, folders, your first run
- [Scripts and runs](docs/user/scripts-and-runs.md): running, reviewing, applying, Undo, results, files
- [Scripts with settings (parameters)](docs/user/scripts-with-settings.md): Run…, filling in a script's settings (`// @param`), picking folders and files, the Data folder
- [Scripts from others](docs/user/scripts-from-others.md): what SuperRunner guarantees, and what to look at first
- [Settings](docs/user/settings.md): what scripts may do, tracing, the time limit
- [Writing scripts](docs/user/writing-scripts.md): the broad strokes, and writing scripts with an AI

### For script writers (the AI skill)

The guidelines an AI assistant follows when it writes scripts for you, and the full reference. They are
written for an AI but read fine for people too:

- [The skill: how to write a SuperRunner script](skills/superrunner-scripting/SKILL.md): the workflow, the hard rules, what changed
- [Workflow and safety](skills/superrunner-scripting/references/workflow-and-safety.md): asking what someone wants, report first, smallest rights, settings instead of constants
- [Header and rights](skills/superrunner-scripting/references/header-and-rights.md): `@read`, `@change`, `@delete`, `@output`, `@use`, `@param` and `param:` places
- [The sn API](skills/superrunner-scripting/references/api.md): every call, including `sn.params` and file handles
- [The std library](skills/superrunner-scripting/references/std.md): helpers for finding pages, keywords, dates, CSV and JSON
- [Limits](skills/superrunner-scripting/references/limits.md): time, sizes, counts, names
- [Pitfalls](skills/superrunner-scripting/references/pitfalls.md): what trips scripts up on the device
- [Errors and the run log](skills/superrunner-scripting/references/errors-and-logs.md): every message, what it means, what to fix
- [Example scripts](examples/scripts), also in the skill with a line on what each shows
- [The whole skill in one file](skills/superrunner-scripting.md), for chat apps without skills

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
- A script gets only what it declares, and only if your settings allow it. A folder or note you pick in
  a script's settings is checked against your settings too; files are read only when you pick them.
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
