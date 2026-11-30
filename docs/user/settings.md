# Settings

## What scripts may do

This is the limit for every script. A script declares in its first lines what it needs; it runs only if
all of that fits in here, and then gets only what it declared.

- **Read**: which notes scripts may read.
- **Add content elements**: where scripts may add shapes, handwriting, text boxes or pictures.
- **Change keywords** and **Delete keywords**: where scripts may change or remove keywords.
- **Write files**: always the script's own folder in `EXPORT/SuperRunner/Outputs/`; with the switch on,
  also other folders there that a script names.

For each, **Edit** lets you choose **The current note** (the note open when you tap Run), **All notes**,
or folders. Folders can be in Note, Document, INBOX, EXPORT, SCREENSHOT or MyStyle; a folder includes its
subfolders. Allowing deletes asks once more before saving.

The defaults: read the current note and add content elements to it, nothing else.

A script with [settings](scripts-with-settings.md) can let you pick the folder it reads or changes; the
pick must fit in here too. Files you put in `EXPORT/SuperRunner/Data/` are always readable when you pick
them for a script.

## Run log

**Trace every sn call in the run log** writes each step of a script into its log: what it asked for,
what came back, and how long it took. Useful to see what a script does; leave it off otherwise.

## Examples

**Write examples again** replaces the example scripts in `EXPORT/SuperRunner/Scripts/Examples/` and their
data in `Data/Examples/` with the ones SuperRunner comes with, for example after you deleted or changed
one. Your own scripts aren't touched. SuperRunner also does this by itself after an update.

## Time limit

A script stops after 5 minutes of its own time; **−** and **+** set 1 to 30 minutes. Time SuperRunner spends
reading notes for it doesn't count, so long notes and big folders are fine; loops and waiting do.
**Cancel** stops a script any time.
