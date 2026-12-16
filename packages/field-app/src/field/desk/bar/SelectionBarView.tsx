import type { ActChoiceTries } from "@vibecook/ice";
import { type CardStockName, PLAIN_CARD_STOCK } from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PaperCard } from "../../../frame/cards/PaperCard";
import { AT_WORK_MOTION } from "../at-work/at-work-model";
import { BarMenu } from "./BarMenu";
import {
  BAR,
  type BarPlace,
  hangMenu,
  placeBar,
  placeHand,
  type ScreenBox,
  type ViewSize,
} from "./bar-geometry";
import type { HandCell, ToolCell } from "./bar-hand";
import type {
  BarCell,
  ChoiceCell,
  ChoiceOf,
  Choosing,
  DeskCell,
  MenuRow,
  RowTakes,
  TrackCell,
} from "./bar-model";
import {
  barMotion,
  shownTransition,
  swapAt,
  TRAVEL_GRACE_MS,
  TRAVEL_MS,
  travelTransition,
} from "./bar-motion";
import { barStats } from "./bar-stats";
import { WORDS_TOOLBAR, type WordsCell } from "./bar-words";
import { ChoiceFaceView } from "./ChoiceFaceView";
import type { ChoiceFieldsHandle } from "./ChoiceFields";
import { KindGlyph } from "./KindGlyph";
import { useTry } from "./use-try";
import "./selection-bar.css";

// THE SELECTION BAR (DK-11; DESIGN.md §8 "The selection bar", "More, and a choice's menu"; MC-1, MC-2, R1–R10, R25) — and THE TOOLS
// IN HAND (DK-12; §8 "Tools in hand"; MC-D4, MC-D9; R2, R13). Controller-free (UI_SYSTEM.md): this view owns the bar's DOM, its
// motion, its keyboard and its focus and takes plain data — the cells, the menu's rows, the hand's cells — while `SelectionBar` reads
// the desk's doors and runs the acts. ONE element through every role (M1): the bar on the line's glass over a selection, and the same
// piece TRAVELLING into the hand when an object is picked up — to y 64 under the head over the anchor's `travelMs` (560, I20) on the
// island curve, its contents swapping by a 120 ms cross-fade over the travel's last 120 ms — and back the same way (R13).
//
// PLACED IMPERATIVELY (§8: "placed imperatively each time the anchor publishes — never a render per frame"): the
// controller calls `place(anchor)` on each publish and the view writes its own transform from its measured width
// — no React render. A render happens only when what the bar SAYS changes (the selection, its acts, its words, the
// hand's tools, the mode in hand, the kind's word). The transform places the bar's CENTRE (`translateX(-50%)`), so
// its width can change with its contents — the cross-fade's 120 ms — without it leaving its place.
//
// OVER AN OBJECT AT WORK (item 550, 2026-11-18; DESIGN.md §8 "The selection bar", Place; §6 "At work on the mat"):
// the place's `clear` stands the foot off the marks. When it turns on over the same selection while the bar is seen,
// the bar travels out with the stroke's draw-on, 780 ms on the island curve; when it turns off, back with the
// stroke's retract, 460 ms on the retract curve — one transform transition, taken off one beat past its end as the
// role change's is. A clearance that changes with the selection, an unseen bar and reduced motion (M6) place at once.
//
// THE BAR NEVER GROWS (OM-D5, OM-D6, 2026-12-16; §8 "An act that is a choice", "More, and a choice's menu"; it replaces MC-D6's grown bar).
// A choice act's settings stand on it in a TRACK, the one it is on raised, one press each; a longer one, or one of names alone, is a
// button that opens a small MENU of its own (BarMenu), as More does — hung 8 from the bar, centred on the button, away from the object.
// The controller names whose menu it is (`choosing`; null: More's). Pointing at a setting tries it on the object (`onTry`). A SWITCH is
// lit while it is on and keeps its name (OM-D7).
//
// A CHANGE OF SELECTION (track OM, 2026-11-26; §8 "More, and a choice's menu"): placed over another selection than the one its menu
// stood open over, the menu closes AT ONCE (`data-cut` until it next opens): neither it nor the fade a press began is carried to the
// next object; the controller has folded it in the read that says the new selection. A press the controller says lands on another
// object (the desk's pick) is that change already, and cuts it as it lands.
//
// THE WORDS BAR (IK, 2026-11-25; §8 "The words bar"; ICE I60): over the words selected on a sheet being written the same
// element stands with the WORDS' row in the objects' place (the controller places it over the words' box), its cells the objects' own
// — tracks, switches, acts, a small menu. A press anywhere on it keeps the focus where it is: the editor's field keeps it, and with it
// the range the acts run on (each `pointerdown` and `mousedown` default prevented).

/** What the bar is placed from: the anchor's box, its count and the view (ICE's `SelectionAnchor`, narrowed). */
export interface PlaceAnchor {
  readonly box: ScreenBox | null;
  readonly count: number;
  readonly view: ViewSize;
  /** Item 550 (2026-11-18): how far the foot stands off the selected objects' edge for an object at work's marks
   * (absent or 0: above the brackets, as ever), and the selection it was read for — its entities, as one key. */
  readonly clear?: number;
  readonly selection?: string;
  /** V7 — the words bar: the box it is centred over (the selected words, a bare caret); `box` (the sheet) its height. */
  readonly across?: ScreenBox;
}

export interface SelectionBarHandle {
  /** Place the bar over the anchor: an imperative write of its place, never a render. `now: false` only
   * remembers it — the anchor whose publish changed what the bar says, placed once the bar has re-rendered. */
  place(anchor: PlaceAnchor, now?: boolean): void;
}

/** The bar's role: over a selection, or the tools in hand (§8). */
export type BarRole = "selection" | "hand";

/** IK — the words' row the bar stands in over the selected words (§8 "The words bar"), read by the product's own model
 * (bar-words.ts `wordsCells`). */
export interface WordsRow {
  readonly cells: readonly WordsCell[];
}

