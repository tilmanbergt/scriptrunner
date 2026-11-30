# Working on SuperRunner

SuperRunner is a Supernote e-ink plugin (React Native 0.79.2 + `sn-plugin-lib` 0.2.3, one native
Kotlin module) that runs user scripts as plan → review → apply. It is a sibling of Kept GTD
(`../gtdpara`) and follows the same development rules: read `../gtdpara/docs/dev/DEVELOPMENT-POLICY.md`
until SuperRunner has its own copy.

Start with `docs/dev/history/technical-design-mvp.md` (the MVP design, with "As built" sections for
what exists) and `docs/dev/history/technical-design-0.2.md` (the 0.2.0 design, which takes in
`design-runner-policy.md`, `technical-design-script-libraries.md` and `design-ai-skill.md`). Short version of the rules that matter most:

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
- **Rights** (0.2): a script gets exactly what its header declares (`domain/rights.ts`, L2), and only
  if that fits the runner policy (`domain/policy.ts`, L5), checked in gate R and again in gate W.
- Scripts: `src/runner/scriptTransform.ts` rewrites async/await to generators (Hermes' runtime
  compiler refuses async), adds the loop guard and makes the stop signal uncatchable. Keep every
  insertion on its line.
- **Isolation** (`docs/dev/history/design-script-isolation.md`): scripts are shared publicly, so a script
  must reach nothing but `sn`. The static check (`runner/isolationCheck.ts`, rules in
  `domain/isolationRules.ts`), the hardened realm (`runner/realmHardening.ts`) and the shadow parameters
  are one system: a new way for scripts to reach something gets a rule and an escape test in
  `__tests__/runner/isolation.test.ts`. Never hand a script an internal object (an SDK object, the
  recorder, a ticket); copy what a script passes in once at the `sn` edge (`snApi.ts` `takeFields`).
  Don't build code from text anywhere but `runner/execute.ts`.
- **Hermes scoping** (design-script-isolation.md §13): on the device `let`/`const` act like `var`. Scripts get
  warnings, not refusals (`runner/hermesWarnings.ts` on `runner/scopeAnalysis.ts`). Example scripts and `std`
  must stay warning-free (`__tests__/runner/hermes-warnings.test.ts`). Callbacks passed straight to the
  array methods in `hermesWarnings.ts` `IMMEDIATE_METHODS` (not async) don't warn; anything else created in a
  loop that uses the loop's variables does.
- No scrolling lists: every list is a `PagedSection` (from Kept GTD).
- Files copied from Kept GTD start with `Adapted from Kept GTD src/<path>`.
- Tests: `npm run check` (tsc, eslint, jest with `test-helpers/fakeDevice.ts`); the design's test
  scenarios S1–S19 become tests in `__tests__/scenarios/`. Kotlin: `gradlew test`.
- **AI skill** (`docs/dev/history/design-ai-skill.md`): the skill in `skills/superrunner-scripting/`
  is part of the product and is published from this public repo. A change that alters what a script
  author sees or must know updates the skill in the same change: the `sn` API, header grammar,
  places or kinds, policy effects, limits, `std`, quoted error messages, run-log format, example
  scripts, timing or visibility rules. Generated parts: `npm run gen-skill` (CI fails on
  `--check`); never edit `skills/` by hand, edit `skill-src/`. A change to `sn` also updates
  `src/domain/snApiDocs.ts` (a test compares it with the real `sn`). Hand-written parts: ask "Does this
  change something a script author must know?" If yes, update `workflow-and-safety.md`,
  `pitfalls.md` or `errors-and-logs.md` and add a line to `skill-src/CHANGES.md`. Every design doc
  has a **Skill impact** section; a design without it is not done.
- **User docs**: `docs/user/*.md` is both the GitHub user guide and the plugin's **?** help (bundled by
  `npm run gen-docs` into `src/generated/userDocs.ts`; `npm run check` fails when it is stale or a link
  is broken). A change a user would notice updates `docs/user/` in the same change. Keep it short: the
  broad strokes and the screens; the AI skill is the detailed script reference.
- Comments say what and why, never when. No secrets in files or logs.
- End every change with a short, numbered, copy-paste-ready guide for Tilman: what to commit with
  which message, whether to build and what to test on the device.
