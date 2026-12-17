// @vitest-environment happy-dom
/**
 * CF-6 — MAKE A CARD ON ANOTHER DESKTOP'S PANE (DESIGN.md §8 "Make a card, in Godview and in Chat": "the card names the
 * session, wherever it runs"). The deck's facts are this desktop's runs alone, so a pane showing another desktop's agent
 * finds the run it shows on the window's model board: that desktop's row whose terminal is the pane's session. The board
 * is fieldd's own backend and remote cut on scripted sources (`model-board-fixture.ts`), read through the window's one
 * subscription. An agent's card always names its run; with no row there, the pane deals its terminal's card.
 */
import { PaneFrame, type PaneFrameVerbs } from "@vibefield/puppeteer-views";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paneTextOf } from "../src/frame/cards/card-text";
import { cardsStore } from "../src/frame/cards/cards-store";
import { GodviewAgentsProvider } from "../src/godview/monitor/GodviewAgentsProvider";
import { createGodviewMonitorFeed } from "../src/godview/monitor/model-replica";
import type { MonitorDoor } from "../src/godview/monitor/remote-door";
import { PaneCard } from "../src/godview/pane-card/PaneMakeCard";
import { remotePaneAgent } from "../src/godview/pane-card/pane-card";
import { nextTask } from "./chrome-clock-fixture";
import { managedSummary } from "./managed-session-fixture";
import { type ScriptedModelBoard, scriptedModelBoard } from "./model-board-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PEER = "desk-peer";
const VERBS: PaneFrameVerbs = { zoom: () => undefined };

class StillResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

let board: ScriptedModelBoard | null = null;
const mounted: { root: Root; host: HTMLElement }[] = [];

/** A door whose model port is the scripted board; nothing else on it is asked here. */
function doorOf(scripted: ScriptedModelBoard): MonitorDoor {
  return {
    model: scripted.port,
    attach: vi.fn(async () => ({ state: "no-pane" as const })),
    createTerminal: vi.fn(async () => ({ state: "no-pane" as const })),
    mountLocal: vi.fn(async (sessionId: string) => ({ state: "mounted" as const, sessionId })),
    transcripts: {
      status: async () => ({ reachable: false, detail: "no index", checkedAt: "2026-12-16" }),
      facts: async () => [],
      search: async () => ({
        status: { reachable: false, detail: "no index", checkedAt: "2026-12-16" },
        answered: false,
        hits: [],
        clipped: false,
      }),
    },
    usage: {
      snapshot: async () => ({ refreshedAt: "2026-12-16", entries: [] }),
      subscribe: () => () => undefined,
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
  board = scriptedModelBoard();
});

afterEach(() => {
  for (const { root, host } of mounted.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
  board?.dispose();
  board = null;
  for (const card of cardsStore.snapshot().cards) cardsStore.remove(card.id);
  vi.unstubAllGlobals();
});

/** A pane showing `sessionId` from another desktop, with the shipping frame and the deck's Make a card in it. */
async function mountRemotePane(
  sessionId: string,
  device: string = PEER,
  exited = false,
): Promise<HTMLElement> {
  if (board === null) throw new Error("no board");
  const host = document.createElement("div");
  host.className = "vf-deck-framed";
  document.body.append(host);
  const pane = document.createElement("div");
  pane.className = "ghostty-pane";
  pane.getBoundingClientRect = () => new DOMRect(0, 52, 590, 640);
  host.append(pane);
  const root = createRoot(host.appendChild(document.createElement("div")));
  mounted.push({ root, host });
  const session = { id: sessionId, exited, cwd: "/Users/me/vibe-field" };
  await act(async () =>
    root.render(
      <GodviewAgentsProvider door={doorOf(board as ScriptedModelBoard)}>
        {/* another desktop's pane: the deck's facts name no agent for it, and its band draws none */}
        <PaneFrame
          pane={pane}
          session={session}
          remote="Studio"
          zoomed={false}
          nowMs={0}
          verbs={VERBS}
        />
        <PaneCard
          pane={pane}
          session={session}
          agent={undefined}
          fallbackCwd={undefined}
          device={device}
          more={() => ({ executable: "/bin/zsh", desktop: "Studio" })}
        />
      </GodviewAgentsProvider>,
    ),
  );
  await settle();
  return pane;
}

/** The board's open lands in a microtask and the replica publishes on the next frame: let both arrive. */
async function settle(): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await act(async () => {
      await nextTask();
    });
  }
}

