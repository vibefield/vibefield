import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
import { MAP_ANCHOR, MAP_SIZE } from "../src/ids";
import { mindMapKind, onSheet, resolveSheet } from "../src/kind";
import { SHEET, sheetReach } from "../src/law";
import { manifest } from "../src/manifest";
import { mindMap } from "../src/object";
import { type MindMapPalette, mapLook } from "../src/theme";

// THE KIND'S TEST — the SDK's KIND-CONFORMANCE HARNESS (`@vibefield/plugin-sdk/testing`), the one `plugin-playground`
// and `vibefield-plugin check` run, with no GPU and no DOM: the map's code half against its durable half — its
// declaration, its program (`create` on a recording device: its WGSL arrives as text and READS, never compiled), every
// state in playground/states.ts in every mode the kind declares at every zoom the desk's LOD names, and its dispose.
// Then what the harness cannot know: where the sheet lies, what a press picks, and its stills on Dawn.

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
    expect(G.origin).toEqual([
      100 - MAP_SIZE.w / 2 + MAP_ANCHOR.x,
      80 - MAP_SIZE.h / 2 + MAP_ANCHOR.y,
    ]);
    expect([G.scale, G.lift, G.alpha, G.held]).toEqual([1, 0, 1, false]);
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
    const sheet = { x: -100, y: -100, w: 400, h: 200 };
    const G = resolveSheet(
      rect,
      { lift: 1, fade: 0.5 },
      lampOf(DEFAULT_GRID.mat.plane),
      sheet,
      [100, 100],
      true,
    );
    expect(G.scale).toBeCloseTo(PHYSICS.lift.scale, 12);
    expect(G.lift).toBe(PHYSICS.lift.height);
    expect(G.half[0]).toBeCloseTo(200 * PHYSICS.lift.scale, 9);
    // the centre's word stood 100 left of the sheet's centre: it moves out with the scale
    expect(G.origin[0]).toBeCloseTo(-100 * PHYSICS.lift.scale, 9);
    expect([G.alpha, G.held]).toEqual([0.5, true]);
    // a map drawn smaller in a rect that is not its sheet's keeps the centre's word where it is
    const small = resolveSheet(
      rect,
      { lift: 0, fade: 1 },
      lampOf(DEFAULT_GRID.mat.plane),
      sheet,
      [100, 100],
      false,
      SHEET,
      0.5,
    );
    expect(small.origin).toEqual([-100, 0]);
    expect(small.half).toEqual([100, 50]);
    expect(small.centre).toEqual([-50, 0]);
    expect(small.scale).toBe(0.5);
  });

  it("its reach covers its shadow and the paper grown under the pen before its size lands", () => {
    expect(mindMapKind().reach).toBe(sheetReach());
    expect(sheetReach()).toBeGreaterThan(SHEET.overhang);
  });

  it("needs the host's pens: a palette that names none is said, never drawn in a made-up ink", () => {
    const kind = mindMapKind();
    const ctx = at({}, { look: mapLook({} as MindMapPalette) });
    expect(() => kind.record(kind.resolve(ctx), ctx)).toThrow("the palette names no `pens`");
  });

  // Its STILL — `plugin-playground <this directory> --still`, the kit's own Dawn (Node's WebGPU), with no window: each
  // state above drawn as ONE object on a bare mat, by day and by night — its WGSL COMPILED on a real device, drawn at all,
  // nothing past its `reach`, the same bytes twice — and held to this plugin's golden, test/still.golden.json. A golden is
  // Dawn's bytes on the host that blessed it: another machine re-blesses locally and never commits over it.
  it("its STILL — each state drawn on Dawn by day and by night: compiled, drawn, inside its reach, steady", async () => {
    const plugin = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const playground = createRequire(import.meta.url).resolve("@vibefield/plugin-playground/bin");
    const ran = await new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
      execFile(
        process.execPath,
        [playground, plugin, "--still", "--json"],
        { maxBuffer: 64 * 1024 * 1024 },
        (error, stdout, stderr) =>
          done({
            code: error === null ? 0 : Number((error as { code?: unknown }).code ?? 1),
            stdout,
            stderr,
          }),
      );
    });
    const rows = ran.stdout
      .trim()
      .split("\n")
      .filter((line) => line.startsWith("{"))
      .map(
        (line) =>
          JSON.parse(line) as {
            kind: string;
            status?: string;
            code?: string;
            state?: string;
            theme?: string;
            detail?: string;
          },
      );
    const stills = rows.filter((r) => r.kind === "still");
    expect(
      stills
        .filter((s) => s.status === "refused")
        .map((s) => `${s.state} · ${s.theme}: ${s.code} — ${s.detail}`),
    ).toEqual([]);
    expect(stills.map((s) => `${s.state} · ${s.theme}`)).toEqual([
      "default · day",
      "tree · day",
      "web · day",
      "ink · day",
      "folded · day",
      "default · night",
      "tree · night",
      "web · night",
      "ink · night",
      "folded · night",
    ]);
    expect(ran.code, ran.stderr).toBe(0);
  }, 240_000);
});
