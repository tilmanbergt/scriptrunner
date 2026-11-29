/**
 * Protected (encrypted) notes. The Supernote refuses every file call on a note locked with a password
 * ("The file is encrypted and cannot be used"). SuperRunner doesn't try to get around that: a note that
 * answers so is left out of `sn.notes()` and not read or changed again in that run. Pure.
 */

const PROTECTED = /encrypt/i;

/** Whether a host error says the note is protected. */
export function isProtectedNoteError(e: unknown): boolean {
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  return PROTECTED.test(message);
}

/** Thrown by the run's reads for a protected note, once it is known to be one. */
export class ProtectedNoteError extends Error {
  constructor(readonly path: string) {
    super(`${path} is protected (encrypted): SuperRunner doesn't read or change protected notes`);
    this.name = 'ProtectedNoteError';
  }
}
