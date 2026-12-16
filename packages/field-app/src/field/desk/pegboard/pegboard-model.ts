import { specimenFit } from "@vibecook/ice/kernel";
import { ESSENTIAL_PACK, type PluginRegistrySnapshot, packShortName } from "@vibefield/contracts";
import { inPackOrder, packOfHung } from "../pack-groups";
import { BOARD_WORDS } from "./pegboard-words";

// THE PEGBOARD'S MODEL (DK-13; DESIGN.md §8 "The pegboard — Objects, behind the line"; R14, R19, P3c) — pure: what the
// filters offer, where the board's header band stands (BD-2, 2026-12-05: the search field at its left end, the filters
// centred, More in Plugins… at its right end, carved into the wood), and where the specimens hang (the listbox's
// options, and the row above or below for ↑ ↓). The keyboard's focus, its ← → walk, its scroll into view and its ring
// are ICE's since desk.6 (I37 — `handle.tray.focus`, `anchor().focused`; DK-17b). No DOM, no engine: the controller
// hands it the desk's facts (the tray's anchor, the specimens core laid) and writes what it answers. MK-4d: what a
// showing of a set after an install does next (MK-D8's fallback B, MK-E14). BD-4: where an empty search's words stand
// on the face, and the rects the board keeps them clear of holes by. BD-5: where the name chip stands.
// MK-S1 (2026-12-16): THE FILTERS ARE PACKS — the packs of what the board hangs (`packOfHung`), named by their records,
// in the packs' order; never ICE's categories, which the engine's own objects keep in the engine's words. The pack chosen
// is this host's own, shown by the door a search holds its matches by (`tray.only`): WHAT THE BOARD HOLDS is decided in
// one place (`boardHold`). What a person switched off the pegboard (MK-D9) hangs nowhere, as a kind the desk was mounted
// without does.

/** The canon's numbers (§8 "The pegboard"). */
export const PEGBOARD = {
  /** The header band's ends stand this far in from the board's (BD-D3 (a): edge to edge, the band is the board's). */
  end: 28,
  /** The band fades in over the slide's last 40 % (ICE's own bar: `smoothstep(0.6, 1, p)`). */
  fadeFrom: 0.6,
  /** An empty search (BD-D9 (a)): its sentence centred this far under the face's top, 16 tall as inked… */
  emptyFrom: 66,
  emptyLine: 16,
  /** …and the offer's centre line this far under the sentence's, its contents 18 tall as inked. */
  offerStep: 34,
  offerLine: 18,
  /** The name chip (BD-D4 (d)): its top this far under the focused object's fit… */
  chipUnder: 10,
  /** …or this far right of and under the pointer. */
  chipRight: 4,
  chipBelow: 24,
} as const;

/** One filter: its id (a pack's; `""` is All) and what it shows. */
export interface FilterOption {
  readonly id: string;
  readonly label: string;
}

/** A type the board hangs and its tray entry's category (the string its pack is read back from; `""`: none). */
export interface HungType {
  readonly type: string;
  readonly category: string;
}

/**
 * What the board hangs nowhere: the kinds the desk was mounted WITHOUT (P3c — a plugin off, its kind not drawn) and the
 * objects a person switched off the pegboard (MK-D9; the snapshot's `offPegboard`, which the desk is told as
 * `tray.hide`). One set, so a filter, a search and a showing pass both by alike.
 */
export function offBoard(
  off: ReadonlySet<string>,
  offPegboard: readonly string[] | undefined,
): ReadonlySet<string> {
  if (offPegboard === undefined || offPegboard.length === 0) return off;
  return new Set([...off, ...offPegboard]);
}

/** The packs' names by their ids: a pack is one plugin, its name its record's title (MK-S1). None with no snapshot. */
export function packTitlesOf(snapshot: PluginRegistrySnapshot | null): ReadonlyMap<string, string> {
  return new Map((snapshot?.plugins ?? []).map((record) => [record.id, record.title]));
}

/** A pack's whole name ("Essential pack") as its record gives it; the Essential pack's "Essential" while no record of
 * it is read; undefined for any other pack no record names yet. */
export function packTitle(pack: string, titles: ReadonlyMap<string, string>): string | undefined {
  return titles.get(pack) ?? (pack === ESSENTIAL_PACK ? BOARD_WORDS.essential : undefined);
}

/** A pack the board offers: its id, its whole name, its filter's word, and the types of it the board hangs, in the
 * lay's order. */
