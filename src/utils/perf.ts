/**
 * SuperRunner has no performance tracing. These no-ops keep the files adapted from Kept GTD
 * (log.ts, PagedSection.tsx, useMeasuredHeight.ts, screenRefresh.ts, pluginPermissions.ts) as
 * close to their originals as possible, so fixes can be carried over by hand.
 */
type Meta = Record<string, unknown>;

export function perfStart(): number {
  return 0;
}

export function perfEnd(_label: string, _token: number, _meta?: Meta): void {}

export function perfMark(_label: string, _meta?: Meta): void {}

export function perfCount(_label: string, _n = 1): void {}

export function perfAccum(_label: string, _token: number): void {}
