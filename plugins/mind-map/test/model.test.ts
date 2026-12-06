import { mark } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import {
  addIdea,
  blankMap,
  cloneMap,
  countUnder,
  decodeMap,
  depthOf,
  encodeMap,
  FOLD_BASE,
  fromOutline,
  ideaOf,
  isBlank,
  isCount,
  isShown,
  order,
  seeder,
  setText,
  viewOf,
} from "../src/model";
import { WATER } from "./fixtures";

describe("the map: ideas held in order, each its own ink", () => {
  it("reads the reference's outline: its centre, its four branches, its lists and its keepers", () => {
    const map = fromOutline(WATER, 7);
    const text = (id: number) => ideaOf(map, id).ink.text;
    expect(text(map.root)).toBe("water");
    expect(ideaOf(map, map.root).kids.map(text)).toEqual(["blue", "Ocean", "ice", "boat"]);
    expect(map.ideas.size).toBe(42);
    const ringed = order(map)
      .filter((id) => ideaOf(map, id).ring)
      .map(text);
    expect(ringed).toEqual(["music", "flow", "refresh", "adventure", "calm", "rhythm"]);
    const starts = order(map)
      .filter((id) => ideaOf(map, id).brk)
      .map(text);
    expect(starts).toEqual(["indigo", "cool", "voyage"]);
    expect(depthOf(map, map.root)).toBe(0);
    expect(countUnder(map, map.root)).toBe(41);
  });

  it("a blank map is one wordless centre, and an empty cell reads as one", () => {
    const map = decodeMap("", 3);
    expect(isBlank(map)).toBe(true);
    expect(ideaOf(map, map.root).ink.text).toBe("");
    expect(isBlank(blankMap(3))).toBe(true);
  });

  it("the cell round-trips: the tree, the flags, the words, each letter's seed and marks", () => {
    const map = fromOutline(WATER, 7);
    const fresh = seeder(99);
    // typed words keep the seeds they were typed with, and marks ride the cell
    const blue = ideaOf(map, ideaOf(map, map.root).kids[0] as number);
    setText(blue, "blue sky", fresh);
    blue.ink = mark(blue.ink, 0, 4, { highlight: "yellow" });
    ideaOf(map, 3).fold = true;
    const cell = encodeMap(map);
    const back = decodeMap(cell, 7);
    expect(encodeMap(back)).toBe(cell);
    expect(order(back)).toEqual(order(map));
    for (const id of order(map)) {
      const a = ideaOf(map, id);
      const b = ideaOf(back, id);
      expect([b.parent, b.kids, b.brk, b.ring, b.fold, b.seed]).toEqual([
        a.parent,
        a.kids,
        a.brk,
        a.ring,
        a.fold,
        a.seed,
      ]);
      expect(b.ink).toEqual(a.ink);
    }
    expect(back.next).toBe(map.next);
  });

  it("words laid in an idea's own hand store no seeds; typed words store theirs", () => {
    const map = fromOutline("a\n  hello", 1);
    const rows = (JSON.parse(encodeMap(map)) as { i: unknown[][] }).i;
    expect(rows[1]).toEqual([2, 1, 0, ideaOf(map, 2).seed, "hello"]);
    setText(ideaOf(map, 2), "hello", seeder(5));
    const typed = (JSON.parse(encodeMap(map)) as { i: unknown[][] }).i[1] as unknown[];
    expect(typeof typed[5]).toBe("string");
    expect((typed[5] as string).length).toBeGreaterThan(0);
  });

  it("an idea whose row did not change keeps its ink object across a read", () => {
    const map = fromOutline(WATER, 7);
    const first = decodeMap(encodeMap(map), 7);
    const work = cloneMap(first);
    setText(ideaOf(work, 5), "dusk", seeder(4));
    const second = decodeMap(encodeMap(work), 7, first);
    let kept = 0;
    for (const id of order(second)) if (ideaOf(second, id).ink === ideaOf(first, id).ink) kept += 1;
    expect(kept).toBe(41);
    expect(ideaOf(second, 5).ink.text).toBe("dusk");
    // and a map read against the working copy that wrote it keeps every ink
    const third = decodeMap(encodeMap(work), 7, work);
    expect(order(third).every((id) => ideaOf(third, id).ink === ideaOf(work, id).ink)).toBe(true);
  });

  it("reads a damaged cell tolerantly: bad rows and what stands under them are left out", () => {
    const good = JSON.stringify({
      v: 1,
      n: 9,
      i: [
        [1, 0, 0, 5, "centre"],
        [2, 1, 2, 6, "kept"],
        "nonsense",
        [3, 99, 0, 7, "orphan"],
        [2, 1, 0, 8, "twice"],
        [4, 3, 0, 9, "under an orphan"],
        [5, 0, 0, 1, "a second centre"],
        [6, 2, 4, 10, "deep"],
      ],
    });
    const map = decodeMap(good, 0);
    expect(order(map).map((id) => ideaOf(map, id).ink.text)).toEqual(["centre", "kept", "deep"]);
    expect(ideaOf(map, 2).ring).toBe(true);
    expect(ideaOf(map, 6).fold).toBe(true);
    expect(map.next).toBe(9);
    for (const cell of ["{", "[]", '{"v":2,"i":[]}', '{"v":1,"i":[[2,1,0,0,"no centre"]]}', "null"])
      expect(isBlank(decodeMap(cell, 0)), cell).toBe(true);
  });

  it("a new idea goes where it is put among its parent's ideas", () => {
    const map = fromOutline("a\n  b\n  c", 1);
    const d = addIdea(map, map.root, 11, 1);
    expect(ideaOf(map, map.root).kids).toEqual([2, d.id, 3]);
    const e = addIdea(map, map.root, 12);
    expect(ideaOf(map, map.root).kids).toEqual([2, d.id, 3, e.id]);
  });

  it("the view leaves a folded idea's ideas out and writes their count under it", () => {
    const map = fromOutline(WATER, 7);
    const blue = ideaOf(map, map.root).kids[0] as number;
    expect(viewOf(map).ideas).toBe(map.ideas);
    ideaOf(map, blue).fold = true;
    const view = viewOf(map);
    const count = view.ideas.get(FOLD_BASE + blue);
    expect(isCount(FOLD_BASE + blue)).toBe(true);
    expect(count?.ink.text).toBe("+13");
    expect(count?.count).toBe(13);
    expect(ideaOf(view, blue).kids).toEqual([FOLD_BASE + blue]);
    expect(view.ideas.size).toBe(42 - 13 + 1);
    expect(view.full).toBe(map);
    // the map itself is untouched
    expect(ideaOf(map, blue).kids.length).toBe(10);
    expect(isShown(map, blue)).toBe(true);
    expect(isShown(map, ideaOf(map, blue).kids[0] as number)).toBe(false);
  });
});
