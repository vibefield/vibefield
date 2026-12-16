import {
  type PluginRegistrySnapshot,
  type PluginsCatalog,
  packMatSize,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  CATALOG_LISTED,
  CATALOG_SHELF,
  CATALOG_UPDATES,
  PACKS_FIXTURE_REMOVED_SNAPSHOT,
  PACKS_FIXTURE_SNAPSHOT,
  PLUGINS_FIXTURE_HELD_SNAPSHOT,
  PLUGINS_FIXTURE_OUTDATED_SNAPSHOT,
  PLUGINS_FIXTURE_SNAPSHOT,
  withPacks,
} from "../src/design-system/plugins-fixtures";
import {
  firstPick,
  gridColumns,
  holdOrder,
  inOrder,
  layMats,
  matches,
  type Pack,
  type Pick,
  packOrder,
  packsOf,
  thingsOf,
  walk,
} from "../src/frame/plugins/packs-model";
import { INSTALLED_LINE } from "../src/frame/plugins/plugins-words";

// MK-S1…MK-S7 (2026-12-16; DESIGN.md §8 "Plugins — the frame's second popup", "In packs") — the packs Plugins shows, read
// from the registry snapshot and the plugin list: what each holds and whether it is installed, the order they stand in and
// hold while the popup stands, the grid their mats lie on, search, and the arrow keys' walk across them.

const packs = (
  snapshot: PluginRegistrySnapshot | null,
  catalog: PluginsCatalog | null = CATALOG_SHELF,
  community = true,
) => packsOf({ snapshot, catalog, community });
const packOf = (all: readonly Pack[], id: string): Pack => {
  const pack = all.find((one) => one.id === id);
  if (pack === undefined) throw new Error(`no pack ${id}`);
  return pack;
};
const titles = (all: readonly Pack[]): string[] => all.map((pack) => pack.title);

