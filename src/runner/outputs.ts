/**
 * Output files a script writes with `sn.out.write` (technical-design-0.2.md §5.1). They are collected
 * in memory while the script runs and written by SuperRunner when the run ends without an error, into
 * EXPORT/SuperRunner/Outputs/<folder>/ through the root-locked native module. So a script still never
 * writes anything itself, and a failed run leaves no half-written files.
 */
import {MAX_OUTPUT_BYTES, MAX_OUTPUT_FILES, OUTPUT_FILE_NAME} from '../domain/limits';
import {Rights} from '../domain/rights';
import {writeOutputFile} from '../supernote/superRunnerFile';
import {errorMessage} from '../utils/errorMessage';
import {ScriptCallError} from './planRecorder';

export interface WrittenOutput {
  /** "Outputs/keyword-index/index.csv" */
  path: string;
  bytes: number;
}

export type OutputsResult = {written: WrittenOutput[]; problem: string | null};

function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) {n += 1;} else if (c < 0x800) {n += 2;} else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else {n += 3;}
  }
  return n;
}

export class OutputCollector {
  private readonly files = new Map<string, {folder: string; name: string; text: string}>();

  /** `ownFolder`: the script's own folder below Outputs/ (its file name's slug). */
  constructor(private readonly rights: Rights, readonly ownFolder: string) {}

  get count(): number {
    return this.files.size;
  }

  private totalBytes(): number {
    let n = 0;
    this.files.forEach(f => (n += utf8Length(f.text)));
    return n;
  }

  /** Validates and keeps one file; a second write to the same name replaces the first. Returns its path. */
  write(name: unknown, text: unknown, options?: {folder?: unknown}): string {
    if (typeof name !== 'string' || !OUTPUT_FILE_NAME.test(name)) {
      throw new ScriptCallError(`sn.out.write: "${String(name)}" isn't an output file name: a name like report.txt (letters, digits, space, . - _, and an extension)`);
    }
    if (typeof text !== 'string') {throw new ScriptCallError(`sn.out.write: the text must be a string, got ${typeof text}`);}
    let folder = this.ownFolder;
    if (options?.folder !== undefined) {
      const f = options.folder;
      const declared = this.rights.output.some(o => o.kind === 'folder' && o.name === f);
      if (typeof f !== 'string' || (f !== this.ownFolder && !declared)) {
        throw new ScriptCallError(`sn.out.write: folder "${String(f)}" isn't declared: add // @output folder:${String(f)} to the header`);
      }
      folder = f;
    }
    const key = `${folder}/${name}`;
    const before = this.files.get(key);
    if (!before && this.files.size >= MAX_OUTPUT_FILES) {throw new ScriptCallError(`sn.out.write: more than ${MAX_OUTPUT_FILES} output files`);}
    this.files.set(key, {folder, name, text});
    if (this.totalBytes() > MAX_OUTPUT_BYTES) {
      if (before) {this.files.set(key, before);} else {this.files.delete(key);}
      throw new ScriptCallError(`sn.out.write: the output files would be larger than ${MAX_OUTPUT_BYTES / 1024 / 1024} MB together`);
    }
    return `Outputs/${key}`;
  }

  /** Writes every kept file. Stops at the first failure and says which files weren't written. */
  async flush(): Promise<OutputsResult> {
    const written: WrittenOutput[] = [];
    for (const f of this.files.values()) {
      try {
        const bytes = await writeOutputFile(f.folder, f.name, f.text);
        written.push({path: `Outputs/${f.folder}/${f.name}`, bytes});
      } catch (e) {
        const left = this.files.size - written.length;
        return {written, problem: `${left} output file${left === 1 ? '' : 's'} not written: ${errorMessage(e)}`};
      }
    }
    return {written, problem: null};
  }
}
