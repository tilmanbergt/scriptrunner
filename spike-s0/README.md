# S0 spike (throwaway)

A tiny plugin, "S0 Spike", that answers the three questions of step S0 in
`docs/dev/history/technical-design-mvp.md` before any real SuperRunner code is written:

| Probe | Question | What it does |
|---|---|---|
| **P1 eval** | Does PluginHost's Hermes run script source at runtime? | `new Function` sync and with an `async` body (the design's §3.7 shape), error line numbers, whether shadowing `globalThis`/`require` holds and how `Function("return this")` escapes, speed of a 1e6 loop, the 120 s time-limit mechanism (2 s here) |
| **P2 files** | Can the plugin list, read and write below `EXPORT/SuperRunner`? Does the host stop native reads without FILE:READ? | Native list of `Note/` *before* asking for READ, then asks READ and WRITE, `FileUtils.getExportPath`, creates `Scripts/` and `Logs/`, lists scripts (SDK and native), writes `hello.js` if none, reads it and runs it with a minimal `sn`, checks the root lock refuses a write into `Note/` |
| **P3 note writes** | Which call shows a new shape on the open note, and is `reloadFile` needed? | Draws three squares on the current page: **A** left `insertGeometry`, **B** middle `insertPageElements`, **C** right `saveCurrentNote` + `PluginFileAPI.insertElements`; counts elements before/after; you record what you see |

The native module is root-locked to `EXPORT/SuperRunner` for writes, as the design wants. `probeList`
is the only unlocked call and only lists names (for P2a). Nothing here touches notes except P3 on
the page you start it from, so **use a test note**.

## 1. Set up (PC, PowerShell)

```powershell
cd C:\Users\tilma\AndroidStudioProjects\superrunner\spike-s0
.\setup-spike.ps1
```

It scaffolds `app\` from the Supernote template (RN 0.79.2), pins `sn-plugin-lib` 0.2.3 (as Kept
GTD), copies `App.tsx` and `index.js`, adds the `S0File` native module to `MainApplication.kt`
and writes `PluginConfig.json` with FILE:READ and FILE:WRITE. Already checked in a Linux sandbox:
the scaffold, TypeScript, the JS bundle and the build script's detection of `S0FilePackage`. Not
checked: the Gradle build and the device.

## 2. Build and install

```powershell
cd app
.\buildPlugin.ps1
adb push build\outputs\SuperRunnerS0.snplg /storage/emulated/0/MyStyle/
```

On the Supernote: Settings → Plugins → Add plugin → SuperRunnerS0.

## 3. Run the probes on the device

**v2** (after the first run, 2026-11-29): `.\update-spike.ps1`, then build and push again.

1. Use the test note. Note the page you are on.
2. Open **S0 Spike** from the sidebar.
3. Tap **P1 eval**. Wait for "P1 done" (it runs every check twice: `[gen]` and `[sval]`).
4. Tap **P2 files** (no dialogs any more if you chose "Always allow" before).
5. For each of **P3-A**, **P3-B**, **P3-C**, one at a time:
   tap it → close the spike **without turning the page** → look → reopen →
   **seen now** or **not seen**.
6. If one was "not seen": tap **reloadFile**, close, look, reopen, **seen now** / **not seen**.
7. Close the note, open it again, open the spike, tap **after reopening note: all 3 there** or
   **some missing** (and say which in chat).

Everything is on screen, in logcat and in `EXPORT/SuperRunner/Logs/s0-report-<time>.txt`:

```powershell
adb logcat -d -s ReactNativeJS:V | Select-String "\[S0\]"
adb pull /storage/emulated/0/EXPORT/SuperRunner/Logs/ .\results\
```

## 4. Bring the results back

Put the report file(s) into `spike-s0\results\` and tell Claude. The answers go into the design's
"As built" section and decide:

- v1: `new Function` works, but async functions are refused by Hermes' runtime compiler. v2
  checks the generator rewrite (`[gen]`) against the sval interpreter (`[sval]`).
- P1d shows `Function("return this")` reaching the real global → confirms the guardrail note.
- P2a lists `Note/` without READ → the host doesn't enforce FILE:* for native code, so the root
  lock (§3.5) is the only real limit for SuperRunner's native module.
- P3: the variant that shows up (and survives reopening the note) becomes the apply engine's call.
  If only A or B work, apply uses the current-file APIs and the bound note must be the open one.

Delete `app\` afterwards; the spike is not part of SuperRunner.
