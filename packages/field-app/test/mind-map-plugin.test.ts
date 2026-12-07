// THE MIND MAP IN THE HOST (WW-1, 2026-12-06) — a PLUGIN's kind (`plugins/mind-map`, through `@vibefield/plugin-sdk`
// alone), compiled by the host exactly as the comment pad and the browser pane are: the host reads the export its
// manifest row names (`objectBindingsFrom`), compiles the row's durable half with it through `defineObject`
// (`buildRegistry`), and the desk's catalog finds the kind by its OBJECT, hangs it among the papers and carries its
// DECLARED halves — its driver (the hand), its text part (the desk lends it its one editor), its opening and its menu.
// Then the roads a map's words take, on a REAL engine and document, through the driver and the DOM half the compiled
// object declares (each handed the document as a kind is, kind-docs.ts) and ICE's REAL editor:
//  - a map changed with no size written has its sheet's size written after it, never as an undo step, and the centre's
//    word stays where it is on the desk;
//  - an idea made and written in a hand lands as ONE transaction — the words and the sheet's size with them — and one
//    undo takes both back;
//  - an option taken on the bar is one undo step, and the size follows it without one;
//  - a tap on an idea of a map lying on the desk lends it the editor there.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineQuery, Not, Position, PrefabId, Size, Specimen } from "@vibecook/ice";
import {
  CONTAINABLE,
  createDeskEditor,
  DEFAULT_GRID,
  DESK_OBJECT,
  driversOf,
  HAND_FACES,
  handFacesOf,
  hostOf,
  type KindDriverHost,
  type KindHost,
  type KindPass,
  lampOf,
  type ObjectContext,
  type ObjectDomHost,
  objectKindOf,
  readHandAtlas,
  type ServiceKey,
  type TextPart,
} from "@vibecook/ice/desk";
import * as plugin from "@vibefield/plugin-mind-map";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { buildRegistry, createFieldEngine } from "../src/field-engine";
import { objectBindingsFrom } from "../src/plugin-host/build-widget";

const { MIND_MAP_PART, MIND_MAP_TYPE, MAP_SIZE, manifest } = plugin;
const rows = manifest.contributes?.objects ?? [];

/** The registry a run builds with the map's plugin ON: the host's own reading of its module. */
const withMap = () =>
  buildRegistry({
    generation: -1,
    staged: [],
    bundled: [{ manifest, mod: plugin.renderer, objectBindings: objectBindingsFrom(plugin, rows) }],
  });

const objectsQ = defineQuery([Position, Size, PrefabId, Not(Specimen)]);

// the desk's own hand, as the product ships it
const HAND = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "field",
  "desk",
  "assets",
  "hand",
);
const atlas = readHandAtlas(
  JSON.parse(readFileSync(join(HAND, "caveat-500.hand.json"), "utf8")),
  new Uint8Array(readFileSync(join(HAND, "caveat-500.hand.bin"))),
);
if ("error" in atlas) throw new Error(atlas.error);

const OUTLINE = `plan
  first
    read
    ask
  second
    build
    test`;

/**
 * A map on a REAL engine and document, worked as the desk works it: the kind's desk state made on a host that lends the
 * hand's face, the driver and the text part the compiled object DECLARES, ICE's real editor in a real container. Only
 * the pass (the GPU's room) is a stand-in.
 */
