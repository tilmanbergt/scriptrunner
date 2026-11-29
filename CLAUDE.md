# Working on SuperRunner

SuperRunner is a Supernote e-ink plugin (React Native 0.79.2 + `sn-plugin-lib` 0.2.3, one native
Kotlin module) that runs user scripts as plan → review → apply. It is a sibling of Kept GTD
(`../gtdpara`) and follows the same development rules: read `../gtdpara/docs/dev/DEVELOPMENT-POLICY.md`
until SuperRunner has its own copy.

Start with `docs/dev/history/technical-design-mvp.md` (the design, with "As built" sections for
what exists). Short version of the rules that matter most:

- Features: requirements, then a technical design in `docs/dev/history/`, then code. Bugs: exact
  failure, root cause, fix.
- Layers (enforced by `.eslintrc.js`): `src/domain/` is pure (no React Native, no SDK, no I/O);
  `src/utils/` sits below everything; `src/supernote/` is the only place that touches the SDK's file
  and note calls and native modules; `src/runner/` runs scripts and applies plans; `src/ui/` holds
  shared components; `src/screens/` the screens. New files stay ≤ 1,000 lines.
- **Writes** (design §3.4.5): while a script runs, SuperRunner writes only below
  `EXPORT/SuperRunner/` through the root-locked `SuperRunnerFile` native module. Notes are written
  only by the apply engine, with the `WriteTicket` from gate W (`src/supernote/writeLock.ts`; only
  `src/runner/gates.ts` may call `beginApply`). Never add a note-writing call outside
  `src/supernote/noteFileApi.ts`, never one without `assertNoteWrite`.
- Every file or SDK call checks its host permission right before use (`supernote/pluginPermissions.ts`,
  adapted from Kept GTD). FILE:DELETE only after a confirmation naming what is deleted.
- Scripts: `src/runner/scriptTransform.ts` rewrites async/await to generators (Hermes' runtime
  compiler refuses async), adds the loop guard and makes the stop signal uncatchable. Keep every
  insertion on its line.
- No scrolling lists: every list is a `PagedSection` (from Kept GTD).
- Files copied from Kept GTD start with `Adapted from Kept GTD src/<path>`.
- Tests: `npm run check` (tsc, eslint, jest with `test-helpers/fakeDevice.ts`); the design's test
  scenarios S1–S19 become tests in `__tests__/scenarios/`. Kotlin: `gradlew test`.
- **AI skill** (`docs/dev/history/design-ai-skill.md`): the skill in `skills/superrunner-scripting/`
  is part of the product and is published from this public repo. A change that alters what a script
  author sees or must know updates the skill in the same change: the `sn` API, header grammar,
  places or kinds, policy effects, limits, `std`, quoted error messages, run-log format, example
  scripts, timing or visibility rules. Generated parts: `npm run gen-skill` (CI fails on
  `--check`); never edit `skills/` by hand, edit `skill-src/`. Hand-written parts: ask "Does this
  change something a script author must know?" If yes, update `workflow-and-safety.md`,
  `pitfalls.md` or `errors-and-logs.md` and add a line to `skill-src/CHANGES.md`. Every design doc
  has a **Skill impact** section; a design without it is not done.
- Comments say what and why, never when. No secrets in files or logs.
- End every change with a short, numbered, copy-paste-ready guide for Tilman: what to commit with
  which message, whether to build and what to test on the device.
