import type { HeldGlyph } from "@vibecook/ice";
import type { HeldAnchor, HeldSlot } from "@vibecook/ice/desk";
import { MAKE_WORDS } from "../../../frame/cards/cards-words";
import { currentChoice, type DeskKeys, makeCardTip, tipOf } from "./bar-model";

/** The hand as the anchor carries it (`SelectionAnchor["held"]`) and one of its slots — id, label, kind, hint, glyph,
 * swatch, plain data: ICE's own `HeldAnchor` and `HeldSlot`, exported from `@vibecook/ice/desk` since desk.5 (I36), handed
 * on here to the bar and the catalog's plates. */
export type { HeldAnchor, HeldSlot };

// THE TOOLS IN HAND (DK-12; DESIGN.md §8 "Tools in hand"; MC-D4, MC-D9; R2, R13; ICE I20, I22). Pure: what the bar
// says while an object is IN HAND — the anchor's `held` (`HeldAnchor`: the kind's slots, the mode in hand, its word)
// — in the canon's order: Make a card · rule · the kind's tools · the readout · rule · Done. The tools are the anchor's
// slots IN THEIR DECLARED ORDER, never regrouped (R13), a 6 gap where the run changes between PAGES, INKS and TOOLS;
// each is used through `ops.useHeldTool(id)`. What a slot looks like is read off its data alone:
//   a MODE WITH A SWATCH (ICE's pens, the whiteboard's markers) is a DOT in the slot's own ink;
//   a MODE WITHOUT ONE (the eraser, the calendar's pen) a 32 cell, the inverted solid while it is the one in hand;
//   an ACTION (undo, today, a page) a 32 cell;
//   a slot with no `kind` (declared only) waits, faint by ink;
//   a slot its kind says is DISABLED NOW (ICE I49 — `HeldSlot.enabled === false`: ‹ with no history) is dim the same
//   way, `aria-disabled`, and its press does nothing — it keeps its look, and comes live again when the kind says so. Its
//   label and glyph are already what the kind says now (↻ reads Stop while a page loads);
//   an ACTION THAT IS A CHOICE (ICE I62; track OM — the browser pane's Device) the selection bar's choice pill: its
//   glyph, the current choice's label and a chevron; pressed, its list grows from the bar, down from under the head. A
//   choice whose every choice carries a swatch (OM-2 — the simulator's Finish) is the bar's swatch pill: the current
//   choice's dot, or an empty ring while Mixed, and the chevron.
// Its glyph is drawn by §13's table through the bar's one path renderer (KindGlyph); a slot with neither a glyph nor
// a swatch shows its label (R3). The readout is ONE slot after the tools — the string carries no position (R13) — and
// a kind that says none shows none. Done puts it down (`ops.putDown()`).

/** A slot's run — where the 6 gap falls (§8: "where the run changes between pages, inks and tools"). */
export type HandRun = "page" | "ink" | "tool";

/** What a slot looks like on the bar. */
export type HandLook = "dot" | "mode" | "action" | "choice" | "faint";

export type HandCell =
  /** Copy — the bar's one word, as on the bar over a selection: the object IN HAND copied as ONE card, the object
   * staying in hand (HN-D3; plan addendum (50)). */
  | { readonly kind: "copy"; readonly label: string; readonly tip: string }
  | { readonly kind: "rule"; readonly at: "lead" | "end" }
  | {
      readonly kind: "tool";
      readonly id: string;
      readonly label: string;
      /** The tooltip the frame's way: the label and the slot's hint ("Felt pen  1", "Eraser  E"). */
      readonly tip: string;
      readonly look: HandLook;
      readonly glyph: HeldGlyph | undefined;
      /** A dot's ink (CSS, the kind's own look): a mode with a swatch's, or a swatch pill's current choice's (OM-2). */
      readonly swatch: string | undefined;
      /** The mode in hand (`HeldAnchor.active`): the dot's ring, the cell's inverted solid, `aria-pressed`. */
      readonly on: boolean;
      readonly run: HandRun;
      /** The run changed here: a 6 gap before it (the row's 2 and 4 of its own). */
      readonly gap: boolean;
      /** Its kind says it is disabled now (ICE I49): dim, `aria-disabled`, its press nothing. */
      readonly disabled: boolean;
      /** A choice's pill (ICE I62): the current choice's label, which it prints after its glyph. */
      readonly current?: string;
      /** A choice's pill whose kind marks no choice current: Mixed, in secondary ink. */
      readonly mixed?: true;
      /** A SWATCH PILL (OM-2): every choice carries a swatch — the current one's dot (an empty ring while Mixed) and the
       * chevron, no words; `swatch` its dot's ink. */
      readonly swatches?: true;
    }
  /** The kind's word in hand (I22 — "Page 1", "September", the clock's time). */
  | { readonly kind: "readout"; readonly text: string }
  /** Done — VibeField's primary at 32, putting the object down. */
  | { readonly kind: "done"; readonly label: string; readonly tip: string };

