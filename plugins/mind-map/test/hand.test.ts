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
import { MAP_SIZE, MIND_MAP_PART } from "../src/ids";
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
  };
  // the map on its sheet, at the desk's origin
  const rect = { cx: 0, cy: 0, w: MAP_SIZE.w, h: MAP_SIZE.h };
  let held: ReturnType<KindDriverHost["hand"]>;
  const geometry = () =>
    resolveSheet(
      rect,
      { lift: 0, fade: 1 },
      lampOf(DEFAULT_GRID.mat.plane),
      writing.viewOf(E, props, rect, held === undefined ? undefined : 1),
      held !== undefined,
    );
  const redraw = () => {
    geometry();
    writing.draw(E, props, rect, LOOK);
  };
  redraw();

  const win = listeners();
  const container = {
    ...listeners(),
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    contains: () => true,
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
  /** What the browser says of a pointer at a point of the sheet (the hand reads it at 2, about (400, 300)). */
  const pointer = (type: string, x: number, y: number, more: Record<string, unknown> = {}) => {
    const ev = {
      type,
      clientX: 400 + x * 2,
      clientY: 300 + y * 2,
      button: 0,
      pointerId: 1,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      ctrlKey: false,
      target: container,
      kept: false,
      stopped: false,
      preventDefault() {
        ev.kept = true;
      },
      stopPropagation() {
        ev.stopped = true;
      },
      ...more,
    };
    for (const on of [container.on, win.on]) for (const fn of on.get(type) ?? []) fn(ev);
    return ev;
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
    pointer,
    key,
    view: () => writing.viewOf(E, props, rect, held === undefined ? undefined : 1),
    lease: () => lent,
    hold(e: Entity | undefined) {
      held =
        e === undefined
          ? undefined
          : { entity: e, landing: false, frame: { cx: 400, cy: 300, s: 2 } };
    },
  };
}

/** A map in the hand: picked up, the field lent to it, its ideas drawn. */
function opened() {
  const d = desk();
  d.hand.join(d.dom);
  d.hold(E);
  d.hand.follow(0);
  d.redraw();
  const lease = d.lease() as EditorLease;
  return { ...d, lease };
}

