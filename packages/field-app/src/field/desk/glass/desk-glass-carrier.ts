import type { DeskLayerHandle, HostPassDoor, OverPassProgram } from "@vibecook/ice/desk";
import { type GlassCarrier, type GlassWearer, giveGlassCarrier } from "@vibefield/design-kit/glass";
import { type DeskGlassItems, deskGlassItems } from "./desk-glass-items";
import {
  DESK_GLASS,
  DESK_GLASS_CLEAR,
  DESK_GLASS_RECEDES,
  type DeskGlassBox,
  type DeskGlassClear,
  type DeskGlassFacts,
  type DeskGlassPiece,
  type DeskGlassTokens,
  type DeskGlassVerdict,
  deskGlassClearOf,
  deskGlassInside,
  deskGlassRadiusOf,
  deskGlassRecedeAway,
  deskGlassStepClear,
  deskGlassTokensOf,
  deskGlassUnder,
  deskGlassVerdict,
} from "./desk-glass-model";
import { type DeskGlassPassSeams, deskGlassPass } from "./desk-glass-pass";

// THE GLASS'S CARRIER ON THE MOUNTED DESK (LG-2b, 2026-12-06; DESIGN.md §5 "The glass in the desk's frame"). The
// document's ONE carrier (the kit's `giveGlassCarrier`): it is offered every wearer of the liquid glass, and carries a
// wearer — the desk's own frame draws its glass, through ICE's over pass `glass` — while every fact of rule 3 holds, and
// lets it go to the lens the moment one turns.
//
// THE FACTS (`deskGlassVerdict`, `deskGlassInside`): Canvas is the view that shows (the frame's view store); no cover
//   stands up, rising or falling (the cover's own element: `data-cover` is "up" while it stands, and its transitions run
//   while it rises or falls — view-frame.css; ViewCover.tsx sets the attribute); nothing recedes or scales the field or
//   the frame's pieces (`deskGlassRecedeAway`: the stamps field.tsx sets on the scene and the frame's box, which the
//   sheets recede by, read in the task they are set — a MutationObserver's delivery comes before the next frame, so the
//   lens is on before the first moved one — and the way back over only when that box's own transitions have ended:
//   read through `getAnimations()`, which brings style up to date first, so the transition a stamp just turned back is
//   already running when it is read, and again at each of that box's `transitionend` and `transitioncancel`); the desk
//   mounted now is drawing (its
//   layer's status) and the pass's door says `ready`; the piece's border box lies wholly inside the desk's canvas; the
//   window does not ask for reduced transparency; nothing of the page stands under it (below); and it is one of the
//   first eight offered. A door that says `refused`,
//   `struck` or `ended` (a lost device ends it), or a desk that cannot draw: the lens for good, until the next desk.
// THE DOOR is asked of a desk once a wearer is offered (never before: a desk with no glass on it carries no pass), and
//   woken — the pass has no `due` — when a piece is taken or let go, when a carried piece's box may have moved (its
//   ResizeObserver, a window's resize) or its tokens (a theme's turn), and for nothing else.
// EACH FRAME the pass asks for the pieces (`pieces`): each carried piece's border box read NOW against the canvas's
//   (a forced layout in the desk's own frame: the glass stands where the element stands in this frame), and a piece no
//   longer wholly inside, or with something of the page under it, let go in this task: the frame draws without it.
// NOTHING OF THE PAGE UNDER A PIECE (LG-2b's ruling, 2026-12-06: no layer wears a standing clip, which is a mask worked
//   every frame): the layers that place things over the canvas report the boxes of what they place to the window's
//   registry (`desk-glass-items.ts`), and a piece whose box, grown by the atlas's margin, meets one wears its lens for as
//   long as it does — let go in the frame's `prepare`, or in the task a report says so (the door woken, so a sleeping
//   desk draws a frame without it) — and is carried again once nothing has stood under it for `DESK_GLASS.clearMs`
//   (a timer reads the facts again then).
// A RECEDE moves a piece against the canvas with no resize and the desk may sleep through it, so it is a fact of rule 3
//   (above; LG-2b's ruling, 2026-12-06), never a wake: the pieces wear the lens through it.

