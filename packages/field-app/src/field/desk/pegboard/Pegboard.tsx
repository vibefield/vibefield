import {
  type CanvasEngine,
  type Entity,
  hungTypes,
  Position,
  PrefabId,
  Size,
  specimensOf,
  trayEntity,
  trayFocus,
  trayHung,
} from "@vibecook/ice";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { isField } from "../../../frame/cards/caret";
import { type FrameSurface, foldSurface } from "../../../frame/frame-surface";
import { requestView } from "../../../frame/view-state";
import { viewKeysOf } from "../../../frame/views";
import { getHost } from "../../../host";
import {
  getPluginRegistrySnapshot,
  usePluginRegistrySnapshot,
} from "../../../plugin-host/plugin-registry-store";
import { isSearchChord } from "../../product-chords";
import { currentDesk, type MountedDesk } from "../desk-door";
import {
  boardDoor,
  boardReveal,
  dropBoardReveal,
  hungOf,
  requestBoardFocus,
  subscribeBoard,
  subscribeBoardFocusRequest,
  subscribeBoardReveal,
  takeBoardFocusRequest,
} from "./board-door";
import { boardPort } from "./board-port";
import { boardItemsOf, objectAboutOf, searchBoard, searchWords } from "./board-search";
import { boardStats } from "./board-stats";
import { bandStyle, chipStyle, emptyStyle, PegboardView, ringStyle } from "./PegboardView";
import {
  type BoardSpecimen,
  boardHold,
  boardPacks,
  boardSpecimens,
  type ChipPlace,
  chipUnderFit,
  chipUnderPointer,
  type DrawnDrawer,
  emptyClearRects,
  filterOptions,
  type LaidSpecimen,
  offBoard,
  packTitlesOf,
  placeBand,
  placeEmpty,
  revealPlan,
  revealStep,
  rowStep,
} from "./pegboard-model";
import { foundWords, nothingWords } from "./pegboard-words";

// THE PEGBOARD'S CONTROLLER (DK-13; DESIGN.md §8 "The pegboard — Objects, behind the line"; R14, R19, R21, P3c). The
// board rises behind the line — the DESK's own drawer, `handle.tray` — and the line's create is its door (the create
// calls `toggle()`; `frame/Composer.tsx`). This keeps the rest:
//  - ONE SURFACE AT A TIME: Objects is one of the frame's open surfaces (§10). The tray's `open` is the truth and the
//    frame's one value follows it — a board the desk shut (Esc on the desk, a click on the dimmed desk, a take handed
//    out) folds "objects"; another surface opening (the hand raised, the pill's sheet, a menu, the palette, a
//    change of view) shuts the board; "objects" asked of the owner with the board shut opens it, and a refusal (in hand)
//    folds it.
//  - THE HEADER BAND (BD-2, 2026-12-05), placed imperatively each time the tray publishes — following the drawer every
//    frame of its slide, fading in over its last 40 % — never a render per frame: the search field at its left end,
//    THE FILTERS centred — All, then the PACKS of what the board hangs (MK-S1, 2026-12-16: `boardPacks`; P3c: a plugin
//    on), in the packs' order, each by its record's name, chosen by a click or ← → Home End — and More in Plugins… at its
//    right end, all three carved into the wood. The pack chosen is this host's own: never ICE's category, whose words the
//    engine's own objects keep.
//  - WHAT THE BOARD HOLDS (MK-S1): ONE `tray.only`, decided in one place (`boardHold`) from three reasons — a search's
//    matches, which win; the chosen pack's objects; a set shown after an install, which holds by choosing its pack — and
//    None (All). A filter pressed ends a search and a showing; the board folding ends all three.
//  - SWITCHED OFF THE PEGBOARD (MK-D9; MK-S1, 2026-12-16): the objects a person took off the board in Plugins (the
//    snapshot's `offPegboard`) hang nowhere — the desk told as it mounts and at each snapshot (`tray.hide`, ICE I54),
//    from an effect, never inside its frame — and no filter offers them, no search finds them. The board is the hide's
//    one caller; a plugin that is off (the mount's off set) and the held set are their own doors, and stack.
//  - INSERTING BY KEYBOARD (R14), on ICE's own doors since desk.6 (I37; DK-17b retired DK-13's re-derived focus, take
//    and scroll): the board a stop of Tab after the filters, its first specimen focused as it takes the keyboard
//    (`tray.focus("first")`); ← → ICE's walk in the lay's order (`focus("prev" | "next")`), ↑ ↓ the specimen nearest in
//    the row above or below, focused by its id — ICE scrolls the least that shows it; the RING over the focused object
//    where the last frame drew it (`anchor().focused.rect`, 2 out); ⏎ `tray.lay()` — the tray's own take at the view's
//    centre, one undo step, selected, the board folding as a handed take's does; Esc closes the board.
//  - MORE IN PLUGINS… (MK-D1; BD-D5 (a)): at the band's right end; a press hands the frame the board's chosen pack
//    (`onMorePlugins`, MK-S1: the pack's id, read back from its group): the frame opens the Plugins popup on it, which
//    folds the board.
//  - THE SEARCH (BD-3, 2026-12-05; BD-D7, BD-D8 (a)): the field's words matched against what the board hangs
//    (`searchBoard`: names, packs' names and descriptions), the matches laid together as a held set
//    through the board's port (`boardPort().only`), the best focused and ringed once ICE hangs it. With the board out any
//    printable key but a space starts a search (B too: the line's B only raises the board), ⌘F puts the caret in the
//    field; there ← → ↑ ↓ walk the board, ⏎ lays the focused object, Esc clears the words and then folds the board. A
//    filter pressed, or the board folding, ends the search; no word is chosen while one stands.
//  - AN EMPTY SEARCH (BD-4, 2026-12-05; BD-D9 (a)): the board's port holds the empty set (ICE I64), so the face shows
//    its wood and holes and the chrome says so over it — its sentence and an offer of Plugins carrying the words,
//    placed per publish as the band is — the rects they stand on handed to the board (`boardPort().clear`), so it
//    drills no hole under them. The offer, ⏎ in the field while nothing matches, and More in Plugins… while a search
//    stands open Plugins on Discover searching the words; the status line says it too.
//  - THE NAME CHIP (BD-5, 2026-12-05; BD-D4 (d)): under the keyboard's ring the focused object's name, centred 10 under
//    its fit; else under the pointer the name of the specimen it is over (the port's `hovered`, ICE I64), 4 right of
//    the pointer and 24 under it — the pointer read from the window's own pointer events, never from ICE's canvas.
//    None while the board slides, while an object is in hand or under a cover.
//  - A SET SHOWN AFTER AN INSTALL (MK-D8's fallback B, MK-E14; MK-4d): the popup's act asks it (`showOnBoard`); over
//    a covered view Canvas first, then the board raised holding the keyboard, on the set's first pack in the
//    board's order with its first object focused, asked again on each publish until the board hangs the set. A view
//    that covers the desk once the showing stood on Canvas is the person's move: the showing goes, Canvas not asked.

