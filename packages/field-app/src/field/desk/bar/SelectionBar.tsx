import {
  type ActChoiceTries,
  Camera,
  type Entity,
  heldEntity,
  PrefabId,
  selectedEntities,
} from "@vibecook/ice";
import type { MenuSlot, SelectionAnchor } from "@vibecook/ice/desk";
import { isEditableTarget, keyboardClaimOf } from "@vibecook/ice/dom";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { type FrameSurface, foldSurface } from "../../../frame/frame-surface";
import { sayOnLine } from "../../../frame/line-door";
import { peekHost } from "../../../host";
import { typeDefinition } from "../../../plugin-host/build-widget";
import { isCopyChord, listenForProductChord } from "../../product-chords";
import { atWorkBarClear, atWorkInkScale } from "../at-work/at-work-model";
import { atWorkStore } from "../at-work/at-work-store";
import { copySelection } from "../copy/copy-to-hand";
import { inHand } from "../desk-anchor";
import { currentDesk, type MountedDesk, plainWords, subscribeDesk } from "../desk-door";
import type { ObjectWords } from "../desk-object-words";
import { pressedEntities, pressOn } from "../desk-press";
import { whereMadeOfTypes } from "../homes/home-cell";
import { placeholderWords } from "../homes/home-props";
import { desktopOf, windowRoster } from "../homes/home-roster";
import { homesFor, subscribeHomes } from "../homes/homes";
import { selectionStock } from "../kind-stock";
import { profileMenu } from "../profiles/profile-menu";
import {
  type BarActId,
  COMMENT_PAD_TYPE,
  runBarAct,
  runWordsAct,
  runWordsCommand,
} from "./bar-acts";
import { offScreen, type ScreenBox } from "./bar-geometry";
import { type HandCell, type HeldSlot, handCells, handMenu, slotsKey } from "./bar-hand";
import {
  type BarCell,
  barCells,
  type Choosing,
  choiceGroups,
  type DeskKeys,
  type MenuRow,
  menuGroups,
  type RowTakes,
  type SelectionFacts,
} from "./bar-model";
import { TRAVEL_MS, useReducedMotion } from "./bar-motion";
import { barStats } from "./bar-stats";
import { wordsCells, wordsKey } from "./bar-words";
import { commandOfRow, WORDS_MENU, wordsMenuGroups, wordsPasteOf } from "./bar-words-more";
import { downloadable, downloadImage } from "./image-download";
import {
  type PlaceAnchor,
  type SelectionBarHandle,
  SelectionBarView,
  type WordsRow,
} from "./SelectionBarView";
import { SizeOutline, type SizeOutlineHandle } from "./SizeOutline";

// THE SELECTION BAR'S CONTROLLER (DK-11; DESIGN.md §8 "The doors", "The selection bar", "More, and a choice's
// menu"; R5, R7, R8, R26). ICE gives the chrome DATA, never pixels: `handle.selection` offers `anchor()` and
// `subscribe()` — the brackets' `box`, `count`, `locked`, `gesturing`, `editing`, the `view`, the `rulers`, the hand
// (`held`) and the kinds' acts (`menu`), no ids, no types, no names. The host reads the rest itself, here, in one
// place: the selection's entities (`selectedEntities`), each one's type (`PrefabId`), its definition
// (`engine.catalog.widget(type)` — `openable`, its container) and its words (the mount's, desk-object-words.ts). The
// acts run through the engine's ops (bar-acts.ts).
//
// Each publish the bar either PLACES itself (an imperative write — the common case: the selection moved) or, when
// what it says changed (the selection, its tape, its acts, its words, a gesture, the hand, the screen's edge), it
// re-renders and then places once. Never a render per frame (`barStats`: placements ≤ publishes). A CHANGE OF
// SELECTION that the desk publishes re-renders IN the publish (track OM, 2026-11-26): ICE publishes from its frame, right
// after drawing it, and an update made there renders in a task after that frame's paint, so the bar (its open
// menu with it) would stand a frame over the next object's brackets.
//
// The small menu is one of the frame's open surfaces (`surface === "selection"`, §10): opening it folds the rest,
// any of them folds it. It closes on Esc, a press elsewhere (the view's), a gesture, a change of selection — and when
// the bar goes (R5). A change of selection closes it AT ONCE (track OM, 2026-11-26): in the read that says the new
// selection, and the view cuts the fade a press began, so nothing of it is carried to the next object. A press
// the desk's pick lands on another object is that change already: the view cuts it as it lands (`pressSelects`).
// RIGHT-CLICK (R26, I27 + I28): a `contextmenu` listener over the desk selects the object under
// the pointer FIRST by the desk's pick (`handle.pick`), then opens the bar's More (MC-D6, as OM-D6 amends it).
//
// IN HAND (DK-12; §8 "Tools in hand"; R13): when an object is picked up (the anchor's `held`, not flying home) the same
// bar TRAVELS into the hand and becomes the tools in hand — the kind's slots, the mode in hand, the kind's word — placed
// under the head whatever the selection's box; each tool used through `ops.useHeldTool(id)`, Done through
// `ops.putDown()`. While the object flies home (`landing`) the bar steps aside, and comes back over it 200 ms after it
// lands, as the bar over the selection again.
//
// A CHOICE (track OM, 2026-11-25; OM-D6, 2026-12-16; ICE I62, I67; §8 "An act that is a choice"): a kind's act, a words act or a
// held action that offers choices stands on the bar as a track of its settings, or is a button whose menu lists them (`choosing`).
// However it is taken, it runs through the engine's op with it — `ops.runMenuAction(id, choice)` or `ops.useHeldTool(id, choice)` —
// its fields' values with it for one that asks for values (the view holds them to their fields first; core holds them again).
// POINTED AT, a setting is TRIED ON the object (ICE I68: `handle.tryOn` draws the props it would set and writes nothing), and one that
// would cut it to another size is outlined on the desk (SizeOutline). Taken, left, folded, or the bar gone, the object is itself again.
//
// MAKE A CARD (HN-D3, where Send to… stood; §8 "Make a card"): three doors — the bar's pill, the
// pill in hand, and ⌘C over the desk — run ONE act (copy/copy-to-hand.ts): the selection, or the object in hand, dealt
// into the hand as one card. Nothing is drafted and nothing waits on the line, so the bar never steps aside for it;
// the tools in hand stay under the head (plan addendum (50)).
//
// DOWNLOAD… (item 578; on the bar and in hand since OM-D5): one image whose picture the desk holds, the
// host's own act (image-download.ts). Whether it is offered is read with the selection AND on every publish after,
// because an image's picture can arrive after the image was selected, and it must then appear.
//
// OVER AN OBJECT AT WORK (item 550, 2026-11-18; §8 "The selection bar", Place): while any selected object is at work
// the foot clears its marks (`atWorkClearOf`). The clearance is read at each publish and whenever the at-work store
// moves it, so an agent arriving on the selection or leaving it re-places the bar while the desk sleeps; the view
// travels it on the stroke's own times when it turns on or off over the same selection.
// THE WORDS BAR (IK, 2026-11-25; §8 "The words bar"; ICE I60): while a sheet is written and words on it are selected, the
// anchor carries `words` — their box on screen, their object, their range and the object's WORDS acts — and the same bar
// stands over them (by the bar's own place: its foot 10 above, flipped below at 94, 16 from the sides) with the words' row
// in the objects' place (bar-words.ts). While a press the editor claimed is down ICE says no words, so a sheet being written
// keeps the bar away, and it comes 200 ms after the release, as after a gesture; a gesture still sends it away. Each act
// runs through `ops.runMenuAction(id, taken?, { range })` (bar-acts.ts `runWordsAct`), the range read at the press from
// the publish's own copy — never a render's. A kind whose words declare no acts brings no words' row: the bar stays away
// while it is written, as before.
// Its MORE (V5b) opens the words' menu — Cut · Copy · Paste | Select all (bar-words-more.ts), each run through
// the desk's one editor's `command` inside the press (bar-acts.ts `runWordsCommand`) — and a RIGHT-CLICK on the sheet being
// written, while words on it are selected, opens the same menu from the bar over the words (ICE keeps the field's focus
// through a right press on its writing). A right-click anywhere else is the objects' as before.
// AT A BARE CARET (round two; the anchor's `caret`): no bar stands there, but a right-click on the sheet being written opens
// Paste | Select all AT THE CARET — the same bar, its row More alone, standing over the caret's box while the rows are
// open and following it; they fold when the menu closes, the caret goes or words come.