/** ICE's names for a page or a month turned (§13: `chevron`, turned 180 to go back) — the slots that are PAGES. */
const PAGE_GLYPHS: ReadonlySet<string> = new Set(["chevron", "chevron-left"]);

/** A slot's run: an INK is a mode with a swatch; a PAGE wears §13's chevron (a page or a month); the rest are TOOLS. */
export function runOf(slot: HeldSlot): HandRun {
  if (slot.kind === "mode" && slot.swatch !== undefined) return "ink";
  if (typeof slot.glyph === "string" && PAGE_GLYPHS.has(slot.glyph)) return "page";
  return "tool";
}

/** A slot's look, from its data alone (§8 "Tools in hand"). */
export function lookOf(slot: HeldSlot): HandLook {
  if (slot.kind === undefined) return "faint";
  if (slot.kind === "mode") return slot.swatch !== undefined ? "dot" : "mode";
  return slot.choices !== undefined ? "choice" : "action";
}

/** Done's tooltip: the act and its key, the frame's way (§8: "Put it down  Esc"). */
export const DONE_TIP = tipOf("Put it down", "Esc");

/**
 * The bar's cells in hand, in the canon's order: Make a card · rule · the kind's tools (declared order, a gap where the
 * run changes) · the readout (when the kind says one) · rule · Done.
 */
export function handCells(
  held: Pick<HeldAnchor, "tools" | "active" | "readout">,
  keys: DeskKeys,
): HandCell[] {
  const cells: HandCell[] = [
    { kind: "copy", label: MAKE_WORDS.make, tip: makeCardTip(keys) },
    { kind: "rule", at: "lead" },
  ];
  let last: HandRun | undefined;
  for (const slot of held.tools) {
    const run = runOf(slot);
    const look = lookOf(slot);
    const choice =
      look === "choice" && slot.choices !== undefined ? currentChoice(slot.choices) : undefined;
    cells.push({
      kind: "tool",
      id: slot.id,
      label: slot.label,
      tip: choice === undefined ? tipOf(slot.label, slot.hint) : `${slot.label}: ${choice.current}`,
      look,
      glyph: slot.glyph,
      // a swatch pill's dot wears its current choice's swatch (OM-2); a label pill has none
      swatch: look === "dot" ? slot.swatch : choice?.swatch,
      on: slot.kind === "mode" && slot.id === held.active,
      run,
      gap: last !== undefined && run !== last,
      disabled: slot.enabled === false,
      ...(choice === undefined ? {} : { current: choice.current }),
      ...(choice?.mixed === true ? { mixed: true as const } : {}),
      ...(choice?.swatches === true ? { swatches: true as const } : {}),
    });
    last = run;
  }
  if (held.readout !== undefined && held.readout.length > 0)
    cells.push({ kind: "readout", text: held.readout });
  cells.push({ kind: "rule", at: "end" }, { kind: "done", label: "Done", tip: DONE_TIP });
  return cells;
}

/** The hand's slots as one key — what the bar SAYS of them (a change re-renders it; the same slots never do). */
export function slotsKey(tools: readonly HeldSlot[]): string {
  return tools
    .map(
      (t) =>
        `${t.id}\u0000${t.label}\u0000${t.kind ?? ""}\u0000${t.hint ?? ""}\u0000${JSON.stringify(t.glyph ?? null)}\u0000${t.swatch ?? ""}\u0000${t.enabled === false ? "off" : ""}\u0000${JSON.stringify(t.choices ?? null)}`,
    )
    .join("\u0001");
}
