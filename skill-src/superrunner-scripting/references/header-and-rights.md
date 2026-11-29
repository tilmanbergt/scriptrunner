# Header and rights

The header is the `//` comment lines at the top of the script; the first other line ends it.

```js
// @name Standardize keywords
// @desc Renames keyword variants to one spelling.
// @read folder:Note
// @change keywords in folder:Note
// @delete keywords in folder:Note
// @use std
```

| Line | Meaning |
|---|---|
| `// @name <text>` | Name in the Scripts tab (default: the file name) |
| `// @desc <text>` | What the script does, shown in full above the script; several `@desc` lines are joined |
| `// @read <places>` | Notes the script may read (default: `current`) |
| `// @change <kinds> [in <places>]` | What it may add or change, and where (default place: `current`) |
| `// @delete <kinds> [in <places>]` | What it may delete, and where |
| `// @output folder:<name>` | Its output files go to `EXPORT/SuperRunner/Outputs/<name>/` instead of its own folder |
| `// @use <library>` | A library it uses (`sn.use(name)`) |
| `// @param <name> <type> "<label>" [options]` | A setting the person fills in before Run (see below) |

Several places or kinds are separated by commas: `// @read current, folder:Note/Work`.
A `@change` or `@delete` line also lets the script read those places.

{{GRAMMAR}}

## Settings the person fills in (`@param`)

A script with `@param` lines shows **Run…** instead of Run: the person sees the script first, then fills in
a form (the last run's values are filled in already; **Reset to defaults** restores the header's). The
values reach the script as `sn.params`. One line per parameter:

```js
// @param source  folder "Notes to scan" default:current-folder
// @param deep    bool   "Include subfolders" default:true
// @param mapping file   "Mapping table" accept:.csv in:EXPORT/SuperRunner/Data
// @param limit   number "Stop after" default:50 min:1 max:500 step:10
// @param prefix  text   "Only keywords starting with" optional
// @param target  note   "Note to change" default:current
```

| Type | `sn.params.<name>` | Options |
|---|---|---|
| `text` | a string, trimmed (at most 200 characters) | `default:"…"`, `optional` (else it must be filled in) |
| `number` | a number | `default:N`, `min:N`, `max:N`, `step:N` |
| `bool` | true or false | `default:true` |
| `folder` | a path string like `"Note/Work"` (for `sn.notes`) | `default:<path>` or `default:current-folder`, `in:<path>` |
| `note` | a note handle (as from `sn.notes()`) | `default:current`, `in:<path>` |
| `file` | a file handle: `name`, `path`, `folder`, `await text()` | `accept:.csv,.json` (from .txt .md .csv .json), `in:<path>`, `default:<path>` |

The label must be in quotes; values with spaces too (`default:"two words"`). `in:` limits what can be picked
and is where the picker starts when there is no value. There is no choice type: use a `bool`, or two scripts.

**Places from settings.** In `@read`, `@change … in` and `@delete … in`, `param:<name>` stands for what the
person picks in a `folder` or `note` setting (and in `@read` also a `file` setting):

```js
// @read    param:source, param:mapping
// @change  keywords in param:source
```

The form marks those fields READ RIGHTS / CHANGE RIGHTS and shows the rights the run would get; the pickers
offer only what Settings → What scripts may do allows. Prefer `param:` over wide rights: "let the person pick
the folder" beats `@read all`. Files in `EXPORT/SuperRunner/Data/` are always readable through a `file`
setting; anywhere else Settings decide. A script reads a file only through a `file` setting.

## The runner policy

Settings → **What scripts may do** sets the most any script may do, with the same places and kinds. A script
whose header asks for more doesn't run; the Scripts tab names what is missing. Tell the person which line to
allow there, and nothing more.