export interface BoardPack {
  readonly id: string;
  readonly title: string;
  readonly word: string;
  readonly types: readonly string[];
}

/**
 * THE PACKS THE BOARD OFFERS (MK-S1, 2026-12-16; §8 "The pegboard", "the filters are your packs"): the pack of each type
 * it hangs (`packOfHung` — the engine's own objects the Essential pack's, any other by the string the host wrote on its
 * entry) but one it hangs nowhere (`off`), so a pack whose every object is off — its plugin off, each switched off the
 * pegboard — is not offered; in the packs' order (`inPackOrder`: the Essential pack first, the rest by name). Its word is
 * its name without its closing "pack" (`packShortName`: "Essential"). A pack no record names yet is not offered, and a
 * type that names no pack (a stand-in's), neither: theirs hang under All.
 */
export function boardPacks(
  hung: readonly HungType[],
  off: ReadonlySet<string>,
  titles: ReadonlyMap<string, string>,
): BoardPack[] {
  const types = new Map<string, string[]>();
  for (const h of hung) {
    if (off.has(h.type)) continue;
    const pack = packOfHung(h.type, h.category);
    if (pack === undefined) continue;
    const of = types.get(pack);
    if (of === undefined) types.set(pack, [h.type]);
    else of.push(h.type);
  }
  const packs: BoardPack[] = [];
  for (const [id, of] of types) {
    const title = packTitle(id, titles);
    if (title !== undefined) packs.push({ id, title, word: packShortName(title), types: of });
  }
  return inPackOrder(packs);
}

/** All first, then the packs the board offers, in their order, each by its word — no counts. */
export function filterOptions(packs: readonly BoardPack[]): FilterOption[] {
  return [
    { id: "", label: BOARD_WORDS.all },
    ...packs.map((pack) => ({ id: pack.id, label: pack.word })),
  ];
}

/**
 * WHAT THE BOARD HOLDS (`tray.only`), decided in one place (MK-S1): a search's matches win — an empty list too, which
 * holds the face empty (BD-4) — else the chosen pack's objects, else none (null): every object, All. A set shown after an
 * install holds through the pack it chooses (`revealPlan`); a filter pressed ends a search and a showing, and the board
 * folding ends all three.
 */
export function boardHold(
  matches: readonly string[] | null,
  pack: BoardPack | undefined,
): readonly string[] | null {
  if (matches !== null) return matches;
  return pack === undefined ? null : pack.types;
}

/** The band's opacity over the slide `p` (0 shut … 1 out): nothing until 60 %, whole at 100 %, eased. */
export function bandOpacity(p: number): number {
  const t = Math.min(Math.max((p - PEGBOARD.fadeFrom) / (1 - PEGBOARD.fadeFrom), 0), 1);
  return t * t * (3 - 2 * t);
}

/** The drawer as the anchor says it was drawn (`TrayAnchor.drawer`). */
export interface DrawnDrawer {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly p: number;
  readonly header: { readonly y: number; readonly h: number };
}

/** Where the header band stands: its left end, its top, its width between its two ends, its height, its opacity. */
export interface BandPlace {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly opacity: number;
}

/**
 * The header band (BD-2; §8 "The pegboard", "The header band"): the board's clear header, its ends 28 in from the
 * board's — so its middle is the board's centre line, where the filters stand — following the drawer every frame of
 * its slide (its `y` moves with it) and fading in over the last 40 %; null with no drawer drawn.
 */
export function placeBand(drawer: DrawnDrawer | null): BandPlace | null {
  if (drawer === null) return null;
  return {
    x: drawer.x + PEGBOARD.end,
    y: drawer.header.y,
    w: Math.max(0, drawer.w - 2 * PEGBOARD.end),
    h: drawer.header.h,
    opacity: bandOpacity(drawer.p),
  };
}

/** Where an empty search's words stand: the centre of its sentence's line, on the board's centre line (CSS px). */
export interface EmptyPlace {
  readonly x: number;
  readonly y: number;
  readonly opacity: number;
}

/**
 * An empty search's words (BD-4; §8 "An empty search"): the sentence centred on the board's centre line 66 under the
 * face's top — under the header band — sliding with the drawer, its opacity the band's; null with no drawer drawn.
 */
export function placeEmpty(drawer: DrawnDrawer | null): EmptyPlace | null {
  if (drawer === null) return null;
  return {
    x: drawer.x + drawer.w / 2,
    y: drawer.header.y + drawer.header.h + PEGBOARD.emptyFrom,
    opacity: bandOpacity(drawer.p),
  };
}

