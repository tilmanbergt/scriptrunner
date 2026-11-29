# Getting started

## Install

1. Copy `superrunner.snplg` to the `MyStyle` folder of your Supernote (USB, or Supernote Partner).
2. On the Supernote: **Settings → Plugins → Add plugin → SuperRunner**.
3. Open a note and tap SuperRunner in the sidebar. The first time, SuperRunner says what it reads and
   writes, then the Supernote asks for reading and writing files. Allow both.

## The folders

SuperRunner keeps everything it owns in `EXPORT/SuperRunner/` on the Supernote:

- `Scripts/`: your scripts, `.js` files. Copy them here over USB or with your sync.
- `Logs/`: one log per run, written by SuperRunner.
- `Outputs/`: files your scripts write, one folder per script.
- `settings.json`: the run-log settings.

SuperRunner never writes anywhere else on its own. A note changes only when you tap **Apply**.

## Your first run

1. Copy the example scripts into `EXPORT/SuperRunner/Scripts/` (they are in the `examples/scripts`
   folder of this project).
2. Open a note, open SuperRunner, tap **Reload** on the [Scripts](scripts-and-runs.md#the-scripts-tab) tab.
3. Choose **Count text boxes** and tap **Run**. [Last run](scripts-and-runs.md#last-run) shows the result
   in the log.
4. Choose **Frame every page** and tap **Run**. Last run lists one change per page; nothing has changed
   yet. Uncheck a page, tap **Apply**, and look at the note.

To write your own scripts, see [Writing scripts](writing-scripts.md).