const paper = (pane: HTMLElement): string | undefined =>
  pane.querySelector<HTMLElement>(".vf-pane-card .vf-paper-card")?.dataset.stock;
const press = (pane: HTMLElement): void =>
  act(() => pane.querySelector<HTMLButtonElement>(".vf-pane-card")?.click());

describe("another desktop's agent pane deals the agent's card, with the run it shows (CF, 2026-12-16)", () => {
  it("finds the run on the window's model board, wears the film, and deals a card that names that live session", async () => {
    const pane = await mountRemotePane("run-p-pty");
    // the board has not heard of it yet: a terminal's black
    expect(paper(pane)).toBe("black");
    act(() => board?.peer({ device: PEER, rows: [managedSummary({ runtimeRunId: "run-p" })] }));
    await settle();
    expect(paper(pane)).toBe("holo");
    press(pane);
    const [card] = cardsStore.snapshot().cards;
    expect(card?.faces[0]).toMatchObject({
      type: "session",
      who: "agent",
      run: "run-p",
      terminal: "run-p-pty",
      agent: "codex",
      project: "vibe-field",
    });
    // what is typed into another agent's prompt names the session the card promises
    expect(paneTextOf(card as NonNullable<typeof card>)).toBe(
      "Codex in vibe-field (session run-p)",
    );
    // the band's own facts are untouched: no agent is drawn on it
    expect(pane.querySelector(".vf-pane-readout")).toBeNull();
  });

  it("deals its terminal's card where the board holds no agent there: another session, another desktop, a bare shell", async () => {
    act(() => board?.peer({ device: PEER, rows: [managedSummary({ runtimeRunId: "run-p" })] }));
    const other = await mountRemotePane("pty-elsewhere");
    const wrongDesk = await mountRemotePane("run-p-pty", "desk-other");
    for (const pane of [other, wrongDesk]) {
      expect(paper(pane)).toBe("black");
      press(pane);
    }
    const faces = cardsStore.snapshot().cards.map((card) => card.faces[0]);
    expect(faces).toMatchObject([
      { who: "terminal", terminal: "pty-elsewhere", folder: "vibe-field", desktop: "Studio" },
      { who: "terminal", terminal: "run-p-pty", folder: "vibe-field", desktop: "Studio" },
    ]);
  });
});

describe("a pane whose session has ended makes no card (CF, 2026-12-17)", () => {
  it("has none once another desktop's run has ended, and none over a terminal that has closed", async () => {
    const run = managedSummary({ runtimeRunId: "run-p" });
    const pane = await mountRemotePane("run-p-pty");
    act(() => board?.peer({ device: PEER, rows: [run] }));
    await settle();
    expect(paper(pane)).toBe("holo");
    act(() =>
      board?.peer({
        device: PEER,
        rows: [managedSummary({ runtimeRunId: "run-p", alive: false })],
      }),
    );
    await settle();
    expect(pane.querySelector(".vf-pane-card")).toBeNull();
    expect(
      (await mountRemotePane("pty-closed", PEER, true)).querySelector(".vf-pane-card"),
    ).toBeNull();
  });

  it("names the desktop it is on, so the card can be told of when that session goes", async () => {
    const pane = await mountRemotePane("pty-far");
    press(pane);
    expect(cardsStore.snapshot().cards[0]?.faces[0]).toMatchObject({
      who: "terminal",
      terminal: "pty-far",
      device: PEER,
    });
  });
});

describe("remotePaneAgent — the board's join, pure", () => {
  it("reads only an agent's row on that desktop whose terminal is the pane's session", async () => {
    if (board === null) throw new Error("no board");
    // the rows as the window's fold holds them, cut by the same backend the window reads
    const feed = createGodviewMonitorFeed({ board: board.port });
    await settle();
    act(() =>
      board?.peer({
        device: PEER,
        rows: [
          managedSummary({ runtimeRunId: "run-p" }),
          managedSummary({ runtimeRunId: "run-q", terminalSessionId: null }),
        ],
      }),
    );
    const rows = feed.heldRows();
    feed.dispose();
    expect(remotePaneAgent(rows, PEER, "run-p-pty")).toMatchObject({ run: "run-p" });
    expect(remotePaneAgent(rows, "desk-other", "run-p-pty")).toBeUndefined();
    // a run whose owner names no terminal joins no pane
    expect(remotePaneAgent(rows, PEER, "run-q-pty")).toBeUndefined();
  });
});