export interface SelectionBarProps {
  /** The frame's open surface and its one owner's setter (FR-4). */
  readonly surface: FrameSurface | null;
  readonly onSurfaceChange: (next: FrameSurface | null) => void;
  /** The field is covered by a view, or receded under a sheet: the bar is not shown over it. */
  readonly hidden: boolean;
  /** The desk's keys as this platform spells them. */
  readonly keys: DeskKeys;
}

/** The mounted desk's selection door — absent on a handle without one (a test's double). */
const selectionDoorOf = (desk: MountedDesk | null) =>
  (desk?.handle as Partial<MountedDesk["handle"]> | undefined)?.selection;

export function SelectionBar(props: SelectionBarProps): ReactElement | null {
  const desk = useSyncExternalStore(subscribeDesk, currentDesk, currentDesk);
  const selection = selectionDoorOf(desk);
  if (desk === null || selection === undefined) return null;
  // one bar per mount: a remount's handle is a new door, and what the old bar heard is not this one's
  return <SelectionBarOn key={`${desk.generation}.${desk.mount}`} desk={desk} {...props} />;
}

/** What the bar has read of the selection: the anchor's discrete facts, and the host's read built on them. */
interface BarFacts {
  /** The selection's entities, as one key. */
  readonly key: string;
  readonly count: number;
  readonly locked: boolean;
  readonly menuKey: string;
  readonly faults: number;
  /** The selection is drawn and some of it is on screen (R7). */
  readonly onScreen: boolean;
  /** An object is in hand, not flying home: the bar is the tools in hand (DK-12). */
  readonly inHand: boolean;
  /** A gesture is on, or a note is being written with no words selected on it (R8; IK) — or the object in hand flies
   * home. Never while it is in hand. */
  readonly stepAside: boolean;
  readonly selection: SelectionFacts;
  /** What the bar says in hand (the anchor's `held`), or null with nothing in hand. */
  readonly hand: HandFacts | null;
  /** IK — what the bar says of the words selected on a sheet being written: kept while the bar steps aside or fades out
   * (it says what it said, R8); null — the objects' row. */
  readonly words: WordsFacts | null;
  /** IK — the anchor carries words with acts to offer NOW (not merely kept). */
  readonly wordsLive: boolean;
  /** IK — those words are on screen. */
  readonly wordsOnScreen: boolean;
  /** IK round two — a sheet is written with a bare CARET (the anchor's `caret`): a right-click there grows Paste and Select
   * all at the caret; no bar stands there otherwise. */
  readonly caretLive: boolean;
  /** IK round two — that caret is on screen. */
  readonly caretOnScreen: boolean;
}

/** IK — the words as the bar says them: the object's words acts (the anchor's `words.menu`). */
interface WordsFacts {
  /** The acts as one key (what the bar says of them). */
  readonly key: string;
  readonly menu: readonly MenuSlot[];
}

/** IK — the anchor's words when they bring the words' row: some acts to offer, and nothing in hand. */
const liveWords = (anchor: SelectionAnchor) => {
  const words = anchor.words;
  return words !== undefined && words.menu.length > 0 && !inHand(anchor) ? words : undefined;
};

