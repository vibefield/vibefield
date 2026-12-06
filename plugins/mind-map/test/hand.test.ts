// THE HAND, joined as the desk joins it — with stand-ins for the desk: a field that is lent and let go, a container
// that keeps its listeners, a world with no document (so nothing can be written: what is witnessed here is the lease —
// who holds the field, what its keys and its typing do, and that the hand lets go of everything it took).
import { readFileSync } from "node:fs";
import {
  DEFAULT_GRID,
  type DeskEditor,
  type EditorLease,
  type Entity,
  HAND_FACES,
  handFacesOf,
  type KindDriverHost,
  type KindHost,
  type KindPass,
  lampOf,
  NO_DOCS,
  type ObjectDomHost,
  readHandAtlas,
  type ServiceKey,
  type World,
} from "@vibefield/plugin-sdk/desk";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { mapHand } from "../src/hand";
import { MAP_ANCHOR, MAP_SIZE, MIND_MAP_PART } from "../src/ids";
import { resolveSheet } from "../src/kind";
import { encodeMap, fromOutline } from "../src/model";
import type { MapRoom } from "../src/pass";
import { type MindMapPalette, mapLook } from "../src/theme";
import { createMapWriting } from "../src/writing";

const HAND = new URL("../../../packages/field-app/src/field/desk/assets/hand/", import.meta.url);
const atlas = readHandAtlas(
  JSON.parse(readFileSync(new URL("caveat-500.hand.json", HAND), "utf8")),
  new Uint8Array(readFileSync(new URL("caveat-500.hand.bin", HAND))),
);
if ("error" in atlas) throw new Error(atlas.error);
const LOOK = mapLook(productPalette.light as MindMapPalette);
const E = 5 as Entity;

