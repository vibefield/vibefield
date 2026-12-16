// HOW A MAP LIES ON ITS SHEET: the whole of it on the desk, and the hand's view of it opened, which pans without end.
import { describe, expect, it } from "vitest";
import { MAP_SIZE } from "../src/ids";
import { VIEW } from "../src/law";
import {
  between,
  broughtIn,
  edgePush,
  openView,
  panned,
  toMap,
  toSheet,
  wholeView,
  zoomed,
} from "../src/view";

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });

describe("a map on its sheet", () => {
  it("lies whole on the desk, its margin kept, and never larger than its own size", () => {
    const big = box(-900, -300, 1500, 700);
    const v = wholeView(big, MAP_SIZE);
    expect([v.x, v.y]).toEqual([300, 200]);
    for (const [x, y] of [toSheet(v, big.x0, big.y0), toSheet(v, big.x1, big.y1)]) {
      expect(Math.abs(x)).toBeLessThanOrEqual(MAP_SIZE.w / 2 - VIEW.margin + 1e-9);
      expect(Math.abs(y)).toBeLessThanOrEqual(MAP_SIZE.h / 2 - VIEW.margin + 1e-9);
    }
    // a word alone is written at the map's own size, in the middle
    expect(wholeView(box(-40, -20, 40, 20), MAP_SIZE)).toEqual({ x: 0, y: 0, k: VIEW.own });
  });

  it("opens whole when its words can be read, else about its centre's word at a size they can", () => {
    const small = wholeView(box(-300, -200, 300, 200), MAP_SIZE);
    expect(openView(small, [10, 20])).toBe(small);
    const vast = wholeView(box(-9000, -200, 9000, 200), MAP_SIZE);
    expect(vast.k).toBeLessThan(VIEW.legible);
    expect(openView(vast, [10, 20])).toEqual({ x: 10, y: 20, k: VIEW.legible });
  });

  it("slides without end, and comes closer about a point that stays where it is", () => {
    let v = { x: 0, y: 0, k: 0.5 };
    for (let i = 0; i < 1000; i += 1) v = panned(v, 300, -200);
    expect([v.x, v.y, v.k]).toEqual([600_000, -400_000, 0.5]);
    const at = [120, -80] as const;
    const under = toMap(v, at[0], at[1]);
    const near = zoomed(v, at, 2);
    expect(near.k).toBe(1);
    expect(toMap(near, at[0], at[1])[0]).toBeCloseTo(under[0], 6);
    expect(toMap(near, at[0], at[1])[1]).toBeCloseTo(under[1], 6);
    // as close and as far as the hand takes it
    expect(zoomed(v, at, 1e9).k).toBe(VIEW.most);
    expect(zoomed(v, at, 1e-9).k).toBe(VIEW.least);
  });

  it("brings an idea onto the sheet by the least slide, and leaves the view be when it is on it", () => {
    const v = { x: 0, y: 0, k: 0.5 };
    const on = box(-20, -10, 20, 10);
    expect(broughtIn(v, on, MAP_SIZE)).toBe(v);
    const off = box(700, -10, 760, 10);
    const to = broughtIn(v, off, MAP_SIZE);
    expect(to.k).toBe(v.k);
    expect(to.y).toBe(v.y);
    expect(toSheet(to, off.x1, 0)[0]).toBeCloseTo(MAP_SIZE.w / 2 - VIEW.clear, 9);
    // one longer than the sheet: its middle
    const long = box(0, 0, 9000, 10);
    expect(toSheet(broughtIn(v, long, MAP_SIZE), 4500, 0)[0]).toBeCloseTo(0, 9);
  });

  it("goes from one view to another evenly, and is each at its end", () => {
    const a = { x: 0, y: 0, k: 0.25 };
    const b = { x: 100, y: -40, k: 1 };
    expect(between(a, b, 0)).toBe(a);
    expect(between(a, b, 1)).toBe(b);
    expect(between(a, b, 0.5).k).toBeCloseTo(0.5, 9);
  });

  it("is slid by what is carried at the sheet's edge, harder the further past it", () => {
    expect(edgePush([0, 0], MAP_SIZE, 20)).toEqual([0, 0]);
    expect(edgePush([290, 0], MAP_SIZE, 20)).toEqual([0.5, 0]);
    expect(edgePush([-4000, 200], MAP_SIZE, 20)).toEqual([-1, 1]);
  });
});
