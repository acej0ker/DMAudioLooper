// Brands exist only at compile time, so these constructors are the one place a plain number becomes one.
export type TrackMs = number & { readonly __brand: "TrackMs" };
export type PerfMs = number & { readonly __brand: "PerfMs" };

export const trackMs = (ms: number): TrackMs => ms as TrackMs;
export const perfMs = (ms: number): PerfMs => ms as PerfMs;
export const nowMs = (): PerfMs => perfMs(performance.now());

export interface Anchor {
  readonly positionMs: TrackMs;
  readonly receivedAtMs: PerfMs;
  readonly paused: boolean;
}

export function estimatePosition(anchor: Anchor, atMs: PerfMs): TrackMs {
  if (anchor.paused) return anchor.positionMs;
  return trackMs(anchor.positionMs + (atMs - anchor.receivedAtMs));
}

const TIMESTAMP = /^(?:(\d+):)?(\d{1,2}(?:\.\d{1,3})?)$/;

/** Parses `m:ss.mmm` or `ss.mmm` into whole milliseconds. */
export function parseTimestamp(text: string): TrackMs | undefined {
  const match = TIMESTAMP.exec(text.trim());
  if (!match) return undefined;
  const minutes = Number(match[1] ?? "0");
  const seconds = Number(match[2]);
  if (match[1] !== undefined && seconds >= 60) return undefined;
  return trackMs(Math.round((minutes * 60 + seconds) * 1000));
}

export function formatTimestamp(ms: TrackMs): string {
  const wholeMs = Math.round(ms);
  const minutes = Math.floor(wholeMs / 60_000);
  const seconds = ((wholeMs % 60_000) / 1000).toFixed(3).padStart(6, "0");
  return `${String(minutes)}:${seconds}`;
}
