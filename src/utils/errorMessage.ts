// Adapted from Kept GTD src/utils/errorMessage.ts (gtdpara 0.25.1). References to docs/dev/history/ below are Kept GTD's design docs.
/** The text of a caught value: an Error's message, anything else as a string. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
