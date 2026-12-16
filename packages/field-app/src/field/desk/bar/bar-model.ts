import type { ActChoiceField, ActChoiceTries, HeldGlyph } from "@vibecook/ice";
import type { MenuSlot } from "@vibecook/ice/desk";
import type { GlyphName } from "@vibefield/design-kit/glyphs";
import { MAKE_WORDS } from "../../../frame/cards/cards-words";
import type { ObjectWords } from "../desk-object-words";
import {
  askingLabel,
  type ChoiceAct,
  type ChoiceFace,
  type ChoiceShown,
  choiceOnBar,
  choicesShown,
  isChoice,
} from "./bar-choice";

// THE BAR'S CONTENT (DK-11; DESIGN.md §8 "The selection bar" — Order, Keyboard; "More, and a choice's menu"; R1, R3, R4, R10,
// R11, DK-D24, DK-D29; HN-D3). Pure: what the bar and its small menu show for a selection, from the anchor's facts (`count`,
// `locked`, the kinds' acts `menu`) and the host's own read of the selected objects (their types' words, whether the one selected
// opens). A kind's act prints NO key (R1: its declared keys are ICE's demo's), while the DESK's acts print theirs (DK-D24; ⇧⌘L is
// the desk's, ICE's default keymap's; ⌘C the desk's Make a card, CS-D11).
//
// THE OBJECT MENUS, REDRAWN (2026-12-16; OM-D4 … OM-D9). Three sorts of act, a rule between each (OM-D4): MAKE A CARD · what is
// THE OBJECT'S OWN, Open first, or Clean up over several · what EVERY object has, Duplicate and More · Delete. Taped, Lift the tape
// stands in Duplicate's place, so no button moves as a thing is taped. A kind's act is one of three things: an ACT, done once; a
// SWITCH (its kind says `pressed`), lit while it is on, its name never changing (OM-D7); or a CHOICE, whose settings stand on the bar
// in a track, one press each (OM-D6; bar-choice.ts has the rule). MORE holds only what the bar does not show (OM-D5): the choices a
// track left out, then Comment, Bring to front, Send to back and Tape it down, in the order they are read.
// A CHANGE NAMES NOTHING TWICE: an act is on the bar or in More, never both.

/** The desk's keys as this platform spells them (the frame's way, FR-5: said, never a cap). */
export type DeskKeys = "mac" | "other";

/** The desk's acts that have a key. */
type KeyedAct = "copy" | "duplicate" | "tape" | "delete" | "open";

const KEYS = {
  mac: { copy: "⌘C", duplicate: "⌘D", tape: "⇧⌘L", delete: "⌫", open: "↩" },
  other: {
    copy: "Ctrl+C",
    duplicate: "Ctrl+D",
    tape: "Ctrl+Shift+L",
    delete: "Delete",
    open: "Enter",
  },
} as const satisfies Record<DeskKeys, Record<KeyedAct, string>>;

/** The tooltip the frame's way: the act, two spaces, its key ("Tape it down  ⇧⌘L"). */
export const tipOf = (label: string, key?: string): string =>
  key === undefined ? label : `${label}  ${key}`;

/** Make a card's tooltip — the bar's one word (CS-D11 A, kept by OM-D9; `MAKE_WORDS`): the selection dealt into the hand as ONE
 * card, the same words for one object or several; its key the desk's (⌘C over the desk; product-chords' `desk-copy`): "Make a card
 *  ⌘C". */
export const makeCardTip = (keys: DeskKeys): string => tipOf(MAKE_WORDS.make, KEYS[keys].copy);

/** Download… — its ellipsis because it asks where before it acts (the system's save panel; item 578). */
export const DOWNLOAD_LABEL = "Download…";

