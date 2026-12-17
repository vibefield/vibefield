// The map's card in the hand (DESIGN.md §8 "A card", an object that draws its own), as numbers: where its words stand,
// what of a big map is left, what order the pen takes, and whose colours bloom.
import type { CardDrawing, CardMark } from "@vibefield/plugin-sdk/desk";
import { agentReadApi } from "@vibefield/plugin-sdk/desk";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { beforeAll, describe, expect, it } from "vitest";
import { mapCard } from "../src/card";
import { encodeMap, fromOutline } from "../src/model";
import { keepMapLook, type MapLook, type MindMapPalette, mapLook } from "../src/theme";
import { bigOutline, MONO, WATER } from "./fixtures";

/** What a line may be wider or narrower by than its letters say: the hand writes each a touch larger or smaller. */
const STRAY = 0.4;
/** Caveat's own mean: a letter well under half an em. The suite's MONO is wider than any hand. */
const HAND = { ...MONO, advance: (ch: string) => (ch === " " ? 0.25 : 0.38) };
let look: MapLook;
beforeAll(() => {
  look = keepMapLook(mapLook(productPalette.light as MindMapPalette));
});

type Words = Extract<CardMark, { as: "words" }>;
type Stroke = Extract<CardMark, { as: "stroke" }>;
const drawn = (outline: string, props: Record<string, unknown> = {}): CardDrawing => {
  const map = encodeMap(fromOutline(outline, 7));
  const card = mapCard(agentReadApi({ map, seed: 7, ...props }), HAND);
  if (card === null) throw new Error("the map gave no card");
  return card;
};
const words = (card: CardDrawing): Words[] =>
  card.marks.filter((m): m is Words => m.as === "words");
const strokes = (card: CardDrawing): Stroke[] =>
  card.marks.filter((m): m is Stroke => m.as === "stroke");
const said = (card: CardDrawing): string[] => words(card).map((w) => w.text);

const SPRING =
  "spring show\n  prints\n    big print\n    framer by fri*\n    mats\n  space\n    the studio\n    long ruler\n  guests\n    the list\n  sound\n    playlist\n  posters\n    the wall";
const KYOTO =
  "Kyoto\n  stay\n    ryokan\n  see\n    moss garden*\n    Kiyomizu\n  eat\n    kaiseki\n    yudofu\n    matcha\n  tea\n    Uji\n  get there\n    JR pass\n  pack\n    camera\n  budget\n    yen";
const LONG = `${"Quarterly planning for the whole design team ".repeat(6)}\n  ${"hiring ".repeat(50)}\n    photosynthesis`;
const MAPS: Readonly<Record<string, string>> = {
  SPRING,
  KYOTO,
  WATER,
  LONG,
  lone: "lighthouse",
  one: "lighthouse\n  the keeper",
  hundreds: bigOutline(8),
  many: bigOutline(60, 1, 0),
  deep: "a\n  b\n    c\n      d\n        e\n          f\n            g\n              h",
};

describe("where a map stands on its card", () => {
  it("keeps every word and every stroke in its room, under the card's marks and clear of its sides", () => {
    for (const [name, outline] of Object.entries(MAPS)) {
      const card = drawn(outline);
      for (const { text, x, y, size } of words(card)) {
        const half = ([...text].reduce((w, ch) => w + HAND.advance(ch), 0) * size) / 2;
        expect(x - half, `${name}: ${text}`).toBeGreaterThanOrEqual(8 - STRAY);
        expect(x + half, `${name}: ${text}`).toBeLessThanOrEqual(112 + STRAY);
        expect(y - 0.76 * size, `${name}: ${text}`).toBeGreaterThanOrEqual(30 - 0.01);
        expect(y, `${name}: ${text}`).toBeLessThanOrEqual(160);
      }
      for (const { points } of strokes(card))
        for (const [x, y] of points) {
          expect(x, name).toBeGreaterThanOrEqual(8 - 0.01);
          expect(x, name).toBeLessThanOrEqual(112 + 0.01);
          expect(y, name).toBeGreaterThanOrEqual(30 - 0.01);
          expect(y, name).toBeLessThanOrEqual(160 + 0.01);
        }
    }
  });

  it("stands the centre's words where the fan shows them, all their lines, whatever grows round them", () => {
    for (const [name, outline] of Object.entries(MAPS)) {
      const card = drawn(outline);
      const size = Math.max(...words(card).map((w) => w.size));
      const centre = words(card).filter((w) => w.size === size);
      expect(centre[0], name).toBe(words(card)[0]);
      for (const { y } of centre) expect(y, name).toBeLessThanOrEqual(66);
    }
  });

  it("writes no word too small to read, and none larger than its law", () => {
    for (const [name, outline] of Object.entries(MAPS)) {
      const sizes = words(drawn(outline)).map((w) => w.size);
      expect(Math.min(...sizes), name).toBeGreaterThanOrEqual(3.6);
      expect(Math.max(...sizes), name).toBeLessThanOrEqual(4.6 * 3.4 + 0.01);
    }
  });
});

