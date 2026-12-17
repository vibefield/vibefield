// THE MIND MAP IN THE HOST (WW-1, 2026-12-06) — a PLUGIN's kind (`plugins/mind-map`, through `@vibefield/plugin-sdk`
// alone), compiled by the host exactly as the comment pad and the browser pane are: the host reads the export its
// manifest row names (`objectBindingsFrom`), compiles the row's durable half with it through `defineObject`
// (`buildRegistry`), and the desk's catalog finds the kind by its OBJECT, hangs it among the papers and carries its
// DECLARED halves — its driver (the hand), its text part (the desk lends it its one editor), its opening and its menu.
// Then the roads a map's words take, on a REAL engine and document, through the driver and the DOM half the compiled
// object declares (each handed the document as a kind is, kind-docs.ts) and ICE's REAL editor:
//  - on the desk a map is a still: nothing of it takes a tap, a key or a wheel, and nothing of its own is on the
//    selection bar; a change to it writes neither its place nor its size;
//  - an idea made and written in the hand lands as ONE transaction, and one undo takes it back;
//  - an option taken on the hand's bar is one undo step;
//  - a click on the bare paper leaves nothing selected, and the bar's acts on an idea stand dim until one is;
//  - a pinch over a map in the hand is the map's: ICE's own pointer adapter, on the same element, never hears of it.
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
  handMetricsOf,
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
import { attachPointerAdapter } from "@vibecook/ice/dom";
import * as plugin from "@vibefield/plugin-mind-map";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { copySelection } from "../src/field/desk/copy/copy-to-hand";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { buildRegistry, createFieldEngine } from "../src/field-engine";
import { CardStore } from "../src/frame/cards/cards-store";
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
      ...(held === undefined ? {} : { held: { e: 1, open: true, grow: 1, snap: false } }),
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
    says,
    map,
    idOf,
    container,
    view: () => local.viewOf(e, props(), place(), held === undefined ? undefined : 1),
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
    // its hand, its text part and its opening — and nothing of its own on the selection bar: its options are the hand's
    expect(driversOf(widget)).toBeTypeOf("function");
    expect(hostOf(widget)?.text).toBeTypeOf("function");
    expect(objectKindOf(widget)?.open?.escape).toBe("kind");
    expect(objectKindOf(widget)?.open?.wheel).toBe("kind");
    expect(widget.menu).toEqual([]);
    expect(objectKindOf(widget)?.open?.tools?.map((tool) => tool.id)).toEqual(
      expect.arrayContaining(["whole", "shape", "colour", "leaves"]),
    );
    // the map is one cell
    expect(widget.groups.map((g) => g.name)).toContain("words");
  });
});

describe("a map lying on the desk is a still", () => {
  it("takes no tap, no key and no wheel, and the driver has nothing to follow", () => {
    const t = mapDesk();
    try {
      t.step();
      expect(t.parts[0]?.part).toBe(MIND_MAP_PART);
      expect(t.parts[0]?.tap).toBeUndefined();
      const was = t.view();
      const wheel = new WheelEvent("wheel", { deltaY: -40, bubbles: true, cancelable: true });
      Object.defineProperty(wheel, "ctrlKey", { value: true });
      t.container.dispatchEvent(wheel);
      expect(wheel.defaultPrevented).toBe(false);
      t.step();
      expect(t.view()).toEqual(was);
      expect(t.hand.idle?.()).toBe(true);
      expect(t.hand.stats()).toEqual({ commits: 0, leases: 0 });
      expect(t.editor.lease()).toBeUndefined();
      expect(t.ce.docs.undo()).toBe(false);
    } finally {
      t.dispose();
    }
  });

  it("a change to it writes neither its place nor its size: the whole of it is shown on the same sheet", () => {
    const t = mapDesk();
    try {
      const place = t.place();
      const was = t.view();
      const more = plugin.fromOutline(
        `${OUTLINE}\n${Array.from({ length: 40 }, (_, i) => `    more of it ${i}`).join("\n")}`,
        7,
      );
      t.ce.ops.setWidgetProps(t.e, { map: plugin.encodeMap(more) });
      for (let i = 0; i < 40; i += 1) t.step();
      expect(t.place()).toEqual(place);
      expect(t.view().k).toBeLessThan(was.k);
      // one step of whoever changed it, and no other
      expect(t.undo()).toBe(true);
      expect(t.ce.docs.undo()).toBe(false);
    } finally {
      t.dispose();
    }
  });
});