/** What the host read of the selection — the anchor's facts and its own (the doors, §8). */
export interface SelectionFacts {
  readonly count: number;
  /** Every selected object is taped (the anchor's `locked`). */
  readonly locked: boolean;
  /** The kinds' acts every selected object's type declares (the anchor's `menu`, K8a). */
  readonly menu: readonly MenuSlot[];
  /** The selected objects' types' words, one per type, in selection order (desk-object-words.ts). */
  readonly words: readonly ObjectWords[];
  /** Exactly one object selected that opens: into the hand (`catalog.widget(type).openable`), or, a container (the mini mat), by
   * going inside it — what ⏎ does (R4, amended by OM-D4: the bar shows it). */
  readonly openable: boolean;
  /** Exactly one object selected, an image whose picture this desk holds in a format the save door takes, where a
   * save door exists (image-download.ts; item 578). */
  readonly downloadable: boolean;
  /** A comment pad can be laid beside the selection: its kind is drawn here (DK-8's pad, DK-D24), and the selection is not pads alone. */
  readonly commentable: boolean;
  /** WO-4 (2026-11-27): a selected object lives on another desktop (the desk's homes), so this one runs none of its kind's
   * acts: the bar carries the board's acts alone (DESIGN.md §8 "An object that lives on another desktop"). */
  readonly elsewhere: boolean;
  /** WO-5 (2026-11-27): one selected object of a kind that wears the kit's placeholder on a desktop it does not live on
   * (`elsewhere: "placeholder"`): what the placeholder says, "Clock · On Mac mini" (§9 ‹draft›), where the kind's acts
   * would stand — a label, as a missing face's words are. */
  readonly placeholder?: string;
}

/** The host's own acts that stand on the bar as drawings. */
export type DeskAct = "cleanup" | "open" | "download" | "duplicate" | "tape" | "more" | "delete";

/** A choice act whose settings stand on the bar (OM-D6). */
export interface TrackCell {
  readonly kind: "track";
  readonly id: string;
  /** The act's name: the group's accessible name ("Device"). */
  readonly label: string;
  readonly choices: readonly ChoiceShown[];
  readonly disabled?: boolean;
}

/** A choice act that opens its menu: more settings than a track holds, or ones that are names alone. */
export interface ChoiceCell {
  readonly kind: "choice";
  readonly id: string;
  readonly label: string;
  /** The current choice as it is drawn; undefined where it is a name, or while the selected objects stand on different ones. */
  readonly face: ChoiceFace | undefined;
  /** The act's own drawing, worn before a name. */
  readonly glyph: HeldGlyph | undefined;
  /** The current choice's name, said on the button only where the choices are names; or `Mixed`. */
  readonly current: string;
  readonly mixed: boolean;
  /** Its tooltip and accessible name: the act and the choice ("Browser profile: Work"). */
  readonly tip: string;
  readonly disabled?: boolean;
}

/** One of the host's own acts, drawn. */
export interface DeskCell {
  readonly kind: "desk";
  readonly act: DeskAct;
  readonly label: string;
  readonly glyph: GlyphName;
  readonly tip: string;
}

export type BarCell =
  /** Make a card — the bar's one word: the selection dealt into the hand as ONE card (CS-D11 A). */
  | { readonly kind: "copy"; readonly label: string; readonly tip: string }
  | { readonly kind: "rule"; readonly at: "lead" | "own" | "end" }
  /** A kind's act: its glyph by §13's table, or its label alone (R3); its label is its tip — no key (R1). Its kind's word NOW (ICE
   * I61): `disabled` — faint by ink and inert; a `swatch` in place of its glyph. `on` (ICE I60): the act is a SWITCH, lit while on. */
  | {
      readonly kind: "act";
      readonly id: string;
      readonly label: string;
      readonly glyph: HeldGlyph | undefined;
      readonly disabled?: boolean;
      readonly swatch?: string;
      readonly on?: boolean;
    }
  | TrackCell
  | ChoiceCell
  /** A missing face selected: the type's name and its word where the kind's acts would stand — a label. */
  | { readonly kind: "words"; readonly label: string }
  | DeskCell;

/** What a choice's button says when the selected objects stand on different choices (§8 "An act that is a choice"). */
export const MIXED_LABEL = "Mixed";

/** A choice act as it stands on a bar: its track, or the button that opens its menu. */
export function choiceCell(
  act: ChoiceAct & Pick<MenuSlot, "id" | "enabled">,
): TrackCell | ChoiceCell {
  const { track, current } = choiceOnBar(act);
  const disabled = act.enabled === false ? { disabled: true as const } : {};
  if (track !== null)
    return { kind: "track", id: act.id, label: act.label, choices: track, ...disabled };
  const name = current?.label ?? MIXED_LABEL;
  return {
    kind: "choice",
    id: act.id,
    label: act.label,
    face: current?.face ?? hollowOf(act),
    glyph: act.glyph,
    current: name,
    mixed: current === undefined,
    tip: `${act.label}: ${name}`,
    ...disabled,
  };
}

