import type { SparkId } from "@vibefield/contracts";
import { sparkStatusWord } from "@vibefield/design-kit/spark-face";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { SparkShown } from "../../chat/spark-shown";
import type { PeekStep } from "../PeekView";
import { SparkStarButton } from "../SparkStarButton";
import type { StarBox } from "../spark-chat-door";
import type { ViewKeys } from "../views";
import { pinKeyOf, SPARKS_ROW, sparksRowSeats, sparksRowWidth, sparkWorks } from "./row-model";
import "./sparks-row.css";

// THE SPARKS' ROW (SA-6, 2026-12-24; DESIGN.md §8 "The sparks' row"): the sparks a person keeps at hand, each its star,
// in one capsule of glass at the head's right end; in the terminals' title bar, the stars alone. Controller-free, so the
// catalog mounts this exact markup on fixtures: who stands in it, where it stands and what a press does are handed to it
// (`SparksAnywhere.tsx`). What the row does by itself is here: its one stop of Tab and its arrows, the one label that
// moves from star to star, and how a star comes in, moves over and goes.

/** A star of the row: its spark as every star wears it, and what the row adds. */
export interface SparksRowStar extends SparkShown {
  /** what Chat's list marks it with after its status (`lastingMarkOf`): said last in its name, never drawn */
  readonly lasting: string | null;
  /** which pin it is, counted from 0; null: it isn't pinned, and stands here while its chat is open */
  readonly pin: number | null;
  /** its chat is open over the view: it wears the ring */
  readonly open: boolean;
  /** where it was pressed, for one that joins as its chat opens: it comes in from there; null: it fades in */
  readonly from: StarBox | null;
}

export interface SparksRowViewProps {
  /** left to right */
  readonly stars: readonly SparksRowStar[];
  readonly keys: ViewKeys;
  /** Godview's terminals fill the window: the stars stand in their title bar (GV-D11) */
  readonly bar?: boolean;
  /** leaving that bar, with the package and search (`useFindStep`) */
  readonly step?: PeekStep | null;
  /** a press opens the star's chat over the view and a second folds it; false in Chat's own view, where it chooses the
   * thread */
  readonly opens?: boolean;
  readonly onOpen: (spark: SparkId, from: Element) => void;
  /** Escape, pressed in the row while a chat is open */
  readonly onFold: () => void;
  /** the star a catalog's plate holds the label under */
  readonly initialLabel?: SparkId;
}

/** A star as it is drawn: how far its right edge sits from the row's right end, and whether it is on its way out. */
interface DrawnStar {
  readonly star: SparksRowStar;
  readonly seat: number;
  readonly leaving: boolean;
}

interface DrawnRow {
  /** what it was drawn for */
  readonly stars: readonly SparksRowStar[];
  readonly bar: boolean;
  /** Every star drawn, in the order they came, which is the document's. One that changes its place, as a visitor does
   * when it is pinned, keeps its element where it is, so it glides there: moved in the document it would jump. One that
   * has left is drawn where it last sat until it has gone. */
  readonly drawn: readonly DrawnStar[];
  /** who stands in it changed last, not where it stands: what moved glides to its new place. Into the bar and out of it
   * the row changes its place at once. */
  readonly glides: boolean;
}

function drawnRow(
  stars: readonly SparksRowStar[],
  bar: boolean,
  before: Pick<DrawnRow, "drawn" | "bar"> | null,
): DrawnRow {
  const place = bar ? "bar" : "head";
  const seats = sparksRowSeats(
    stars.map(() => SPARKS_ROW[place].star),
    place,
  );
  const standing = new Map(
    stars.map((star, at) => [star.spark, { star, seat: seats[at] ?? 0, leaving: false }]),
  );
  const drawn = new Map<SparkId, DrawnStar>();
  for (const was of before?.drawn ?? []) {
    drawn.set(was.star.spark, standing.get(was.star.spark) ?? { ...was, leaving: true });
  }
  for (const [spark, star] of standing) drawn.set(spark, star);
  return { stars, bar, drawn: [...drawn.values()], glides: before?.bar === bar };
}

/** How long a star takes to go (`[data-leaving]` in the stylesheet). */
const LEAVES_MS = 260;
/** The label waits this long under the first star pointed at… */
const LABEL_AFTER_MS = 160;
/** …and leaves this long after the pointer. */
const LABEL_LEAVES_MS = 180;

