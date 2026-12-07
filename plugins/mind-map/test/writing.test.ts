// THE WRITING, witnessed with no GPU: a desk state over a room that records what is written through it — the runs,
// the parts, the bitmaps — and services a test lends: the desk's hand (the face the product ships), a text raster, both
// or neither.
import { readFileSync } from "node:fs";
import {
  type Entity,
  HAND_FACES,
  type HandAtlas,
  type HandFaces,
  handFacesOf,
  type KindHost,
  type KindPass,
  readHandAtlas,
  type ServiceKey,
  TEXT_RASTER,
  type TextRaster,
} from "@vibefield/plugin-sdk/desk";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import type { EditorPorts } from "../src/editor";
import { MAP_ANCHOR, MAP_SIZE } from "../src/ids";
import {
  addIdea,
  cloneMap,
  encodeMap,
  fromOutline,
  type MindMap,
  seeder,
  setOwnText,
} from "../src/model";
import type { MapRoom } from "../src/pass";
import { PART, PART_FLOATS } from "../src/record";
import { type MindMapPalette, mapLook } from "../src/theme";
import { createMapWriting, type Fit } from "../src/writing";
import { MONO, WATER } from "./fixtures";

const HAND = new URL("../../../packages/field-app/src/field/desk/assets/hand/", import.meta.url);
const read = readHandAtlas(
  JSON.parse(readFileSync(new URL("caveat-500.hand.json", HAND), "utf8")),
  new Uint8Array(readFileSync(new URL("caveat-500.hand.bin", HAND))),
);
if ("error" in read) throw new Error(read.error);
const ATLAS: HandAtlas = read;
const LOOK = mapLook(productPalette.light as MindMapPalette);
const E = 3 as Entity;

/** A text raster that draws nothing and measures as the fixtures' face does. */
const RASTER: TextRaster = {
  metrics: () => MONO,
  version: () => 1,
  raster: (_layout, _face, box, band) => {
    const w = Math.max(1, Math.ceil(box.w * band));
    const h = Math.max(1, Math.ceil(box.h * band));
    return { bytes: new Uint8Array(w * h), w, h };
  },
};

function desk(lend: { hand?: boolean; raster?: boolean; late?: boolean }) {
  const runs = new Map<string | number, number>();
  const parts = new Map<string | number, { data: Float32Array; count: number }>();
  const rasters = new Map<string | number, { w: number; h: number }>();
  const remade: Entity[] = [];
  let next = 100;
  const room: MapRoom = {
    parts(key, data, count) {
      parts.set(key, { data: data.slice(0, count * PART_FLOATS), count });
      return true;
    },
    freeParts: (key) => {
      parts.delete(key);
    },
    write(key, run) {
      const base = runs.get(key) ?? next;
      if (!runs.has(key)) next += run.length;
      runs.set(key, base);
      return base;
    },
    free: (key) => {
      runs.delete(key);
    },
    wash: () => true,
    face() {},
    at() {},
    stats: () => ({
      runs: runs.size,
      given: 0,
      used: 0,
      capacity: 0,
      grown: 0,
      writes: 0,
      bytes: 0,
    }),
    raster(key, bitmap) {
      rasters.set(key, { w: bitmap.w, h: bitmap.h });
      return { x: 0, y: 0, w: bitmap.w, h: bitmap.h };
    },
    freeRaster: (key) => {
      rasters.delete(key);
    },
    rasterVersion: () => 0,
    rasterFull: () => false,
  };
  // `late`: the product's order — the faces are lent from the start and LAND later (the first ask starts the load)
  let landed = lend.late !== true;
  let inked = lend.late !== true;
  let version = 0;
  let textVersion = 0;
  let asked = 0;
  let woken = 0;
  const told: (() => void)[] = [];
  const held = handFacesOf({ caveat: ATLAS });
  const faces: HandFaces =
    lend.late !== true
      ? held
      : {
          face: (name) => {
            asked += 1;
            return landed ? held.face(name) : undefined;
          },
          loading: () => !landed,
          version: () => version,
          onVersion: (fn) => {
            told.push(fn);
            return () => {};
          },
        };
  const raster: TextRaster =
    lend.late !== true
      ? RASTER
      : {
          ...RASTER,
          metrics: () => (inked ? MONO : undefined),
          version: () => textVersion,
          onVersion: (fn) => {
            told.push(fn);
            return () => {};
          },
        };
  /** The hand's face lands, the text raster's, or both. */
  const land = (which: "hand" | "raster" | "both" = "both"): void => {
    if (which !== "raster") {
      landed = true;
      version += 1;
    }
    if (which !== "hand") {
      inked = true;
      textVersion += 1;
    }
    for (const fn of told) fn();
  };
  const host: KindHost = {
    pass: () => ({ room: () => room }) as unknown as KindPass,
    use: <T>(key: ServiceKey<T>): T | undefined => {
      if (key.name === HAND_FACES.name && lend.hand === true) return faces as unknown as T;
      if (key.name === TEXT_RASTER.name && lend.raster === true) return raster as unknown as T;
      return undefined;
    },
    remake: (e) => {
      remade.push(e);
    },
    wake() {
      woken += 1;
    },
    redraw() {},
  };
  const writing = createMapWriting(host);
  const kinds = (key: string | number = E): number[] => {
    const p = parts.get(key);
    if (p === undefined) return [];
    return Array.from({ length: p.count }, (_, i) => p.data[i * PART_FLOATS + 16] as number);
  };
  const count = (kind: number): number => kinds().filter((k) => k === kind).length;
  return {
    writing,
    runs,
    parts,
    rasters,
    remade,
    kinds,
    count,
    land,
    asked: () => asked,
    woken: () => woken,
  };
}

