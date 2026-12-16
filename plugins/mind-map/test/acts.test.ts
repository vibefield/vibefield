// THE BAR IN A MAP'S HAND: each act says what it is now (a switch lit while every idea it acts on has it, dim with nothing to
// work on), and each option's two settings are drawn or painted, so they stand on the bar side by side.
import { type HeldToolStateContext, kindPalette, type World } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import { MAP_TOOLS, setEditor } from "../src/acts";
import type { MapEditor, MapNow } from "../src/editor";
import { mapLook, optionPaints } from "../src/theme";

const OFF: MapNow = { ring: false, highlight: false, strike: false, fold: false };

/** What each tool says over an editor that is on `now` (undefined: the map is not worked). */
function said(now: MapNow | undefined, bare = false): Record<string, unknown> {
  const world = {} as World;
  setEditor(world, { now: () => now, bare: () => bare } as unknown as MapEditor);
  const ctx = { world, entity: 1, props: () => ({}) } as unknown as HeldToolStateContext;
  return Object.fromEntries(
    MAP_TOOLS.flatMap((t) => (t.state === undefined ? [] : [[t.id, t.state(ctx)]])),
  );
}

describe("the map's acts in hand", () => {
  it("a ring, a highlight, a strike and a fold are lit while they are on; a new idea is an act done once", () => {
    expect(said({ ...OFF, ring: true, fold: true })).toEqual({
      under: undefined,
      after: undefined,
      ring: { pressed: true },
      highlight: { pressed: false },
      strike: { pressed: false },
      fold: { pressed: true },
    });
  });

  it("with nothing selected every one is dim; a fold is dim where no idea has one under it", () => {
    const bare = said(undefined, true);
    expect(bare["under"]).toEqual({ enabled: false });
    expect(bare["ring"]).toEqual({ enabled: false, pressed: false });
    expect(said({ ...OFF, fold: undefined })["fold"]).toEqual({ enabled: false, pressed: false });
  });

  it("each names one thing, under the one name; the two the set draws are worn by its names", () => {
    expect(MAP_TOOLS.map((t) => t.label)).toEqual([
      "New idea under",
      "New idea after",
      "Ring",
      "Highlight",
      "Strike",
      "Fold",
      "Show the whole map",
      "Shape",
      "Colour",
      "Leaves",
    ]);
    expect(MAP_TOOLS.find((t) => t.id === "highlight")?.glyph).toBe("highlighter");
    expect(MAP_TOOLS.find((t) => t.id === "strike")?.glyph).toBe("strike");
  });

  it("its colours are painted: the wheel the branches are spread round, and the pen of one ink", () => {
    const look = mapLook(
      kindPalette({
        canvasBg: { token: "x", css: "#000" },
        select: { token: "y", css: "#fff" },
        pens: { ball: { token: "p", css: "rgb(31 47 92)" } },
      } as never),
    );
    const paints = optionPaints(look);
    expect(paints["colour.ink"]).toBe("rgb(31 47 92)");
    expect(paints["colour.branch"]).toMatch(/^conic-gradient\((rgb\(\d+ \d+ \d+\),?){7}\)$/u);
    // what a host takes for a swatch is at most 240 characters
    expect((paints["colour.branch"] ?? "").length).toBeLessThanOrEqual(240);
  });
});
