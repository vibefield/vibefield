import type { AgentModelChoice } from "@vibefield/contracts";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { ChromeFacts, ChromeRun } from "../monitor/chrome-facts";
import { NO_RUNS } from "../monitor/chrome-facts";
import { runsByTerminal } from "../monitor/pane-frame-facts";
import type { HeaderPort } from "./header-port";
import { createSwitchAsks, type HeldAsk } from "./switch-asks";
import type { Ask } from "./switch-rules";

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
  /** how far into the card one has gone, step by step: a part of the context and then a thing in it, or the subagents */
  readonly into: readonly string[];
  /** the file that is open over it, by its path */
  readonly file?: string | undefined;
}

/** The models an agent offers, as last read; `words` stand in their place while there are none. */
export interface ModelList {
  readonly models: readonly AgentModelChoice[];
  readonly words?: string;
}

const READING: ModelList = { models: [], words: "Reading its models…" };
const UNREAD = "Couldn't read its models.";

export interface PaneHeader {
  /** what a card asks for itself, while it stands */
  readonly port: HeaderPort;
  /** Reads this desktop's runs from here on; null while Godview is closed. Answers what stops it. */
  follow(chrome: ChromeFacts | null): () => void;
  /** The moment the headers say their times at. A card says its own at the same one, so the two can't disagree. */
  now(): number;
  tick(now: number): void;
  subscribe(listener: () => void): () => void;
  /** The run a pane's session is, as its row stands now. */
  run(sessionId: string): ChromeRun | undefined;
  open(): OpenCard | null;
  /** A press on a header's button: its card opens, takes the open one's place, or closes. */
  toggle(paneId: string, sessionId: string, card: HeaderCard): void;
  /** Goes a step further into the open card. */
  enter(step: string): void;
  /** Out of the last step, or closed when there is none. */
  back(): void;
  /** Opens a file over the open card, which stays. */
  openFile(path: string): void;
  closeFile(): void;
  close(): void;
  /** The models a run's agent offers under its profile, and a new read of them; the last list stands meanwhile. */
  models(run: ChromeRun): ModelList;
  readModels(run: ChromeRun): void;
  /** What was asked of a run and its row doesn't say yet. */
  asks(runtimeRunId: string): readonly HeldAsk[];
  /** Why the last was refused, until the next ask or its card closes. */
  refused(runtimeRunId: string): string | undefined;
  ask(runtimeRunId: string, ask: Ask): void;
}

/** The Agent Profile a run is filed under; none is This Mac's. */
export const profileOf = (run: ChromeRun): string | undefined =>
  run.profileSet ?? run.monitorRow?.profileSet;
const listOf = (run: ChromeRun): string => JSON.stringify([run.kind, profileOf(run)]);

export function createPaneHeader(port: HeaderPort): PaneHeader {
  const listeners = new Set<() => void>();
  let chrome: ChromeFacts | null = null;
  let readAt = Date.now();
  let runs: readonly ChromeRun[] = NO_RUNS;
  let bySession: ReadonlyMap<string, ChromeRun> = new Map();
  let open: OpenCard | null = null;
  const lists = new Map<string, ModelList>();

  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  const show = (next: OpenCard | null): void => {
    if (open === next) return;
    // a refusal has been read once its card goes
    if (open?.card === "model") asks.forgive(open.runtimeRunId);
    open = next;
    tell();
  };
  const models = (of: ChromeRun): ModelList => lists.get(listOf(of)) ?? READING;
  const asks = createSwitchAsks({
    send: port.switchModel,
    row: (id) => chrome?.runs().find((one) => one.runtimeRunId === id),
    models: (of) => models(of).models,
    tell,
  });
  const run = (sessionId: string): ChromeRun | undefined => {
    const now = chrome?.runs() ?? NO_RUNS;
    if (now !== runs) {
      runs = now;
      bySession = runsByTerminal(now);
    }
    return bySession.get(sessionId);
  };
  const moved = (): void => {
    const now = open === null ? undefined : run(open.sessionId);
    if (now?.runtimeRunId !== open?.runtimeRunId || (open?.card === "model" && !now?.alive)) {
      open = null;
    }
    // with Godview closed there are no rows to read, and what waits for a turn's end keeps waiting
    if (chrome !== null) asks.moved();
    tell();
  };

  return {
    port,
    follow(next) {
      chrome = next;
      moved();
      return next?.subscribe(moved) ?? (() => undefined);
    },
    now: () => readAt,
    tick(now) {
      if (now === readAt) return;
      readAt = now;
      tell();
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
      show(
        again || runtimeRunId === undefined
          ? null
          : { paneId, sessionId, runtimeRunId, card, into: [] },
      );
    },
    enter(step) {
      if (open !== null) show({ ...open, into: [...open.into, step] });
    },
    back() {
      show(open?.into.length ? { ...open, into: open.into.slice(0, -1) } : null);
    },
    openFile(file) {
      if (open !== null) show({ ...open, file });
    },
    closeFile() {
      if (open !== null) show({ ...open, file: undefined });
    },
    close: () => show(null),
    models,
    readModels(of) {
      const list = listOf(of);
      const keep = (next: ModelList): void => {
        if (next.models.length === 0 && models(of).models.length > 0) return;
        lists.set(list, next);
        tell();
      };
      keep(READING);
      port.models(of.kind, profileOf(of)).then(
        ({ catalog, failure }) =>
          keep(
            catalog?.models.length
              ? { models: catalog.models }
              : { models: [], words: failure?.message || UNREAD },
          ),
        () => keep({ models: [], words: UNREAD }),
      );
    },
    asks: asks.of,
    refused: asks.refused,
    ask: asks.ask,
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

/** A session's run, read again only when what `keyOf` says of it changes. */
export function useHeaderRun(
  sessionId: string,
  keyOf: (run: ChromeRun) => unknown,
): ChromeRun | undefined {
  const header = usePaneHeader();
  useHeaderWord(() => {
    const run = header.run(sessionId);
    return run && JSON.stringify(keyOf(run));
  });
  return header.run(sessionId);
}
