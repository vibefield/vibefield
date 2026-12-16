import { HAND, type HandMetrics } from "@vibecook/ice/desk/kit";
import { describe, expect, it } from "vitest";
import { WINDOW } from "../src/frame/cards/card-fit";
import { CARD_H, CARD_W } from "../src/frame/cards/cards-model";
import { handInk } from "../src/frame/cards/face/hand-ink";
import { PIPS, pipAt } from "../src/frame/cards/face/mark-row";
import { stillPlace } from "../src/frame/cards/face/ObjectStill";
import { pictureOutline } from "../src/frame/cards/face/picture-shape";
import { consoleOf } from "../src/frame/cards/face/Words";

/** Where a card's previews lie (CF, 2026-12-16; DESIGN.md §8 "A card"): the geometry alone, no DOM. */

type Point = readonly [number, number];

/** Each corner of an outline, in the card's own units, and the arc that led to it. */
function cornersOf(path: string): ReadonlyArray<{ readonly at: Point; readonly radius: number }> {
  const out: Array<{ at: Point; radius: number }> = [];
  let [x, y] = [0, 0];
  for (const [, letter, rest] of path.matchAll(/([MHVA])([^MHVAZ]*)/gu)) {
    const n = (rest ?? "").trim().split(/\s+/u).map(Number);
    let radius = 0;
    if (letter === "H") x = n[0] ?? Number.NaN;
    else if (letter === "V") y = n[0] ?? Number.NaN;
    else {
      [x, y] = [n.at(-2) ?? Number.NaN, n.at(-1) ?? Number.NaN];
      if (letter === "A") radius = n[0] ?? Number.NaN;
    }
    out.push({ at: [x + WINDOW.left, y + WINDOW.top], radius });
  }
  return out;
}

