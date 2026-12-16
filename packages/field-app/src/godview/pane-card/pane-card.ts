import { type PaneFrameAgent, paneBadgeName } from "@vibefield/puppeteer-views";
import type { CardStock } from "../../frame/cards/card-maker";
import type { AgentSession, CardOrigin, TerminalSession } from "../../frame/cards/cards-model";
import { linePaneName } from "../line-panes";

// WHAT A PANE'S CARD SAYS (CF, 2026-12-16; DESIGN.md §8 "Make a card, in Godview and in Chat", "A card"): Make a card on a
// Godview pane deals the session the pane shows. A pane whose session is an agent's deals the agent's card, from the
// deck's facts of it and the name the line calls the pane by; any other pane deals its terminal's, from the session: its
// folder by the badge's own rule, the desktop it runs on and its program's name. A card says what a session is and never
// what it is doing: no status, no context share, no running time. An ended pane and another desktop's deal theirs too.
// PURE.

/** What the deck knows of a pane's session at the press. */
export interface PaneCardFacts {
  /** the floor session the pane shows, with its folder as it reports it */
  readonly session: { readonly id: string; readonly cwd?: string | null | undefined };
  /** the folder the deck remembers for a session that reports none yet */
  readonly fallbackCwd?: string | undefined;
  /** the deck's facts of the agent the session runs, when it runs one */
  readonly agent?: PaneFrameAgent | undefined;
  /** that agent's run, when it is this desktop's */
  readonly run?: string | undefined;
  /** the program the session runs, as the floor names it ("/bin/zsh") */
  readonly executable?: string | undefined;
  /** the desktop it runs on, by its name */
  readonly desktop?: string | undefined;
}

const FILM: CardStock = { name: "holo" };
const BLACK: CardStock = { name: "black" };

/** The card an agent's pane makes is printed on the film; a plain terminal's on black. */
export const paneCardStock = (agent: boolean): CardStock => (agent ? FILM : BLACK);

/** A program as a person calls it: its file's name, without Windows' `.exe`. PURE. */
export function programName(executable: string): string | undefined {
  const file = executable.trim().split(/[\\/]/u).pop() ?? "";
  const name = file.replace(/\.exe$/iu, "");
  return name === "" ? undefined : name;
}

/** The session a pane's card names: the agent's it runs, else its terminal's. PURE. */
export function paneCardSession(facts: PaneCardFacts): AgentSession | TerminalSession {
  const { session, agent } = facts;
  if (agent !== undefined) {
    const title = agent.title?.trim();
    const effort = agent.effort?.value;
    return {
      who: "agent",
      handle: linePaneName(session, agent, facts.fallbackCwd),
      terminal: session.id,
      agent: agent.providerId,
      ...(facts.run === undefined ? {} : { run: facts.run }),
      ...(title === undefined || title === "" ? {} : { title }),
      ...(agent.project === undefined ? {} : { project: agent.project }),
      ...(agent.model === undefined ? {} : { model: agent.model }),
      ...(effort === undefined || effort === "" ? {} : { effort }),
    };
  }
  const shell = facts.executable === undefined ? undefined : programName(facts.executable);
  return {
    who: "terminal",
    terminal: session.id,
    folder: paneBadgeName(
      { id: session.id, exited: false, cwd: session.cwd },
      undefined,
      facts.fallbackCwd,
    ),
    ...(facts.desktop === undefined || facts.desktop === "" ? {} : { desktop: facts.desktop }),
    ...(shell === undefined ? {} : { shell }),
  };
}

/** Where a pane's card says it came from: Godview, and the pane as the line names it ("Godview · claude·2 · just now"). */
export function paneCardOrigin(session: AgentSession | TerminalSession): CardOrigin {
  return {
    view: "godview",
    place: session.who === "agent" ? session.handle : session.folder,
    how: "copy",
  };
}
