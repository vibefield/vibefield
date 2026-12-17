import { type PaneFrameAgent, paneBadgeName } from "@vibefield/puppeteer-views";
import type { CardStock } from "../../frame/cards/card-maker";
import type { AgentSession, CardOrigin, TerminalSession } from "../../frame/cards/cards-model";
import { linePaneName } from "../line-panes";
import { type HeldModelRow, monitorRowOf } from "../monitor/model-board";

// WHAT A PANE'S CARD SAYS (CF, 2026-12-16; DESIGN.md §8 "Make a card, in Godview and in Chat", "A card"): Make a card on a
// Godview pane deals the session the pane shows. A pane that shows an agent deals the agent's card, always with its run:
// this desktop's from the deck's facts, another desktop's from the window's model board (its row whose terminal is the
// pane's session, on that desktop). The card is named as the line names the pane. Any other pane deals its terminal's,
// from the session: its folder by the badge's own rule, the desktop it runs on and its program's name. A card says what
// a session is and never what it is doing: no status, no context share, no running time. Another desktop's pane deals its
// card too; an ended one deals none (2026-12-17: a card goes with its thing). PURE.

/** The agent a pane shows, as its card names it: its run, always, and what it is. */
export interface PaneCardAgent {
  readonly run: string;
  /** its run stands; ended, the pane makes no card (CF, 2026-12-17) */
  readonly alive: boolean;
  /** the catalog's agent id (its mark) */
  readonly providerId?: string | undefined;
  readonly title?: string | undefined;
  /** its project's name, what the line calls the pane by */
  readonly project?: string | undefined;
  readonly cwd?: string | undefined;
  readonly model?: string | undefined;
  readonly effort?: string | undefined;
}

/** What the deck knows of a pane's session at the press. */
export interface PaneCardFacts {
  /** the floor session the pane shows, with its folder as it reports it */
  readonly session: { readonly id: string; readonly cwd?: string | null | undefined };
  /** the folder the deck remembers for a session that reports none yet */
  readonly fallbackCwd?: string | undefined;
  /** the agent the session runs, when it is known to run one */
  readonly agent?: PaneCardAgent | undefined;
  /** the program the session runs, as the floor names it ("/bin/zsh") */
  readonly executable?: string | undefined;
  /** the desktop it runs on, by its name */
  readonly desktop?: string | undefined;
  /** another desktop's, by its id; absent: this one's */
  readonly device?: string | undefined;
}

/** This desktop's agent in a pane: the deck's facts of it, and the run they are of. PURE. */
export function localPaneAgent(agent: PaneFrameAgent, run: string): PaneCardAgent {
  return {
    run,
    alive: agent.alive,
    providerId: agent.providerId,
    title: agent.title,
    project: agent.project,
    cwd: agent.cwd,
    model: agent.model,
    effort: agent.effort?.value,
  };
}

/** Another desktop's agent in a pane, from the window's model board: the row on `device` whose terminal is the pane's
 * session. Undefined when the board holds none there — a bare terminal, a run its owner has not assembled, a board not
 * answered yet — and the pane deals its terminal's card. PURE. */
export function remotePaneAgent(
  rows: readonly HeldModelRow[],
  device: string,
  sessionId: string,
): PaneCardAgent | undefined {
  for (const { device: owner, board } of rows) {
    const wire = monitorRowOf(board);
    if (owner !== device || wire?.kind !== "agent") continue;
    if (board.terminal?.runtimeSessionId !== sessionId) continue;
    return {
      run: board.runtimeRunId,
      alive: wire.alive,
      providerId: wire.provider?.id,
      title: wire.title,
      // a folder's name, never a path (EL7 B1); empty for none
      project: wire.project.name === "" ? undefined : wire.project.name,
      model: wire.model,
      effort: wire.effort?.value,
    };
  }
  return undefined;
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

/** A word the card keeps, or nothing for a blank one. */
const said = (word: string | undefined): string | undefined => {
  const trimmed = word?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
};

/** The session a pane's card names: the agent's it runs, else its terminal's. PURE. */
export function paneCardSession(facts: PaneCardFacts): AgentSession | TerminalSession {
  const { session, agent } = facts;
  const where = facts.device === undefined ? {} : { device: facts.device };
  if (agent !== undefined) {
    const providerId = said(agent.providerId);
    const title = said(agent.title);
    const project = said(agent.project);
    const model = said(agent.model);
    const effort = said(agent.effort);
    return {
      who: "agent",
      handle: linePaneName(session, agent, facts.fallbackCwd),
      run: agent.run,
      terminal: session.id,
      ...where,
      ...(providerId === undefined ? {} : { agent: providerId }),
      ...(title === undefined ? {} : { title }),
      ...(project === undefined ? {} : { project }),
      ...(model === undefined ? {} : { model }),
      ...(effort === undefined ? {} : { effort }),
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
    ...where,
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