/** A set's key: its types in any order, so a set asked again in another order asks ICE nothing. */
const setKey = (types: readonly string[]): string => [...types].sort().join("\n");

const isEditable = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable);

/** What the board SAYS — its re-render key: the facts that change what the chrome shows, never the slide's frames. */
interface BoardState {
  readonly ready: boolean;
  readonly open: boolean;
  /** The mounted desk (a remount brings a new off set, a new door). */
  readonly desk: string;
}

const NO_BOARD: BoardState = {
  ready: false,
  open: false,
  desk: "",
};
let lastKey = "";
let lastState: BoardState = NO_BOARD;
function boardState(): BoardState {
  const desk = currentDesk();
  const door = boardDoor();
  if (desk === null || door === null) {
    lastKey = "";
    lastState = NO_BOARD;
    return NO_BOARD;
  }
  const a = door.anchor();
  const next: BoardState = {
    ready: true,
    open: a.open,
    desk: `${desk.generation}.${desk.mount}`,
  };
  const key = JSON.stringify(next);
  if (key !== lastKey) {
    lastKey = key;
    lastState = next;
  }
  return lastState;
}
const subscribeCounted = (fn: () => void): (() => void) =>
  subscribeBoard(() => {
    boardStats.publishes += 1;
    fn();
  });

/** The person chose on the board themselves (a filter, a key): a showing still standing goes (MK-4d). */
function movedOn(): void {
  const want = boardReveal();
  if (want !== null) dropBoardReveal(want.id);
}

/** What the board hangs nowhere on `desk`: the kinds it was mounted without and what a person switched off the
 * pegboard (`offBoard`). */
const offOf = (
  desk: MountedDesk,
  offPegboard: readonly string[] | undefined,
): ReadonlySet<string> => offBoard(desk.off ?? new Set(), offPegboard);

/** Where More in Plugins… opens the popup (MK-S1, 2026-12-16): on the board's chosen pack, by its id, or searching a
 * search's words; with neither, on All. */
export interface BoardPluginsAt {
  readonly pack?: string;
  readonly words?: string;
}

/** The specimens core laid on the board now (the held set's), less the kinds the desk was mounted without. */
function laidOf(engine: CanvasEngine, off: ReadonlySet<string>): LaidSpecimen[] {
  const world = engine.world;
  const tray = trayEntity(world);
  if (tray === undefined) return [];
  const out: LaidSpecimen[] = [];
  for (const e of specimensOf(world, tray)) {
    const type = world.get(e, PrefabId)?.id;
    if (typeof type !== "string" || off.has(type)) continue;
    const widget = engine.catalog.widget(type);
    const at = world.get(e, Position);
    const size = world.get(e, Size);
    if (widget?.tray === undefined || at === undefined || size === undefined) continue;
    out.push({
      type,
      label: widget.tray.label,
      hang: { x: at.x, y: at.y, w: size.w, h: size.h },
      natural: widget.defaultSize,
    });
  }
  return out;
}

/**
 * The specimens where the board hangs them (the drawer as last drawn) at the board's scroll — the listbox's options in
 * the lay's order, and the rows ↑ ↓ step between. Never the ring's place: that is ICE's (`anchor().focused.rect`).
 */
function drawnSpecimens(): BoardSpecimen[] {
  const desk = currentDesk();
  const door = boardDoor();
  if (desk === null || door === null) return [];
  const drawer = door.anchor().drawer;
  if (drawer === null) return [];
  const engine = desk.engine;
  return boardSpecimens(
    laidOf(engine, desk.off ?? new Set()),
    trayHung(engine.world),
    drawer,
    door.scroll(),
  );
}

