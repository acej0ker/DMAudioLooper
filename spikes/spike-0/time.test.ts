import { describe, expect, it } from "vitest";
import {
  estimatePosition,
  formatTimestamp,
  parseTimestamp,
  perfMs,
  trackMs,
} from "./time";

describe("parseTimestamp", () => {
  it.each([
    ["1:20.000", 80_000],
    ["1:20.4", 80_400],
    ["0:08", 8_000],
    ["80.5", 80_500],
    ["  2:05.125 ", 125_125],
  ])("parses %s", (text, expected) => {
    expect(parseTimestamp(text)).toBe(expected);
  });

  it.each(["", "abc", "1:60.000", "1:2:3", "-5", "1.2345"])(
    "rejects %s",
    (text) => {
      expect(parseTimestamp(text)).toBeUndefined();
    },
  );
});

describe("formatTimestamp", () => {
  it("formats minutes, seconds and milliseconds", () => {
    expect(formatTimestamp(trackMs(80_400))).toBe("1:20.400");
    expect(formatTimestamp(trackMs(8_000))).toBe("0:08.000");
  });

  it("rounds to whole milliseconds before carrying into minutes", () => {
    expect(formatTimestamp(trackMs(59_999.6))).toBe("1:00.000");
    expect(formatTimestamp(trackMs(1_234.4))).toBe("0:01.234");
  });

  it("round-trips with parseTimestamp", () => {
    expect(formatTimestamp(parseTimestamp("3:07.250") ?? trackMs(0))).toBe(
      "3:07.250",
    );
  });
});

describe("estimatePosition", () => {
  const anchor = {
    positionMs: trackMs(10_000),
    receivedAtMs: perfMs(500),
    paused: false,
  };

  it("extrapolates while playing", () => {
    expect(estimatePosition(anchor, perfMs(750))).toBe(10_250);
  });

  it("holds the position while paused", () => {
    expect(estimatePosition({ ...anchor, paused: true }, perfMs(750))).toBe(
      10_000,
    );
  });
});