/** IK round two — the anchor's bare caret while a sheet is written and no words are selected, and nothing is in hand. */
const liveCaret = (anchor: SelectionAnchor) =>
  anchor.caret !== undefined && liveWords(anchor) === undefined && !inHand(anchor)
    ? anchor.caret
    : undefined;

/**
 * V7 (2026-11-25; DESIGN.md §8 "The words bar" — Place, B "Always off the writing"): where the words bar (or the caret's)
 * stands — its HEIGHT from the sheet's brackets (the anchor's `box`) by the objects' bar's own rule, so it never stands over
 * the writing; CENTRED over the words or the caret (`across`). The sheet's box is the anchor's only while that sheet is the
 * one selected object (`key` is the selection's, as `keyOf` writes it); a sheet written without being selected has no
 * brackets of its own, and the bar keeps the words' own box for both.
 *
 * L1b (2026-11-26; §8 "The words bar" — Place; item 550): standing off the sheet's brackets it keeps the objects' bar's
 * at-work `clear` for that sheet, and the `selection` it was read for, so a clearance turning on or off over the same sheet
 * travels as it does over the object. Off the words' own box (no brackets of its own) it keeps no clearance: the stroke
 * lies round the sheet, not the words.
 *
 * L1c (2026-11-26; §8 "The words bar" — More): the `selection` it says is the writing's own (`writingOf`), never the
 * objects' key, so the view's change of selection (track OM, 2026-11-26) closes a list AT ONCE when the bar turns between
 * the words and the objects, over the same sheet too, and nothing of it is carried to the other row.
 */
function offTheWriting(
  anchor: SelectionAnchor,
  key: string,
  written: { readonly box: ScreenBox; readonly entity: Entity },
  clear: number,
): PlaceAnchor {
  const selection = writingOf(key);
  if (anchor.box !== null && key === keyOf([written.entity])) {
    return { box: anchor.box, across: written.box, count: 1, view: anchor.view, clear, selection };
  }
  return { box: written.box, across: written.box, count: 1, view: anchor.view, selection };
}

/** L1c — the selection the writing's bar (the words', or the caret's) says to the view: the selection's key, as the
 * writing's, so it is never the objects' bar's over the same sheet. */
const writingOf = (key: string): string => `${key} (writing)`;

/** IK round two — the bar at the caret: the words' row of a sheet with no words acts — More alone — which the caret's rows
 * hang from (§8). */
const CARET_ROW: WordsRow = { cells: wordsCells([]) };

/** IK — the words as of this anchor: the live ones (`prev`'s own when nothing the bar says moved), else the last ones while
 * the bar is not to show the objects' row (`keep`), else none. */
function readWords(
  live: ReturnType<typeof liveWords>,
  prev: BarFacts | null,
  keep: boolean,
): WordsFacts | null {
  const was = prev?.words ?? null;
  if (live === undefined) return keep ? was : null;
  const key = wordsKey(live.menu);
  return was !== null && was.key === key ? was : { key, menu: live.menu };
}

/** The hand as the bar says it: the kind's slots (and their key), the mode in hand, the kind's word, the travel. */
interface HandFacts {
  readonly key: string;
  readonly tools: readonly HeldSlot[];
  readonly active: string;
  readonly readout: string | undefined;
  readonly travelMs: number | undefined;
}

/** The hand's facts as of this anchor — `prev` itself when nothing the bar says of it changed. */
function readHand(anchor: SelectionAnchor, prev: HandFacts | null): HandFacts | null {
  const held = anchor.held;
  if (!inHand(anchor) || held === undefined) return null;
  const key = slotsKey(held.tools);
  if (
    prev !== null &&
    prev.key === key &&
    prev.active === held.active &&
    prev.readout === held.readout &&
    prev.travelMs === held.travelMs
  )
    return prev;
  return {
    key,
    tools: held.tools,
    active: held.active,
    readout: held.readout,
    travelMs: held.travelMs,
  };
}

const keyOf = (entities: readonly Entity[]): string =>
  entities
    .map((e) => e as number)
    .sort((a, b) => a - b)
    .join(",");

/** The kinds' acts as one key: what the bar says of them, all of it plain data. */
const menuKeyOf = (menu: readonly MenuSlot[] | undefined): string => JSON.stringify(menu ?? []);

/** The host's own read of the selection (§8 "The doors"): its types' words, whether the one selected opens — into the hand, or, a
 * container, by going inside it — and whether a comment pad can be laid beside it (never beside pads alone: each is one already). */
function readSelection(
  anchor: SelectionAnchor,
  desk: MountedDesk,
  entities: readonly Entity[],
): SelectionFacts {
  const { engine } = desk;
  const words = desk.words ?? plainWords;
  const types: string[] = [];
  for (const e of entities) {
    const type = engine.world.get(e, PrefabId)?.id;
    if (typeof type === "string" && !types.includes(type)) types.push(type);
  }
  const typeWords: ObjectWords[] = types.map((type) => words(type));
  const one = types.length === 1 && entities.length === 1 ? types[0] : undefined;
  const widget = one === undefined ? undefined : engine.catalog.widget(one);
  const pad = engine.catalog.widget(COMMENT_PAD_TYPE);
  return {
    count: anchor.count,
    locked: anchor.locked,
    menu: anchor.menu ?? [],
    words: typeWords,
    openable:
      (widget?.openable === true || widget?.container !== undefined) &&
      typeWords[0]?.state === null,
    downloadable: downloadable(desk, entities),
    commentable:
      pad !== undefined &&
      words(COMMENT_PAD_TYPE).state === null &&
      types.some((type) => type !== COMMENT_PAD_TYPE),
    elsewhere: livesElsewhere(desk, entities),
    ...placeholderOf(desk, entities, typeWords[0]),
  };
}