/**
 * The rects an empty search's words stand on, as inked — the sentence `sentence` wide and 16 tall, the offer's
 * contents `offer` wide and 18 tall — in CSS px from the drawer's top-left (`tray.clear`, I64: fixed to the drawer, so
 * they slide with it): the board drills no hole under them, keeping its hole's reach and air off each as it does a
 * name's. None for no width (nothing measured).
 */
export function emptyClearRects(
  drawer: DrawnDrawer,
  sentence: number,
  offer: number,
): ScreenRect[] {
  const cx = drawer.w / 2;
  const line = drawer.header.y - drawer.y + drawer.header.h + PEGBOARD.emptyFrom;
  const box = (w: number, y: number, h: number): ScreenRect => ({
    x0: cx - w / 2,
    y0: y - h / 2,
    x1: cx + w / 2,
    y1: y + h / 2,
  });
  const rects: ScreenRect[] = [];
  if (sentence > 0) rects.push(box(sentence, line, PEGBOARD.emptyLine));
  if (offer > 0) rects.push(box(offer, line + PEGBOARD.offerStep, PEGBOARD.offerLine));
  return rects;
}

/** Where the name chip stands: the centre of its top edge, CSS px. */
export interface ChipPlace {
  readonly x: number;
  readonly y: number;
}

/** The chip under the keyboard's ring (BD-5): its top edge centred 10 under the focused object's fit. */
export function chipUnderFit(fit: ScreenRect): ChipPlace {
  return { x: (fit.x0 + fit.x1) / 2, y: fit.y1 + PEGBOARD.chipUnder };
}

/** The chip under the pointer (BD-5): its top edge's centre 4 right of the pointer and 24 under it. */
export function chipUnderPointer(at: { readonly x: number; readonly y: number }): ChipPlace {
  return { x: at.x + PEGBOARD.chipRight, y: at.y + PEGBOARD.chipBelow };
}

/** Where a showing of a set lands (MK-D8's fallback B): the pack the board chooses (`""` All), and the object focused there. */
export interface RevealPlan {
  readonly pack: string;
  readonly type: string;
}

/**
 * MK-D8's fallback B (§8 "The pegboard", "After an install"): the set's first pack in the BOARD's order — of the packs
 * the filters offer (`packs`, `boardPacks`) the first any of the set's objects belongs to — and there the set's first
 * object, in the set's own order: a pack is what an install brings, so the set is shown alone. A set none of whose objects
 * belongs to an offered pack (its pack has no name yet) shows under All, its first that hangs focused. Null while none of
 * the set hangs yet — a kind the desk was mounted without, or one switched off the pegboard (`off`), or one an install
 * brings by a remount still to come — so the board waits.
 */
export function revealPlan(
  set: readonly string[],
  packs: readonly BoardPack[],
  hung: readonly HungType[],
  off: ReadonlySet<string>,
): RevealPlan | null {
  const hangs = set.filter((type) => !off.has(type) && hung.some((h) => h.type === type));
  const first = hangs[0];
  if (first === undefined) return null;
  for (const pack of packs) {
    const type = hangs.find((t) => pack.types.includes(t));
    if (type !== undefined) return { pack: pack.id, type };
  }
  return { pack: "", type: first };
}

/** What a showing asks next of the frame: Canvas first, the board raised, the board out (its lay follows on the
 * desk's publish), nothing yet, or nothing ever (the person moved on). */
export type RevealStep = "canvas" | "raise" | "out" | "wait" | "drop";

/** The facts a showing's next step is read from. */
export interface RevealFacts {
  /** A view covers the desk (every view but Canvas). */
  readonly covered: boolean;
  /** Canvas was asked for this showing. */
  readonly askedCanvas: boolean;
  /** The showing has stood on Canvas (no view covering the desk) since it was asked. */
  readonly onCanvas: boolean;
  /** The frame's open surface, as its owner holds it (`null`: none). */
  readonly surface: string | null;
  /** The board is out (the tray's `open`). */
  readonly open: boolean;
  /** An object is in hand: the desk refuses the board (R14). */
  readonly held: boolean;
  /** The desk mounted now, and the one this showing last saw the board out on (`null`: none yet). */
  readonly desk: string;
  readonly shownOn: string | null;
}

