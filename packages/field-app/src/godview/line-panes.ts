import type { PaneFrameAgent } from "@vibefield/puppeteer-views";
import type { LinePane, NewTerminalOutcome } from "../frame/line-door";
import { pasteIntoInput } from "../terminal/paste-road";
import { folderName } from "./monitor/folder-name";
import type { LocalMountOutcome, SupersededSelection } from "./monitor/remote-door";

// The deck's half of what Godview lends the line (One Frame FR-2,
// `frame/line-door.ts`): its panes named as the swarm names their bodies, its
// new terminal's outcome in the line's words, and the paste a card played from
// the hand goes in by (HN-4). Pure where it can be, so the line's rows are
// tested without a deck.

interface DeckPane {
  readonly id: string;
  readonly session: { readonly id: string; readonly cwd?: string | null };
}

/** The panes the deck shows, as the line names them (its note, and a card
 * carried over one): an agent's pane by the project its badge names (the
 * swarm's name for the body), a shell's by its folder; what runs there; the
 * agent's state; which is active; and the pane's own id, which a card played
 * onto it is pasted into (HN-4). */
export function linePanesOf(
  panes: readonly DeckPane[],
  agents: ReadonlyMap<string, PaneFrameAgent>,
  activePaneId: string | undefined,
  rememberedCwd: (sessionId: string) => string | undefined = () => undefined,
  runs: ReadonlyMap<string, string> = new Map(),
): LinePane[] {
  return panes.map((pane) => {
    const agent = agents.get(pane.session.id);
    return {
      paneId: pane.id,
      sessionId: pane.session.id,
      name: linePaneName(pane.session, agent, rememberedCwd(pane.session.id)),
      runs: agent?.providerLabel ?? "shell",
      ...(agent === undefined ? {} : { agent: agent.providerId }),
      ...(runs.has(pane.session.id) ? { run: runs.get(pane.session.id) as string } : {}),
      state: agent === undefined ? null : agent.status,
      active: pane.id === activePaneId,
    };
  });
}

/** A pane's name as the line says it: an agent's by the project its badge names, a shell's by its folder — the session's
 * own, else the folder the deck remembers for it. A card made on the pane is called by it too (CF, 2026-12-16). PURE. */
export function linePaneName(
  session: { readonly cwd?: string | null | undefined },
  agent: Pick<PaneFrameAgent, "project" | "cwd"> | undefined,
  rememberedCwd: string | undefined,
): string {
  return agent?.project ?? folderName(agent?.cwd ?? session.cwd ?? rememberedCwd, "terminal");
}

/** The door's outcome in the line's terms — how the deck's rule placed it
 * (GV-D4), when the door says; its refusal in the swarm's own sentence for a
 * deck with no pane to place by (useMonitorAgents' createAt). */
export function newTerminalOutcome(
  outcome: LocalMountOutcome | SupersededSelection,
): NewTerminalOutcome {
  if (outcome.state === "mounted")
    return {
      state: "opened",
      ...(outcome.placement !== undefined ? { placement: outcome.placement } : {}),
    };
  if (outcome.state === "failed") return { state: "refused", reason: outcome.reason };
  if (outcome.state === "superseded")
    return { state: "refused", reason: "another pane or session was selected" };
  return { state: "refused", reason: "no pane to open it in — open a terminal in Godview first" };
}

/** Paste `text` into a deck pane's input — the road ⌘V takes (`terminal/paste-road.ts`), into
 * the pane `paneId` names. True when the pane's handler claimed the event — which says a pane is
 * there to hear it, NOT that the paste was sent: the deck's door asks the runtime that first
 * (`GodviewDeck`'s `pasteInto`) and hands nothing over while the session's input is closed. */
export function pasteIntoPane(root: ParentNode, paneId: string, text: string): boolean {
  const id =
    typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(paneId) : paneId;
  const input = root.querySelector<HTMLTextAreaElement>(`[data-pane-id="${id}"] textarea`);
  return input === null ? false : pasteIntoInput(input, text);
}