function mapDesk(outline = OUTLINE) {
  const registry = withMap();
  const widget = registry.allWidgets().get(MIND_MAP_TYPE);
  if (widget === undefined) throw new Error("the map is not registered");
  const ce = createFieldEngine(registry);
  ce.docs.create();
  // laid outside the undo stack: every step these rows undo is the map's own
  ce.ops.spawnWidget(MIND_MAP_TYPE, {
    x: 100,
    y: 60,
    w: MAP_SIZE.w,
    h: MAP_SIZE.h,
    props: {
      map: outline === "" ? "" : plugin.encodeMap(plugin.fromOutline(outline, 7)),
      seed: 7,
    },
    undoable: false,
  });
  ce.world.sync();
  let found: ObjectContext["entity"] | undefined;
  ce.world.query(objectsQ).each((batch) => {
    for (const row of batch) {
      const at = batch.entity(row);
      if (ce.world.get(at, PrefabId)?.id === MIND_MAP_TYPE) found = at;
    }
  });
  if (found === undefined) throw new Error("no map was laid");
  const e = found;
  const props = (): Record<string, unknown> =>
    Object.assign({}, ...widget.groups.map((g) => ce.world.get(e, g.component) ?? {}));
  const place = () => {
    const p = ce.world.get(e, Position) ?? { x: 0, y: 0 };
    const s = ce.world.get(e, Size) ?? { w: 0, h: 0 };
    return { x: p.x, y: p.y, w: s.w, h: s.h };
  };
  /** Where the centre's word stands on the desk: the object's corner and where the word stands in the sheet. */
  const centre = (): [number, number] => {
    const at = place();
    return [at.x + Number(props()["ax"]), at.y + Number(props()["ay"])];
  };

  const kind = objectKindOf(widget);
  if (kind === undefined) throw new Error("the map's object carries no kind");
  const faces = handFacesOf({ caveat: atlas as never });
  const room = {
    parts: () => true,
    freeParts() {},
    write: () => 1,
    free() {},
    wash: () => true,
    face() {},
    at() {},
    stats: () => ({ runs: 0, given: 0, used: 0, capacity: 0, grown: 0, writes: 0, bytes: 0 }),
    raster: () => undefined,
    freeRaster() {},
    rasterVersion: () => 0,
    rasterFull: () => false,
  };
  const local = kind.local?.({
    pass: () => ({ room: () => room }) as unknown as KindPass,
    use: <T>(key: ServiceKey<T>): T | undefined =>
      key.name === HAND_FACES.name ? (faces as unknown as T) : undefined,
    remake() {},
    wake() {},
    redraw() {},
    keyOf: () => undefined,
    frames: () => 0,
  } as KindHost) as plugin.MapWriting | undefined;
  if (local === undefined) throw new Error("the map's kind keeps no desk state");
  const look = plugin.mapLook(productPalette.light as plugin.MindMapPalette);
  let held: ReturnType<KindDriverHost["hand"]>;
  let now = 0;
  const ctx = (): ObjectContext => {
    const at = place();
    return {
      entity: e,
      rect: { cx: at.x + at.w / 2, cy: at.y + at.h / 2, w: at.w, h: at.h },
      props: props(),
      flux: { lift: 0, hover: 0, ring: 0, fade: 1 },
      look,
      theme: { name: "light" },
      lamp: lampOf(DEFAULT_GRID.mat.plane),
      grid: DEFAULT_GRID,
      view: { camX: 0, camY: 0, zoom: 1, width: 1200, height: 800, dpr: 2 },
      local,
      dt: 0,
    } as unknown as ObjectContext;
  };
  const geometry = () => kind.resolve(ctx()) as plugin.MapGeometry;
  /** A frame as the desk makes one: the kind ticked, its record made (which lays and writes the map). */
  const record = () => {
    now += 16;
    local.tick?.(now);
    const c = ctx();
    kind.record(kind.resolve(c), c);
  };

  const container = document.createElement("div");
  document.body.append(container);
  // the text parts the object declares, filled after the driver is made (the editor asks at each tap)
  const parts: TextPart[] = [];
  const editor = createDeskEditor({ container, world: ce.world, parts: () => parts, wake() {} });
  const hand = driversOf(widget)?.({
    world: ce.world,
    docs: ce.docs,
    local,
    look: () => look,
    isKind: (at: typeof e) => at === e,
    kind: () => kind,
    provides: () => undefined,
    geometryOf: (at: typeof e) => (at === e ? geometry() : undefined),
    heldToWorld: () => undefined,
    hand: () => held,
    refused() {},
    wake() {},
  } as unknown as KindDriverHost) as plugin.MapHand | undefined;
  if (hand === undefined) throw new Error("the map declares no driver");
  parts.push(
    ...(hostOf(widget)?.text?.({
      container,
      world: ce.world,
      docs: ce.docs,
      use: () => undefined,
      editor,
      object: widget,
      driver: hand,
      look: () => look,
      geometryOf: (at: typeof e) => (at === e ? geometry() : undefined),
      hand: () => held,
      heldToWorld: () => undefined,
      wake() {},
    } as unknown as ObjectDomHost) ?? []),
  );

  /** The map as the document holds it. */
  const map = () => plugin.decodeMap(String(props()["map"] ?? ""), 7);
  const idOf = (words: string): number => {
    for (const idea of map().ideas.values()) if (idea.ink.text === words) return idea.id;
    throw new Error(`no idea says ${words}`);
  };
  const says = (): string[] => [...map().ideas.values()].map((idea) => idea.ink.text);
  /** A point on an idea's words, world units. */
  const on = (id: number): { wx: number; wy: number } => {
    const box = local.view.boxOf(e, id);
    if (box === undefined) throw new Error("the idea is not shown");
    const G = geometry();
    return { wx: G.origin[0] + (box.x0 + box.x1) / 2, wy: G.origin[1] + (box.y0 + box.y1) / 2 };
  };
  const key = (value: string, more: KeyboardEventInit = {}) =>
    editor.element.dispatchEvent(
      new KeyboardEvent("keydown", { key: value, cancelable: true, ...more }),
    );
  /** What the platform does with typing: the field's words, the caret at their end, then the input. */
  const type = (value: string) => {
    editor.element.value = value;
    editor.element.setSelectionRange(value.length, value.length);
    editor.element.dispatchEvent(new Event("input"));
  };
  /** A step of the desk: the driver followed, the world shown the document, a frame recorded. */
  const step = () => {
    now += 16;
    if (hand.idle?.() !== true) hand.follow(now);
    ce.world.sync();
    record();
  };
  const undo = (): boolean => {
    const did = ce.docs.undo();
    ce.world.sync();
    record();
    return did;
  };
  record();
  return {
    ce,
    widget,
    kind,
    e,
    local,
    hand,
    parts,
    editor,
    props,
    place,
    centre,
    says,
    idOf,
    on,
    key,
    type,
    step,
    undo,
    record,
    pickUp() {
      held = { entity: e, landing: false, frame: { cx: 600, cy: 400, s: 1 } } as never;
    },
    putDown() {
      held = undefined;
    },
    dispose() {
      hand.dispose?.();
      editor.dispose();
      local.dispose?.();
      container.remove();
      ce.dispose();
    },
  };
}

