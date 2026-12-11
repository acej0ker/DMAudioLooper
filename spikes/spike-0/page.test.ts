import { describe, expect, it } from "vitest";
import { parseInteger } from "./page";

describe("parseInteger", () => {
  it.each([
    ["0", 0],
    ["250", 250],
    [" 700 ", 700],
  ])("accepts %s", (text, expected) => {
    expect(parseInteger(text, 0, 700)).toBe(expected);
  });

  it.each(["", "   ", "-1", "701", "12.5", "abc"])("rejects %j", (text) => {
    expect(parseInteger(text, 0, 700)).toBeUndefined();
  });
});