/** WO-5 (2026-11-27): the kit's placeholder's words for ONE selected object of a kind that wears it (`elsewhere:
 * "placeholder"`) on a desktop it does not live on, the desktop named by the roster; none otherwise. */
function placeholderOf(
  desk: MountedDesk,
  entities: readonly Entity[],
  words: ObjectWords | undefined,
): { readonly placeholder?: string } {
  const [e] = entities;
  const homes = homesFor(desk.engine);
  if (entities.length !== 1 || e === undefined || homes === null || words === undefined) return {};
  if (typeDefinition(words.type)?.elsewhere !== "placeholder") return {};
  const key = desk.engine.docs.current()?.store.keyOf(e) as string | undefined;
  const home = key === undefined ? undefined : homes.homeOf(key);
  if (key === undefined || home === undefined || homes.stateOf(key) !== "elsewhere") return {};
  return { placeholder: placeholderWords(words.title, desktopOf(windowRoster, home.device)).label };
}

/** WO mend B (2026-11-28): the placeholder's words for the selection now, read as `readSelection` reads them. */
function placeholderNow(desk: MountedDesk, entities: readonly Entity[]): string | undefined {
  const [e] = entities;
  const type = e === undefined ? undefined : desk.engine.world.get(e, PrefabId)?.id;
  const words = typeof type === "string" ? (desk.words ?? plainWords)(type) : undefined;
  return placeholderOf(desk, entities, words).placeholder;
}

/** WO-4 (2026-11-27): whether a selected object lives on another desktop, as the mounted desk's homes say. A home can
 * change under a selection that stands (a late claim's merge), so it is read again each publish, as an image's picture is.
 * WO mend A (2026-11-28, A7, A8): or is not run here at all — where it lives is settling, its home is one this build
 * cannot read, or no homes run for the desk: its kind's acts would write nothing and its Open would open nothing, so the
 * bar offers the board's acts alone, as for one that lives elsewhere. */
function livesElsewhere(desk: MountedDesk, entities: readonly Entity[]): boolean {
  const homes = homesFor(desk.engine);
  const store = desk.engine.docs.current()?.store;
  if (store === undefined) return false;
  return entities.some((e) => {
    const key = store.keyOf(e) as string | undefined;
    if (key === undefined) return false;
    if (homes === null) {
      const type = desk.engine.world.get(e, PrefabId)?.id;
      return typeof type === "string" && whereMadeOfTypes(type) !== undefined;
    }
    const state = homes.stateOf(key);
    return state !== undefined && state !== "here";
  });
}

/** The facts as of this anchor — `prev` itself when nothing the bar SAYS has changed (the anchor merely moved). */
function readFacts(anchor: SelectionAnchor, desk: MountedDesk, prev: BarFacts | null): BarFacts {
  const entities = selectedEntities(desk.engine.world);
  const key = keyOf(entities);
  const menuKey = menuKeyOf(anchor.menu);
  const faults = (desk.handle.status().faults ?? []).length;
  const onScreen = anchor.box !== null && !offScreen(anchor.box, anchor.view);
  const held = inHand(anchor);
  const live = liveWords(anchor);
  const wordsLive = live !== undefined;
  const wordsOnScreen = live !== undefined && !offScreen(live.box, anchor.view);
  const caret = liveCaret(anchor);
  const caretLive = caret !== undefined;
  const caretOnScreen = caret !== undefined && !offScreen(caret.box, anchor.view);
  // in hand the tools stay through a stroke or a line being written; only the flight home steps them aside — and a sheet
  // being written sends the bar away only while no words on it are selected (IK: then it comes to them)
  const stepAside =
    !held && (anchor.gesturing || (anchor.editing && !wordsLive) || anchor.held?.landing === true);
  const hand = readHand(anchor, prev?.hand ?? null);
  // the words are kept while the bar is not to show the objects' row — it steps aside, or it goes — so it says what it said
  const words = readWords(live, prev, stepAside || !(anchor.count > 0 && onScreen));
  // an image's picture may arrive after the image was selected: the one fact of the selection read again each publish
  // (one lookup in memory). Deselected, the bar fades out saying what it said, so nothing is asked then.
  const savable =
    prev === null ||
    anchor.count === 0 ||
    (prev.selection.downloadable === downloadable(desk, entities) &&
      prev.selection.elsewhere === livesElsewhere(desk, entities) &&
      // WO mend B (2026-11-28): and the kit's placeholder's words, which name a desktop the person may rename
      prev.selection.placeholder === placeholderNow(desk, entities));
  if (
    prev !== null &&
    prev.key === key &&
    prev.count === anchor.count &&
    prev.locked === anchor.locked &&
    prev.menuKey === menuKey &&
    prev.faults === faults &&
    prev.onScreen === onScreen &&
    prev.inHand === held &&
    prev.stepAside === stepAside &&
    prev.hand === hand &&
    prev.words === words &&
    prev.wordsLive === wordsLive &&
    prev.wordsOnScreen === wordsOnScreen &&
    prev.caretLive === caretLive &&
    prev.caretOnScreen === caretOnScreen &&
    savable
  ) {
    return prev;
  }
  const same =
    prev !== null &&
    prev.key === key &&
    prev.count === anchor.count &&
    prev.locked === anchor.locked &&
    prev.menuKey === menuKey &&
    prev.faults === faults &&
    savable;
  return {
    key,
    count: anchor.count,
    locked: anchor.locked,
    menuKey,
    faults,
    onScreen,
    inHand: held,
    stepAside,
    hand,
    words,
    wordsLive,
    wordsOnScreen,
    caretLive,
    caretOnScreen,
    // deselected, the bar fades out still saying what it said (R8): its content stays the last selection's
    selection:
      prev !== null && (same || anchor.count === 0)
        ? prev.selection
        : readSelection(anchor, desk, entities),
  };
}

