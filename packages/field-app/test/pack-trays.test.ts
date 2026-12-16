// @vitest-environment node
// MK-S1 (2026-12-16; DESIGN.md §8 "The pegboard", "the filters are your packs") — EVERY TYPE'S TRAY ENTRY TAKES ITS GROUP
// FROM ITS PACK: as the host builds a type it writes the pack's group on the entry, whatever the manifest says, and its order
// is the row's own, else its place among its pack's rows. A row that hangs nowhere stays hanging nowhere.
import type { PluginManifestV1 } from "@vibefield/contracts";
import type { ObjectBinding, ObjectKind } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import { packGroup } from "../src/field/desk/pack-groups";
import { buildRegistry } from "../src/field-engine";

const PACK = "com.example.mks1trays";

/** A desk kind's shape, headless: `isObjectKind` holds it; nothing creates its pass. */
function fakeKind(name: string): ObjectKind {
  return {
    name,
    stratum: "things",
    reach: 0,
    create: () => Promise.reject(new Error("no GPU in a unit test")),
    resolve: () => ({}),
    record: () => ({}),
    hit: () => "content",
  };
}

const hang = {
  w: 110,
  h: 110,
  accessory: "hook" as const,
  pegs: [[0, -0.5]] as [number, number][],
};

/** One row of the pack's: hung with or without an order, or not at all. */
const row = (name: string, tray?: { readonly order?: number; readonly category?: string }) => ({
  type: `${PACK}.${name}`,
  title: name,
  schemaVersion: 1,
  size: { w: 160, h: 160 },
  provides: ["desk.object"],
  props: {},
  groups: {},
  ...(tray === undefined ? {} : { tray: { label: name, hang, ...tray } }),
  binding: { kind: name },
});

const manifest: PluginManifestV1 = {
  manifestVersion: 1,
  id: PACK,
  version: "0.1.0",
  title: "Trays pack",
  engines: { app: ">=0.0.0", contracts: "^0.1.0" },
  entries: { renderer: "./dist/renderer.js" },
  activation: [],
  capabilities: [],
  contributes: {
    objects: [
      row("unhung"),
      row("ordered", { order: 7, category: "things" }),
      row("placed", { category: "paper" }),
    ],
  },
};

describe("a type's tray entry takes its group from its pack (MK-S1)", () => {
  it("writes the pack's group whatever the manifest says, and its order the row's own, else its place among the pack's rows", () => {
    const registry = buildRegistry({
      generation: -1,
      staged: [],
      bundled: [
        {
          manifest,
          mod: { activate() {} },
          objectBindings: new Map<string, ObjectBinding>(
            ["unhung", "ordered", "placed"].map((name) => [
              `${PACK}.${name}`,
              { kind: fakeKind(`${PACK}.${name}`) },
            ]),
          ),
        },
      ],
    });
    const widgets = registry.allWidgets();
    const group = packGroup({ id: PACK, title: "Trays pack" });
    expect(widgets.get(`${PACK}.unhung`)?.tray).toBeUndefined();
    expect(widgets.get(`${PACK}.ordered`)?.tray).toMatchObject({ category: group, order: 7 });
    expect(widgets.get(`${PACK}.placed`)?.tray).toMatchObject({ category: group, order: 2 });
  });
});
