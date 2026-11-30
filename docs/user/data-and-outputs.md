# Data and Outputs

Two tabs show the files around your scripts, as plain text, line by line, the way a text editor shows
them. Nothing is changed here.

- **Data**: the files in `EXPORT/SuperRunner/Data/` that scripts read, for example a list of keyword
  spellings. The examples SuperRunner comes with are listed last, under Examples.
- **Outputs**: the files scripts wrote, in `EXPORT/SuperRunner/Outputs/`, newest first. The folder shown
  under each name is the script that wrote it. **NEW** marks the files of the last run.

Tap a file on the left to see it on the right; long lines wrap, **›** and **‹** turn the pages. A file that
isn't text says so. Of a very large file the first 1 MB is shown. **Reload** lists the folder again.

## Files on the Supernote

The Supernote's text editor opens only `.txt` files. So SuperRunner also takes a second `.txt` at the end:

- `find-pages.js.txt` is a script, like `find-pages.js`. Rename a copy this way to edit a script on the
  Supernote. A `.js` and a `.js.txt` of the same name share one output folder.
- `keyword-map.csv.txt` is a CSV file for a script's file setting, like `keyword-map.csv`.

Most scripts write their output as `.txt`, so you can open it on the Supernote too; Markdown in a `.txt`
becomes a `.md` note when you sync it to Obsidian.