describe("the map's hand", () => {
  it("takes nothing on the desk: no tap, no key, no press, no wheel; and lets go of all it took", () => {
    const d = desk();
    const part = d.hand.join(d.dom);
    expect(part.part).toBe(MIND_MAP_PART);
    expect(part.tap).toBeUndefined();
    d.hand.follow(0);
    expect(d.hand.idle?.()).toBe(true);
    const was = d.view();
    expect(d.pointer("pointerdown", 0, 0).kept).toBe(false);
    expect(d.pointer("wheel", 0, 0, { ctrlKey: true, deltaY: -40, deltaMode: 0 }).stopped).toBe(
      false,
    );
    expect(d.view()).toEqual(was);
    expect(d.lease()).toBeUndefined();
    expect(d.writing.editor.look()).toBeUndefined();
    d.hand.dispose?.();
    expect([d.container.count(), d.win.count()]).toEqual([0, 0]);
  });

  it("a map picked up holds the field, its centre selected, and lets it go when it is put down", () => {
    const d = opened();
    expect(d.lease.entity).toBe(E);
    expect(d.element.value).toBe("water");
    expect([d.element.selectionStart, d.element.selectionEnd]).toEqual([0, 5]);
    expect(d.hand.idle?.()).toBe(true);
    expect(d.hand.stats().leases).toBe(1);
    // a blur ended the lease (a press on the bar): it is lent again at the next step, with what was selected
    d.writing.editor.choose([2, 4], 2);
    d.editor.release();
    expect(d.writing.editor.look()).toBeUndefined();
    expect(d.hand.idle?.()).toBe(false);
    d.hand.follow(16);
    expect(d.editor.lease()?.entity).toBe(E);
    expect(d.writing.editor.look()?.lead).toBe(2);
    expect([...(d.writing.editor.look()?.picked ?? [])]).toEqual([2, 4]);
    // put down
    d.hold(undefined);
    d.hand.follow(32);
    expect(d.editor.lease()).toBeUndefined();
    expect(d.writing.editor.look()).toBeUndefined();
    expect(d.hand.idle?.()).toBe(true);
    // opened again: from its centre
    d.hold(E);
    d.hand.follow(48);
    expect(d.writing.editor.look()?.lead).toBe(1);
  });

  it("the lease's keys and typing are the map's: Tab makes an idea, the letters are its words, Esc puts it back", () => {
    const d = opened();
    const { lease } = d;
    d.writing.editor.select(4);
    expect(d.element.value).toBe("boat");
    expect(lease.keydown(d.key("Tab"))).toBe(true);
    expect(d.writing.editor.look()?.writing).toBe(true);
    expect(d.element.value).toBe("");
    // a key that writes is the field's: the lease is told its value
    expect(lease.keydown(d.key("s"))).toBe(false);
    d.element.value = "sail";
    d.element.selectionStart = 4;
    lease.input("sail");
    expect(d.writing.editor.open()).toBe(true);
    // a space in the words is the field's too
    expect(lease.keydown(d.key(" "))).toBe(false);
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
    expect(d.editor.lease()).toBeUndefined();
    expect(d.writing.editor.look()).toBeUndefined();
  });

  it("the field emptied with an idea selected takes the idea away (a cut's delete), never writes it empty", () => {
    const d = opened();
    d.writing.editor.select(4);
    const copied = d.lease.lift?.(0, 4);
    expect(copied?.text).toBe("- boat");
    expect(copied?.html).toContain("<li>boat</li>");
    d.lease.input("");
    // with no document the taking away cannot land: the idea stays, and it was not written empty
    expect(d.writing.editor.look()?.writing).toBe(false);
    expect(d.writing.view.committed(E)?.ideas.get(4)?.ink.text).toBe("boat");
  });

  it("a pinch, or the wheel with ⌘, brings the map closer about the pointer and goes no further: the sheet stays as large as it was", () => {
    const d = opened();
    const was = d.view();
    const under = d.writing.toMap(E, 100, -40) ?? [0, 0];
    const ev = d.pointer("wheel", 100, -40, { ctrlKey: true, deltaY: -30, deltaMode: 0 });
    expect([ev.kept, ev.stopped]).toEqual([true, true]);
    const now = d.view();
    expect(now.k).toBeGreaterThan(was.k);
    const still = d.writing.toMap(E, 100, -40) ?? [1e9, 1e9];
    expect(still[0]).toBeCloseTo(under[0], 6);
    expect(still[1]).toBeCloseTo(under[1], 6);
    // a plain wheel is told by the desk itself: it is let through here
    expect(d.pointer("wheel", 0, 0, { deltaY: 30, deltaMode: 0 }).stopped).toBe(false);
    expect(d.view()).toEqual(now);
  });

  it("the middle button, or Space held, slides the map with the pointer; Space let go with no drag folds", () => {
    const d = opened();
    const was = d.view();
    d.pointer("pointerdown", 0, 0, { button: 1 });
    d.pointer("pointermove", 30, 10, { button: -1 });
    expect(d.writing.carried()).toBe(true);
    d.pointer("pointerup", 30, 10, { button: 1 });
    expect(d.writing.carried()).toBe(false);
    const slid = d.view();
    expect(slid.x).toBeCloseTo(was.x - 30 / was.k, 6);
    expect(slid.y).toBeCloseTo(was.y - 10 / was.k, 6);
    d.pointer("pointermove", 90, 10, { button: -1 });
    expect(d.view()).toEqual(slid);
    // Space held with a drag: the map slides, and nothing folds
    const folds: string[] = [];
    const press = d.writing.editor.key.bind(d.writing.editor);
    d.writing.editor.key = (k) => {
      folds.push(k.key);
      return press(k);
    };
    const up = () => {
      for (const fn of d.win.on.get("keyup") ?? []) fn({ key: " " });
    };
    expect(d.lease.keydown(d.key(" "))).toBe(true);
    d.pointer("pointerdown", 0, 0);
    d.pointer("pointermove", -20, 0);
    d.pointer("pointerup", -20, 0);
    up();
    expect(d.view().x).toBeCloseTo(slid.x + 20 / was.k, 6);
    expect(folds).toEqual([]);
    // and with none: the map's own key
    expect(d.lease.keydown(d.key(" "))).toBe(true);
    up();
    expect(folds).toEqual([" "]);
  });
});
