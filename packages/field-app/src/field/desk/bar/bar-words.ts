import type { HeldGlyph } from "@vibecook/ice";
import type { MenuSlot } from "@vibecook/ice/desk";
import { isChoice } from "./bar-choice";
import { spellKey } from "./bar-keys";
import { type ChoiceCell, choiceCell, type DeskKeys, type TrackCell, tipOf } from "./bar-model";

// THE WORDS BAR'S CONTENT (IK, 2026-11-25; DESIGN.md §8 "The words bar"; ICE I60 on I61/I62's act shape). Pure: what the bar
// says while a sheet is being written and words on it are selected — the anchor's `words` (`WordsAnchor`: their box, their
// object, their range and the object's WORDS acts as slots). The host prints what the kind declares and adds nothing (R1, R2),
// reading each slot's own data, never its id — and by the objects' bar's own rules (OM-D6, OM-D7, 2026-12-16):
//   a CHOICE act (it carries `choices`) stands on the bar as a track of up to four (the Pen's four dots), or is a button that opens
//   the small menu (the Highlight's five stripes and None);
//   a SWITCH (it says `pressed` — Strike, Underline) is a 32 cell, lit while its kind says so;
//   a PLAIN act (Clear) is a 32 cell;
// in the kind's declared order, a rule between the choices and the rest, and the desk's More past a rule at the end. Until OM-D6 a
// choice act swapped the whole row for its choices, with a Back to come home by.

/** A words act: a switch, or an act done once. */
export interface WordsActCell {
  readonly kind: "act";
  readonly id: string;
  readonly label: string;
  readonly tip: string;
  /** Its kind says it is not to be used now: dim, `aria-disabled`, its press nothing. */
  readonly disabled: boolean;
  readonly glyph: HeldGlyph | undefined;
  /** A switch's state now; absent, an act done once. */
  readonly on?: boolean;
}

export type WordsCell =
  | TrackCell
  | ChoiceCell
  | WordsActCell
  | { readonly kind: "rule" }
  /** The desk's More: it opens the words' menu, Cut · Copy · Paste | Select all (bar-words-more.ts; V5b). */
  | { readonly kind: "more"; readonly label: string; readonly tip: string };

/** The words row's toolbar, by name (the objects' row is "Selection" — R9). */
export const WORDS_TOOLBAR = "Words";

/** The desk's More on the words row. */
export const WORDS_MORE: WordsCell = { kind: "more", label: "More", tip: "More" };

/**
 * The words row's cells (DESIGN.md §8 "The words bar" — Order): the kind's words acts in their declared order, a rule where the run
 * changes between choices and the rest, and the desk's More past a rule. For the ink acts: the pens' track · Highlight ▾ · rule ·
 * Strike · Underline · Clear · rule · More. With no words acts (a bare caret), More alone.
 */
export function wordsCells(menu: readonly MenuSlot[], keys: DeskKeys = "mac"): WordsCell[] {
  const cells: WordsCell[] = [];
  let last: "choice" | "act" | undefined;
  for (const slot of menu) {
    const run = isChoice(slot) ? "choice" : "act";
    if (last !== undefined && run !== last) cells.push({ kind: "rule" });
    last = run;
    if (run === "choice") {
      cells.push(choiceCell(slot));
      continue;
    }
    cells.push({
      kind: "act",
      id: slot.id,
      label: slot.label,
      tip: tipOf(
        slot.label,
        slot.keys === undefined || slot.keys === "" ? undefined : spellKey(slot.keys, keys),
      ),
      disabled: slot.enabled === false,
      glyph: slot.glyph,
      ...(slot.pressed === undefined ? {} : { on: slot.pressed }),
    });
  }
  if (cells.length > 0) cells.push({ kind: "rule" });
  cells.push(WORDS_MORE);
  return cells;
}

/** What the bar says of the words acts, as one key (a change re-renders it; the same slots never do). */
export const wordsKey = (menu: readonly MenuSlot[]): string => JSON.stringify(menu);