type Listener = (ev: unknown) => void;
const listeners = () => {
  const on = new Map<string, Set<Listener>>();
  return {
    on,
    addEventListener(type: string, fn: Listener) {
      let set = on.get(type);
      if (set === undefined) {
        set = new Set();
        on.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: Listener) {
      on.get(type)?.delete(fn);
    },
    count: () => [...on.values()].reduce((n, s) => n + s.size, 0),
  };
};

function desk() {
  const room: MapRoom = {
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
  const faces = handFacesOf({ caveat: atlas as never });
  const host: KindHost = {
    pass: () => ({ room: () => room }) as unknown as KindPass,
    use: <T>(key: ServiceKey<T>): T | undefined =>
      key.name === HAND_FACES.name ? (faces as unknown as T) : undefined,
    remake() {},
    wake() {},
    redraw() {},
  };
  const writing = createMapWriting(host);
  const props = {
    map: encodeMap(fromOutline("water\n  blue\n    sky\n  boat", 7)),
    seed: 7,
    shape: "web",
    ax: MAP_ANCHOR.x,
    ay: MAP_ANCHOR.y,
  };
  // the map at its own sheet's size, at the desk's origin
  writing.sheetOf(E, props, MAP_SIZE);
  const fit = writing.misfits().get(E);
  if (fit === undefined) throw new Error("no size owed");
  const sized = { ...props, ax: fit.ax, ay: fit.ay };
  const rect = { cx: 0, cy: 0, w: fit.w, h: fit.h };
  const redraw = () => writing.draw(E, sized, rect, LOOK);
  redraw();
  const geometry = () => {
    const at = writing.sheetOf(E, sized, rect);
    return resolveSheet(
      rect,
      { lift: 0, fade: 1 },
      lampOf(DEFAULT_GRID.mat.plane),
      at.sheet,
      at.anchor,
      false,
    );
  };

  const win = listeners();
  const container = {
    ...listeners(),
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    ownerDocument: { defaultView: win },
  };
  const element = {
    value: "",
    selectionStart: 0,
    selectionEnd: 0,
    setSelectionRange(a: number, b: number) {
      element.selectionStart = a;
      element.selectionEnd = b;
    },
    ownerDocument: { execCommand: () => true },
  };
  let lent: EditorLease | undefined;
  const editor = {
    element,
    lend(lease: EditorLease) {
      if (lent !== undefined && lent !== lease) lent.ended();
      lent = lease;
      const v = lease.value();
      if (v !== null) element.value = v;
    },
    release(lease?: EditorLease) {
      if (lent === undefined || (lease !== undefined && lease !== lent)) return;
      const was = lent;
      lent = undefined;
      was.ended();
    },
    lease: () => lent,
  } as unknown as DeskEditor;
  const world = {
    isAlive: () => true,
    get: () => undefined,
    getResource: () => ({ x: -400, y: -300, zoom: 1 }),
  } as unknown as World;
  let held: ReturnType<KindDriverHost["hand"]>;
  const h: KindDriverHost = {
    world,
    docs: NO_DOCS,
    local: writing,
    look: () => LOOK,
    isKind: (e) => e === E,
    kind: () => undefined,
    provides: () => undefined,
    geometryOf: () => geometry(),
    heldToWorld: () => undefined,
    hand: () => held,
    refused() {},
    wake() {},
  };
  const hand = mapHand(h);
  const dom = {
    container,
    world,
    docs: NO_DOCS,
    use: () => undefined,
    editor,
    object: {},
    driver: hand,
    look: () => LOOK,
    geometryOf: h.geometryOf,
    hand: h.hand,
    heldToWorld: h.heldToWorld,
    wake() {},
  } as unknown as ObjectDomHost;
  /** A world point on an idea's words. */
  const on = (id: number): { wx: number; wy: number } => {
    const b = writing.view.boxOf(E, id);
    const G = geometry();
    if (b === undefined) throw new Error("not shown");
    return { wx: G.origin[0] + (b.x0 + b.x1) / 2, wy: G.origin[1] + (b.y0 + b.y1) / 2 };
  };
  const key = (k: string, more: Partial<KeyboardEvent> = {}) =>
    ({
      key: k,
      code: "",
      shiftKey: false,
      altKey: false,
      metaKey: false,
      ctrlKey: false,
      isComposing: false,
      keyCode: 0,
      ...more,
    }) as KeyboardEvent;
  return {
    writing,
    hand,
    dom,
    container,
    win,
    element,
    editor,
    redraw,
    on,
    key,
    lease: () => lent,
    hold(e: Entity | undefined) {
      held =
        e === undefined
          ? undefined
          : { entity: e, landing: false, frame: { cx: 400, cy: 300, s: 1 } };
    },
  };
}

describe("the map's hand", () => {
  it("joins the desk and takes nothing until a map is tapped or picked up; it lets go of all it took", () => {
    const d = desk();
    const part = d.hand.join(d.dom);
    expect(part.part).toBe(MIND_MAP_PART);
    expect(d.container.count()).toBe(3);
    expect(d.win.count()).toBe(2);
    d.hand.follow(0);
    expect(d.hand.idle?.()).toBe(true);
    expect(d.lease()).toBeUndefined();
    d.hand.dispose?.();
    expect([d.container.count(), d.win.count()]).toEqual([0, 0]);
  });

  it("a tap on an idea's words lends the field to the map: the idea is selected, its words in the field", async () => {
    const d = desk();
    const part = d.hand.join(d.dom);
    const at = d.on(2);
    const taken = part.tap?.({ ...at, found: true, hit: E });
    expect(taken?.lease.part).toBe(MIND_MAP_PART);
    expect(taken?.lease.entity).toBe(E);
    // the desk lends it
    d.editor.lend(taken?.lease as EditorLease);
    await Promise.resolve();
    expect(d.element.value).toBe("blue");
    expect([d.element.selectionStart, d.element.selectionEnd]).toEqual([0, 4]);
    expect(d.writing.editor.look()).toMatchObject({ e: E, lead: 2, writing: false });
    // a tap on the bare paper, or on another kind's object, is not the map's
    expect(part.tap?.({ wx: at.wx + 4000, wy: at.wy, found: true, hit: E })).toBeUndefined();
    expect(part.tap?.({ ...at, found: true, hit: 9 as Entity })).toBeUndefined();
    expect(part.tap?.({ ...at, found: false, hit: undefined })).toBeUndefined();
  });

  it("the lease's keys and typing are the map's: Tab makes an idea, the letters are its words, Esc puts it back", () => {
    const d = desk();
    const part = d.hand.join(d.dom);
    const taken = part.tap?.({ ...d.on(4), found: true, hit: E });
    const lease = taken?.lease as EditorLease;
    d.editor.lend(lease);
    expect(lease.keydown(d.key("Tab"))).toBe(true);
    expect(d.writing.editor.look()?.writing).toBe(true);
    expect(d.element.value).toBe("");
    // a key that writes is the field's: the lease is told its value
    expect(lease.keydown(d.key("s"))).toBe(false);
    d.element.value = "sail";
    d.element.selectionStart = 4;
    lease.input("sail");
    expect(d.writing.editor.open()).toBe(true);
    // an input method composing keeps its keys
    expect(lease.keydown(d.key("Enter", { isComposing: true }))).toBe(false);
    // the field stands over the idea written, once the desk has drawn it (an input method opens by its words)
    expect(lease.place()).toBeNull();
    d.redraw();
    expect(lease.place()).toMatchObject({ fontPx: expect.any(Number) });
    // with no document nothing lands: the words wait in the draft
    lease.idle();
    expect(d.writing.editor.open()).toBe(true);
    expect(lease.keydown(d.key("Escape"))).toBe(true);
    expect(d.writing.editor.look()).toMatchObject({ lead: 4, writing: false });
    expect(d.element.value).toBe("boat");
    // Esc on an idea selected leaves the map: the field is let go
    expect(lease.keydown(d.key("Escape"))).toBe(true);
    expect(d.lease()).toBeUndefined();
    expect(d.writing.editor.look()).toBeUndefined();
  });

  it("a map picked up holds the field, and lets it go when it is put down", () => {
    const d = desk();
    d.hand.join(d.dom);
    d.hold(E);
    d.hand.follow(0);
    expect(d.lease()?.entity).toBe(E);
    expect(d.element.value).toBe("water");
    expect(d.hand.idle?.()).toBe(true);
    expect(d.hand.stats().leases).toBe(1);
    // a blur ended the lease: it is lent again at the next step
    d.editor.release();
    expect(d.writing.editor.look()).toBeUndefined();
    expect(d.hand.idle?.()).toBe(false);
    d.hand.follow(16);
    expect(d.lease()?.entity).toBe(E);
    // put down
    d.hold(undefined);
    d.hand.follow(32);
    expect(d.lease()).toBeUndefined();
    expect(d.writing.editor.look()).toBeUndefined();
    expect(d.hand.idle?.()).toBe(true);
  });

  it("the field emptied with an idea selected takes the idea away (a cut's delete), never writes it empty", () => {
    const d = desk();
    const part = d.hand.join(d.dom);
    const lease = part.tap?.({ ...d.on(4), found: true, hit: E })?.lease as EditorLease;
    d.editor.lend(lease);
    const copied = lease.lift?.(0, 4);
    expect(copied?.text).toBe("- boat");
    expect(copied?.html).toContain("<li>boat</li>");
    lease.input("");
    // with no document the taking away cannot land: the idea stays, and it was not written empty
    expect(d.writing.editor.look()?.writing).toBe(false);
    expect(d.writing.view.committed(E)?.ideas.get(4)?.ink.text).toBe("boat");
  });
});
