import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PAPER_TEX, paperTexture, TOOTH_SCALE } from "@vibecook/ice/desk/kit";
import { CARD_STOCKS } from "@vibefield/contracts";
import { describe, expect, it, vi } from "vitest";
import type { CardStock } from "../src/frame/cards/card-maker";
import { MIDDLE } from "../src/frame/cards/face/middle";
import { GROUND_FS } from "../src/frame/cards/lamp/ground-shader";
import { BACK_MARK, markLength } from "../src/frame/cards/press/back-mark";
import {
  createPress,
  type PressDeps,
  type PrintSpec,
  pressKey,
} from "../src/frame/cards/press/press";
import { FILM, GROUND_TOKENS, PRESS, PRESS_TOKENS } from "../src/frame/cards/press/press-numbers";
import { PRESS_FS } from "../src/frame/cards/press/press-shader";
import {
  block,
  countOf,
  digest,
  type FakeGl,
  fakeGl,
  PERIWINKLE,
  shadersOf,
  tokenOf,
  uniforms,
  unitOf,
  uploadsOf,
} from "./card-press-bench";

// THE PRESS (CS-D5 A, CS-D6 C; DESIGN.md §5 "The stock is printed, once — the press", "The stock book"): a stock's front,
// or the one back, printed on a WebGL2 context that is let go once there is nothing left to print. Its colours are tokens
// (§5 "Its colours are tokens"; item 403), read from the root when it prints.

/** A press on stand-ins: the contexts it made, and what it was asked to make them at. */
function bench(over: Partial<PressDeps> = {}) {
  const made: FakeGl[] = [];
  const sizes: Array<[number, number]> = [];
  let urls = 0;
  const deps: PressDeps = {
    canvas: (width, height) => ({
      width,
      height,
      getContext: () => {
        const fake = fakeGl();
        made.push(fake);
        return fake.gl;
      },
      convertToBlob() {
        sizes.push([this.width, this.height]);
        return Promise.resolve(new Blob([new Uint8Array(4)]));
      },
    }),
    paintBack: () => ({ color: {}, mask: {}, height: {} }) as never,
    paintNight: () => ({ color: {}, shine: {} }) as never,
    url: async () => {
      urls += 1;
      return `blob:press/${urls}`;
    },
    token: tokenOf,
    palette: async () => PERIWINKLE,
    idle: async () => undefined,
    ...over,
  };
  return { press: createPress(deps), made, sizes };
}

const HOUSE: PrintSpec = { of: { name: "house" }, density: 2, night: false };
const BACK: PrintSpec = { ...HOUSE, of: "back" };
const of = (stock: CardStock): PrintSpec => ({ ...HOUSE, of: stock });

/** What the press prints the back with when the root holds tokens.css's own values. */
const TOKENS_COLOURS = {
  paper: [244, 239, 229],
  field: [45, 72, 36],
  rule: [238, 228, 200],
  deboss: "rgb(20 36 14 / 16%)",
  lights: new Map([
    ["--vf-mark-rose", "#ff0054"],
    ["--vf-mark-mint", "#00f59b"],
    ["--vf-mark-cobalt", "#083cff"],
  ]),
};

