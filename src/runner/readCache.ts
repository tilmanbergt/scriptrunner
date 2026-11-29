/**
 * Whole-note reads cached per run (technical-design-0.2.md §6.3): page count, keywords, titles and
 * five-stars, one host call per note and kind, however often a script or `std` asks. Element reads
 * aren't cached (they can be large). Safe because every change is checked against a fresh
 * fingerprint at Apply. Dropped with the run.
 */
import {isProtectedNoteError, ProtectedNoteError} from '../domain/protectedNotes';
import {storageRelative} from '../domain/rights';
import {SdkKeyword, SdkTitle} from '../supernote/keywordApi';

/** The host reads the cache uses; the supernote/ wrappers in the app, fakes in tests. */
export interface NoteReads {
  pageCount(path: string): Promise<number>;
  keywords(path: string, pageCount: number): Promise<SdkKeyword[]>;
  titles(path: string, pageCount: number): Promise<SdkTitle[]>;
  stars(path: string): Promise<number[]>;
}

export class ReadCache {
  private readonly entries = new Map<string, Promise<unknown>>();
  /** Host calls made (for tests and the trace). */
  calls = 0;

  constructor(private readonly reads: NoteReads) {}

  /** Notes the device refused as protected (encrypted) in this run: never asked again. */
  readonly protectedNotes = new Set<string>();

  private get<T>(key: string, load: () => Promise<T>): Promise<T> {
    const path = key.slice(key.indexOf(':') + 1);
    if (this.protectedNotes.has(path)) {return Promise.reject(new ProtectedNoteError(storageRelative(path)));}
    let p = this.entries.get(key) as Promise<T> | undefined;
    if (!p) {
      this.calls++;
      p = load().catch(e => {
        if (!isProtectedNoteError(e)) {throw e;}
        this.protectedNotes.add(path);
        throw new ProtectedNoteError(storageRelative(path));
      });
      // A failed read isn't kept: the next call tries again.
      p.catch(() => this.entries.delete(key));
      this.entries.set(key, p);
    }
    return p;
  }

  pageCount(path: string): Promise<number> {
    return this.get(`pages:${path}`, () => this.reads.pageCount(path));
  }

  async keywords(path: string): Promise<SdkKeyword[]> {
    const n = await this.pageCount(path);
    return this.get(`keywords:${path}`, () => this.reads.keywords(path, n));
  }

  async titles(path: string): Promise<SdkTitle[]> {
    const n = await this.pageCount(path);
    return this.get(`titles:${path}`, () => this.reads.titles(path, n));
  }

  stars(path: string): Promise<number[]> {
    return this.get(`stars:${path}`, () => this.reads.stars(path));
  }

  /** Seeds a value already known (the bound note's page count from gate R). */
  seedPageCount(path: string, n: number): void {
    this.entries.set(`pages:${path}`, Promise.resolve(n));
  }
}
