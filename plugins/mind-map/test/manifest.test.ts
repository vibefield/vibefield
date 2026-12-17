import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validatePluginManifest } from "@vibefield/contracts";
import { canonicalJson } from "@vibefield/plugin-build";
import { CONTAINABLE, DESK_OBJECT, isObjectKind, PENS } from "@vibefield/plugin-sdk/desk";
import { activateWithMockHost } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { manifest, renderer, SPECIMEN_CELL } from "../src";
import { MAP_TOOLS } from "../src/acts";
import { MAP_TOOL } from "../src/agent";
import { MAP_CELL_MAX, MAP_PENS, MAP_SIZE, MIND_MAP_TYPE } from "../src/ids";
import { VIEW } from "../src/law";
import { layoutMap } from "../src/layout";
import { decodeMap, encodeMap, fromOutline, viewOf } from "../src/model";
import * as rendererModule from "../src/renderer";
import { wholeView } from "../src/view";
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

  it("its map is a cell of its own, and how it lies on its sheet is no fact of it", () => {
    expect(row?.groups).toEqual({ words: ["map"] });
    expect(Object.keys(row?.props ?? {}).sort()).toEqual([
      "colour",
      "leaves",
      "map",
      "pen",
      "seed",
      "shape",
    ]);
  });

  it("a map begins as a tree, a colour a branch and a line each, and the bar marks the same", () => {
    const begins = { shape: "tree", colour: "branch", leaves: "each" };
    for (const [id, value] of Object.entries(begins)) {
      const prop = row?.props?.[id];
      expect(prop?.kind === "enum" ? prop.default : undefined, id).toBe(value);
      const tool = MAP_TOOLS.find((t) => t.id === id);
      const all = tool?.choices?.({ props: () => ({}) } as never) ?? [];
      const on = all.filter((c) => c.current);
      // each says what it would make of the map, and is drawn, or painted by the look (ICE I67)
      expect(all.map((c) => c.tries)).toEqual(all.map((c) => ({ props: { [id]: c.id } })));
      if (id !== "colour") expect(all.every((c) => c.glyph !== undefined)).toBe(true);
      expect(
        on.map((c) => c.id),
        id,
      ).toEqual([value]);
    }
  });

  it("its card is printed on ivory, its own paper, and drawn by the kind (CF)", () => {
    expect(row?.card).toEqual({ stock: "ivory" });
    expect(typeof rendererModule.mindMap.card).toBe("function");
  });

  it("every map's sheet is one size, the whiteboard's shape, and no hand resizes it", () => {
    expect(row?.size).toEqual({ ...MAP_SIZE });
    expect(MAP_SIZE.w / MAP_SIZE.h).toBe(3 / 2);
    expect(row?.interaction?.resizable).toBe(false);
  });

  it("its specimen on the pegboard is a map the model wrote, whole on its sheet at its own size", () => {
    const outline =
      "ideas\n  make\n    draw\n    build\n  find\n    read\n    ask\n  share\n    show\n    tell\n  rest\n    walk";
    expect(SPECIMEN_CELL).toBe(encodeMap(fromOutline(outline, 0)));
    expect(row?.tray?.props?.["map"]).toBe(SPECIMEN_CELL);
    const laid = layoutMap(viewOf(decodeMap(SPECIMEN_CELL, 0)), MONO, "tree", { lists: "each" });
    expect(wholeView(laid.box, MAP_SIZE).k).toBe(VIEW.own);
    // it hangs in the sheet's own shape
    const hang = row?.tray?.hang;
    expect((hang?.w ?? 0) / (hang?.h ?? 1)).toBe(MAP_SIZE.w / MAP_SIZE.h);
  });

  it("is a pack of this one object: its mat takes one column and places nothing, and it hangs with its pack, naming no group (MK-S1, MK-S2)", () => {
    expect(manifest.picture).toEqual({ columns: 1 });
    expect(manifest.contributes?.objects).toHaveLength(1);
    expect(row?.tray?.category).toBeUndefined();
    expect(row?.description).toBe("Ideas on one sheet of paper that never runs out of room.");
    expect(row?.agent?.says).toBe(
      "Your agents can read it as an outline, and add, move, mark or remove ideas.",
    );
  });

  it("declares the tools its agent half binds, each by the name the handlers use", () => {
    expect(row?.agent?.tools.map((t) => t.name)).toEqual(Object.values(MAP_TOOL));
    expect(row?.agent?.tools.filter((t) => t.readOnly).map((t) => t.name)).toEqual([MAP_TOOL.read]);
    expect(row?.agent?.tools.filter((t) => t.destructive === true).map((t) => t.name)).toEqual([
      MAP_TOOL.remove,
    ]);
  });
});
