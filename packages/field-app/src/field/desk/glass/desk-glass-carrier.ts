import type { DeskLayerHandle, HostPassDoor, OverPassProgram } from "@vibecook/ice/desk";
import { type GlassCarrier, type GlassWearer, giveGlassCarrier } from "@vibefield/design-kit/glass";
import {
  DESK_GLASS,
  DESK_GLASS_RECEDES,
  type DeskGlassBox,
  type DeskGlassFacts,
  type DeskGlassPiece,
  type DeskGlassTokens,
  type DeskGlassVerdict,
  deskGlassHoles,
  deskGlassInside,
  deskGlassRadiusOf,
  deskGlassRecedeAway,
  deskGlassTokensOf,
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
//   window does not ask for reduced transparency; and it is one of the first eight offered. A door that says `refused`,
//   `struck` or `ended` (a lost device ends it), or a desk that cannot draw: the lens for good, until the next desk.
// THE DOOR is asked of a desk once a wearer is offered (never before: a desk with no glass on it carries no pass), and
//   woken — the pass has no `due` — when a piece is taken or let go, when a carried piece's box may have moved (its
//   ResizeObserver, a window's resize) or its tokens (a theme's turn), and for nothing else.
// EACH FRAME the pass asks for the pieces (`pieces`): each carried piece's border box read NOW against the canvas's
//   (a forced layout in the desk's own frame: the glass stands where the element stands in this frame), a piece no longer
//   wholly inside let go in this task, and the holes written when the set or a box moved.
// THE HOLES (rule 6): the page's layers over the canvas that follow things on the desk (the at-work marks', the peers',
//   the pegboard's chrome: each the canvas's own box) would stand ON a carried piece's glass, so while pieces are
//   carried each wears a clip with a hole in each piece's shape (`deskGlassHoles`), taken off with the last piece.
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
  /** the page's layers over the canvas that a carried piece's holes are cut in */
  readonly layers?: () => Iterable<HTMLElement>;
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
  /** the clip the layers wear now, or null */
  readonly holes: string | null;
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
  let holes: string | null = null;
  let verdict: DeskGlassVerdict = "lens";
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

  /** The holes the layers wear for these pieces (none: the clip comes off), written when they changed. */
  const writeHoles = (
    pieces: readonly (DeskGlassBox & { readonly radius: number })[],
    size: { readonly width: number; readonly height: number },
  ): void => {
    const next = deskGlassHoles(pieces, size);
    if (next === holes) return;
    holes = next;
    for (const layer of seams.layers?.() ?? []) {
      if (next === null) layer.style.removeProperty("clip-path");
      else layer.style.setProperty("clip-path", next);
    }
  };
  /** The holes for the pieces carried now, their boxes read now. */
  const holesNow = (): void => {
    const canvas = canvasFrame();
    const carried = [...offered.values()].filter((held) => held.carried);
    if (canvas === null || carried.length === 0) {
      writeHoles([], { width: 0, height: 0 });
      return;
    }
    writeHoles(
      carried.map((held) => ({ ...boxOf(held.wearer.element, canvas), radius: held.radius })),
      canvas,
    );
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

  /** Every fact read again: each offered wearer carried or let go, the door asked or woken, the holes written. */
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
    let changed = false;
    let carried = 0;
    for (const held of offered.values()) {
      const wanted =
        canvas !== null &&
        carried < DESK_GLASS.most &&
        deskGlassInside(boxOf(held.wearer.element, canvas), canvas);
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
    // a piece taken or let go: the holes follow, and the frame
    if (changed) {
      holesNow();
      wake();
    }
  };

  /** Some carried piece's box may have moved (its ResizeObserver, the window's resize): read again, and a frame. */
  const moved = (): void => {
    sync();
    if ([...offered.values()].some((held) => held.carried)) wake();
  };

  /** The pass's question each frame: the carried pieces where they stand now; one no longer inside let go. */
  function piecesNow(
    frame: Parameters<DeskGlassPassSeams["pieces"]>[0],
  ): readonly DeskGlassPiece[] {
    const canvas = canvasFrame();
    const pieces: DeskGlassPiece[] = [];
    for (const held of offered.values()) {
      if (!held.carried) continue;
      const box = canvas === null ? null : boxOf(held.wearer.element, canvas);
      // let go here, it wears its lens from this task: this frame draws without it, and asks no other
      if (box === null || held.tokens === null || !deskGlassInside(box, frame.view)) {
        release(held);
        continue;
      }
      pieces.push({ ...box, radius: held.radius, tokens: held.tokens });
    }
    writeHoles(pieces, frame.view);
    return pieces;
  }

  const carrier: GlassCarrier = {
    offer(wearer) {
      const held: Held = { wearer, carried: false, tokens: null, radius: 0 };
      offered.set(wearer.element, held);
      sync();
      return () => {
        if (offered.get(wearer.element) !== held) return;
        offered.delete(wearer.element);
        // the wearer leaves the carried state itself; the frame and the holes follow
        if (!held.carried) return;
        held.carried = false;
        sizes?.unobserve(wearer.element);
        holesNow();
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
      // the wearers standing now are offered as one, then the facts read once
      quiet = true;
      const takeAway = giveGlassCarrier(document, carrier);
      quiet = false;
      moved();
      return () => {
        offDesk();
        offView();
        reduced?.removeEventListener("change", onReduced);
        view?.removeEventListener("resize", onResize);
        // every wearer back to its lens, in this task, and forgotten
        for (const held of offered.values()) {
          if (held.carried) sizes?.unobserve(held.wearer.element);
          held.carried = false;
        }
        takeAway();
        offered.clear();
        writeHoles([], { width: 0, height: 0 });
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
      holes,
    }),
  };
}
