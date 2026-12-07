// @vitest-environment node
/**
 * LG-2b (2026-12-06) — WHAT THE PAGE STANDS OVER THE CANVAS (`desk-glass-items.ts`; DESIGN.md §5 "The glass in the desk's
 * frame", "What lies under a piece"). The one registry the layers that place things over the desk's canvas report to,
 * and the carrier reads. What holds:
 *   A REPORT says a layer's boxes, in place of what it said before; the same boxes again are no news; nothing reported
 *     where nothing was is no news;
 *   CLEAR: a layer that places nothing (hidden, gone) says so once, and is forgotten; a second clear is no news;
 *   THE READ: every layer's boxes together, copied (a layer's own array, changed after, changes nothing);
 *   NEWS: each change turns the revision and tells every listener, an unsubscribed one no more.
 */
import { describe, expect, it } from "vitest";
import { createDeskGlassItems, deskGlassItems } from "../src/field/desk/glass/desk-glass-items";

const CHIP = { x: 600, y: 840, width: 80, height: 22 } as const;
const STAR = { x: 100, y: 100, width: 34, height: 34 } as const;
const ARROW = { x: 300, y: 200, width: 18, height: 22 } as const;

describe("the registry of what the page places over the canvas", () => {
  it("takes a layer's report in place of what it said before, and says every layer's boxes together", () => {
    const items = createDeskGlassItems();
    const marks = {};
    const peers = {};
    expect(items.boxes()).toEqual([]);
    items.report(marks, [CHIP, STAR]);
    items.report(peers, [ARROW]);
    expect(items.boxes()).toEqual([CHIP, STAR, ARROW]);
    // the marks moved: their report replaces theirs alone
    items.report(marks, [{ ...CHIP, x: 610 }]);
    expect(items.boxes()).toEqual([{ ...CHIP, x: 610 }, ARROW]);
    expect(items.revision()).toBe(3);
  });

  it("hears the same boxes again, or nothing where nothing was, as no news", () => {
    const items = createDeskGlassItems();
    let told = 0;
    items.subscribe(() => {
      told += 1;
    });
    const marks = {};
    items.report(marks, []);
    expect([told, items.revision()]).toEqual([0, 0]);
    items.report(marks, [CHIP]);
    items.report(marks, [{ ...CHIP }]);
    expect([told, items.revision()]).toEqual([1, 1]);
    // a box of the same numbers in another order is news: the order is the layer's
    items.report(marks, [STAR, CHIP]);
    items.report(marks, [CHIP, STAR]);
    expect(told).toBe(3);
  });

  it("forgets a layer that places nothing now: an empty report or a clear, once", () => {
    const items = createDeskGlassItems();
    let told = 0;
    items.subscribe(() => {
      told += 1;
    });
    const marks = {};
    const pegboard = {};
    items.report(marks, [CHIP]);
    items.report(pegboard, [STAR]);
    items.report(marks, []);
    expect(items.boxes()).toEqual([STAR]);
    items.clear(pegboard);
    expect(items.boxes()).toEqual([]);
    expect(told).toBe(4);
    // a layer gone twice, or never there: no news
    items.clear(pegboard);
    items.clear({});
    expect(told).toBe(4);
  });

  it("keeps its own copy of a report: a layer's array changed after says nothing", () => {
    const items = createDeskGlassItems();
    const boxes: { x: number; y: number; width: number; height: number }[] = [{ ...CHIP }];
    items.report({}, boxes);
    boxes.push({ ...STAR });
    const first = boxes[0];
    if (first !== undefined) first.x = 0;
    expect(items.boxes()).toEqual([CHIP]);
  });

  it("tells each listener of each change, and an unsubscribed one no more", () => {
    const items = createDeskGlassItems();
    const heard: string[] = [];
    const off = items.subscribe(() => heard.push("a"));
    items.subscribe(() => heard.push("b"));
    items.report({}, [CHIP]);
    off();
    items.report({}, [STAR]);
    expect(heard).toEqual(["a", "b", "b"]);
  });

  it("is one registry for the window", () => {
    expect(deskGlassItems.boxes()).toEqual([]);
    const layer = {};
    deskGlassItems.report(layer, [CHIP]);
    expect(deskGlassItems.boxes()).toEqual([CHIP]);
    deskGlassItems.clear(layer);
    expect(deskGlassItems.boxes()).toEqual([]);
  });
});