describe("what a pack is (§8 'A pack is what you install and remove')", () => {
  it("reads the Essential pack as it ships: always installed, five objects each placed on a mat three columns wide", () => {
    const essential = packOf(packs(PACKS_FIXTURE_SNAPSHOT, null), "vibefield.essential");
    expect([
      essential.title,
      essential.always,
      essential.installed,
      essential.columns,
      essential.placed,
    ]).toEqual(["Essential pack", true, true, 3, true]);
    expect(essential.objects.map((object) => [object.name, object.arrives !== null])).toEqual([
      ["Image", true],
      ["Note", false],
      ["Comment pad", true],
      ["Whiteboard", false],
      ["Mini mat", false],
    ]);
    // its words are its manifest's: what it is, how one comes, what your agents can do
    const image = essential.objects[0];
    expect([image?.line, image?.arrives, image?.agents]).toEqual([
      "Any picture, laid down like a photo.",
      "Drop or paste a picture on the desk.",
      "Your agents can see the picture.",
    ]);
  });

  it("calls a pack whose files are here installed while it is on, and Install and Remove turn it on and off", () => {
    const browser = packOf(packs(PACKS_FIXTURE_REMOVED_SNAPSHOT, null), "vibefield.browser-pane");
    expect([browser.installed, browser.from, browser.synced, browser.runs]).toEqual([
      false,
      "here",
      true,
      true,
    ]);
    // a development plugin's choices stay on this desktop
    const clock = packOf(packs(PLUGINS_FIXTURE_SNAPSHOT, null), "example.desk-clock");
    expect([clock.installed, clock.from, clock.synced]).toEqual([false, "here", false]);
  });

  it("reads a pack this desktop doesn't have from the list alone: its objects by their labels, no picture, from the list", () => {
    const things = packOf(packs(PACKS_FIXTURE_SNAPSHOT), "vibefield.desk-things");
    expect([things.installed, things.from, things.pictured, things.columns]).toEqual([
      false,
      "list",
      false,
      1,
    ]);
    expect(things.objects.length).toBeGreaterThan(0);
    // one the list says can't run here does not run
    expect(packOf(packs(PACKS_FIXTURE_SNAPSHOT), "vibefield.burndown").runs).toBe(false);
  });

  it("calls a pack held by the community switch installed, and says why it is off", () => {
    const kanban = packOf(
      packs(withPacks(PLUGINS_FIXTURE_HELD_SNAPSHOT), CATALOG_LISTED),
      "acme.kanban",
    );
    expect([kanban.installed, kanban.community, kanban.trouble?.attention]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("offers a community pack this desktop doesn't have only while community plugins are on", () => {
    expect(
      packs(PACKS_FIXTURE_SNAPSHOT, CATALOG_SHELF, false).some(
        (pack) => pack.id === "acme.unlisted",
      ),
    ).toBe(false);
    expect(
      packs(PACKS_FIXTURE_SNAPSHOT, CATALOG_SHELF, true).some(
        (pack) => pack.id === "acme.unlisted",
      ),
    ).toBe(true);
  });

  it("carries the newer version the list holds for a pack from the list this desktop has", () => {
    const all = packs(withPacks(PLUGINS_FIXTURE_OUTDATED_SNAPSHOT), CATALOG_UPDATES);
    expect(packOf(all, "vibefield.notes").update).not.toBeNull();
    // one that came with VibeField updates with it
    expect(packOf(all, "vibefield.essential").update).toBeNull();
  });

  it("says a pack from the list the list held no longer names, without the attention dot", () => {
    const held = PLUGINS_FIXTURE_OUTDATED_SNAPSHOT.plugins.find(
      (plugin) => plugin.source === "registry",
    );
    if (held === undefined) throw new Error("no outdated plugin");
    const gone = packOf(
      packs(withPacks(PLUGINS_FIXTURE_OUTDATED_SNAPSHOT), CATALOG_LISTED),
      held.id,
    );
    expect(gone.trouble).toEqual({ line: INSTALLED_LINE.unlisted, attention: false, retry: null });
  });
});

describe("the order (§8 'The order')", () => {
  it("stands the Essential pack first, the packs you have by name, then VibeField's to add by name, then the community's", () => {
    const all = packs(PACKS_FIXTURE_REMOVED_SNAPSHOT, CATALOG_SHELF, true);
    const ordered = inOrder(all, packOrder(all));
    expect(titles(ordered).slice(0, 2)).toEqual(["Essential pack", "iOS Simulator"]);
    const could = ordered.slice(2);
    // the Browser, removed, is one you could add, among VibeField's by name, and the community's come last
    expect(could.at(-1)?.community).toBe(true);
    const vibefield = could.filter((pack) => !pack.community).map((pack) => pack.title);
    expect(vibefield).toEqual([...vibefield].sort((a, b) => a.localeCompare(b)));
    expect(vibefield).toContain("Browser");
  });

  it("holds while the popup stands: a pack installed or removed keeps its place, one gone leaves it, one arriving joins at the end", () => {
    const before = packs(PACKS_FIXTURE_SNAPSHOT, null);
    const settled = packOrder(before);
    const removed = packs(PACKS_FIXTURE_REMOVED_SNAPSHOT, null);
    expect(holdOrder(settled, removed)).toEqual(settled);
    // the list read after the opening: its packs join after the rest
    const listed = packs(PACKS_FIXTURE_SNAPSHOT, CATALOG_SHELF);
    const held = holdOrder(settled, listed);
    expect(held.slice(0, settled.length)).toEqual(settled);
    expect(held.length).toBeGreaterThan(settled.length);
    // the next opening settles afresh
    expect(packOrder(removed)).not.toEqual(settled);
    expect(
      holdOrder(
        settled,
        before.filter((pack) => pack.id !== "vibefield.simulator"),
      ),
    ).toEqual(settled.filter((id) => id !== "vibefield.simulator"));
  });
});

describe("what is picked, and search (§8 'The ring', 'Search')", () => {
  const all = inOrder(
    packs(PACKS_FIXTURE_SNAPSHOT, null),
    packOrder(packs(PACKS_FIXTURE_SNAPSHOT, null)),
  );

  it("lays each object of a placed pack out to be picked, and a pack of one as its one object", () => {
    expect(thingsOf(packOf(all, "vibefield.essential")).map((thing) => thing.object)).toEqual([
      "desk.photo",
      "desk.note",
      "vibefield.comment-pad",
      "desk.board",
      "desk.minimat",
    ]);
    expect(thingsOf(packOf(all, "vibefield.browser-pane"))).toEqual([
      { pack: "vibefield.browser-pane", object: "vibefield.browser-pane" },
    ]);
    // a pack with nothing to lay is one press that names no object
    const kv = packOf(packs(PLUGINS_FIXTURE_SNAPSHOT, null), "example.kv-service");
    expect(thingsOf(kv)).toEqual([{ pack: "example.kv-service", object: null }]);
  });

  it("picks the first thing that can be put on a desk as it opens, or its door's pack", () => {
    expect(firstPick(all, null)).toEqual({ pack: "vibefield.essential", object: "desk.note" });
    expect(firstPick(all, "vibefield.simulator")).toEqual({
      pack: "vibefield.simulator",
      object: "vibefield.simulator",
    });
  });

  it("holds every typed word against an object's name and lines and its pack's name", () => {
    const essential = packOf(all, "vibefield.essential");
    const board: Pick = { pack: essential.id, object: "desk.board" };
    const note: Pick = { pack: essential.id, object: "desk.note" };
    expect(matches(essential, board, "draw")).toBe(true);
    expect(matches(essential, note, "draw")).toBe(false);
    expect(matches(essential, note, "essential sticky")).toBe(true);
    expect(matches(essential, note, "")).toBe(true);
  });
});

describe("the grid and the keys (§8 'One page', 'Keys')", () => {
  const all = inOrder(
    packs(PACKS_FIXTURE_SNAPSHOT, null),
    packOrder(packs(PACKS_FIXTURE_SNAPSHOT, null)),
  );

  it("fits three columns in the 960 popup, then two, then one", () => {
    expect(gridColumns(960)).toBe(3);
    expect(gridColumns(672)).toBe(2);
    expect(gridColumns(400)).toBe(1);
  });

  it("lays the Essential pack across the grid and each pack of one in a column of its own, rows 10 apart", () => {
    const laid = layMats(all, 3);
    expect(laid.map((mat) => [mat.pack, mat.x, mat.y, mat.w, mat.h])).toEqual([
      ["vibefield.essential", 0, 0, 928, 230],
      ["vibefield.browser-pane", 0, 240, 302, 184],
      ["vibefield.simulator", 313, 240, 302, 184],
    ]);
  });

  it("keeps a mat's picture's shape on a narrower grid", () => {
    const [essential] = layMats(all, 2);
    const two = packMatSize(2).w;
    expect([essential?.w, essential?.h, essential?.scale]).toEqual([
      two,
      (230 * two) / 928,
      two / 928,
    ]);
  });

  it("walks to the nearest thing that way, across mats, and stays at an edge", () => {
    const laid = layMats(all, 3);
    const note: Pick = { pack: "vibefield.essential", object: "desk.note" };
    expect(walk(all, laid, note, "ArrowRight")).toEqual({
      pack: "vibefield.essential",
      object: "vibefield.comment-pad",
    });
    expect(walk(all, laid, note, "ArrowLeft")).toEqual({
      pack: "vibefield.essential",
      object: "desk.photo",
    });
    expect(walk(all, laid, note, "ArrowDown")).toEqual({
      pack: "vibefield.browser-pane",
      object: "vibefield.browser-pane",
    });
    expect(walk(all, laid, note, "ArrowUp")).toEqual(note);
    // while words are typed it walks among what holds them
    const board: Pick = { pack: "vibefield.essential", object: "desk.board" };
    expect(walk(all, laid, board, "ArrowLeft", "draw")).toEqual(board);
  });
});
