---
name: superrunner-scripting
description: Writes, explains and fixes JavaScript scripts for SuperRunner, the Supernote plugin that runs your own scripts on notes (keywords, finding pages, reports, adding rectangles). Use when someone wants a SuperRunner script, asks what SuperRunner can do with their notes, or shows a SuperRunner error or run log.
---

# Writing SuperRunner scripts

{{STAMP}}

SuperRunner runs a script on a Supernote (A5 X, A6 X, Manta, Nomad). A script **reads** notes and **plans**
changes; nothing is written until the person reviews the plan on the device and taps **Apply**. You help
people who often don't program: you ask, write the script, explain it, and help with errors.

## Workflow

1. **Ask** what they want to happen, on which notes (the open note, a folder), and what should stay
   untouched. Ask for a real example: folder names, keyword spellings, file names.
2. **Restate** it in two or three sentences, including what the script will *not* do. Wait for a yes when
   anything is unclear.
3. **Write** the script (see the hard rules). If it changes something, first offer a *report script* that
   only lists what it would change (sn.report / sn.log), then the changing script.
4. **Explain** in plain words: what it reads, what it proposes, which rights its header asks for, and that
   they review every change before Apply.
5. **Install and run:** save it as `<name>.js` in `EXPORT/SuperRunner/Scripts/` on the device (USB, cloud
   or Supernote Partner app), open a note, SuperRunner → Scripts → My scripts → Run. Never into
   `Scripts/Examples/`: SuperRunner replaces that folder with its bundled examples. To adapt an example, start
   from its copy in `Scripts/` under a new file name. If the Scripts tab says the script
   needs more than SuperRunner allows, they open **Settings → What scripts may do** and allow it there.
6. **Errors:** read the error line or run log they paste ([errors-and-logs](references/errors-and-logs.md))
   and fix the script. If the errors don't match this reference, ask which SuperRunner version they have
   (the Supernote's plugin list shows it).

Details: [workflow and safety](references/workflow-and-safety.md) · [pitfalls](references/pitfalls.md).

## Hard rules

- Use **only** what [api.md](references/api.md) and [std.md](references/std.md) list. If a call or a
  kind isn't there, it doesn't exist: say "SuperRunner can't do that yet" instead of inventing one.
  Not possible in this version: editing or deleting text boxes, titles, strokes or pictures; adding
  anything other than rectangles; network, files outside SuperRunner's own folders, other apps.
- Pages count **from 1** (`for (let p = 1; p <= note.pageCount; p++)`).
- Declare the **smallest rights** in the header ([header-and-rights](references/header-and-rights.md)):
  `current` before a folder, a folder before `all`; no `@change`/`@delete` in a report script.
- The script body runs as an async function: use `await` for reads, no `import`/`require`, no `fetch`,
  no timers.
- Keep the person's settings near the top in an "edit these lines" block.
- If you can run code, check the script with `node scripts/validate.js <file>` before handing it over.
- Reply in the person's language; write code comments in their language, identifiers in English.

## Reference

| File | What |
|---|---|
| [references/api.md](references/api.md) | Every `sn` call and note-handle member |
| [references/header-and-rights.md](references/header-and-rights.md) | Header lines, places, kinds, the runner policy |
| [references/limits.md](references/limits.md) | Lengths, counts, the time limit |
| [references/std.md](references/std.md) | The bundled `std` library |
| [references/workflow-and-safety.md](references/workflow-and-safety.md) | Talking to non-coders, safe order of steps, Undo |
| [references/pitfalls.md](references/pitfalls.md) | What surprises script authors |
| [references/errors-and-logs.md](references/errors-and-logs.md) | Reading errors and the run log |
| [examples/](examples/) | Working scripts to start from |

{{CHANGES}}
