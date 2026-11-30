# Writing scripts

A script is a plain JavaScript file in `EXPORT/SuperRunner/Scripts/`. It talks to your notes only
through `sn`, and it can't change a note itself: it proposes changes, and you apply them.

## A script in short

```js
// @name Frame every page
// @desc Proposes a small rectangle on every page.
// @change elements

const { pageCount } = sn.note();
for (let p = 1; p <= pageCount; p++) {
  sn.plan.addRect(p, { x: 20, y: 20, w: 100, h: 100 });
}
```

- The first lines say its name and what it needs: `// @read`, `// @change`, `// @delete`, `// @output`.
  Without them a script may only read the current note.
- Pages count from 1, as on the device.
- `sn.note()` is the open note, `sn.notes({folder})` the notes in a folder; a note gives its
  `keywords()`, `titles()`, `stars()` and `elements(page)`. `sn.report.add(...)` adds a result row,
  `sn.out.write(...)` writes a file, `sn.plan....` proposes a change, `sn.log(...)` writes to the log.
- `// @use std` adds SuperRunner's library of helpers, for example `find` for pages by keyword and date.
- `// @param` lines ask the person for inputs before each run - a folder, a note, a file, a word, a number,
  a switch - and the script reads them from `sn.params`. A picked folder can be what the script may read:
  `// @read param:folder`. See [Scripts with settings (parameters)](scripts-with-settings.md).

## Write scripts with an AI

You don't need to know JavaScript. SuperRunner comes with a skill for AI assistants (Claude, ChatGPT,
Codex, Gemini and others) that teaches them how SuperRunner scripts work. Describe what you want; the AI
asks questions, writes the script, and explains how to run it.

The skill, its full reference and the example scripts are on GitHub: github.com/tilmanbergt/scriptrunner,
folder `skills/superrunner-scripting`; each release has it as a download. It is the detailed
documentation for script authors, also without an AI.

## Careful first steps

- Start with a script that only reads and reports; change things in a second script.
- Declare as little as the script needs, and prefer the current note to whole folders.
- Use only `sn` and plain JavaScript. SuperRunner refuses scripts that use `Function`, `eval`,
  `globalThis`, `.constructor`, `.prototype` and similar ways around `sn`; the message names the line.
- The Supernote runs JavaScript with one difference that matters: `let` and `const` act like `var`, one
  variable per function. The Scripts tab warns where that can change a result (for example a function
  created in a loop that uses the loop's variable and runs later, such as in `.then(…)`); the script still
  runs. Callbacks of `some`, `map`, `filter` and the like are fine. `class` isn't available.
- Try new scripts on a copy of a note first.