describe("the press's numbers are the round's (DESIGN.md §5)", () => {
  it("prints the front's weave, varnish and light", () => {
    expect(PRESS.lamp).toEqual([0.78, -0.475, 0.41]);
    expect(PRESS.room).toEqual([0.18, -0.55, 0.82]);
    expect(PRESS.ambient).toEqual({ day: 0.68, night: 0.55 });
    expect(PRESS.linen).toEqual({ pitch: 1.35, tip: 0.11 });
    expect(PRESS.varnish).toEqual({ shininess: 34, strength: 0.22 });
    expect(PRESS.edge).toEqual({ shade: 0.82, width: 1.15 });
    expect(PRESS.corner).toBe(6);
  });

  it("prints the pressed back", () => {
    expect(PRESS.back).toEqual({ inset: 5.5, corner: 3.6, rule: 2.6, mark: 60 });
    expect(BACK_MARK.lights).toEqual([
      ["--vf-mark-rose", 473.28],
      ["--vf-mark-mint", 157],
      ["--vf-mark-cobalt", 795.69],
    ]);
  });

  it("lays the film as 'The film' says: its bands, how bright at rest, how strongly laid, and where", () => {
    expect(FILM.bands).toEqual([0.0145, 0.009]);
    expect(FILM.holo).toEqual({ rest: 0.3, laid: 0.62 });
    expect(FILM.black).toEqual({ rest: 0.34, laid: 0.9 });
    expect(FILM.drift).toBe(0.13);
    expect(FILM.edge.width).toBe(2.4);
    expect(FILM.glitter.grid).toBe(1.6);
    expect(1 / FILM.glitter.share).toBeCloseTo(30, -1);
  });

  it("lays it on the kit's own cursor, the `terminal` glyph's last stroke, where the face draws the window", () => {
    const glyphs = readFileSync(join(process.cwd(), "../design-kit/src/glyphs/data.ts"), "utf8");
    const terminal = /\n {2}terminal: (\{"kind".*)/.exec(glyphs)?.[1] ?? "";
    const [, x, y, across] = /M(\d+) (\d+)h([\d.]+)"/.exec(terminal)?.map(Number) ?? [];
    const at = (gx: number, gy: number): number[] => [
      MIDDLE.x + ((gx - 12) / 24) * MIDDLE.terminal,
      MIDDLE.mark + ((gy - 12) / 24) * MIDDLE.terminal,
    ];
    expect([...FILM.cursor.from]).toEqual(at(x ?? 0, y ?? 0));
    expect([...FILM.cursor.to]).toEqual(at((x ?? 0) + (across ?? 0), y ?? 0));
  });

  it("holds its colours in the tokens, the same by day and by night (§5 'Its colours are tokens', item 403)", () => {
    expect(Object.values(PRESS_TOKENS).map(tokenOf)).toEqual([
      "#f4efe5",
      "#2d4824",
      "#eee4c8",
      "rgb(20 36 14 / 16%)",
    ]);
    expect(Object.values(GROUND_TOKENS).map(tokenOf)).toEqual([
      "#edeef2",
      "#111113",
      "#f2f2f4",
      "#090817",
      "#ffffff",
    ]);
    const lights = BACK_MARK.lights.map(([name]) => name);
    expect(lights.map(tokenOf)).toEqual(["#ff0054", "#00f59b", "#083cff"]);
    for (const name of [
      ...Object.values(PRESS_TOKENS),
      ...Object.values(GROUND_TOKENS),
      ...lights,
      ...CARD_STOCKS.map((stock) => `--vf-stock-${stock}`),
    ])
      expect(block(".dark")).not.toContain(`${name}:`);
  });
});

describe("one print a stock", () => {
  it("keys a print by what it is of, its size and its light; two sparks never share one", () => {
    expect(pressKey(HOUSE)).toBe("house@2:day");
    expect(pressKey({ ...BACK, night: true, density: 1 })).toBe("back@1:night");
    expect(pressKey(of({ name: "night", seed: 29 }))).not.toBe(
      pressKey(of({ name: "night", seed: 7 })),
    );
  });

  it("every stock in the book, on its own paper", async () => {
    for (const name of CARD_STOCKS) {
      const { press, made } = bench();
      expect(await press.print(of({ name })), name).toBe("blob:press/1");
      expect(uniforms(made[0]).get("uPaperC"), name).toEqual([unitOf(`--vf-stock-${name}`)]);
      expect(shadersOf(made[0])).toEqual([PRESS_FS]);
    }
  });

  it("a picture's paper smooth and glossy, every other woven and satin", async () => {
    const photo = bench();
    await photo.press.print(of({ name: "photo" }));
    expect(uniforms(photo.made[0]).get("uTip")).toEqual([0]);
    expect(uniforms(photo.made[0]).get("uShin")).toEqual([PRESS.glossy.shininess]);
    const kraft = bench();
    await kraft.press.print(of({ name: "kraft" }));
    expect(uniforms(kraft.made[0]).get("uTip")).toEqual([PRESS.linen.tip]);
    expect(uniforms(kraft.made[0]).get("uKs")).toEqual([PRESS.varnish.strength]);
  });

  it("the film and the night by the lit grounds' own shader, the night from its seed and its palette", async () => {
    const paintNight = vi.fn(() => ({ color: {}, shine: {} }) as never);
    const palette = vi.fn(async () => PERIWINKLE);
    for (const stock of [
      { name: "holo" },
      { name: "black" },
      { name: "night", seed: 29 },
    ] as const) {
      const { press, made } = bench({ paintNight, palette });
      expect(await press.print(of(stock))).toBe("blob:press/1");
      expect(shadersOf(made[0]), stock.name).toEqual([GROUND_FS]);
      expect(countOf(made[0], "drawArrays")).toBe(1);
    }
    expect(palette).toHaveBeenCalledExactlyOnceWith(29);
    expect(paintNight).toHaveBeenCalledOnce();
    expect(paintNight.mock.calls[0]?.slice(0, 2)).toEqual([2, 29]);
  });

  it("the back from its own prints, in the tokens' colours (item 403)", async () => {
    const paintBack = vi.fn(() => ({ color: {}, mask: {}, height: {} }) as never);
    const { press, made } = bench({ paintBack });
    await press.print(BACK);
    expect(paintBack).toHaveBeenCalledExactlyOnceWith(2, TOKENS_COLOURS);
    expect(uniforms(made[0]).get("uSide")).toEqual([1]);
    expect(uniforms(made[0]).get("uPaperC")).toEqual([unitOf("--vf-card-press-paper")]);
  });

  it("with what the root's tokens hold when it prints, never colours of its own (item 403)", async () => {
    const { press, made } = bench({
      token: (name) => (name === "--vf-stock-kraft" ? "rgb(255 0 51)" : tokenOf(name)),
    });
    await press.print(of({ name: "kraft" }));
    expect(uniforms(made[0]).get("uPaperC")).toEqual([[1, 0, 0.2]]);
  });
});

describe("one context at a time, and none left", () => {
  it("prints all that is asked at once on one context, each at its size, then lets it go", async () => {
    const { press, made, sizes } = bench();
    const all = [
      press.print(HOUSE),
      press.print({ ...HOUSE, density: 4.8 }),
      press.print(of({ name: "holo" })),
      press.print(of({ name: "kraft" })),
    ];
    expect(new Set(await Promise.all(all)).size).toBe(4);
    expect(made).toHaveLength(1);
    expect(countOf(made[0], "drawArrays")).toBe(4);
    expect(sizes.map(String).sort()).toEqual(["240,336", "240,336", "240,336", "576,806"]);
    // a program is linked once, however many it prints
    expect(shadersOf(made[0])).toHaveLength(2);
    await vi.waitFor(() => expect(made[0]?.lose).toHaveBeenCalledOnce());
    // asked again later, it opens another, and lets that go too
    await press.print(HOUSE);
    expect(made).toHaveLength(2);
    await vi.waitFor(() => expect(made[1]?.lose).toHaveBeenCalledOnce());
  });

  it("starts only once the window is idle, and prints the last asked first", async () => {
    let rest = (): void => undefined;
    const idle = (): Promise<void> => new Promise((resolve) => (rest = resolve));
    const { press, made } = bench({ idle });
    const done: string[] = [];
    const asked = (["house", "kraft", "note"] as const).map((name) =>
      press.print(of({ name })).then(() => done.push(name)),
    );
    await Promise.resolve();
    expect(made).toHaveLength(0);
    rest();
    await Promise.all(asked);
    expect(done).toEqual(["note", "kraft", "house"]);
  });

  it("answers null where WebGL2 is refused, so the card keeps its flat stock", async () => {
    const { press } = bench({ canvas: () => null });
    expect(await press.print(HOUSE)).toBeNull();
  });

  it("answers null where a token or a palette is not there, and makes no context for it", async () => {
    const missing = (gone: string) =>
      bench({ token: (name) => (name === gone ? "" : tokenOf(name)) });
    for (const [gone, spec] of [
      ["--vf-stock-house", HOUSE],
      ["--vf-card-back", BACK],
      ["--vf-stock-holo-pearl", of({ name: "holo" })],
      ["--vf-stock-black-ink", of({ name: "black" })],
      ["--vf-stock-night", of({ name: "night", seed: 29 })],
    ] as const) {
      const { press, made } = missing(gone);
      expect(await press.print(spec), gone).toBeNull();
      expect(made, gone).toHaveLength(0);
    }
    const unloaded = bench({ palette: async () => null });
    expect(await unloaded.press.print(of({ name: "night", seed: 29 }))).toBeNull();
    expect(unloaded.made).toHaveLength(0);
  });

  it("answers null for a print whose context was lost under it, and opens another for the next", async () => {
    const made: FakeGl[] = [];
    const { press } = bench({
      canvas: (width, height) => {
        const fake = fakeGl();
        made.push(fake);
        return {
          width,
          height,
          getContext: () => fake.gl,
          convertToBlob: async () => {
            if (made.length === 1) fake.loseNow();
            return new Blob();
          },
        };
      },
    });
    const next = press.print(HOUSE);
    const lost = press.print(of({ name: "kraft" }));
    expect(await lost).toBeNull();
    expect(await next).toBe("blob:press/1");
    expect(made).toHaveLength(2);
  });

  it("goes on past a print that fails, and answers null for it", async () => {
    const { press } = bench({
      paintNight: () => {
        throw new Error("no 2D canvas");
      },
    });
    const night = press.print(of({ name: "night", seed: 29 }));
    const house = press.print(HOUSE);
    expect(await night).toBeNull();
    expect(await house).not.toBeNull();
  });
});

describe("what the press prints from", () => {
  it("the mark at rest is the design kit's own, path for path", () => {
    const svg = readFileSync(
      join(process.cwd(), "../design-kit/src/living-mark/living-mark-light.svg"),
      "utf8",
    );
    expect(svg).toContain(BACK_MARK.edge);
    expect(svg).toContain(BACK_MARK.cover);
    expect(svg).toContain(BACK_MARK.hole);
    // …and its lights the kit's own, light for light: each token holds the stroke the mark draws it with
    for (const [name] of BACK_MARK.lights)
      expect(svg).toContain(`stroke="${tokenOf(name).toUpperCase()}"`);
    expect(markLength()).toBeGreaterThan(10000);
    expect(markLength()).toBe(markLength());
  });

  it("the paper is the desk's own page: ICE's, uploaded byte for byte, decoded at ICE's scale", async () => {
    const { press, made } = bench();
    await press.print(HOUSE);
    // the 9-argument upload is a byte array's; the paper is the one PAPER_TEX square (the empty slots are 1 × 1)
    const paper = uploadsOf(made[0]).filter((args) => args.length === 9 && args[3] === PAPER_TEX);
    expect(paper).toHaveLength(1);
    expect(paper[0]?.[4]).toBe(PAPER_TEX);
    expect(digest(paper[0]?.[8])).toBe(digest(paperTexture()));
    expect(PRESS_FS).toContain(`(2.0 * ${TOOTH_SCALE.toFixed(1)} / 9.6)`);
  });
});
