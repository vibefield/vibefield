import { COPY_DOOR_WORDS } from "../frame/cards/cards-words";
import { copyWords } from "../frame/cards/copy-door";
import { sayOnLine } from "../frame/line-door";
import { getActiveView } from "../frame/view-state";
import { getHost } from "../host";
import { terminalBootstrapHome } from "../terminal/pool";
import {
  type HistoryDoorClient,
  type HistoryPorts,
  type HistoryPortsOptions,
  historyPortsOver,
} from "./doors";

// ONE SET OF HISTORY'S PORTS PER WINDOW (PJ-4; lane room's finding 1). The
// room's ports used to be History's own; since the Peek draws the room's
// reader (PK3) beside History's room, both read the SAME ports — one catalog
// (one meta feed, `catalogPortOver`'s sharing), one session port (one lease per
// session, one grant), one asset source. Held per fieldd client: a new client
// (a test's, a window's reconnect to another daemon) lets go of the old ports.
// A module store, as `open-at.ts` is: History sits in the cover and the Peek in
// the frame, and neither owns the other.

let held: { client: HistoryDoorClient; ports: HistoryPorts } | null = null;

/** The window's History ports over `client`, made once (`options` is read
 * only when they are made). */
export function windowHistoryPorts(
  client: HistoryDoorClient,
  options: () => HistoryPortsOptions,
): HistoryPorts {
  if (held !== null && held.client === client) return held.ports;
  held?.ports.dispose();
  held = { client, ports: historyPortsOver(client, options()) };
  return held.ports;
}

/** HN-5 — a copy History's room makes (through its workspace port: a file's path, from its
 * room or the Peek's reader of it; HD-4, through its host port: a message, a code block, an
 * anchor, a commit's id, a worktree's name) is a copy like any other: on the system clipboard through
 * the one copy door, then a text card in the hand (DESIGN.md §8 "The hand"). No button's box
 * reaches the port, so the card rises into its place, and it says History, where it came
 * from. The room keeps its own receipts ("Path copied"); a refusal rejects with Copy's whole
 * sentence, which the room says as the file action's receipt (DESIGN.md §8 "Make a card"). */
export async function copyFromHistory(text: string): Promise<void> {
  const copied = await copyWords(text, { view: "history", how: "copy" }, null);
  if (!copied.ok) throw new Error(COPY_DOOR_WORDS.refused(copied.reason));
}

/** The same from a file opened over another view (`FileViewMount`): its card says that view, and no room is there to say
 * a refusal, so the line does. */
export async function copyFromFile(text: string): Promise<void> {
  const copied = await copyWords(text, { view: getActiveView(), how: "copy" }, null);
  if (!copied.ok) sayOnLine(COPY_DOOR_WORDS.refused(copied.reason));
}

/** The product's ports for this window: the platform from the preload, the
 * home from the window's bootstrap (AR-8 L2), its copies the copy door's. */
export function productHistoryPorts(client: HistoryDoorClient): HistoryPorts {
  return windowHistoryPorts(client, () => ({
    platform: getHost().platform ?? null,
    home: terminalBootstrapHome(),
    workspace: { copyText: copyFromHistory },
    copyText: copyFromHistory,
  }));
}

/** Test seam: let go of the window's ports. */
export function resetWindowHistoryPortsForTest(): void {
  held?.ports.dispose();
  held = null;
}
