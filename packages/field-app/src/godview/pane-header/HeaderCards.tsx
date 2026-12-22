import {
  ChromeBoundary,
  GHOSTTEA_PANE_SELECTOR,
  type PaneFrameClock,
} from "@vibefield/puppeteer-views";
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { FileViewMount } from "../../history/room-chunk";
import type { ChromeRun } from "../monitor/chrome-facts";
import { ContextCard } from "./ContextCard";
import { boxIn, type CardSide, cardPlace, cardRoom } from "./card-place";
import { HeaderBubble, RestProvider, useBubble } from "./HeaderBubble";
import type { HeaderWays } from "./HeaderWay";
import {
  type HeaderCard,
  profileOf,
  useHeaderRun,
  useHeaderWord,
  usePaneHeader,
} from "./header-store";
import { ModelCard } from "./ModelCard";
import { SpendCard } from "./SpendCard";
import "./pane-header.css";

// THE CARD A HEADER'S BUTTON OPENS (DESIGN.md §8 "The pane header's cards"): one at a time, over the deck's terminals and
// outside the deck's own element, so no observer of the panes hears it draw. While it stands the keyboard is the card's.

interface CardKind {
  readonly name: string;
  /** how tall it is once its answer is in, which its side is chosen by: it opens before that */
  readonly filled: number;
  /** what of a run's row it reads: it draws again when that changes */
  reads(run: ChromeRun): unknown;
  draw(run: ChromeRun, ways: HeaderWays, clock: PaneFrameClock | undefined): ReactElement;
}
const CARDS: Readonly<Record<HeaderCard, CardKind>> = {
  model: {
    name: "Model and effort",
    filled: 440,
    reads: (run) => [run.runtimeRunId, run.model, run.effort, run.local?.modelSwitch],
    draw: (run) => <ModelCard run={run} />,
  },
  context: {
    name: "Context",
    filled: 300,
    reads: (run) => [
      run.runtimeRunId,
      run.context,
      run.local?.mirror?.contextSource,
      run.local?.nativeSessionId,
      profileOf(run),
    ],
    draw: (run, ways) => <ContextCard run={run} ways={ways} />,
  },
  spend: {
    name: "Time and cost",
    filled: 300,
    reads: (run) => [
      run.runtimeRunId,
      run.monitorRow?.cost,
      run.monitorRow?.tokens?.total,
      run.local?.nativeSessionId,
    ],
    draw: (run, ways, clock) => <SpendCard run={run} clock={clock} ways={ways} />,
  },
};