const propsOf = (map: MindMap, more: Record<string, unknown> = {}) => ({
  map: encodeMap(map),
  seed: 7,
  shape: "tree",
  colour: "branch",
  leaves: "list",
  pen: "ball",
  ax: MAP_ANCHOR.x,
  ay: MAP_ANCHOR.y,
  ...more,
});
const fitted = (fit: Fit) => ({ rect: { w: fit.w, h: fit.h }, anchor: { ax: fit.ax, ay: fit.ay } });

describe("the map's writing on a desk that lends its hand", () => {
  it("lays the map, writes a run an idea and its parts — and nothing again while nothing moves", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    const props = propsOf(map);
    d.writing.tick?.(1000);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    expect(d.runs.size).toBe(42);
    expect(d.count(PART.paper)).toBe(1);
    expect(d.count(PART.words)).toBe(42);
    expect(d.count(PART.ring)).toBe(6);
    expect(d.count(PART.piece)).toBeGreaterThan(8);
    expect(d.count(PART.tick)).toBe(0);
    expect(d.kinds()[0]).toBe(PART.paper);
    const before = d.writing.stats();
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    expect(d.writing.stats()).toEqual(before);
    // as a web: a line to each idea with ideas of its own and one to each list of leaves, no curves
    d.writing.draw(E, { ...props, shape: "web" }, MAP_SIZE, LOOK);
    expect(d.count(PART.tick)).toBe(15);
    expect(d.count(PART.piece)).toBe(0);
    // one ink for every branch is a matter of the parts alone: no run is built again, and nothing is laid again
    const web = d.writing.stats();
    d.writing.draw(E, { ...props, shape: "web", colour: "ink" }, MAP_SIZE, LOOK);
    expect([d.writing.stats().runs, d.writing.stats().layouts]).toEqual([web.runs, web.layouts]);
    expect(d.writing.stats().parts).toBe(web.parts + 1);
  });

  it("waits blank while its faces load, and is laid and written when they land (the product's order)", () => {
    for (const lend of [{ hand: true }, { raster: true }, { hand: true, raster: true }]) {
      const d = desk({ ...lend, late: true });
      const props = propsOf(fromOutline(WATER, 7));
      // the first frame: ticked, then recorded — nothing can be laid, the paper alone, and no size is owed yet
      expect(d.writing.tick?.(0)).toBe(false);
      d.writing.draw(E, props, MAP_SIZE, LOOK);
      expect(d.parts.has(E)).toBe(false);
      expect(d.writing.misfits().size).toBe(0);
      if (lend.hand === true) expect(d.asked()).toBeGreaterThan(0); // the first ask starts the load
      // at rest it is due never
      expect(d.writing.due?.(16)).toBe(Number.POSITIVE_INFINITY);
      expect(d.writing.tick?.(16)).toBe(false);
      // the faces land between frames: the desk is woken, the kind is due now, and its tick asks every record again
      const before = d.woken();
      d.land();
      expect(d.woken()).toBeGreaterThan(before);
      expect(d.writing.due?.(500)).toBeLessThanOrEqual(500);
      expect(d.writing.tick?.(500)).toBe(true);
      d.writing.draw(E, props, MAP_SIZE, LOOK);
      expect(d.count(PART.paper)).toBe(1);
      expect(d.count(PART.words) + d.count(PART.raster)).toBe(42);
      expect(d.writing.misfits().get(E)?.w).toBeGreaterThan(600);
    }
  });

  it("never writes by the raster while the hand's face is on its way: it waits, then the pen writes it once", () => {
    const d = desk({ hand: true, raster: true, late: true });
    const props = propsOf(fromOutline(WATER, 7));
    d.writing.tick?.(0);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    // the raster's face lands first: the hand's is still loading, so the sheet still waits
    d.land("raster");
    expect(d.writing.tick?.(100)).toBe(true);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    expect(d.parts.has(E)).toBe(false);
    expect(d.rasters.size).toBe(0);
    // the hand's lands: every idea by the pen, shown at once (a first sight, not an arrival)
    d.land("hand");
    expect(d.writing.tick?.(200)).toBe(true);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    expect([d.count(PART.words), d.count(PART.raster), d.rasters.size]).toEqual([42, 0, 0]);
    expect(d.runs.size).toBe(42);
    // nothing is being written: the pen's time has nowhere to go
    expect(d.writing.due?.(260)).toBe(Number.POSITIVE_INFINITY);
  });

  it("a map in a rect that is not its sheet's is drawn smaller inside it, and its sheet's size is owed", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    const props = propsOf(map);
    const small = d.writing.sheetOf(E, props, MAP_SIZE);
    expect(small.scale).toBeLessThan(0.5);
    const fit = d.writing.misfits().get(E);
    if (fit === undefined) throw new Error("no size owed");
    expect(fit.w).toBeGreaterThan(600);
    // the drawn sheet lies inside the rect: left, right, top and bottom of the centre's word
    expect(-small.sheet.x * small.scale).toBeLessThanOrEqual(MAP_ANCHOR.x + 1e-6);
    expect((small.sheet.x + small.sheet.w) * small.scale).toBeLessThanOrEqual(
      MAP_SIZE.w - MAP_ANCHOR.x + 1e-6,
    );
    expect(-small.sheet.y * small.scale).toBeLessThanOrEqual(MAP_ANCHOR.y + 1e-6);
    expect((small.sheet.y + small.sheet.h) * small.scale).toBeLessThanOrEqual(
      MAP_SIZE.h - MAP_ANCHOR.y + 1e-6,
    );
    // written at its sheet's size, it is drawn at its own, and nothing is owed
    const at = fitted(fit);
    const whole = d.writing.sheetOf(E, { ...props, ...at.anchor }, at.rect);
    expect(whole.scale).toBe(1);
    expect(d.writing.misfits().size).toBe(0);
    expect(d.writing.fitOf(E, map)).toEqual(fit);
    // a blank map needs nothing written
    const blank = desk({ hand: true });
    blank.writing.sheetOf(E, propsOf(fromOutline("", 7), { map: "" }), MAP_SIZE);
    expect(blank.writing.misfits().size).toBe(0);
  });

  it("draws the session on it: brackets round the idea selected, a caret in the idea written, the box", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    const props = propsOf(map);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    const ports: EditorPorts = {
      commit: () => true,
      undo: () => false,
      redo: () => false,
      field() {},
      fresh: seeder(3),
      ended() {},
    };
    d.writing.editor.attach(ports);
    expect(d.writing.editor.begin(E)).toBe(true);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    expect([d.count(PART.brackets), d.count(PART.caret)]).toEqual([1, 0]);
    d.writing.editor.write(map.root, 2);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    expect([d.count(PART.brackets), d.count(PART.caret)]).toEqual([0, 1]);
    // typing: the idea written alone has its run built again
    const runs = d.writing.stats().runs;
    d.writing.editor.input("waters", 6);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    expect(d.writing.stats().runs).toBe(runs + 1);
    expect(d.remade).toContain(E);
  });

  it("says the sheet as it is drawn: the rect at rest, inside it while a size is owed, past it while an idea is written", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    const props = propsOf(map);
    // in a rect too small for it: drawn smaller, inside the rect
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    const small = d.writing.drawnBox(E);
    if (small === undefined) throw new Error("nothing drawn");
    expect(small.x0).toBeGreaterThanOrEqual(-MAP_SIZE.w / 2 - 1e-6);
    expect(small.x1).toBeLessThanOrEqual(MAP_SIZE.w / 2 + 1e-6);
    expect(small.y0).toBeGreaterThanOrEqual(-MAP_SIZE.h / 2 - 1e-6);
    expect(small.y1).toBeLessThanOrEqual(MAP_SIZE.h / 2 + 1e-6);
    // at its sheet's size: the rect itself
    const fit = d.writing.misfits().get(E);
    if (fit === undefined) throw new Error("no size owed");
    const at = fitted(fit);
    const sized = { ...props, ...at.anchor };
    d.writing.draw(E, sized, at.rect, LOOK);
    expect(d.writing.drawnBox(E)).toEqual({
      x0: -fit.w / 2,
      y0: -fit.h / 2,
      x1: fit.w / 2,
      y1: fit.h / 2,
    });
    // an idea written at the end of a branch: the paper grows under the pen, past the rect, until its size lands
    d.writing.editor.attach({
      commit: () => true,
      undo: () => false,
      redo: () => false,
      field() {},
      fresh: seeder(3),
      ended() {},
    });
    expect(d.writing.editor.begin(E)).toBe(true);
    d.writing.editor.select(6);
    expect(d.writing.editor.addUnder()).toBe(true);
    d.writing.editor.input("a long idea that reaches past the paper's edge", 46);
    d.writing.draw(E, sized, at.rect, LOOK);
    const grown = d.writing.drawnBox(E);
    if (grown === undefined) throw new Error("nothing drawn");
    expect(grown.x1 - grown.x0).toBeGreaterThanOrEqual(fit.w);
    expect((grown.x1 - grown.x0) * (grown.y1 - grown.y0)).toBeGreaterThan(fit.w * fit.h);
    expect(grown.x0).toBeLessThanOrEqual(-fit.w / 2);
    expect(grown.x1).toBeGreaterThanOrEqual(fit.w / 2);
  });

  it("ideas added glide the others to their new places", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    const ids = [...map.ideas.keys()];
    const boxes = () => ids.map((id) => d.writing.view.boxOf(E, id));
    d.writing.tick?.(1000);
    d.writing.draw(E, propsOf(map), MAP_SIZE, LOOK);
    const was = boxes();
    // a long list written under tides (idea 17): every idea already there is the same idea, some of them somewhere else
    const more = cloneMap(map);
    for (let n = 0; n < 16; n += 1) setOwnText(addIdea(more, 17, 11 + n), `shore ${n}`);
    d.writing.draw(E, propsOf(more), MAP_SIZE, LOOK);
    // at the glide's start each is where it was; when it ends, where the layout puts it
    expect(boxes()).toEqual(was);
    expect(d.writing.due?.(1000)).toBe(1000);
    d.writing.tick?.(1000 + 1000);
    d.writing.draw(E, propsOf(more), MAP_SIZE, LOOK);
    const moved = boxes().filter((b, i) => JSON.stringify(b) !== JSON.stringify(was[i])).length;
    expect(moved).toBeGreaterThan(3);
    // the new words are still being written; once the pen has done, the desk sleeps
    expect(d.writing.due?.(2000)).toBe(2000);
    d.writing.tick?.(60_000);
    d.writing.draw(E, propsOf(more), MAP_SIZE, LOOK);
    d.writing.tick?.(60_050);
    expect(d.writing.due?.(60_050)).toBeGreaterThan(60_050);
  });

  it("forgets a map that left the desk: its runs and its parts given back", () => {
    const d = desk({ hand: true });
    d.writing.draw(E, propsOf(fromOutline(WATER, 7)), MAP_SIZE, LOOK);
    d.writing.forget?.(E);
    expect([d.runs.size, d.parts.size]).toEqual([0, 0]);
  });
});