/** Which star the row's one label stands under. It moves from one star to the next at once, and keeps the last one's
 * words while it fades. */
function useStarLabel(
  stars: readonly SparksRowStar[],
  initial: SparkId | null,
): {
  readonly spark: SparkId | null;
  readonly shown: boolean;
  /** stand under `spark`: for the pointer after a moment, for the keyboard at once */
  readonly under: (spark: SparkId, afterMs: number) => void;
  readonly hide: (afterMs: number) => void;
} {
  const [label, setLabel] = useState({ spark: initial, shown: initial !== null });
  // none under a star whose chat opens, whatever opened it, nor under one that goes
  if (label.shown && stars.find(({ spark }) => spark === label.spark)?.open !== false) {
    setLabel({ ...label, shown: false });
  }
  const due = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(due.current), []);
  const after = (ms: number, run: () => void): void => {
    window.clearTimeout(due.current);
    if (ms === 0) run();
    else due.current = window.setTimeout(run, ms);
  };
  return {
    ...label,
    under: (spark, afterMs) =>
      after(label.shown ? 0 : afterMs, () => setLabel({ spark, shown: true })),
    hide: (afterMs) =>
      after(afterMs, () => setLabel((now) => (now.shown ? { ...now, shown: false } : now))),
  };
}

/** Where a key moves the keyboard to, from the star at `at` in a row that ends at `last`; past an end, to the other. */
const MOVES: Readonly<Record<string, (at: number, last: number) => number>> = {
  ArrowLeft: (at, last) => (at <= 0 ? last : at - 1),
  ArrowRight: (at, last) => (at >= last ? 0 : at + 1),
  Home: () => 0,
  End: (_at, last) => last,
};

