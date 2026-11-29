# SuperRunner

A Supernote plugin that runs your own small JavaScript scripts on the open note. Scripts read the
note and propose changes; nothing changes until you review the changes and tap Apply.

Status: **0.1.0, device test pending** - all MVP steps (S0–S7) are built: scripts list, running with
a 5-minute budget and progress, log, review, Apply, settings (sn-call tracing). S1–S4 passed on the
device; `docs/dev/device-test-s5-s7.md` is next.

- Technical design: `docs/dev/history/technical-design-mvp.md`
- Screen mockups: https://claude.ai/artifact/4omXpkc7J6xN4nS1uTmFmf
- Example scripts: `examples/scripts/`
- Spike that answered the open questions: `spike-s0/`

## On the device

```
EXPORT/SuperRunner/
  Scripts/   your .js scripts (copy them here over USB or sync)
  Logs/      one log per run, written by SuperRunner
  settings.json   SuperRunner's settings (written when you change one)
```

## A script

```js
// @name Count text boxes
// @desc Counts the text boxes in this note. Reads only.
const { pageCount } = sn.note();
let n = 0;
for (let p = 0; p < pageCount; p++) {
  n += (await sn.elements(p, { type: 'textbox' })).length;
}
sn.log(`${n} text boxes in ${pageCount} pages`);
```

`sn.note()`, `await sn.elements(page, {type})`, `sn.log(...)` and `sn.plan.addRect(page, {x, y, w, h})`.
Pages count from 0; coordinates are page pixels (1404 × 1872 on the A5 X).

## Build and install (Windows, PowerShell)

```powershell
npm install
.\buildPlugin.ps1
adb push build\outputs\superrunner.snplg /storage/emulated/0/MyStyle/
```

On the Supernote: Settings → Plugins → Add plugin → superrunner. `android\local.properties` must
point at the Android SDK (copy it from `..\gtdpara\android\local.properties`).

## Checks

```powershell
npm run check          # TypeScript, ESLint, Jest (unit + scenario tests against a fake device)
cd android; .\gradlew.bat test   # Kotlin: the native module's root lock (SuperRunnerPathsTest)
```