describe("a map in the hand", () => {
  it("an option taken on the hand's bar is ONE undo step", () => {
    const t = mapDesk();
    try {
      t.ce.ops.open(t.e);
      t.pickUp();
      t.step();
      // biome-ignore lint/correctness/useHookAtTopLevel: ICE's op, not a hook
      t.ce.ops.useHeldTool("shape", { id: "web" });
      t.step();
      expect(t.props()["shape"]).toBe("web");
      expect(t.undo()).toBe(true);
      expect(t.props()["shape"]).toBe("tree");
      expect(t.ce.docs.undo()).toBe(false);
    } finally {
      t.dispose();
    }
  });

  it("an act pressed on the hand's bar is done to what was selected, though the press took the field away", () => {
    const t = mapDesk();
    try {
      t.ce.ops.open(t.e);
      t.pickUp();
      t.step();
      t.local.editor.choose([t.idOf("read"), t.idOf("build")]);
      t.editor.release(); // the press on the bar: the field is blurred
      expect(t.local.editor.look()).toBeUndefined();
      // biome-ignore lint/correctness/useHookAtTopLevel: ICE's op, not a hook
      t.ce.ops.useHeldTool("ring");
      t.step();
      const ringed = [...t.map().ideas.values()].filter((i) => i.ring).map((i) => i.ink.text);
      expect(ringed).toEqual(["read", "build"]);
    } finally {
      t.dispose();
    }
  });

  it("a click on the bare paper leaves nothing selected: the field holds no words, and the bar's acts on an idea stand dim", () => {
    const t = mapDesk();
    try {
      t.ce.ops.open(t.e);
      t.pickUp();
      t.step();
      const before = t.props()["map"];
      const tools = objectKindOf(t.widget)?.open?.tools ?? [];
      const dim = (): string[] =>
        tools
          .filter(
            (tool) =>
              tool.state?.({ world: t.ce.world, entity: t.e, props: t.props, local: t.local })
                ?.enabled === false,
          )
          .map((tool) => tool.id);
      expect(dim()).toEqual([]);
      // the sheet's corner, as the desk tells a press: the open extent's units from its centre
      const corner = { x: -MAP_SIZE.w / 2 + 12, y: -MAP_SIZE.h / 2 + 12 };
      const click = () => {
        t.local.held?.(t.e, [
          { type: "pointer", phase: "down", button: 0, count: 1, ...corner },
          { type: "pointer", phase: "up", button: 0, count: 0, ...corner },
        ] as never);
        t.step();
      };
      click();
      expect(t.local.editor.look()).toMatchObject({ lead: 0, writing: false });
      expect(t.editor.element.value).toBe("");
      expect(t.editor.lease()?.entity).toBe(t.e);
      const acts = ["under", "after", "ring", "highlight", "strike", "fold"];
      expect(dim()).toEqual(acts);
      // the keys have nothing to write on
      t.type("x");
      t.key("Enter");
      t.step();
      expect(t.editor.element.value).toBe("");
      expect(t.props()["map"]).toBe(before);
      // a press on the bar takes the field, and an option changes the map: still nothing is selected
      t.editor.release();
      expect(dim()).toEqual(acts);
      // biome-ignore lint/correctness/useHookAtTopLevel: ICE's op, not a hook
      t.ce.ops.useHeldTool("ring");
      // biome-ignore lint/correctness/useHookAtTopLevel: ICE's op, not a hook
      t.ce.ops.useHeldTool("leaves", { id: "list" });
      t.step();
      expect(t.props()["leaves"]).toBe("list");
      expect(t.props()["map"]).toBe(before);
      expect(t.local.editor.look()?.lead).toBe(0);
      // an arrow selects the idea last selected, and the acts are back
      t.key("ArrowRight");
      expect(t.editor.element.value).toBe("plan");
      expect(dim()).toEqual([]);
    } finally {
      t.dispose();
    }
  });

  it("a pinch over it brings the MAP closer, and ICE's own adapter on the same element never hears of it", () => {
    const t = mapDesk();
    const told: string[] = [];
    const canvas = document.createElement("canvas");
    t.container.append(canvas);
    const detach = attachPointerAdapter(
      { container: t.container } as never,
      { enqueue: (ev: { kind: string }) => told.push(ev.kind) } as never,
    );
    // happy-dom's WheelEvent carries no modifier keys: a pinch is a wheel with ctrlKey, so they are said here
    const wheel = (held: { readonly ctrlKey?: boolean; readonly metaKey?: boolean }) => {
      const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -40 });
      for (const key of ["ctrlKey", "metaKey"] as const)
        Object.defineProperty(ev, key, { value: held[key] === true });
      canvas.dispatchEvent(ev);
      return ev;
    };
    try {
      t.step();
      // on the desk a pinch is the desk's
      wheel({ ctrlKey: true });
      expect(told).toEqual(["wheel"]);
      t.pickUp();
      t.step();
      const was = t.view();
      const place = t.place();
      expect(wheel({ ctrlKey: true }).defaultPrevented).toBe(true);
      wheel({ metaKey: true });
      expect(told).toEqual(["wheel"]);
      expect(t.view().k).toBeGreaterThan(was.k);
      expect(t.place()).toEqual(place);
      // a plain wheel is the desk's to tell: it goes on
      wheel({});
      expect(told).toEqual(["wheel", "wheel"]);
    } finally {
      detach();
      t.dispose();
    }
  });
});

