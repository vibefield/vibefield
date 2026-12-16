import type { HeldGlyph } from "@vibecook/ice";
import type { HeldAnchor, HeldSlot } from "@vibecook/ice/desk";
import { MAKE_WORDS } from "../../../frame/cards/cards-words";
import { choiceOnBar, isChoice } from "./bar-choice";
import { spellKey } from "./bar-keys";
import {
  type ChoiceCell,
  choiceCell,
  type DeskCell,
  type DeskKeys,
  DOWNLOAD_CELL,
  type MenuRow,
  makeCardTip,
  restGroups,
  type TrackCell,
  tipOf,
} from "./bar-model";

/** The hand as the anchor carries it (`SelectionAnchor["held"]`) and one of its slots — id, label, kind, hint, glyph,
 * swatch, plain data: ICE's own `HeldAnchor` and `HeldSlot`, exported from `@vibecook/ice/desk` since desk.5 (I36), handed
 * on here to the bar and the catalog's plates. */
export type { HeldAnchor, HeldSlot };

// THE TOOLS IN HAND (DK-12; DESIGN.md §8 "Tools in hand"; MC-D4, MC-D9; R2, R13; ICE I20, I22). Pure: what the bar
// says while an object is IN HAND — the anchor's `held` (`HeldAnchor`: the kind's slots, the mode in hand, its word)
// — in the canon's order: Make a card · rule · the kind's tools · what the kind says · rule · Done. The tools are the anchor's
// slots IN THEIR DECLARED ORDER, never regrouped (R13), a 6 gap where the run changes between PAGES, INKS, TOOLS and the
// HISTORY; each is used through `ops.useHeldTool(id)`. What a slot looks like is read off its data alone:
//   a MODE WITH A SWATCH (ICE's pens, the whiteboard's markers) is a DOT in the slot's own ink;
//   a MODE WITHOUT ONE (the eraser, the calendar's pen) a 32 cell, the inverted solid while it is the one in hand;
//   an ACTION (undo, today, a page) a 32 cell — a SWITCH where its kind says `pressed` (ICE I67: the clock's seconds hand), lit
//   while it is on;
//   a slot with no `kind` (declared only) waits, faint by ink;
//   a slot its kind says is DISABLED NOW (ICE I49 — ‹ with no history, Undo with nothing to undo) is dim the same
//   way, `aria-disabled`, and its press does nothing — it keeps its look, and comes live again when the kind says so;
//   an ACTION THAT IS A CHOICE (ICE I62) is the bar's own: its settings in a track, or a button that opens its menu (OM-D6,
//   2026-12-16). What a track leaves out (a pane's Turn and Custom size) waits in a MORE of the hand's own, after the tools, drawn
//   only when something does.
// Its glyph is drawn by §13's table through the bar's one path renderer (KindGlyph); a slot with neither a glyph nor
// a swatch shows its label (R3). What the kind says is ONE slot past a rule — the string carries no position (R13) — and
// a kind that says none shows none. An image in hand offers Download…, the host's own act, as its bar on the desk does. Done puts it
// down (`ops.putDown()`). A rule stands between two things, never beside another rule.

/** A slot's run — where the 6 gap falls (§8: "where the run changes between pages, inks, tools and the history"). */
export type HandRun = "page" | "ink" | "tool" | "history";

/** What a slot looks like on the bar. */
export type HandLook = "dot" | "mode" | "action" | "faint";

/** A tool done, or taken up: a dot, a mode, an action. */
export interface ToolCell {
  readonly kind: "tool";
  readonly id: string;
  readonly label: string;
  /** The tooltip the frame's way: the label and the slot's hint ("Felt pen  1", "Eraser  E"). */
  readonly tip: string;
  readonly look: HandLook;
  readonly glyph: HeldGlyph | undefined;
  /** A dot's ink (CSS, the kind's own look). */
  readonly swatch: string | undefined;
  /** The mode in hand (`HeldAnchor.active`), or a switch its kind says is on: the dot's ring, the cell's inverted solid. */
  readonly on: boolean;
  /** It is on or off, and says which (`aria-pressed`): a mode, or a switch. */
  readonly presses: boolean;
  readonly run: HandRun;
  /** The run changed here: a 6 gap before it (the row's 2 and 4 of its own). */
  readonly gap: boolean;
  /** Its kind says it is disabled now (ICE I49): dim, `aria-disabled`, its press nothing. */
  readonly disabled: boolean;
}

