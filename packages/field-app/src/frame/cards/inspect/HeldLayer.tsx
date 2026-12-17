import {
  type CSSProperties,
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CardFace } from "../CardFace";
import { settle } from "../card-flight";
import { makerOf, makerWord, stockOf } from "../card-maker";
import { CARD_H, CARD_W, type CardSlot, type CardWindow } from "../cards-model";
import { cardName, HAND_WORDS } from "../cards-words";
import { pointIn, useHeldTurn } from "../lamp/use-held-turn";
import { Callouts } from "./Callouts";
import { HELD_SCALE, type HeldCard } from "./held-fit";
import { type CalloutSize, layInspect } from "./inspect-layout";
import { INSPECT_WORDS } from "./inspect-words";
import { LeaderLines, type LeaderLinesHandle } from "./LeaderLines";
import { type HeldPose, markUnder } from "./leaders";
import type { LivePicture } from "./pictures";
import "./inspect.css";

/** The flight up, as the stylesheet gives it, and how far along it the callouts come (DESIGN.md §6 "The inspect"). */
const RISE_MS = 560;
const TOLD_AT = 0.82;

/** How large the held face is laid out (cards.css, the turn). */
const LAID_OUT = { "--vf-cards-held-scale": HELD_SCALE } as CSSProperties;

export interface HeldLayerProps {
  readonly held: HeldCard;
  /** its place in the fan (undefined once it has left the hand) */
  readonly slot: CardSlot | undefined;
  /** how far the reach had lifted it there: the view's (`CardReach.lift`) */
  readonly lift: number;
  readonly win: CardWindow;
  readonly reducedMotion: boolean;
  /** the face whose mark and callout are lit, and the pointer asking for one (null: none) */
  readonly lit: string | null;
  readonly onLight: ((face: string | null) => void) | undefined;
  /** the host's live pictures; without it a live session is told by its words alone */
  readonly livePicture: LivePicture | undefined;
  readonly onPutBack: (() => void) | undefined;
  readonly onRemoveHeld: (() => void) | undefined;
  readonly layerRef: RefObject<HTMLDivElement | null> | undefined;
}

/** A key inside the held card's layer reaches the control it was meant for, and goes no further:
 * nothing under the veil hears it (R-B 1; the desk's keymap listens on the window). */
function keepKeyInside(event: ReactKeyboardEvent<HTMLDivElement>): void {
  event.stopPropagation();
}

const NOT_MEASURED: CalloutSize = { height: 0, picture: 0 };

/** The callouts as they are drawn now. */
function measured(list: HTMLElement | null, count: number): readonly CalloutSize[] {
  const drawn = Array.from(list?.children ?? []);
  return Array.from({ length: count }, (_, i) => {
    const callout = drawn[i];
    if (!(callout instanceof HTMLElement)) return NOT_MEASURED;
    const picture = callout.querySelector<HTMLElement>(".vf-card-inspect-picture");
    return { height: callout.offsetHeight, picture: picture?.offsetHeight ?? 0 };
  });
}

const sameSizes = (a: readonly CalloutSize[], b: readonly CalloutSize[]): boolean =>
  a.length === b.length &&
  a.every((size, i) => size.height === b[i]?.height && size.picture === b[i]?.picture);

/**
 * THE INSPECT (HN-D5; CF-D4 (a) and CF-D5 (a), 2026-12-16; DESIGN.md §8 "Picking one up"): a card picked up, held up as a
 * game holds up a thing you found. It leaves its place in the fan for the middle at reading size while the window behind
 * it blurs and goes quiet, and there it floats, turns toward the pointer and spins under a drag, its printed back coming
 * by (`useHeldTurn`). Down the left a callout tells what dealing it by each of its marks gives, each joined to its mark
 * by a line that follows the card; on its right, what it is. Up, it is a modal dialog named by the card; put back, it
 * goes home face up and straight.
 */
