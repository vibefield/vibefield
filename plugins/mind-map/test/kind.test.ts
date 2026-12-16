import {
  DEFAULT_GRID,
  type Entity,
  lampOf,
  type ObjectContext,
  PHYSICS,
} from "@vibefield/plugin-sdk/desk";
import { productPalette, runKindConformance } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import states from "../playground/states";
import { MAP_SIZE } from "../src/ids";
import { mindMapKind, onSheet, resolveSheet } from "../src/kind";
import { SHEET, sheetReach, VIEW } from "../src/law";
import { manifest } from "../src/manifest";
import { mindMap } from "../src/object";
import { type MindMapPalette, mapLook } from "../src/theme";

// THE KIND'S TEST — the SDK's KIND-CONFORMANCE HARNESS (`@vibefield/plugin-sdk/testing`), the one `plugin-playground`
// and `vibefield-plugin check` run, with no GPU and no DOM: the map's code half against its durable half — its
// declaration, its program (`create` on a recording device: its WGSL arrives as text and READS, never compiled), every
// state in playground/states.ts in every mode the kind declares at every zoom the desk's LOD names, and its dispose.
// Then what the harness cannot know: where the sheet lies and what a press picks. Its STILLS — each state compiled and
// drawn on Dawn, held to test/still.golden.json — are the playground's (`pnpm still`, its still.dawn.test.ts): a golden
// is Dawn's bytes on the host that blessed it, so they stay out of this suite, which every host runs.

const row = manifest.contributes?.objects?.[0];
if (row === undefined) throw new Error("the manifest declares no object");
const maps = (states as Record<string, Record<string, Record<string, unknown>>>)[row.type];

/** One object's context, at rest, with these props. */
const at = (props: Record<string, unknown>, more: Partial<ObjectContext> = {}): ObjectContext =>
  ({
    entity: 1 as Entity,
    rect: { cx: 100, cy: 80, w: MAP_SIZE.w, h: MAP_SIZE.h },
    props,
    flux: { lift: 0, hover: 0, ring: 0, fade: 1 },
    look: mapLook(productPalette.light as MindMapPalette),
    theme: {} as never,
    lamp: lampOf(DEFAULT_GRID.mat.plane),
    view: { camX: 0, camY: 0, zoom: 1, width: 1200, height: 800, dpr: 2 },
    grid: DEFAULT_GRID,
    dt: 0,
    ...more,
  }) as ObjectContext;

describe("the mind map's kind, judged by the kind-conformance harness", () => {
  it("passes: its declaration, its program, every playground state in every mode and zoom, its dispose", async () => {
    const report = await runKindConformance({
      binding: mindMap,
      row,
      at: "/contributes/objects/0",
      states: maps,
      palette: productPalette,
    });
    expect(report.verdicts.filter((v) => v.status === "refused")).toEqual([]);
    expect(report.plan.fixtures).toEqual(["default", "tree", "web", "ink", "folded"]);
    // each state driven idle, selected, held, open and contained at every zoom, and once by night
    expect(report.states).toBe(5 * (5 * report.plan.zooms.length + 1));
  });

  it("a blank map's sheet is its rect, lying square under the lamp; a press on it picks the object", () => {
    const kind = mindMapKind();
    const G = kind.resolve(at({}));
    expect(G.centre).toEqual([100, 80]);
    expect(G.half).toEqual([MAP_SIZE.w / 2, MAP_SIZE.h / 2]);
    // the centre's word in the middle of it, at a map's own size
    expect(G.origin).toEqual([100, 80]);
    expect([G.scale, G.lift, G.alpha, G.held]).toEqual([VIEW.own, 0, 1, false]);
    expect(kind.hit(G, 100, 80)).toBe("content");
    expect(kind.hit(G, 100 + MAP_SIZE.w / 2 + 3, 80)).toBeNull();
    expect(onSheet(G, 100 - MAP_SIZE.w / 2 + 1, 80)).toBe(true);
    // the marks go round the sheet as drawn
    expect(kind.frame?.(G)).toMatchObject({
      cx: 100,
      cy: 80,
      hx: MAP_SIZE.w / 2,
      hy: MAP_SIZE.h / 2,
    });
  });

  it("in a hand it rises by the desk's one physics, about its own centre, and it fades as a ghost", () => {
    const rect = { cx: 0, cy: 0, w: 400, h: 200 };
    const view = { x: 200, y: 0, k: 0.5 };
    const G = resolveSheet(
      rect,
      { lift: 1, fade: 0.5 },
      lampOf(DEFAULT_GRID.mat.plane),
      view,
      true,
    );
    const up = PHYSICS.lift.scale;
    expect(G.scale).toBeCloseTo(0.5 * up, 12);
    expect(G.lift).toBe(PHYSICS.lift.height);
    expect(G.half).toEqual([200 * up, 100 * up]);
    // the centre's word lies 200 of the map's units left of the sheet's middle: 100 of the sheet's, out with the scale
    expect(G.origin[0]).toBeCloseTo(-100 * up, 9);
    expect([G.alpha, G.held]).toEqual([0.5, true]);
  });

  it("opens as the whiteboard does: the sheet itself, as large as the hand has room for, its wheel and its Esc its own", () => {
    const open = mindMapKind().open;
    const rect = { cx: 10, cy: 20, w: MAP_SIZE.w, h: MAP_SIZE.h };
    expect(open?.extent({ rect, props: {} })).toEqual(rect);
    expect(open?.natural).toBeUndefined();
    expect([open?.wheel, open?.escape]).toEqual(["kind", "kind"]);
    expect(open?.tools?.map((t) => t.id)).toEqual([
      "under",
      "after",
      "ring",
      "highlight",
      "strike",
      "fold",
      "whole",
      "shape",
      "colour",
      "leaves",
    ]);
    // on the desk it is a still: no act of its own on the selection bar
    expect(mindMap.menu).toBeUndefined();
  });

  it("its reach is its shadow's and no more: the widest kind's reach pads every pick on the desk", () => {
    expect(mindMapKind().reach).toBe(sheetReach());
    // the shadow at full lift, in the range the desk's other papers reach
    expect(sheetReach()).toBeGreaterThan(SHEET.shadow.sigma);
    expect(sheetReach()).toBeLessThan(120);
  });

  it("needs the host's pens: a palette that names none is said, never drawn in a made-up ink", () => {
    const kind = mindMapKind();
    const ctx = at({}, { look: mapLook({} as MindMapPalette) });
    expect(() => kind.record(kind.resolve(ctx), ctx)).toThrow("the palette names no `pens`");
  });
});
