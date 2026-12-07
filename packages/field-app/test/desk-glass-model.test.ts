// @vitest-environment node
/**
 * LG-2b (2026-12-06) — THE GLASS IN THE DESK'S FRAME, ITS PURE PARTS (`desk-glass-model.ts`; DESIGN.md §5 "The glass in
 * the desk's frame"). What holds:
 *   THE TOKENS: a piece's tokens as tokens.css spells them by day and by night, and as a minified sheet does, read into
 *     the lens's own numbers; a guard of `none`; a token that cannot be read, an inset shadow or a fifth layer: none;
 *   THE CELLS: one a piece at half the device pixels each way with the margin round it, never overlapping, inside the
 *     atlas, on shelves when the pieces are wide;
 *   THE BLOCK for one, four and eight pieces at a dpr of 1 and of 2: the view, the atlas, the count, and each piece's box,
 *     cell, shape, tone, guard, tint and shadows where the shader reads them; a ninth left out;
 *   RULE 3 over each of its facts, and a box inside the canvas; its recede fact (LG-2b's ruling) over each stamp the field
 *     sets on the scene and the frame's box, and their own transitions; its page fact (LG-2b's second ruling, which took
 *     the holes out): an item of the page under a piece, its box grown by the atlas's margin, and the wait once it is
 *     clear.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DESK_GLASS,
  DESK_GLASS_CLEAR,
  DESK_GLASS_FLOATS,
  DESK_GLASS_HEAD,
  DESK_GLASS_PIECE,
  DESK_GLASS_RECEDES,
  type DeskGlassBox,
  type DeskGlassFacts,
  type DeskGlassPiece,
  type DeskGlassTokens,
  deskGlassCells,
  deskGlassClearOf,
  deskGlassInside,
  deskGlassRadiusOf,
  deskGlassReach,
  deskGlassRecedeAway,
  deskGlassShadowsOf,
  deskGlassStepClear,
  deskGlassTokensOf,
  deskGlassUnder,
  deskGlassVerdict,
  packDeskGlass,
} from "../src/field/desk/glass/desk-glass-model";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOKENS = readFileSync(join(HERE, "..", "..", "design-kit", "src", "tokens.css"), "utf8");

/** A token as tokens.css holds it in a block (`:root` or `.dark`), whitespace folded; the night's falls to the day's. */
function tokenIn(block: ":root" | ".dark", name: string): string {
  const at = TOKENS.indexOf(`\n${block} {`);
  const body = TOKENS.slice(at, TOKENS.indexOf("\n}", at));
  return (body.match(new RegExp(`\\n\\s*${name}:\\s*([^;]*);`))?.[1] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}
const dayToken = (name: string): string => tokenIn(":root", name);
const nightToken = (name: string): string => tokenIn(".dark", name) || tokenIn(":root", name);

function must<T>(value: T | null): T {
  if (value === null) throw new Error("did not read");
  return value;
}

const DAY = must(deskGlassTokensOf(dayToken));
const NIGHT = must(deskGlassTokensOf(nightToken));

describe("a piece's tokens (DESIGN.md §5 'The numbers'), read as the lens reads them", () => {
  it("reads the day's from tokens.css: the solid chrome at 16%, the slab, the frost, the colour, the floor and the shadow", () => {
    expect(DAY).toEqual({
      tint: [1, 1, 1, 0.16],
      blur: 4,
      thickness: 22,
      bezel: 16,
      saturate: 1.5,
      brightness: 1.04,
      floor: 0.38,
      ceiling: null,
      highlight: 1,
      shade: 0.12,
      shadows: [
        { color: [0, 0, 0, 0.1], x: 0, y: 8, blur: 30, spread: 0 },
        { color: [0, 0, 0, 0.1], x: 0, y: 1.5, blur: 4, spread: 0 },
        { color: [0, 0, 0, 0.07], x: 0, y: 0, blur: 0, spread: 0.5 },
      ],
    } satisfies DeskGlassTokens);
  });

  it("reads the night's: the chrome at 30%, the ceiling in place of the floor, the softer light and the deeper shadow", () => {
    expect(NIGHT.tint[3]).toBeCloseTo(0.3, 12);
    expect(NIGHT.tint.slice(0, 3).map((c) => Math.round(c * 255))).toEqual([28, 28, 30]);
    expect([NIGHT.floor, NIGHT.ceiling, NIGHT.brightness]).toEqual([null, 0.4, 0.9]);
    expect([NIGHT.highlight, NIGHT.shade]).toEqual([0.55, 0.28]);
    expect(NIGHT.shadows.map((s) => s.color[3])).toEqual([0.42, 0.3, 0.3]);
  });

  it("reads a minified sheet's spellings: eight hex digits, a leading point, a bare zero", () => {
    expect(
      deskGlassShadowsOf("0 8px 30px #0000001a,0 1.5px 4px #0000001a,0 0 0 .5px #00000012"),
    ).toEqual([
      { color: [0, 0, 0, 0x1a / 255], x: 0, y: 8, blur: 30, spread: 0 },
      { color: [0, 0, 0, 0x1a / 255], x: 0, y: 1.5, blur: 4, spread: 0 },
      { color: [0, 0, 0, 0x12 / 255], x: 0, y: 0, blur: 0, spread: 0.5 },
    ]);
    // the colour may come first, as CSS allows
    expect(deskGlassShadowsOf("rgb(0 0 0 / 10%) 0 8px 30px")).toEqual([
      { color: [0, 0, 0, 0.1], x: 0, y: 8, blur: 30, spread: 0 },
    ]);
    const minified = must(
      deskGlassTokensOf((name) => (name === "--vf-glass-guard-floor" ? ".38" : dayToken(name))),
    );
    expect(minified.floor).toBe(0.38);
    expect(deskGlassShadowsOf("none")).toEqual([]);
  });

  it("reads none where a token cannot be: missing, an inset, a layer with no colour, a fifth layer, a tint not a percentage", () => {
    for (const name of [
      "--vf-chrome-solid",
      "--vf-glass-tint",
      "--vf-glass-blur",
      "--vf-glass-thickness",
      "--vf-glass-bezel",
      "--vf-glass-saturate",
      "--vf-glass-brightness",
      "--vf-glass-guard-floor",
      "--vf-glass-highlight",
      "--vf-glass-shade",
      "--vf-glass-shadow",
    ]) {
      expect(
        deskGlassTokensOf((each) => (each === name ? "" : dayToken(each))),
        name,
      ).toBeNull();
    }
    expect(deskGlassShadowsOf("inset 0 1px 0 #fff")).toBeNull();
    expect(deskGlassShadowsOf("0 8px 30px")).toBeNull();
    expect(
      deskGlassShadowsOf("0 1px #000, 0 2px #000, 0 3px #000, 0 4px #000, 0 5px #000"),
    ).toBeNull();
    expect(
      deskGlassTokensOf((name) => (name === "--vf-glass-tint" ? "0.16" : dayToken(name))),
    ).toBeNull();
  });

  it("reads a corner as the page computes it", () => {
    expect(deskGlassRadiusOf("20px")).toBe(20);
    expect(deskGlassRadiusOf("26px 26px")).toBe(26);
    expect(deskGlassRadiusOf("")).toBe(0);
  });
});

/** The four pieces of the frame as they stand on a 1440 × 900 desk, and four more to make eight. */
const BOXES: readonly (DeskGlassBox & { readonly radius: number })[] = [
  { x: 470, y: 828, width: 500, height: 52, radius: 26 },
  { x: 96, y: 16, width: 40, height: 40, radius: 20 },
  { x: 152, y: 16, width: 180, height: 40, radius: 20 },
  { x: 1384, y: 16, width: 40, height: 40, radius: 20 },
  { x: 20, y: 300, width: 200, height: 100, radius: 22 },
  { x: 260, y: 300, width: 300, height: 52, radius: 26 },
  { x: 600, y: 300, width: 132, height: 40, radius: 20 },
  { x: 800, y: 300, width: 40, height: 40, radius: 20 },
];
const piecesOf = (count: number, tokens = DAY): DeskGlassPiece[] =>
  BOXES.slice(0, count).map((box) => ({ ...box, tokens }));

const overlaps = (
  a: { x: number; y: number; width: number; height: number },
  b: typeof a,
): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("the atlas's cells: half the pixels each way, the margin round each piece", () => {
  for (const dpr of [1, 2]) {
    it(`gives each of eight pieces a cell at a dpr of ${dpr}, never overlapping, inside the atlas`, () => {
      const { cells, width, height } = deskGlassCells(BOXES, dpr);
      expect(cells).toHaveLength(BOXES.length);
      for (const [i, cell] of cells.entries()) {
        const box = BOXES[i];
        if (box === undefined) throw new Error("no box");
        const z = dpr * DESK_GLASS.atlasScale;
        expect(cell.width).toBe(Math.ceil((box.width + 2 * DESK_GLASS.margin) * z));
        expect(cell.height).toBe(Math.ceil((box.height + 2 * DESK_GLASS.margin) * z));
        expect(cell.x).toBeGreaterThanOrEqual(0);
        expect(cell.y).toBeGreaterThanOrEqual(0);
        expect(cell.x + cell.width).toBeLessThanOrEqual(width);
        expect(cell.y + cell.height).toBeLessThanOrEqual(height);
        for (const other of cells.slice(i + 1)) expect(overlaps(cell, other)).toBe(false);
      }
      expect(width % DESK_GLASS.grain).toBe(0);
      expect(height % DESK_GLASS.grain).toBe(0);
    });
  }

  it("lays wide pieces on shelves, a gap between cells, and never a shelf wider than its widest cell needs", () => {
    const wide = Array.from({ length: 8 }, (_, i) => ({
      x: 0,
      y: i * 60,
      width: 1400,
      height: 52,
    }));
    const { cells, width, height } = deskGlassCells(wide, 2);
    // 1432 texels a cell at a dpr of 2: one a shelf
    expect(new Set(cells.map((cell) => cell.y)).size).toBe(8);
    expect(width).toBe(1472);
    for (const [i, cell] of cells.entries()) {
      for (const other of cells.slice(i + 1)) expect(overlaps(cell, other)).toBe(false);
      expect(cell.y + cell.height).toBeLessThanOrEqual(height);
    }
    expect((cells[1]?.y ?? 0) - (cells[0]?.y ?? 0)).toBe(84 + DESK_GLASS.gap);
  });
});

/** One piece's floats in a block. */
const pieceIn = (block: Float32Array, i: number): Float32Array =>
  block.subarray(
    DESK_GLASS_HEAD + i * DESK_GLASS_PIECE,
    DESK_GLASS_HEAD + (i + 1) * DESK_GLASS_PIECE,
  );
const near = (got: ArrayLike<number>, want: readonly number[]): void => {
  expect(got.length).toBe(want.length);
  for (const [i, value] of want.entries()) expect(got[i], `at ${i}`).toBeCloseTo(value, 5);
};

describe("the block the shader reads", () => {
  for (const count of [1, 4, 8]) {
    for (const dpr of [1, 2]) {
      it(`packs ${count} piece${count === 1 ? "" : "s"} at a dpr of ${dpr}`, () => {
        const pieces = piecesOf(count);
        const view = { width: 1440, height: 900, pixelWidth: 1440 * dpr, pixelHeight: 900 * dpr };
        const atlas = deskGlassCells(pieces, dpr);
        const block = packDeskGlass(pieces, atlas.cells, view, atlas);
        expect(block.length).toBe(DESK_GLASS_FLOATS);
        near(block.subarray(0, 12), [
          1440,
          900,
          dpr,
          dpr,
          atlas.width,
          atlas.height,
          dpr / 2,
          DESK_GLASS.margin,
          count,
          0,
          0,
          0,
        ]);
        for (const [i, piece] of pieces.entries()) {
          const at = pieceIn(block, i);
          const cell = atlas.cells[i];
          const corner = Math.min(piece.radius, piece.width / 2, piece.height / 2);
          near(at.subarray(0, 24), [
            piece.x + piece.width / 2,
            piece.y + piece.height / 2,
            piece.width / 2,
            piece.height / 2,
            cell?.x ?? -1,
            cell?.y ?? -1,
            cell?.width ?? -1,
            cell?.height ?? -1,
            corner,
            Math.min(16, corner),
            22,
            4,
            1.5,
            1.04,
            1,
            0.12,
            0.38,
            -1,
            deskGlassReach(DAY),
            3,
            1,
            1,
            1,
            0.16,
          ]);
          // the shadows: offset, σ (half the blur), spread, then each one's ink
          near(at.subarray(24, 40), [0, 8, 15, 0, 0, 1.5, 2, 0, 0, 0, 0, 0.5, 0, 0, 0, 0]);
          near(at.subarray(40, 56), [0, 0, 0, 0.1, 0, 0, 0, 0.1, 0, 0, 0, 0.07, 0, 0, 0, 0]);
        }
        // past the count, nothing
        for (let i = count; i < DESK_GLASS.most; i++)
          expect([...pieceIn(block, i)].every((v) => v === 0)).toBe(true);
      });
    }
  }

  it("reaches as far as the far shadow does — its offset and three of its σ — and packs the night's ceiling", () => {
    expect(deskGlassReach(DAY)).toBe(8 + 45 + 1);
    const block = packDeskGlass(
      piecesOf(1, NIGHT),
      deskGlassCells(BOXES.slice(0, 1), 2).cells,
      { width: 1440, height: 900, pixelWidth: 2880, pixelHeight: 1800 },
      { width: 512, height: 64 },
    );
    near(pieceIn(block, 0).subarray(16, 18), [-1, 0.4]);
  });

  it("leaves a ninth piece out, and holds the corner to half the shorter side", () => {
    const nine = [...piecesOf(8), { x: 0, y: 0, width: 30, height: 10, radius: 40, tokens: DAY }];
    const cells = deskGlassCells(nine, 1).cells;
    const block = packDeskGlass(
      nine,
      cells,
      { width: 100, height: 100, pixelWidth: 100, pixelHeight: 100 },
      {
        width: 4096,
        height: 512,
      },
    );
    expect(block[8]).toBe(DESK_GLASS.most);
    const odd = packDeskGlass(
      nine.slice(8),
      cells.slice(8),
      {
        width: 100,
        height: 100,
        pixelWidth: 100,
        pixelHeight: 100,
      },
      { width: 64, height: 64 },
    );
    near(pieceIn(odd, 0).subarray(8, 10), [5, 5]);
  });
});

describe("rule 3: when a piece is carried (DESIGN.md §5 'When a piece wears it')", () => {
  const ALL: DeskGlassFacts = {
    canvasShown: true,
    coverAway: true,
    recedeAway: true,
    desk: "ready",
    door: "ready",
    reducedTransparency: false,
  };

  it("carries when every fact holds, on a desk ready or degraded (it still draws)", () => {
    expect(deskGlassVerdict(ALL)).toBe("carry");
    expect(deskGlassVerdict({ ...ALL, desk: "degraded" })).toBe("carry");
  });

  it("wears the lens for now when any one fact turns", () => {
    for (const turned of [
      { canvasShown: false },
      { coverAway: false },
      { recedeAway: false },
      { reducedTransparency: true },
      { desk: "pending" as const },
      { desk: null },
      { door: "pending" as const },
      { door: null },
    ]) {
      expect(deskGlassVerdict({ ...ALL, ...turned }), JSON.stringify(turned)).toBe("lens");
    }
  });

  it("wears the lens for good on a door refused, struck or ended, or a desk that cannot draw — whatever else holds", () => {
    for (const turned of [
      { door: "refused" as const },
      { door: "struck" as const },
      { door: "ended" as const },
      { desk: "failed" as const },
      { door: "ended" as const, canvasShown: false },
    ]) {
      expect(deskGlassVerdict({ ...ALL, ...turned }), JSON.stringify(turned)).toBe("never");
    }
  });

  it("reads the recede from the field's stamps on the scene and the frame's box, and their own transitions", () => {
    const box = (stamps: Record<string, string>, moving = false) => ({
      stamp: (name: string) => stamps[name] ?? null,
      moving,
    });
    // the scene and the frame's box at rest, as field.tsx stamps them
    const scene = {
      "data-sheet-open": "false",
      "data-popup-recede": "false",
      "data-doc-loading": "false",
    };
    const frame = { "data-peek-recede": "false" };
    expect(deskGlassRecedeAway([box(scene), box(frame)])).toBe(true);
    expect(deskGlassRecedeAway([])).toBe(true);
    // the scene's recede: a sheet, Plugins over Canvas, a document loading — each stamp alone turns the fact off
    for (const name of ["data-sheet-open", "data-popup-recede", "data-doc-loading"]) {
      expect(deskGlassRecedeAway([box({ ...scene, [name]: "true" }), box(frame)]), name).toBe(
        false,
      );
    }
    // the frame's pieces' recede: the Peek, the New spark sheet, Plugins, the Devices map
    expect(deskGlassRecedeAway([box(scene), box({ "data-peek-recede": "true" })])).toBe(false);
    // on the way back: every stamp at rest, but the box's own transition still runs
    expect(deskGlassRecedeAway([box(scene, true), box(frame)])).toBe(false);
    expect(deskGlassRecedeAway([box(scene), box(frame, true)])).toBe(false);
    expect(DESK_GLASS_RECEDES).toEqual([
      "data-sheet-open",
      "data-popup-recede",
      "data-doc-loading",
      "data-peek-recede",
    ]);
  });

  it("wears the lens while a recede stands or moves, and carries again once it is away", () => {
    expect(deskGlassVerdict({ ...ALL, recedeAway: false })).toBe("lens");
    expect(deskGlassVerdict({ ...ALL, recedeAway: true })).toBe("carry");
  });

  it("carries a piece only while its border box lies wholly inside the canvas", () => {
    const canvas = { width: 1440, height: 900 };
    expect(deskGlassInside({ x: 0, y: 0, width: 1440, height: 900 }, canvas)).toBe(true);
    expect(deskGlassInside({ x: 470, y: 828, width: 500, height: 52 }, canvas)).toBe(true);
    for (const box of [
      { x: -0.5, y: 10, width: 40, height: 40 },
      { x: 10, y: -1, width: 40, height: 40 },
      { x: 1401, y: 10, width: 40, height: 40 },
      { x: 10, y: 870, width: 40, height: 40 },
      { x: 10, y: 10, width: 0, height: 40 },
    ]) {
      expect(deskGlassInside(box, canvas), JSON.stringify(box)).toBe(false);
    }
  });

  it("holds a piece off while an item of the page stands under it, its box grown by the atlas's margin", () => {
    const piece = { x: 470, y: 828, width: 500, height: 52 };
    const m = DESK_GLASS.margin;
    expect(m).toBe(16);
    expect(deskGlassUnder(piece, [])).toBe(false);
    // a chip on the glass, one touching its rim, one inside the margin on each side: under
    for (const item of [
      { x: 600, y: 840, width: 80, height: 22 },
      { x: 400, y: 840, width: 70, height: 22 },
      { x: 470 - m - 10 + 0.5, y: 840, width: 10, height: 22 },
      { x: 970 + m - 0.5, y: 840, width: 10, height: 22 },
      { x: 600, y: 828 - m - 22 + 0.5, width: 80, height: 22 },
      { x: 600, y: 880 + m - 0.5, width: 80, height: 22 },
    ]) {
      expect(deskGlassUnder(piece, [item]), JSON.stringify(item)).toBe(true);
    }
    // just past the margin, or an empty box: clear
    for (const item of [
      { x: 470 - m - 10, y: 840, width: 10, height: 22 },
      { x: 970 + m, y: 840, width: 10, height: 22 },
      { x: 600, y: 828 - m - 22, width: 80, height: 22 },
      { x: 600, y: 880 + m, width: 80, height: 22 },
      { x: 600, y: 840, width: 0, height: 22 },
    ]) {
      expect(deskGlassUnder(piece, [item]), JSON.stringify(item)).toBe(false);
    }
    // any one item of several is enough
    expect(
      deskGlassUnder(piece, [
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 960, y: 870, width: 30, height: 30 },
      ]),
    ).toBe(true);
    // a grow of nothing is the piece's own box
    expect(deskGlassUnder(piece, [{ x: 460, y: 840, width: 10, height: 22 }], 0)).toBe(false);
  });

  it("carries a piece again only once nothing has stood under it for the wait, counted from when it left", () => {
    const wait = DESK_GLASS.clearMs;
    expect(wait).toBe(250);
    // never under: free at once
    expect(deskGlassClearOf(DESK_GLASS_CLEAR, 0)).toEqual({ free: true, askAt: null });
    expect(deskGlassStepClear(DESK_GLASS_CLEAR, false, 1_000)).toBe(DESK_GLASS_CLEAR);
    // under: held, no time to ask again (a report asks)
    const under = deskGlassStepClear(DESK_GLASS_CLEAR, true, 1_000);
    expect(under).toEqual({ under: true, metAt: 1_000 });
    expect(deskGlassClearOf(under, 5_000)).toEqual({ free: false, askAt: null });
    // still under later: the time moves with it
    const still = deskGlassStepClear(under, true, 1_400);
    expect(still).toEqual({ under: true, metAt: 1_400 });
    // left at 1 500: the wait counts from then, never from the last sighting under
    const left = deskGlassStepClear(still, false, 1_500);
    expect(left).toEqual({ under: false, metAt: 1_500 });
    expect(deskGlassClearOf(left, 1_500)).toEqual({ free: false, askAt: 1_500 + wait });
    expect(deskGlassClearOf(left, 1_500 + wait - 1)).toEqual({ free: false, askAt: 1_500 + wait });
    // looked at again while clear: the date is kept
    expect(deskGlassStepClear(left, false, 1_600)).toBe(left);
    expect(deskGlassClearOf(left, 1_500 + wait)).toEqual({ free: true, askAt: null });
    // back under within the wait: held again, and the wait starts over when it leaves again
    const back = deskGlassStepClear(deskGlassStepClear(left, true, 1_600), false, 1_700);
    expect(deskGlassClearOf(back, 1_500 + wait)).toEqual({ free: false, askAt: 1_700 + wait });
  });
});