export function HeldLayer({
  held,
  slot,
  lift,
  win,
  reducedMotion,
  lit,
  onLight,
  livePicture,
  onPutBack,
  onRemoveHeld,
  layerRef,
}: HeldLayerProps): ReactElement {
  const { card, phase } = held;
  const up = phase === "up";
  const count = card.faces.length;

  // The callouts are measured as they are drawn, before they are seen, and again when one grows.
  const list = useRef<HTMLUListElement | null>(null);
  const [sizes, setSizes] = useState<readonly CalloutSize[]>(() =>
    Array.from({ length: count }, () => NOT_MEASURED),
  );
  const measure = useCallback((): void => {
    const next = measured(list.current, count);
    setSizes((before) => (sameSizes(before, next) ? before : next));
  }, [count]);
  const layout = useMemo(() => layInspect(win, sizes), [win, sizes]);
  const { tells } = layout;
  useLayoutEffect(() => {
    if (tells === "names") return;
    measure();
    if (typeof ResizeObserver !== "function" || list.current === null) return;
    const watch = new ResizeObserver(measure);
    for (const callout of list.current.children) watch.observe(callout);
    return () => watch.disconnect();
  }, [tells, measure]);

  // The card, and what follows it in the same frame.
  const leaders = useRef<LeaderLinesHandle | null>(null);
  const pose = useRef<HeldPose | null>(null);
  const onPose = useCallback((next: HeldPose): void => {
    pose.current = next;
    leaders.current?.lay(next);
  }, []);
  const stock = useMemo(() => stockOf(card), [card]);
  const { middle, scale } = layout.card;
  const turn = useHeldTurn({
    up,
    reducedMotion,
    layer: win,
    middle,
    scale,
    photo: card.waiting !== true && makerOf(card) === "picture",
    stock,
    density: (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1) * HELD_SCALE,
    pose: held.pose,
    onPose,
  });

  // Drawn first where it stood in the fan; once that start is committed (a forced reflow, as the
  // deal's), it travels to the middle.
  const [risen, setRisen] = useState(false);
  const { boxRef } = turn;
  useLayoutEffect(() => {
    if (risen || !up) return;
    settle(boxRef.current);
    setRisen(true);
  }, [risen, up, boxRef]);

  // The callouts and their lines come as the flight ends, on a timer of its length (M3); from then the card stands
  // where it is put, so a window resized takes the card, its callouts and its lines together.
  const [told, setTold] = useState(false);
  const [wasUp, setWasUp] = useState(up);
  if (wasUp !== up) {
    // picked up again on its way home: it flies, and is told, afresh
    setWasUp(up);
    if (up) setTold(false);
  }
  useEffect(() => {
    if (!up || !risen) return;
    const timer = window.setTimeout(() => setTold(true), reducedMotion ? 0 : RISE_MS * TOLD_AT);
    return () => window.clearTimeout(timer);
  }, [up, risen, reducedMotion]);

  // A mark and its callout light as one, whichever of them the pointer is on.
  const pointed = useRef<string | null>(null);
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    turn.onPointerMove(event);
    if (!told || event.buttons !== 0) return;
    const callout = (event.target as Element).closest?.("[data-callout]");
    const at = pointIn(event, event.currentTarget, win);
    const mark =
      at === null || pose.current === null || tells === "names"
        ? -1
        : markUnder(at, count, pose.current);
    const face = callout?.getAttribute("data-callout") ?? card.faces[mark]?.id ?? null;
    if (face === pointed.current) return;
    pointed.current = face;
    onLight?.(face);
  };

  const left = middle.x - CARD_W / 2;
  const top = middle.y - CARD_H / 2;
  let at = { x: left, y: top, s: scale, o: 1 };
  if (reducedMotion) {
    // M6: no flight — it fades in at the middle, and out there
    at = { ...at, o: up && risen ? 1 : 0 };
  } else if (up && !risen && slot !== undefined) {
    at = { x: slot.x, y: slot.y - lift, s: 1, o: 1 };
  } else if (phase === "home" && slot !== undefined) {
    at = { x: slot.x, y: slot.y, s: 1, o: 1 };
  } else if (!up) {
    // gone, or home with no place left to go to: it shrinks where it stands
    at = { ...at, s: 0 };
  }
  const cardStyle = {
    transform: `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) scale(${at.s.toFixed(3)})`,
    "--vf-cards-o": at.o,
  };

  const { word } = layout;
  const dialog = up ? { role: "dialog", "aria-modal": true, "aria-label": cardName(card) } : {};
  return (
    <div
      ref={layerRef}
      className="vf-cards-held"
      data-phase={phase}
      {...dialog}
      {...(told ? { "data-told": "" } : {})}
      {...(reducedMotion ? { "data-motion": "reduced" } : {})}
      onKeyDown={keepKeyInside}
      // the pointer that picked it up is already in the window: heard before it moves
      onPointerEnter={onPointerMove}
      onPointerMove={onPointerMove}
      onPointerLeave={turn.onPointerLeave}
      onPointerUp={turn.onPointerUp}
      onPointerCancel={turn.onPointerUp}
    >
      <div className="vf-cards-scrim" aria-hidden="true" onClick={onPutBack} />
      <div
        className="vf-card-inspect-pool"
        aria-hidden="true"
        style={{ left: middle.x, top: middle.y }}
      />
      <div ref={boxRef} className="vf-cards-heldcard" style={cardStyle as CSSProperties}>
        <div
          ref={turn.turnRef}
          className="vf-cards-turn"
          style={LAID_OUT}
          {...(turn.lit ? { "data-lit": "" } : {})}
          onPointerDown={turn.onGrab}
        >
          <CardFace
            card={card}
            held
            lamp={turn.frontLamp === "over" ? turn.frontLampRef : undefined}
            ground={turn.frontLamp === "under" ? turn.frontLampRef : undefined}
          />
          <div className="vf-card-back" aria-hidden="true">
            {turn.backLamp && <i ref={turn.backLampRef} className="vf-card-lamp" />}
          </div>
        </div>
      </div>
      <div className="vf-card-inspect" inert={!up}>
        {tells !== "names" && (
          <LeaderLines
            ref={leaders}
            faces={card.faces}
            stock={stock}
            layout={layout}
            win={win}
            lit={lit}
          />
        )}
        <Callouts ref={list} card={card} layout={layout} lit={lit} livePicture={livePicture} />
        {word !== null && (
          <p
            className="vf-card-inspect-word"
            style={{ left: word.left, top: middle.y, maxWidth: word.width }}
            {...(word.small ? { "data-small": "" } : {})}
            {...(lit !== null ? { "data-quiet": "" } : {})}
          >
            <b>{makerWord(card)}</b> {INSPECT_WORDS.card}
          </p>
        )}
        <div className="vf-card-inspect-foot" style={{ left: middle.x }}>
          <button
            type="button"
            title={HAND_WORDS.removeKey}
            aria-keyshortcuts="Backspace"
            onClick={onRemoveHeld}
          >
            {HAND_WORDS.remove}
          </button>
          <button
            type="button"
            className="vf-card-inspect-done"
            title={HAND_WORDS.doneKey}
            aria-keyshortcuts="Escape"
            onClick={onPutBack}
          >
            {HAND_WORDS.done}
          </button>
        </div>
      </div>
    </div>
  );
}
