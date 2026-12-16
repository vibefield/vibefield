import type { ActChoice, HeldGlyph } from "@vibecook/ice";
import type { MenuSlot } from "@vibecook/ice/desk";

// AN ACT THAT IS A CHOICE, AS THE BAR SHOWS IT (OM-D6, 2026-12-16; DESIGN.md §8 "An act that is a choice"; ICE I62, I67).
// Pure, and the one reader of a kind's choices for the objects' bar, the words' bar and the tools in hand. The rule is one
// sentence: AN ACT'S FIRST GROUP, UP TO FOUR CHOICES THAT CAN BE DRAWN, STANDS ON THE BAR IN A TRACK, one press each; the rest of
// its groups are rows in More. Where that group is longer, or is names alone (a person's browser profiles), the act is a button
// that opens a small menu of all of them. A choice is drawn by its swatch (what the kind says to paint it with) or by its own
// drawing, never by an id the host knows; the shape a swatch is painted in is read off the act's glyph, as it has been since IK:
// a highlighter's choices are STRIPES, a vinyl's SHEETS, every other's DOTS.

/** The most choices a track holds. */
export const TRACK_MOST = 4;

/** The shape a choice's swatch is painted in. */
export type PaintShape = "dot" | "stripe" | "sheet";

/** What a choice shows of itself: its paint (none: the shape hollow), or its own drawing. */
export type ChoiceFace =
  | { readonly by: "paint"; readonly shape: PaintShape; readonly paint: string | undefined }
  | { readonly by: "glyph"; readonly glyph: HeldGlyph };

/** The act glyphs whose choices are painted otherwise than as dots. */
const SHAPES: Readonly<Record<string, PaintShape>> = { highlighter: "stripe", vinyl: "sheet" };

/** The shape an act's choices are painted in, read off its glyph. */
export const shapeOf = (glyph: HeldGlyph | undefined): PaintShape =>
  typeof glyph === "string" && Object.hasOwn(SHAPES, glyph) ? (SHAPES[glyph] ?? "dot") : "dot";

/** One of an act's choices, as a track or a menu shows it. */
export interface ChoiceShown {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  /** Undefined: it has no drawing, only its name. */
  readonly face: ChoiceFace | undefined;
  /** The one the act is on now. */
  readonly on: boolean;
  /** The choice as its kind said it (its fields, its button's word, what it would make of the object). */
  readonly said: ActChoice;
}

/** The part of a slot this reads: a menu act's, a words act's or a held tool's alike. */
export type ChoiceAct = Pick<MenuSlot, "label" | "glyph" | "choices">;

/** Whether an act is a choice: its kind gave it choices to take (an empty list gives none, and the act is done as any other). */
export const isChoice = (act: Pick<MenuSlot, "choices">): boolean =>
  act.choices !== undefined && act.choices.length > 0;

/** An act's choices as they are shown, in the kind's order. Among painted choices, one with neither paint nor drawing (a
 * highlighter's None) is the shape, hollow. */
export function choicesShown(act: ChoiceAct): ChoiceShown[] {
  const choices = act.choices ?? [];
  const shape = shapeOf(act.glyph);
  const painted = choices.some((c) => c.swatch !== undefined);
  return choices.map((c) => ({
    id: c.id,
    label: c.label,
    ...(c.hint === undefined ? {} : { hint: c.hint }),
    face:
      c.swatch !== undefined
        ? { by: "paint", shape, paint: c.swatch }
        : c.glyph !== undefined
          ? { by: "glyph", glyph: c.glyph }
          : painted
            ? { by: "paint", shape, paint: undefined }
            : undefined,
    on: c.current === true,
    said: c,
  }));
}

/** What a choice act is on the bar: a track of its settings, or a button that opens them all. */
export interface ChoiceOnBar {
  /** The settings that stand on the bar, or null: the act is a button that opens its menu. */
  readonly track: readonly ChoiceShown[] | null;
  /** What the track leaves for More: its other groups, in the kind's order (none where the act is a button). */
  readonly rest: readonly ChoiceShown[];
  /** The choice the act is on now; undefined while the selected objects stand on different ones. */
  readonly current: ChoiceShown | undefined;
}

/** The rule, as the note above says it. */
export function choiceOnBar(act: ChoiceAct): ChoiceOnBar {
  const all = choicesShown(act);
  const current = all.find((c) => c.on);
  const group = all[0]?.said.group;
  const end = all.findIndex((c) => c.said.group !== group);
  const first = end < 0 ? all : all.slice(0, end);
  const stands =
    first.length >= 2 &&
    first.length <= TRACK_MOST &&
    first.every((c) => c.face !== undefined && c.said.fields === undefined);
  return stands
    ? { track: first, rest: all.slice(first.length), current }
    : { track: null, rest: [], current };
}

/** A choice's name where it asks for something first: an ellipsis, once, whether or not the kind wrote its own. */
export const askingLabel = (choice: ActChoice): string =>
  choice.fields === undefined || choice.label.endsWith("…") ? choice.label : `${choice.label}…`;