/** The desk as the carrier reads it: its handle's canvas, status and over pass door. */
export interface DeskGlassMountedDesk {
  readonly handle: Pick<DeskLayerHandle, "canvas" | "status" | "onStatus" | "overPass">;
}

export interface DeskGlassSeams {
  readonly document: Document;
  /** the desk mounted now, and told when it changes (the desk door's; the lab's) */
  readonly current: () => DeskGlassMountedDesk | null;
  readonly subscribe: (fn: () => void) => () => void;
  /** Canvas is the view that shows, and told when that changes (the frame's view store); absent: always */
  readonly canvasShown?: () => boolean;
  readonly subscribeView?: (fn: () => void) => () => void;
  /** the cover's element, or null where the document has none */
  readonly cover?: () => Element | null;
  /** the boxes the field recedes — the scene and the frame's box, which carry `DESK_GLASS_RECEDES`; absent: none */
  readonly recedes?: () => Iterable<Element>;
  /** what the page's layers place over the canvas (`deskGlassItems`, the window's; a test's own) */
  readonly items?: Pick<DeskGlassItems, "boxes" | "subscribe">;
  /** the clock and the timer the wait for a clear page runs on (a test's stand-ins; absent: the window's) */
  readonly now?: () => number;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (timer: unknown) => void;
  /** the over pass over its seams (`deskGlassPass`; a test's stand-in) */
  readonly program?: (seams: DeskGlassPassSeams) => OverPassProgram;
}

/** What the carrier did — a test's and the lab's read. */
export interface DeskGlassRecord {
  readonly offered: number;
  readonly carried: number;
  readonly verdict: DeskGlassVerdict;
  /** the doors asked, over every desk followed */
  readonly asked: number;
  /** the door's wakes asked */
  readonly wakes: number;
  /** the pieces held on their lens by the page now: something stands under each, or its wait is not over */
  readonly paged: number;
}

export interface DeskGlass {
  /** Give the document the carrier and follow the mounted desk. Returns the undo: every wearer back to its lens. */
  attach(): () => void;
  record(): DeskGlassRecord;
}

/** A wearer the carrier was offered, and what it holds of it while it is carried. */
interface Held {
  readonly wearer: GlassWearer;
  carried: boolean;
  tokens: DeskGlassTokens | null;
  radius: number;
  /** its box as last read (CSS px of the canvas), or null before one */
  box: DeskGlassBox | null;
  /** the page's fact at its last look */
  clear: DeskGlassClear;
}

const REDUCED_TRANSPARENCY = "(prefers-reduced-transparency: reduce)";
/** A followed box's own motion: its transitions starting and ending. */
const MOTION = ["transitionrun", "transitionend", "transitioncancel"] as const;

/** A transition or animation of the element's own runs (`getAnimations` brings style up to date first). */
const running = (element: Element): boolean =>
  typeof element.getAnimations === "function" && element.getAnimations().length > 0;

