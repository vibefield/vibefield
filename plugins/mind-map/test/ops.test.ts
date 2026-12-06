import { describe, expect, it } from "vitest";
import { MAP_IDEAS_MAX } from "../src/ids";
import { cloneMap, fromOutline, ideaOf, type MindMap, order, seeder } from "../src/model";
import {
  addAfter,
  addBefore,
  addOver,
  addUnder,
  canDrop,
  dropTo,
  duplicate,
  everyLetter,
  foldMany,
  layTrees,
  markIdeas,
  markRange,
  moveAmong,
  newList,
  outdent,
  removeIdea,
  ringIdeas,
  takeBranches,
  takeOnly,
  topsOf,
  treeOf,
} from "../src/ops";
import { plainOf } from "../src/outline";

const SRC = "c\n  a\n    a1\n    a2\n    -\n    a3\n  b\n    b1\n      deep\n  d";
/** The map as an outline of its words: a break before a list's first idea shown as "/". */
const show = (map: MindMap): string => {
  const out: string[] = [];
  const walk = (id: number, d: number): void => {
    const i = ideaOf(map, id);
    out.push(
      `${"  ".repeat(d)}${i.brk ? "/" : ""}${i.ink.text === "" ? "_" : i.ink.text}${i.fold ? "+" : ""}${i.ring ? "*" : ""}`,
    );
    for (const k of i.kids) walk(k, d + 1);
  };
  walk(map.root, 0);
  return out.join("\n");
};
const id = (map: MindMap, text: string): number => {
  const found = order(map).find((x) => ideaOf(map, x).ink.text === text);
  if (found === undefined) throw new Error(`no idea ${text}`);
  return found;
};
const make = (): MindMap => fromOutline(SRC, 1);
const fresh = seeder(3);

