// THE MAP'S ACTS — what the bar offers for a map in a hand: the acts on the ideas selected, the same the keys do, each
// saying its key in its tip; the whole map on the sheet again; and the map's three options (settled 2026-12-04: every
// map keeps its own): its SHAPE (a tree of long curves, or a web of words round the centre), its COLOUR (a colour a
// branch, or one ink) and its LEAVES (an idea's last words a line each, or in a list under it) — a choice each, one undo
// step. On the desk a map is a still, and the selection bar offers what it offers for any object (2026-12-16).
//
// Each option's two settings stand on the bar, drawn, and the map wears one while it is pointed at (ICE I67, I68). A RING, a
// HIGHLIGHT, a STRIKE and a FOLD are switches, lit while every idea they act on has it (2026-12-16; the bar's OM-D7).

import type {
  ActChoice,
  HeldGlyph,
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
/** Two arrows meeting at a line (it was a plus, which says to add). */
const FOLD_GLYPH = { path: "M8 4l4 4 4-4M8 20l4-4 4 4M5 12h14" };
const WHOLE_GLYPH = { path: "M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15" };

/** Each setting as it is drawn on the bar; the colours are painted (theme.ts `optionPaints`). */
const DRAWN: Readonly<Record<string, { readonly path: string }>> = {
  tree: {
    path: "M9.5 12h5M14.5 12c2.5 0 2.5-6 5-6h2M14.5 12c2.5 0 2.5 6 5 6h2M9.5 12c-2.5 0-2.5-6-5-6h-2M9.5 12c-2.5 0-2.5 6-5 6h-2",
  },
  web: {
    path: "M9.5 12h5M9 4.5h6M9 19.5h6M12 9v-1.5M12 15v1.5M2.5 9.5h3.5M2.5 14.5h3.5M18 9.5h3.5M18 14.5h3.5",
  },
  list: { path: "M3.5 4.5h8M5.5 7.5c0 2 1 3 3 3M10 10.5h10M10 14.5h7M10 18.5h9" },
  each: { path: "M3 12h5M10 10.2l2.6-3.4M10 12h3M10 13.8l2.6 3.4M15 5.5h6M15 12h6M15 18.5h6" },
};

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
        ...(DRAWN[v] === undefined ? {} : { glyph: DRAWN[v] }),
        tries: { props: { [id]: v } },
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

/** What an act on the ideas says now: dim with nothing it could work on, and lit, for one that is on or off, while it is on. */
const toolNow = (id: string, c: HeldToolStateContext): HeldToolState | undefined => {
  const editor = editorOf(c.world);
  const now = editor?.now(c.entity);
  const on = now?.[id as keyof typeof now];
  const dim =
    editor?.bare(c.entity) === true || (id === "fold" && now !== undefined && on === undefined);
  const switches = SWITCHES.has(id);
  if (!dim && !switches) return undefined;
  return { ...(dim ? { enabled: false } : {}), ...(switches ? { pressed: on === true } : {}) };
};
/** The acts that are on or off. */
const SWITCHES: ReadonlySet<string> = new Set(["ring", "highlight", "strike", "fold"]);

const tool = (
  id: string,
  label: string,
  hint: string | undefined,
  glyph: HeldGlyph,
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
    : { state: (c: HeldToolStateContext): HeldToolState | undefined => toolNow(id, c) }),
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
  tool("highlight", "Highlight", "⇧⌘H", "highlighter", (e) => e.mark("highlight")),
  tool("strike", "Strike", "⇧⌘X", "strike", (e) => e.mark("strike")),
  tool("fold", "Fold", "Space", FOLD_GLYPH, (e) => e.fold()),
  tool("whole", "Show the whole map", undefined, WHOLE_GLYPH, (e) => e.whole()),
  option("shape", "Shape", SHAPE_GLYPH, MAP_SHAPES, "tree"),
  option("colour", "Colour", COLOUR_GLYPH, MAP_COLOURS, "branch"),
  option("leaves", "Leaves", LEAVES_GLYPH, MAP_LEAVES, "each"),
];
