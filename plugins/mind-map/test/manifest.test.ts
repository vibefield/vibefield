import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validatePluginManifest } from "@vibefield/contracts";
import { canonicalJson } from "@vibefield/plugin-build";
import { CONTAINABLE, DESK_OBJECT, isObjectKind, PENS } from "@vibefield/plugin-sdk/desk";
import { activateWithMockHost } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { manifest, renderer, SPECIMEN_CELL } from "../src";
import { MAP_TOOL } from "../src/agent";
import { MAP_ANCHOR, MAP_CELL_MAX, MAP_PENS, MAP_SIZE, MIND_MAP_TYPE } from "../src/ids";
import { fitRect } from "../src/law";
import { layoutMap } from "../src/layout";
import { decodeMap, encodeMap, fromOutline, viewOf } from "../src/model";
import * as rendererModule from "../src/renderer";
import { MONO } from "./fixtures";

// The plugin contract in miniature: the CANONICAL manifest V1-validates; its object row names an export of the
// renderer module whose kind the host will take — a desk kind whose registry name IS the row's type; ACTIVATION binds
// nothing (a kind is an export, never a registration); the committed artifact is the canonical emission of the TS
// source beside it; and what the manifest says in numbers is what the code holds.
describe("vibefield.mind-map", () => {
  const row = manifest.contributes?.objects?.[0];

  it("declares one object, drawn by the export its binding names — a desk kind named by its type", () => {
    expect(row?.type).toBe(MIND_MAP_TYPE);
    const exported = (rendererModule as unknown as Record<string, { kind?: unknown }>)[
      row?.binding.kind ?? ""
    ];
    const kind = exported?.kind;
    expect(isObjectKind(kind)).toBe(true);
    expect(isObjectKind(kind) ? kind.name : undefined).toBe(row?.type);
  });

  it("activates as any plugin does, binding no command or surface — its kind is its export", async () => {
    const session = await activateWithMockHost(renderer, {
      id: manifest.id,
      version: manifest.version,
    });
    expect([...session.commands.keys()]).toEqual([]);
    expect([...session.surfaces.keys()]).toEqual([]);
    await session.close();
  });

  it("the committed vibefield.plugin.json is the canonical emission (regen: pnpm gen:manifest)", () => {
    const result = validatePluginManifest(manifest);
    if (!result.ok) throw new Error(result.issues.join(" · "));
    const artifact = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "vibefield.plugin.json"),
      "utf8",
    );
    expect(artifact).toBe(canonicalJson(result.manifest));
  });

  it("lies on the desk and goes into a mini mat by what it provides; its pens are the kit's", () => {
    expect(row?.provides).toEqual([MIND_MAP_TYPE, DESK_OBJECT, CONTAINABLE]);
    const pen = row?.props?.["pen"];
    expect(pen?.kind === "enum" ? pen.options : undefined).toEqual([...PENS]);
    expect([...MAP_PENS]).toEqual([...PENS]);
    const map = row?.props?.["map"];
    expect(map?.kind === "string" ? map.maxLength : undefined).toBe(MAP_CELL_MAX);
  });

  it("its map is a cell of its own, and so is where its centre stands: three writers of three things never meet", () => {
    expect(row?.groups).toEqual({ words: ["map"], fit: ["ax", "ay"] });
  });

  it("a new map spawns at a blank map's own sheet, its centre in the middle", () => {
    const blank = layoutMap(viewOf(decodeMap("", 0)), MONO, "tree", { lists: "list" });
    const fit = fitRect(blank.box);
    expect(row?.size).toEqual({ w: fit.w, h: fit.h });
    expect({ w: fit.w, h: fit.h }).toEqual({ ...MAP_SIZE });
    expect({ x: -fit.x, y: -fit.y }).toEqual({ ...MAP_ANCHOR });
    const ax = row?.props?.["ax"];
    const ay = row?.props?.["ay"];
    expect([
      ax?.kind === "number" ? ax.default : 0,
      ay?.kind === "number" ? ay.default : 0,
    ]).toEqual([MAP_ANCHOR.x, MAP_ANCHOR.y]);
  });

  it("its specimen on the pegboard is a map the model wrote, and it fits the sheet it hangs at", () => {
    expect(SPECIMEN_CELL).toBe(encodeMap(fromOutline("ideas", 0)));
    expect(row?.tray?.props?.["map"]).toBe(SPECIMEN_CELL);
    const laid = layoutMap(viewOf(decodeMap(SPECIMEN_CELL, 0)), MONO, "web", { lists: "list" });
    const fit = fitRect(laid.box);
    expect(fit.w).toBeLessThanOrEqual(MAP_SIZE.w);
    expect(fit.h).toBeLessThanOrEqual(MAP_SIZE.h);
  });

  it("declares the tools its agent half binds, each by the name the handlers use", () => {
    expect(row?.agent?.tools.map((t) => t.name)).toEqual(Object.values(MAP_TOOL));
    expect(row?.agent?.tools.filter((t) => t.readOnly).map((t) => t.name)).toEqual([MAP_TOOL.read]);
    expect(row?.agent?.tools.filter((t) => t.destructive === true).map((t) => t.name)).toEqual([
      MAP_TOOL.remove,
    ]);
  });
});
