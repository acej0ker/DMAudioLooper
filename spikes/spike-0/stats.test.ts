import { describe, expect, it } from "vitest";
import { percentile, summarize } from "./stats";

describe("percentile", () => {
  it("interpolates between neighbours", () => {
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile([10, 20], 95)).toBeCloseTo(19.5);
  });

  it("does not depend on input order", () => {
    expect(percentile([4, 1, 3, 2], 50)).toBe(2.5);
  });

  it("returns the only value for a single-element list", () => {
    expect(percentile([7], 95)).toBe(7);
  });

  it("returns NaN for an empty list", () => {
    expect(percentile([], 50)).toBeNaN();
  });
});

describe("summarize", () => {
  it("reports count, median, p95, min and max", () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(summarize(values)).toEqual({
      n: 100,
      median: 50.5,
      p95: 95.05,
      min: 1,
      max: 100,
    });
  });

  it("reports NaN statistics for no values", () => {
    const summary = summarize([]);
    expect(summary.n).toBe(0);
    expect(summary.median).toBeNaN();
  });
});