/** Item 550 (2026-11-18): how far the bar's foot stands off the selection's edge for the marks of an object at work —
 * `atWorkBarClear` at the desk's ink scale while any selected object is at work, else 0, the place it has always had
 * (§8 "The selection bar", Place). The count of agents is never read: three strokes' reach clears any count. A key
 * whose agents have all released is not at work: its marks are leaving. */
export function atWorkClearOf(desk: MountedDesk): number {
  const docId = desk.docId;
  const keys = desk.engine.docs.current()?.store;
  if (docId === undefined || keys === undefined) return 0;
  const { objects } = atWorkStore.current(docId);
  if (objects.size === 0) return 0;
  const { world } = desk.engine;
  const atWork = selectedEntities(world).some((e) => {
    const key = keys.keyOf(e) as string | undefined;
    const object = key === undefined ? undefined : objects.get(key);
    return object?.agents.some((row) => row.state !== "released") === true;
  });
  return atWork ? atWorkBarClear(atWorkInkScale(world.getResource(Camera)?.zoom ?? 1)) : 0;
}
/** IK — the desk's ONE editor (`DeskLayerHandle.editor()`) — absent on a handle without one (a test's double). */
const editorOf = (desk: MountedDesk) =>
  (desk.handle as Partial<MountedDesk["handle"]>).editor?.() ?? null;

/** The desk's own element, which the right-click is heard on (the layer's canvas lies in it). */
const containerOf = (desk: MountedDesk): HTMLElement | null => {
  const canvas = (desk.handle as Partial<MountedDesk["handle"]>).canvas;
  return canvas instanceof HTMLElement
    ? ((canvas.closest("[data-ice-canvas]") as HTMLElement | null) ?? canvas.parentElement)
    : null;
};