export function HeaderCards({
  deckRef,
  panes,
  colors,
  zoomedPaneId,
  active,
  ways,
  clocks,
}: {
  /** the element the panes stand in; this layer has its box */
  deckRef: RefObject<HTMLElement | null>;
  panes: readonly { readonly id: string; readonly session: { readonly id: string } }[];
  colors: ReadonlyMap<string, string>;
  zoomedPaneId: string | null;
  active: boolean;
  /** where a card may lead */
  ways: HeaderWays;
  /** how long each session has run, by its id: the headers' own clocks */
  clocks: ReadonlyMap<string, PaneFrameClock>;
}): ReactElement {
  const header = usePaneHeader();
  const asked = useHeaderWord(header.open);
  const layer = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);
  const held = useRef<HTMLElement | null>(null);
  const [place, setPlace] = useState<{ side: CardSide; style: object }>();
  const { said, rest, moved, hush } = useBubble();

  // it goes with its pane, and when the deck does
  const open =
    active && panes.some((pane) => pane.id === asked?.paneId && pane.session.id === asked.sessionId)
      ? asked
      : null;
  useEffect(() => {
    if (open === null) header.close();
  }, [open, header]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a zoom, in or out, closes it
  useEffect(() => header.close, [zoomedPaneId, header]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: what a row said goes with the rows it stood among
  useEffect(() => hush, [open, hush]);

  const paneId = open?.paneId;
  const kind = open?.card;
  // The keyboard moves in, and goes back to what held it. In the effect's body and never in its cleanup: React hears no
  // focus event while it changes the page, and the terminal reads its own through React.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a swap moves the keyboard to the card's new contents
  useLayoutEffect(() => {
    const now = document.activeElement;
    const nowhere = now === null || now === document.body;
    if (card.current === null) {
      if (nowhere) held.current?.focus({ preventScroll: true });
      held.current = null;
      return;
    }
    if (!nowhere && !card.current.contains(now)) held.current = now as HTMLElement;
    card.current.focus({ preventScroll: true });
  }, [paneId, kind]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the pane's element may be a new one when the panes change
  useLayoutEffect(() => {
    const box = layer.current;
    const shown = contents.current;
    const pane = [
      ...(deckRef.current?.querySelectorAll<HTMLElement>(GHOSTTEA_PANE_SELECTOR) ?? []),
    ].find((element) => element.dataset.paneId === paneId);
    if (box === null || shown === null || pane === undefined || kind === undefined) return;
    const stand = (): void => {
      const deck = { width: box.offsetWidth, height: box.offsetHeight };
      const from = boxIn(box, pane);
      const button = pane.querySelector(`[data-header-card="${kind}"]`);
      const by = button === null ? undefined : boxIn(box, button);
      // by what it will hold, never by what it holds: its side must not change because it grew
      const { side, most } = cardRoom(deck.height, from.top, CARDS[kind].filled);
      const height = Math.min(shown.offsetHeight, most);
      const { left, top } = cardPlace(
        deck,
        from.top,
        // a button a narrow pane has dropped has no box
        (by?.width ? by : from).left,
        { width: shown.offsetWidth, height },
        side,
      );
      const next = { side, style: { left, top, height, "--most": `${most}px` } };
      setPlace((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    stand();
    const observer = new ResizeObserver(stand);
    for (const element of [
      box,
      shown,
      pane,
      ...pane.querySelectorAll(".vf-header-buttons, .vf-header-buttons > *"),
    ]) {
      observer.observe(element);
    }
    return () => observer.disconnect();
  }, [paneId, kind, panes, deckRef]);

  // under an open file the card hears nothing: the keyboard is the viewer's, and a press beside it closes the viewer alone
  const hears = open !== null && open.file === undefined;
  useEffect(() => {
    if (!hears) return;
    const within = (event: Event): boolean =>
      event.target instanceof Node && layer.current?.contains(event.target) === true;
    // before anything else hears it: under a card is a terminal, where Escape stops the agent
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "Escape" || !(within(event) || event.target === document.body)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      header.back();
    };
    // a press outside closes it, and so does the keyboard landing in a terminal; a header's button swaps or closes itself
    const onOutside = (event: Event): void => {
      if (within(event)) return;
      if (event.target instanceof Element && event.target.closest("[data-header-card]")) return;
      header.close();
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("focusin", onOutside);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onOutside, true);
      document.removeEventListener("focusin", onOutside);
    };
  }, [hears, header]);

  return (
    <div ref={layer} className="vf-header-cards">
      {open !== null && (
        <Fragment key={open.paneId}>
          <div
            className="vf-header-was"
            aria-hidden="true"
            style={place?.style}
            onMouseDown={(press) => press.preventDefault()}
          />
          <div
            ref={card}
            className="vf-header-card"
            role="dialog"
            aria-label={CARDS[open.card].name}
            tabIndex={-1}
            data-side={place?.side}
            style={{ ...place?.style, "--pane-color": colors.get(open.paneId) } as CSSProperties}
            // the second press of a double-click asks nothing: what it lands on may have come there with the first
            onClickCapture={(press) => press.detail > 1 && press.stopPropagation()}
            onKeyDown={walk}
            onScrollCapture={moved}
          >
            <div key={open.card} ref={contents} className="vf-header-contents">
              <ChromeBoundary name={CARDS[open.card].name} retryKey={open}>
                <RestProvider value={rest}>
                  <Contents
                    of={CARDS[open.card]}
                    sessionId={open.sessionId}
                    ways={ways}
                    clock={clocks.get(open.sessionId)}
                  />
                </RestProvider>
              </ChromeBoundary>
            </div>
          </div>
        </Fragment>
      )}
      <HeaderBubble said={said} rest={rest} layer={layer} />
      {open?.file && (
        <FileViewMount
          path={open.file}
          source={header.port.files}
          tint={colors.get(open.paneId) ?? null}
          onClose={header.closeFile}
        />
      )}
    </div>
  );
}

function Contents({
  of,
  sessionId,
  ways,
  clock,
}: {
  of: CardKind;
  sessionId: string;
  ways: HeaderWays;
  clock: PaneFrameClock | undefined;
}): ReactElement | null {
  const run = useHeaderRun(sessionId, of.reads);
  return run === undefined ? null : of.draw(run, ways, clock);
}

/** The arrows walk the card's rows, and Tab stays inside it. */
function walk(event: KeyboardEvent<HTMLElement>): void {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  const all = (what: string): HTMLElement[] => [
    ...event.currentTarget.querySelectorAll<HTMLElement>(what),
  ];
  const focused = document.activeElement as HTMLElement;
  if (event.key === "Tab") {
    const stops = all("button:not(:disabled, [tabindex='-1']), [tabindex='0']");
    const side = event.shiftKey
      ? Node.DOCUMENT_POSITION_PRECEDING
      : Node.DOCUMENT_POSITION_FOLLOWING;
    // another stop that way, and the browser goes to it
    if (stops.some((stop) => focused.compareDocumentPosition(stop) & side)) return;
    event.preventDefault();
    (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
    return;
  }
  const way = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (way !== undefined && readsOn(event.currentTarget, way)) {
    event.preventDefault();
    return;
  }
  const rows = all("[data-header-row]:not(:disabled)");
  const at = rows.indexOf(focused);
  const next = {
    ArrowDown: Math.min(at + 1, rows.length - 1),
    ArrowUp: at < 0 ? rows.length - 1 : Math.max(at - 1, 0),
    Home: 0,
    End: rows.length - 1,
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  rows[next]?.focus();
}

/** What a row holds may be longer than its place: the arrows read it to its end before they go on to the next row. */
function readsOn(card: HTMLElement, way: number): boolean {
  const list = card.parentElement?.querySelector(".vf-header-held");
  if (!list) return false;
  const from = list.scrollTop;
  const end = list.scrollHeight - list.clientHeight;
  // less than all that stands, so that the line in the fade is read whole
  const to = Math.max(0, Math.min(from + way * list.clientHeight * 0.8, end));
  list.scrollTop = to;
  return Math.abs(to - from) > 1;
}
