// @vitest-environment node

import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { CARD_STOCKS } from "@vibefield/contracts";
import type { Sparklings } from "@vibefield/design-kit/spark-face";
import * as mindMap from "@vibefield/plugin-mind-map";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { glowOf, heldTo, INK_AT, PAPER_LIGHT } from "../src/frame/cards/lamp/paper-light";
import { lampOn, normalOf, TURN } from "../src/frame/cards/lamp/turn";
import { PRESS } from "../src/frame/cards/press/press-numbers";

// THE FLOORS ON EVERY STOCK (DESIGN.md §5 "The stock book", "The floors"; "The lamp, live", "How brightly"; §2.4; items
// 613 and 616; CF, 2026-12-16). Everything on a card is set in its stock's one ink at a strength of its own, and a card's
// light is the night's dim times the lamp's light on it, which CSS's `brightness()` multiplies into the ground and the
// ink alike. Turned from the lamp that product alone takes the words under 4.5:1, so the stylesheet never takes it under
// `--vf-card-light-floor`. These rows are the witness, by arithmetic over the tokens and the stylesheet's own strengths,
// since no still can stand a card at every turn. The last of them hold the light the lamp brings back as well: it lies on
// the paper, under the ink, and takes the paper no further than the ink reads on (`paper-light.ts`). What they do not
// hold: the film's light and a night's, which have their own rows (`card-lamp.test.ts`); and the press's print, which
// stands a hair from its flat paper.

const CARD_CSS = readFileSync(join(process.cwd(), "src/frame/cards/card.css"), "utf8");
const TOKENS = readFileSync(join(process.cwd(), "../design-kit/src/tokens.css"), "utf8");

type Rgb = readonly [number, number, number];

/** A rule's body in the card's stylesheet. */
function rule(selector: string): string {
  const from = CARD_CSS.indexOf(`${selector} {`);
  if (from < 0) throw new Error(`no rule ${selector}`);
  return CARD_CSS.slice(from, CARD_CSS.indexOf("}", from));
}

/** A token's value in one theme's block of tokens.css, as written, or "" where the block does not name it. */
function token(theme: ":root" | ".dark", name: string): string {
  const start = TOKENS.indexOf(`\n${theme} {`);
  if (start < 0) return "";
  const block = TOKENS.slice(start, TOKENS.indexOf("\n}", start));
  return new RegExp(`\\s${name}:\\s*([^;]+);`, "u").exec(block)?.[1]?.trim() ?? "";
}

const over = (top: Rgb, alpha: number, below: Rgb): Rgb => [
  top[0] * alpha + below[0] * (1 - alpha),
  top[1] * alpha + below[1] * (1 - alpha),
  top[2] * alpha + below[2] * (1 - alpha),
];

/** A token's colour, through the tokens it names. */
function colour(name: string): Rgb {
  const value = token(":root", name);
  const named = /^var\((--[\w-]+)\)$/u.exec(value)?.[1];
  if (named !== undefined) return colour(named);
  return hex(value);
}

function hex(value: string): Rgb {
  const digits = /^#([\da-f]{6})$/iu.exec(value)?.[1];
  if (digits === undefined) throw new Error(`not a colour this reads: ${value}`);
  const at = (from: number): number => Number.parseInt(digits.slice(from, from + 2), 16);
  return [at(0), at(2), at(4)];
}

/** The strength a rule sets the stock's ink at: its own, or the card's quiet one. */
function strengthOf(selector: string, property = "color"): number {
  const worn =
    new RegExp(`(?:^|[\\s;{])${property}:\\s*([^;]+);`, "u").exec(rule(selector))?.[1]?.trim() ??
    "";
  if (worn === "var(--card-ink)") return 1;
  if (worn === "var(--card-quiet)") return strengthOf(".vf-card", "--card-quiet");
  const mixed = /^color-mix\(in srgb, var\(--card-ink\) (\d+)%, transparent\)$/u.exec(worn)?.[1];
  if (mixed === undefined) throw new Error(`${selector} sets no strength of the ink: ${worn}`);
  return Number(mixed) / 100;
}

