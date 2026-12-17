import { keepTerminalFocus, type PaneFrameAgent } from "@vibefield/puppeteer-views";
import {
  type ReactElement,
  type ReactPortal,
  useCallback,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import type { CardStock } from "../../frame/cards/card-maker";
import { dealSession } from "../../frame/cards/cards-sources";
import { MAKE_WORDS } from "../../frame/cards/cards-words";
import { dealFromElement } from "../../frame/cards/copy-door";
import { PaperCard } from "../../frame/cards/PaperCard";
import { useDeckAgentFacts, useMonitorFeed } from "../monitor/GodviewAgentsProvider";
import {
  localPaneAgent,
  type PaneCardAgent,
  type PaneCardFacts,
  paneCardOrigin,
  paneCardSession,
  paneCardStock,
  remotePaneAgent,
} from "./pane-card";
import "./pane-card.css";

// MAKE A CARD ON A PANE (CF, 2026-12-16; JC-D6 (a), JC-D7 (a); DESIGN.md §8 "Make a card, in Godview and in Chat"): in the
// pane's band, the paper card alone, bare, at 0.82 of its size, in the stock of the card it makes, before the band's
// verbs. The band is the views package's own markup, so the button stands INSIDE its verbs' row (`.vf-pane-verbs`),
// first in it: it is shown when they are — under the pointer, with the pane's keyboard, while a stop or a pause is in
// flight — and keeps their gap from them at every width and on a narrow pane, with nothing of the package patched. A press
// takes no keyboard from the terminal and does not choose the pane (`keepTerminalFocus`), and deals the session's card
// from the pane's own box.

/** The band's verbs' row, the views package's own (`styles/deck-frame.css`). */
const VERBS = ".vf-pane-verbs";

export interface PaneMakeCardViewProps {
  /** what the card it makes is printed on */
  readonly stock: CardStock;
  readonly onMake: () => void;
}

/** The button, controller-free: the paper card bare, named "Make a card". */
export function PaneMakeCardView({ stock, onMake }: PaneMakeCardViewProps): ReactElement {
  return (
    <button
      type="button"
      className="vf-pane-card"
      title={MAKE_WORDS.make}
      aria-label={MAKE_WORDS.make}
      onPointerDown={keepTerminalFocus}
      onClick={onMake}
    >
      <PaperCard stock={stock} size="band" />
    </button>
  );
}

export interface PaneMakeCardProps {
  /** ghosttea's pane element: where its band's verbs are */
  readonly pane: HTMLElement;
  /** the pane's session is an agent's: its card is the agent's */
  readonly agent: boolean;
  readonly onMake: () => void;
}

/** Portalled into the band's verbs once the frame has drawn them, and found again whenever the frame is
 * drawn again (a frame tried again after a fault is a new row). */
export function PaneMakeCard({ pane, agent, onMake }: PaneMakeCardProps): ReactPortal | null {
  const [verbs, setVerbs] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const row = pane.querySelector<HTMLElement>(VERBS);
    setVerbs((held) => (held === row ? held : row));
  });
  return verbs === null
    ? null
    : createPortal(<PaneMakeCardView stock={paneCardStock(agent)} onMake={onMake} />, verbs);
}

/** Deal the card of the session a pane shows, from the pane's own box. */
export function dealPaneCard(pane: HTMLElement, facts: PaneCardFacts): void {
  const session = paneCardSession(facts);
  dealSession(session, paneCardOrigin(session), dealFromElement(pane));
}

export interface PaneCardProps {
  readonly pane: HTMLElement;
  /** the session the pane shows, as the frame is handed it; one that has ended makes no card (CF, 2026-12-17) */
  readonly session: PaneCardFacts["session"] & { readonly exited: boolean };
  /** the deck's facts of the agent it runs, as the frame is handed them: this desktop's runs alone */
  readonly agent: PaneFrameAgent | undefined;
  readonly fallbackCwd: string | undefined;
  /** the desktop a pane from another desktop shows its session from, by its id; absent for this desktop's */
  readonly device: string | undefined;
  /** what only the deck holds, read at the press: the program the session runs, the desktop it runs on */
  readonly more: () => Pick<PaneCardFacts, "executable" | "desktop">;
}

/** The deck's: a pane's Make a card. This desktop's agent is the deck's facts and the run they are of; another desktop's
 * is its row on the window's model board, read through the window's one subscription (PF6) and never drawn on the
 * band; anything else is a terminal. The button wears the stock of the card a press would deal, and the press reads the
 * session again then. */
export function PaneCard({
  pane,
  session,
  agent,
  fallbackCwd,
  device,
  more,
}: PaneCardProps): ReactElement | null {
  const { runs } = useDeckAgentFacts();
  const feed = useMonitorFeed();
  const run = runs.get(session.id);
  const agentShown = useCallback(
    (): PaneCardAgent | undefined =>
      agent !== undefined && run !== undefined
        ? localPaneAgent(agent, run)
        : device === undefined || feed === null
          ? undefined
          : remotePaneAgent(feed.heldRows(), device, session.id),
    [agent, run, device, feed, session.id],
  );
  // a remote pane hears the board's rows and its desktops move; the button reads only what the pane shows, so it draws
  // again only when that does
  const listen = useCallback(
    (moved: () => void): (() => void) => {
      if (device === undefined || feed === null) return () => undefined;
      const offRows = feed.replica.subscribe(moved);
      const offDesktops = feed.subscribe(moved);
      return () => {
        offRows();
        offDesktops();
      };
    },
    [device, feed],
  );
  const shows = useSyncExternalStore(listen, () => {
    const shown = agentShown();
    if (shown === undefined) return session.exited ? "ended" : "terminal";
    return shown.alive && !session.exited ? "agent" : "ended";
  });
  const make = (): void =>
    dealPaneCard(pane, { session, agent: agentShown(), fallbackCwd, device, ...more() });
  // ended, there is nothing for a card to point at
  if (shows === "ended") return null;
  return <PaneMakeCard pane={pane} agent={shows === "agent"} onMake={make} />;
}