export function Pegboard({
  surface,
  onSurfaceChange,
  covered,
  onMorePlugins,
}: {
  surface: FrameSurface | null;
  onSurfaceChange: (next: FrameSurface | null) => void;
  /** A view covers the desk (every view but Canvas): a showing asks for Canvas first (MK-E14). */
  covered: boolean;
  /**
   * More in Plugins… pressed (MK-D1): the frame opens the Plugins popup. It is handed the board's chosen pack (MK-S1:
   * its id; none on All, or on a group no pack wrote), which the popup opens on (DESIGN.md §8 "The pegboard"). While a
   * search stands it is handed the search's words instead, which the popup opens searching (BD-D9); an empty search's
   * offer hands them too.
   */
  onMorePlugins: (at: BoardPluginsAt) => void;
}): ReactElement {
  const state = useSyncExternalStore(subscribeCounted, boardState, () => NO_BOARD);
  const bandRef = useRef<HTMLDivElement | null>(null);
  const emptyRef = useRef<HTMLDivElement | null>(null);
  const chipRef = useRef<HTMLDivElement | null>(null);
  /** The pointer where the window last heard it, in the chrome's own box (CSS px), or null off the window (BD-5). */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  /** A view covers the desk (every view but Canvas): no chip under it. */
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  /** What an empty search's words span as inked (BD-4), and the clear the board was last handed (a key; "" none). */
  const inked = useRef<{ sentence: number; offer: number }>({ sentence: 0, offer: 0 });
  const clearSent = useRef("");
  const boardRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const fieldRef = useRef<HTMLInputElement | null>(null);
  /** The search field's words, as typed (BD-D6 (a)), and whether it holds the caret: in use, its slot is routed. */
  const [query, setQuery] = useState("");
  const [fieldFocused, setFieldFocused] = useState(false);
  /** The set the board was last asked to hold for a search (`setKey`), or null with none asked (BD-3). */
  const laidSet = useRef<string | null>(null);
  /** A search's best match, to be focused once the board hangs it (ICE focuses only what it hangs), and whether that
   * focus is asked of ICE already (a microtask after a publish, one at a time). */
  const bestWanted = useRef<string | null>(null);
  const bestAsked = useRef(false);
  /** A letter typed into the field from outside it: its caret goes to the words' end once React has written them. */
  const caretToEnd = useRef(false);
  /** The specimen the keyboard is on — ICE's (`anchor().focused`, I37), followed for the listbox's words — and whether
   * the ring shows (the board focused, by the keyboard). */
  const [focused, setFocused] = useState<string | null>(null);
  const ringOn = useRef(false);
  /** The board took the keyboard since it last came out: its first focus lands on its first specimen (DK-13). */
  const focusedThisOpen = useRef(false);
  /** A first focus asked of ICE from a publish, not yet run (one at a time — never a write inside the frame). */
  const firstAsked = useRef(false);
  /** A showing's lay asked of ICE from a publish, not yet run (one at a time, as the first focus is; MK-4d). */
  const revealAsked = useRef(false);
  /** Where the focus was before the board took it, to give it back when the board folds. */
  const returnFocus = useRef<HTMLElement | null>(null);
  /** The specimens the board hangs now — the listbox's options (re-set only when the list itself changes). */
  const [hung, setHung] = useState<readonly { type: string; label: string }[]>([]);

  // the window's plugin records: the packs' names (MK-S1) and what a person switched off the pegboard (MK-D9)
  const snapshot = usePluginRegistrySnapshot();
  const titles = useMemo(() => packTitlesOf(snapshot), [snapshot]);
  const offPegboard = snapshot?.offPegboard;

  // P3c, MK-S1 — the packs of what the board hangs but what it hangs nowhere (a plugin off, an object switched off the
  // pegboard), in the packs' order, by their names; the filters All, then them
  // biome-ignore lint/correctness/useExhaustiveDependencies: the desk mounted (`state.desk`) is what this reads
  const packs = useMemo(() => {
    const desk = currentDesk();
    if (!state.ready || desk === null) return [];
    return boardPacks(hungOf(desk.engine), offOf(desk, offPegboard), titles);
  }, [state.ready, state.desk, titles, offPegboard]);
  const options = useMemo(() => filterOptions(packs), [packs]);
  /** The pack chosen (MK-S1: this host's own; "" All), and the chosen one the board offers — All when it offers it no
   * more. */
  const [chosen, setChosen] = useState("");
  const chosenRef = useRef(chosen);
  chosenRef.current = chosen;
  const pack = packs.find((p) => p.id === chosen);
  const choice = pack?.id ?? "";

  // BD-3 — what a search reads of each object the board hangs (its name, its pack's name, the descriptions the window's
  // plugin records give of it), and what the field's words find: best first, then the lay's order
  // biome-ignore lint/correctness/useExhaustiveDependencies: the desk mounted (`state.desk`) is what this reads
  const items = useMemo(() => {
    const desk = currentDesk();
    if (!state.ready || desk === null) return [];
    const hung = hungTypes(desk.engine.world).flatMap((w) =>
      w.tray === undefined ? [] : [{ type: w.type, tray: w.tray }],
    );
    return boardItemsOf(hung, offOf(desk, offPegboard), objectAboutOf(snapshot), titles);
  }, [state.ready, state.desk, snapshot, titles, offPegboard]);
  const matches = useMemo(() => searchBoard(query, items), [query, items]);
  /** The words a search stands on (trimmed, as typed), "" while the field holds none. */
  const words = searchWords(query);
  const searching = words !== "";
  /** An empty search: words that find nothing on the board (BD-D9). */
  const nothing = searching && matches.length === 0;
  /** The matches as a key — their types, best first — or null with no search: what the board is asked to hold changes
   * only when it does (a lay that moves the board's facts finds the same matches again). */
  const matchKey = searching ? matches.map((m) => m.type).join("\n") : null;

  // a pack whose every object went off the board (its plugin off, each switched off the pegboard) is no longer
  // offered: the board shows All
  useEffect(() => {
    if (chosen !== "" && pack === undefined) setChosen("");
  }, [chosen, pack]);

  // MK-D9, MK-S1 — what a person switched off the pegboard hangs nowhere: the desk is told as it mounts and at each
  // snapshot (`tray.hide`), from an effect, never inside its frame, and only when its list differs (a new world starts
  // with none; a remount on one engine keeps it)
  const hiddenKey = offPegboard === undefined ? "" : [...offPegboard].sort().join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the desk mounted is what this runs on
  useEffect(() => {
    const door = boardDoor();
    if (!state.ready || door === null) return;
    const hide = hiddenKey === "" ? [] : hiddenKey.split("\n");
    const now = door.hide();
    if (now.length === hide.length && now.every((type, i) => type === hide[i])) return;
    door.hide(hide);
  }, [state.ready, state.desk, hiddenKey]);

  // ── the imperative placements: the header band, the ring over the focused specimen ─────────────────────────────
  // The ring stands where the LAST FRAME drew the focused object (ICE's `anchor().focused.rect` — the fit inside its
  // hang, what a press grabs; null while the drawer is not drawn): a focus move is a frame, and the scroll ICE takes to
  // show it is drawn in it, so the ring never stands where a specimen was.
  // BD-5 — the name chip, with the ring and as the pointer moves: its words, its place and whether it shows, written to
  // the element (its words with it, so a chip never stands a frame where its last name was)
  const placeChip = useCallback((): void => {
    const chip = chipRef.current;
    if (chip === null) return;
    const anchor = boardDoor()?.anchor() ?? null;
    const catalog = currentDesk()?.engine.catalog;
    let id: string | null = null;
    let at: ChipPlace | null = null;
    if (
      anchor?.open === true &&
      anchor.drawer !== null &&
      anchor.drawer.p >= 1 &&
      !anchor.held &&
      !coveredRef.current
    ) {
      const focus = ringOn.current ? anchor.focused : null;
      if (focus?.rect != null) {
        id = focus.id;
        at = chipUnderFit(focus.rect);
      } else if (pointer.current !== null) {
        const hovered = boardPort()?.hovered() ?? null;
        if (hovered !== null) {
          id = hovered.id;
          at = chipUnderPointer(pointer.current);
        }
      }
    }
    const said = id === null ? undefined : catalog?.widget(id)?.tray?.label;
    if (said === undefined || at === null) {
      delete chip.dataset["shown"];
      return;
    }
    if (chip.textContent !== said) chip.textContent = said;
    Object.assign(chip.style, chipStyle(at));
    chip.dataset["shown"] = "true";
  }, []);

  const placeRing = useCallback((): void => {
    const ring = ringRef.current;
    if (ring === null) return;
    const rect = ringOn.current ? (boardDoor()?.anchor().focused?.rect ?? null) : null;
    placeChip();
    if (rect === null) {
      delete ring.dataset["shown"];
      return;
    }
    Object.assign(ring.style, ringStyle(rect));
    ring.dataset["shown"] = "true";
    boardStats.placements += 1;
  }, [placeChip]);

  // MK-4d — a showing's LAY, once the board is out and hangs the set: the set's first pack in the board's order chosen
  // (MK-S1: the board holds it, `boardHold`), then its first object there focused, the board holding the keyboard (so ⏎
  // lays it). WRITES, so asked a microtask after the frame that called for them, one at a time; a pack chosen is held,
  // and laid by the next frame, whose publish asks again for the focus, and ICE focuses nothing until the board is laid
  // (I37), so each publish asks until it lands
  const askLay = useCallback((): void => {
    const want = boardReveal();
    const desk = currentDesk();
    const anchor = boardDoor()?.anchor() ?? null;
    if (want === null || desk === null || anchor === null) return;
    if (!anchor.open || anchor.drawer === null || revealAsked.current) return;
    const snapshot = getPluginRegistrySnapshot();
    const off = offOf(desk, snapshot?.offPegboard);
    const hangs = hungOf(desk.engine);
    const plan = revealPlan(want.types, boardPacks(hangs, off, packTitlesOf(snapshot)), hangs, off);
    if (plan === null) return;
    revealAsked.current = true;
    queueMicrotask(() => {
      revealAsked.current = false;
      const door = boardDoor();
      if (door === null || boardReveal()?.id !== want.id || !door.isOpen()) return;
      if (chosenRef.current !== plan.pack) {
        setChosen(plan.pack);
        return;
      }
      const board = boardRef.current;
      if (board !== null && document.activeElement !== board) {
        focusedThisOpen.current = true;
        board.focus({ preventScroll: true });
      }
      ringOn.current = true;
      const to = door.focus(plan.type);
      if (to !== plan.type) return;
      dropBoardReveal(want.id);
      setFocused(to);
    });
  }, []);

  // BD-3 — a search's best, focused and ringed once the board hangs it: ICE lays a held set from the step after it is
  // asked, and focuses only what its lay hangs. A WRITE, and a publish runs inside the desk's frame, so asked a
  // microtask after the call, one at a time, on each publish until it lands
  const askBest = useCallback((): void => {
    const best = bestWanted.current;
    const engine = currentDesk()?.engine;
    if (best === null || bestAsked.current || engine === undefined) return;
    if (boardDoor()?.anchor().drawer == null || !trayHung(engine.world).includes(best)) return;
    bestAsked.current = true;
    queueMicrotask(() => {
      bestAsked.current = false;
      if (bestWanted.current !== best) return;
      if (boardDoor()?.focus(best) !== best) return;
      bestWanted.current = null;
      ringOn.current = true;
      setFocused(best);
    });
  }, []);

  // BD-4 — the rects an empty search's words stand on, handed to the board when they change: fixed to the drawer, so a
  // slide moves none of them; a new width (a resize) or new words move them; none once the words go
  const sendClear = useCallback((drawer: DrawnDrawer | null): void => {
    const { sentence, offer } = inked.current;
    const rects = drawer === null ? [] : emptyClearRects(drawer, sentence, offer);
    const key = rects.length === 0 ? "" : JSON.stringify(rects);
    if (key === clearSent.current) return;
    clearSent.current = key;
    boardPort()?.clear(rects.length === 0 ? null : rects);
  }, []);
  /** An empty search's words placed where the drawer was drawn, and their rects handed on. */
  const placeEmptyWords = useCallback(
    (drawer: DrawnDrawer | null): void => {
      const empty = emptyRef.current;
      if (empty !== null) Object.assign(empty.style, emptyStyle(placeEmpty(drawer)));
      sendClear(drawer);
    },
    [sendClear],
  );

  const place = useCallback((): void => {
    const band = bandRef.current;
    const anchor = boardDoor()?.anchor() ?? null;
    const drawer = anchor?.drawer ?? null;
    // the board's header band — the field, the filters, More in Plugins… — one placement a publish
    if (band !== null) {
      Object.assign(band.style, bandStyle(placeBand(drawer)));
      boardStats.placements += 1;
    }
    // an empty search's words on the face, and the rects the board keeps clear under them
    placeEmptyWords(drawer);
    // the list the board hangs (a lay: the board out, a held set, a remount, a resize) — re-set only when it changes,
    // and kept while no drawer is drawn (shut, its specimens still hang)
    if (anchor?.drawer !== null && anchor?.drawer !== undefined) {
      const next = drawnSpecimens().map((s) => ({ type: s.type, label: s.label }));
      setHung((prev) =>
        prev.length === next.length && prev.every((p, i) => p.type === next[i]?.type) ? prev : next,
      );
    }
    // ICE's focus, followed (a render only when it moved to another specimen)
    const id = anchor?.focused?.id ?? null;
    setFocused((prev) => (prev === id ? prev : id));
    askBest();
    // the board holds the keyboard. Taken with no focus event this open (B raised it while the window was not the key
    // window, so the event waits; DK-13's path) it is this open's first stop: ringed, on ICE's first specimen. And while
    // ICE holds no focus — B raised the board before its first lay was laid (the focus comes as the drawer starts to
    // rise, and ICE's focus finds nothing hung yet), or ICE let it go with a held set — the first it hangs (DK-13's
    // reading). A WRITE — and this runs inside the desk's frame (the tray's publish is its reflector's), so it is asked a
    // microtask after it, one at a time, until ICE's anchor says a focus. A showing lands its own object (MK-4d), so
    // while one stands the first is not asked.
    if (
      anchor?.drawer != null &&
      document.activeElement === boardRef.current &&
      drawnSpecimens().length > 0
    ) {
      const took = !focusedThisOpen.current;
      if (took) {
        focusedThisOpen.current = true;
        ringOn.current = true;
      }
      if ((took || id === null) && !firstAsked.current && boardReveal() === null) {
        firstAsked.current = true;
        queueMicrotask(() => {
          firstAsked.current = false;
          if (document.activeElement === boardRef.current && boardReveal() === null)
            boardDoor()?.focus("first");
        });
      }
    }
    askLay();
    placeRing();
  }, [placeRing, askLay, askBest, placeEmptyWords]);

  useLayoutEffect(() => {
    place();
    return subscribeBoard(place);
  }, [place]);

  useLayoutEffect(() => {
    placeRing();
  }, [focused, placeRing]);

  // ── one surface at a time (§10): the tray's open is the truth; the frame's one value follows it ─────────────────
  // What the DESK did to the board is heard as it publishes (after the frame that drew it): a board the desk shut (its
  // own Esc, a click on the dimmed desk, a take handed out) folds "objects"; one opened by another door than the line's
  // (a rig's) is "objects". The line's create and this controller's own asks set the surface as they ask, so their
  // publishes find it already said — never a change answered twice (a render-time read of the fact would chase the
  // controller's own writes round and round).
  const surfaceRef = useRef(surface);
  surfaceRef.current = surface;
  useEffect(() => {
    let last = boardDoor()?.isOpen() ?? false;
    return subscribeBoard(() => {
      const open = boardDoor()?.isOpen() ?? false;
      if (open === last) return;
      last = open;
      const now = surfaceRef.current;
      if (open && now !== "objects") onSurfaceChange("objects");
      else if (!open && now === "objects") onSurfaceChange(null);
    });
  }, [onSurfaceChange]);
  useEffect(() => {
    const door = boardDoor();
    if (door === null || !state.ready) return;
    if (surface === "objects") {
      // asked of the owner with the board shut: open it — the desk refuses it in hand (R14), and the ask folds
      if (!door.isOpen() && !door.open()) onSurfaceChange(foldSurface(surface, "objects"));
    } else if (door.isOpen()) door.close();
  }, [surface, onSurfaceChange, state.ready]);

  // ── MK-4d: a set shown on the board after an install (MK-D8's fallback B; MK-E14) ─────────────────────────────
  // The popup's act hands the set here (`showOnBoard`), and `revealStep` says what the frame does next: over a covered
  // view Canvas first; on Canvas the board raised holding the keyboard (the frame's one value, so the popup folds as it
  // rises); once out, its lay on the desk's publish (`askLay`, above). It goes once the person moves on (a view
  // covering the desk once it stood on Canvas is theirs too), and an install's remount (a new desk) raises the board
  // again on the set.
  const reveal = useSyncExternalStore(subscribeBoardReveal, boardReveal, () => null);
  /** The showing the facts below are of, whether it asked for Canvas, whether it has stood on Canvas, and the desk it
   * last saw the board out on. */
  const revealFor = useRef<number | null>(null);
  const revealAskedCanvas = useRef(false);
  const revealOnCanvas = useRef(false);
  const revealShownOn = useRef<string | null>(null);
  useEffect(() => {
    if (reveal === null) return;
    if (revealFor.current !== reveal.id) {
      revealFor.current = reveal.id;
      revealAskedCanvas.current = false;
      revealOnCanvas.current = false;
      revealShownOn.current = null;
    }
    // read before the desk is: a showing on Canvas while no desk is mounted (a remount's gap) stood there too
    if (!covered) revealOnCanvas.current = true;
    if (!state.ready) return;
    const door = boardDoor();
    if (door === null) return;
    const step = revealStep({
      covered,
      askedCanvas: revealAskedCanvas.current,
      onCanvas: revealOnCanvas.current,
      surface,
      open: state.open,
      held: door.anchor().held,
      desk: state.desk,
      shownOn: revealShownOn.current,
    });
    if (step === "canvas") {
      revealAskedCanvas.current = true;
      void requestView("canvas");
    } else if (step === "raise") {
      requestBoardFocus();
      onSurfaceChange("objects");
    } else if (step === "out") {
      revealShownOn.current = state.desk;
      askLay();
    } else if (step === "drop") dropBoardReveal(reveal.id);
  }, [reveal, covered, surface, state.ready, state.open, state.desk, onSurfaceChange, askLay]);

  // ── the focus: taken when the board was asked for from the keyboard; given back when it folds ──────────────────
  const takeFocus = useCallback((): void => {
    const board = boardRef.current;
    if (board === null || !state.open) return;
    if (!takeBoardFocusRequest()) return;
    const active = document.activeElement;
    returnFocus.current =
      active instanceof HTMLElement && active !== document.body && !active.closest(".vf-pegboard")
        ? active
        : null;
    board.focus({ preventScroll: true });
  }, [state.open]);
  useEffect(() => {
    takeFocus();
    return subscribeBoardFocusRequest(takeFocus);
  }, [takeFocus]);
  // ── WHAT THE BOARD HOLDS (MK-S1): one `tray.only` — a search's matches, else the chosen pack's objects, else every
  // object (`boardHold`) — asked through the board's port once per set; the search's best focused once the board hangs it
  /** Ask the board to hold `types`, or every object again (null) — once per set. */
  const holdSet = useCallback((types: readonly string[] | null): void => {
    const key = types === null ? null : setKey(types);
    if (key === laidSet.current) return;
    laidSet.current = key;
    boardPort()?.only(types);
  }, []);
  /** The search ends: no words, no best wanted (a filter pressed, the board folded); what the board holds follows. */
  const endSearch = useCallback((): void => {
    setQuery("");
    bestWanted.current = null;
  }, []);
  // a remount brings a new world, which holds no set: the hold is asked again
  // biome-ignore lint/correctness/useExhaustiveDependencies: the desk mounted is what this runs on
  useEffect(() => {
    laidSet.current = null;
  }, [state.desk]);
  /** The matches, best first, while a search stands (an empty list for an empty search), or null. */
  const matchTypes = useMemo(
    () => (matchKey === null ? null : matchKey === "" ? [] : matchKey.split("\n")),
    [matchKey],
  );
  const held = boardHold(matchTypes, pack);
  const heldKey = held === null ? null : setKey(held);
  // the board out holds what `boardHold` decides; shut, nothing (the board folding ends all three reasons)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `heldKey` is `held`, and a remount (`state.desk`) holds again
  useEffect(() => {
    holdSet(state.open ? held : null);
  }, [state.open, state.desk, heldKey, holdSet]);
  // the matches as they change: their best wanted — at once when the board already hangs it (the same set, its order
  // moved), else on the publish after the set is laid
  // biome-ignore lint/correctness/useExhaustiveDependencies: a remount (`state.desk`) lays the set again
  useEffect(() => {
    if (!state.open) return;
    bestWanted.current = matchTypes?.[0] ?? null;
    if (bestWanted.current === null) return;
    ringOn.current = true;
    askBest();
  }, [state.open, state.desk, matchTypes, askBest]);
  // a letter typed into the field from outside it: the caret at the end of the words React wrote
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the words change
  useLayoutEffect(() => {
    if (!caretToEnd.current) return;
    caretToEnd.current = false;
    const field = fieldRef.current;
    if (field === null) return;
    field.setSelectionRange(field.value.length, field.value.length);
  }, [query]);

  useEffect(() => {
    if (state.open) return;
    // folding ends a search (BD-D8) and the pack chosen: the board rises on All
    endSearch();
    setChosen("");
    // the board folded: the chrome over it lets go of the focus — back where it was, or to the desk's window
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(".vf-pegboard") !== null) {
      const back = returnFocus.current;
      if (back?.isConnected) back.focus({ preventScroll: true });
      else active.blur();
    }
    returnFocus.current = null;
    ringOn.current = false;
    focusedThisOpen.current = false;
  }, [state.open, endSearch]);

  // ── Esc closes the board (taken before the desk's own Esc ladder, which would also shut it — once is the board's) ─
  useEffect(() => {
    if (!state.open) return;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "Escape" || isEditable(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      boardDoor()?.close();
      onSurfaceChange(foldSurface(surface, "objects"));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [state.open, surface, onSurfaceChange]);

  // ── BD-D8 (a): with the board out, any printable key but a space starts a search with that letter — B included —
  // wherever the keyboard is but in a field; ⌘F (Ctrl+F off the Mac) puts the caret in the field, and inside it selects
  // its words. Taken on the window's capture phase and stopped there, so the line's B and the desk's keymap never hear
  // a letter while the board is out; with the board shut nothing is taken (⌘F is History's and Godview's, §10)
  /** The caret into the field — the keyboard's place remembered, as the board's is, to go back to when it folds — with
   * `letter` typed at the end of its words ("" for ⌘F). */
  const takeField = useCallback((letter: string): void => {
    const field = fieldRef.current;
    if (field === null) return;
    movedOn();
    const active = document.activeElement;
    if (active !== field) {
      if (
        returnFocus.current === null &&
        active instanceof HTMLElement &&
        active !== document.body &&
        active.closest(".vf-pegboard") === null
      )
        returnFocus.current = active;
      field.focus({ preventScroll: true });
    }
    if (letter === "") {
      field.setSelectionRange(field.value.length, field.value.length);
      return;
    }
    caretToEnd.current = true;
    setQuery((was) => was + letter);
  }, []);
  useEffect(() => {
    if (!state.open) return;
    const keys = viewKeysOf(getHost().platform);
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) return;
      const field = fieldRef.current;
      if (field === null) return;
      if (isSearchChord(event, keys)) {
        event.preventDefault();
        event.stopPropagation();
        if (document.activeElement === field) field.select();
        else takeField("");
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // a field keeps its letters (the frame's one test, `cards/caret.ts`), the board's own field among them
      if (event.key.length !== 1 || event.key === " " || isField(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      takeField(event.key);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [state.open, takeField]);

  // the pointer takes over: the ring is the keyboard's, and a wheel or a press moves the board under it
  useEffect(() => {
    if (!state.open) return;
    const away = (): void => {
      if (!ringOn.current) return;
      ringOn.current = false;
      placeRing();
    };
    window.addEventListener("pointerdown", away, { capture: true, passive: true });
    window.addEventListener("wheel", away, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", away, { capture: true });
      window.removeEventListener("wheel", away, { capture: true });
    };
  }, [state.open, placeRing]);

  // BD-5 — the pointer, for the chip under it: the window's own pointer events, never ICE's canvas, read while the board
  // is out; off the window it is nowhere. Placed in the chrome's own box (its offset in the window).
  useEffect(() => {
    if (!state.open) return;
    const move = (event: PointerEvent): void => {
      const box = chipRef.current?.offsetParent?.getBoundingClientRect();
      pointer.current = {
        x: event.clientX - (box?.left ?? 0),
        y: event.clientY - (box?.top ?? 0),
      };
      placeChip();
    };
    const leave = (): void => {
      pointer.current = null;
      placeChip();
    };
    window.addEventListener("pointermove", move, { capture: true, passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", move, { capture: true });
      document.documentElement.removeEventListener("pointerleave", leave);
      pointer.current = null;
    };
  }, [state.open, placeChip]);
  // a cover coming or going: the chip follows at once
  // biome-ignore lint/correctness/useExhaustiveDependencies: the cover is read through its ref
  useLayoutEffect(() => {
    placeChip();
  }, [covered, placeChip]);

  // ── MK-4d: More in Plugins… (MK-D1) — the board's chosen pack to the frame (MK-S1: its id),
  // whose popup folds the board; while a search stands, its words (BD-D9) ──────────────────────────────────────────
  const onMore = useCallback(() => {
    if (searching) {
      onMorePlugins({ words });
      return;
    }
    onMorePlugins(choice === "" ? {} : { pack: choice });
  }, [onMorePlugins, searching, choice, words]);
  // ── BD-4: an empty search's offer — Plugins, searching its words ─────────────────────────────────────────────────
  const onOffer = useCallback(() => onMorePlugins({ words }), [onMorePlugins, words]);
  /** An empty search's words show on the face, which the held empty set leaves bare (ICE I64), on a mounted desk. */
  const showEmpty = nothing && boardPort() !== null;
  // placed as they come, before the next publish (an empty set held may change no frame)
  useLayoutEffect(() => {
    if (showEmpty) placeEmptyWords(boardDoor()?.anchor().drawer ?? null);
  }, [showEmpty, placeEmptyWords]);
  const onEmptyInked = useCallback(
    (sentence: number, offer: number): void => {
      inked.current = { sentence, offer };
      sendClear(boardDoor()?.anchor().drawer ?? null);
    },
    [sendClear],
  );

  // ── the search field (BD-D6 (a)): in use while it holds the caret or words ─────────────────────────────────────
  const fieldInUse = fieldFocused || query !== "";

  // ── the board's keys (R14), on ICE's doors (I37) — from its listbox, and since BD-3 from its search field ────────
  /**
   * ⏎: the tray's OWN take of the focused specimen — or of `want`, a search's best whose focus has not landed yet — at
   * the view's centre: one undo step, selected; and ICE folds the board as a handed take's does (refused — undefined —
   * with nothing focused or a type the board no longer hangs).
   */
  const layFocused = (want: string | null): void => {
    const door = boardDoor();
    if (door === null) return;
    let made: Entity | undefined;
    try {
      made = want === null ? door.lay() : door.lay(want);
    } catch {
      return; // a document that takes no write (read-only) refuses the spawn, as ⏎ always did
    }
    if (made === undefined) return;
    boardStats.inserts += 1;
    onSurfaceChange(foldSurface(surface, "objects"));
  };
  /** ← → ↑ ↓ on the board: ICE's walk in the lay's order, or the row above or below; false for any other key. */
  const walk = (key: string): boolean => {
    const door = boardDoor();
    const desk = currentDesk();
    if (door === null || desk === null) return false;
    let to: string;
    if (key === "ArrowLeft") to = door.focus("prev");
    else if (key === "ArrowRight") to = door.focus("next");
    else if (key === "ArrowUp" || key === "ArrowDown") {
      // ICE's walk is linear; the row above or below is this board's geometry — focused by its id
      const specimens = drawnSpecimens();
      const index = specimens.findIndex((s) => s.type === trayFocus(desk.engine.world));
      const next = rowStep(specimens, index, key);
      const type = next === null ? undefined : specimens[next]?.type;
      to = type === undefined ? door.focus("first") : door.focus(type);
    } else return false;
    movedOn();
    // the person walks: a search's best is theirs to leave
    bestWanted.current = null;
    ringOn.current = true;
    setFocused(to === "" ? null : to);
    // the ring follows the frame this focus move asks for (ICE scrolls the specimen into the face in it)
    return true;
  };
  const onBoardKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === "Enter") {
      event.preventDefault();
      layFocused(null);
      return;
    }
    if (walk(event.key)) event.preventDefault();
  };
  // the field's keys (BD-D8 (a)): Esc clears its words, then folds the board; ⏎ lays the focused object (the best,
  // until you walk); the arrows walk the board while the caret stays in the field, a launcher's
  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (query !== "") {
        setQuery("");
        return;
      }
      boardDoor()?.close();
      onSurfaceChange(foldSurface(surface, "objects"));
      return;
    }
    if (event.shiftKey) return;
    if (event.key === "Enter") {
      event.preventDefault();
      // nothing matches: ⏎ is the offer's (BD-D9)
      if (nothing) onOffer();
      else layFocused(bestWanted.current);
      return;
    }
    if (walk(event.key)) event.preventDefault();
  };
  const onBoardFocus = (_event: FocusEvent<HTMLDivElement>): void => {
    ringOn.current = true;
    const door = boardDoor();
    if (door !== null && !focusedThisOpen.current) {
      focusedThisOpen.current = true;
      // a showing lands its own object (MK-4d): the board's first is not asked while one stands
      if (boardReveal() === null) {
        const to = door.focus("first");
        setFocused(to === "" ? null : to);
      }
    }
    placeRing();
  };
  const onBoardBlur = (_event: FocusEvent<HTMLDivElement>): void => {
    ringOn.current = false;
    placeRing();
  };

  return (
    <PegboardView
      open={state.open}
      options={options}
      category={searching ? null : choice}
      onCategory={(id) => {
        // a filter pressed ends a showing and a search, and chooses its pack (`boardHold` holds it)
        movedOn();
        if (searching) endSearch();
        setChosen(id);
      }}
      bandRef={bandRef}
      query={query}
      fieldInUse={fieldInUse}
      fieldRef={fieldRef}
      onQuery={(next) => {
        movedOn();
        setQuery(next);
      }}
      onFieldKeyDown={onFieldKeyDown}
      onFieldFocus={() => {
        setFieldFocused(true);
        ringOn.current = true;
        placeRing();
      }}
      onFieldBlur={(event) => {
        setFieldFocused(false);
        if (event.relatedTarget === boardRef.current) return;
        ringOn.current = false;
        placeRing();
      }}
      onClearQuery={() => {
        setQuery("");
        fieldRef.current?.focus({ preventScroll: true });
      }}
      said={searching ? (nothing ? nothingWords(words) : foundWords(matches.length)) : ""}
      empty={showEmpty ? words : ""}
      emptyRef={emptyRef}
      onOffer={onOffer}
      onEmptyInked={onEmptyInked}
      chipRef={chipRef}
      specimens={hung}
      focused={focused}
      boardRef={boardRef}
      ringRef={ringRef}
      onBoardKeyDown={onBoardKeyDown}
      onBoardFocus={onBoardFocus}
      onBoardBlur={onBoardBlur}
      onMore={onMore}
    />
  );
}