export type HandCell =
  /** Make a card — the bar's one word, as on the bar over a selection: the object IN HAND dealt as ONE card, the object
   * staying in hand (HN-D3; plan addendum (50)). */
  | { readonly kind: "copy"; readonly label: string; readonly tip: string }
  | { readonly kind: "rule"; readonly at: "lead" | "said" | "end" }
  | ToolCell
  /** A tool that is a choice, as the bar over a selection shows an act that is one. */
  | ((TrackCell | ChoiceCell) & { readonly gap: boolean })
  /** Download…, an image's (the host's own act). */
  | DeskCell
  /** The hand's More: what its tracks left out. */
  | { readonly kind: "more"; readonly label: string; readonly tip: string }
  /** The kind's word in hand (I22 — "Page 1", "September", the clock's time). */
  | { readonly kind: "readout"; readonly text: string }
  /** Done — VibeField's primary at 32, putting the object down. */
  | { readonly kind: "done"; readonly label: string; readonly tip: string };

/** ICE's names for a page or a month turned (§13: `chevron`, turned 180 to go back) — the slots that are PAGES. */
const PAGE_GLYPHS: ReadonlySet<string> = new Set(["chevron", "chevron-left"]);
/** …and for a step of the document's history. */
const HISTORY_GLYPHS: ReadonlySet<string> = new Set(["undo", "redo"]);

/** A slot's run: an INK is a mode with a swatch; a PAGE wears §13's chevron (a page or a month); undo and redo are the HISTORY; the
 * rest are TOOLS. */
export function runOf(slot: HeldSlot): HandRun {
  if (slot.kind === "mode" && slot.swatch !== undefined) return "ink";
  if (typeof slot.glyph !== "string") return "tool";
  if (PAGE_GLYPHS.has(slot.glyph)) return "page";
  return HISTORY_GLYPHS.has(slot.glyph) ? "history" : "tool";
}

/** A slot's look, from its data alone (§8 "Tools in hand"). */
export function lookOf(slot: HeldSlot): HandLook {
  if (slot.kind === undefined) return "faint";
  if (slot.kind === "mode") return slot.swatch !== undefined ? "dot" : "mode";
  return "action";
}

/** Done's tooltip: the act and its key, the frame's way (§8: "Put it down  Esc"). */
export const DONE_TIP = tipOf("Put it down", "Esc");

/** What the bar in hand says: the anchor's, and whether an image's picture can be saved (the host's read). */
export type HandSaid = Pick<HeldAnchor, "tools" | "active" | "readout"> & {
  readonly downloadable?: boolean;
};

/** The hand's More's rows: what its tools' tracks left out; none, and the hand has no More. */
export const handMenu = (tools: readonly HeldSlot[]): MenuRow[][] => restGroups("tool", tools);

/**
 * The bar's cells in hand, in the canon's order: Make a card · rule · the kind's tools (declared order, a gap where the
 * run changes), Download… for an image, the hand's More · rule · what the kind says · rule · Done.
 */
export function handCells(held: HandSaid, keys: DeskKeys): HandCell[] {
  const tools: HandCell[] = [];
  let last: HandRun | undefined;
  for (const slot of held.tools) {
    const run = runOf(slot);
    const gap = last !== undefined && run !== last;
    last = run;
    if (slot.kind === "action" && isChoice(slot)) {
      tools.push({ ...choiceCell(slot), gap });
      continue;
    }
    const look = lookOf(slot);
    const switches = look === "action" && slot.pressed !== undefined;
    tools.push({
      kind: "tool",
      id: slot.id,
      label: slot.label,
      tip: tipOf(slot.label, slot.hint === undefined ? undefined : spellKey(slot.hint, keys)),
      look,
      glyph: slot.glyph,
      swatch: look === "dot" ? slot.swatch : undefined,
      on: slot.kind === "mode" ? slot.id === held.active : slot.pressed === true,
      presses: look === "dot" || look === "mode" || switches,
      run,
      gap,
      disabled: slot.enabled === false,
    });
  }
  if (held.downloadable === true) tools.push(DOWNLOAD_CELL);
  if (held.tools.some((slot) => choiceOnBar(slot).rest.length > 0))
    tools.push({ kind: "more", label: "More", tip: "More" });
  const said = held.readout !== undefined && held.readout.length > 0 ? held.readout : undefined;
  const middle: HandCell[] = [
    ...tools,
    ...(said === undefined
      ? []
      : [
          ...(tools.length > 0 ? [{ kind: "rule", at: "said" } as const] : []),
          { kind: "readout", text: said } as const,
        ]),
  ];
  return [
    { kind: "copy", label: MAKE_WORDS.make, tip: makeCardTip(keys) },
    { kind: "rule", at: "lead" },
    ...middle,
    ...(middle.length > 0 ? [{ kind: "rule", at: "end" } as const] : []),
    { kind: "done", label: "Done", tip: DONE_TIP },
  ];
}

/** The hand's slots as one key — what the bar SAYS of them (a change re-renders it; the same slots never do). */
export const slotsKey = (tools: readonly HeldSlot[]): string => JSON.stringify(tools);