export interface SelectionBarViewProps {
  readonly cells: readonly BarCell[];
  /** The small menu's rows in their groups, as they are read — More's, or a choice's. */
  readonly groups: readonly (readonly MenuRow[])[];
  /** The menu's accessible name: the object's for More ("Note"), the act's for a choice's ("Highlight"). */
  readonly menuLabel: string;
  /** CF, 2026-12-16 — the stock the selection's card is printed on, which Make a card's paper card wears (`selectionStock`);
   * absent, the house's. */
  readonly stock?: CardStockName;
  /** Whose choices the open menu lists; null, More's. */
  readonly choosing?: Choosing | null;
  /** A plate's row whose fields stand open as it mounts (the catalog); the product opens them by taking the row. */
  readonly expandedRow?: string;
  /** A selection on screen to stand over — or an object in hand (false: the bar fades out, keeping what it said). */
  readonly shown: boolean;
  /** A gesture is on, or a note is being written — or, in hand, the object flies home: the bar steps aside (R8). */
  readonly stepAside: boolean;
  /** The small menu is open — one of the frame's open surfaces (R5). */
  readonly open: boolean;
  /** More pressed, or the menu folding. */
  readonly onOpenChange: (open: boolean) => void;
  /** A choice's button pressed: its menu opens in the one menu's place, or folds when it is the one open. */
  readonly onChoosing?: (of: Choosing) => void;
  /** Whether a press lands on another object than the selection — the controller's, by the desk's pick (track OM,
   * 2026-11-26). Such a press IS a change of selection: the menu closes at once instead of fading. */
  readonly pressSelects?: (event: PointerEvent) => boolean;
  /** Make a card, one of the desk's acts (every one but More), or a kind's act done once. */
  readonly onCell: (cell: BarCell) => void;
  /** A setting on a track taken. */
  readonly onTake?: (takes: RowTakes) => void;
  /** A row taken — a choice that asks for values with its fields' values. */
  readonly onRow: (row: MenuRow, values?: Readonly<Record<string, number | string>>) => void;
  /** A setting pointed at, or no more (null): the controller tries it on the object. */
  readonly onTry?: (tries: ActChoiceTries | null) => void;
  /** DK-12 — an object is in hand: the bar's role is the tools in hand under the head (else over the selection). */
  readonly held?: boolean;
  /** DK-12 — the tools in hand's cells (bar-hand.ts `handCells`). */
  readonly hand?: readonly HandCell[];
  /** DK-12 — the travel between the roles, ms: the anchor's `held.travelMs` (I20); the layer's 560 when it carries none. */
  readonly travelMs?: number;
  /** DK-12 — a tool used, Make a card or Download… in hand, or Done (the controller runs `ops.useHeldTool` / `ops.putDown`). */
  readonly onHand?: (cell: HandCell) => void;
  /** Reduced motion (M6, R8): every duration halved, fades only. */
  readonly reduced?: boolean;
  /** IK — words selected on a sheet being written: the words' row in place of the objects' (§8 "The words bar"); null or
   * absent, the objects' row. */
  readonly words?: WordsRow | null;
  /** IK — a words act pressed, by its id: a switch, or an act done once (the controller runs it: `runWordsAct`, bar-acts.ts). */
  readonly onWords?: (act: string) => void;
  /** A plate's fixed place (the catalog): the view places itself from it. The product places imperatively. */
  readonly fixed?: PlaceAnchor;
  readonly handleRef?: Ref<SelectionBarHandle>;
}

/** What opens the menu, as its button carries it: More, or a choice's button by whose it is. */
const opensOf = (of: Choosing | null): string => (of === null ? "more" : `${of.of}:${of.id}`);

/** A reduced-motion role change, a fade only: out at the old place, then in at the new one. */
type SwapPhase = "none" | "out" | "in";

/** The foot's travel clear of an object at work's marks, under way: out with the draw-on, back with the retract. */
type Clearing = "none" | "out" | "back";

/** The clearance the bar last stood at, and the selection it was read for. */
interface StoodClear {
  readonly atWork: boolean;
  readonly selection: string | undefined;
}

/** The retract's curve (DESIGN.md §6), as the chat's and the bloom's own CSS spell it. */
const RETRACT = "cubic-bezier(0.4, 0, 1, 1)";

/** Item 550 (2026-11-18): the foot's transform transition clear of an object at work's marks — out with the stroke's
 * draw-on on the island curve, back with its retract (DESIGN.md §6 "At work on the mat"). */
export function clearanceTransition(out: boolean): string {
  return out
    ? travelTransition(AT_WORK_MOTION.drawMs)
    : `transform ${AT_WORK_MOTION.eraseMs}ms ${RETRACT}`;
}

const NO_HAND: readonly HandCell[] = [];

