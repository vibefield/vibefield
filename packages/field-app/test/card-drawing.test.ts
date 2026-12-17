import type { HandMetrics } from "@vibecook/ice/desk/kit";
import type { CardDrawing, CardMark } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import {
  DRAWN,
  PEN,
  readDrawing,
  sweepOf,
  type Written,
  writtenOf,
} from "../src/frame/cards/face/card-drawing";

// What a kind draws of its object on its card (CF, 2026-12-16; DESIGN.md §8 "A card"): a plugin's word, so what the host
// keeps of it is read here mark by mark; and the pen's clock when the card is picked up.

const METRICS: HandMetrics = { ascent: 0.96, descent: 0.3, advance: () => 0.4 };
const BLACK = [0, 0, 0] as const;
const WORDS = { as: "words", text: "plan", x: 60, y: 50, size: 9, ink: [BLACK] };
const STROKE = {
  as: "stroke",
  points: [
    [0, 0],
    [10, 10],
  ],
  width: 0.5,
  ink: BLACK,
};
const read = (...marks: unknown[]): readonly CardMark[] => readDrawing({ marks })?.marks ?? [];

describe("what the host keeps of a kind's drawing", () => {
  it("keeps what it can read as it is, a copy with nothing of the kind's own in it", () => {
    const given = {
      marks: [{ ...WORDS, onclick: "x" }, STROKE],
      bloom: { x: 1, y: 2, hues: [{ angle: 30, colour: BLACK, more: 1 }] },
      script: "x",
    };
    const kept = readDrawing(given);
    expect(kept).toEqual({
      marks: [WORDS, STROKE],
      bloom: { x: 1, y: 2, hues: [{ angle: 30, colour: BLACK }] },
    });
    given.marks.length = 0;
    expect(kept?.marks).toHaveLength(2);
  });

  it("leaves out a mark it cannot read, and keeps the rest", () => {
    for (const bad of [
      null,
      "words",
      { ...WORDS, as: "image", src: "https://a.example/x.png" },
      { ...WORDS, text: 4 },
      { ...WORDS, text: " \n " },
      { ...WORDS, x: Number.NaN },
      { ...WORDS, y: "50" },
      { ...WORDS, size: Number.POSITIVE_INFINITY },
      { ...WORDS, ink: [] },
      { ...WORDS, ink: "url(https://a.example/x)" },
      { ...WORDS, ink: [["red", 0, 0]] },
      { ...STROKE, points: [[0, 0]] },
      { ...STROKE, points: [[0, 0], [1]] },
      { ...STROKE, points: "M0 0L9 9" },
      { ...STROKE, width: undefined },
      { ...STROKE, ink: [0, 0] },
    ])
      expect(read(bad, WORDS), JSON.stringify(bad)).toEqual([WORDS]);
  });

  it("holds every number to what a card can show", () => {
    const [words, stroke] = read(
      { ...WORDS, x: 1e9, y: -1e9, size: 900, ink: [[-1, 0.5, 7]] },
      { ...STROKE, width: 500 },
    );
    expect(words).toEqual({ ...WORDS, x: DRAWN.far, y: -DRAWN.far, size: 60, ink: [[0, 0.5, 1]] });
    expect(stroke).toMatchObject({ width: 12 });
  });

  it("keeps so many marks, letters and points, and no more", () => {
    expect(read(...Array.from({ length: 5000 }, () => STROKE))).toHaveLength(DRAWN.marks);
    const letters = read(...Array.from({ length: 50 }, () => ({ ...WORDS, text: "a".repeat(90) })));
    const written = letters.reduce(
      (n, mark) => n + (mark.as === "words" ? mark.text.length : 0),
      0,
    );
    expect(written).toBe(DRAWN.letters);
    const long = { ...STROKE, points: Array.from({ length: 99_999 }, (_, at) => [at % 100, 1]) };
    const points = read(long, long).reduce(
      (n, mark) => n + (mark.as === "stroke" ? mark.points.length : 0),
      0,
    );
    expect(points).toBe(DRAWN.points);
    // one line is one line
    expect(read({ ...WORDS, text: "a\n\tb" })).toEqual([{ ...WORDS, text: "a b" }]);
  });

  it("is nothing with no mark left, whatever blooms; and a bloom it cannot read is no bloom", () => {
    const bloom = { x: 1, y: 1, hues: [{ angle: 0, colour: BLACK }] };
    for (const given of [null, undefined, 7, "x", [], {}, { marks: {} }, { marks: [], bloom }])
      expect(readDrawing(given)).toBeNull();
    for (const bad of [
      {},
      { ...bloom, x: null },
      { ...bloom, hues: [{ angle: 0, colour: "red" }] },
    ])
      expect(readDrawing({ marks: [WORDS], bloom: bad })).toEqual({ marks: [WORDS] });
  });
});

describe("as the pen writes it", () => {
  const marks = [WORDS, STROKE, { ...WORDS, text: "ask 👩‍🎨" }] as unknown as CardDrawing["marks"];
  const pens = (written: readonly Written[]) =>
    written.flatMap((mark) => (mark.as === "words" ? mark.letters.map((l) => l.pen) : [mark.pen]));

  it("takes its marks in their order, a letter after a letter, quick at first, and is done in 2.6 s", () => {
    const times = pens(writtenOf(marks, METRICS));
    expect(times).toHaveLength(4 + 1 + 4);
    for (let at = 1; at < times.length; at += 1)
      expect(times[at]?.at).toBeGreaterThan(times[at - 1]?.at ?? Number.NaN);
    expect(times[0]?.at).toBe(0);
    const step = (at: number): number => (times[at + 1]?.at ?? 0) - (times[at]?.at ?? 0);
    expect(step(0)).toBeLessThan(step(6));
    expect(times.at(-1)?.at).toBeLessThan(PEN.whole);
    expect(PEN.whole).toBe(2.6);
  });

  it("stands a line's middle and its baseline where the kind said, and writes a character whole", () => {
    const [plan, , emoji] = writtenOf(marks, METRICS);
    if (plan?.as !== "words" || emoji?.as !== "words") throw new Error("no words");
    expect([plan.x, plan.y]).toEqual([60, 50]);
    const xs = plan.letters.map(({ letter }) => letter.x);
    expect(xs[0]).toBeCloseTo(-(4 * 0.4 * 9) / 2, 0);
    for (const { letter } of plan.letters) expect(Math.abs(letter.y)).toBeLessThan(0.6);
    expect(emoji.letters.map(({ letter }) => letter.ch)).toEqual(["a", "s", "k", "👩‍🎨"]);
  });
});

describe("the bloom's one sweep", () => {
  it("turns each hue to its own side, from CSS's top, and closes on the first with no seam", () => {
    const sweep = sweepOf({
      x: 60,
      y: 52,
      hues: [
        { angle: 170, colour: [0, 0, 1] },
        { angle: -20, colour: [1, 0, 0] },
      ],
    });
    expect(sweep).toBe(
      "conic-gradient(from 260deg at 60px 52px in oklab, rgb(0 0 255) 0deg, rgb(255 0 0) 170deg, rgb(0 0 255) 360deg)",
    );
  });
});
