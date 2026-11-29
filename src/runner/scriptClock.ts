/**
 * The time budget of one run (docs/dev/history/technical-design-mvp.md §3.7). It measures the
 * script's own time: the clock stops while SuperRunner works for the script (an `sn` call reading
 * the note through the plugin bridge), so a long note doesn't use up the budget, while a busy loop
 * or a wait on anything else does. Calls can overlap (Promise.all over pages); the clock stops while
 * at least one is open.
 */

/** Script time a run may use before it is stopped. One value for every script; a setting later. */
export const SCRIPT_BUDGET_MS = 5 * 60 * 1000;

export class ScriptClock {
  private readonly startedAt: number;
  private pausedTotal = 0;
  private openCalls = 0;
  private pausedAt = 0;

  constructor(private readonly now: () => number = Date.now, readonly budgetMs: number = SCRIPT_BUDGET_MS) {
    this.startedAt = now();
  }

  /** Wall-clock time since the run started. */
  wallMs(): number {
    return this.now() - this.startedAt;
  }

  /** The script's own time: wall clock minus the time SuperRunner spent on `sn` calls. */
  scriptMs(): number {
    const t = this.now();
    const openPause = this.openCalls > 0 ? t - this.pausedAt : 0;
    return t - this.startedAt - this.pausedTotal - openPause;
  }

  /** Time spent inside `sn` calls so far. */
  hostMs(): number {
    return this.wallMs() - this.scriptMs();
  }

  overBudget(): boolean {
    return this.scriptMs() > this.budgetMs;
  }

  /** Runs `work` with the clock stopped. */
  async hostCall<T>(work: () => Promise<T>): Promise<T> {
    if (this.openCalls === 0) {this.pausedAt = this.now();}
    this.openCalls++;
    try {
      return await work();
    } finally {
      this.openCalls--;
      if (this.openCalls === 0) {this.pausedTotal += this.now() - this.pausedAt;}
    }
  }
}

/** "4:07" */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
