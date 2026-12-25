import { CLAIM_OWNS_ESCAPE, KEYBOARD_CLAIM_ATTR } from "@vibecook/ice/dom";
import type { SparkId } from "@vibefield/contracts";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
} from "react";
import type { StarBox } from "../spark-chat-door";
import { SPARKS_ROW, sparksRowSeats } from "./row-model";
import "./small-chat-shell.css";

// THE GLASS A SPARK'S CHAT STANDS IN OVER ANY VIEW (SA-7, 2026-12-24; DESIGN.md §8 "A spark's chat, over any view"),
// hung from the sparks' row. Controller-free, so the catalog mounts this exact markup: whose chat it is, whether it is
// open and what stands in it are handed to it (`SparksAnywhere.tsx`). What it does by itself is here: it opens out of the
// star that was pressed and folds into the spark's star in the row, and no key pressed in it is the desk's.
//
// Two boxes. The place is where the open chat stands, and never moves; the glass is that whole place while the chat is
// open and the star's own box while it is folded, and glides between the two. So what stands in the glass can be laid at
// the place's size from the first frame, and is only ever uncovered. Folded, the glass is hidden and out of reach and the
// chat stays mounted in it: hidden and not undrawn, for an undrawn thread forgets how far it was scrolled.

export interface SmallChatShellProps {
  /** the spark's name; null while Chat's list does not hold it, as in the first moment of one just made */
  readonly name: string | null;
  readonly spark: SparkId;
  /** the row's stars, left to right: the glass folds into this spark's */
  readonly stars: readonly { readonly spark: SparkId }[];
  /** the stars stand in the terminals' title bar, and the chat under it */
  readonly bar?: boolean;
  /** false: folded into its star */
  readonly open: boolean;
  /** Settings stands over it: on the screen, and out of reach */
  readonly under?: boolean;
  /** where the star it was opened from stood; null: it grows out of its star in the row */
  readonly from: StarBox | null;
  /** Escape was pressed in it, and nothing in it took the key */
  readonly onFold: () => void;
  readonly ref?: Ref<HTMLElement> | undefined;
  readonly children: ReactNode;
}

/** How long it grows and folds (`small-chat-shell.css`). */
const GLIDES_MS = 600;

/** px: how far the right edge of `spark`'s star stands from the row's right end. One that isn't in the row, for its chat
 * has folded or the list does not hold it yet, stands where a spark that isn't pinned does: at the left end. */
export function smallChatSeat(
  stars: SmallChatShellProps["stars"],
  spark: SparkId,
  bar: boolean,
): number {
  const place = bar ? "bar" : "head";
  const at = stars.findIndex((star) => star.spark === spark);
  const count = at < 0 ? stars.length + 1 : stars.length;
  const widths = Array.from({ length: count }, () => SPARKS_ROW[place].star);
  return sparksRowSeats(widths, place)[Math.max(at, 0)] ?? 0;
}

/** Stands the glass in `place` where the star it opens out of stood, with no motion, for its open box to be a change from
 * there. */
function startAt(place: HTMLElement, from: StarBox | null): void {
  const { style, dataset } = place.firstElementChild as HTMLElement;
  const open = place.getBoundingClientRect();
  const box = from && {
    top: from.y - open.top,
    right: open.right - from.x - from.width,
    width: from.width,
    height: from.height,
  };
  for (const side of ["top", "right", "width", "height"] as const) {
    if (box === null) style.removeProperty(`--vf-small-chat-from-${side}`);
    else style.setProperty(`--vf-small-chat-from-${side}`, `${box[side]}px`);
  }
  dataset["start"] = "true";
  // read, so the browser takes that box for the one it glides from
  void place.offsetWidth;
  delete dataset["start"];
}

export function SmallChatShell({
  name,
  spark,
  stars,
  bar = false,
  open,
  under = false,
  from,
  onFold,
  ref,
  children,
}: SmallChatShellProps): ReactElement {
  const place = useRef<HTMLDivElement>(null);
  const foldedAt = useRef(Number.NEGATIVE_INFINITY);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only an opening grows; another star pressed over an open chat changes `from` and the spark, in place
  useLayoutEffect(() => {
    if (!open) {
      foldedAt.current = performance.now();
      return;
    }
    // still on its way into its star, it turns round from where it is
    if (performance.now() - foldedAt.current < GLIDES_MS) return;
    if (place.current !== null) startAt(place.current, from);
  }, [open]);

  // Every key stops here, at the app's root: the desk's keymap and its hand on Space listen on the window. Escape folds
  // the chat unless what is open inside it took it. A key let go goes on, for the desk reads its modifiers from both.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    event.stopPropagation();
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onFold();
  };

  return (
    <div
      ref={place}
      className="vf-small-chat-shell"
      data-bar={bar ? "true" : undefined}
      style={{ "--vf-small-chat-seat": `${smallChatSeat(stars, spark, bar)}px` } as CSSProperties}
    >
      <section
        ref={ref}
        className="vf-small-chat-glass no-drag"
        aria-label={name === null ? undefined : `${name}'s chat`}
        data-open={open ? "true" : undefined}
        inert={!open || under}
        // The keys the desk hears on the window before anything here can stop them, ⌘C for Make a card, it leaves alone
        // where the keyboard is claimed. A press on the chat's words has to put the keyboard inside the claim, so the
        // glass takes the focus from a press, and Tab passes it by.
        {...{ [KEYBOARD_CLAIM_ATTR]: CLAIM_OWNS_ESCAPE }}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="vf-small-chat-body">{children}</div>
      </section>
    </div>
  );
}