describe("what is done to a map", () => {
  it("new ideas: under, after, before and over the one selected", () => {
    const m = make();
    addUnder(m, id(m, "a"), 1);
    addAfter(m, id(m, "b"), 2);
    addBefore(m, id(m, "a3"), 3);
    const over = addOver(m, id(m, "b1"), 4);
    expect(show(m)).toBe(
      "c\n  a\n    a1\n    a2\n    /_\n    a3\n    _\n  b\n    _\n      b1\n        deep\n  _\n  d",
    );
    expect(ideaOf(m, over as number).parent).toBe(id(m, "b"));
    // the centre: after it is under it, and nothing stands over it
    const n = addAfter(m, m.root, 5);
    expect(ideaOf(m, n).parent).toBe(m.root);
    expect(addOver(m, m.root, 6)).toBeUndefined();
    // under a folded idea: it unfolds to show the new one
    ideaOf(m, id(m, "d")).fold = true;
    addUnder(m, id(m, "d"), 7);
    expect(ideaOf(m, id(m, "d")).fold).toBe(false);
  });

  it("a new list starts only among leaves, never at a list's first idea or twice", () => {
    const m = make();
    expect(newList(m, id(m, "a2"))).toBe(true);
    expect(newList(m, id(m, "a2"))).toBe(false);
    expect(newList(m, id(m, "a1"))).toBe(false);
    expect(newList(m, id(m, "d"))).toBe(false); // the idea before it has ideas of its own
    expect(newList(m, id(m, "b"))).toBe(false);
  });

  it("out a level: after its parent; never for the centre's own ideas", () => {
    const m = make();
    expect(outdent(m, id(m, "a3"))).toBe(true);
    expect(show(m)).toBe("c\n  a\n    a1\n    a2\n  a3\n  b\n    b1\n      deep\n  d");
    expect(outdent(m, id(m, "a"))).toBe(false);
    expect(outdent(m, m.root)).toBe(false);
  });

  it("taking away with what stands under it: one step, the idea before is next, the centre stays", () => {
    const m = make();
    // in the map's order, as a selection is
    const t = takeBranches(m, [id(m, "a2"), id(m, "b"), id(m, "deep")]);
    expect(t).toMatchObject({ gone: 4, tops: 2 });
    expect(show(m)).toBe("c\n  a\n    a1\n    /a3\n  d");
    expect(ideaOf(m, t?.next as number).ink.text).toBe("a1");
    expect(takeBranches(m, [m.root])).toBeUndefined();
    // a list's break passes to the idea after one taken away
    const m2 = make();
    takeBranches(m2, [id(m2, "a3")]);
    expect(show(m2)).toContain("a2\n  b");
  });

  it("taking only the idea: what stood under it moves up into its place", () => {
    const m = make();
    const t = takeOnly(m, [id(m, "b"), id(m, "a")]);
    expect(t).toMatchObject({ lifted: 4, gone: 2 });
    expect(show(m)).toBe("c\n  a1\n  a2\n  /a3\n  b1\n    deep\n  d");
    expect(takeOnly(m, [m.root])).toBeUndefined();
    expect(removeIdea(m, m.root)).toBeUndefined();
  });

  it("up and down among the ideas beside them: a run moves together, a list's break stays where it stood", () => {
    const m = make();
    expect(moveAmong(m, [id(m, "a2"), id(m, "a3")], -1)).toBe(true);
    expect(show(m)).toBe("c\n  a\n    a2\n    a3\n    /a1\n  b\n    b1\n      deep\n  d");
    expect(moveAmong(m, [id(m, "a2"), id(m, "a3")], -1)).toBe(false);
    expect(moveAmong(m, [id(m, "d")], 1)).toBe(false);
    expect(moveAmong(m, [m.root], 1)).toBe(false);
    expect(moveAmong(m, [id(m, "a")], 1)).toBe(true);
    expect(ideaOf(m, m.root).kids.map((k) => ideaOf(m, k).ink.text)).toEqual(["b", "a", "d"]);
  });

  it("folding several: each folds, or each unfolds, as the one leading goes", () => {
    const m = make();
    expect(foldMany(m, [id(m, "a"), id(m, "b"), id(m, "d")], id(m, "a"))).toEqual({
      folded: true,
      n: 2,
    });
    expect(show(m)).toContain("a+");
    expect(foldMany(m, [id(m, "a"), id(m, "b")], id(m, "b"))).toEqual({ folded: false, n: 2 });
    expect(foldMany(m, [id(m, "d")], id(m, "d"))).toBeUndefined();
  });

  it("a drop: under, before, after; never on itself or under its own branch; a copy leaves the first where it was", () => {
    const m = make();
    expect(canDrop(m, [id(m, "a")], { id: id(m, "a1"), where: "under" })).toBe(false);
    expect(canDrop(m, [id(m, "a")], { id: id(m, "a"), where: "under" })).toBe(false);
    expect(canDrop(m, [id(m, "a")], { id: m.root, where: "before" })).toBe(false);
    expect(canDrop(m, [m.root], { id: id(m, "a"), where: "under" })).toBe(false);
    expect(
      dropTo(m, [id(m, "b1")], { id: id(m, "a3"), where: "before" }, false, fresh)?.made,
    ).toEqual([id(m, "b1")]);
    // the list that began at a3 now begins at the idea put before it
    expect(show(m)).toBe("c\n  a\n    a1\n    a2\n    /b1\n      deep\n    a3\n  b\n  d");
    dropTo(m, [id(m, "a1"), id(m, "a2")], { id: id(m, "d"), where: "under" }, false, fresh);
    dropTo(m, [id(m, "b")], { id: id(m, "d"), where: "after" }, false, fresh);
    // b1 is first under a now: a list's first idea starts no list of its own
    expect(show(m)).toBe("c\n  a\n    b1\n      deep\n    a3\n  d\n    a1\n    a2\n  b");
    const before = show(m);
    const copied = dropTo(m, [id(m, "a")], { id: id(m, "b"), where: "under" }, true, fresh);
    expect(copied?.pairs.map(([src]) => ideaOf(m, src).ink.text)).toEqual([
      "a",
      "b1",
      "deep",
      "a3",
    ]);
    expect(show(m)).toBe(`${before}\n    a\n      b1\n        deep\n      a3`);
    // onto a folded idea: it unfolds
    ideaOf(m, id(m, "d")).fold = true;
    dropTo(m, [id(m, "b")], { id: id(m, "d"), where: "under" }, false, fresh);
    expect(ideaOf(m, id(m, "d")).fold).toBe(false);
  });

  it("a copy beside itself, with what stands under it, written again", () => {
    const m = make();
    const made = duplicate(m, [id(m, "b"), id(m, "b1")], fresh);
    expect(made).toHaveLength(1);
    expect(show(m)).toBe(
      "c\n  a\n    a1\n    a2\n    /a3\n  b\n    b1\n      deep\n  b\n    b1\n      deep\n  d",
    );
    expect(duplicate(m, [m.root], fresh)).toBeUndefined();
    expect(
      topsOf(m, [id(m, "a"), id(m, "a1"), id(m, "d")]).map((x) => ideaOf(m, x).ink.text),
    ).toEqual(["a", "d"]);
  });

  it("a paste never passes the most a map holds", () => {
    const m = fromOutline("c", 1);
    const many = Array.from({ length: MAP_IDEAS_MAX + 50 }, (_, i) => ({
      text: `idea ${i}`,
      marks: "",
      ring: false,
      fold: false,
      brk: false,
      kids: [],
    }));
    const laid = layTrees(m, m.root, many, undefined, fresh);
    expect(laid.count).toBe(MAP_IDEAS_MAX - 1);
    expect(m.ideas.size).toBe(MAP_IDEAS_MAX);
  });

  it("marks: on, then off when every letter has it; over several ideas all together; a ring round each", () => {
    const m = make();
    const a = ideaOf(m, id(m, "a1"));
    expect(markRange(a, 0, 1, "underline")).toBe(true);
    expect(everyLetter(a.ink, 0, 2, "underline")).toBe(false);
    expect(markIdeas(m, [a.id, id(m, "a2")], "underline")).toEqual({ on: true, n: 2 });
    expect(everyLetter(a.ink, 0, 2, "underline")).toBe(true);
    expect(markIdeas(m, [a.id, id(m, "a2")], "underline")).toEqual({ on: false, n: 2 });
    expect(markIdeas(m, [a.id], "highlight")).toEqual({ on: true, n: 1 });
    expect(plainOf([treeOf(m, a.id)])).toBe("- a1");
    expect(markIdeas(m, [a.id], "strike")?.on).toBe(true);
    expect(plainOf([treeOf(m, a.id)])).toBe("- ~~a1~~");
    expect(ringIdeas(m, [a.id, id(m, "a2")])).toEqual({ on: true, n: 2 });
    expect(ringIdeas(m, [a.id])).toEqual({ on: false, n: 1 });
    const work = cloneMap(m);
    expect(ideaOf(work, a.id).ink).toBe(a.ink);
  });
});
