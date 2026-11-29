/**
 * One run's log (docs/dev/history/technical-design-mvp.md §3.6): lines in memory for the screen,
 * appended to EXPORT/SuperRunner/Logs/<date>_<time>_<script>.log at the end of the run, the end of
 * an apply and on discard. Writing needs FILE:WRITE, which is never asked here (gate R asked);
 * without it the log stays in memory and `saved` says so.
 */
import {appendLog} from '../supernote/superRunnerFile';
import {log, logError} from '../utils/log';
import {errorMessage} from '../utils/errorMessage';
import {formatRunLogHeader, formatRunLogLine, RunLogKind, RunLogLine, runLogFileName} from '../domain/runLogFormat';

export type SaveState = 'not yet' | 'saved' | 'not allowed' | 'failed';

export class RunLog {
  readonly fileName: string;
  readonly lines: RunLogLine[] = [];
  private header: string | null = null;
  private written = 0;
  private headerWritten = false;
  private listeners = new Set<() => void>();
  saveState: SaveState = 'not yet';

  constructor(scriptFile: string, startedAt: number, private readonly now: () => number = Date.now) {
    this.fileName = runLogFileName(startedAt, scriptFile);
  }

  setHeader(header: Parameters<typeof formatRunLogHeader>[0]): void {
    this.header = formatRunLogHeader(header);
  }

  add(kind: RunLogKind, text: string): void {
    const line = {time: this.now(), kind, text};
    this.lines.push(line);
    log('run:', formatRunLogLine(line));
    this.listeners.forEach(l => l());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Appends the lines not written yet. Never throws. */
  async flush(): Promise<SaveState> {
    const pending = this.lines.slice(this.written);
    if (pending.length === 0 && this.headerWritten) {return this.saveState;}
    const parts: string[] = [];
    if (!this.headerWritten && this.header) {parts.push(this.header);}
    parts.push(...pending.map(formatRunLogLine));
    try {
      const ok = await appendLog(this.fileName, parts.join('\n') + '\n');
      if (ok) {
        this.headerWritten = true;
        this.written += pending.length;
        this.saveState = 'saved';
      } else {
        this.saveState = 'not allowed';
      }
    } catch (e) {
      logError('RunLog.flush failed', errorMessage(e));
      this.saveState = 'failed';
    }
    this.listeners.forEach(l => l());
    return this.saveState;
  }
}