export function SelectionBarView({
  cells,
  groups,
  menuLabel,
  stock = PLAIN_CARD_STOCK,
  shown,
  stepAside,
  open,
  choosing = null,
  expandedRow,
  onOpenChange,
  onChoosing,
  pressSelects,
  onCell,
  onTake,
  onRow,
  onTry,
  held = false,
  hand = NO_HAND,
  travelMs = TRAVEL_MS,
  onHand,
  reduced = false,
  words,
  onWords,
  fixed,
  handleRef,
}: SelectionBarViewProps): ReactElement {
  barStats.renders += 1;
  const paper = useMemo(() => ({ name: stock }), [stock]);
  const role: BarRole = held ? "hand" : "selection";
  const motion = barMotion(reduced);
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const handRowRef = useRef<HTMLDivElement>(null);
  const wordsRowRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** The bar's own row width, measured after each content change. */
  const widthRef = useRef(0);
  /** The tools in hand's row width, measured after each content change. */
  const handWidthRef = useRef(0);
  /** The words' row's width, measured after each content change. */
  const wordsWidthRef = useRef(0);
  const lastAnchor = useRef<PlaceAnchor | null>(fixed ?? null);
  const placed = useRef<BarPlace | null>(null);
  /** The selection the menu last stood open over (the anchor's key), until it is cut over another. */
  const openedOver = useRef<string | undefined>(undefined);
  const openRef = useRef(open);
  openRef.current = open;
  /** The role the bar is placed for — its target; the face below is what it SHOWS (they differ through a travel). */
  const roleRef = useRef<BarRole>(role);
  /** Each row's stop for the keys (R9), by its place in the row. */
  const [rovers, setRovers] = useState<Readonly<Record<RowName, number>>>(NO_ROVERS);
  const [hot, setHot] = useState<string | null>(null);
  /** The row whose fields are open under it (a choice that asks for values), or null (ICE I62). */
  const [expanded, setExpanded] = useState<string | null>(expandedRow ?? null);
  /** The row a plate opened as it mounted: its fields take no focus (the person opened none). */
  const seeded = useRef(expandedRow);
  const fieldsRef = useRef<ChoiceFieldsHandle>(null);
  const choosingRef = useRef(choosing);
  choosingRef.current = choosing;
  /** A press the keyboard made: what it opens takes the focus. */
  const fromKeys = useRef(false);
  // THE MENU FADES AS IT STOOD (track OM, 2026-11-26; M4): its rows as it last stood open stay in it until it next opens. The
  // controller names More's again as it closes, and those rows would change under the fade.
  const [stood, setStood] = useState({ groups, menuLabel });
  if (open && (stood.groups !== groups || stood.menuLabel !== menuLabel))
    setStood({ groups, menuLabel });
  const menuGroupsShown = open ? groups : stood.groups;
  const menuLabelShown = open ? menuLabel : stood.menuLabel;
  const trying = useTry(onTry);

  // AWAY for a gesture and while a note is written (R8) — and, in hand, while the object flies home: out at once, back
  // `backMs` (200) after it ends
  const [away, setAway] = useState(stepAside);
  useEffect(() => {
    if (stepAside) {
      setAway(true);
      return;
    }
    const t = setTimeout(() => setAway(false), motion.backMs);
    return () => clearTimeout(t);
  }, [stepAside, motion.backMs]);

  // THE ROLE CHANGE (DK-12, M1, R13): what the bar SHOWS (`face`) follows its role at the travel's end
  const [face, setFace] = useState<BarRole>(role);
  const faceRef = useRef<BarRole>(role);
  const [traveling, setTraveling] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [swapPhase, setSwapPhase] = useState<SwapPhase>("none");
  const swapPhaseRef = useRef<SwapPhase>("none");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // OVER AN OBJECT AT WORK (item 550): the foot's travel clear of the marks, and the clearance it last stood at (null:
  // none yet, or in hand)
  const [clearing, setClearing] = useState<Clearing>("none");
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoodClear = useRef<StoodClear | null>(null);
  const visible = shown && !away && swapPhase !== "out";
  /** Whether the bar was SEEN as of the last render committed — what a role change travels from, or not. */
  const wasVisible = useRef(visible);
  const roleSeen = useRef(role);
  /** The tools in hand as last given — they stay on their row through the travel home and its cross-fade. */
  const lastHand = useRef(hand);
  if (hand.length > 0) lastHand.current = hand;
  const handShown = role === "hand" || face === "hand" || swapping ? lastHand.current : NO_HAND;

  // IK — THE WORDS' ROW (§8 "The words bar"): in the objects' place while words are given
  const wordsRow = words ?? null;
  const wordsShown = wordsRow !== null;
  /** The words' row is what the bar shows (its width is the glass's) — read by the place and the fit. */
  const wordsModeRef = useRef(wordsShown);
  wordsModeRef.current = wordsShown;

  /** The root's transitions: its opacity's (shown, away, out — or a reduced role change's fade), the travel's transform
   * while it travels (else the foot's travel clear of an object at work's marks, item 550), and the width's while the
   * contents cross-fade. */
  const transitionOf = (
    phase: SwapPhase,
    travelOn: boolean,
    swapOn: boolean,
    shownNow: boolean,
    awayNow: boolean,
    clearOn: Clearing,
  ): string => {
    const parts = [
      phase === "out"
        ? `opacity ${motion.swapMs}ms ease-out, visibility 0s linear ${motion.swapMs}ms`
        : phase === "in"
          ? `opacity ${motion.swapMs}ms ease-out`
          : shownTransition(motion, !shownNow ? "out" : awayNow ? "away" : "in"),
    ];
    if (travelOn) parts.push(travelTransition(travelMs));
    else if (clearOn !== "none") parts.push(clearanceTransition(clearOn === "out"));
    if (swapOn) parts.push(`width ${motion.swapMs}ms ease`);
    return parts.join(", ");
  };
  /** This render's transitions with a clearance travel on (item 550): what `place` writes before the new place. */
  const clearingTransition = useRef<(clearOn: Clearing) => string>(() => "");
  clearingTransition.current = (clearOn) =>
    transitionOf(swapPhase, traveling, swapping, shown, away, clearOn);
  const travelsRef = useRef(motion.travels);
  travelsRef.current = motion.travels;

  /** The width of the row the bar stands in: the tools in hand's, the words' row shown (IK), or the objects'. */
  const rowWidth = useCallback(
    (hand: boolean): number =>
      hand ? handWidthRef.current : wordsModeRef.current ? wordsWidthRef.current : widthRef.current,
    [],
  );

  /** The width of what the bar shows — its glass — written with its place. */
  const fit = useCallback((): void => {
    const root = rootRef.current;
    if (root === null) return;
    root.style.width = `${rowWidth(faceRef.current === "hand")}px`;
  }, [rowWidth]);

  /** The row the bar stands in now. */
  const rowShown = useCallback(
    (): HTMLDivElement | null =>
      roleRef.current === "hand"
        ? handRowRef.current
        : wordsModeRef.current
          ? wordsRowRef.current
          : rowRef.current,
    [],
  );
  /** The button that opened the menu, found by its data (never by a selector built from a kind's id). */
  const openerNow = useCallback((): HTMLElement | undefined => {
    const key = opensOf(choosingRef.current);
    return [...(rowShown()?.querySelectorAll<HTMLElement>("[data-opens]") ?? [])].find(
      (el) => el.dataset.opens === key,
    );
  }, [rowShown]);

  /** THE MENU'S PLACE (OM-D6): hung from the button that opened it, written imperatively as the bar's is. */
  const layoutMenu = useCallback((): void => {
    const root = rootRef.current;
    const menu = menuRef.current;
    const at = placed.current;
    const anchor = lastAnchor.current;
    if (root === null || menu === null || !openRef.current || at === null || anchor === null)
      return;
    // open, it is this selection's, and its motion is its own again (a cut, below, lasts until it opens)
    openedOver.current = anchor.selection;
    delete root.dataset.cut;
    menu.style.maxHeight = "none";
    const opener = openerNow();
    const inHand = roleRef.current === "hand";
    const place = hangMenu(
      at,
      { x: at.x + (opener?.offsetLeft ?? 0), width: opener?.offsetWidth ?? rowWidth(inHand) },
      { width: menu.offsetWidth, height: menu.offsetHeight },
      anchor.view,
      inHand ? "down" : undefined,
    );
    menu.style.left = `${place.x - at.x}px`;
    menu.style.top = `${place.y - at.y}px`;
    menu.style.maxHeight = `${place.height}px`;
    const mid = at.x + (opener?.offsetLeft ?? 0) + (opener?.offsetWidth ?? 0) / 2 - place.x;
    menu.style.transformOrigin = `${mid.toFixed(1)}px ${place.up ? "100%" : "0"}`;
    root.dataset.dir = place.up ? "up" : "down";
    root.dataset.scroll = place.scroll ? "true" : "false";
  }, [openerNow, rowWidth]);

  /** Item 550: the foot travels clear of the marks (`out`) or back — while the bar is seen and travels at all. The
   * transition goes on before the new place is written, and comes off one beat past its end. */
  const travelClear = useCallback((root: HTMLElement, out: boolean): void => {
    if (!wasVisible.current || !travelsRef.current) return;
    const kind: Clearing = out ? "out" : "back";
    if (clearTimer.current !== null) clearTimeout(clearTimer.current);
    root.style.transition = clearingTransition.current(kind);
    setClearing(kind);
    clearTimer.current = setTimeout(
      () => {
        clearTimer.current = null;
        setClearing("none");
      },
      (out ? AT_WORK_MOTION.drawMs : AT_WORK_MOTION.eraseMs) + TRAVEL_GRACE_MS,
    );
  }, []);
  useEffect(
    () => () => {
      if (clearTimer.current !== null) clearTimeout(clearTimer.current);
    },
    [],
  );

  const place = useCallback(
    (anchor: PlaceAnchor, now = true): void => {
      lastAnchor.current = anchor;
      if (!now) return;
      const root = rootRef.current;
      const inHand = roleRef.current === "hand";
      const w = rowWidth(inHand);
      const at = inHand ? placeHand(anchor.view, w) : placeBar(anchor, w, anchor.clear ?? 0);
      if (root === null || at === null) return;
      placed.current = at;
      // a reduced role change places at its swap point, unseen (a fade only): this anchor is remembered for it
      if (swapPhaseRef.current === "out") return;
      // item 550: a clearance that turned on or off over the same selection travels; in hand there is none
      const atWork = !inHand && (anchor.clear ?? 0) > 0;
      const stood = stoodClear.current;
      stoodClear.current = inHand ? null : { atWork, selection: anchor.selection };
      if (
        stood !== null &&
        stood.atWork !== atWork &&
        stood.selection !== undefined &&
        stood.selection === anchor.selection
      ) {
        travelClear(root, atWork);
      }
      root.style.transform = `translate(${(at.x + w / 2).toFixed(1)}px, ${at.y.toFixed(1)}px) translateX(-50%)`;
      root.dataset.below = at.below ? "true" : "false";
      fit();
      barStats.placements += 1;
      // track OM (2026-11-26): over another selection than the one its menu stood open over, the menu closes AT ONCE.
      // `data-cut` takes its fade off until it next opens, so a fold that a press on this object began is never carried here
      const over = openedOver.current;
      if (
        !openRef.current &&
        over !== undefined &&
        anchor.count > 0 &&
        anchor.selection !== undefined &&
        anchor.selection !== over
      ) {
        openedOver.current = undefined;
        root.dataset.cut = "";
      }
      layoutMenu();
    },
    [layoutMenu, fit, travelClear, rowWidth],
  );
  useImperativeHandle(handleRef, () => ({ place }), [place]);

  const clearTimers = useCallback((): void => {
    for (const t of timers.current) clearTimeout(t);
    timers.current = [];
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  // THE ROLE CHANGE — declared before the content's measure-and-place, so the travel's transition is on before the new
  // place is written (else the bar jumps). Seen, it TRAVELS: the transform over `travelMs` on the island curve, the face
  // changing at the travel's last 120 ms (the rows cross-fade and the glass's width follows), the transition off at the
  // end so a moving selection places instantly again. Reduced (M6): out over half the swap, the new place and face, in
  // over the other half. Unseen (the bar hidden as the hand came or went): the new face at once, placed where it stands.
  useLayoutEffect(() => {
    if (role === roleSeen.current) return;
    roleSeen.current = role;
    roleRef.current = role;
    // a role change travels on its own: the clearance is read afresh from the next place (item 550)
    stoodClear.current = null;
    clearTimers();
    const root = rootRef.current;
    const settle = (): void => {
      faceRef.current = role;
      setFace(role);
    };
    if (!wasVisible.current || root === null) {
      setTraveling(false);
      setSwapping(false);
      swapPhaseRef.current = "none";
      setSwapPhase("none");
      settle();
      return;
    }
    if (!motion.travels) {
      swapPhaseRef.current = "out";
      setSwapPhase("out");
      timers.current.push(
        setTimeout(() => {
          settle();
          swapPhaseRef.current = "in";
          setSwapPhase("in");
          const anchor = lastAnchor.current;
          if (anchor !== null) place(anchor);
          timers.current.push(
            setTimeout(() => {
              swapPhaseRef.current = "none";
              setSwapPhase("none");
            }, motion.swapMs),
          );
        }, motion.swapMs),
      );
      return;
    }
    root.style.transition = transitionOf("none", true, false, true, false, "none");
    setTraveling(true);
    setSwapping(false);
    timers.current.push(
      setTimeout(
        () => {
          settle();
          setSwapping(true);
        },
        swapAt(motion, travelMs),
      ),
      setTimeout(() => {
        setTraveling(false);
        setSwapping(false);
      }, travelMs + TRAVEL_GRACE_MS),
    );
  }, [role]);

  // what was seen, for the next role change (after the role change has read it)
  useLayoutEffect(() => {
    wasVisible.current = visible;
  });

  // the face changed: the glass takes the width of what it now shows (over the cross-fade, while `swapping`)
  useLayoutEffect(() => {
    faceRef.current = face;
    fit();
  }, [face, fit]);

  // A content change: measure the rows, then place from the last anchor — the publish that changed
  // the content placed nothing (the controller leaves it to this), so it is still one placement for one publish.
  useLayoutEffect(() => {
    widthRef.current = rowRef.current?.offsetWidth ?? 0;
    handWidthRef.current = handRowRef.current?.offsetWidth ?? 0;
    wordsWidthRef.current = wordsRowRef.current?.offsetWidth ?? 0;
    const anchor = fixed ?? lastAnchor.current;
    if (anchor !== null) place(anchor);
  }, [cells, handShown, menuGroupsShown, expanded, fixed, place, wordsRow]);

  /** A row's element by its id (no selector built from it). */
  const rowElement = useCallback(
    (id: string): HTMLElement | undefined =>
      [...(menuRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].find(
        (el) => el.dataset.row === id,
      ),
    [],
  );

  // the menu's place follows `open` and whose it is; opened from the keyboard, its first row that can be taken takes the focus
  const opened = open ? opensOf(choosing) : "";
  useLayoutEffect(() => {
    layoutMenu();
    if (opened === "") {
      setHot(null);
      return;
    }
    const keys = fromKeys.current;
    fromKeys.current = false;
    const first = keys ? groupsRef.current.flat().find((r) => r.waits === undefined) : undefined;
    setHot(first?.id ?? null);
    if (first !== undefined) rowElement(first.id)?.focus({ preventScroll: true });
  }, [opened, layoutMenu, rowElement]);
  // a row's fields close with the menu, and when another takes its place (state kept from the last render)
  const [openedSeen, setOpenedSeen] = useState(opened);
  if (openedSeen !== opened) {
    setOpenedSeen(opened);
    setExpanded(null);
  }
  // and nothing is tried on once the menu folds, or the bar goes
  const offTry = trying.off;
  useEffect(() => {
    if (opened === "" || !visible) offTry();
  }, [opened, visible, offTry]);

  /** Where the focus goes back to as the menu folds from the keyboard: the button that opened it. */
  const focusOrigin = useCallback((): void => {
    openerNow()?.focus({ preventScroll: true });
  }, [openerNow]);

  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  /** The rows a key walks, as they are read — those that can be taken. */
  const takeable = useCallback(
    (): MenuRow[] => groups.flat().filter((row) => row.waits === undefined),
    [groups],
  );

  const walk = useCallback(
    (key: "ArrowUp" | "ArrowDown"): void => {
      const rows = takeable();
      if (rows.length === 0) return;
      const at = rows.findIndex((row) => row.id === hot);
      const down = key === "ArrowDown";
      const next =
        rows[
          at < 0 ? (down ? 0 : rows.length - 1) : (at + (down ? 1 : rows.length - 1)) % rows.length
        ];
      if (next === undefined) return;
      setHot(next.id);
      if (rootRef.current?.contains(document.activeElement))
        rowElement(next.id)?.focus({ preventScroll: true });
    },
    [hot, takeable, rowElement],
  );

  const take = useCallback(
    (row: MenuRow): void => {
      if (row.waits !== undefined) return;
      // a choice that asks for values opens its fields under its row
      if (row.fields !== undefined) {
        seeded.current = undefined;
        setExpanded((now) => (now === row.id ? null : row.id));
        return;
      }
      onOpenChange(false);
      onRow(row);
      offTry();
    },
    [onOpenChange, onRow, offTry],
  );
  /** The choice taken with its fields' values, the menu folding. */
  const use = useCallback(
    (row: MenuRow, values: Readonly<Record<string, number | string>>): void => {
      const inside = rootRef.current?.contains(document.activeElement) === true;
      onOpenChange(false);
      onRow(row, values);
      if (inside) focusOrigin();
    },
    [onOpenChange, onRow, focusOrigin],
  );

  // OPEN: it closes on Esc — taken before the desk's Esc ladder (R5) — and on a press anywhere else; ↑ ↓ walk and
  // Return takes, wherever the focus is but a field being typed in (the desk's arrows never nudge under a menu)
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      const root = rootRef.current;
      if (root?.contains(event.target as Node)) return;
      // a press on another object IS a change of selection (track OM, 2026-11-26): the menu closes at once, nothing of it
      // fading over the object it leaves; on the bare mat or the selection itself it fades (M4)
      if (root !== null && pressSelects?.(event) === true) {
        openedOver.current = undefined;
        root.dataset.cut = "";
      }
      onOpenChange(false);
    };
    const onKey = (event: globalThis.KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName));
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        // in a choice's field: its value put back first; Esc again folds the menu (§8 "More, and a choice's menu")
        if (
          typing &&
          rootRef.current?.contains(target) === true &&
          fieldsRef.current?.escape() === true
        )
          return;
        const inside = rootRef.current?.contains(document.activeElement) === true;
        onOpenChange(false);
        if (inside) focusOrigin();
        return;
      }
      if (typing) return;
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        event.stopImmediatePropagation();
        walk(event.key);
        return;
      }
      if (event.key === "Enter") {
        const row = takeable().find((r) => r.id === hot);
        if (row === undefined) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        take(row);
        if (row.fields === undefined && rootRef.current?.contains(document.activeElement))
          focusOrigin();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, onOpenChange, pressSelects, walk, take, takeable, hot, focusOrigin]);

  // A PRESS ON THE WORDS' ROW KEEPS THE FOCUS where it is (§8, I60): the editor's field holds it and the range with it, so
  // the act runs on the words — the default of every press's `pointerdown` and `mousedown` prevented (the click still comes)
  useEffect(() => {
    const root = rootRef.current;
    if (root === null || !wordsShown) return;
    const keep = (event: Event): void => event.preventDefault();
    root.addEventListener("pointerdown", keep);
    root.addEventListener("mousedown", keep);
    return () => {
      root.removeEventListener("pointerdown", keep);
      root.removeEventListener("mousedown", keep);
    };
  }, [wordsShown]);

  // THE TOOLBARS' KEYS (R9), one way for the three rows: ← → between a row's stops — a track's settings each a stop — Home End to its
  // ends, Esc back to the desk, Enter and Space press, ↑ ↓ open the menu of a button that has one. Each is taken from the desk's keymap
  // (its arrows nudge, its ⏎ opens, its Esc climbs out). The stops are the row's own `[data-stop]`s, in their order.
  const onRowKey = (name: RowName) => (event: KeyboardEvent<HTMLDivElement>) => {
    const row = event.currentTarget;
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-stop]");
    if (target === null || !row.contains(target)) return;
    const stops = [...row.querySelectorAll<HTMLElement>("[data-stop]")];
    const at = stops.indexOf(target);
    const go = (to: number): void => {
      event.preventDefault();
      const next = (to + stops.length) % stops.length;
      setRovers((now) => ({ ...now, [name]: next }));
      stops[next]?.focus();
    };
    switch (event.key) {
      case "ArrowRight":
        go(at + 1);
        return;
      case "ArrowLeft":
        go(at - 1);
        return;
      case "Home":
        go(0);
        return;
      case "End":
        go(stops.length - 1);
        return;
      case "Escape":
        if (open) return; // the open menu's own Esc (above) takes it first
        event.preventDefault();
        target.blur();
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        fromKeys.current = true;
        target.click();
        return;
      case "ArrowUp":
      case "ArrowDown":
        event.preventDefault();
        if (target.dataset.opens === undefined || open) return;
        fromKeys.current = true;
        target.click();
        return;
    }
  };
  /** A press answered: the keyboard's mark is spent unless a menu is opening on it. */
  const pressed = (act: () => void, opens = false): void => {
    if (!opens) fromKeys.current = false;
    act();
  };

  /** The row's one stop the Tab key reaches: the last one the keys were at, the first where the row has become shorter. */
  const countOf = (row: readonly (BarCell | HandCell | WordsCell)[]): number =>
    row.reduce((n, cell) => n + stopsOf(cell), 0);
  const stopsIn: Readonly<Record<RowName, number>> = {
    selection: countOf(cells),
    hand: countOf(handShown),
    words: countOf(wordsRow?.cells ?? []),
  };
  /** One of a row's buttons: its place among the row's stops, and the focus it takes. */
  const stopOf = (name: RowName, index: number): Stop => ({
    "data-stop": index,
    tabIndex: index === (rovers[name] < stopsIn[name] ? rovers[name] : 0) ? 0 : -1,
    onFocus: () => setRovers((now) => (now[name] === index ? now : { ...now, [name]: index })),
  });
  const faint = (off: boolean) => (off ? { "aria-disabled": true, "data-disabled": "" } : {});

  // THE CELLS the three rows share: Make a card, a track, a choice's button, More, one of the desk's acts
  const copyNode = (tip: string, label: string, stop: Stop, act: () => void): ReactElement => (
    <button
      key="copy"
      type="button"
      className="vf-bar-copy"
      data-act="copy"
      title={tip}
      onClick={() => pressed(act)}
      {...stop}
    >
      <PaperCard stock={paper} />
      <span>{label}</span>
    </button>
  );

  /** A choice's settings on the bar (OM-D6): a track, the one it is on raised; each is a press, and shows itself on the object while it
   * is pointed at. */
  const trackNode = (
    cell: TrackCell,
    of: ChoiceOf,
    first: number,
    name: RowName,
    gap = false,
  ): ReactElement => (
    <span
      key={`${of}-${cell.id}`}
      className="vf-bar-track"
      role="radiogroup"
      aria-label={cell.label}
      data-track={`${of}:${cell.id}`}
      {...(gap ? { "data-gap": "" } : {})}
      {...faint(cell.disabled === true)}
    >
      {cell.choices.map((c, k) => {
        const tries = trying.on(cell.disabled === true ? undefined : c.said.tries, c.on);
        const stop = stopOf(name, first + k);
        return (
          // biome-ignore lint/a11y/useSemanticElements: one of a track's settings, a button among the bar's
          <button
            key={c.id}
            type="button"
            role="radio"
            className="vf-bar-set"
            data-choice={c.id}
            aria-checked={c.on}
            aria-label={c.label}
            title={c.hint === undefined ? c.label : `${c.label}  ${c.hint}`}
            {...tries}
            {...stop}
            onFocus={(event) => {
              stop.onFocus();
              tries.onFocus?.(event);
            }}
            onClick={() =>
              pressed(() => {
                if (cell.disabled === true) return;
                if (open) onOpenChange(false);
                onTake?.({ of, id: cell.id, choice: c.id });
                trying.off();
              })
            }
          >
            {c.face === undefined ? null : <ChoiceFaceView face={c.face} label={c.label} />}
          </button>
        );
      })}
    </span>
  );

  /** A choice act that opens its menu: the choice it is on as it is drawn, or by name, and a chevron turned down. */
  const choiceNode = (cell: ChoiceCell, of: ChoiceOf, stop: Stop, gap = false): ReactElement => {
    const on = open && choosing?.of === of && choosing.id === cell.id;
    return (
      <button
        key={`${of}-${cell.id}`}
        type="button"
        className="vf-bar-cell vf-bar-choice"
        data-act={`${of}:${cell.id}`}
        data-opens={opensOf({ of, id: cell.id })}
        {...(cell.face === undefined ? { "data-named": "" } : {})}
        {...(cell.mixed ? { "data-mixed": "" } : {})}
        {...(gap ? { "data-gap": "" } : {})}
        aria-label={cell.tip}
        title={cell.tip}
        aria-haspopup="menu"
        aria-expanded={on}
        {...faint(cell.disabled === true)}
        onClick={() =>
          pressed(() => {
            if (cell.disabled !== true) onChoosing?.({ of, id: cell.id });
          }, true)
        }
        {...stop}
      >
        {cell.face !== undefined ? (
          <ChoiceFaceView face={cell.face} label={cell.label} />
        ) : (
          <>
            {cell.glyph === undefined ? null : <KindGlyph glyph={cell.glyph} label={cell.label} />}
            <span className="vf-bar-choice-label">{cell.current}</span>
          </>
        )}
        <FieldGlyph name="chevron" size={12} turn={90} className="vf-bar-chevron" />
      </button>
    );
  };

  const moreNode = (label: string, tip: string, stop: Stop): ReactElement => {
    const on = open && choosing === null;
    return (
      <button
        key="more"
        type="button"
        className="vf-bar-cell"
        data-act="more"
        data-opens="more"
        aria-label={label}
        title={tip}
        aria-haspopup="menu"
        aria-expanded={on}
        // over a choice's menu, More's own opens in its place
        onClick={() => pressed(() => onOpenChange(!on), true)}
        {...stop}
      >
        <FieldGlyph name="ellipsis" size={16} />
      </button>
    );
  };

  const deskNode = (cell: DeskCell, stop: Stop, act: () => void): ReactElement => (
    <button
      key={cell.act}
      type="button"
      className="vf-bar-cell"
      data-act={cell.act}
      aria-label={cell.label}
      title={cell.tip}
      onClick={() => pressed(act)}
      {...stop}
    >
      <FieldGlyph name={cell.glyph} size={16} />
    </button>
  );

  /** A kind's act: its glyph, its own colour, or its name (R3); a switch, lit while its kind says it is on (OM-D7). */
  const actNode = (
    cell: {
      readonly id: string;
      readonly label: string;
      readonly tip?: string;
      readonly glyph: ToolCell["glyph"];
      readonly disabled?: boolean;
      readonly swatch?: string;
      readonly on?: boolean;
    },
    of: ChoiceOf,
    stop: Stop,
    act: () => void,
  ): ReactElement => (
    <button
      key={`${of}-${cell.id}`}
      type="button"
      className={
        cell.swatch !== undefined
          ? "vf-bar-cell vf-bar-swatch"
          : cell.glyph === undefined
            ? "vf-bar-cell vf-bar-cell--text"
            : "vf-bar-cell"
      }
      data-act={`${of}:${cell.id}`}
      aria-label={cell.label}
      title={cell.tip ?? cell.label}
      {...(cell.on === undefined
        ? {}
        : { "aria-pressed": cell.on, "data-switch": "", ...(cell.on ? { "data-on": "" } : {}) })}
      {...faint(cell.disabled === true)}
      onClick={() =>
        pressed(() => {
          if (cell.disabled !== true) act();
        })
      }
      {...stop}
    >
      {cell.swatch !== undefined ? (
        <ChoiceFaceView
          face={{ by: "paint", shape: "dot", paint: cell.swatch }}
          label={cell.label}
        />
      ) : cell.glyph === undefined ? (
        cell.label
      ) : (
        <KindGlyph glyph={cell.glyph} label={cell.label} />
      )}
    </button>
  );
  const ruleNode = (at: string): ReactElement => (
    <span key={`rule-${at}`} className="vf-bar-rule" aria-hidden="true" />
  );

  /** A press on the row folds an open menu first: the bar's other acts are not its. */
  const run = (act: () => void) => (): void => {
    if (open) onOpenChange(false);
    act();
  };

  /** A row's cells drawn in order, each told its first stop. */
  const drawRow = <C,>(
    row: readonly C[],
    stopsIn: (cell: C) => number,
    node: (cell: C, first: number, index: number) => ReactElement,
  ): ReactElement[] => {
    let next = 0;
    return row.map((cell, index) => {
      const first = next;
      next += stopsIn(cell);
      return node(cell, first, index);
    });
  };

  // over a selection: Make a card │ the object's own │ Duplicate · More │ Delete
  const cellNode = (cell: BarCell, first: number): ReactElement => {
    const stop = stopOf("selection", first);
    switch (cell.kind) {
      case "rule":
        return ruleNode(cell.at);
      case "words":
        return (
          <span key="words" className="vf-bar-words" data-bar-words="">
            {cell.label}
          </span>
        );
      case "copy":
        return copyNode(
          cell.tip,
          cell.label,
          stop,
          run(() => onCell(cell)),
        );
      case "act":
        return actNode(
          cell,
          "act",
          stop,
          run(() => onCell(cell)),
        );
      case "track":
        return trackNode(cell, "act", first, "selection");
      case "choice":
        return choiceNode(cell, "act", stop);
      case "desk":
        return cell.act === "more"
          ? moreNode(cell.label, cell.tip, stop)
          : deskNode(
              cell,
              stop,
              run(() => onCell(cell)),
            );
    }
  };

  // THE TOOLS IN HAND (§8 "Tools in hand"): Make a card │ the kind's tools, Download…, More │ what the kind says │ Done
  const handNode = (cell: HandCell, first: number): ReactElement => {
    const stop = stopOf("hand", first);
    const used = run(() => onHand?.(cell));
    switch (cell.kind) {
      case "rule":
        return ruleNode(cell.at);
      case "copy":
        return copyNode(cell.tip, cell.label, stop, used);
      case "track":
        return trackNode(cell, "tool", first, "hand", cell.gap);
      case "choice":
        return choiceNode(cell, "tool", stop, cell.gap);
      case "desk":
        return deskNode(cell, stop, used);
      case "more":
        return moreNode(cell.label, cell.tip, stop);
      case "readout":
        return (
          <span key="readout" className="vf-bar-readout" data-readout="">
            {cell.text}
          </span>
        );
      case "done":
        return (
          <button
            key="done"
            type="button"
            className="vf-bar-done"
            data-act="done"
            title={cell.tip}
            onClick={() => pressed(used)}
            {...stop}
          >
            {cell.label}
          </button>
        );
      case "tool":
        return toolNode(cell, stop, used);
    }
  };
  const toolNode = (cell: ToolCell, stop: Stop, used: () => void): ReactElement => {
    const off = cell.look === "faint" || cell.disabled;
    return (
      <button
        key={`tool-${cell.id}`}
        type="button"
        className={
          cell.look === "dot"
            ? "vf-bar-cell vf-bar-dot"
            : cell.glyph === undefined
              ? "vf-bar-cell vf-bar-cell--text"
              : "vf-bar-cell"
        }
        data-tool={cell.id}
        data-look={cell.look}
        data-run={cell.run}
        {...(cell.gap ? { "data-gap": "" } : {})}
        {...(cell.on ? { "data-on": "" } : {})}
        aria-label={cell.label}
        title={cell.tip}
        {...(cell.presses ? { "aria-pressed": cell.on } : {})}
        {...(cell.look === "action" && cell.presses ? { "data-switch": "" } : {})}
        {...(off ? { "aria-disabled": true } : {})}
        {...(cell.disabled ? { "data-disabled": "" } : {})}
        onClick={() =>
          pressed(() => {
            if (!off) used();
          })
        }
        {...stop}
      >
        {cell.look === "dot" ? (
          <ChoiceFaceView
            face={{ by: "paint", shape: "dot", paint: cell.swatch }}
            label={cell.label}
          />
        ) : cell.glyph === undefined ? (
          cell.label
        ) : (
          <KindGlyph glyph={cell.glyph} label={cell.label} />
        )}
      </button>
    );
  };

  // IK — over the words selected on a sheet: the pens' track · Highlight ▾ │ Strike · Underline · Clear │ More, as the kind declares them
  const wordsNode = (cell: WordsCell, first: number, index: number): ReactElement => {
    const stop = stopOf("words", first);
    switch (cell.kind) {
      case "rule":
        return ruleNode(String(index));
      case "track":
        return trackNode(cell, "word", first, "words");
      case "choice":
        return choiceNode(cell, "word", stop);
      case "act":
        return actNode(
          cell,
          "word",
          stop,
          run(() => onWords?.(cell.id)),
        );
      case "more":
        return moreNode(cell.label, cell.tip, stop);
    }
  };

  const rootStyle = {
    "--vf-bar-menu-ms": `${motion.menuMs}ms`,
    "--vf-bar-out-ms": `${motion.contentOutMs}ms`,
    "--vf-bar-swap-ms": `${motion.swapMs}ms`,
    opacity: visible ? 1 : 0,
    visibility: visible ? "visible" : "hidden",
    transition: transitionOf(swapPhase, traveling, swapping, shown, away, clearing),
  } as CSSProperties;

  const selectionShown = face === "selection";
  /** The objects' row is the one shown: over a selection, and no words given (IK). */
  const objectsShown = selectionShown && !wordsShown;
  return (
    <div
      ref={rootRef}
      className="vf-bar"
      data-selection-bar=""
      data-shown={visible ? "true" : "false"}
      data-motion={motion.grows ? "grow" : "fade"}
      data-role={role}
      data-face={face}
      {...(traveling ? { "data-traveling": "" } : {})}
      {...(open ? { "data-open": "" } : {})}
      {...(wordsShown ? { "data-words": "" } : {})}
      style={rootStyle}
      inert={!visible}
    >
      <div className="vf-bar-glass" aria-hidden="true" />
      <div
        ref={rowRef}
        className="vf-bar-row"
        data-face-row="selection"
        role="toolbar"
        aria-label="Selection"
        aria-orientation="horizontal"
        {...(objectsShown ? {} : { "aria-hidden": true })}
        inert={!objectsShown}
        onKeyDown={onRowKey("selection")}
        style={{ height: BAR.height }}
      >
        {drawRow(cells, stopsOf, cellNode)}
      </div>
      {wordsRow === null ? null : (
        <div
          ref={wordsRowRef}
          className="vf-bar-row"
          data-face-row="words"
          role="toolbar"
          aria-label={WORDS_TOOLBAR}
          aria-orientation="horizontal"
          {...(selectionShown ? {} : { "aria-hidden": true })}
          inert={!selectionShown}
          onKeyDown={onRowKey("words")}
          style={{ height: BAR.height }}
        >
          {drawRow(wordsRow.cells, stopsOf, wordsNode)}
        </div>
      )}
      {handShown.length === 0 ? null : (
        <div
          ref={handRowRef}
          className="vf-bar-row vf-bar-row--hand"
          data-face-row="hand"
          role="toolbar"
          aria-label="Tools in hand"
          aria-orientation="horizontal"
          {...(selectionShown ? { "aria-hidden": true } : {})}
          inert={selectionShown}
          onKeyDown={onRowKey("hand")}
          style={{ height: BAR.height }}
        >
          {drawRow(handShown, stopsOf, handNode)}
        </div>
      )}
      <BarMenu
        groups={menuGroupsShown}
        label={menuLabelShown}
        open={open}
        hot={hot}
        onHot={setHot}
        onTake={take}
        expanded={expanded}
        onUse={use}
        fieldsRef={fieldsRef}
        focusFields={seeded.current !== expanded}
        tries={(row) => trying.on(row.tries, row.checked === true)}
        menuRef={menuRef}
      />
    </div>
  );
}

/** The bar's three rows, as their stops are kept. */
type RowName = "selection" | "hand" | "words";
const NO_ROVERS: Readonly<Record<RowName, number>> = { selection: 0, hand: 0, words: 0 };

/** A button's place among its row's stops. */
interface Stop {
  readonly "data-stop": number;
  readonly tabIndex: number;
  readonly onFocus: () => void;
}

/** How many of a cell's parts a key can reach: none of a rule, the missing face's words or the kind's word; each of a track's. */
function stopsOf(cell: BarCell | HandCell | WordsCell): number {
  switch (cell.kind) {
    case "rule":
    case "words":
    case "readout":
      return 0;
    case "track":
      return cell.choices.length;
    default:
      return 1;
  }
}