describe("the host compiles VibeField's mind map as ICE compiles a built-in (WW-1)", () => {
  it("reads the export the row names, and the desk finds the kind by its OBJECT with its declared halves", () => {
    const registry = withMap();
    const widget = registry.allWidgets().get(MIND_MAP_TYPE);
    expect(widget).toBeDefined();
    if (widget === undefined) return;
    expect(objectKindOf(widget)?.name).toBe(MIND_MAP_TYPE);
    expect(widget.provides).toEqual(expect.arrayContaining([DESK_OBJECT, CONTAINABLE]));
    // its hand, its text part, its opening and its three options
    expect(driversOf(widget)).toBeTypeOf("function");
    expect(hostOf(widget)?.text).toBeTypeOf("function");
    expect(objectKindOf(widget)?.open?.escape).toBe("kind");
    expect(widget.menu.map((act) => act.id)).toEqual(["shape", "colour", "leaves"]);
    // the map is one cell, and where the centre's word stands in the sheet another
    expect(widget.groups.map((g) => g.name)).toEqual(expect.arrayContaining(["words", "fit"]));
  });

  it("lays one blank at its own sheet's size: nothing is owed, and the driver has nothing to follow", () => {
    const t = mapDesk("");
    try {
      t.step();
      expect(t.place()).toEqual({ x: 100, y: 60, w: MAP_SIZE.w, h: MAP_SIZE.h });
      expect(t.local.misfits().size).toBe(0);
      expect(t.hand.idle?.()).toBe(true);
      expect(t.hand.stats().fits).toBe(0);
      expect(t.ce.docs.undo()).toBe(false);
    } finally {
      t.dispose();
    }
  });
});

describe("a map's sheet follows its map on a real document", () => {
  it("a map with no size written has its sheet's size written after it — no undo step, the centre's word where it was", () => {
    const t = mapDesk();
    try {
      const was = t.centre();
      const owed = t.local.misfits().get(t.e);
      expect(owed?.w).toBeGreaterThan(MAP_SIZE.w);
      t.step();
      expect(t.hand.stats().fits).toBe(1);
      const at = t.place();
      expect([at.w, at.h]).toEqual([owed?.w, owed?.h]);
      expect([t.props()["ax"], t.props()["ay"]]).toEqual([owed?.ax, owed?.ay]);
      const now = t.centre();
      expect(now[0]).toBeCloseTo(was[0], 6);
      expect(now[1]).toBeCloseTo(was[1], 6);
      // written once: at its sheet's size nothing is owed and nothing is followed
      t.step();
      expect(t.local.misfits().size).toBe(0);
      expect(t.hand.stats().fits).toBe(1);
      expect(t.hand.idle?.()).toBe(true);
      // and it is no step of the person's: there is nothing to undo
      expect(t.ce.docs.undo()).toBe(false);
    } finally {
      t.dispose();
    }
  });

  it("an option taken on the bar is ONE undo step, and the sheet's size follows it without one", () => {
    const t = mapDesk();
    try {
      t.step();
      const tree = t.place();
      t.ce.ops.setSelection([t.e]);
      expect(t.ce.ops.runMenuAction("shape", { id: "web" })).toBe(true);
      t.step();
      expect(t.props()["shape"]).toBe("web");
      t.step();
      const web = t.place();
      expect([web.w, web.h]).not.toEqual([tree.w, tree.h]);
      expect(t.local.misfits().size).toBe(0);
      // one step takes the option back; the size is the tree's again at the next step, with nothing more to undo
      expect(t.undo()).toBe(true);
      expect(t.props()["shape"]).toBe("tree");
      t.step();
      t.step();
      expect([t.place().w, t.place().h]).toEqual([tree.w, tree.h]);
      expect(t.ce.docs.undo()).toBe(false);
    } finally {
      t.dispose();
    }
  });
});

