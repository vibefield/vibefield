import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { CardStock } from "../card-maker";
import type { HeldPose } from "../inspect/leaders";
import { usePrintLight } from "../press/print-light";
import { type Lamp, type LampSpec, lightLamp } from "./lamp";
import {
  cursorAt,
  dragSpin,
  floatAt,
  frameOf,
  holdSpin,
  homeSpin,
  lampOn,
  letGoSpin,
  NO_SPIN,
  NO_TURN,
  type Point,
  type Spin,
  stepSpin,
  stepTurn,
  swayAt,
  TURN_STILL,
  type Turn,
  type TurnSpring,
  turnAtRest,
  turnToward,
  turnWith,
} from "./turn";

/**
 * A card picked up floats, turns toward the pointer and spins under a drag, and the lamp lights it as it turns
 * (DESIGN.md §8 "Picking one up"; §6 "The hand", the turn, and "The inspect"; §5 "The lamp, live"; item 596,
 * 2026-11-19; CF, 2026-12-16). The held layer's own, presentation only: one loop of frames while the card is up and the
 * window is seen. Each frame walks the turn's spring and the spin, writes the card's float on its box and three numbers on
 * the turn's element (the turn about its level and its upright, and how brightly the lamp lights the side that is up),
 * has that side's lamp draw if the turn moved (or a plain terminal's cursor blinked), and hands the card's pose on, so what follows the card (the inspect's
 * lines) is laid in the same frame. React renders none of it. Put back, the frames run until the card stands straight;
 * under reduced motion (M6) there are none, and the card stands flat on its print.
 */

/** The turn's three numbers, as the stylesheet reads them. */
export const TURN_PROPS = {
  x: "--vf-cards-turn-x",
  y: "--vf-cards-turn-y",
  lamp: "--vf-cards-lamp",
} as const;

/** What the float keeps of itself a second once the card is let go (e to the minus this): flat before it leaves. */
const SETTLES = 24;

export interface HeldTurnProps {
  /** the card is up: it floats and answers the pointer (home and gone, it straightens) */
  readonly up: boolean;
  /** M6: no float, no turn and no lamp */
  readonly reducedMotion: boolean;
  /** the layer's size, as the hand lays it out */
  readonly layer: { readonly width: number; readonly height: number };
  /** the card's middle in the layer, and its scale */
  readonly middle: Point;
  readonly scale: number;
  /** its preview is a picture */
  readonly photo: boolean;
  /** what its front is printed on */
  readonly stock: CardStock;
  /** device px a design unit, for the lamps' surfaces: the held print's own */
  readonly density: number;
  /** a still's pose: the catalog stands a card at a turn; the product never sets it */
  readonly pose?: Turn | undefined;
  /** the card as it stands, each time it is drawn, in the same frame */
  readonly onPose: (pose: HeldPose) => void;
}

export interface HeldTurn {
  /** the box that flies: its float is written here */
  readonly boxRef: RefObject<HTMLDivElement | null>;
  readonly turnRef: RefObject<HTMLDivElement | null>;
  /** where each side's lamp stands: the layer makes the lamp's own surface inside it, and takes it away with the lamp */
  readonly frontLampRef: RefObject<HTMLElement | null>;
  readonly backLampRef: RefObject<HTMLElement | null>;
  /** the lamps are wanted: under the face, or over a picture, while the card is held; the back's once it has come by */
  readonly frontLamp: "over" | "under" | null;
  readonly backLamp: boolean;
  /** a lamp is lit on the card: the stock's own still gloss steps aside */
  readonly lit: boolean;
  /** the layer's: the pointer over the window, and the drag it carries */
  readonly onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerLeave: () => void;
  readonly onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  /** the card's: it is taken in the hand */
  readonly onGrab: (event: ReactPointerEvent<HTMLElement>) => void;
}

/** A pointer in the layer's own units: the layer may be drawn smaller than it is laid out (a catalog plate). Null for a
 * layer with no size. */
export function pointIn(
  event: ReactPointerEvent<HTMLElement>,
  layerEl: HTMLElement,
  layer: { readonly width: number; readonly height: number },
): Point | null {
  const box = layerEl.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return null;
  return {
    x: ((event.clientX - box.left) / box.width) * layer.width,
    y: ((event.clientY - box.top) / box.height) * layer.height,
  };
}

/** A lamp lit in `host`, on a surface of its own made here and taken away with it: a lamp let go and lit again (a
 * development twin's second mount) is a new surface, never one whose context has gone. */
function lampIn(host: HTMLElement, spec: LampSpec): { lamp: Lamp | null; away: () => void } {
  const canvas = host.ownerDocument.createElement("canvas");
  host.appendChild(canvas);
  const lamp = lightLamp(canvas, spec);
  if (lamp === null) canvas.remove();
  return {
    lamp,
    away: () => {
      lamp?.release();
      canvas.remove();
    },
  };
}

/** A drag on the card: the pointer that holds it, and where and when it last moved. */
interface Drag {
  readonly pointerId: number;
  readonly at: Point;
  readonly when: number;
}

