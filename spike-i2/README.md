# I0 spike (throwaway): device checks for SuperRunner 0.2.0

A tiny plugin, "I0 Spike", that answers the device questions of
`docs/dev/history/technical-design-0.2.md` §13 before step I1. It reads keywords, titles and stars,
writes and deletes **test keywords** (all starting with `SR-`) in two **test notes**, opens a note,
times reads over your `Note/` folder (read only), and copies your largest note once into
`EXPORT/SuperRunner/Backups/spike-i2/` (deleted again right away).

It touches no other note's content. Use test notes, as with S0.

## 1. Prepare on the Supernote

1. A note named **`SR-Open`** with at least 2 pages. On **page 2**, write "SR2" by hand, select it with
   the lasso and make it a **keyword** (so it has the lasso picture). Its text must be `SR2`.
2. A second note named **`SR-Closed`** with at least 2 pages, anywhere below `Note/`. Close it.
3. Open `SR-Open` on page 1.

## 2. Set up and build (PC, PowerShell)

```powershell
cd C:\Users\tilma\AndroidStudioProjects\superrunner\spike-i2
.\setup-spike.ps1
cd app
.\buildPlugin.ps1
adb push build\outputs\SuperRunnerI0.snplg /storage/emulated/0/MyStyle/
```

On the Supernote: Settings → Plugins → Add plugin → SuperRunnerI0.

## 3. Run the probes

In `SR-Open`, open **I0 Spike** from the sidebar. Results are on screen; at the end you only send the
report file. The **Observed** buttons record what you see, with the last probe's name.

| # | Tap | Then |
|---|---|---|
| 1 | **1 Read** | Allow reading and writing if asked. Nothing to look at. |
| 2 | **2 Write** (you are on page 1) | Close the spike. Open the note's keyword list: are `SR-IDX-A` and `SR-IDX-B` there, on page 1? Reopen the spike → **seen** / **not seen**. |
| 3 | only if *not seen*: **reloadFile** | Close, look again; did the note jump to another page? Reopen → **seen** / **not seen**, and **page jumped** if it did. |
| 4 | — | Write a short stroke on page 1, close the note, open it again, open the spike → **kept after save** / **lost after save** (are the two keywords still in the list?). |
| 5 | **3 Delete** | If a dialog asks for **deleting files**: allow. Close the spike, open the keyword list: does `SR2-renamed` show the lasso picture? Reopen → **picture kept** / **picture lost**. |
| 6 | **4 Closed** | Nothing to look at yet. |
| 7 | **5 openFile** | The spike closes itself. Which note and page are on screen? Open the keyword list of that note: is `SR-CLOSED-…` there, and on which page? Open the spike → **opened at p. 2** / **other page** / **not opened**, then **seen** / **not seen** for the keyword. |
| 8 | **6 Folder** (in any note) | Takes a while (up to 200 notes). Wait for "I0-7 RESULT" and "I0-10". |
| 9 | **7 Frames** | Nothing to look at. |
| 10 | **Cleanup** (in `SR-Open`) | Removes the `SR-…` test keywords and `SR2-renamed` from both test notes. |

## 4. Bring the results back

```powershell
cd C:\Users\tilma\AndroidStudioProjects\superrunner\spike-i2
adb pull /storage/emulated/0/EXPORT/SuperRunner/Logs/ .\results\
```

Tell Claude, and add anything the buttons couldn't say (e.g. "SR-CLOSED was on page 2", "the note
jumped to page 1 after reloadFile"). The answers go into the 0.2 design's "As built: I0" section.

Delete `app\` afterwards; the spike is not part of SuperRunner. Uninstall "SuperRunner I0 spike" in
Settings → Plugins.