/** WCAG 2's relative luminance of an sRGB colour whose channels a `brightness(m)` has multiplied. */
function luminance(rgb: Rgb, m: number): number {
  const linear = (channel: number): number => {
    const c = Math.min(255, channel * m) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

/** WCAG 2's contrast of an ink on its ground, both under a `brightness(m)`. */
function contrast(ground: Rgb, ink: Rgb, m: number): number {
  const [a, b] = [luminance(ground, m), luminance(ink, m)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

interface Stock {
  readonly name: string;
  readonly paper: Rgb;
  readonly ink: Rgb;
}
const stockNamed = (name: string): Stock => ({
  name,
  paper: colour(`--vf-stock-${name}`),
  ink: colour(`--vf-stock-${name}-ink`),
});
/** Every stock with a paper of its own: the book's, and the film's two. */
const STOCKS: readonly Stock[] = [...CARD_STOCKS, "holo", "black"].map(stockNamed);
const stock = (name: string): Stock => {
  const found = STOCKS.find((one) => one.name === name);
  if (found === undefined) throw new Error(`no stock ${name}`);
  return found;
};

/** A spark's flat sky for each of the twelve palettes a seed deals, at its top and where its name stands. */
const BLACK: Rgb = [0, 0, 0];
const NIGHTS: ReadonlyArray<{ readonly name: string; readonly top: Rgb; readonly name115: Rgb }> =
  (() => {
    const kit = join(process.cwd(), "../design-kit/src/spark-face/vendor/sparks.js");
    const context = vm.createContext({ window: {} as { Sparklings?: Sparklings } });
    vm.runInContext(readFileSync(kit, "utf8"), context);
    const { Sparklings: engine } = context.window as { Sparklings?: Sparklings };
    if (engine === undefined) throw new Error("sparks.js set no window.Sparklings");
    const ground = colour("--vf-spark-night");
    return engine.PALETTES.slice(0, 12).map(({ name, deep }) => {
      const [first, second] = [hex(deep[0] ?? ""), hex(deep[1] ?? "")];
      const top = over(first, 0.38, ground);
      const foot = over(over(first, 0.6, second), 0.82, BLACK);
      // the gradient's own stops: 45% of the top at 58%, then down to the foot; the name's baseline is 115 of 168
      const at = (115 / 168 - 0.58) / 0.42;
      return { name, top, name115: over(foot, at, over(top, 0.45, foot)) };
    });
  })();

const DIM = {
  day: Number(token(":root", "--vf-card-dim")),
  night: Number(token(".dark", "--vf-card-dim")),
};
/** The floor, as tokens.css has it: 0 where it has none, so a tree without it reads what the lamp alone does. */
const FLOOR = Number(token(":root", "--vf-card-light-floor"));
/** Held flat by day, by night, and at the light floor. */
const LIGHTS = [DIM.day, DIM.night, FLOOR] as const;

const worn = ({ paper, ink }: Stock, strength: number): Rgb => over(ink, strength, paper);
/** A word's contrast on its stock at each of the three lights. */
const read = (on: Stock, strength: number): readonly number[] =>
  LIGHTS.map((m) => contrast(on.paper, worn(on, strength), m));

/** Every word a card prints, the strength the stylesheet sets it at, and the stocks it is ever printed on. */
const QUIET = strengthOf(".vf-card", "--card-quiet");
const WORDS: ReadonlyArray<{
  readonly what: string;
  readonly strength: number;
  readonly on: readonly string[];
}> = [
  { what: "a copy's words", strength: strengthOf(".vf-card-words"), on: ["house"] },
  { what: "a terminal's copy", strength: strengthOf(".vf-card-console"), on: ["house"] },
  { what: "what is on its way", strength: strengthOf(".vf-card-wait"), on: ["house", "photo"] },
  { what: "a file's name", strength: strengthOf(".vf-card-face"), on: ["kraft"] },
  { what: "a title, a name", strength: strengthOf(".vf-card-face"), on: ["holo", "black"] },
  {
    what: "where it works",
    strength: strengthOf('.vf-card-line[data-line="place"]'),
    on: ["holo", "black"],
  },
  {
    what: "what runs it",
    strength: strengthOf('.vf-card-line[data-line="run"]'),
    on: ["holo", "black"],
  },
];

/** The turn's whole reach, as a grid of 61 by 61 turns. */
const REACH: ReadonlyArray<{ readonly x: number; readonly y: number }> = Array.from(
  { length: 61 * 61 },
  (_, at) => ({
    x: TURN.reach.x * (Math.floor(at / 61) / 30 - 1),
    y: TURN.reach.y * ((at % 61) / 30 - 1),
  }),
);

/** A card's light at a turn before any floor: the night's dim times the lamp's light on it. */
const lampAlone = (turn: { readonly x: number; readonly y: number }, night: boolean): number =>
  (night ? DIM.night : DIM.day) * lampOn(normalOf(turn), night);

/** The least contrast of an ink on its ground across the turn's whole reach, each turn at the light the stylesheet's
 * one filter gives it, `max(floor, dim × lamp)`. */
function least(ground: Rgb, ink: Rgb, night: boolean, floor: number): number {
  let low = Number.POSITIVE_INFINITY;
  for (const turn of REACH) {
    low = Math.min(low, contrast(ground, ink, Math.max(floor, lampAlone(turn, night))));
  }
  return low;
}

describe("the floor under a card's light (DESIGN.md §5 'The lamp, live'; item 613)", () => {
  it("is one token, 0.72, the same by day and by night, and the card's one filter holds to it", () => {
    expect(token(":root", "--vf-card-light-floor")).toBe("0.72");
    expect(token(".dark", "--vf-card-light-floor")).toBe("");
    expect(rule(".vf-card")).toContain(
      "filter: brightness(max(var(--vf-card-light-floor), var(--vf-card-dim) * var(--vf-cards-lamp, 1)));",
    );
  });

  it("binds where the lamp alone would not hold the words: by night, and by day in the corner turned from it", () => {
    expect(FLOOR).toBeGreaterThan(DIM.night * PRESS.ambient.night);
    expect(FLOOR).toBeGreaterThan(DIM.day * PRESS.ambient.day);
    expect(FLOOR).toBeLessThan(DIM.night);
    const holo = stock("holo");
    expect(least(holo.paper, worn(holo, QUIET), true, 0)).toBeLessThan(3.5);
    expect(least(holo.paper, worn(holo, QUIET), true, FLOOR)).toBeGreaterThanOrEqual(4.5);
  });

  it("moves nothing where it does not bind: at rest, toward the lamp, and by day but for the far corner", () => {
    const rest = { x: 0, y: 0 };
    const toward = { x: TURN.reach.x, y: TURN.reach.y };
    for (const night of [false, true]) {
      // at rest a card's light is the night's dim alone, and toward the lamp it is over 1: the floor is under both
      expect(lampAlone(rest, night)).toBeCloseTo(night ? DIM.night : DIM.day, 9);
      expect(Math.max(FLOOR, lampAlone(rest, night))).toBe(lampAlone(rest, night));
      expect(lampAlone(toward, night)).toBeGreaterThan(1);
      expect(Math.max(FLOOR, lampAlone(toward, night))).toBe(lampAlone(toward, night));
    }
    // by day it binds only where the card is turned down and left, from the lamp, and lifts it by 0.04 at the most
    const bound = REACH.filter((turn) => lampAlone(turn, false) < FLOOR);
    expect(bound.length).toBeGreaterThan(0);
    expect(bound.length / REACH.length).toBeLessThan(0.06);
    for (const turn of bound) {
      expect(turn.x).toBeLessThan(0);
      expect(turn.y).toBeLessThan(0);
      expect(FLOOR - lampAlone(turn, false)).toBeLessThanOrEqual(FLOOR - PRESS.ambient.day + 1e-9);
    }
    // by night it holds up the third of the reach turned from the lamp, and nothing of the rest
    const held = REACH.filter((turn) => lampAlone(turn, true) < FLOOR).length / REACH.length;
    expect(held).toBeGreaterThan(0.25);
    expect(held).toBeLessThan(0.35);
  });
});

describe("what a card says in words holds 4.5:1 (§2.4; DESIGN.md §5 'The floors')", () => {
  it("held flat by day and by night, and at every turn the hand can make", () => {
    for (const { what, strength, on } of WORDS)
      for (const name of on) {
        const { paper, ink } = stock(name);
        const said = over(ink, strength, paper);
        expect(contrast(paper, said, 1), `${what} on ${name}, flat`).toBeGreaterThanOrEqual(4.5);
        for (const night of [false, true])
          expect(
            least(paper, said, night, FLOOR),
            `${what} on ${name}, ${night ? "by night" : "by day"}`,
          ).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("on every spark's night, whichever palette deals it", () => {
    const ink = colour("--vf-stock-night-ink");
    expect(NIGHTS).toHaveLength(12);
    // the flat sky is mixed here as the stylesheet mixes it
    const sky = rule('.vf-card[data-stock="night"]');
    for (const part of ["38%", "60%", "82%"]) expect(sky).toContain(part);
    expect(rule('.vf-card[data-stock="night"] .vf-card-stock')).toMatch(/45%.*58%/su);
    for (const { name, name115 } of NIGHTS)
      for (const m of LIGHTS)
        expect(contrast(name115, ink, m), `${name} at ${m}`).toBeGreaterThanOrEqual(4.5);
  });

  it("is under it in two places, said here: kraft's quiet words by night, and a note's lightest letters", () => {
    // kraft's ink is 8:1 whole. At 74% a file's extension, and what a file on its way says, read 4.5:1 by day alone;
    // the name beside the extension holds at every light
    const kraft = read(stock("kraft"), QUIET);
    expect(kraft[0]).toBeGreaterThanOrEqual(4.5);
    expect(kraft[1]).toBeCloseTo(3.95, 1);
    expect(kraft[2]).toBeCloseTo(3.32, 1);
    // a note is written as the desk writes it, each letter pressed between 0.8 and 0.97 of its pen
    const pen = read(stock("note"), 0.885);
    expect(pen[0]).toBeGreaterThanOrEqual(4.5);
    expect(pen[1]).toBeGreaterThanOrEqual(4.5);
    expect(pen[2]).toBeCloseTo(4.05, 1);
    expect(read(stock("note"), 1)[2]).toBeGreaterThanOrEqual(4.5);
  });

  it("never sets small words on clay, ochre or cosmic, whose ink cannot hold them", () => {
    for (const name of ["clay", "ochre", "cosmic"]) {
      expect(read(stock(name), 1)[2], name).toBeLessThan(4.5);
      expect(WORDS.some(({ on }) => on.includes(name))).toBe(false);
    }
  });

  it("calls a file's first lines its look and not its words: 44%, and a comment at 26% (§8 'A file')", () => {
    expect(strengthOf(".vf-card-lines")).toBe(0.44);
    expect(strengthOf(".vf-card-lines [data-quiet]")).toBe(0.26);
  });
});

describe("a card's marks hold 3:1 on every stock (§2.4)", () => {
  const SOLID = strengthOf(".vf-card-pip:first-child", "background");
  const RING = strengthOf(".vf-card-pip", "background");
  const GLYPH = strengthOf(".vf-card-pip");

  /** The least of a mark's pairs at each light: its disc on the paper, its glyph on its disc, the rest's on theirs. */
  const marks = (on: Stock): readonly number[] =>
    LIGHTS.map((m) => {
      const disc = worn(on, SOLID);
      const ring = worn(on, RING);
      return Math.min(contrast(on.paper, disc, m), contrast(ring, over(on.ink, GLYPH, ring), m));
    });

  it("by day, by night and at the light floor", () => {
    for (const on of STOCKS.filter(({ name }) => name !== "cosmic"))
      for (const [at, ratio] of marks(on).entries())
        expect(ratio, `${on.name} at ${LIGHTS[at]}`).toBeGreaterThanOrEqual(3);
  });

  it("on every spark's night", () => {
    const ink = colour("--vf-stock-night-ink");
    for (const { name, top } of NIGHTS)
      for (const ratio of marks({ name, paper: top, ink }))
        expect(ratio, name).toBeGreaterThanOrEqual(3);
  });

  it("but for cosmic's, whose white on orange is 3.57:1 whole: its first mark holds flat, the rest do not", () => {
    const cosmic = stock("cosmic");
    const disc = LIGHTS.map((m) => contrast(cosmic.paper, worn(cosmic, SOLID), m));
    expect(disc[0]).toBeGreaterThanOrEqual(3);
    expect(disc[1]).toBeGreaterThanOrEqual(3);
    expect(disc[2]).toBeCloseTo(2.85, 1);
    expect(Math.min(...marks(cosmic))).toBeCloseTo(2.43, 1);
  });

  it("an agent's mark and a terminal's window with them", () => {
    const mark = /color: color-mix\(in srgb, var\(--card-ink\) (\d+)%/u.exec(rule(".vf-card-star"));
    expect(mark?.[1]).toBe("92");
    for (const name of ["holo", "black"])
      for (const ratio of read(stock(name), 0.92)) expect(ratio, name).toBeGreaterThanOrEqual(3);
  });
});

describe("turned to the lamp, the ink still reads (§5 'The lamp, live'; item 619, closed by CF, 2026-12-16)", () => {
  /** Every way a card can face: the turn's reach, and a spin as far round as it goes, tipped as far as a drag tips it. */
  const FACING: ReadonlyArray<{ readonly x: number; readonly y: number }> = [
    ...REACH,
    ...Array.from({ length: 41 * 61 }, (_, at) => ({
      x: Math.floor(at / 61) / 20 - 1,
      y: (Math.PI / 2) * ((at % 61) / 30 - 1),
    })),
  ];
  /** Every light those turns show, by day and by night: what an ink reads at follows how brightly the card is lit and
   * not which turn lit it so, and the light moves without a step, so it is swept from its least to its most. */
  const STEPS = 240;
  const SHOWN = [false, true].flatMap((night) => {
    const lit = FACING.map((turn) => Math.max(FLOOR, lampAlone(turn, night)));
    const least = Math.min(...lit);
    const most = Math.max(...lit);
    return Array.from({ length: STEPS + 1 }, (_, at) => ({
      night,
      shown: least + ((most - least) * at) / STEPS,
    }));
  });
  /** The stocks whose paper takes the lamp: the book's, and a plain terminal's black. */
  const PAPERS = STOCKS.filter(({ name }) => name !== "holo");

  /** The grounds a card shows at one light: its paper, and its paper where some or all of the light comes back, each held
   * as the lamp holds it. */
  const groundsAt = ({ paper, ink }: Stock, night: boolean, shown: number): readonly Rgb[] => {
    const dim = night ? DIM.night : DIM.day;
    const glow = glowOf(paper, ink, { dim, floor: FLOOR / dim }, night);
    const held = heldTo(paper, ink, shown, dim);
    return [0, 0.25, 0.5, 0.75, 1].map((comes) => over(over(glow, comes, paper), held, BLACK));
  };

  /** The least an ink at this strength reads at on the stock, on any ground it shows, at any turn, in either light. */
  function worst(on: Stock, reading: (ground: Rgb, shown: number) => number): number {
    let low = Number.POSITIVE_INFINITY;
    for (const { night, shown } of SHOWN)
      for (const ground of groundsAt(on, night, shown)) low = Math.min(low, reading(ground, shown));
    return low;
  }
  const inkAt =
    (on: Stock, strength: number) =>
    (ground: Rgb, shown: number): number =>
      contrast(ground, over(on.ink, strength, ground), shown);

  it("knows the strengths the stylesheet sets the ink at", () => {
    expect(INK_AT).toEqual({
      disc: strengthOf(".vf-card-pip:first-child", "background"),
      ring: strengthOf(".vf-card-pip", "background"),
      glyph: strengthOf(".vf-card-pip"),
      quiet: QUIET,
    });
  });

  it("a card's first mark holds 3:1 on every stock, at every turn", () => {
    for (const on of PAPERS)
      expect(worst(on, inkAt(on, INK_AT.disc)), on.name).toBeGreaterThanOrEqual(3);
  });

  it("the rest of its marks with it, but on cosmic, where they do not hold it flat", () => {
    const glyph =
      (on: Stock) =>
      (ground: Rgb, shown: number): number => {
        const ring = over(on.ink, INK_AT.ring, ground);
        return contrast(ring, over(on.ink, INK_AT.glyph, ring), shown);
      };
    for (const on of PAPERS.filter(({ name }) => name !== "cosmic"))
      expect(worst(on, glyph(on)), on.name).toBeGreaterThanOrEqual(3);
    const cosmic = stock("cosmic");
    expect(glyph(cosmic)(cosmic.paper, 1)).toBeLessThan(3);
  });

  it("every word a paper carries holds 3:1 at its worst turn, a note's lightest letters too", () => {
    const printed = [
      ...WORDS,
      { what: "a file's extension", strength: QUIET, on: ["kraft"] },
      { what: "a note's letters", strength: 0.8, on: ["note"] },
    ];
    for (const { what, strength, on } of printed)
      for (const name of on.filter((one) => one !== "holo"))
        expect(
          worst(stock(name), inkAt(stock(name), strength)),
          `${what} on ${name}`,
        ).toBeGreaterThanOrEqual(3);
  });

  it("keeps every paper its own colour: never more than half way to white", () => {
    expect(PAPER_LIGHT.tint).toBe(0.5);
    for (const { name, paper, ink } of PAPERS) {
      const glow = glowOf(paper, ink, { dim: 1, floor: FLOOR }, false);
      for (const channel of [0, 1, 2] as const) {
        expect(glow[channel], name).toBeGreaterThanOrEqual(paper[channel]);
        expect(255 - glow[channel], name).toBeGreaterThanOrEqual((255 - paper[channel]) / 2 - 1e-9);
      }
    }
  });

  it("holds nothing back held flat, by day or by night: the print stands as it was printed", () => {
    for (const { name, paper, ink } of PAPERS)
      for (const dim of [DIM.day, DIM.night]) expect(heldTo(paper, ink, dim, dim), name).toBe(1);
  });

  describe("a mind map's card, written in its own colours on its own bloom (CF-D8 (c))", () => {
    const { keepMapLook, mapLook, mapCard, encodeMap, fromOutline } = mindMap;
    keepMapLook(mapLook(productPalette.light as mindMap.MindMapPalette));
    const ivory = stock("ivory");
    const hand = { ascent: 0.96, descent: 0.3, advance: () => 0.38 };
    /** The most of a hue the stylesheet lays on the paper. */
    const PEAK =
      Math.max(
        ...[...rule(".vf-card-drawn-bloom").matchAll(/rgb\(0 0 0 \/ (\d+)%\)/gu)].map((m) =>
          Number(m[1]),
        ),
      ) / 100;
    /** A letter at the mean of the hand's press, as a note's is read above. */
    const PRESS = 0.885;
    const rgb = (ink: readonly [number, number, number]): Rgb => [
      ink[0] * 255,
      ink[1] * 255,
      ink[2] * 255,
    ];
    /** A map of `n` branches, each with a leaf and one of them a keeper, as its kind draws it. */
    const mapOf = (n: number, props: Record<string, unknown> = {}) => {
      const branches = Array.from(
        { length: n },
        (_, at) => `  idea ${at}${at === 0 ? "*" : ""}\n    leaf`,
      );
      const map = encodeMap(fromOutline(["plan", ...branches].join("\n"), 7));
      const card = mapCard({ props: () => ({ map, seed: 7, ...props }) }, hand);
      if (card === null) throw new Error("no card");
      const distinct = (inks: readonly (readonly [number, number, number])[]) => [
        ...new Map(inks.map((ink) => [ink.join(), rgb(ink)])).values(),
      ];
      return {
        words: distinct(card.marks.flatMap((mark) => (mark.as === "words" ? mark.ink : []))),
        strokes: distinct(card.marks.flatMap((mark) => (mark.as === "stroke" ? [mark.ink] : []))),
        hues: distinct((card.bloom?.hues ?? []).map(({ colour }) => colour)),
      };
    };
    const PENS = ["felt", "ball", "fountain", "red"].map((pen) => mapOf(3, { colour: "ink", pen }));
    const MAPS = [...[0, 1, 2, 3, 5, 7, 12, 24].map((n) => mapOf(n)), ...PENS];
    /** The grounds a map's card shows over one ground of its paper: bare, and under the most of each of its hues. */
    const bloomed = (ground: Rgb, hues: readonly Rgb[]): readonly Rgb[] => [
      ground,
      ...hues.map((hue) => over(hue, PEAK, ground)),
    ];

    it("every word holds 4.5:1 wherever it lies, by day, by night and at the light floor; its curves and rings 3:1", () => {
      expect(PEAK).toBe(0.85);
      for (const { words, strokes, hues } of MAPS)
        for (const ground of bloomed(ivory.paper, hues))
          for (const m of LIGHTS) {
            for (const ink of words)
              expect(contrast(ground, over(ink, PRESS, ground), m)).toBeGreaterThanOrEqual(4.5);
            for (const ink of strokes) expect(contrast(ground, ink, m)).toBeGreaterThanOrEqual(3);
          }
    });

    it("and at the lamp's worst turn every one of them, and its marks on the bloom, hold 3:1", () => {
      for (const { words, strokes, hues } of MAPS.slice(4, 6)) {
        const least = worst(ivory, (ground, shown) =>
          Math.min(
            ...bloomed(ground, hues).flatMap((on) => [
              ...words.map((ink) => contrast(on, over(ink, PRESS, on), shown)),
              ...strokes.map((ink) => contrast(on, ink, shown)),
              inkAt(ivory, INK_AT.disc)(on, shown),
              contrast(
                over(ivory.ink, INK_AT.ring, on),
                over(ivory.ink, INK_AT.glyph, over(ivory.ink, INK_AT.ring, on)),
                shown,
              ),
            ]),
          ),
        );
        expect(least).toBeGreaterThanOrEqual(3);
      }
    });
  });
});
