import {
  ChromeBoundary,
  GHOSTTEA_PANE_SELECTOR,
  type PaneFrameClock,
} from "@vibefield/puppeteer-views";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ChromeRun } from "../monitor/chrome-facts";
import { ContextCard } from "./ContextCard";
import { boxIn, type CardSide, cardPlace, cardSide } from "./card-place";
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
  /** how tall it is once its answer is in: it opens before that, and its side is chosen once */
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
  const side = useRef<{ of: string; is: CardSide }>(undefined);
  const [place, setPlace] = useState<{ left: number; top: number; height: number }>();
  const { said, rest, hush } = useBubble();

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
    if (box === null || shown === null || pane === undefined || kind === undefined) {
      side.current = undefined;
      return;
    }
    const stand = (): void => {
      const deck = { width: box.offsetWidth, height: box.offsetHeight };
      const from = boxIn(box, pane);
      const button = pane.querySelector(`[data-header-card="${kind}"]`);
      const by = button === null ? undefined : boxIn(box, button);
      const height = shown.offsetHeight;
      // chosen as it opens, and again when the deck or its pane moves: never because the card grew
      const of = [paneId, kind, deck.height, Math.round(from.top)].join();
      if (side.current?.of !== of) {
        side.current = {
          of,
          is: cardSide(deck.height, from.top, Math.max(height, CARDS[kind].filled)),
        };
      }
      const next = cardPlace(
        deck,
        from.top,
        // a button a narrow pane has dropped has no box
        (by?.width ? by : from).left,
        { width: shown.offsetWidth, height },
        side.current.is,
      );
      setPlace((now) =>
        now?.left === next.left && now.top === next.top && now.height === height
          ? now
          : { ...next, height },
      );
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

  const stands = open !== null;
  useEffect(() => {
    if (!stands) return;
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
  }, [stands, header]);

  return (
    <div ref={layer} className="vf-header-cards">
      {open !== null && (
        <div
          key={open.paneId}
          ref={card}
          className="vf-header-card"
          role="dialog"
          aria-label={CARDS[open.card].name}
          tabIndex={-1}
          style={{ ...place, "--pane-color": colors.get(open.paneId) } as CSSProperties}
          onKeyDown={walk}
          onScrollCapture={hush}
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
      )}
      <HeaderBubble said={said} rest={rest} layer={layer} />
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