/** Among painted choices with none current, the shape hollow: the button keeps the look of its kind of choice. */
function hollowOf(act: ChoiceAct): ChoiceFace | undefined {
  const face = choicesShown(act).find((c) => c.face?.by === "paint")?.face;
  return face?.by === "paint" ? { ...face, paint: undefined } : undefined;
}

/** A kind's act as the bar prints it: a choice, or a cell — a switch where its kind says `pressed` (ICE I60, I61, I62). */
export function actCell(act: MenuSlot): BarCell {
  if (isChoice(act)) return choiceCell(act);
  return {
    kind: "act",
    id: act.id,
    label: act.label,
    glyph: act.glyph,
    ...(act.enabled === false ? { disabled: true } : {}),
    ...(act.swatch !== undefined ? { swatch: act.swatch } : {}),
    ...(act.pressed !== undefined ? { on: act.pressed } : {}),
  };
}

/** The first selected type the desk draws as missing — the bar names it where the acts would stand. */
export const missingOf = (f: SelectionFacts): ObjectWords | undefined =>
  f.words.find((w) => w.state !== null);

/** The kind's acts the bar offers: none for a missing face, nor for one that lives on another desktop (WO-4). */
const ownActs = (f: SelectionFacts): readonly MenuSlot[] =>
  missingOf(f) !== undefined || f.elsewhere ? [] : f.menu;

const desk = (act: DeskAct, label: string, glyph: GlyphName, key?: string): DeskCell => ({
  kind: "desk",
  act,
  label,
  glyph,
  tip: tipOf(label, key),
});

/** Download…, the host's own act for an image (item 578): on the bar, and in hand. */
export const DOWNLOAD_CELL = desk("download", DOWNLOAD_LABEL, "download");

/**
 * The bar's cells (OM-D4): Make a card · rule · the object's own — Clean up over several, else Open and, for an image, Download…, then
 * its kind's acts in their declared order · rule · Duplicate, or Lift the tape in its place · More · rule · Delete. A missing face
 * selected: its name and word where its acts would stand, Duplicate still offered (it duplicates the data — R11). One that lives on
 * another desktop (WO-4): none of its kind's acts and no Open, its placeholder's words where its kind wears one. With nothing of its
 * own the middle goes, its rule with it.
 */
export function barCells(f: SelectionFacts, keys: DeskKeys): BarCell[] {
  const k = KEYS[keys];
  const missing = missingOf(f);
  const own: BarCell[] = [];
  if (f.count > 1) own.push(desk("cleanup", "Clean up", "tidy"));
  if (missing !== undefined) own.push({ kind: "words", label: missing.label });
  else if (f.elsewhere && f.placeholder !== undefined)
    own.push({ kind: "words", label: f.placeholder });
  if (f.openable && !f.elsewhere) own.push(desk("open", "Open", "open", k.open));
  if (f.downloadable) own.push(DOWNLOAD_CELL);
  for (const act of ownActs(f)) own.push(actCell(act));
  return [
    { kind: "copy", label: MAKE_WORDS.make, tip: makeCardTip(keys) },
    { kind: "rule", at: "lead" },
    ...own,
    ...(own.length > 0 ? [{ kind: "rule", at: "own" } as const] : []),
    f.locked
      ? desk("tape", "Lift the tape", "lift", k.tape)
      : desk("duplicate", "Duplicate", "duplicate", k.duplicate),
    desk("more", "More", "ellipsis"),
    { kind: "rule", at: "end" },
    desk("delete", "Delete", "trash", k.delete),
  ];
}

/** Whose choice it is: a menu act's over a selection, a tool's in hand, or a words act's. */
export type ChoiceOf = "act" | "tool" | "word";

/** The choice act whose menu is open. */
export interface Choosing {
  readonly of: ChoiceOf;
  readonly id: string;
}

