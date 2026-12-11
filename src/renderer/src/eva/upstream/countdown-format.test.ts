import { describe, expect, it } from "vitest";
import { formatEvaCountdown } from "./countdown-format";

describe("Eva countdown format", () => {
  it.each([
    [284_810, "4:44.81"], [26 * 3_600_000, "26:00:00.00"], [3_600_010, "1:00:00.01"],
    [3_599_990, "59:59.99"], [60_000, "1:00.00"], [59_990, "0:59.99"],
    [1, "0:00.01"], [0, "0:00.00"], [-15_000, "0:00.00"], [NaN, "—"],
  ] as const)("formats %i ms remaining as %s", (remainingMs, expected) => {
    expect(formatEvaCountdown(remainingMs)).toBe(expected);
  });
});