/**
 * A showing's next step (MK-4d; MK-D8's fallback B, MK-E14). Over a covered view it asks for Canvas once, where the
 * board is, and waits; if the popup folds there while the view stays covered (the person closed it, or the frame did
 * not move) it is dropped, so no board rises on a later visit to Canvas. A cover that comes once the showing stood on
 * Canvas is the person's own move (⌘2, ⌘3): it is dropped, and Canvas is never asked back. On Canvas it raises the
 * board, unless the desk refuses it (in hand). Once out, the lay follows on the desk's publish. A board folded on the
 * desk it was out on (Esc, a click on the dimmed desk, a lay, another surface) drops it; a new desk (the remount an
 * install brings) raises it again, unless the person opened another surface meanwhile.
 */
export function revealStep(f: RevealFacts): RevealStep {
  if (f.covered) {
    if (f.onCanvas) return "drop";
    if (!f.askedCanvas) return "canvas";
    return f.surface === null ? "drop" : "wait";
  }
  if (f.open) return "out";
  if (f.shownOn === f.desk || f.held) return "drop";
  if (f.shownOn !== null && f.surface !== null && f.surface !== "objects") return "drop";
  return "raise";
}

/** A rect on screen, CSS px. */
export interface ScreenRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A specimen as core laid it: its type, its hang on the board (board px — x from the drawer's left edge, y down from
 * the board's top at scroll 0) and its object's natural size (the fit's other half). */
export interface LaidSpecimen {
  readonly type: string;
  readonly label: string;
  readonly hang: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly natural: { readonly w: number; readonly h: number };
}

/** A specimen where the board draws it: its object (the kernel's fit in its hang) on screen. */
export interface BoardSpecimen {
  readonly type: string;
  readonly label: string;
  /** The lay's line it hangs on (0 the first) — the row ↑ ↓ step between. */
  readonly row: number;
  readonly rect: ScreenRect;
}

/**
 * Each specimen's OBJECT on screen as the board draws it — the kernel's fit inside its hang (`specimenFit`, the law
 * core's grab point reads), offset by the drawer as drawn and the board's scroll — in the LAY'S order (`order`, core's
 * `trayHung`: line by line, each line left to right — the order ← → walk), a type the lay does not name left out.
 * Its row is the lay's line. The kernel writes no line into the world, so it is read back from that order: a line
 * starts wherever a hang's x falls back (`layTray` starts each line at the margin). It is never the hang's top: a line
 * hangs its specimens' tops together only as near as their holes allow, and a shelf's sits below a hook's (item 119:
 * the phone's 132.52 under the pad's 130).
 */
export function boardSpecimens(
  laid: readonly LaidSpecimen[],
  order: readonly string[],
  drawer: { readonly x: number; readonly y: number },
  scroll: number,
): BoardSpecimen[] {
  const byType = new Map(laid.map((s) => [s.type, s]));
  const out: BoardSpecimen[] = [];
  let line = -1;
  let lastX = Number.POSITIVE_INFINITY;
  for (const type of order) {
    const s = byType.get(type);
    if (s === undefined) continue;
    if (s.hang.x <= lastX) line += 1;
    lastX = s.hang.x;
    const fit = specimenFit(s.hang, s.natural);
    out.push({
      type: s.type,
      label: s.label,
      row: line,
      rect: {
        x0: drawer.x + fit.x,
        y0: drawer.y + fit.y - scroll,
        x1: drawer.x + fit.x + fit.w,
        y1: drawer.y + fit.y + fit.h - scroll,
      },
    });
  }
  return out;
}

/**
 * ↑ ↓ on the board (R14): the specimen nearest by its centre in the row above or below the one at `index` — never
 * wrapping (at the top or the bottom row it stays). Null with nothing focused (`index` −1) or nothing hung. ← → are
 * ICE's own walk in the lay's order (`tray.focus("prev" | "next")`, I37).
 */
export function rowStep(
  specimens: readonly BoardSpecimen[],
  index: number,
  key: "ArrowUp" | "ArrowDown",
): number | null {
  const at = specimens[index];
  if (at === undefined) return null;
  const rows = [...new Set(specimens.map((s) => s.row))].sort((a, b) => a - b);
  const to = rows[rows.indexOf(at.row) + (key === "ArrowDown" ? 1 : -1)];
  if (to === undefined) return index;
  const cx = (at.rect.x0 + at.rect.x1) / 2;
  let best = index;
  let bestD = Number.POSITIVE_INFINITY;
  specimens.forEach((s, i) => {
    if (s.row !== to) return;
    const d = Math.abs((s.rect.x0 + s.rect.x1) / 2 - cx);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