/** The choice a row takes when it is taken. */
export interface RowTakes {
  readonly of: ChoiceOf;
  /** The act's, the tool's or the words act's id. */
  readonly id: string;
  readonly choice: string;
}

/** One row of the small menu: its drawing, its label and, at its end, its key or the mark of the one it is on. */
export interface MenuRow {
  /** `comment` · `front` · `back` · `tape` for the desk's; `choice:<act>:<id>` for a choice's; `words:<command>` for the words'. */
  readonly id: string;
  readonly label: string;
  readonly key?: string;
  /** The desk's own drawing. */
  readonly glyph?: GlyphName;
  /** A choice's own: its paint, or its drawing. */
  readonly face?: ChoiceFace;
  /** A row that waits, and why: drawn, never taken (the words' Paste where the page cannot read the clipboard, IK). */
  readonly waits?: string;
  /** A choice's row (ICE I62): whether it is the current one — `menuitemradio`, `check` at its end. Absent: not one of several. */
  readonly checked?: boolean;
  /** The choice it takes. */
  readonly takes?: RowTakes;
  /** A choice that asks for values first (the pane's Custom size): its fields open under its row when it is taken, and the word on
   * the button that takes it with them (its kind's, ICE I67; else Use). */
  readonly fields?: readonly ActChoiceField[];
  readonly verb?: string;
  /** What the object would be under it, shown while it is pointed at (ICE I67, I68). */
  readonly tries?: ActChoiceTries;
}

/** A choice's row. */
export function choiceRow(of: ChoiceOf, id: string, c: ChoiceShown, checks: boolean): MenuRow {
  return {
    id: `choice:${id}:${c.id}`,
    label: askingLabel(c.said),
    takes: { of, id, choice: c.id },
    ...(checks ? { checked: c.on } : {}),
    ...(c.hint === undefined ? {} : { key: c.hint }),
    ...(c.face === undefined ? {} : { face: c.face }),
    ...(c.said.fields === undefined ? {} : { fields: c.said.fields }),
    ...(c.said.verb === undefined ? {} : { verb: c.said.verb }),
    ...(c.said.tries === undefined ? {} : { tries: c.said.tries }),
  };
}

/**
 * A CHOICE'S MENU (§8 "More, and a choice's menu"; ICE I62): the kind's choices as they are read, in its order, a rule where its group
 * changes; each its drawing, its label, its hint in the key's place, and a mark on the one it is on.
 */
export function choiceGroups(
  of: ChoiceOf,
  act: ChoiceAct & Pick<MenuSlot, "id">,
  shown: readonly ChoiceShown[] = choicesShown(act),
): MenuRow[][] {
  const groups: MenuRow[][] = [];
  let group: string | undefined;
  for (const [i, c] of shown.entries()) {
    if (i === 0 || c.said.group !== group) groups.push([]);
    group = c.said.group;
    groups[groups.length - 1]?.push(choiceRow(of, act.id, c, true));
  }
  return groups;
}

/** What the tracks of `acts` leave for More, one group an act (Turn to landscape, Custom size… under Device). */
export function restGroups(
  of: ChoiceOf,
  acts: readonly (ChoiceAct & Pick<MenuSlot, "id">)[],
): MenuRow[][] {
  return acts.flatMap((act) => {
    const { rest } = choiceOnBar(act);
    return rest.length === 0 ? [] : [rest.map((c) => choiceRow(of, act.id, c, c.on))];
  });
}

/**
 * MORE (OM-D5): only what the bar does not show, as it is read — the choices its tracks left out, then Comment (a pad laid at the
 * selection's edge — DK-D24) · Bring to front · Send to back · Tape it down (gone while taped: its lift is on the bar).
 */
export function menuGroups(f: SelectionFacts, keys: DeskKeys): MenuRow[][] {
  const rows: MenuRow[] = [];
  if (f.commentable) rows.push({ id: "comment", label: "Comment", glyph: "message" });
  rows.push(
    { id: "front", label: "Bring to front", glyph: "front" },
    { id: "back", label: "Send to back", glyph: "behind" },
  );
  if (!f.locked)
    rows.push({ id: "tape", label: "Tape it down", glyph: "tape", key: KEYS[keys].tape });
  return [...restGroups("act", ownActs(f)), rows];
}
