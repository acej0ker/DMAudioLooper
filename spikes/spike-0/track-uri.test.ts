import { describe, expect, it } from "vitest";
import { toTrackUri } from "./track-uri";

const ID = "4uLU6hMCjMI75M1A2tKUQC";

describe("toTrackUri", () => {
  it.each([
    `spotify:track:${ID}`,
    `https://open.spotify.com/track/${ID}`,
    `https://open.spotify.com/track/${ID}?si=abc123`,
    `https://open.spotify.com/intl-de/track/${ID}`,
    `  https://open.spotify.com/track/${ID}  `,
  ])("accepts %s", (text) => {
    expect(toTrackUri(text)).toBe(`spotify:track:${ID}`);
  });

  it.each([
    "",
    `spotify:album:${ID}`,
    "https://open.spotify.com/track/short",
    "https://example.com/track/x",
  ])("rejects %s", (text) => {
    expect(toTrackUri(text)).toBeUndefined();
  });
});
