// WHAT THE CONTOUR GOES ROUND: the ideas selected and the branches between them, joined so the shape is one — and no
// word that is not selected. (That the shape drawn IS one is the stills': apps/plugin-playground/test/still.dawn.test.ts.)
import type { Entity } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import { type ContourFrom, contourBox, contourOf, joinOf, margin, neck } from "../src/contour";
import type { SessionLook } from "../src/editor";
import { CARET, EM, type Extent } from "../src/law";
import { layoutMap } from "../src/layout";
import { fromOutline, ideaOf, type MindMap, viewOf } from "../src/model";
import { MONO, WATER } from "./fixtures";

const SRC = fromOutline(WATER, 7);
const idOf = (words: string, map: MindMap = SRC): number => {
  for (const i of map.ideas.values()) if (i.ink.text === words) return i.id;
  throw new Error(words);
};

function drawn(
  shape: "tree" | "web" = "tree",
  map: MindMap = SRC,
  lists: "each" | "list" = "list",
): ContourFrom {
  const view = viewOf(map);
  const laid = layoutMap(view, MONO, shape, { lists });
  return {
    view,
    laid,
    inkOf: () => undefined,
    boxOf: (id) => {
      const m = laid.measured.get(id);
      const c = laid.at.get(id);
      return m === undefined || c === undefined
        ? undefined
        : {
            x0: c[0] - m.w / 2,
            y0: c[1] - m.h / 2,
            x1: c[0] + m.w / 2,
            y1: c[1] + m.h / 2,
            k: m.k,
          };
    },
    strokeOf: (id) => {
      const c = laid.curves.find((x) => x.id === id);
      const t = laid.ticks.find((x) => x.id === id);
      return c?.pts ?? (t === undefined ? undefined : [t.a, t.b]);
    },
  };
}
const picked = (...words: string[]): SessionLook => {
  const ids = words.map((w) => idOf(w));
  return {
    e: 1 as Entity,
    lead: ids[0] as number,
    picked: new Set(ids),
    writing: false,
    sel: [0, 0],
    drag: undefined,
    box: undefined,
  };
};
const keys = (s: SessionLook, from = drawn()): string[] => contourOf(from, s).map((p) => p.key);
const line = (id: string): string => `l:${idOf(id)}`;

/** Does a line piece run over a word's box? */
const crosses = (pts: readonly (readonly [number, number])[], b: Extent): boolean => {
  for (let i = 1; i < pts.length; i += 1) {
    const p = pts[i - 1] as readonly [number, number];
    const q = pts[i] as readonly [number, number];
    for (let t = 0; t <= 1; t += 0.02) {
      const x = p[0] + (q[0] - p[0]) * t;
      const y = p[1] + (q[1] - p[1]) * t;
      if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) return true;
    }
  }
  return false;
};

describe("the contour's pieces", () => {
  it("one idea: its words alone, whatever stands under it", () => {
    expect(keys(picked("blue"))).toEqual([`w:${idOf("blue")}`]);
  });

  it("an idea and ideas under it: each with what joins it to its own — the branch, or a neck down the list", () => {
    const s = picked("blue", "sky", "music", "blues", "twilight");
    const all = keys(s);
    expect(all).toEqual(expect.arrayContaining(["sky", "music", "blues", "twilight"].map(line)));
    expect(all.filter((k) => k.startsWith("l:")).length).toBe(4); // a piece to each but the one at the top
  });

  it("goes round the whole map as one: every idea but the centre is joined to another", () => {
    for (const shape of ["tree", "web"] as const) {
      const words = [...SRC.ideas.values()].map((i) => i.ink.text);
      const all = keys(picked(...words), drawn(shape));
      expect(all.filter((k) => k.startsWith("w:")).length).toBe(words.length);
      expect(all.filter((k) => k.startsWith("l:")).length).toBe(words.length - 1);
    }
  });

  it("ideas side by side are joined where their branches part from one place, and others are not", () => {
    // five ideas of the centre, so that some leave it from one side together and some from another
    const map = fromOutline("c\n  one\n  two\n  three\n  four\n  five", 1);
    const from = drawn("tree", map);
    const kids = [2, 3, 4, 5, 6];
    const start = (id: number): string => String(from.strokeOf(id)?.[0]?.map(Math.round));
    const s = { ...picked(), lead: 2, picked: new Set(kids) };
    const joined = new Set(contourOf(from, s).flatMap((p) => (p.kind === "line" ? [p.key] : [])));
    const places = new Set(kids.map(start));
    expect(places.size).toBeGreaterThan(1);
    expect(places.size).toBeLessThan(kids.length);
    for (const id of kids)
      expect(joined.has(`l:${id}`)).toBe(kids.some((x) => x !== id && start(x) === start(id)));
  });

  it("runs past the words between that are not selected, down the list's margin, and over none of them", () => {
    const from = drawn();
    for (const s of [
      picked("jazz", "azure"),
      picked("blue", "jazz"),
      picked("kayak", "waterfall"),
    ]) {
      const held = new Set([...s.picked]);
      const pieces = contourOf(from, s);
      const lines = pieces.filter((p) => p.kind === "line");
      expect(lines.length).toBeGreaterThan(0);
      for (const p of lines)
        if (p.kind === "line")
          for (const id of from.laid.at.keys()) {
            const b = from.boxOf(id);
            if (!held.has(id) && b !== undefined)
              expect(crosses(p.pts, b), `${p.key} over ${id}`).toBe(false);
          }
    }
  });

  it("while ideas are carried: all of them, and the place they would drop", () => {
    const from = drawn();
    const s = picked("ice");
    const ids = [idOf("ice")];
    const moving = new Set(["ice", "snow", "glacier"].map((w) => idOf(w)));
    const drag = { ids, moving, from: new Map(), delta: [0, 0] as const, copy: false };
    const under = { id: idOf("boat"), where: "under" as const };
    const over = contourOf(from, { ...s, drag: { ...drag, over: under } });
    expect(over.map((p) => p.key)).toEqual(
      expect.arrayContaining(["w:over", "l:over", line("snow"), line("glacier")]),
    );
    // its own branch is not the contour's while it is lifted off it
    expect(over.map((p) => p.key)).not.toContain(line("ice"));
    // beside an idea: a bead on its edge, as wide as it
    const before = contourOf(from, {
      ...s,
      drag: { ...drag, over: { id: idOf("river"), where: "before" } },
    }).find((p) => p.key === "w:over");
    const river = from.boxOf(idOf("river")) as Extent;
    expect(before?.kind === "words" ? [before.box.x0, before.box.x1] : []).toEqual([
      river.x0,
      river.x1,
    ]);
  });

  it("takes the branch between two ideas on its way from one to the other, and no way where none is near", () => {
    const from = drawn();
    expect(joinOf(from, idOf("water"), idOf("blue"))?.pts).toBe(from.strokeOf(idOf("blue")));
    expect(joinOf(from, idOf("blue"), idOf("water"))?.pts).toBe(from.strokeOf(idOf("blue")));
    expect(joinOf(from, idOf("river"), idOf("rapids"))?.pts.length).toBe(2);
    expect(joinOf(from, idOf("river"), idOf("cyan"))).toBeUndefined();
  });

  it("covers every piece of it with one box", () => {
    const pieces = contourOf(drawn(), picked("blue", "sky"));
    const box = contourBox(pieces) as Extent;
    for (const p of pieces)
      if (p.kind === "words") {
        expect(box.x0).toBeLessThan(p.box.x0);
        expect(box.x1).toBeGreaterThan(p.box.x1);
      }
    expect(contourBox([])).toBeUndefined();
  });
});

