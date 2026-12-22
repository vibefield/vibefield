import { ChromeBoundary, GHOSTTEA_PANE_SELECTOR } from "@vibefield/puppeteer-views";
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
import { type CardPlace, cardPlace } from "./card-place";
import { type HeaderCard, useHeaderWord, usePaneHeader } from "./header-store";
import "./pane-header.css";

// THE CARD A HEADER'S BUTTON OPENS (DESIGN.md §8 "The pane header's cards"): one at a time, over the deck's terminals and
// outside the deck's own element, so no observer of the panes hears it draw. While it stands the keyboard is the card's.

const NAMES: Record<HeaderCard, string> = {
  model: "Model and effort",
  context: "Context",
  spend: "Time and cost",
};

export function HeaderCards({
  deckRef,
  panes,
  colors,
  zoomedPaneId,
  active,
}: {
  /** the element the panes stand in; this layer has its box */
  deckRef: RefObject<HTMLElement | null>;
  panes: readonly { readonly id: string; readonly session: { readonly id: string } }[];
  colors: ReadonlyMap<string, string>;
  zoomedPaneId: string | null;
  active: boolean;
}): ReactElement {
  const header = usePaneHeader();
  const asked = useHeaderWord(header.open);
  const layer = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const held = useRef<HTMLElement | null>(null);
  const [place, setPlace] = useState<CardPlace>();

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
    const shown = card.current;
    const pane = [
      ...(deckRef.current?.querySelectorAll<HTMLElement>(GHOSTTEA_PANE_SELECTOR) ?? []),
    ].find((element) => element.dataset.paneId === paneId);
    if (box === null || shown === null || pane === undefined) return;
    const stand = (): void => {
      const deck = box.getBoundingClientRect();
      const button = pane.querySelector(`[data-header-card="${kind}"]`)?.getBoundingClientRect();
      // the stage may be scaled as it comes and goes; its own pixels are not
      const scale = box.offsetWidth / deck.width || 1;
      const from = pane.getBoundingClientRect();
      const next = cardPlace(
        { width: box.offsetWidth, height: box.offsetHeight },
        (from.top - deck.top) * scale,
        // a button a narrow pane has dropped has no box
        ((button?.width ? button : from).left - deck.left) * scale,
        { width: shown.offsetWidth, height: shown.offsetHeight },
      );
      setPlace((now) => (now?.left === next.left && now.top === next.top ? now : next));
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
          aria-label={NAMES[open.card]}
          tabIndex={-1}
          style={{ ...place, "--pane-color": colors.get(open.paneId) } as CSSProperties}
          onKeyDown={walk}
        >
          <ChromeBoundary name={NAMES[open.card]} retryKey={open}>
            {NAMES[open.card]}
          </ChromeBoundary>
        </div>
      )}
    </div>
  );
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
    const last = event.shiftKey ? stops[0] : stops.at(-1);
    if (stops.includes(focused) && focused !== last) return;
    if (!event.shiftKey && !stops.includes(focused)) return;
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
