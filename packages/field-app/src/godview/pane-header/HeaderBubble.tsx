import {
  type CSSProperties,
  createContext,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type BubblePlace, boxIn, bubblePlace } from "./card-place";

// WHAT A ROW SAYS BEYOND ITS NAME (DESIGN.md §8 "The pane header's cards"), while the pointer or the keyboard rests on it: one
// bubble for the card, drawn beside it in the cards' layer, since the card's corners would cut it.

/** How long a row is rested on before it speaks, and how long its bubble stands after, so the next row's follows on. */
const SOON_MS = 90;
const LINGER_MS = 120;

export interface Said {
  readonly row: HTMLElement;
  readonly what: ReactNode;
}
type Rest = (row: HTMLElement | null, what?: ReactNode) => void;

const RestContext = createContext<Rest>(() => undefined);
export const RestProvider = RestContext.Provider;

/** The card's one bubble: what it says now, and what a row says when it is rested on or left. */
export function useBubble(): { said: Said | null; rest: Rest; hush: () => void } {
  const [said, setSaid] = useState<Said | null>(null);
  const stands = useRef(false);
  stands.current = said !== null;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const rest = useCallback<Rest>((row, what) => {
    clearTimeout(timer.current);
    if (row !== null && stands.current) setSaid({ row, what });
    else
      timer.current = setTimeout(
        () => setSaid(row && { row, what }),
        row === null ? LINGER_MS : SOON_MS,
      );
  }, []);
  const hush = useCallback(() => {
    clearTimeout(timer.current);
    setSaid(null);
  }, []);
  return { said, rest, hush };
}

/** A row's own handlers: rested on, the bubble says `what`. */
export function useSaid(what: ReactNode): {
  onPointerEnter?: (event: SyntheticEvent<HTMLElement>) => void;
  onPointerLeave?: () => void;
  onFocus?: (event: SyntheticEvent<HTMLElement>) => void;
  onBlur?: () => void;
} {
  const rest = useContext(RestContext);
  if (!what) return {};
  const on = (event: SyntheticEvent<HTMLElement>): void => rest(event.currentTarget, what);
  const off = (): void => rest(null);
  return { onPointerEnter: on, onPointerLeave: off, onFocus: on, onBlur: off };
}

export function HeaderBubble({
  said,
  layer,
}: {
  said: Said | null;
  layer: RefObject<HTMLElement | null>;
}): ReactElement | null {
  const bubble = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  // with no place of its own it takes its first without sliding there
  const [place, setPlace] = useState<BubblePlace>();
  useLayoutEffect(() => {
    const box = layer.current;
    const shown = bubble.current;
    if (said === null || box === null || shown === null || words.current === null) {
      setPlace(undefined);
      return;
    }
    // as wide as its longest line: words that wrap would leave the rest of the widest box empty
    shown.style.width = "";
    shown.style.width = `${Math.ceil(boxIn(box, words.current).width)}px`;
    setPlace(
      bubblePlace({ width: box.offsetWidth, height: box.offsetHeight }, boxIn(box, said.row), {
        width: shown.offsetWidth,
        height: shown.offsetHeight,
      }),
    );
  }, [said, layer]);
  if (said === null) return null;
  return (
    <div
      ref={bubble}
      className="vf-header-bubble"
      role="tooltip"
      data-side={place?.side}
      style={
        place &&
        ({ left: place.left, top: place.top, "--arrow": `${place.arrow}px` } as CSSProperties)
      }
    >
      <span ref={words}>{said.what}</span>
    </div>
  );
}
