# Performance notes

Measurements on the device and what we learned from them. Newest first. Times are from run logs
(`end` line: wall time, script time, reading time) and trace lines (`· N ms` per sn call).

## 2026-11-29, fourth run: tracing on, Log tab open again (warm)

Log: `2026-11-29_1706_keyword-index.log`, right after the third run, to separate the Log tab from
caching. Same setup as run 1 except that the files were read minutes before.

| | 1st: traced, Log tab, cold | 4th: traced, Log tab, warm | 3rd: traced, Changes tab, warm | 2nd: untraced, warm |
|---|---|---|---|---|
| Total | 81.5 s | **66.8 s** | 55.8 s | 55.0 s |
| Reading | 76.3 s | 62.3 s | 52.1 s | 53.0 s |
| Script | 5.2 s | 4.5 s | 3.8 s | 2.0 s |
| Listing + page counts | 16.0 s | 13.7 s | 13.8 s | ~15 s |
| `keywords()`: sum / median / p90 | 60.4 s / 51 / 162 ms | 48.7 s / 40 / 125 ms | 38.4 s / 29 / 85 ms | – |
| `2023 calendar.note` | 9.9 s | 8.6 s | 8.5 s | – |

**Conclusion (corrects the third-run note below):** the 26 s between run 1 and runs 2/3 splits roughly in
half.
- **Live Log tab: ~11 s (+20 %).** Run 4 vs run 3, both warm and traced. It shows only in the keyword
  phase, where the log grows with every call; the page-count phase (one log line) is unchanged.
- **Cold files: ~15 s.** Run 1 vs run 4, both with the Log tab open. Files read in the last minutes come
  back faster (median 51 → 40 ms), and the page counts too (16.0 → 13.7 s).
- **Tracing: ~2 s** of script time, no effect on reads.
- **Rule of thumb:** 625 notes ≈ 55 s warm, ≈ 70 s cold, +20 % while the Log tab is open.

## 2026-11-29, third run: tracing on, but the Changes tab shown instead of the Log tab

Log: `2026-11-29_1704_keyword-index.log`, 3 minutes after the second run, same open note.

| | 1st: traced, Log tab open | 2nd: untraced | 3rd: traced, Changes tab |
|---|---|---|---|
| Total | 81.5 s | 55.0 s | **55.8 s** |
| Reading | 76.3 s | 53.0 s | 52.1 s |
| Script | 5.2 s | 2.0 s | 3.8 s |
| Listing + page counts | 16.0 s | ~15 s | 13.8 s |
| `keywords()`: sum / median / p90 | 60.4 s / 51 ms / 162 ms | – | 38.4 s / 29 ms / 85 ms |
| `2023 calendar.note` | 9.9 s | – | 8.5 s |

**Findings**

1. **The open Log tab was a main cost, not tracing** (run 4 above: about 11 s of the 26 s; the rest is cold files). With tracing on but the Log tab not shown, the run
   is as fast as without tracing. Tracing itself costs ~1.8 s of script time (formatting ~1 100 lines).
2. **Why the Log tab slows reads:** React Native runs the UI rendering and the script on the same JS
   thread. A Log tab that re-renders with every new line takes the thread away between host calls, and
   the time until a read's answer is handled counts as "reading". So UI work during a run shows up as
   slower reads.
3. **The calendar note is slow by itself** (8.5 s warm vs 9.9 s), not because of caching or the UI.
   Whatever is in that file makes `getKeyWords` expensive.
4. ~~Warm-cache effect is small~~ → corrected by run 4: about 15 s.
5. **Rule of thumb, final for now:** ~0.09 s per note, **~55 s for 625 notes**, of which ~14 s are page
   counts and ~8.5 s one outlier note.

**Follow-up (built 2026-11-29):** the screen was already redrawn at most every 500 ms, but each redraw
paged the **whole** log again (row heights of every line, formatting each one), so the work per redraw
grew with the log. Now, while a script runs, the Log tab pages only the newest 40 lines and row heights
are computed once per line; the whole log is paged once when the run ends. To measure: run 4's setup
again (tracing, Log tab open); expected about the 3rd run's time.

## 2026-11-29, second run: keyword-index.js without tracing

Log: `2026-11-29_1701_keyword-index.log`, 14 minutes after the traced run below; open note
`@ZEN 2021-22.note` (145 MB, 183 pages) instead of `SR-Closed.note`.