describe("the raster's road", () => {
  it("with no hand lent, every idea is drawn by the host's text raster", () => {
    const d = desk({ raster: true });
    d.writing.draw(E, propsOf(fromOutline(WATER, 7)), MAP_SIZE, LOOK, 2);
    expect(d.runs.size).toBe(0);
    expect(d.rasters.size).toBe(42);
    expect([d.count(PART.raster), d.count(PART.words), d.count(PART.ring)]).toEqual([42, 0, 6]);
    expect(d.writing.rungOf(E, 2)).not.toBe(d.writing.rungOf(E, 0.05));
  });

  it("an idea with a letter the face lacks takes the raster's road, and the others the pen's", () => {
    const d = desk({ hand: true, raster: true });
    d.writing.draw(E, propsOf(fromOutline("c\n  水\n  water", 7)), MAP_SIZE, LOOK);
    expect([d.runs.size, d.rasters.size]).toEqual([2, 1]);
    expect([d.count(PART.words), d.count(PART.raster)]).toEqual([2, 1]);
    // a map the pen writes whole reads no zoom: one rung for every zoom
    const pen = desk({ hand: true, raster: true });
    pen.writing.draw(E, propsOf(fromOutline("c\n  water", 7)), MAP_SIZE, LOOK);
    expect(pen.writing.rungOf(E, 2)).toBe(pen.writing.rungOf(E, 0.05));
  });

  it("a desk that lends neither draws the paper alone", () => {
    const d = desk({});
    const drawn = d.writing.draw(E, propsOf(fromOutline(WATER, 7)), MAP_SIZE, LOOK);
    expect([d.runs.size, d.rasters.size, d.parts.size]).toEqual([0, 0, 0]);
    expect(drawn.sheet).toEqual({
      x: -MAP_ANCHOR.x,
      y: -MAP_ANCHOR.y,
      w: MAP_SIZE.w,
      h: MAP_SIZE.h,
    });
    expect(d.writing.misfits().size).toBe(0);
  });
});
