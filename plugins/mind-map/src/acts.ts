// THE MAP'S ACTS — what the selection bar offers for a map lying on the desk, and what the held bar offers for one in
// a hand. On the desk, each map's three options (settled 2026-12-04: every map keeps its own): its SHAPE (a tree of
// long curves, or a web of words round the centre), its COLOUR (a colour a branch, or one ink) and its LEAVES (an
// idea's last words in a list under it, or a line each) — a choice each, one undo step. In a hand, the acts on the
// ideas selected, the same the keys do; each says its key in its tip.

import type { ActChoice, HeldToolDef, MenuActionDef, World } from "@vibefield/plugin-sdk/desk";
import { cellOf } from "./cells";
import type { MapEditor } from "./editor";
import { MAP_COLOURS, MAP_LEAVES, MAP_SHAPES } from "./ids";

const SHAPE_GLYPH = {
  path: "M4 12 H9 M9 12 C13 12 12 6 17 6 H20 M9 12 C13 12 12 18 17 18 H20 M9 12 H20",
};
const COLOUR_GLYPH = { path: "M12 4 C8 9 6 12 6 15 A6 6 0 0 0 18 15 C18 12 16 9 12 4 Z" };
const LEAVES_GLYPH = { path: "M5 7 H9 M12 7 H20 M12 12 H20 M12 17 H20 M9 7 V17 H12" };
const UNDER_GLYPH = { path: "M5 7 H12 M12 7 V16 H16 M16 16 H20 M18 14 V18" };
const AFTER_GLYPH = { path: "M5 8 H14 M5 16 H12 M17 14 V18 M15 16 H19" };
const RING_GLYPH = { path: "M5 12 C5 7 19 7 19 12 C19 17 5 17 5 12 Z" };
const HIGHLIGHT_GLYPH = { path: "M6 17 H18 M8 13 L14 5 L18 8 L12 16 Z" };
const STRIKE_GLYPH = { path: "M5 12 H19 M8 7 H16 M8 17 H16" };
const FOLD_GLYPH = { path: "M12 5 V19 M5 12 H19" };

const LABELS: Readonly<Record<string, string>> = {
  tree: "Tree",
  web: "Web",
  branch: "By branch",
  ink: "One ink",
  list: "In a list",
  each: "A line each",
};

/** An option's choices now: one a value, the one every selected map is on marked. */
const choicesOf =
  (prop: string, values: readonly string[], fallback: string) =>
  (c: {
    readonly entities: readonly number[];
    props(e: number): Readonly<Record<string, unknown>>;
  }): ActChoice[] => {
    const now = c.entities.map((e) => {
      const v = c.props(e)[prop];
      return typeof v === "string" && values.includes(v) ? v : fallback;
    });
    const all = now.every((v) => v === now[0]) ? now[0] : undefined;
    return values.map((v) => ({
      id: v,
      label: LABELS[v] ?? v,
      ...(v === all ? { current: true } : {}),
    }));
  };

/** An option as an act: a choice, and the selected maps set to the one taken (one undo step). */
const option = (
  id: string,
  label: string,
  glyph: { readonly path: string },
  values: readonly string[],
  fallback: string,
): MenuActionDef => ({
  id,
  label,
  glyph,
  choices: choicesOf(id, values, fallback) as NonNullable<MenuActionDef["choices"]>,
  run: (api, taken) => {
    if (taken === undefined || !values.includes(taken.id)) return;
    const cell = cellOf(id);
    if (cell === undefined) return;
    // the maps not on it already, written in ONE transaction: one undo step however many are selected (a map's
    // `setProps` is a transaction of its own, and a transaction does not nest)
    const writes = api.entities.filter((e) => api.props(e)[id] !== taken.id);
    if (writes.length === 0) return;
    api.transact((tx) => {
      for (const e of writes)
        tx.edit(e).set(cell, { ...(api.world.get(e, cell) ?? {}), [id]: taken.id });
    });
  },
});

/** THE SELECTION BAR'S ACTS: Shape, Colour, Leaves. */
export const MAP_ACTS: readonly MenuActionDef[] = [
  option("shape", "Shape", SHAPE_GLYPH, MAP_SHAPES, "tree"),
  option("colour", "Colour", COLOUR_GLYPH, MAP_COLOURS, "branch"),
  option("leaves", "Leaves", LEAVES_GLYPH, MAP_LEAVES, "list"),
];

/** The editors by the world they work in — what a held tool's act (handed the world and the object) reaches. */
const editors = new WeakMap<World, MapEditor>();
export const setEditor = (world: World, editor: MapEditor | undefined): void => {
  if (editor === undefined) editors.delete(world);
  else editors.set(world, editor);
};
export const editorOf = (world: World): MapEditor | undefined => editors.get(world);

const tool = (
  id: string,
  label: string,
  hint: string,
  glyph: { readonly path: string },
  run: (editor: MapEditor) => void,
): HeldToolDef => ({
  id,
  label,
  kind: "action",
  hint,
  glyph,
  run: (api) => {
    const editor = editorOf(api.world);
    if (editor === undefined) return;
    if (editor.on() !== api.entity && !editor.begin(api.entity)) return;
    run(editor);
  },
});

/** THE HELD BAR'S TOOLS: what the keys do to the ideas selected, each one press. */
export const MAP_TOOLS: readonly HeldToolDef[] = [
  tool("under", "New idea under", "⇥", UNDER_GLYPH, (e) => e.addUnder()),
  tool("after", "New idea after", "↩", AFTER_GLYPH, (e) => e.addAfter()),
  tool("ring", "Ring", "⇧⌘E", RING_GLYPH, (e) => e.mark("ring")),
  tool("highlight", "Highlight", "⇧⌘H", HIGHLIGHT_GLYPH, (e) => e.mark("highlight")),
  tool("strike", "Strike through", "⇧⌘X", STRIKE_GLYPH, (e) => e.mark("strike")),
  tool("fold", "Fold or unfold", "Space", FOLD_GLYPH, (e) => e.fold()),
];
