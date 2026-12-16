// THE EDITOR, driven as the desk drives it — with no desk: a view over the layouts (the face of fixtures.ts) and ports
// that keep a document with a history, so every key, press and paste is witnessed down to what lands and what ⌘Z brings
// back.
import { type Entity, highlightOf, indexIn, strikeOf } from "@vibefield/plugin-sdk/desk";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type EditorPorts,
  type EditorView,
  type KeyPress,
  MapEditor,
  type PointerAt,
} from "../src/editor";
import type { Pt } from "../src/geometry";
import { layoutMap } from "../src/layout";
import type { Laid } from "../src/measure";
import {
  decodeMap,
  encodeMap,
  FOLD_BASE,
  fromOutline,
  ideaOf,
  type MapView,
  type MindMap,
  order,
  seeder,
  viewOf,
} from "../src/model";
import { readClipPiece } from "../src/outline";
import { MONO } from "./fixtures";

const E = 7 as Entity;
const SRC = "c\n  a\n    a1\n    a2\n    a3\n  b\n    b1\n      deep\n  d";

/** A desk for one map: its document (a cell, with a history), the map as laid, and the field. */
function desk(src = SRC, lists: "each" | "list" = "each") {
  let cell = encodeMap(fromOutline(src, 1));
  let committed = decodeMap(cell, 1);
  let draft: MindMap | undefined;
  const undo: string[] = [];
  const redo: string[] = [];
  const log: string[] = [];
  let field = { value: "", from: 0, to: 0 };
  let ended: string | undefined;
  let seeds: ReadonlyMap<number, Pt> | undefined;
  let laidFor: MindMap | undefined;
  let laidRev = -1;
  let rev = 0;
  let shownTo = 0;
  let wholes = 0;
  let view: MapView = viewOf(committed);
  let laid: Laid = layoutMap(view, MONO, "tree", { lists });
  const lay = (): Laid => {
    const now = draft ?? committed;
    if (laidFor !== now || laidRev !== rev) {
      view = viewOf(now);
      laid = layoutMap(view, MONO, "tree", { lists });
      laidFor = now;
      laidRev = rev;
    }
    return laid;
  };
  const box = (id: number) => {
    const L = lay();
    const m = L.measured.get(id);
    const c = L.at.get(id);
    return m === undefined || c === undefined
      ? undefined
      : { x0: c[0] - m.w / 2, y0: c[1] - m.h / 2, x1: c[0] + m.w / 2, y1: c[1] + m.h / 2, k: m.k };
  };
  const seen: EditorView = {
    committed: () => committed,
    setDraft(_e, map) {
      draft = map;
      rev += 1;
    },
    touch() {},
    ideaAt(_e, x, y) {
      for (const [id] of lay().at) {
        const b = box(id);
        if (b !== undefined && x >= b.x0 - 6 && x <= b.x1 + 6 && y >= b.y0 - 4 && y <= b.y1 + 4)
          return id;
      }
      return 0;
    },
    boxOf: (_e, id) => box(id),
    indexAt(_e, id, x, y) {
      const L = lay();
      const m = L.measured.get(id);
      const c = L.at.get(id);
      if (m === undefined || c === undefined) return 0;
      return indexIn(m.L, x - (c[0] - m.cx), y - (c[1] - m.cy), m.ink.text.length);
    },
    shown() {
      const at = lay().at;
      return order(view).filter((id) => at.has(id));
    },
    seed(_e, from) {
      seeds = from;
    },
    lists: () => lists === "list",
    reveal(_e, id) {
      shownTo = id;
    },
    whole() {
      wholes += 1;
    },
  };
  const editor = new MapEditor(seen);
  const read = (next: string): void => {
    cell = next;
    committed = decodeMap(cell, 1, committed);
    rev += 1;
    editor.outside(E);
  };
  const ports: EditorPorts = {
    commit(_e, map, opts) {
      const next = encodeMap(map);
      if (opts.undoable) {
        undo.push(cell);
        redo.length = 0;
      }
      log.push(opts.undoable ? "step" : "quiet");
      cell = next;
      committed = map;
      rev += 1;
      return true;
    },
    undo() {
      const was = undo.pop();
      if (was === undefined) return false;
      redo.push(cell);
      read(was);
      return true;
    },
    redo() {
      const next = redo.pop();
      if (next === undefined) return false;
      undo.push(cell);
      read(next);
      return true;
    },
    field(value, from, to) {
      field = { value, from, to };
    },
    fresh: seeder(5),
    ended(how) {
      ended = how;
    },
  };
  editor.attach(ports);
  const now = (): MindMap => draft ?? committed;
  const id = (text: string): number => {
    const found = order(now()).find((x) => ideaOf(now(), x).ink.text === text);
    if (found === undefined) throw new Error(`no idea ${text}`);
    return found;
  };
  const key = (k: string, mods: Partial<KeyPress> = {}): boolean =>
    editor.key({ key: k, code: mods.code ?? "", shift: false, alt: false, mod: false, ...mods });
  /** Type as the platform does: the field's range replaced by the letters, each an input. */
  const type = (letters: string): void => {
    for (const ch of letters) {
      const v = field.value.slice(0, field.from) + ch + field.value.slice(field.to);
      const at = field.from + 1;
      field = { value: v, from: at, to: at };
      editor.input(v, at);
    }
  };
  const at = (text: string, dx = 0, dy = 0): PointerAt => {
    const b = box(id(text));
    if (b === undefined) throw new Error(`${text} is not shown`);
    return {
      x: (b.x0 + b.x1) / 2 + dx,
      y: (b.y0 + b.y1) / 2 + dy,
      count: 1,
      shift: false,
      alt: false,
      mod: false,
    };
  };
  /** A point of the bare paper, far from every word. */
  const paper = (): PointerAt => ({
    x: lay().box.x1 + 300,
    y: lay().box.y1 + 300,
    count: 1,
    shift: false,
    alt: false,
    mod: false,
  });
  const click = (p: PointerAt): void => {
    editor.down(p);
    editor.up(p);
  };
  return {
    editor,
    key,
    type,
    at,
    paper,
    click,
    id,
    box,
    now,
    log,
    shownTo: () => shownTo,
    wholes: () => wholes,
    words: (): string => {
      const m = committed;
      const out: string[] = [];
      const walk = (x: number, d: number): void => {
        const i = ideaOf(m, x);
        out.push(
          `${"  ".repeat(d)}${i.brk ? "/" : ""}${i.ink.text === "" ? "_" : i.ink.text}${i.fold ? "+" : ""}${i.ring ? "*" : ""}`,
        );
        for (const k of i.kids) walk(k, d + 1);
      };
      walk(m.root, 0);
      return out.join("\n");
    },
    field: () => field,
    ended: () => ended,
    seeds: () => seeds,
    led: (): string => now().ideas.get(editor.look()?.lead ?? 0)?.ink.text ?? "nothing",
    picked: (): string[] =>
      editor
        .chosen()
        .map((x) => ideaOf(now(), x).ink.text)
        .sort(),
    shownIds: () => seen.shown(E),
    drafting: () => draft !== undefined,
  };
}

