// THE MAP'S ACTS — what the bar offers for a map in a hand: the acts on the ideas selected, the same the keys do, each
// saying its key in its tip; the whole map on the sheet again; and the map's three options (settled 2026-12-04: every
// map keeps its own): its SHAPE (a tree of long curves, or a web of words round the centre), its COLOUR (a colour a
// branch, or one ink) and its LEAVES (an idea's last words a line each, or in a list under it) — a choice each, one undo
// step. On the desk a map is a still, and the selection bar offers what it offers for any object (2026-12-16).

import type {
  ActChoice,
  HeldToolDef,
  HeldToolState,
  HeldToolStateContext,
  World,
} from "@vibefield/plugin-sdk/desk";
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
const WHOLE_GLYPH = { path: "M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15" };

const LABELS: Readonly<Record<string, string>> = {
  tree: "Tree",
  web: "Web",
  branch: "By branch",
  ink: "One ink",
  list: "In a list",
  each: "A line each",
};

/** An option as an act: a choice, the one the map is on marked, and the map set to the one taken (one undo step). */
const option = (
  id: string,
  label: string,
  glyph: { readonly path: string },
  values: readonly string[],
  fallback: string,
): HeldToolDef => {
  const now = (props: Readonly<Record<string, unknown>>): string => {
    const v = props[id];
    return typeof v === "string" && values.includes(v) ? v : fallback;
  };
  return {
    id,
    label,
    kind: "action",
    glyph,
    choices: (c): ActChoice[] => {
      const on = now(c.props());
      return values.map((v) => ({
        id: v,
        label: LABELS[v] ?? v,
        ...(v === on ? { current: true } : {}),
      }));
    },
    run: (api, taken) => {
      if (taken === undefined || !values.includes(taken.id) || now(api.props()) === taken.id)
        return;
      // the words being written land first, a step of their own
      const editor = editorOf(api.world);
      if (editor?.on() === api.entity) editor.settle();
      api.setProps({ [id]: taken.id });
    },
  };
};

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
  hint: string | undefined,
  glyph: { readonly path: string },
  run: (editor: MapEditor) => void,
): HeldToolDef => ({
  id,
  label,
  kind: "action",
  ...(hint === undefined ? {} : { hint }),
  glyph,
  // with nothing selected there is nothing for an idea's act to work on: it stands dim
  ...(id === "whole"
    ? {}
    : {
        state: (c: HeldToolStateContext): HeldToolState | undefined =>
          editorOf(c.world)?.bare(c.entity) === true ? { enabled: false } : undefined,
      }),
  run: (api) => {
    const editor = editorOf(api.world);
    if (editor === undefined) return;
    if (editor.on() !== api.entity && !editor.begin(api.entity)) return;
    run(editor);
    if (id !== "whole") editor.reveal();
  },
});

/** THE BAR'S TOOLS IN HAND: what the keys do to the ideas selected, each one press; the whole map; its three options. */
export const MAP_TOOLS: readonly HeldToolDef[] = [
  tool("under", "New idea under", "⇥", UNDER_GLYPH, (e) => e.addUnder()),
  tool("after", "New idea after", "↩", AFTER_GLYPH, (e) => e.addAfter()),
  tool("ring", "Ring", "⇧⌘E", RING_GLYPH, (e) => e.mark("ring")),
  tool("highlight", "Highlight", "⇧⌘H", HIGHLIGHT_GLYPH, (e) => e.mark("highlight")),
  tool("strike", "Strike through", "⇧⌘X", STRIKE_GLYPH, (e) => e.mark("strike")),
  tool("fold", "Fold or unfold", "Space", FOLD_GLYPH, (e) => e.fold()),
  tool("whole", "Show the whole map", undefined, WHOLE_GLYPH, (e) => e.whole()),
  option("shape", "Shape", SHAPE_GLYPH, MAP_SHAPES, "tree"),
  option("colour", "Colour", COLOUR_GLYPH, MAP_COLOURS, "branch"),
  option("leaves", "Leaves", LEAVES_GLYPH, MAP_LEAVES, "each"),
];