/** What the frames walk, outside React. */
interface Walk {
  spring: TurnSpring;
  spin: Spin;
  drag: Drag | null;
  /** the pointer in the window, in the layer's units; null: none, and the card sways */
  pointer: Point | null;
  /** seconds the card has been up and seen */
  clock: number;
  /** its float now, window px down */
  float: number;
  /** the frame asked for, and when the last one ran (0: none since it last stood still) */
  frame: number;
  last: number;
  /** the turn and the cursor last drawn, so the lamp draws only when one moved */
  wrote: string;
}

export function useHeldTurn(props: HeldTurnProps): HeldTurn {
  const { up, reducedMotion, layer, middle, scale, photo, stock, density, pose, onPose } = props;
  const light = usePrintLight();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const turnRef = useRef<HTMLDivElement | null>(null);
  const frontLampRef = useRef<HTMLElement | null>(null);
  const backLampRef = useRef<HTMLElement | null>(null);
  const lamps = useRef<{ front: Lamp | null; back: Lamp | null }>({ front: null, back: null });
  const walk = useRef<Walk>({
    spring: TURN_STILL,
    spin: NO_SPIN,
    drag: null,
    pointer: null,
    clock: 0,
    float: 0,
    frame: 0,
    last: 0,
    wrote: "",
  });
  // what a frame reads, as it stands now
  const blinks = stock.name === "black";
  const latest = { up, layer, middle, scale, night: light.night, blinks, onPose };
  const now = useRef(latest);
  now.current = latest;

  const wanted = light.printed && !reducedMotion;
  // the back has come by: asked once, for its lamp
  const back = useRef(false);
  const [turned, setTurned] = useState(false);
  const [lit, setLit] = useState(false);

  /** The card drawn as it stands: its float, its turn and its light, the lamp of the side that is up, and whatever
   * follows it. `fresh`: a lamp has just been lit, so it draws though the turn has not moved. */
  const paint = useCallback((turn: Turn, fresh = false): void => {
    const el = turnRef.current;
    const s = now.current;
    const w = walk.current;
    if (el === null) return;
    const front = frameOf(turn);
    const frontUp = (front[8] ?? 1) >= 0;
    const cursor = !s.blinks || !s.up || cursorAt(w.clock);
    const wrote = `${turn.x.toFixed(4)} ${turn.y.toFixed(4)} ${cursor}`;
    if (wrote !== w.wrote || fresh) {
      w.wrote = wrote;
      const side = frontUp ? front : frameOf(turn, Math.PI);
      const normal = [side[6] ?? 0, side[7] ?? 0, side[8] ?? 1] as const;
      el.style.setProperty(TURN_PROPS.x, turn.x.toFixed(4));
      el.style.setProperty(TURN_PROPS.y, turn.y.toFixed(4));
      el.style.setProperty(TURN_PROPS.lamp, lampOn(normal, s.night).toFixed(4));
      const lamp = frontUp ? lamps.current.front : lamps.current.back;
      lamp?.cursor(cursor);
      // head on and flat, the print is that light already: the lamp draws nothing
      if (turn.x === 0 && turn.y === 0) lamp?.clear();
      else lamp?.draw(side);
    }
    if (!frontUp && !back.current) {
      back.current = true;
      setTurned(true);
    }
    if (boxRef.current !== null) boxRef.current.style.translate = `0 ${w.float.toFixed(2)}px`;
    s.onPose({ middle: { x: s.middle.x, y: s.middle.y + w.float }, scale: s.scale, turn });
  }, []);

  const wake = useRef<() => void>(() => undefined);

  const frame = useCallback(
    (at: number): void => {
      const s = now.current;
      const w = walk.current;
      w.frame = 0;
      // a frame that came late (the window was out of sight) moves nothing further than a late frame may
      const dt = w.last === 0 ? 1 / 60 : Math.min(0.1, (at - w.last) / 1000);
      w.last = at;
      w.clock += dt;
      // toward the pointer; with none in the window it sways; in the hand, and on its way home, it lies flat
      const free = s.up && w.drag === null;
      const half = { x: s.layer.width / 2, y: s.layer.height / 2 };
      const seen = w.pointer === null ? swayAt(w.clock) : turnToward(w.pointer, s.middle, half);
      const to = free ? seen : NO_TURN;
      w.spring = stepTurn(w.spring, to, dt);
      if (w.drag === null) w.spin = s.up ? stepSpin(w.spin, dt) : homeSpin(w.spin, dt);
      w.float = s.up ? floatAt(w.clock) : w.float * Math.exp(-SETTLES * dt);
      const rested =
        !s.up && turnAtRest(w.spring, NO_TURN) && w.spin === NO_SPIN && Math.abs(w.float) < 0.05;
      if (rested) {
        w.spring = TURN_STILL;
        w.float = 0;
      }
      paint(turnWith(w.spring.at, w.spin.at));
      if (rested) w.last = 0;
      else wake.current();
    },
    [paint],
  );

  /** Ask for a frame, if none is asked for and the window is seen. */
  wake.current = (): void => {
    if (walk.current.frame !== 0 || typeof requestAnimationFrame !== "function") return;
    if (document.visibilityState !== "visible") return;
    walk.current.frame = requestAnimationFrame(frame);
  };

  // a still's pose stands at once, and so does a card under reduced motion; any other floats from the moment it is up
  const still = pose !== undefined || reducedMotion;
  useLayoutEffect(() => {
    const w = walk.current;
    if (!up) {
      w.drag = null;
      turnRef.current?.removeAttribute("data-grabbed");
    }
    if (!still) {
      wake.current();
      return;
    }
    w.spring = { at: pose ?? NO_TURN, speed: NO_TURN };
    w.spin = NO_SPIN;
    w.float = 0;
    paint(w.spring.at);
  }, [up, still, pose, paint]);

  // a window resized, or a callout grown: the card stands elsewhere, and with no frames running it is drawn again here
  // biome-ignore lint/correctness/useExhaustiveDependencies: where the card stands is what asks for it to be drawn again
  useLayoutEffect(() => {
    const w = walk.current;
    if (still || w.frame === 0) paint(turnWith(w.spring.at, w.spin.at));
  }, [middle.x, middle.y, scale, still, paint]);

  useEffect(() => {
    const onSeen = (): void => {
      if (still) return;
      const w = walk.current;
      if (document.visibilityState === "visible") wake.current();
      else if (w.frame !== 0) {
        cancelAnimationFrame(w.frame);
        w.frame = 0;
        w.last = 0;
      }
    };
    document.addEventListener("visibilitychange", onSeen);
    return () => document.removeEventListener("visibilitychange", onSeen);
  }, [still]);

  useEffect(() => {
    const w = walk.current;
    return () => {
      if (w.frame !== 0) cancelAnimationFrame(w.frame);
      w.frame = 0;
    };
  }, []);

  // the lamps: the front's while the card is held, the back's once it has come by; each let go with the card
  useEffect(() => {
    if (!wanted) return;
    const host = frontLampRef.current;
    if (host === null) return;
    const { lamp, away } = lampIn(host, {
      side: "front",
      density,
      night: light.night,
      photo,
      stock,
    });
    lamps.current.front = lamp;
    setLit(lamp !== null);
    paint(turnWith(walk.current.spring.at, walk.current.spin.at), true);
    return () => {
      away();
      lamps.current.front = null;
      setLit(false);
    };
    // a stock is one object a card, made once by the layer that holds it
  }, [wanted, density, light.night, photo, stock, paint]);

  useEffect(() => {
    if (!wanted || !turned) return;
    const host = backLampRef.current;
    if (host === null) return;
    const { lamp, away } = lampIn(host, {
      side: "back",
      density,
      night: light.night,
      photo: false,
      stock,
    });
    lamps.current.back = lamp;
    paint(turnWith(walk.current.spring.at, walk.current.spin.at), true);
    return () => {
      away();
      lamps.current.back = null;
    };
  }, [wanted, turned, density, light.night, stock, paint]);

  const answers = up && !still;

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>): void => {
      if (!answers) return;
      const w = walk.current;
      const at = pointIn(event, event.currentTarget, now.current.layer);
      if (at === null) return;
      w.pointer = at;
      const { drag } = w;
      if (drag === null || event.pointerId !== drag.pointerId) return;
      const when = event.timeStamp;
      w.spin = dragSpin(w.spin, at.x - drag.at.x, at.y - drag.at.y, (when - drag.when) / 1000);
      w.drag = { ...drag, at, when };
    },
    [answers],
  );

  const onPointerLeave = useCallback((): void => {
    walk.current.pointer = null;
  }, []);

  const onGrab = useCallback(
    (event: ReactPointerEvent<HTMLElement>): void => {
      if (!answers || event.button !== 0 || walk.current.drag !== null) return;
      const w = walk.current;
      const layerEl = event.currentTarget.closest<HTMLElement>(".vf-cards-held");
      const at = layerEl === null ? null : pointIn(event, layerEl, now.current.layer);
      if (at === null) return;
      event.preventDefault();
      w.spin = holdSpin(w.spin);
      w.drag = { pointerId: event.pointerId, at, when: event.timeStamp };
      // the drag is the card's wherever it goes, off the window too
      event.currentTarget.setPointerCapture?.(event.pointerId);
      event.currentTarget.setAttribute("data-grabbed", "");
    },
    [answers],
  );

  const onPointerUp = useCallback((event: ReactPointerEvent<HTMLElement>): void => {
    const w = walk.current;
    if (w.drag === null || event.pointerId !== w.drag.pointerId) return;
    w.spin = letGoSpin(w.spin, (event.timeStamp - w.drag.when) / 1000);
    w.drag = null;
    turnRef.current?.removeAttribute("data-grabbed");
  }, []);

  return {
    boxRef,
    turnRef,
    frontLampRef,
    backLampRef,
    frontLamp: wanted ? (photo ? "over" : "under") : null,
    backLamp: wanted && turned,
    lit,
    onPointerMove,
    onPointerLeave,
    onPointerUp,
    onGrab,
  };
}
