import { createContext, useContext, useSyncExternalStore } from "react";
import type { ChromeFacts, ChromeRun } from "../monitor/chrome-facts";
import { NO_RUNS } from "../monitor/chrome-facts";
import { runsByTerminal } from "../monitor/pane-frame-facts";

// ONE DECK'S HEADERS (DESIGN.md §2.7, §8 "The pane header's cards"): what its panes' buttons and their one open card
// share. It reads the window's own rows, and each reader hears the word it states and nothing else, so a new figure
// draws one button and never the deck. It lives as long as the deck, which outlives Godview's close.

export type HeaderCard = "model" | "context" | "spend";

export interface OpenCard {
  readonly paneId: string;
  readonly sessionId: string;
  /** a card is about one run, and goes with it */
  readonly runtimeRunId: string;
  readonly card: HeaderCard;
  /** what of the card is opened: a part of the context, or the subagents */
  readonly into?: string | undefined;
}

export interface PaneHeader {
  /** Reads this desktop's runs from here on; null while Godview is closed. Answers what stops it. */
  follow(chrome: ChromeFacts | null): () => void;
  subscribe(listener: () => void): () => void;
  /** The run a pane's session is, as its row stands now. */
  run(sessionId: string): ChromeRun | undefined;
  open(): OpenCard | null;
  /** A press on a header's button: its card opens, takes the open one's place, or closes. */
  toggle(paneId: string, sessionId: string, card: HeaderCard): void;
  /** Opens a part of the open card. */
  enter(into: string): void;
  /** Out of the part, or closed when there is none. */
  back(): void;
  close(): void;
}

export function createPaneHeader(): PaneHeader {
  const listeners = new Set<() => void>();
  let chrome: ChromeFacts | null = null;
  let runs: readonly ChromeRun[] = NO_RUNS;
  let bySession: ReadonlyMap<string, ChromeRun> = new Map();
  let open: OpenCard | null = null;

  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  const show = (next: OpenCard | null): void => {
    if (open === next) return;
    open = next;
    tell();
  };
  const run = (sessionId: string): ChromeRun | undefined => {
    const now = chrome?.runs() ?? NO_RUNS;
    if (now !== runs) {
      runs = now;
      bySession = runsByTerminal(now);
    }
    return bySession.get(sessionId);
  };
  const moved = (): void => {
    if (open !== null && run(open.sessionId)?.runtimeRunId !== open.runtimeRunId) open = null;
    tell();
  };

  return {
    follow(next) {
      chrome = next;
      moved();
      return next?.subscribe(moved) ?? (() => undefined);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    run,
    open: () => open,
    toggle(paneId, sessionId, card) {
      const runtimeRunId = run(sessionId)?.runtimeRunId;
      const again = open?.paneId === paneId && open.card === card;
      show(again || runtimeRunId === undefined ? null : { paneId, sessionId, runtimeRunId, card });
    },
    enter(into) {
      if (open !== null) show({ ...open, into });
    },
    back() {
      show(open?.into === undefined ? null : { ...open, into: undefined });
    },
    close: () => show(null),
  };
}

const PaneHeaderContext = createContext<PaneHeader | null>(null);

export const PaneHeaderProvider = PaneHeaderContext.Provider;

export function usePaneHeader(): PaneHeader {
  const header = useContext(PaneHeaderContext);
  if (header === null) throw new Error("usePaneHeader: no deck's headers above this tree");
  return header;
}

/** What `read` answers now. Its reader draws again when that changes, so it answers a word or a held object. */
export function useHeaderWord<T>(read: () => T): T {
  return useSyncExternalStore(usePaneHeader().subscribe, read, read);
}
