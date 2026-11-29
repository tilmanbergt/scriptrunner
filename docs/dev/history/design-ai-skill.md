# Design: AI skill for writing SuperRunner scripts

Status: DRAFT v2 (2026-11-29); checked against `technical-design-0.2.md` v2 (after I0): backups → undo journal. Ships with 0.2.0 (source, generator, checks, GitHub); the in-plugin export
follows in 0.2.1.

Builds on `technical-design-0.2.md` ("0.2 design"), `design-runner-policy.md` and
`technical-design-script-libraries.md`.

## 1. Idea

Users who don't know JavaScript describe what they want to an AI of their choice, and the AI writes a
correct, careful SuperRunner script. The AI learns SuperRunner from a skill that comes **with the plugin
and always matches its version**.

Without a skill an AI invents an API. With a stale skill it writes 0-based pages or old header grammar.
So the skill is part of the product, and keeping it current is part of every change (§6).

## 2. Requirements

**AS-R1 Portable.** One Agent Skills folder (`SKILL.md` + `references/` + `examples/` + `scripts/`), usable in
Claude, ChatGPT, Codex, Gemini CLI, Cursor, Copilot. Plus one single-file version (`superrunner-scripting.md`)
for chat apps without skill support and for local models.

**AS-R2 One source.** Everything the plugin defines (the `sn` API, header grammar, kinds, limits, `std`, example
scripts) is generated from the code, never retyped. Only the workflow, safety and pitfall text is written by hand.

**AS-R3 Version-stamped.** The skill names `sn.version`, the `std` version and the plugin version. It tells the
AI to ask which plugin version the user has if the user's errors don't match.

**AS-R4 Careful by default.** The skill makes the AI start read-only, declare the smallest rights, prefer
`current` over folders, test on a copied folder and explain the review and Apply steps.

**AS-R5 Honest about limits.** If the reference doesn't name a call or a kind, it doesn't exist. Things
0.2.0 can't do (text boxes, titles, deleting elements) are said to be "not possible yet".

**AS-R6 Kept current.** Every change to what a script author sees updates the skill in the same change (§6).

**AS-R7 On GitHub.** The skill can be installed from the public repo `tilmanbergt/scriptrunner` with the
common skill installers, and each release carries it as downloads (§5).

## 3. Content

| File | Source | Content |
|---|---|---|
| `SKILL.md` | hand | When to use; the workflow: ask → restate → write → explain → how to install and run → read errors and logs; hard rules in short; "What changed in this version" (from `CHANGES.md`) |
| `references/workflow-and-safety.md` | hand | Interviewing a non-coder; report script first, then the change script; smallest rights; test on a copy; review, Apply, the undo journal and **Undo** (0.2 design §7.7) |
| `references/pitfalls.md` | hand | Timing: 5-minute limit, reading not counted, `elements()` not cached and slow across many notes; a script doesn't see its own planned changes; editing a note between Run and Apply → Apply refused; two changes to one keyword → error; repeated adds ignored |
| `references/api.md` | generated | `sn` level 2 (0.2 design §3), one entry per function with arguments, return value, errors |
| `references/header-and-rights.md` | generated + hand | Grammar (policy §3), places, kinds, which kinds are "not supported yet", implied reads, how the policy relates, what to tell the user to set in Settings |
| `references/limits.md` | generated | Keyword length, output name pattern, 20 files / 5 MB, 2 000 result rows, time limit, page base |
| `references/std.md` | generated from `std.js` doc comments | `std` 0.1 |
| `references/errors-and-logs.md` | hand + generated samples | How to read SuperRunner's error lines and the run log, and what to fix for each |
| `examples/*.js` | copied from `examples/scripts/` | The example scripts, each with a one-line "what it shows" |
| `scripts/validate.js` | built from `domain/scriptHeader.ts`, `domain/rights.ts` + a lint | Checks the header, unknown `sn`/`std` calls, forbidden globals (`fetch`, `require`, `XMLHttpRequest`, …), 0-based page loops. AIs with code execution run it before handing a script over |

Reply language: the user's. Code comments: the user's language. Identifiers: English.

## 4. Repo layout and build

```
skill-src/superrunner-scripting/     hand-written parts (SKILL.md, references/*.md marked "hand" in §3)
skill-src/CHANGES.md                 one line per change that matters to script authors
scripts/gen-skill.js                 the generator
skills/superrunner-scripting/        GENERATED, committed: the installable skill (what installers find)
skills/superrunner-scripting.md      GENERATED, committed: the single-file version
src/aiSkill/skill.generated.ts       GENERATED: file names + text, for the in-plugin export (A3)
```

- `npm run gen-skill` reads `skill-src/` and the code (constants, the `sn` API table, grammar, `std.js`,
  examples) and writes the three generated targets. Generated files start with a "generated, edit
  `skill-src/` instead" line.
- The limits and the API table come from exported constants in the code; the generator imports them.
  The code holds the only copy of each limit.
- `npm run gen-skill -- --check` fails if a generated file differs from what is committed. `npm run check`
  includes it once A1 is built.