describe("a picture on its card", () => {
  it("lies 6.5 inside every side, its corners 3", () => {
    expect(WINDOW).toEqual({ left: 6.5, top: 6.5, width: 107, height: 155, corner: 3 });
    expect(WINDOW.left * 2 + WINDOW.width).toBe(CARD_W);
    expect(WINDOW.top * 2 + WINDOW.height).toBe(CARD_H);
    const corners = cornersOf(pictureOutline(1));
    const [xs, ys] = [corners.map(({ at }) => at[0]), corners.map(({ at }) => at[1])];
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([6.5, 113.5]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([6.5, 161.5]);
    expect(corners.filter(({ radius }) => radius === 3)).toHaveLength(5);
  });

  it("is cut away 2 clear of its marks all the way round, however many it wears", () => {
    for (const pips of [1, 2, 3]) {
      const corners = cornersOf(pictureOutline(pips));
      const last = pipAt(pips - 1, pips);
      const at = corners.findIndex(({ radius }) => radius === PIPS.size / 2 + 2);
      const [from, to] = [corners[at - 1]?.at ?? [0, 0], corners[at]?.at ?? [0, 0]];
      // the cut's inner corner is a quarter circle about the last pip's own centre
      expect(from[0], `${pips}`).toBeCloseTo(last.x, 9);
      expect(to[1], `${pips}`).toBeCloseTo(last.y, 9);
      expect(from[1] - last.y, `${pips}`).toBeCloseTo(PIPS.size / 2 + 2, 9);
      expect(to[0] - last.x, `${pips}`).toBeCloseTo(PIPS.size / 2 + 2, 9);
    }
  });
});

describe("a desk object's still on its stock", () => {
  it("is as large as 106 × 126 takes it, in the middle of what the marks leave", () => {
    const wide = stillPlace({ width: 960, height: 640 }, 0.02);
    expect(wide.width).toBeCloseTo(106, 9);
    expect(wide.height).toBeCloseTo((106 * 640) / 960, 9);
    expect(wide.left).toBeCloseTo(7, 9);
    expect(wide.top + wide.height / 2).toBeCloseTo((PIPS.foot + CARD_H) / 2, 9);
    const tall = stillPlace({ width: 440, height: 920 }, 0.075);
    expect(tall.height).toBeCloseTo(126, 9);
    expect(tall.top).toBeGreaterThanOrEqual(PIPS.foot);
  });

  it("is cut to its corner over its long side, whichever that is", () => {
    expect(stillPlace({ width: 960, height: 640 }, 0.02).borderRadius).toBeCloseTo(2.12, 9);
    expect(stillPlace({ width: 440, height: 920 }, 0.075).borderRadius).toBeCloseTo(9.45, 9);
    expect(stillPlace({ width: 900, height: 600 }, 0).borderRadius).toBe(0);
  });

  it("holds a place for a still whose size is not known", () => {
    const { width, height, left, top } = stillPlace({ width: 0, height: 0 }, 0);
    expect([width, height]).toEqual([106, 106]);
    expect([left, top].every(Number.isFinite)).toBe(true);
  });
});

describe("a note's hand on its card", () => {
  /** Every letter 0.4 em wide, the face's own box. */
  const METRICS: HandMetrics = { ascent: 0.96, descent: 0.3, advance: () => 0.4 };
  const SHEET = { width: 102, height: 134, size: 14.57 };

  it("wraps at its width and stops at the last line whose baseline stands inside its height", () => {
    const ink = handInk("ask the framer about the big print ".repeat(20), SHEET, METRICS);
    const pitch = SHEET.size * HAND.lineHeight;
    const lines = Math.floor((SHEET.height - METRICS.ascent * SHEET.size) / pitch) + 1;
    expect(lines).toBe(8);
    const lowest = METRICS.ascent * SHEET.size + (lines - 1) * pitch;
    for (const letter of ink) {
      expect(letter.x).toBeLessThan(SHEET.width);
      // a letter rises and wanders off its baseline by a few hundredths of its size, never a line's worth
      expect(letter.y).toBeLessThan(lowest + SHEET.size * 0.06);
    }
    expect(Math.max(...ink.map((letter) => letter.y))).toBeGreaterThan(lowest - SHEET.size * 0.06);
  });

  it("gives each letter a touch of its own, and the same words the same hand", () => {
    const ink = handInk("milk and milk", SHEET, METRICS);
    expect(new Set(ink.map((letter) => letter.rot)).size).toBe(ink.length);
    for (const { rot, scale, press } of ink) {
      expect(Math.abs(rot)).toBeLessThanOrEqual(HAND.jitter.rot);
      expect(Math.abs(scale - 1)).toBeLessThanOrEqual(HAND.jitter.scale);
      expect(press).toBeGreaterThanOrEqual(HAND.jitter.press[0]);
      expect(press).toBeLessThanOrEqual(HAND.jitter.press[1]);
    }
    expect(handInk("milk and milk", SHEET, METRICS)).toEqual(ink);
  });

  it("writes a character whole, however many units it is", () => {
    const asked: string[] = [];
    const ink = handInk("bring 👩‍🎨 é", SHEET, {
      ...METRICS,
      advance: (ch) => {
        asked.push(ch);
        return 0.4;
      },
    });
    expect(ink.map((letter) => letter.ch)).toEqual([..."bring", "👩‍🎨", "é"]);
    expect(asked).toContain("👩‍🎨");
    expect(asked.some((ch) => /[-]/u.test(ch))).toBe(false);
  });
});

describe("a terminal's copy", () => {
  it("keeps its lines as they stood, its indents with them", () => {
    expect(consoleOf("\n$ ls\r\n  a.ts\n\tb.ts\n\n")).toBe("$ ls\n  a.ts\n\tb.ts");
  });

  it("ends the last line that fits in … where more follow, on the card's own width", () => {
    const thirteen = Array.from({ length: 13 }, (_, at) => `line ${at}`).join("\n");
    expect(consoleOf(thirteen)).toBe(thirteen);
    const shown = consoleOf(
      `${Array.from({ length: 12 }, (_, at) => `line ${at}`).join("\n")}\n${"x".repeat(80)}\nmore`,
    ).split("\n");
    expect(shown).toHaveLength(13);
    expect(shown.at(-1)).toBe(`${"x".repeat(24)}…`);
  });
});