describe("the editor: an idea selected, an idea written", () => {
  let d: ReturnType<typeof desk>;
  beforeEach(() => {
    d = desk();
    d.editor.begin(E);
  });

  it("begins on the centre: its words stand selected in the field, and nothing is written", () => {
    expect(d.editor.look()).toMatchObject({ e: E, writing: false });
    expect(d.led()).toBe("c");
    expect(d.field()).toEqual({ value: "c", from: 0, to: 1 });
    expect(d.log).toEqual([]);
  });

  it("Tab makes an idea under it, written at once; Enter lands it with its words as ONE step", () => {
    d.click(d.at("a"));
    expect(d.key("Tab")).toBe(true);
    expect(d.editor.look()?.writing).toBe(true);
    expect(d.log).toEqual([]); // the new idea is a draft until it has words
    d.type("sail");
    d.key("Enter");
    expect(d.log).toEqual(["step"]);
    expect(d.words()).toContain("    a3\n    sail\n  b");
    expect(d.editor.look()?.writing).toBe(false);
    expect(d.led()).toBe("sail");
    d.key("z", { mod: true });
    expect(d.words()).toBe(desk().words());
  });

  it("Enter makes one after, ⇧Enter one before, ⌥Tab one over; an idea left empty leaves nothing", () => {
    d.click(d.at("b"));
    d.key("Enter");
    d.type("after");
    d.key("Enter");
    d.click(d.at("b"));
    d.key("Enter", { shift: true });
    d.type("before");
    d.key("Enter");
    d.click(d.at("b1"));
    d.key("Tab", { alt: true });
    d.type("over");
    d.key("Enter");
    expect(d.words()).toBe(
      "c\n  a\n    a1\n    a2\n    a3\n  before\n  b\n    over\n      b1\n        deep\n  after\n  d",
    );
    const steps = d.log.length;
    d.click(d.at("d"));
    d.key("Enter");
    d.key("Enter"); // an empty idea, a line each: there is no list to start
    d.key("Escape");
    expect(d.log.length).toBe(steps);
    expect(d.led()).toBe("d");
    expect(d.drafting()).toBe(false);
  });

  it("Tab on a written idea finishes it and makes one under it; ⌫ on an empty idea takes it back", () => {
    d.click(d.at("d"));
    d.key("Tab");
    d.type("one");
    d.key("Tab");
    d.type("two");
    d.key("Enter");
    expect(d.words()).toContain("  d\n    one\n      two");
    d.key("Enter");
    expect(d.editor.look()?.writing).toBe(true);
    d.key("Backspace");
    expect(d.editor.look()?.writing).toBe(true);
    expect(d.led()).toBe("two");
  });

  it("typing on a selected idea writes over it; a second without a key lands it; Esc puts back what it said", () => {
    d.click(d.at("a2"));
    d.type("new");
    expect(d.editor.look()?.writing).toBe(true);
    expect(d.led()).toBe("new");
    expect(d.log).toEqual([]);
    d.editor.idle();
    expect(d.log).toEqual(["step"]);
    expect(d.words()).toContain("    new\n");
    d.type("er");
    d.key("Escape");
    expect(d.words()).toContain("    a2\n");
    expect(d.editor.look()?.writing).toBe(false);
    expect(d.led()).toBe("a2");
    // ⌘Z writes the new words again
    d.key("z", { mod: true });
    expect(d.words()).toContain("    new\n");
  });

  it("F2 and ⌘Enter write in the idea; ↩ on an empty idea among leaves in lists starts a new list", () => {
    d = desk(SRC, "list");
    d.editor.begin(E);
    d.click(d.at("a2"));
    d.key("F2");
    expect(d.editor.look()).toMatchObject({ writing: true, sel: [2, 2] });
    d.key("Enter");
    d.key("Enter", { mod: true });
    expect(d.editor.look()?.writing).toBe(true);
    d.key("Enter");
    d.key("Enter"); // a new idea after a2
    d.key("Enter"); // empty: it starts a list
    d.type("x");
    d.key("Enter");
    expect(d.words()).toContain("    a2\n    /x\n    a3");
  });

  it("⇧Tab moves it out a level, the writing going on", () => {
    d.click(d.at("deep"));
    expect(d.key("Tab", { shift: true })).toBe(true);
    expect(d.words()).toContain("  b\n    b1\n    deep\n  d");
    d.click(d.at("a"));
    d.key("Tab", { shift: true });
    expect(d.words()).toContain("c\n  a\n");
  });

  it("⌫ takes the ideas selected with what stands under them; ⌘⌫ only them; ⌘Z brings them back", () => {
    d.click(d.at("b"));
    d.key("Backspace");
    expect(d.words()).toBe("c\n  a\n    a1\n    a2\n    a3\n  d");
    expect(d.led()).toBe("a");
    d.key("z", { mod: true });
    expect(d.words()).toBe(desk().words());
    d.click(d.at("b"));
    d.key("Backspace", { mod: true });
    expect(d.words()).toBe("c\n  a\n    a1\n    a2\n    a3\n  b1\n    deep\n  d");
    // the centre stays
    d.click(d.at("c"));
    const steps = d.log.length;
    d.key("Delete");
    expect(d.log.length).toBe(steps);
  });

  it("the arrows walk to the nearest idea that way, the idea's own family first; ⇧ adds it", () => {
    d.click(d.at("a2"));
    d.key("ArrowUp");
    expect(d.led()).toBe("a1");
    d.key("ArrowDown");
    d.key("ArrowDown", { shift: true });
    expect(d.picked()).toEqual(["a2", "a3"]);
    expect(d.led()).toBe("a3");
    d.key("Escape");
    expect(d.ended()).toBe("esc");
    expect(d.editor.look()).toBeUndefined();
  });

  it("⌘A selects every idea shown, ⌥⌘A the ideas under the one leading", () => {
    d.key("a", { mod: true, code: "KeyA" });
    expect(d.editor.chosen()).toHaveLength(9);
    d.click(d.at("a"));
    d.key("å", { mod: true, alt: true, code: "KeyA" });
    expect(d.picked()).toEqual(["a1", "a2", "a3"]);
  });

  it("⌘↑ ⌘↓ move the ideas selected among the ones beside them; ⌘D copies them beside themselves", () => {
    d.click(d.at("a3"));
    d.key("ArrowUp", { mod: true });
    expect(d.words()).toContain("    a1\n    a3\n    a2");
    d.click(d.at("b"));
    d.key("d", { mod: true });
    expect(d.words()).toBe(
      "c\n  a\n    a1\n    a3\n    a2\n  b\n    b1\n      deep\n  b\n    b1\n      deep\n  d",
    );
    expect(d.led()).toBe("b");
  });

  it("Space folds what stands under it — no undo step — and its count is shown in its place", () => {
    d.click(d.at("b"));
    d.key(" ");
    expect(d.log).toEqual(["quiet"]);
    expect(d.words()).toContain("  b+\n");
    expect(d.shownIds()).toContain(FOLD_BASE + d.id("b"));
    expect(d.shownIds()).not.toContain(d.id("deep"));
    // a press on the count unfolds it
    const b = d.box(FOLD_BASE + d.id("b"));
    if (b === undefined) throw new Error("no count");
    d.click({
      x: (b.x0 + b.x1) / 2,
      y: (b.y0 + b.y1) / 2,
      count: 1,
      shift: false,
      alt: false,
      mod: false,
    });
    expect(d.words()).toContain("  b\n    b1");
  });

  it("the marks' keys: a ring round the ideas selected, a line and the highlighter on their words or the letters selected", () => {
    d.click(d.at("a1"));
    d.key("e", { mod: true, shift: true });
    expect(d.words()).toContain("a1*");
    d.key("h", { mod: true, shift: true });
    expect(highlightOf(ideaOf(d.now(), d.id("a1")).ink.marks[0] ?? 0)).toBe(1);
    // while writing, on the letters selected alone, landed with the writing
    d.click(d.at("deep"));
    d.key("F2");
    d.editor.moved(0, 2);
    const steps = d.log.length;
    d.key("x", { mod: true, shift: true });
    expect(d.log.length).toBe(steps);
    d.key("Enter");
    const marks = ideaOf(d.now(), d.id("deep")).ink.marks;
    expect([strikeOf(marks[0] ?? 0), strikeOf(marks[1] ?? 0), strikeOf(marks[2] ?? 0)]).toEqual([
      1, 1, 0,
    ]);
  });
});