- `skills/` is the folder name skill installers look in (`skills/<name>/SKILL.md`), so the generated folder
  goes there and nowhere else. Nothing else in the repo contains a `SKILL.md`.

## 5. Distribution

**GitHub (0.2.0).** The repo `tilmanbergt/scriptrunner` is public.

- **Installers:** `npx skills add tilmanbergt/scriptrunner` finds `skills/superrunner-scripting/` and installs
  it into the user's agent (Claude Code, Codex, Cursor, Gemini CLI and others). The skill can also be named
  directly: `npx skills add tilmanbergt/scriptrunner --skill superrunner-scripting`.
- **Release downloads:** `.github/workflows/release-skill.yml` runs on every tag `v*`. It zips
  `skills/superrunner-scripting/` and attaches `superrunner-scripting.zip` and `superrunner-scripting.md` to
  the GitHub release of that tag (it creates the release if it doesn't exist yet). Until the skill folder
  exists, the workflow skips. The zip is what users upload in Claude or ChatGPT.
- **Stable link:** `https://github.com/tilmanbergt/scriptrunner/releases/latest` in the README and in Help.
- The README gets a section "Write scripts with AI" with the three ways: installer command, zip upload,
  single file.

**Plugin (0.2.1).** Help → **Write scripts with AI** → Export. Writes the folder and the single file to
`EXPORT/SuperRunner/AI-Skill/` through a root-locked native function (inside R5) and replaces the previous
export. Help says how to get it onto a computer, how to install it in the common apps, and gives the GitHub
link.

**Optional personalisation (0.2.1, opt-in, off by default):** add the current policy and the folder names below
`Note/` as `references/my-setup.md`, so scripts fit the policy and name real folders. Folder names can be
private, so the switch says so. Never part of the GitHub version.

## 6. Keeping it current (development rule)

**Rule** (also in `CLAUDE.md`). A change that alters what a script author sees or must know updates the
skill **in the same change**. That is: the `sn` API, the header grammar, places or kinds, the policy's effect on
scripts, a limit, `std`, an error message the skill quotes, run-log format, example scripts, and anything that
changes how long scripts take or what they can see.

**Enforced by tests and CI (no reliance on memory):**

1. `gen-skill --check` in CI: generated parts are current.
2. **API coverage test:** every key of the `sn` object (and of each handle) appears in `references/api.md`,
   and nothing in it is missing from `sn`.
3. **Version test:** the skill's stamped `sn.version` and `std` version equal the code's.
4. **Examples test:** every script in `examples/` passes `validate.js` and the real `scriptTransform.ts`.
5. **Grammar test:** every place and kind `rights.ts` accepts is in `header-and-rights.md`; every kind marked
   "not supported yet" is listed there as such.

CI runs from `.github/workflows/check.yml` (moved there from `.github/check.yml`, where GitHub never ran it).

**Covered by the checklist (hand-written parts):**

- `CLAUDE.md` carries the rule and the question "Does this change something a script author must know?". If
  yes: update `workflow-and-safety.md`, `pitfalls.md` or `errors-and-logs.md`, and add a line to
  `skill-src/CHANGES.md`.
- Each design doc gets a short section **Skill impact** (what the skill must say afterwards). A design is
  not done without it.
- The top section of `CHANGES.md` is copied into `SKILL.md` as "What changed in this version", so the AI knows
  about breaking changes.
- The release checklist has "skill evals run" (§7) when `CHANGES.md` has new lines.

## 7. Quality check

- **Evals:** the use cases U1–U5 written as a non-coder would ask (German and English), plus three "can't do
  that yet" requests (text boxes, titles, network). Run through Claude, ChatGPT and one other app before each
  release that changes the skill. Pass: the script validates, runs on a test folder, declares no more than it
  needs, and the AI says "not possible yet" where it should.
- **Device:** the eval scripts run on the A5 X as part of the release checklist.

## 8. Steps

| Step | Content | With |
|---|---|---|
| A0 | This design, the rule in `CLAUDE.md`, CI moved to `.github/workflows/`, `release-skill.yml` (skips until A1) | now |
| A1 | `skill-src/`, hand-written parts, `gen-skill` + `--check`, tests 1–5, generated `skills/` committed, README section | 0.2.0 (I7) |
| A2 | `validate.js` built from the domain code | 0.2.0 (I7) |
| A3 | Export in the plugin (Help), native write into `AI-Skill/`, Help text | 0.2.1 |
| A4 | Opt-in personalisation (`my-setup.md`) | 0.2.1 |
| A5 | Evals as a repeatable set | 0.2.1 |
| later | A fake `sn` with sample note data, so AIs can test the logic of a script | open |

A1 comes after I1–I6, because the skill describes the API as built, not as designed.

## 9. Skill impact of 0.2.0

All of it is new: `sn` level 2 with 1-based pages, the rights grammar, the policy, outputs and results,
reading across notes, keyword changes, the undo journal and Undo (no note copies, 0.2 design §7.7), `std` 0.1.

## 10. Open points

1. Export in 0.2.0 already, if I7 has room?
2. Personalisation: include folder names, or only the policy?
3. ~~Where in the plugin~~ → Help, "Write scripts with AI", because that is where a non-coder looks.
