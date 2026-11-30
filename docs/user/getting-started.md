# Getting started

## Install

1. Copy `superrunner.snplg` to the `MyStyle` folder of your Supernote (USB, or Supernote Partner).
2. On the Supernote: **Settings → Plugins → Add plugin → SuperRunner**.
3. Open a note and tap SuperRunner in the sidebar. The first time, SuperRunner says what it reads and
   writes, then the Supernote asks for reading and writing files. Allow both.

## The folders

SuperRunner keeps everything it owns in `EXPORT/SuperRunner/` on the Supernote:

- `Scripts/`: your scripts, `.js` files. Copy them here over USB or with your sync.
- `Scripts/Examples/` and `Data/Examples/`: the example scripts and their data, written by SuperRunner on
  first start and replaced when it is updated. To change an example, copy it to `Scripts/` and edit the copy.
- `Logs/`: one log per run, written by SuperRunner.
- `Outputs/`: files your scripts write, one folder per script.
- `settings.json`: the run-log settings.

SuperRunner never writes anywhere else on its own. A note changes only when you tap **Apply**.

## Your first run

1. Open a note and open SuperRunner. The examples are already there: SuperRunner wrote them to
   `EXPORT/SuperRunner/Scripts/Examples/` when it started.
2. The [Scripts](scripts-and-runs.md#the-scripts-tab) tab lists them under **Examples**; your own scripts
   are under **My scripts**.
3. Choose **List text boxes** and tap **Run…**. The settings are filled in; tap **Run**.
   [Last run](scripts-and-runs.md#last-run) lists the note's text boxes.
4. Choose **Mark pages** and run it the same way. Last run lists one change per page; nothing has changed
   yet. Uncheck a page, tap **Apply**, and look at the note.

To write your own scripts, see [Writing scripts](writing-scripts.md).