describe("the editor: what is on now, for the bar's switches", () => {
  let d: ReturnType<typeof desk>;
  beforeEach(() => {
    d = desk();
    d.editor.begin(E);
  });
  const OFF = { ring: false, highlight: false, strike: false };

  it("says a mark is on while every idea selected has it, and follows the selection", () => {
    d.click(d.at("a"));
    expect(d.editor.now(E)).toEqual({ ...OFF, fold: false });
    d.editor.mark("ring");
    d.editor.mark("highlight");
    expect(d.editor.now(E)).toEqual({ ...OFF, ring: true, highlight: true, fold: false });
    d.editor.choose([d.id("a"), d.id("b")]);
    expect(d.editor.now(E)).toMatchObject({ ring: false, highlight: false });
    d.editor.mark("ring");
    expect(d.editor.now(E)).toMatchObject({ ring: true, highlight: false });
  });

  it("says whether the ideas selected are folded, and nothing of a fold where none has an idea under it", () => {
    d.click(d.at("a"));
    d.editor.fold();
    expect(d.editor.now(E)?.fold).toBe(true);
    d.click(d.at("d"));
    expect(d.editor.now(E)?.fold).toBeUndefined();
  });

  it("says nothing of another map, or of one put down", () => {
    expect(d.editor.now(((E as number) + 1) as Entity)).toBeUndefined();
    d.editor.leave("blur");
    expect(d.editor.now(E)).toBeUndefined();
  });
});

