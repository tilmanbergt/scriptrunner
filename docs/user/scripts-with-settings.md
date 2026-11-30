# Scripts with settings (parameters)

Some scripts ask you for a few things before they run: a folder, a file, a word, a number, a switch.
These inputs are the script's settings, also called parameters; the script declares them in its first
lines with `// @param`. Such a script shows **Run…** instead of **Run**.

## Running it

1. On the Scripts tab, read the script first. Its whole code is shown; long lines wrap.
2. Tap **Run…**. The settings open in their own panel.
3. Fill them in. They start with the values of the script's last run (the top line says when), or with
   the script's defaults. **Reset to defaults** goes back to the defaults.
4. Tap **Run**. From here on it is a normal run: changes are proposed, you review them, then Apply.

## Folders, notes and files

A folder, note or file setting shows its value with **Change**. Tap it: the picker on the right opens at
that value. Tap a folder to open it, **‹ Up** to go back; **Choose** takes the folder shown, a tap takes a
note or file. Greyed entries are outside what [Settings](settings.md#what-scripts-may-do) allow. A file
setting has **View**: it shows the picked file as text; **‹ Back to picker** returns.

A default of "the folder of the open note" means the folder of the note you started SuperRunner from.

## Settings that decide rights

A setting tagged **READ RIGHTS** or **CHANGE RIGHTS** decides what the script may read or change in this
run: the folder you pick is the folder it may read. The box **Rights for this run** shows each right and
which setting it comes from. It updates as you change the settings. The script still gets no more than
[Settings](settings.md#what-scripts-may-do) allow; a folder always includes its subfolders.

## Writing such a script

One line per setting, in the script's first lines; the values arrive in `sn.params`:

```js
// @param folder  folder "Folder to search" default:current-folder
// @param keyword text   "Keyword"
// @param limit   number "At most this many results" default:50 min:1
// @read  param:folder

const { folder, keyword, limit } = sn.params;
```

Types: `text`, `number`, `bool`, `folder`, `note`, `file`. `param:folder` in `// @read` (or `@change … in`)
makes the folder you pick the folder the script may read. The examples `find-pages.js`
(folder, text, number, switch), `copy-keywords.js` (note) and `standardize-keywords.js` (file) show each
type; the AI skill has the full grammar (see [Writing scripts](writing-scripts.md)).

## Your own data files

Lists a script uses - a table of keyword spellings, words to look for - live in
`EXPORT/SuperRunner/Data/`. Copy .csv, .json, .txt or .md files there (by USB or sync); `map.csv.txt`
counts as a .csv file and opens in the Supernote's text editor. The [Data](data-and-outputs.md) tab shows them. Scripts can always
read the files there that you pick; files anywhere else need a folder allowed in Settings. Scripts never
write into this folder.

Plain `.txt` files can be edited on the Supernote. Scripts read them with the `std` library, in three
forms; blank lines and lines starting with `#` are ignored:

- a list, one entry per line: `std.parseLines`
- spellings, `gtd, getting things done => GTD`: `std.parseMapping` (see `keyword-map.txt` and the example
  *Standardize keywords*)
- settings, `folder: Note/Work`: `std.parseKeyValues`

A mistake in such a file stops the script with the file name and the line.