describe("a map worked through the desk's one editor", () => {
  it("in a hand it holds the field; an idea made and written lands as ONE transaction with its sheet's size, and one undo takes both back", () => {
    const t = mapDesk();
    try {
      t.step();
      const before = { place: t.place(), says: t.says(), map: t.props()["map"] };
      t.pickUp();
      t.step();
      // the map in a hand holds the field: its centre selected, its words the field's
      expect(t.editor.lease()?.part).toBe(MIND_MAP_PART);
      expect(t.editor.lease()?.entity).toBe(t.e);
      expect(t.editor.element.value).toBe("plan");
      expect(t.local.editor.look()).toMatchObject({ e: t.e, writing: false });
      // Tab: an idea under it, written at once
      t.key("Tab");
      expect(t.local.editor.look()?.writing).toBe(true);
      expect(t.editor.element.value).toBe("");
      t.type("a third idea, long enough to push the paper out");
      t.record();
      // nothing is written yet: the words are a draft, and the paper grows under the pen
      expect(t.props()["map"]).toBe(before.map);
      expect(t.ce.docs.undo()).toBe(false);
      // Enter: done — the words and the sheet's size land together
      t.key("Enter");
      t.step();
      expect(t.says()).toContain("a third idea, long enough to push the paper out");
      expect(t.says().length).toBe(before.says.length + 1);
      const grown = t.place();
      expect(grown.w * grown.h).toBeGreaterThan(before.place.w * before.place.h);
      expect(t.local.misfits().size).toBe(0);
      expect(t.hand.stats().fits).toBe(1); // the first sight's alone: this size landed with the words
      // ONE undo: the idea and the size both
      expect(t.undo()).toBe(true);
      expect(t.says()).toEqual(before.says);
      expect(t.place()).toEqual(before.place);
      expect(t.ce.docs.undo()).toBe(false);
      // put down: the field is let go
      t.putDown();
      t.step();
      expect(t.editor.lease()).toBeUndefined();
      expect(t.local.editor.look()).toBeUndefined();
    } finally {
      t.dispose();
    }
  });

  it("Esc puts back what an idea said and lands nothing; ⌘Z in the field is the document's undo", () => {
    const t = mapDesk();
    try {
      t.step();
      const before = t.props()["map"];
      t.pickUp();
      t.step();
      // write over the centre, then think better of it
      t.type("p");
      expect(t.local.editor.look()?.writing).toBe(true);
      t.key("Escape");
      t.step();
      expect(t.props()["map"]).toBe(before);
      expect(t.editor.element.value).toBe("plan");
      // an idea made and landed, then ⌘Z from the field
      t.key("Tab");
      t.type("gone");
      t.key("Enter");
      t.step();
      expect(t.says()).toContain("gone");
      // ⌘Z on a Mac, Ctrl+Z elsewhere: this host's platform is not said, so both are held
      t.key("z", { metaKey: true, ctrlKey: true });
      t.step();
      expect(t.says()).not.toContain("gone");
      expect(t.props()["map"]).toBe(before);
    } finally {
      t.dispose();
    }
  });

  it("lying on the desk, a tap on an idea's words lends it the editor there: typing writes over it, and a blur lands it", () => {
    const t = mapDesk();
    try {
      t.step();
      const part = t.parts[0];
      expect(part?.part).toBe(MIND_MAP_PART);
      const taken = part?.tap?.({ ...t.on(t.idOf("read")), found: true, hit: t.e } as never);
      expect(taken?.lease.entity).toBe(t.e);
      if (taken === undefined) return;
      t.editor.lend(taken.lease);
      expect(t.editor.element.value).toBe("read");
      t.type("skim");
      t.record();
      expect(t.says()).toContain("read");
      // the field let go (a click elsewhere): the words land, one step
      t.editor.release();
      t.step();
      expect(t.says()).toContain("skim");
      expect(t.says()).not.toContain("read");
      expect(t.undo()).toBe(true);
      expect(t.says()).toContain("read");
      expect(t.ce.docs.undo()).toBe(false);
    } finally {
      t.dispose();
    }
  });
});