describe("the editor: the clipboard", () => {
  it("a copy is three: the words as a Markdown list, a rich list, and the branch itself", () => {
    const d = desk();
    d.editor.begin(E);
    d.click(d.at("b"));
    const c = d.editor.copy();
    expect(c?.text).toBe("- b\n  - b1\n    - deep");
    expect(c?.html).toContain("<ul><li>b<ul><li>b1");
    expect(readClipPiece(c?.piece)?.map?.[0]?.kids[0]?.text).toBe("b1");
    // the ideas alone
    expect(d.editor.copy(true)?.text).toBe("- b");
  });

  it("a paste goes under the idea leading, last, and what was laid is selected: one step", () => {
    const d = desk();
    d.editor.begin(E);
    d.click(d.at("b"));
    const c = d.editor.copy();
    d.click(d.at("d"));
    const n = d.editor.paste({ text: c?.text ?? "", piece: readClipPiece(c?.piece) });
    expect(n).toBe(3);
    expect(d.words()).toContain("  d\n    b\n      b1\n        deep");
    expect(d.log).toEqual(["step"]);
    // text from another app: its lines as ideas
    expect(d.editor.paste({ text: "- x\n  - y" })).toBe(2);
    // and a rich list wins over its own plain words
    expect(d.editor.paste({ text: "p q", html: "<ul><li>p</li><li>q</li></ul>" })).toBe(2);
    expect(d.picked()).toEqual(["p", "q"]);
  });

  it("while writing, a paste is words at the caret, in one line; a cut takes the letters selected", () => {
    const d = desk();
    d.editor.begin(E);
    d.click(d.at("a2"));
    d.key("F2");
    expect(d.editor.paste({ text: " and\nmore " })).toBe(1);
    expect(d.led()).toBe("a2 and more ");
    d.editor.moved(0, 3);
    expect(d.editor.copy()?.text).toBe("a2 ");
    d.editor.cut();
    expect(d.led()).toBe("and more ");
    d.key("Enter");
    expect(d.words()).toContain("    and more \n");
  });

  it("a cut of ideas takes them away once their copy is made; the centre is never cut", () => {
    const d = desk();
    d.editor.begin(E);
    d.click(d.at("a"));
    expect(d.editor.copy()?.text.split("\n")).toHaveLength(4);
    d.editor.cut();
    expect(d.words()).toBe("c\n  b\n    b1\n      deep\n  d");
    d.click(d.at("c"));
    const steps = d.log.length;
    d.editor.cut();
    expect(d.log.length).toBe(steps);
  });
});

