import { keepTerminalFocus, type PaneFrameAgent } from "@vibefield/puppeteer-views";
import { type ReactElement, type ReactPortal, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { CardStock } from "../../frame/cards/card-maker";
import type { AgentSession, TerminalSession } from "../../frame/cards/cards-model";
import { dealSession } from "../../frame/cards/cards-sources";
import { MAKE_WORDS } from "../../frame/cards/cards-words";
import { PaperCard } from "../../frame/cards/PaperCard";
import { useDeckAgentFacts } from "../monitor/GodviewAgentsProvider";
import { type PaneCardFacts, paneCardOrigin, paneCardSession, paneCardStock } from "./pane-card";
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
  /** ghosttea's pane element: its band's verbs, and the box the card leaves from */
  readonly pane: HTMLElement;
  /** the pane's session is an agent's: its card is the agent's */
  readonly agent: boolean;
  /** the session the card names, read at the press */
  readonly sessionAt: () => AgentSession | TerminalSession;
}

/** The controller: portalled into the band's verbs once the frame has drawn them, and found again whenever the frame is
 * drawn again (a frame tried again after a fault is a new row). */
export function PaneMakeCard({ pane, agent, sessionAt }: PaneMakeCardProps): ReactPortal | null {
  const [verbs, setVerbs] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const row = pane.querySelector<HTMLElement>(VERBS);
    setVerbs((held) => (held === row ? held : row));
  });
  if (verbs === null) return null;
  const make = (): void => {
    const session = sessionAt();
    const box = pane.getBoundingClientRect();
    dealSession(session, paneCardOrigin(session), {
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
    });
  };
  return createPortal(<PaneMakeCardView stock={paneCardStock(agent)} onMake={make} />, verbs);
}

export interface PaneCardProps {
  readonly pane: HTMLElement;
  /** the session the pane shows, as the frame is handed it */
  readonly session: PaneCardFacts["session"];
  /** the deck's facts of the agent it runs, as the frame is handed them */
  readonly agent: PaneFrameAgent | undefined;
  readonly fallbackCwd: string | undefined;
  /** what only the deck holds, read at the press: the program the session runs, the desktop it runs on */
  readonly more: () => Pick<PaneCardFacts, "executable" | "desktop">;
}

/** The deck's: a pane's Make a card, its agent's run from the deck's facts and the rest from the deck at the press. */
export function PaneCard({ pane, session, agent, fallbackCwd, more }: PaneCardProps): ReactElement {
  const { runs } = useDeckAgentFacts();
  const sessionAt = (): AgentSession | TerminalSession =>
    paneCardSession({ session, agent, fallbackCwd, run: runs.get(session.id), ...more() });
  return <PaneMakeCard pane={pane} agent={agent !== undefined} sessionAt={sessionAt} />;
}
