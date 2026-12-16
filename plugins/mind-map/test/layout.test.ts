import { describe, expect, it } from "vitest";
import { checkLaid, layoutMap } from "../src/layout";
import { rightOf } from "../src/layout-tree";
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
import { addUnder } from "../src/ops";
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
      const laid = layoutMap(viewOf(map), MONO, shape, { lists: "each" });
      const ms = performance.now() - t0;
      const check = checkLaid(map, laid);
      expect([shape, check.over, check.through]).toEqual([shape, 0, 0]);
      // a web this full, a line to every idea, has a few lines cross (of 260); a tree has none, whatever its size
      expect(check.cross).toBeLessThanOrEqual(shape === "tree" ? 0 : 3);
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

  it("the tree grows to the right first: three ideas before one goes left, then half of them, each side from the top", () => {
    const sides = (n: number): string => {
      const names = Array.from({ length: n }, (_, i) => `  ${i + 1}`).join("\n");
      const map = fromOutline(`c\n${names}`, 1);
      const laid = layoutMap(viewOf(map), MONO, "tree", { lists: "each" });
      const kids = ideaOf(map, map.root).kids.map((id) => ({
        name: ideaOf(map, id).ink.text,
        at: laid.at.get(id) as readonly [number, number],
      }));
      const side = (s: number): string =>
        kids
          .filter((k) => Math.sign(k.at[0]) === s)
          .sort((a, b) => a.at[1] - b.at[1])
          .map((k) => k.name)
          .join("");
      return `${side(-1)}|${side(1)}`;
    };
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(sides)).toEqual([
      "|1",
      "|12",
      "|123",
      "4|123",
      "45|123",
      "456|123",
      "567|1234",
      "5678|1234",
    ]);
    expect(rightOf(0)).toBe(0);
  });

  it("no word written, and no idea under one, sends a branch to the other side", () => {
    const map = fromOutline(WATER, 7);
    const sides = (): number[] => {
      const laid = layoutMap(viewOf(map), MONO, "tree", { lists: "each" });
      expect(checkLaid(map, laid)).toMatchObject({ over: 0, through: 0, cross: 0 });
      return ideaOf(map, map.root).kids.map((id) => Math.sign(laid.at.get(id)?.[0] ?? 0));
    };
    const was = sides();
    const ocean = ideaOf(map, map.root).kids[1] as number;
    setText(ideaOf(map, ocean), "the Ocean, wide and deep", seeder(2));
    for (let n = 0; n < 24; n += 1) addUnder(map, ocean, n);
    expect(sides()).toEqual(was);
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

  it("a lone idea with ideas of its own is a branch like any other, to the right of the centre", () => {
    const map = fromOutline("Dior\n  Starland\n    one\n    two\n    three", 1);
    const laid = layoutMap(viewOf(map), MONO, "tree", { lists: "each" });
    const at = (id: number) => laid.at.get(id) as readonly [number, number];
    expect(at(2)[0]).toBeGreaterThan(0);
    expect(at(2)[1]).toBeCloseTo(0, 6);
    expect(at(3)[0]).toBeGreaterThan(at(2)[0]);
    expect(laid.curves.map((c) => `${c.from}>${c.id}`).sort()).toEqual([
      "1>2",
      "2>3",
      "2>4",
      "2>5",
    ]);
  });
});