describe("the editor: the pointer", () => {
  let d: ReturnType<typeof desk>;
  beforeEach(() => {
    d = desk();
    d.editor.begin(E);
  });

  it("a click selects; a click on the idea selected writes there, the caret where it fell; two clicks write at once", () => {
    d.click(d.at("a2"));
    expect(d.editor.look()).toMatchObject({ writing: false });
    d.click(d.at("a2", 12));
    expect(d.editor.look()).toMatchObject({ writing: true, sel: [2, 2] });
    d.click({ ...d.at("b"), count: 2 });
    expect(d.editor.look()?.writing).toBe(true);
    expect(d.led()).toBe("b");
  });

  it("in the words being written: two clicks take a word, three the idea, a drag selects letters", () => {
    d.click(d.at("deep"));
    d.key("F2");
    d.type(" sea");
    d.editor.down({ ...d.at("deep sea", -30), count: 2 });
    expect(d.field()).toMatchObject({ from: 0, to: 4 });
    d.editor.down({ ...d.at("deep sea"), count: 3 });
    expect(d.field()).toMatchObject({ from: 0, to: 8 });
    const p = d.at("deep sea", -44);
    d.editor.down(p);
    d.editor.move({ ...p, x: p.x + 400 });
    d.editor.up({ ...p, x: p.x + 400 });
    expect(d.field()).toMatchObject({ from: 0, to: 8 });
  });

  it("⌘-click takes an idea in or out; ⇧-click takes the ideas beside it", () => {
    d.click(d.at("a1"));
    d.click({ ...d.at("d"), mod: true });
    expect(d.picked()).toEqual(["a1", "d"]);
    d.click({ ...d.at("a1"), mod: true });
    expect(d.picked()).toEqual(["d"]);
    d.click(d.at("a1"));
    d.click({ ...d.at("a3"), shift: true });
    expect(d.picked()).toEqual(["a1", "a2", "a3"]);
    expect(d.led()).toBe("a3");
  });

  it("a drag on the bare paper draws a box: the ideas it touches are selected", () => {
    const a1 = d.box(d.id("a1"));
    const a3 = d.box(d.id("a3"));
    if (a1 === undefined || a3 === undefined) throw new Error("not laid");
    const from: PointerAt = {
      x: a1.x1 + 40,
      y: a1.y0 + 2,
      count: 1,
      shift: false,
      alt: false,
      mod: false,
    };
    d.editor.down(from);
    d.editor.move({ ...from, x: a3.x0 + 2, y: a3.y1 + 2 });
    expect(d.editor.look()?.box?.ids.length).toBe(3);
    d.editor.up({ ...from, x: a3.x0 + 2, y: a3.y1 + 2 });
    expect(d.picked()).toEqual(["a1", "a2", "a3"]);
    expect(d.editor.look()?.box).toBeUndefined();
  });

  it("a click on the bare paper leaves nothing selected; an arrow selects the idea last selected again", () => {
    d.click(d.at("a2"));
    d.click(d.paper());
    expect(d.editor.look()).toMatchObject({ lead: 0, writing: false });
    expect(d.editor.look()?.picked.size).toBe(0);
    expect(d.field()).toEqual({ value: "", from: 0, to: 0 });
    expect(d.editor.bare(E)).toBe(true);
    d.key("ArrowDown");
    expect(d.led()).toBe("a2");
    expect(d.editor.bare(E)).toBe(false);
    // and a click on an idea selects it, as ever
    d.click(d.paper());
    d.click(d.at("b"));
    expect(d.led()).toBe("b");
    expect(d.editor.look()?.writing).toBe(false);
  });

  it("a click on the bare paper lands what was being written; an idea just made and left empty goes", () => {
    d.click(d.at("d"));
    d.key("Tab");
    d.type("sail");
    d.click(d.paper());
    expect(d.led()).toBe("nothing");
    expect(d.words()).toContain("  d\n    sail");
    expect(d.log).toEqual(["step"]);
    d.click(d.at("b"));
    d.key("Enter");
    d.click(d.paper());
    expect(d.log).toEqual(["step"]);
    expect(d.drafting()).toBe(false);
    d.key("ArrowUp"); // the idea it was made from
    expect(d.led()).toBe("b");
  });

  it("with nothing selected no key of an idea's does anything, and none is the browser's to act on", () => {
    d.click(d.at("a"));
    d.click(d.paper());
    const was = d.words();
    for (const k of ["Tab", "Enter", "F2", "Backspace", "Delete", " "])
      expect(d.key(k), k).toBe(true);
    d.key("e", { mod: true, shift: true });
    d.key("d", { mod: true });
    d.key("ArrowUp", { mod: true });
    d.type("xyz");
    d.editor.cut();
    expect(d.field()).toEqual({ value: "", from: 0, to: 0 });
    expect(d.editor.copy()).toBeUndefined();
    expect([d.words(), d.log, d.led(), d.drafting()]).toEqual([was, [], "nothing", false]);
    // a paste has somewhere to go: under the centre
    expect(d.editor.paste({ text: "x" })).toBe(1);
    expect(d.words()).toBe(`${was}\n  x`);
    expect(d.led()).toBe("x");
    d.click(d.paper());
    d.key("a", { mod: true, code: "KeyA" });
    expect(d.editor.chosen()).toHaveLength(10);
    d.click(d.paper());
    d.key("Escape");
    expect(d.ended()).toBe("esc");
  });

  it("⇧ keeps what is selected; a box with nothing in it, and ⌘-click on the one idea selected, leave nothing", () => {
    d.click(d.at("a1"));
    d.click({ ...d.paper(), shift: true });
    expect(d.picked()).toEqual(["a1"]);
    const p = d.paper();
    d.editor.down(p);
    d.editor.move({ ...p, x: p.x + 60, y: p.y + 60 });
    d.editor.up({ ...p, x: p.x + 60, y: p.y + 60 });
    expect(d.led()).toBe("nothing");
    d.click(d.at("a1"));
    d.click({ ...d.at("a1"), mod: true });
    expect(d.led()).toBe("nothing");
    d.click({ ...d.at("d"), mod: true });
    expect(d.picked()).toEqual(["d"]);
  });

  it("nothing selected stays so through a press on the bar, and an undo under it", () => {
    d.click(d.at("d"));
    d.key("Backspace");
    d.click(d.paper());
    d.key("z", { mod: true });
    expect(d.words()).toBe(desk().words());
    expect(d.led()).toBe("nothing");
    d.editor.ended(); // the field taken
    expect(d.editor.bare(E)).toBe(true);
    d.editor.begin(E);
    expect(d.led()).toBe("nothing");
    // put down and opened again, it begins at its centre
    d.editor.ended();
    d.editor.forget();
    expect(d.editor.bare(E)).toBe(false);
    d.editor.begin(E);
    expect(d.led()).toBe("c");
  });

  it("a drag carries an idea with what stands under it: onto an idea it goes under it, one step", () => {
    const p = d.at("b");
    const to = d.at("d");
    d.editor.down(p);
    d.editor.move({ ...p, x: p.x + 10, y: p.y + 10 });
    expect(d.editor.look()?.drag?.moving.size).toBe(3);
    d.editor.move(to);
    expect(d.editor.look()?.drag?.over).toEqual({ id: d.id("d"), where: "under" });
    d.editor.up(to);
    expect(d.words()).toBe("c\n  a\n    a1\n    a2\n    a3\n  d\n    b\n      b1\n        deep");
    expect(d.log).toEqual(["step"]);
    expect(d.led()).toBe("b");
    expect(d.seeds()?.has(d.id("b"))).toBe(true);
  });

  it("at an idea's top or bottom edge it goes before or after it; ⌥ lays a copy; on nothing it goes home", () => {
    const p = d.at("a3");
    const edge = d.box(d.id("a1"));
    if (edge === undefined) throw new Error("not laid");
    d.editor.down(p);
    d.editor.move({ ...p, y: p.y - 12 });
    d.editor.move({ ...p, x: (edge.x0 + edge.x1) / 2, y: edge.y0 - 2 });
    expect(d.editor.look()?.drag?.over).toEqual({ id: d.id("a1"), where: "before" });
    d.editor.up({ ...p, x: (edge.x0 + edge.x1) / 2, y: edge.y0 - 2 });
    expect(d.words()).toContain("  a\n    a3\n    a1\n    a2");
    // a copy
    const q = d.at("d");
    const b = d.at("b");
    d.editor.down(q);
    d.editor.move({ ...q, x: q.x + 9, y: q.y + 9, alt: true });
    d.editor.move({ ...b, alt: true });
    d.editor.up({ ...b, alt: true });
    expect(d.words()).toContain("  b\n    b1\n      deep\n    d\n  d");
    // on nothing: nothing lands
    const steps = d.log.length;
    const r = d.at("a2");
    d.editor.down(r);
    d.editor.move({ ...r, x: r.x + 2000, y: r.y + 2000 });
    d.editor.up({ ...r, x: r.x + 2000, y: r.y + 2000 });
    expect(d.log.length).toBe(steps);
    expect(d.editor.look()?.drag).toBeUndefined();
  });

  it("several selected drag together; the centre never drags; an idea is never dropped under itself", () => {
    d.click(d.at("a1"));
    d.click({ ...d.at("a2"), mod: true });
    const p = d.at("a2");
    const to = d.at("d");
    d.editor.down(p);
    d.editor.move({ ...p, x: p.x + 8, y: p.y + 8 });
    d.editor.move(to);
    d.editor.up(to);
    expect(d.words()).toContain("  d\n    a1\n    a2");
    const c = d.at("c");
    d.editor.down(c);
    d.editor.move({ ...c, x: c.x + 30 });
    expect(d.editor.look()?.drag).toBeUndefined();
    d.editor.up({ ...c, x: c.x + 30 });
    const b = d.at("b");
    const deep = d.at("deep");
    d.editor.down(b);
    d.editor.move({ ...b, y: b.y + 9 });
    d.editor.move(deep);
    expect(d.editor.look()?.drag?.over).toBeUndefined();
    d.key("Escape");
    expect(d.editor.look()?.drag).toBeUndefined();
  });

  it("brings the idea the keys and the words work onto the sheet, and leaves the view to the pointer", () => {
    d.click(d.at("a1"));
    expect(d.shownTo()).toBe(0);
    d.key("ArrowDown");
    expect(d.shownTo()).toBe(d.id("a2"));
    d.key("Tab");
    d.type("new");
    expect(d.shownTo()).toBe(d.editor.look()?.lead);
    d.editor.whole();
    expect(d.wholes()).toBe(1);
  });
});

describe("the editor: the document moves under it", () => {
  it("an undo that takes the idea leading away selects the centre; a draft is carried onto the map as it now stands", () => {
    const d = desk();
    d.editor.begin(E);
    d.click(d.at("d"));
    d.key("Tab");
    d.type("made");
    d.key("Enter");
    expect(d.led()).toBe("made");
    d.key("z", { mod: true });
    expect(d.led()).toBe("c");
    d.key("z", { mod: true, shift: true });
    expect(d.words()).toContain("  d\n    made");
  });

  it("the pen put down lands what was being written, and the session is over", () => {
    const d = desk();
    d.editor.begin(E);
    d.click(d.at("d"));
    d.type("done");
    d.editor.ended();
    expect(d.words()).toContain("  done");
    expect(d.editor.look()).toBeUndefined();
    expect(d.log).toEqual(["step"]);
  });
});