export function createDeskGlass(seams: DeskGlassSeams): DeskGlass {
  const { document } = seams;
  const view = document.defaultView;
  const program = seams.program ?? deskGlassPass;
  const offered = new Map<HTMLElement, Held>();
  let attached = false;
  let quiet = false;
  let desk: DeskGlassMountedDesk | null = null;
  let offStatus: (() => void) | null = null;
  let door: HostPassDoor | null = null;
  let offDoor: (() => void) | null = null;
  /** rule 3's "for good": a refused, struck or ended door, a desk that cannot draw — until the next desk */
  let gaveUp = false;
  let cover: Element | null = null;
  let receding: readonly Element[] = [];
  let verdict: DeskGlassVerdict = "lens";
  const items = seams.items ?? deskGlassItems;
  const clock = seams.now ?? (() => performance.now());
  const setTimer = seams.setTimer ?? ((fn: () => void, ms: number): unknown => setTimeout(fn, ms));
  const clearTimer =
    seams.clearTimer ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  /** the one timer that reads the facts again when a piece's wait ends, and when */
  let waitTimer: unknown = null;
  let waitAt = Number.POSITIVE_INFINITY;
  const counts = { asked: 0, wakes: 0 };
  const reduced = view?.matchMedia?.(REDUCED_TRANSPARENCY) ?? null;
  const sizes =
    typeof view?.ResizeObserver === "function" ? new view.ResizeObserver(() => moved()) : null;

  const wake = (): void => {
    if (door === null) return;
    counts.wakes += 1;
    door.wake();
  };

  /** The canvas's box: its client rect, and its own CSS px a client px (a recede scales it). */
  const canvasFrame = (): {
    readonly rect: DOMRect;
    readonly width: number;
    readonly height: number;
  } | null => {
    const canvas = desk?.handle.canvas;
    if (canvas === undefined) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return { rect, width: canvas.clientWidth, height: canvas.clientHeight };
  };
  /** A piece's border box on the canvas, CSS px of the canvas, as it stands now. */
  const boxOf = (
    element: HTMLElement,
    canvas: NonNullable<ReturnType<typeof canvasFrame>>,
  ): DeskGlassBox => {
    const r = element.getBoundingClientRect();
    const sx = canvas.width / canvas.rect.width;
    const sy = canvas.height / canvas.rect.height;
    return {
      x: (r.left - canvas.rect.left) * sx,
      y: (r.top - canvas.rect.top) * sy,
      width: r.width * sx,
      height: r.height * sy,
    };
  };
  /** The piece's tokens and corner, off its own computed style as the theme stands now. */
  const readTokens = (held: Held): void => {
    const style = view?.getComputedStyle(held.wearer.element);
    held.tokens =
      style === undefined ? null : deskGlassTokensOf((name) => style.getPropertyValue(name));
    held.radius = style === undefined ? 0 : deskGlassRadiusOf(style.borderTopLeftRadius);
  };

  /** The facts read again at `at`, when a piece's wait for a clear page ends: one timer, at the earliest asked. */
  const askAgainAt = (at: number): void => {
    if (at >= waitAt) return;
    if (waitTimer !== null) clearTimer(waitTimer);
    waitAt = at;
    waitTimer = setTimer(
      () => {
        waitTimer = null;
        waitAt = Number.POSITIVE_INFINITY;
        sync();
      },
      Math.max(0, at - clock()),
    );
  };
  const stopWaiting = (): void => {
    if (waitTimer !== null) clearTimer(waitTimer);
    waitTimer = null;
    waitAt = Number.POSITIVE_INFINITY;
  };
  /** The page's fact for a piece at this box now (`deskGlassUnder`, `deskGlassClearOf`): whether it may be carried;
   * a wait not over asks for the facts again when it ends. */
  const pageFree = (held: Held, box: DeskGlassBox, now: number): boolean => {
    held.box = box;
    held.clear = deskGlassStepClear(held.clear, deskGlassUnder(box, items.boxes()), now);
    const { free, askAt } = deskGlassClearOf(held.clear, now);
    if (askAt !== null) askAgainAt(askAt);
    return free;
  };

  const carry = (held: Held): boolean => {
    readTokens(held);
    if (held.tokens === null) return false;
    held.carried = true;
    held.wearer.carry();
    sizes?.observe(held.wearer.element);
    return true;
  };
  const release = (held: Held): void => {
    if (!held.carried) return;
    held.carried = false;
    sizes?.unobserve(held.wearer.element);
    held.wearer.release();
  };

  /** Boxes followed by these attributes and by their own transitions: each change reads the facts again. */
  const follower = (attributeFilter: readonly string[]) => {
    const watched = new Map<Element, () => void>();
    return {
      follow(next: readonly Element[]): void {
        for (const [element, stop] of watched) {
          if (next.includes(element)) continue;
          stop();
          watched.delete(element);
        }
        if (view === null) return;
        for (const element of next) {
          if (watched.has(element)) continue;
          const onMotion = (event: Event): void => {
            if (event.target === element) sync();
          };
          const attribute = new view.MutationObserver(() => sync());
          attribute.observe(element, { attributes: true, attributeFilter: [...attributeFilter] });
          for (const name of MOTION) element.addEventListener(name, onMotion);
          watched.set(element, () => {
            attribute.disconnect();
            for (const name of MOTION) element.removeEventListener(name, onMotion);
          });
        }
      },
      stop(): void {
        for (const stop of watched.values()) stop();
        watched.clear();
      },
    };
  };
  const covers = follower(["data-cover"]);
  const recedes = follower(DESK_GLASS_RECEDES);
  /** The cover and the receding boxes as they stand now, followed. */
  const watchBoxes = (): void => {
    cover = seams.cover?.() ?? null;
    covers.follow(cover === null ? [] : [cover]);
    receding = [...(seams.recedes?.() ?? [])];
    recedes.follow(receding);
  };
  /** No cover stands up, rising or falling. */
  const coverAway = (): boolean => {
    if (cover === null) return true;
    if (cover.getAttribute("data-cover") === "up") return false;
    return !running(cover);
  };

  /** Let go of the desk followed: its door and its status. */
  const leaveDesk = (): void => {
    offDoor?.();
    offDoor = null;
    door?.remove();
    door = null;
    offStatus?.();
    offStatus = null;
    desk = null;
    gaveUp = false;
  };
  /** Follow the desk mounted now: a new desk is a new mount, its door asked again. */
  const followDesk = (): void => {
    const next = seams.current();
    if (next === desk) return;
    leaveDesk();
    desk = next;
    if (next !== null) offStatus = next.handle.onStatus(() => sync());
  };

  const facts = (): DeskGlassFacts => ({
    canvasShown: seams.canvasShown?.() ?? true,
    coverAway: coverAway(),
    recedeAway: deskGlassRecedeAway(
      receding.map((box) => ({ stamp: (name) => box.getAttribute(name), moving: running(box) })),
    ),
    desk: desk === null ? null : desk.handle.status().state,
    door: door === null ? null : door.status(),
    reducedTransparency: reduced?.matches === true,
  });

  /** Every fact read again: each offered wearer carried or let go, the door asked or woken. */
  const sync = (): void => {
    if (!attached || quiet) return;
    followDesk();
    watchBoxes();
    if (door === null && desk !== null && !gaveUp && offered.size > 0) {
      const asked = desk.handle.overPass(program({ pieces: piecesNow }));
      door = asked;
      counts.asked += 1;
      offDoor = asked.onStatus(() => sync());
    }
    verdict = gaveUp ? "never" : deskGlassVerdict(facts());
    if (verdict === "never") gaveUp = true;
    const canvas = verdict === "carry" ? canvasFrame() : null;
    const now = clock();
    let changed = false;
    let carried = 0;
    for (const held of offered.values()) {
      const box = canvas === null ? null : boxOf(held.wearer.element, canvas);
      const wanted =
        box !== null &&
        canvas !== null &&
        carried < DESK_GLASS.most &&
        deskGlassInside(box, canvas) &&
        pageFree(held, box, now);
      if (wanted) {
        const was = held.carried;
        // a piece whose tokens cannot be read stays on the lens
        if (!was && !carry(held)) continue;
        carried += 1;
        if (!was) changed = true;
      } else if (held.carried) {
        release(held);
        changed = true;
      }
    }
    // a piece taken or let go: a frame
    if (changed) wake();
  };

  /** A report changed what the page places (`items`): each piece's fact at its last box; a carried piece something now
   * stands under let go in this task, and the door woken so a sleeping desk draws without it; one the page left
   * waits (`pageFree` asks for the facts again when the wait ends). Reads no layout. */
  const itemsMoved = (): void => {
    if (!attached || quiet) return;
    const now = clock();
    let letGo = false;
    for (const held of offered.values()) {
      if (held.box === null || pageFree(held, held.box, now) || !held.carried) continue;
      release(held);
      letGo = true;
    }
    if (letGo) wake();
  };

  /** Some carried piece's box may have moved (its ResizeObserver, the window's resize): read again, and a frame. */
  const moved = (): void => {
    sync();
    if ([...offered.values()].some((held) => held.carried)) wake();
  };

  /** The pass's question each frame: the carried pieces where they stand now; one no longer inside, or with something
   * of the page under it, let go. */
  function piecesNow(
    frame: Parameters<DeskGlassPassSeams["pieces"]>[0],
  ): readonly DeskGlassPiece[] {
    const canvas = canvasFrame();
    const now = clock();
    const pieces: DeskGlassPiece[] = [];
    for (const held of offered.values()) {
      if (!held.carried) continue;
      const box = canvas === null ? null : boxOf(held.wearer.element, canvas);
      // let go here, it wears its lens from this task: this frame draws without it, and asks no other
      if (
        box === null ||
        held.tokens === null ||
        !deskGlassInside(box, frame.view) ||
        !pageFree(held, box, now)
      ) {
        release(held);
        continue;
      }
      pieces.push({ ...box, radius: held.radius, tokens: held.tokens });
    }
    return pieces;
  }

  const carrier: GlassCarrier = {
    offer(wearer) {
      const held: Held = {
        wearer,
        carried: false,
        tokens: null,
        radius: 0,
        box: null,
        clear: DESK_GLASS_CLEAR,
      };
      offered.set(wearer.element, held);
      sync();
      return () => {
        if (offered.get(wearer.element) !== held) return;
        offered.delete(wearer.element);
        // the wearer leaves the carried state itself; the frame follows
        if (!held.carried) return;
        held.carried = false;
        sizes?.unobserve(wearer.element);
        wake();
      };
    },
    themeTurned() {
      let any = false;
      for (const held of offered.values()) {
        if (!held.carried) continue;
        readTokens(held);
        any = true;
      }
      sync();
      if (any) wake();
    },
  };

  return {
    attach() {
      attached = true;
      const offDesk = seams.subscribe(() => moved());
      const offView = seams.subscribeView?.(() => moved()) ?? (() => undefined);
      const onReduced = (): void => moved();
      reduced?.addEventListener("change", onReduced);
      const onResize = (): void => moved();
      view?.addEventListener("resize", onResize);
      const offItems = items.subscribe(itemsMoved);
      // the wearers standing now are offered as one, then the facts read once
      quiet = true;
      const takeAway = giveGlassCarrier(document, carrier);
      quiet = false;
      moved();
      return () => {
        offDesk();
        offView();
        offItems();
        stopWaiting();
        reduced?.removeEventListener("change", onReduced);
        view?.removeEventListener("resize", onResize);
        // every wearer back to its lens, in this task, and forgotten
        for (const held of offered.values()) {
          if (held.carried) sizes?.unobserve(held.wearer.element);
          held.carried = false;
        }
        takeAway();
        offered.clear();
        covers.stop();
        recedes.stop();
        cover = null;
        receding = [];
        leaveDesk();
        sizes?.disconnect();
        attached = false;
      };
    },
    record: () => ({
      offered: offered.size,
      carried: [...offered.values()].filter((held) => held.carried).length,
      verdict,
      asked: counts.asked,
      wakes: counts.wakes,
      paged: [...offered.values()].filter((held) => !deskGlassClearOf(held.clear, clock()).free)
        .length,
    }),
  };
}
