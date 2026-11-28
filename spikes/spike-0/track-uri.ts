const TRACK_LINK =
  /^(?:spotify:track:|https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/)([A-Za-z0-9]{22})(?:\?.*)?$/;

/** Accepts a Spotify track link or URI and returns its `spotify:track:<id>` URI. */
export function toTrackUri(text: string): string | undefined {
  const id = TRACK_LINK.exec(text.trim())?.[1];
  return id === undefined ? undefined : `spotify:track:${id}`;
}
