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

Several places or kinds are separated by commas: `// @read current, folder:Note/Work`.
A `@change` or `@delete` line also lets the script read those places.

{{GRAMMAR}}

## The runner policy

Settings → **What scripts may do** sets the most any script may do, with the same places and kinds. A script
whose header asks for more doesn't run; the Scripts tab names what is missing. Tell the person which line to
allow there, and nothing more.