describe("a map worked through the desk's one editor", () => {
  it("in a hand it holds the field; an idea made and written lands as ONE transaction, and one undo takes it back", () => {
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
      t.type("a third idea, as long as an idea may well be");
      t.record();
      // nothing is written yet: the words are a draft
      expect(t.props()["map"]).toBe(before.map);
      expect(t.ce.docs.undo()).toBe(false);
      // Enter: done — the words land, the sheet as it was
      t.key("Enter");
      t.step();
      expect(t.says()).toContain("a third idea, as long as an idea may well be");
      expect(t.says().length).toBe(before.says.length + 1);
      expect(t.place()).toEqual(before.place);
      expect(t.undo()).toBe(true);
      expect(t.says()).toEqual(before.says);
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
});

describe("a map made into a card (CF-D8 (c), 2026-12-16)", () => {
  it("is dealt drawn by its kind, on its own paper, from the map as the board holds it", async () => {
    const t = mapDesk();
    const store = new CardStore(() => 5_000);
    // a desk asks each kind for its look as it mounts: the host's pens reach the card by it
    plugin.keepMapLook(plugin.mapLook(productPalette.light as plugin.MindMapPalette));
    try {
      t.ce.ops.setSelection([t.e]);
      const box = { x0: 100, y0: 60, x1: 700, y1: 460 };
      const anchor = { box, count: 1, view: { width: 1180, height: 780 } };
      const desk = {
        engine: t.ce,
        handle: {
          selection: { anchor: () => anchor, subscribe: () => () => undefined },
          capture: async () => ({ width: 600, height: 400, close: () => undefined }),
        },
        generation: 1,
        mount: 0,
        theme: "light",
      } as unknown as MountedDesk;
      const began = copySelection(desk, "bar", {
        store,
        encode: async () => new Uint8Array(new ArrayBuffer(8)),
        host: { clipboard: { writeImage: async () => undefined } } as never,
        hand: async () => handMetricsOf(atlas as never),
      });
      expect(began).toBe(true);
      await expect.poll(() => store.snapshot().cards.length).toBe(1);
      const object = store.snapshot().cards[0]?.object;
      expect(object).toMatchObject({ kind: MIND_MAP_TYPE, stock: "ivory", tools: 6 });
      if (object?.preview.as !== "drawn") throw new Error("the card is not drawn");
      const { marks, bloom } = object.preview.drawing;
      const said = marks.flatMap((mark) => (mark.as === "words" ? [mark.text] : []));
      expect(said).toEqual(["plan", "first", "read", "ask", "second", "build", "test"]);
      expect(bloom?.hues).toHaveLength(2);
    } finally {
      t.dispose();
    }
  });
});
