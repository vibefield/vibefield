import {
  type CSSProperties,
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ViewKeys } from "../../views";
import { CardFace } from "../CardFace";
import { settle } from "../card-flight";
import { makerOf, stockOf } from "../card-maker";
import { CARD_H, CARD_W, type CardSlot, type CardWindow } from "../cards-model";
import { cardName, HAND_WORDS, provenance } from "../cards-words";
import { useHeldTurn } from "../lamp/use-held-turn";
import { HELD_SCALE, type HeldCard, heldCentre } from "./held-fit";

export interface HeldLayerProps {
  readonly held: HeldCard;
  /** its place in the fan (undefined once it has left the hand) */
  readonly slot: CardSlot | undefined;
  /** how far the reach had lifted it there: the view's (`CardReach.lift`) */
  readonly lift: number;
  readonly win: CardWindow;
  readonly now: number;
  readonly keys: ViewKeys;
  readonly reducedMotion: boolean;
  readonly onPutBack: (() => void) | undefined;
  readonly onRemoveHeld: (() => void) | undefined;
  readonly layerRef: RefObject<HTMLDivElement | null> | undefined;
}

/** A key inside the held card's layer reaches the control it was meant for, and goes no further:
 * nothing under the scrim hears it (R-B 1; the desk's keymap listens on the window). */
function keepKeyInside(event: ReactKeyboardEvent<HTMLDivElement>): void {
  event.stopPropagation();
}

/** A card picked up (HN-D5): it leaves its place in the fan for the middle at reading size while
 * the window behind it goes out of focus, and the bar under the head says what it is, in bold (its
 * `about`: said, not printed — round 5's face), and where it came from. Up, it is a modal dialog
 * named by the card, and it turns toward the pointer as a card turns in your fingers, the lamp's
 * light running across it as it turns (§5 "The lamp, live"; item 596). Flip it turns it to its
 * printed back and again to its face (DESIGN.md §8 "Picking one up"); put back, it goes home face
 * up and straight. */
export function HeldLayer({
  held,
  slot,
  lift,
  win,
  now,
  keys,
  reducedMotion,
  onPutBack,
  onRemoveHeld,
  layerRef,
}: HeldLayerProps): ReactElement {
  const box = useRef<HTMLDivElement | null>(null);
  // Drawn first where it stood in the fan; once that start is committed (a forced reflow, as the
  // deal's), it travels to the middle.
  const [risen, setRisen] = useState(false);
  useLayoutEffect(() => {
    if (risen || held.phase !== "up") return;
    settle(box.current);
    setRisen(true);
  }, [risen, held.phase]);

  const up = held.phase === "up";
  // Flip it (DESIGN.md §8 "Picking one up"): which side is up while the card is up. Put back, it
  // goes home face up, and comes up face up if it is picked up again.
  const [turned, setTurned] = useState(false);
  useEffect(() => {
    if (!up) setTurned(false);
  }, [up]);
  const back = turned && up;
  const flip = (): void => setTurned((was) => !was);
  /** A double-click on the card turns it over, and goes no further: nothing under the scrim hears
   * it. Only a card that is up turns. */
  const turnOver = (event: ReactMouseEvent<HTMLDivElement>): void => {
    event.stopPropagation();
    if (up) flip();
  };
  const centre = heldCentre(win);
  let at = { x: centre.x, y: centre.y, s: centre.s, o: 1 };
  if (reducedMotion) {
    // M6: no flight — it fades in at the middle, and out there
    at = { ...at, o: up && risen ? 1 : 0 };
  } else if (up && !risen && slot !== undefined) {
    at = { x: slot.x, y: slot.y - lift, s: 1, o: 1 };
  } else if (held.phase === "home" && slot !== undefined) {
    at = { x: slot.x, y: slot.y, s: 1, o: 1 };
  } else if (!up) {
    // gone, or home with no place left to go to: it shrinks where it stands
    at = { ...at, s: 0 };
  }
  const cardStyle = {
    transform: `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) scale(${at.s.toFixed(3)})`,
    "--vf-cards-o": at.o,
  };
  // the turn (§8 "Picking one up") and the lamp's light on it (§5 "The lamp, live")
  const stock = useMemo(() => stockOf(held.card), [held.card]);
  const turn = useHeldTurn({
    up,
    back,
    reducedMotion,
    layer: win,
    middle: { x: centre.x + CARD_W / 2, y: centre.y + CARD_H / 2 },
    printed: true,
    photo: held.card.waiting !== true && makerOf(held.card) === "picture",
    stock,
    density: (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1) * HELD_SCALE,
    pose: held.pose,
  });

  const dialog = up
    ? { role: "dialog", "aria-modal": true, "aria-label": cardName(held.card) }
    : {};

  return (
    <div
      ref={layerRef}
      className="vf-cards-held"
      data-phase={held.phase}
      {...dialog}
      {...(reducedMotion ? { "data-motion": "reduced" } : {})}
      onKeyDown={keepKeyInside}
      onPointerMove={turn.onPointerMove}
      onPointerLeave={turn.onPointerLeave}
    >
      <div className="vf-cards-scrim" aria-hidden="true" onClick={onPutBack} />
      <div
        ref={box}
        className="vf-cards-heldcard"
        style={cardStyle as CSSProperties}
        onDoubleClick={turnOver}
      >
        <div ref={turn.turnRef} className="vf-cards-turn" {...(turn.lit ? { "data-lit": "" } : {})}>
          <div ref={turn.flipRef} className="vf-cards-flip" data-side={back ? "back" : "face"}>
            <CardFace card={held.card} held lamp={turn.frontLamp ? turn.frontLampRef : undefined} />
            <div className="vf-card-back" aria-hidden="true">
              {turn.backLamp && <i ref={turn.backLampRef} className="vf-card-lamp" />}
            </div>
          </div>
        </div>
      </div>
      <div className="vf-cards-bar" {...(up ? { "data-on": "" } : {})} inert={!up}>
        {held.card.about !== "" && <b className="vf-cards-bar-about">{held.card.about}</b>}
        <span className="vf-cards-bar-from">{provenance(held.card, now, keys)}</span>
        <span className="vf-cards-bar-rule" aria-hidden="true" />
        <button
          type="button"
          title={HAND_WORDS.removeKey}
          aria-keyshortcuts="Backspace"
          onClick={onRemoveHeld}
        >
          {HAND_WORDS.remove}
        </button>
        <button type="button" aria-pressed={back} onClick={flip}>
          {HAND_WORDS.flip}
        </button>
        <button
          type="button"
          className="vf-cards-bar-done"
          title={HAND_WORDS.doneKey}
          aria-keyshortcuts="Escape"
          onClick={onPutBack}
        >
          {HAND_WORDS.done}
        </button>
      </div>
    </div>
  );
}