function SelectionBarOn({
  desk,
  surface,
  onSurfaceChange,
  hidden,
  keys,
}: SelectionBarProps & { readonly desk: MountedDesk }): ReactElement {
  const { engine, handle } = desk;
  const source = handle.selection;
  const reduced = useReducedMotion();
  const barRef = useRef<SelectionBarHandle>(null);
  const [facts, setFacts] = useState<BarFacts>(() => readFacts(source.anchor(), desk, null));
  const factsRef = useRef(facts);
  const open = surface === "selection";
  const surfaceRef = useRef({ surface, onSurfaceChange });
  surfaceRef.current = { surface, onSurfaceChange };
  /** A right-click asked to open More for this selection once the desk has drawn it (R26). */
  const growFor = useRef<string | null>(null);
  /** Whose choices the open menu lists, or null for More's (ICE I62). */
  const [choosing, setChoosing] = useState<Choosing | null>(null);
  const choosingRef = useRef(choosing);
  choosingRef.current = choosing;
  /** IK round two — a right-click at the bare caret opened the caret's rows: the bar stands at the caret while they are open. */
  const [caretOpen, setCaretOpen] = useState(false);
  const caretOpenRef = useRef(false);
  caretOpenRef.current = caretOpen;
  /** IK — the words a words act runs on, as the last publish said them (never a render's copy: E7's M13). */
  const rangeRef = useRef<{
    readonly entity: Entity;
    readonly from: number;
    readonly to: number;
  } | null>(null);

  const fold = useCallback((): void => {
    const { surface: now, onSurfaceChange: change } = surfaceRef.current;
    change(foldSurface(now, "selection"));
  }, []);

  // POINTED AT (OM-D6; ICE I67, I68): the objects drawn as the setting would make them, and one it would cut to another size outlined
  // on the desk. Nothing is written; null, and they are themselves again.
  const outlineRef = useRef<SizeOutlineHandle>(null);
  const sizeTried = useRef<ActChoiceTries["size"]>(undefined);
  /** The outline about the one object the anchor's box is round, at the desk's zoom; none over several, or in hand. */
  const drawOutline = useCallback(
    (anchor: SelectionAnchor): void => {
      const size = sizeTried.current;
      const zoom = engine.world.getResource(Camera)?.zoom ?? 1;
      outlineRef.current?.show(
        size === undefined || anchor.count !== 1 || anchor.box === null || inHand(anchor)
          ? null
          : { about: anchor.box, width: size.w * zoom, height: size.h * zoom },
      );
    },
    [engine],
  );
  const tryOn = useCallback(
    (tries: ActChoiceTries | null): void => {
      const { world } = engine;
      const held = heldEntity(world);
      const on = held === undefined ? selectedEntities(world) : [held];
      // absent on a handle without it (a test's double)
      const door = (handle as Partial<MountedDesk["handle"]>).tryOn;
      door?.call(handle, tries?.props === undefined ? [] : on, tries?.props ?? null);
      sizeTried.current = tries?.size;
      drawOutline(source.anchor());
    },
    [engine, handle, source, drawOutline],
  );
  // what is tried on goes with the selection, the hand and the bar it was tried from
  const triedFor = `${facts.key}/${facts.inHand ? "hand" : "desk"}`;
  useEffect(() => {
    void triedFor;
    return () => tryOn(null);
  }, [triedFor, tryOn]);

  // THE READS — each publish, and the anchor as the bar mounts: placed imperatively at once; or, when what the bar
  // SAYS changed (its width with it), remembered and placed once the bar has re-rendered. One read, one placement
  // at most — none while it is away or has nowhere to stand (a gesture's end places it where the object came to rest).
  useLayoutEffect(() => {
    /** the clearance the bar was last placed with (item 550): a store change re-places it only when it moved */
    let clear = 0;
    /** `fromDesk`: the desk's own publish, from its frame — never a render or an effect of ours (the mount's read, a
     * store's), where React cannot render at once. */
    const read = (fromDesk: boolean): void => {
      barStats.publishes += 1;
      const anchor = source.anchor();
      const prev = factsRef.current;
      const next = readFacts(anchor, desk, prev);
      clear = atWorkClearOf(desk);
      if (sizeTried.current !== undefined) drawOutline(anchor);
      // IK: over words the bar stands over THEIR box, by its own place's rules; the range is kept for the acts' runs
      const live = liveWords(anchor);
      rangeRef.current =
        live === undefined ? null : { entity: live.entity, from: live.from, to: live.to };
      // round two: with the caret's rows open the bar stands at the caret
      const caret = caretOpenRef.current ? liveCaret(anchor) : undefined;
      // V7: over words or a caret the bar stands at the sheet's edge, centred over them (`offTheWriting`)
      const at: PlaceAnchor =
        caret !== undefined
          ? offTheWriting(anchor, next.key, caret, clear)
          : live === undefined
            ? { ...anchor, clear, selection: next.key }
            : offTheWriting(anchor, next.key, live, clear);
      if (next !== prev) {
        factsRef.current = next;
        // what it SAYS changed — the selection's cells, the hand's, or the words' — so it is placed once it has re-rendered:
        // this anchor is remembered first, since that render may be this very read's
        const says =
          next.selection !== prev.selection || next.hand !== prev.hand || next.words !== prev.words;
        if (says) barRef.current?.place(at, false);
        const commit = (): void => {
          setFacts(next);
          // R5: a change of selection closes the menu in the read that says it, so it is never drawn over
          // the next selection (track OM, 2026-11-26), unless a right-click opens it for that selection (R26)
          if (
            next.key !== prev.key &&
            growFor.current !== next.key &&
            surfaceRef.current.surface === "selection"
          )
            fold();
          // L1c (2026-11-26): so does the bar turning between the words and the objects over the SAME selection, in this
          // read too, so neither row's menu is ever drawn over the other (the view cuts the fold: `writingOf`)
          if (
            next.key === prev.key &&
            (next.words === null) !== (prev.words === null) &&
            surfaceRef.current.surface === "selection"
          )
            fold();
        };
        // a change of selection the desk published is drawn with the frame that publishes it (track OM, 2026-11-26)
        if (fromDesk && next.key !== prev.key) flushSync(commit);
        else commit();
        if (says) return;
      }
      // in hand it stands under the head whatever the selection's box; over words or a selection, only where it can stand
      const placing =
        caret !== undefined
          ? next.caretOnScreen
          : next.inHand ||
            (!next.stepAside &&
              (next.wordsLive ? next.wordsOnScreen : next.count > 0 && next.onScreen));
      barRef.current?.place(at, placing);
    };
    read(false);
    const offAnchor = source.subscribe(() => read(true));
    // an agent arriving on the selection or leaving it moves the foot, even while the desk sleeps (item 550)
    const offAtWork = atWorkStore.subscribe(() => {
      if (atWorkClearOf(desk) !== clear) read(false);
    });
    // WO-4: where a selected object lives can change while the selection stands (its acts go or come), and the desk
    // may sleep through it
    const offHomes = subscribeHomes(() => read(false));
    // WO mend B (2026-11-28): and the roster, whose names the kit's placeholder says (a rename, a desktop gone offline)
    const offRoster = windowRoster.subscribe(() => read(false));
    return () => {
      offAnchor();
      offAtWork();
      offHomes();
      offRoster();
    };
  }, [source, desk, fold, drawOutline]);

  // IK round two — at the caret: its rows open over a bare caret (a right-click on the sheet being written)
  const atCaret = caretOpen && facts.caretLive;
  // at the caret, while it is on screen; over words, while they are on screen (IK); over a selection on screen; or in hand
  const shown =
    !hidden &&
    (atCaret
      ? facts.caretOnScreen
      : facts.inHand ||
        (facts.wordsLive ? facts.wordsOnScreen : facts.count > 0 && facts.onScreen));
  // at the caret the bar does not step aside for the writing it stands in
  const stepAside = atCaret ? false : facts.stepAside;
  const overWords = !atCaret && facts.words !== null;

  // R5: the menu closes on a gesture and when the bar goes; a choice's closes as its role goes (picked up, put down), and More's where
  // the role it goes to has none (a hand whose tools leave nothing out)
  const handRows = useMemo(
    () => (facts.hand === null ? NO_ROWS : handMenu(facts.hand.tools)),
    [facts.hand],
  );
  const listFits =
    choosing === null
      ? !facts.inHand || handRows.length > 0
      : (choosing.of === "tool") === facts.inHand;
  useEffect(() => {
    if (open && (!shown || stepAside || !listFits)) fold();
  }, [open, shown, stepAside, listFits, fold]);
  // folded, the menu is More's again when it next opens
  useEffect(() => {
    if (!open) setChoosing(null);
  }, [open]);
  // IK — and when the bar changes between the objects' row, the words' and the caret's: each menu is its own row's (R5's
  // change of selection: the words came, or went). The caret's rows open by their own right-click, so a change INTO them
  // folds nothing.
  const rowSaid = atCaret ? "caret" : overWords ? "words" : "objects";
  const rowSeen = useRef(rowSaid);
  useEffect(() => {
    if (rowSaid === rowSeen.current) return;
    rowSeen.current = rowSaid;
    if (rowSaid !== "caret" && surfaceRef.current.surface === "selection") fold();
  }, [rowSaid, fold]);
  // round two: the caret's rows last while their menu is open and the caret stands; then no bar is at the caret
  useEffect(() => {
    if (!caretOpen) return;
    if (!open || !facts.caretLive) {
      setCaretOpen(false);
      if (open) fold();
    }
  }, [caretOpen, open, facts.caretLive, fold]);

  // R26: a right-click's own selection is the one the menu grows for, once the desk has drawn it (any other change of
  // selection folded it in the read, above)
  const keySeen = useRef(facts.key);
  useEffect(() => {
    if (facts.key === keySeen.current) return;
    keySeen.current = facts.key;
    const grow = growFor.current === facts.key;
    growFor.current = null;
    if (grow) surfaceRef.current.onSurfaceChange("selection");
  }, [facts.key]);

  // RIGHT-CLICK over the desk (R26, I27; MC-D6): the object under the pointer is selected FIRST by the desk's own
  // pick, then the bar's More opens. On the bare mat nothing does (the mat's own menu is not built).
  useEffect(() => {
    const container = containerOf(desk);
    if (container === null) return;
    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
      // a Mac's control-click is a PRIMARY press the desk takes as a click (ICE I28's note): no menu of ours over it
      if (event.button === 0 && event.ctrlKey) return;
      const rect = container.getBoundingClientRect();
      const hit = handle.pick({ x: event.clientX - rect.left, y: event.clientY - rect.top });
      if (hit === null) return;
      // IK — on the sheet being written, with words on it selected: the words' menu, from the bar over the words; the
      // selection is not touched (the sheet's words are what it acts on)
      const anchor = source.anchor();
      const words = liveWords(anchor);
      if (words !== undefined && hit.entity === words.entity) {
        surfaceRef.current.onSurfaceChange("selection");
        return;
      }
      // round two — at a bare caret on the sheet being written: Paste and Select all, at the caret (§8); the bar stands
      // there only while they are open
      const caret = liveCaret(anchor);
      if (caret !== undefined && hit.entity === caret.entity) {
        caretOpenRef.current = true;
        setCaretOpen(true);
        barRef.current?.place(
          offTheWriting(anchor, factsRef.current.key, caret, atWorkClearOf(desk)),
          false,
        );
        surfaceRef.current.onSurfaceChange("selection");
        return;
      }
      const selected = selectedEntities(engine.world);
      if (selected.includes(hit.entity)) {
        surfaceRef.current.onSurfaceChange("selection");
        return;
      }
      growFor.current = keyOf([hit.entity]);
      engine.ops.setSelection([hit.entity]);
    };
    container.addEventListener("contextmenu", onContextMenu);
    return () => container.removeEventListener("contextmenu", onContextMenu);
  }, [desk, engine, handle, source]);

  /** A press on the desk that its pick lands on another object than the selection IS a change of selection (track OM,
   * 2026-11-26): the menu closes at once (the view's cut). A press on the bare mat, on the selection itself or off
   * the desk is not, and folds it where it stands (M4). */
  const pressSelects = useCallback(
    (event: PointerEvent): boolean => {
      const container = containerOf(desk);
      if (container === null || !(event.target instanceof Node)) return false;
      if (!container.contains(event.target)) return false;
      const rect = container.getBoundingClientRect();
      const hit = handle.pick({ x: event.clientX - rect.left, y: event.clientY - rect.top });
      return hit !== null && !selectedEntities(engine.world).includes(hit.entity);
    },
    [desk, engine, handle],
  );

  const cells = useMemo(() => barCells(facts.selection, keys), [facts.selection, keys]);
  const hand = useMemo(() => {
    if (facts.hand === null) return NO_HAND;
    const { tools, active, readout } = facts.hand;
    return handCells(
      {
        tools,
        active,
        downloadable: facts.selection.downloadable,
        ...(readout === undefined ? {} : { readout }),
      },
      keys,
    );
  }, [facts.hand, facts.selection.downloadable, keys]);
  /** The travel the anchor last told while something was in hand (I20) — the way home keeps it after the hand is gone. */
  const travel = useRef(TRAVEL_MS);
  if (facts.hand?.travelMs !== undefined) travel.current = facts.hand.travelMs;
  /** The slot whose choices are listed, as the anchor last said it — its act's over a selection or over words, its tool's in hand. */
  const chosen = useMemo(() => {
    if (choosing === null) return undefined;
    const slots =
      choosing.of === "act"
        ? facts.selection.menu
        : choosing.of === "tool"
          ? (facts.hand?.tools ?? [])
          : (facts.words?.menu ?? []);
    const slot = slots.find((s) => s.id === choosing.id);
    return slot?.choices === undefined ? undefined : { of: choosing.of, slot };
  }, [choosing, facts.selection, facts.hand, facts.words]);
  // IK — over the words More's menu is the words' own: Cut · Copy · Paste | Select all; Paste reads through the shell's clipboard
  // door (round two) and waits only where there is none (the browser catalog)
  const paste = wordsPasteOf(peekHost());
  const groups = useMemo(
    () =>
      chosen !== undefined
        ? choiceGroups(chosen.of, chosen.slot)
        : atCaret
          ? wordsMenuGroups(keys, paste, "caret")
          : overWords
            ? wordsMenuGroups(keys, paste)
            : facts.inHand
              ? handRows
              : menuGroups(facts.selection, keys),
    [chosen, atCaret, overWords, facts.inHand, handRows, facts.selection, keys, paste],
  );
  const menuLabel =
    chosen !== undefined
      ? chosen.slot.label
      : atCaret || overWords
        ? WORDS_MENU
        : facts.selection.words.map((w) => w.title).join(", ") || "Selection";
  // IK — the words' row, its choices in the colours their kind says (ICE I67)
  const wordsRow = useMemo<WordsRow | null>(
    () =>
      atCaret
        ? CARET_ROW
        : facts.words === null
          ? null
          : { cells: wordsCells(facts.words.menu, keys) },
    [atCaret, facts.words, keys],
  );
  // IK — a words act runs on the words as the anchor last said them, through the bar's one words run (bar-acts.ts)
  const runWords = useCallback(
    (press: { readonly act: string; readonly choice?: string }): void => {
      const range = rangeRef.current;
      if (range !== null) runWordsAct(engine, press, range);
    },
    [engine],
  );
  const onWords = useCallback((act: string): void => runWords({ act }), [runWords]);

  // More opens ITS menu — over a choice's too, which gives way to it
  const onOpenChange = useCallback(
    (next: boolean): void => {
      if (next) {
        setChoosing(null);
        surfaceRef.current.onSurfaceChange("selection");
      } else fold();
    },
    [fold],
  );
  /** A choice's button pressed: its menu opens — or, the one open already, folds (ICE I62). */
  const onChoosing = useCallback(
    (next: Choosing): void => {
      const now = choosingRef.current;
      if (surfaceRef.current.surface === "selection" && now?.of === next.of && now.id === next.id) {
        fold();
        return;
      }
      setChoosing(next);
      surfaceRef.current.onSurfaceChange("selection");
    },
    [fold],
  );
  /** A choice taken, on its track or in a menu — with its fields' values for one that asks for them — through the engine's op (ICE
   * I62); a words act's runs on the words. */
  const take = useCallback(
    (takes: RowTakes, values?: Readonly<Record<string, number | string>>): void => {
      if (takes.of === "word") {
        runWords({ act: takes.id, choice: takes.choice });
        return;
      }
      const taken = values === undefined ? { id: takes.choice } : { id: takes.choice, values };
      // BP mend 4 (2026-11-29): the person's press, for what the act may move only by it (desk-press.ts)
      pressOn(engine, pressedEntities(engine, takes.of));
      if (takes.of === "act") {
        engine.ops.runMenuAction(takes.id, taken);
        return;
      }
      // biome-ignore lint/correctness/useHookAtTopLevel: the engine's op, not a hook
      engine.ops.useHeldTool(takes.id, taken);
    },
    [engine, runWords],
  );
  const onCell = useCallback(
    (cell: BarCell): void => {
      const locked = factsRef.current.locked;
      if (cell.kind === "copy") copySelection(desk, "bar");
      else if (cell.kind === "act") runBarAct(engine, `act:${cell.id}`, locked);
      else if (cell.kind !== "desk" || cell.act === "more") return;
      else if (cell.act === "download") void downloadImage(desk);
      else runBarAct(engine, cell.act, locked);
    },
    [desk, engine],
  );
  const onRow = useCallback(
    (row: MenuRow, values?: Readonly<Record<string, number | string>>): void => {
      if (row.waits !== undefined) return;
      if (row.takes !== undefined) {
        take(row.takes, values);
        return;
      }
      // IK — a words' row: the editor's own command, run now, inside the press
      const command = commandOfRow(row.id);
      if (command !== undefined) {
        // Paste reads through the shell's clipboard door (main's read; the web's is refused in the app)
        const door = peekHost()?.clipboard;
        void runWordsCommand(
          editorOf(desk),
          command,
          keys,
          sayOnLine,
          door === undefined ? undefined : () => door.readText(),
        );
        return;
      }
      runBarAct(engine, row.id as BarActId, factsRef.current.locked);
    },
    [desk, engine, take, keys],
  );
  // a tool in hand used through the engine — a mode taken up, an action run — Done, the object put down, or Copy, the
  // object copied while it stays in hand
  const onHand = useCallback(
    (cell: HandCell): void => {
      // Item 620 (2026-11-20): `useHeldTool` is the engine's op, not a React hook
      // biome-ignore lint/correctness/useHookAtTopLevel: the engine's op, not a hook
      if (cell.kind === "tool") engine.ops.useHeldTool(cell.id);
      else if (cell.kind === "done") engine.ops.putDown();
      else if (cell.kind === "copy") copySelection(desk, "hand");
      else if (cell.kind === "desk" && cell.act === "download") void downloadImage(desk);
    },
    [desk, engine],
  );

  // ⌘C — Copy over the desk (HN-D3; product-chords' `desk-copy`): a product chord on the capture phase, claimed only
  // where the bar's Copy could be pressed — the desk showing (no cover over it, no sheet, the board put away), a
  // selection or an object in hand, no gesture and no writing — and never from a field or a kind that holds the
  // keyboard (the desk keymap's own gates: a note's editor, a page in hand, any input keep their native copy). Not
  // claimed, the key goes on as it always did. IK (§8 "The words bar" — Keys): while words are selected on a sheet being
  // written the keys are the field's, so ⌘C copies the words and Make a card's stands down, wherever the focus is.
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  useEffect(
    () =>
      listenForProductChord(
        (event) => {
          const now = factsRef.current;
          return (
            isCopyChord(event, keys) &&
            !hiddenRef.current &&
            (now.inHand || (now.count > 0 && !now.stepAside && !now.wordsLive)) &&
            !isEditableTarget(event.target) &&
            !keyboardClaimOf(event.target).claimed &&
            // BP mend 4 (2026-11-29; Q7): never while the badge's list is open, wherever the focus is
            profileMenu().state() === null
          );
        },
        (event) => {
          if (!event.repeat) copySelection(desk, "key");
        },
      ),
    [desk, keys],
  );

  return (
    <>
      <SizeOutline handleRef={outlineRef} />
      <SelectionBarView
        handleRef={barRef}
        cells={cells}
        groups={groups}
        menuLabel={menuLabel}
        stock={selectionStock(facts.selection.count, facts.selection.words[0]?.type)}
        shown={shown}
        stepAside={stepAside}
        open={open && shown}
        choosing={open && shown && chosen !== undefined ? choosing : null}
        onOpenChange={onOpenChange}
        onChoosing={onChoosing}
        pressSelects={pressSelects}
        onCell={onCell}
        onTake={take}
        onRow={onRow}
        onTry={tryOn}
        held={facts.inHand}
        hand={hand}
        travelMs={travel.current}
        onHand={onHand}
        reduced={reduced}
        words={wordsRow}
        onWords={onWords}
      />
    </>
  );
}

const NO_ROWS: ReturnType<typeof handMenu> = [];
const NO_HAND: readonly HandCell[] = [];
