import { describe, expect, it } from "vitest";
import { EM, fitRect } from "../src/law";
import { checkLaid, layoutMap } from "../src/layout";
import { layoutCache } from "../src/measure";
import {
  decodeMap,
  encodeMap,
  fromOutline,
  ideaOf,
  order,
  seeder,
  setText,
  viewOf,
} from "../src/model";
import { bigOutline, MONO, WATER } from "./fixtures";

const SHAPES = ["tree", "web"] as const;
const LISTS = ["list", "each"] as const;

describe("the layouts: no word on a word, no stroke through a word, no two strokes crossed", () => {
  for (const shape of SHAPES)
    for (const lists of LISTS) {
      it(`${shape}, leaves ${lists}: the reference is laid clean, every idea placed`, () => {
        const map = fromOutline(WATER, 7);
        const laid = layoutMap(viewOf(map), MONO, shape, { lists });
        expect(laid.at.size).toBe(42);
        const check = checkLaid(map, laid);
        expect([check.over, check.through, check.cross]).toEqual([0, 0, 0]);
        expect(check.strokes).toBeGreaterThan(0);
        expect(laid.at.get(map.root)).toEqual([0, 0]);
        // everything is inside the box it answers
        for (const [id, c] of laid.at) {
          const m = laid.measured.get(id);
          if (m === undefined) throw new Error("unmeasured");
          expect(c[0] - m.w / 2).toBeGreaterThanOrEqual(laid.box.x0 - 1e-6);
          expect(c[0] + m.w / 2).toBeLessThanOrEqual(laid.box.x1 + 1e-6);
          expect(c[1] - m.h / 2).toBeGreaterThanOrEqual(laid.box.y0 - 1e-6);
          expect(c[1] + m.h / 2).toBeLessThanOrEqual(laid.box.y1 + 1e-6);
        }
      });
    }

  it("the same map is laid the same twice, and the same after a read of its cell", () => {
    for (const shape of SHAPES) {
      const map = fromOutline(WATER, 7);
      const a = layoutMap(viewOf(map), MONO, shape, { lists: "list" });
      const b = layoutMap(viewOf(decodeMap(encodeMap(map), 7)), MONO, shape, { lists: "list" });
      expect([...b.at]).toEqual([...a.at]);
      expect(b.box).toEqual(a.box);
      expect(b.curves).toEqual(a.curves);
      expect(b.ticks.map((t) => [t.id, t.a, t.b])).toEqual(a.ticks.map((t) => [t.id, t.a, t.b]));
    }
  });

  it("a big map (300 ideas) is laid clean in both shapes, well inside a second", () => {
    const map = fromOutline(bigOutline(10), 3);
    expect(map.ideas.size).toBe(1 + 10 + 50 + 200);
    for (const shape of SHAPES) {
      const t0 = performance.now();
      const laid = layoutMap(viewOf(map), MONO, shape, { lists: "list" });
      const ms = performance.now() - t0;
      const check = checkLaid(map, laid);
      expect([shape, check.over, check.through, check.cross]).toEqual([shape, 0, 0, 0]);
      expect(ms).toBeLessThan(1000);
    }
  });

  it("the compass web keeps the centre's first ideas where they are when a fifth is added", () => {
    const map = fromOutline("c\n  east\n  west\n  north\n  south", 1);
    const before = layoutMap(viewOf(map), MONO, "web", { lists: "list" });
    const more = fromOutline("c\n  east\n  west\n  north\n  south\n  fifth", 1);
    const after = layoutMap(viewOf(more), MONO, "web", { lists: "list" });
    for (const id of [2, 3, 4, 5]) expect(after.at.get(id)).toEqual(before.at.get(id));
    const at = (id: number) => before.at.get(id) as readonly [number, number];
    expect(at(2)[0]).toBeGreaterThan(0);
    expect(at(3)[0]).toBeLessThan(0);
    expect(at(4)[1]).toBeLessThan(0);
    expect(at(5)[1]).toBeGreaterThan(0);
  });

  it("the tree's plan holds while a word is typed: no branch changes side", () => {
    const map = fromOutline(WATER, 7);
    const cache = layoutCache();
    layoutMap(viewOf(map), MONO, "tree", { lists: "list" }, cache);
    const plan = cache.plan?.key;
    expect(plan).toBeDefined();
    // a branch grown long would score better on another side; the plan it was written under stands
    const ocean = ideaOf(map, ideaOf(map, map.root).kids[1] as number);
    setText(ocean, "the Ocean, wide and deep", seeder(2));
    const after = layoutMap(viewOf(map), MONO, "tree", { lists: "list" }, cache);
    expect(cache.plan?.key).toBe(plan);
    expect(checkLaid(map, after)).toMatchObject({ over: 0, through: 0, cross: 0 });
    // with nothing kept, the same map may be planned afresh: the cache is what holds it
    expect(layoutCache().plan).toBeUndefined();
  });

  it("a folded idea is laid with its count and none of its ideas", () => {
    const map = fromOutline(WATER, 7);
    const blue = ideaOf(map, map.root).kids[0] as number;
    ideaOf(map, blue).fold = true;
    for (const shape of SHAPES) {
      const view = viewOf(map);
      const laid = layoutMap(view, MONO, shape, { lists: "list" });
      expect(laid.at.size).toBe(30);
      expect(order(map).filter((id) => laid.at.has(id)).length).toBe(29);
      expect(checkLaid(view, laid)).toMatchObject({ over: 0, through: 0, cross: 0 });
    }
  });

  it("a lone first idea with ideas of its own is the centre's second line in a tree", () => {
    const map = fromOutline("Dior\n  Starland\n    one\n    two\n    three", 1);
    const laid = layoutMap(viewOf(map), MONO, "tree", { lists: "list" });
    expect(laid.lone).toBe(2);
    const lone = laid.at.get(2) as readonly [number, number];
    expect(lone[0]).toBe(0);
    expect(lone[1]).toBeGreaterThan(0);
    expect(laid.curves.every((c) => c.from === 2)).toBe(true);
  });

  it("a blank map's sheet is the least sheet, and a sheet is whole units round the map", () => {
    const blank = layoutMap(viewOf(decodeMap("", 0)), MONO, "tree", { lists: "list" });
    const r = fitRect(blank.box);
    expect([r.w, r.h]).toEqual([7 * EM, 154]);
    const map = fromOutline(WATER, 7);
    const laid = layoutMap(viewOf(map), MONO, "tree", { lists: "list" });
    const s = fitRect(laid.box);
    for (const v of [s.x, s.y, s.w, s.h]) expect(Number.isInteger(v)).toBe(true);
    expect(s.x).toBeLessThanOrEqual(laid.box.x0 - 1.5 * EM + 1);
    expect(s.x + s.w).toBeGreaterThanOrEqual(laid.box.x1 + 1.5 * EM - 1);
  });
});
