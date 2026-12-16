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
import { MAP_SIZE } from "../src/ids";
import { CONTOUR, VIEW } from "../src/law";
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
import { createMapWriting } from "../src/writing";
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
  const parts = new Map<string | number, { data: Float32Array; count: number; held: number }>();
  const rasters = new Map<string | number, { w: number; h: number }>();
  const remade: Entity[] = [];
  let next = 100;
  const room: MapRoom = {
    parts(key, data, count, held) {
      parts.set(key, { data: data.slice(0, count * PART_FLOATS), count, held });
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
  leaves: "each",
  pen: "ball",
  ...more,
});
const ports = (): EditorPorts => ({
  commit: () => true,
  undo: () => false,
  redo: () => false,
  field() {},
  fresh: seeder(3),
  ended() {},
});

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
    // as a web: a line to each idea but the centre, no curves; its leaves in lists, one to each list of them
    d.writing.draw(E, { ...props, shape: "web", leaves: "list" }, MAP_SIZE, LOOK);
    expect(d.count(PART.tick)).toBe(15);
    d.writing.draw(E, { ...props, shape: "web" }, MAP_SIZE, LOOK);
    expect(d.count(PART.tick)).toBe(41);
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
      // the first frame: ticked, then recorded — nothing can be laid, the paper alone
      expect(d.writing.tick?.(0)).toBe(false);
      d.writing.draw(E, props, MAP_SIZE, LOOK);
      expect(d.parts.has(E)).toBe(false);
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

  it("shows the whole map on the desk, and glides to the whole again when the map changes", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    d.writing.tick?.(1000);
    const v = d.writing.viewOf(E, propsOf(map), MAP_SIZE);
    d.writing.draw(E, propsOf(map), MAP_SIZE, LOOK);
    for (const id of map.ideas.keys()) {
      const b = d.writing.view.boxOf(E, id);
      if (b === undefined) throw new Error("not shown");
      for (const [x, y] of [
        [b.x0, b.y0],
        [b.x1, b.y1],
      ] as const) {
        const at = d.writing.toSheet(E, x, y) ?? [1e9, 1e9];
        expect(Math.abs(at[0])).toBeLessThan(MAP_SIZE.w / 2);
        expect(Math.abs(at[1])).toBeLessThan(MAP_SIZE.h / 2);
      }
    }
    // a long list written under tides: the whole is smaller, and the view goes there with the ideas
    const more = cloneMap(map);
    for (let n = 0; n < 60; n += 1) setOwnText(addIdea(more, 17, 11 + n), `shore ${n}`);
    expect(d.writing.viewOf(E, propsOf(more), MAP_SIZE)).toEqual(v);
    d.writing.draw(E, propsOf(more), MAP_SIZE, LOOK);
    expect(d.writing.due?.(1000)).toBe(1000);
    d.writing.tick?.(1000 + VIEW.glideMs / 2);
    const mid = d.writing.viewOf(E, propsOf(more), MAP_SIZE);
    d.writing.tick?.(1000 + VIEW.glideMs + 1);
    const end = d.writing.viewOf(E, propsOf(more), MAP_SIZE);
    expect(mid.k).toBeLessThan(v.k);
    expect(end.k).toBeLessThan(mid.k);
  });

  it("opened, its view is the hand's: a wheel slides it, a pinch brings it closer, and no part is written for either", () => {
    const d = desk({ hand: true });
    // (a small one: the whole of it is large enough to read, so it opens whole)
    const props = propsOf(fromOutline("water\n  blue\n    sky\n  ice\n  boat\n    kayak", 7));
    const look = (held?: number) => {
      const v = d.writing.viewOf(E, props, MAP_SIZE, held);
      d.writing.draw(E, props, MAP_SIZE, LOOK);
      return v;
    };
    d.writing.tick?.(0);
    const rest = look();
    // carried up: it starts as it lay, and the wheel is nobody's before it is in the hand
    d.writing.pan(E, 50, 0);
    expect(look()).toEqual(rest);
    expect(look(1)).toEqual(rest);
    const parts = d.writing.stats().parts;
    d.writing.setPx(0.5); // the hand reads it at 2
    d.writing.held?.(E, [{ type: "wheel", x: 0, y: 0, dx: 40, dy: -20 }]);
    const slid = look(1);
    expect(slid.x).toBeCloseTo(rest.x + (40 * 0.5) / rest.k, 9);
    expect(slid.y).toBeCloseTo(rest.y - (20 * 0.5) / rest.k, 9);
    d.writing.zoom(E, 100, 50, 1.5);
    const near = look(1);
    expect(near.k).toBeCloseTo(rest.k * 1.5, 9);
    expect(d.writing.stats().parts).toBe(parts);
    expect(d.remade).toContain(E);
    // the whole map again, gliding
    d.writing.editor.attach(ports());
    d.writing.editor.begin(E);
    d.writing.editor.whole();
    d.writing.tick?.(VIEW.glideMs + 20);
    expect(look(1)).toEqual(rest);
    // put down: the view goes home with the sheet, and the next hand starts from the whole
    d.writing.pan(E, 400, 0);
    const away = look(1);
    const half = look(0.5);
    expect(half.x).toBeGreaterThan(rest.x);
    expect(half.x).toBeLessThan(away.x);
    expect(look()).toEqual(rest);
    expect(look(1)).toEqual(rest);
  });

  it("brings the idea the keys work onto the sheet, gliding; one on it already moves nothing", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    const props = propsOf(map);
    const look = () => {
      const v = d.writing.viewOf(E, props, MAP_SIZE, 1);
      d.writing.draw(E, props, MAP_SIZE, LOOK);
      return v;
    };
    d.writing.tick?.(0);
    d.writing.viewOf(E, props, MAP_SIZE);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    d.writing.editor.attach(ports());
    d.writing.editor.begin(E);
    const was = look();
    d.writing.editor.reveal();
    expect(look()).toEqual(was);
    // the map slid right away from its centre's word: a key brings it back
    d.writing.pan(E, 3000, 0);
    expect(look().x).toBeGreaterThan(1000);
    d.writing.editor.reveal();
    look();
    d.writing.tick?.(VIEW.glideMs + 20);
    look();
    const c = d.writing.toSheet(E, 0, 0) ?? [1e9, 0];
    expect(Math.abs(c[0])).toBeLessThan(MAP_SIZE.w / 2);
  });

  it("what is carried at the sheet's edge slides the map, and goes with it", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    const props = propsOf(map);
    const look = () => {
      const v = d.writing.viewOf(E, props, MAP_SIZE, 1);
      d.writing.draw(E, props, MAP_SIZE, LOOK);
      return v;
    };
    const at = (id: number): readonly [number, number] => {
      const b = d.writing.view.boxOf(E, id);
      if (b === undefined) throw new Error("not shown");
      return d.writing.toSheet(E, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2) as [number, number];
    };
    d.writing.tick?.(0);
    look();
    d.writing.editor.attach(ports());
    d.writing.editor.begin(E);
    const ev = (phase: "down" | "move" | "up", x: number, y: number) =>
      ({ type: "pointer", phase, x, y, part: "idea", button: 0, buttons: 1, count: 1 }) as const;
    const p = at(3);
    d.writing.held?.(E, [ev("down", p[0], p[1]), ev("move", p[0] + 10, p[1])]);
    d.writing.held?.(E, [ev("move", MAP_SIZE.w / 2 - 2, 0)]);
    const was = look();
    expect(d.writing.editor.look()?.drag).toBeDefined();
    expect(d.writing.due?.(16)).toBe(16);
    const carried = at(3);
    for (let t = 16; t <= 320; t += 16) {
      d.writing.tick?.(t);
      look();
    }
    expect(look().x).toBeGreaterThan(was.x + 50);
    // the map went; what is carried stayed under the pointer
    expect(at(3)[0]).toBeCloseTo(carried[0], 3);
    // let go: it stops
    d.writing.held?.(E, [ev("up", MAP_SIZE.w / 2 - 2, 0)]);
    const stopped = look();
    d.writing.tick?.(400);
    expect(look()).toEqual(stopped);
  });

  it("a press that slides the map is not the map's: nothing is selected, dragged or boxed by it", () => {
    const d = desk({ hand: true });
    const props = propsOf(fromOutline(WATER, 7));
    d.writing.viewOf(E, props, MAP_SIZE, 1);
    d.writing.draw(E, props, MAP_SIZE, LOOK);
    d.writing.editor.attach(ports());
    d.writing.editor.begin(E);
    const ev = (phase: "down" | "move" | "up", x: number) =>
      ({
        type: "pointer",
        phase,
        x,
        y: 150,
        part: "sheet",
        button: 0,
        buttons: 1,
        count: 1,
      }) as const;
    d.writing.setCarried("press");
    expect(d.writing.carried()).toBe(true);
    d.writing.held?.(E, [ev("down", 0), ev("move", 60)]);
    d.writing.setCarried(undefined);
    d.writing.held?.(E, [ev("up", 60)]);
    expect(d.writing.editor.look()?.box).toBeUndefined();
    // the next press is the map's again
    d.writing.held?.(E, [ev("down", 0), ev("move", 60)]);
    expect(d.writing.editor.look()?.box).toBeDefined();
  });

  it("draws the session on it: one contour round what is selected, a caret in the idea written", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    const props = propsOf(map);
    const draw = () => d.writing.draw(E, props, MAP_SIZE, LOOK);
    const pieces = () => [d.count(PART.holdWords), d.count(PART.holdLine) > 0];
    draw();
    expect([d.count(PART.contour), d.parts.get(E)?.held]).toEqual([0, 0]);
    d.writing.editor.attach(ports());
    expect(d.writing.editor.begin(E)).toBe(true);
    draw();
    expect([d.count(PART.contour), d.count(PART.caret), ...pieces()]).toEqual([1, 0, 1, false]);
    // under the words, its pieces last: the pass draws those into the contour's field, never on the paper
    expect(d.kinds()[1]).toBe(PART.contour);
    expect(d.kinds().at(-1)).toBe(PART.holdWords);
    expect(d.parts.get(E)?.held).toBe(1);
    // the centre and two of its ideas: three words, the branches between them, one contour; the one that leads marked
    d.writing.editor.choose([map.root, 2, 17]);
    draw();
    expect([d.count(PART.contour), d.count(PART.lead), ...pieces()]).toEqual([1, 1, 3, true]);
    d.writing.editor.write(map.root, 2);
    draw();
    expect([d.count(PART.contour), d.count(PART.caret)]).toEqual([1, 1]);
    // typing: the idea written alone has its run built again
    const runs = d.writing.stats().runs;
    d.writing.editor.input("waters", 6);
    draw();
    expect(d.writing.stats().runs).toBe(runs + 1);
    expect(d.remade).toContain(E);
  });

  it("lets go of what is no longer selected over its moment, then draws no contour, and the desk sleeps", () => {
    const d = desk({ hand: true });
    const map = fromOutline(WATER, 7);
    const props = propsOf(map);
    const draw = () => d.writing.draw(E, props, MAP_SIZE, LOOK);
    d.writing.tick?.(1000);
    draw();
    d.writing.editor.attach(ports());
    d.writing.editor.begin(E);
    draw();
    d.writing.tick?.(5000);
    draw();
    expect(d.writing.due?.(5000)).toBe(Number.POSITIVE_INFINITY);
    d.writing.editor.select(2);
    draw();
    // the centre goes, its idea comes, and the branch between them is the way
    expect([d.count(PART.holdWords), d.count(PART.holdLine) > 0]).toEqual([2, true]);
    expect(d.writing.due?.(5000)).toBe(5000);
    const past = 5000 + CONTOUR.outMs + CONTOUR.inMs + CONTOUR.flowMost;
    d.writing.tick?.(past);
    draw();
    expect([d.count(PART.holdWords), d.count(PART.holdLine)]).toEqual([1, 0]);
    // nothing selected, the map still in the hand: it goes the same way
    d.writing.editor.clear();
    draw();
    expect(d.count(PART.contour)).toBe(1);
    d.writing.tick?.(past + 1000);
    draw();
    expect([d.count(PART.contour), d.parts.get(E)?.held]).toEqual([0, 0]);
    d.writing.tick?.(past + 1100);
    expect(d.writing.due?.(past + 1100)).toBe(Number.POSITIVE_INFINITY);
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
    expect(moved).toBeGreaterThanOrEqual(3);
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
    d.writing.draw(E, propsOf(fromOutline(WATER, 7)), MAP_SIZE, LOOK);
    expect([d.runs.size, d.rasters.size, d.parts.size]).toEqual([0, 0, 0]);
  });
});