describe("what a card has room for", () => {
  it("is the whole of a small map, in outline order, its leaves with it", () => {
    expect(said(drawn(SPRING))).toEqual([
      "spring show",
      "prints",
      "big print",
      "framer by fri",
      "mats",
      "space",
      "the studio",
      "long ruler",
      "guests",
      "the list",
      "sound",
      "playlist",
      "posters",
      "the wall",
    ]);
    expect(said(drawn("lighthouse"))).toEqual(["lighthouse"]);
  });

  it("is a big map's head: its deepest ideas go first, then its last branches, and nothing is counted", () => {
    const hundreds = said(drawn(bigOutline(8)));
    expect(hundreds[0]).toBe("the plan");
    for (let b = 1; b <= 8; b += 1) expect(hundreds).toContain(`branch ${b}`);
    expect(hundreds.some((text) => text.includes("leaf"))).toBe(false);
    const many = said(drawn(bigOutline(60, 1, 0)));
    expect(many.slice(0, 2)).toEqual(["the plan", "branch 1"]);
    expect(many.length).toBeGreaterThan(8);
    expect(many.length).toBeLessThanOrEqual(25);
    expect(many.some((text) => text.startsWith("+"))).toBe(false);
  });

  it("leaves out what is folded away and what says nothing", () => {
    expect(said(drawn("plan\n  + first\n    read\n    ask\n  second"))).toEqual([
      "plan",
      "first",
      "second",
    ]);
  });

  it("cuts what an idea says to a line or two, and breaks no word a card can hold", () => {
    const lines = said(drawn(LONG));
    expect(lines.filter((text) => text.endsWith("…")).length).toBe(2);
    expect(lines.length).toBeLessThanOrEqual(6);
    expect(said(drawn("plan\n  photosynthesis"))).toEqual(["plan", "photosynthesis"]);
  });

  it("is the same tree for a web, and is asked in no time of the most a map holds", () => {
    expect(drawn(SPRING, { shape: "web", leaves: "each" })).toEqual(drawn(SPRING));
    const t0 = performance.now();
    drawn(bigOutline(40, 8, 5));
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("is nothing for a map never written, whose still is its card", () => {
    expect(mapCard(agentReadApi({ map: "", seed: 7 }), HAND)).toBeNull();
    expect(mapCard(agentReadApi({}), HAND)).toBeNull();
  });
});

describe("as the pen writes it", () => {
  it("draws the curve to an idea just before its words, and a keeper's ring just after, in the red pen", () => {
    const { marks } = drawn("plan\n  first*\n    read\n  second");
    expect(marks.map((m) => (m.as === "words" ? m.text : "~"))).toEqual([
      "plan",
      "~",
      "first",
      "~",
      "read",
      "~",
      "second",
    ]);
    const [, curve, , ring] = marks as [CardMark, Stroke, CardMark, Stroke];
    expect(ring.ink).toEqual(look.pens["red"]);
    expect(curve.ink).not.toEqual(look.pens["red"]);
    // a ring goes round its words and past where it began
    const [from, to] = [ring.points[0], ring.points[ring.points.length - 1]];
    expect(
      Math.hypot((from?.[0] ?? 0) - (to?.[0] ?? 0), (from?.[1] ?? 0) - (to?.[1] ?? 0)),
    ).toBeLessThan(20);
  });
});

describe("whose colours bloom", () => {
  it("each branch's, toward where it grows, so two maps never bloom alike", () => {
    const five = drawn(SPRING);
    const seven = drawn(KYOTO);
    expect([five.bloom?.hues.length, seven.bloom?.hues.length]).toEqual([5, 7]);
    // the first ideas stand right of the centre, the last ones left
    const turned = five.bloom?.hues.map(({ angle }) => Math.cos((angle * Math.PI) / 180) > 0);
    expect(turned).toEqual([true, true, true, false, false]);
    expect(new Set(seven.bloom?.hues.map(({ colour }) => colour.join())).size).toBe(7);
    // round the centre's own words
    const centre = words(five)[0];
    expect(five.bloom?.x).toBeCloseTo(centre?.x ?? Number.NaN, 6);
  });

  it("a lone centre's is its own one colour", () => {
    expect(drawn("lighthouse").bloom?.hues).toHaveLength(1);
  });

  it("none in a map of one ink, which is written in its pen and ringed in the red", () => {
    const card = drawn("plan\n  first*", { colour: "ink", pen: "fountain" });
    expect(card.bloom).toBeUndefined();
    const inks = new Set(words(card).flatMap((w) => w.ink.map((ink) => ink.join())));
    expect(inks.size).toBe(1);
    expect(strokes(card).at(-1)?.ink).toEqual(look.pens["red"]);
  });
});
