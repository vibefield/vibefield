/**
 * DESIGN.md §9 — sizes as Finder counts them, in thousands. `sizeWords` is the frame's: a size beside a
 * bound is rounded up and the bound down, so the two never read as equal, and the unit is chosen after
 * the rounding (HN B2: the copy door's refusals and a card's facts say their sizes through it, as the D6
 * refusal always has).
 */
import { describe, expect, it } from "vitest";
import { bytesParts, formatBytes, sizeWords } from "../src/format/bytes";

describe("formatBytes — a size on a page (§9, decimal; TB since 2026-12-19)", () => {
  it("says bytes, whole KB, then MB, GB and TB to a tenth", () => {
    expect(formatBytes(999)).toBe("999 bytes");
    expect(formatBytes(1_500)).toBe("2 KB");
    expect(formatBytes(2_500_000)).toBe("2.5 MB");
    expect(formatBytes(97_100_000_000)).toBe("97.1 GB");
    expect(formatBytes(1_200_000_000_000)).toBe("1.2 TB");
  });

  it("chooses the unit after rounding, so nothing reads 1000 KB, 1000 MB or 1000 GB", () => {
    expect(formatBytes(999_600)).toBe("1 MB");
    expect(formatBytes(999_960_000)).toBe("1.0 GB");
    expect(formatBytes(999_960_000_000)).toBe("1.0 TB");
    expect(formatBytes(999_940_000_000)).toBe("999.9 GB");
  });

  it("splits a size for the data numeral as it says it whole", () => {
    expect(bytesParts(97_100_000_000)).toEqual({ value: "97.1", unit: "GB" });
    expect(bytesParts(174_000_000_000)).toEqual({ value: "174.0", unit: "GB" });
    expect(bytesParts(800_000_000)).toEqual({ value: "800", unit: "MB" });
    expect(bytesParts(12)).toEqual({ value: "12", unit: "bytes" });
  });
});

describe("sizeWords — a size in the frame's words (§9)", () => {
  it("says bytes below a kilobyte, one byte as one", () => {
    expect(sizeWords(1)).toBe("1 byte");
    expect(sizeWords(999)).toBe("999 bytes");
  });

  it("chooses the unit after rounding, so nothing reads 1000 KB", () => {
    expect(sizeWords(999_600)).toBe("1 MB");
    expect(sizeWords(999_999, Math.ceil)).toBe("1 MB");
  });

  it("rounds a size up and its bound down, so a refusal never names two equal figures", () => {
    expect(sizeWords(65_537, Math.ceil)).toBe("66 KB");
    expect(sizeWords(65_536, Math.floor)).toBe("65 KB");
    expect(sizeWords(80_000, Math.ceil)).toBe("80 KB");
  });

  it("says megabytes and gigabytes to a tenth", () => {
    expect(sizeWords(67_108_864, Math.floor)).toBe("67.1 MB");
    expect(sizeWords(2_500_000_000)).toBe("2.5 GB");
  });

  it("says terabytes past a thousand GB, the unit chosen after rounding", () => {
    expect(sizeWords(1_200_000_000_000)).toBe("1.2 TB");
    expect(sizeWords(999_960_000_000)).toBe("1 TB");
  });
});