| | Traced (16:47) | Untraced (17:01) | Difference |
|---|---|---|---|
| Wall | 81.5 s | **55.0 s** | −26.5 s (−33 %) |
| Reading | 76.3 s | 53.0 s | −23.3 s |
| Script | 5.2 s | 2.0 s | −3.2 s |
| Start → `sn.notes()` returns (listing + page counts) | 17 s | 15 s | −2 s |
| `keywords()` for 624 notes | 63 s | ~39 s | −24 s |
| Report rows + variants | 2 s | 1 s | −1 s |
| Log size | 258 KB, 1 574 lines | ~40 KB, 487 lines | |

Same result: 625 notes, 461 keywords, 16 variant groups, the same protected note left out.

**Reading it:**
- **Script time −3.2 s is tracing:** formatting ~1 100 trace lines (arguments as JSON, durations).
- **Reading −23 s is mostly not tracing.** Tracing doesn't add host calls, and the page-count phase,
  where tracing writes only one line, barely changed. The keyword phase shrank by 40 %: most likely the
  device still had the files in its file cache from 14 minutes earlier (the 9.9 s outlier alone was
  probably most of a "cold" read). Both changed at once, so this run can't separate them.
- **Rule of thumb, updated:** ~0.09 s per note warm, ~0.13 s cold; 600 notes ≈ 55–80 s.

**To separate the two effects:** one more untraced run now (warm; if ~55 s again, the cache explains
it), and later one traced run after the device has been used for other things (cold + trace).

## 2026-11-29: keyword-index.js over all of Note/ (0.2.0 build, A5 X, tracing on)

Log: `EXPORT/SuperRunner/Logs/2026-11-29_1647_keyword-index.log` (1 574 lines, 258 KB).

**Result:** 625 notes (1 protected note left out), 759 keywords on 109 notes, 461 distinct keywords,
16 variant groups. **81.5 s wall: 76.3 s reading, 5.2 s script.**

| Phase | Wall | What |
|---|---|---|
| Start → `sn.notes()` returns | 17 s | native listing (~0.6 s, I0-7) + one `getNoteTotalPageNum` per note (~25 ms each) |
| `keywords()` for 624 notes | 63 s | sum of trace times 60.4 s; ~2.6 s between calls (JS, trace lines, progress) |
| Report rows + variants | 2 s | 461 `sn.report.add` (traced) and the variant grouping |

`keywords()` per note: mean 97 ms, **median 51 ms**, p90 162 ms, p99 422 ms, max **9 853 ms**.
Notes with keywords: mean 144 ms; without: 87 ms. Distribution: 305 calls under 50 ms, 170 at 50–99,
70 at 100–149, the rest above.

**Findings**

1. **Reading dominates (94 %).** The 5-minute time limit is nowhere near: script time was 5.2 s. Excluding
   reads from the budget was the right call; for the user, the wall time is what counts.
2. **Page counts up front cost ~16 s (20 %).** `sn.notes()` reads every page count before it returns, because
   `pageCount` is a field and `keywords()` needs the page list for `getKeyWords`.
3. **One outlier = 12 % of the run.** `2023 calendar.note` took 9.9 s for 0 keywords; the next slowest was
   0.8 s. Likely many pages or many links (a calendar). The cost of `getKeyWords` grows with what is in the
   file, not with the number of keywords found.
4. **The I0 estimate was low.** I0-7 measured 39 ms per `getKeyWords` on the first 200 notes; over all notes
   the median is similar (51 ms) but the tail (old, large notes in `4 Archive`) doubles the mean.
   Rule of thumb now: **~0.13 s per note for page count + keywords, ~80 s for 600 notes.**
5. **Tracing is affordable but large:** 1 087 trace lines, 258 KB of log. Its time cost is part of the
   ~2.6 s between calls; to be confirmed with a run without tracing.

**Ideas (not scheduled; each needs its own design):**

- **Persistent read cache across runs**, keyed by path + mtime + size, in the plugin's private folder.
  A note that didn't change since the last run isn't read again: a second keyword-index run would take
  seconds instead of 80 s. Safe for reads because mtime/size change with every save; Apply still checks
  fresh fingerprints. Open: does the NOTE app always update mtime on save (I0 suggests yes)?
- **Lazy page counts:** check on the device whether `getKeyWords(path, [])` or a large page list returns all
  keywords without knowing the count. If so, `pageCount` can be read on first use and a keyword-only
  folder run saves ~16 s.
- **Slow-note summary in the log:** after a run, one line with the 3 slowest reads over 2 s ("slowest:
  2023 calendar.note keywords 9.9 s"), also without tracing, so outliers are visible.
- **Script authors (skill, pitfalls):** narrow the folder (`Note/2 Areas` instead of `Note`) when the task
  allows; read `keywords()` before `titles()`/`stars()` and only where needed.

**To measure next:** the same run without tracing; a second run right after (to see any OS-level file
caching); `standardize-keywords.js` apply time per note (insert + delete with a fresh index lookup).
