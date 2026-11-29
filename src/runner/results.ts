/**
 * Results a script reports (technical-design-0.2.md §5.2): rows for the Results tab, each with an
 * optional note and page for "Go to", section headers, and tallies. Also mirrored into the run log.
 */
import {MAX_RESULT_ROWS, MAX_RESULT_TEXT} from '../domain/limits';
import {formatLogValue} from '../domain/runLogFormat';

export type ResultRow =
  | {kind: 'section'; title: string}
  | {kind: 'row'; id: number; text: string; notePath: string | null; noteName: string | null; /** counted from 1 */ page: number | null};

export class ResultsCollector {
  readonly rows: ResultRow[] = [];
  readonly counts = new Map<string, number>();
  /** Rows not kept because of MAX_RESULT_ROWS (they are still in the log). */
  dropped = 0;
  private nextId = 1;

  get reportedRows(): number {
    return this.rows.filter(r => r.kind === 'row').length + this.dropped;
  }

  private keep(row: ResultRow): void {
    if (this.rows.length >= MAX_RESULT_ROWS) {
      if (row.kind === 'row') {this.dropped++;}
      return;
    }
    this.rows.push(row);
  }

  section(title: string): void {
    this.keep({kind: 'section', title: title.slice(0, MAX_RESULT_TEXT)});
  }

  add(text: string, notePath: string | null, noteName: string | null, page: number | null): void {
    this.keep({kind: 'row', id: this.nextId++, text: text.slice(0, MAX_RESULT_TEXT), notePath, noteName, page});
  }

  count(key: string, n: number): void {
    this.counts.set(key, (this.counts.get(key) ?? 0) + n);
  }

  /** "renamed 11 · duplicates removed 3" */
  countsLine(): string {
    return [...this.counts.entries()].map(([k, v]) => `${k} ${formatLogValue(v)}`).join(' · ');
  }

  get empty(): boolean {
    return this.rows.length === 0 && this.counts.size === 0 && this.dropped === 0;
  }
}