export function SparksRowView({
  stars,
  keys,
  bar = false,
  step = null,
  opens = true,
  onOpen,
  onFold,
  initialLabel,
}: SparksRowViewProps): ReactElement | null {
  const [held, setRow] = useState(() => drawnRow(stars, bar, null));
  let row = held;
  if (held.stars !== stars || held.bar !== bar) {
    row = drawnRow(stars, bar, held);
    setRow(row);
  }
  const { drawn, glides } = row;
  const place = bar ? "bar" : "head";
  const size = SPARKS_ROW[place].star;

  const rowRef = useRef<HTMLDivElement>(null);
  const ids = useId();
  const idOf = (spark: SparkId): string => `${ids}${spark}`;
  const label = useStarLabel(stars, initialLabel ?? null);
  const [pointed, setPointed] = useState<SparkId | null>(null);
  // a star that goes from under the pointer says nothing of its leaving
  if (pointed !== null && !stars.some(({ spark }) => spark === pointed)) setPointed(null);
  /** the star the keyboard was last on */
  const [stop, setStop] = useState<SparkId | null>(null);
  // the row's one stop of Tab: that star, else the one whose chat is open, else the first
  const tabbed =
    stars.find(({ spark }) => spark === stop) ?? stars.find(({ open }) => open) ?? stars[0];

  // the stars on their way out, named in one word, so it changes only as they do
  const leaving = drawn.flatMap((each) => (each.leaving ? [each.star.spark] : [])).join(" ");
  useLayoutEffect(() => {
    if (leaving === "") return;
    // the keyboard does not leave with the star it is on: it goes on to the row's stop, while a star stands. Asked of
    // the document, since nothing is `:focus` in a window that isn't in front, and a pin can be taken off in another
    const at = document.activeElement;
    if (at?.hasAttribute("data-leaving") && rowRef.current?.contains(at)) {
      rowRef.current.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
    }
    const gone = window.setTimeout(
      () => setRow((now) => ({ ...now, drawn: now.drawn.filter((each) => !each.leaving) })),
      LEAVES_MS,
    );
    return () => window.clearTimeout(gone);
  }, [leaving]);

  if (drawn.length === 0) return null;

  const press = (spark: SparkId, from: Element): void => {
    label.hide(0);
    onOpen(spark, from);
  };
  // The stars stop their keys at the app's root, so none of these is the desk's. Escape they let go on, and the desk
  // leaves it alone while a star has the keyboard: with a chat open it folds that chat, and nothing else hears it; with
  // none it is for whatever else the frame has open.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape") {
      if (!stars.some(({ open }) => open)) return;
      event.stopPropagation();
      onFold();
      return;
    }
    const move = MOVES[event.key];
    if (move === undefined || tabbed === undefined) return;
    event.preventDefault();
    const to = stars[move(stars.indexOf(tabbed), stars.length - 1)];
    if (to !== undefined) document.getElementById(idOf(to.spark))?.focus({ preventScroll: true });
  };

  // as wide as what stands in it; as the last star goes, as wide as it was
  const widths = (stars.length > 0 ? stars : drawn).map(() => size);
  const told = drawn.find(({ star }) => star.spark === label.spark);
  const toldKey =
    told === undefined || told.star.pin === null ? null : pinKeyOf(told.star.pin, keys);

  return (
    <div
      ref={rowRef}
      className={bar ? "vf-sparks-row" : "vf-sparks-row no-drag"}
      role="toolbar"
      aria-label="Pinned sparks"
      // read left to right, as they are seen: the document holds them in the order they came
      aria-owns={stars.map(({ spark }) => idOf(spark)).join(" ") || undefined}
      data-bar={bar ? "true" : undefined}
      data-step={step ?? undefined}
      data-glides={glides ? "true" : undefined}
      data-empty={stars.length === 0 ? "true" : undefined}
      style={{ width: sparksRowWidth(widths, place) }}
      onKeyDown={onKeyDown}
    >
      {drawn.map(({ star, seat, leaving }) => (
        <SparkStarButton
          key={star.spark}
          id={idOf(star.spark)}
          className="vf-sparks-star no-drag"
          spark={star.spark}
          name={star.name}
          seed={star.seed}
          status={star.status}
          lasting={star.lasting}
          size={size}
          titled={false}
          live={star.open || star.spark === pointed || sparkWorks(star.status)}
          inert={leaving}
          tabIndex={star === tabbed ? 0 : -1}
          aria-expanded={opens ? star.open : undefined}
          aria-keyshortcuts={star.pin === null ? undefined : pinKeyOf(star.pin, keys)?.shortcut}
          data-open={star.open && !leaving ? "true" : undefined}
          data-leaving={leaving ? "true" : undefined}
          data-flies={star.from === null ? undefined : "true"}
          style={{ right: seat, ...(star.from === null ? {} : flightOf(star.from, seat, size)) }}
          onOpen={press}
          onPointerEnter={() => {
            setPointed(star.spark);
            if (!star.open) label.under(star.spark, LABEL_AFTER_MS);
          }}
          onPointerLeave={() => {
            setPointed(null);
            label.hide(LABEL_LEAVES_MS);
          }}
          onFocus={(event) => {
            setStop(star.spark);
            if (!star.open && event.currentTarget.matches(":focus-visible")) {
              label.under(star.spark, 0);
            }
          }}
          onBlur={() => label.hide(LABEL_LEAVES_MS)}
        />
      ))}
      {/* the star's name says all of it to a screen reader */}
      <div
        className="vf-sparks-label"
        aria-hidden="true"
        data-shown={label.shown ? "true" : undefined}
        style={
          told === undefined
            ? undefined
            : ({ "--vf-sparks-at": `${told.seat + size / 2}px` } as CSSProperties)
        }
      >
        {told === undefined ? null : (
          <>
            <b>{told.star.name}</b>
            <span data-needs={told.star.needsYou ? "true" : undefined}>
              {sparkStatusWord(told.star.status)}
            </span>
            {toldKey === null ? null : <kbd>{toldKey.label}</kbd>}
          </>
        )}
      </div>
    </div>
  );
}

/** What the stylesheet needs to start a star that joins from where it was pressed: that star's middle, in the window,
 * and its size as a share of this one's; and this one's own middle, from the row's right end. */
function flightOf(from: StarBox, seat: number, size: number): CSSProperties {
  return {
    "--vf-sparks-from-x": `${from.x + from.width / 2}px`,
    "--vf-sparks-from-y": `${from.y + from.height / 2}px`,
    "--vf-sparks-from-scale": from.width / size,
    "--vf-sparks-at": `${seat + size / 2}px`,
  } as CSSProperties;
}
