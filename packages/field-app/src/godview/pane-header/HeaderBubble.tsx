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
import { type BubblePlace, boxIn, bubblePlace, listRoom } from "./card-place";

// WHAT A ROW SAYS BEYOND ITS NAME (DESIGN.md §8 "The pane header's cards"), while the pointer or the keyboard rests on it: one
// bubble for the card, drawn beside it in the cards' layer, since the card's corners would cut it. A row that holds many
// things says them as a list, in the bubble's place.

/** How long a row is rested on before it speaks, so that one only crossed doesn't, and how long its words stand after. */
const SOON_MS = 90;
const LINGER_MS = 120;

export interface Said {
  readonly row: HTMLElement;
  readonly what: ReactNode;
  readonly list: boolean;
}
type Rest = (said: Said | null) => void;

const RestContext = createContext<Rest>(() => undefined);
export const RestProvider = RestContext.Provider;

/** The card's one bubble: what it says now, what a row says when it is rested on or left, and when the rows move or go. */
export function useBubble(): {
  said: Said | null;
  rest: Rest;
  moved: () => void;
  hush: () => void;
} {
  const [said, setSaid] = useState<Said | null>(null);
  const next = useRef<Said | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const rest = useCallback<Rest>((to) => {
    clearTimeout(timer.current);
    next.current = to;
    timer.current = setTimeout(() => setSaid(to), to === null ? LINGER_MS : SOON_MS);
  }, []);
  // the row that is rested on by now speaks again once it stands still
  const moved = useCallback(() => {
    setSaid(null);
    rest(next.current);
  }, [rest]);
  const hush = useCallback(() => {
    clearTimeout(timer.current);
    next.current = null;
    setSaid(null);
  }, []);
  return { said, rest, moved, hush };
}

/** A row's own handlers: rested on, the bubble says `what`, or a list stands in its place. */
export function useSaid(
  what: ReactNode,
  list = false,
): {
  onPointerEnter?: (event: SyntheticEvent<HTMLElement>) => void;
  onPointerLeave?: () => void;
  onFocus?: (event: SyntheticEvent<HTMLElement>) => void;
  onBlur?: () => void;
} {
  const rest = useContext(RestContext);
  if (!what) return {};
  const on = ({ currentTarget: row }: SyntheticEvent<HTMLElement>): void =>
    rest({ row, what, list });
  const off = (): void => rest(null);
  return { onPointerEnter: on, onPointerLeave: off, onFocus: on, onBlur: off };
}

export function HeaderBubble({
  said,
  rest,
  layer,
}: {
  said: Said | null;
  rest: Rest;
  layer: RefObject<HTMLElement | null>;
}): ReactElement | null {
  const bubble = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  // with no place of its own it takes its first without sliding there
  const [place, setPlace] = useState<BubblePlace>();
  useLayoutEffect(() => {
    const box = layer.current;
    const shown = bubble.current;
    if (said === null || box === null || shown === null) {
      setPlace(undefined);
      return;
    }
    const deck = { width: box.offsetWidth, height: box.offsetHeight };
    const row = boxIn(box, said.row);
    const card = boxIn(box, said.row.closest(".vf-header-card") ?? said.row);
    if (words.current === null) {
      const room = listRoom(deck, card, row);
      shown.style.setProperty("--room-width", `${room.width}px`);
      shown.style.setProperty("--room-height", `${room.height}px`);
    } else {
      // as wide as its longest line: words that wrap would leave the rest of the widest box empty
      shown.style.width = "";
      shown.style.width = `${Math.ceil(boxIn(box, words.current).width)}px`;
    }
    const size = { width: shown.offsetWidth, height: shown.offsetHeight };
    setPlace(bubblePlace(deck, card, row, size, said.list));
  }, [said, layer]);
  if (said === null) return null;
  return (
    <div
      key={`${said.list}`}
      ref={bubble}
      className={said.list ? "vf-header-list" : "vf-header-bubble"}
      role="tooltip"
      // a list may be longer than its place: the pointer goes into it to read on
      onPointerEnter={() => rest(said)}
      onPointerLeave={() => rest(null)}
      data-side={place?.side}
      style={
        place &&
        ({ left: place.left, top: place.top, "--arrow": `${place.arrow}px` } as CSSProperties)
      }
    >
      {said.list ? said.what : <span ref={words}>{said.what}</span>}
    </div>
  );
}