describe("the room round what is selected", () => {
  const round = (from: ContourFrom, id: number) => {
    const s = { ...picked(), lead: id, picked: new Set([id]) };
    const p = contourOf(from, s)[0];
    const b = from.boxOf(id);
    if (p?.kind !== "words" || b === undefined) throw new Error(String(id));
    return { p, b, up: b.y0 - p.box.y0 + p.pad[1], down: p.box.y1 - b.y1 + p.pad[1] };
  };

  it("a line each, every idea of a tree has a third of its own size above and below it, and more across", () => {
    const from = drawn("tree", SRC, "each");
    for (const id of from.laid.at.keys()) {
      const { p, b, up, down } = round(from, id);
      for (const room of [up, down]) expect(room, String(id)).toBeGreaterThan(0.33 * EM * b.k);
      expect(p.pad[0]).toBeGreaterThan(0.4 * EM * b.k);
    }
  });

  it("is far taller than the caret among the words", () => {
    const { p, b } = round(drawn("tree", SRC, "each"), SRC.root);
    const caret = (CARET.above + CARET.below) * EM * b.k;
    expect(caret).toBeLessThan(b.y1 - b.y0);
    expect(p.box.y1 - p.box.y0 + 2 * p.pad[1]).toBeGreaterThan(1.8 * caret);
  });

  it("stands short of a word that is near and is not selected, in a list and in a web", () => {
    for (const from of [drawn("tree"), drawn("web"), drawn("web", SRC, "each")])
      for (const id of from.laid.at.keys()) {
        const { p, b, up, down } = round(from, id);
        expect(Math.min(up, down)).toBeGreaterThanOrEqual(p.pad[1] - 1e-6);
        if (ideaOf(SRC, id).ring) continue; // a ring is gone round, whatever lies by it
        for (const other of from.laid.at.keys()) {
          const o = other === id ? undefined : from.boxOf(other);
          if (o === undefined || o.x1 < b.x0 - p.pad[0] || o.x0 > b.x1 + p.pad[0]) continue;
          if (o.y0 >= b.y1 + p.pad[1]) expect(b.y1 + down).toBeLessThanOrEqual(o.y0 + 1e-6);
          if (o.y1 <= b.y0 - p.pad[1]) expect(b.y0 - up).toBeGreaterThanOrEqual(o.y1 - 1e-6);
        }
      }
  });

  it("what lies between two branches side by side is filled, and not between two far apart", () => {
    const from = drawn("tree", SRC, "each");
    const leaves = ["kayak", "river", "rapids"];
    const fills = (s: SessionLook): string[] => keys(s, from).filter((k) => k.startsWith("f:"));
    expect(fills(picked(...leaves))).toEqual([`f:${idOf("kayak")}`, `f:${idOf("river")}`]);
    expect(fills(picked("kayak", "rapids"))).toEqual([]); // the one between is not selected
    expect(fills(picked("blue", "Ocean", "ice"))).toEqual([]); // each has its own branch's room
  });
});

describe("the way between two words", () => {
  const b = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });
  it("is the gap where they face each other, or the middle of what they share", () => {
    expect(neck(b(0, 0, 10, 10), b(0, 20, 30, 30))).toEqual([
      [5, 10],
      [5, 20],
    ]);
    expect(neck(b(0, 0, 10, 10), b(20, 0, 30, 10))).toEqual([
      [10, 5],
      [20, 5],
    ]);
  });
  it("goes down the side a list lines up on", () => {
    const left = margin(b(0, 0, 40, 10), b(0, 40, 30, 50), [b(0, 20, 80, 30)], 5);
    expect(left[1]?.[0]).toBe(-5);
    const right = margin(b(40, 0, 80, 10), b(50, 40, 80, 50), [b(0, 20, 80, 30)], 5);
    expect(right[1]?.[0]).toBe(85);
  });
});
