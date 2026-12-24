// @vitest-environment happy-dom
/**
 * The inspect's live pictures, the product's side (CF-D4 (a); DESIGN.md §8 "Picking one up"): an agent's and a terminal's
 * pane, watched under the facts the window's board says of the run; a spark's star, its state's word and its last words
 * from Chat's own readings; and what stands in a picture's place, in words, whenever there is nothing to show.
 */
import type { AgentFieldRow, SparkId, SparkSummary } from "@vibefield/contracts";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type SparksPort, startSparksFeed } from "../src/chat/sparks-feed";
import type { StreamHeld } from "../src/chat/thread-stream";
import { type TranscriptReading, transcriptReadingOf } from "../src/chat/transcript-port";
import type { SessionFace } from "../src/frame/cards/cards-model";
import { type FieldHost, setHost } from "../src/host";

const transcript = vi.hoisted(() => ({ reading: null as unknown, asked: [] as unknown[] }));
vi.mock("../src/chat/transcript-port", async (original) => ({
  ...(await original<typeof import("../src/chat/transcript-port")>()),
  useSparkTranscript: (spark: string | null) => {
    transcript.asked.push(spark);
    return spark === null ? null : transcript.reading;
  },
}));
const pool = vi.hoisted(() => ({ configured: true, phase: "open" }));
vi.mock("../src/terminal/pool", async (original) => ({
  ...(await original<typeof import("../src/terminal/pool")>()),
  terminalPoolConfigured: () => pool.configured,
  useTerminalPool: () => ({ phase: pool.phase, runtime: null }),
  useTerminalPoolOpen: () => undefined,
}));

const { lastWordsOf, livePicture, paneFactsOf } = await import(
  "../src/frame/cards/inspect/live-pictures"
);
const { INSPECT_WORDS } = await import("../src/frame/cards/inspect/inspect-words");
const { NO_TERMINALS } = await import("../src/terminal/terminal-words");

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AT = "2026-12-16T08:00:00.000Z";
const later = (s: number): string => new Date(Date.parse(AT) + s * 1000).toISOString();
const row = (over: Partial<AgentFieldRow> = {}): AgentFieldRow =>
  ({
    runtimeRunId: "run-1",
    revision: 1,
    kind: "claude",
    label: "Claude Code",
    tier: "managed",
    device: "mac",
    status: "working",
    statusSince: AT,
    stateChangedAt: AT,
    createdAt: AT,
    alive: true,
    blockers: [],
    model: { id: "opus", displayName: "Opus 5.5" },
    effort: { value: "high" },
    context: { usedPercent: 41.4 },
    terminal: { hosted: "local", runtimeSessionId: "floor-1" },
    ...over,
  }) as AgentFieldRow;
const FACE = { id: "live", type: "session", label: "Live" } as const;
const agent = (over: object = {}) =>
  ({
    ...FACE,
    who: "agent",
    handle: "claude·2",
    run: "run-1",
    terminal: "floor-1",
    ...over,
  }) as Extract<SessionFace, { who: "agent" }>;
const shell = {
  ...FACE,
  who: "terminal",
  terminal: "floor-9",
  folder: "vibe-field",
} as const satisfies SessionFace;
const vela = { ...FACE, who: "spark", spark: "sp-vela01", name: "Vela", seed: 29 } as const;

let root: Root | null = null;
let container: HTMLElement | null = null;
let stopFeed: (() => void) | null = null;

beforeEach(() => {
  transcript.reading = { state: "reading" };
  transcript.asked.length = 0;
  pool.configured = true;
  pool.phase = "open";
  setHost({ logger: { child: () => ({ info: () => undefined }) } } as unknown as FieldHost);
});
afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  stopFeed?.();
  stopFeed = null;
});

const client = { onStatusChange: () => () => undefined, status: "ready" };
function mount(node: ReactElement): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<FielddProvider client={client as never}>{node}</FielddProvider>));
  return container;
}

/** Chat's feed over these sparks and this board. */
async function feed(sparks: SparkSummary[] | Error, rows: AgentFieldRow[] = []): Promise<void> {
  const port = {
    list: () => (sparks instanceof Error ? Promise.reject(sparks) : Promise.resolve(sparks)),
    watch: (onFrame: (payload: unknown, kind: "snapshot") => void) => {
      onFrame({ revision: 1, rows }, "snapshot");
      return Promise.resolve(() => undefined);
    },
    watchNeeds: () => Promise.resolve(() => undefined),
    watchSparks: () => Promise.resolve(() => undefined),
    onReconnected: () => () => undefined,
  } as unknown as SparksPort;
  await act(async () => {
    stopFeed = startSparksFeed(port);
    await Promise.resolve();
  });
}
const VELA = {
  id: "sp-vela01" as SparkId,
  name: "Vela",
  face: { seed: 29 },
  profiles: [],
  createdAt: AT,
  updatedAt: AT,
  session: { runtimeRunId: "run-v", live: true },
} as unknown as SparkSummary;

describe("what a pane's band says of its run now", () => {
  it("says its state, its model and effort, and how much context it has used, off the window's board", () => {
    expect(paneFactsOf(agent(), [row()])).toEqual({
      state: "Working",
      tone: "working",
      readout: "opus 5.5 · high",
      context: 41.4,
    });
    expect(paneFactsOf(agent(), [row({ status: "idle" })]).state).toBe("Idle");
    expect(paneFactsOf(agent(), [row({ status: "blocked" })])).toMatchObject({
      state: "Needs you",
      tone: "attention",
    });
    expect(paneFactsOf(agent(), [row({ alive: false })]).state).toBe("Ended");
  });

  it("says nothing of another run that stands in the same pane by now: a card's facts are its own run's", () => {
    // run-1 has left the board, and run-2 works in the terminal it ran in
    const next = row({ runtimeRunId: "run-2", model: { id: "gpt-5" } });
    expect(paneFactsOf(agent(), [next])).toEqual({});
    expect(paneFactsOf(agent(), [next, row()]).readout).toBe("opus 5.5 · high");
  });

  it("says nothing it does not know: no board, a run the board does not hold, a status not heard, a plain terminal", () => {
    expect(paneFactsOf(agent(), null)).toEqual({});
    expect(paneFactsOf(agent(), "failed")).toEqual({});
    expect(paneFactsOf(agent({ run: "run-2", terminal: undefined }), [row()])).toEqual({});
    const bare = { status: "unknown", model: undefined, effort: undefined, context: undefined };
    expect(paneFactsOf(agent(), [row(bare as Partial<AgentFieldRow>)])).toEqual({});
    expect(
      paneFactsOf(shell, [row({ terminal: { hosted: "local", runtimeSessionId: "floor-9" } })]),
    ).toEqual({});
  });
});

describe("a pane's picture is never a blank", () => {
  it("wears its band, its facts read live, over its screen", async () => {
    await feed([], [row()]);
    const el = mount(livePicture(agent({ title: "Redraw the cards", project: "vibe-field" })));
    expect(el.querySelector(".vf-card-inspect-band")?.textContent).toBe(
      "Redraw the cardsvibe-field",
    );
    expect(el.querySelector(".vf-card-inspect-facts")?.textContent).toBe(
      "Workingopus 5.5 · high41%",
    );
    expect(el.querySelector(".vf-card-inspect-screen > [data-live-peek]")).not.toBeNull();
  });

  it("says in words why there is no screen: no pane named, no terminals in this window, or terminals that could not open", () => {
    const screen = (node: ReactElement): string | null | undefined => {
      const said = mount(node).querySelector(".vf-card-inspect-screen")?.textContent;
      act(() => root?.unmount());
      return said;
    };
    expect(screen(livePicture(agent({ terminal: undefined })))).toBe(INSPECT_WORDS.noPane);
    pool.phase = "failed";
    expect(screen(livePicture(shell))).toBe(INSPECT_WORDS.cannotWatch);
    pool.phase = "cold";
    pool.configured = false;
    expect(screen(livePicture(shell))).toBe(NO_TERMINALS);
  });

  it("is a plain terminal's with its folder and no state of its own", () => {
    const el = mount(livePicture({ ...shell, desktop: "Mac mini" }));
    expect(el.querySelector(".vf-card-inspect-band")?.textContent).toBe("vibe-fieldMac mini");
    expect(el.querySelector(".vf-card-inspect-facts")).toBeNull();
  });
});

describe("a spark's last words", () => {
  const lines = (...texts: [string, number][]): TranscriptReading =>
    transcriptReadingOf(
      [{ runtimeRunId: "run-v", startedAt: AT, fresh: true }],
      new Map([
        [
          "run-v",
          texts.map(([text, s], i) => ({
            v: 1,
            seq: i + 1,
            mac: "0".repeat(64),
            kind: "reply",
            at: later(s),
            messageId: `m${i}`,
            text,
          })),
        ],
      ]),
    );
  const writing = (text: string, s: number, clearedAt: number | null = null) =>
    new Map([["run-v", { run: "run-v", text, at: later(s), clearedAt } as StreamHeld]]);
  const NONE = new Map<string, StreamHeld>();

  it("are its newest reply, its words without their marks", () => {
    const reading = lines(["First.", 1], ["**Two** are in:\n\n- `a.ts`\n- b", 2]);
    expect(lastWordsOf(reading, NONE)).toBe("Two are in: a.ts b");
    expect(lastWordsOf(lines(), NONE)).toBeNull();
    expect(lastWordsOf({ state: "reading" }, NONE)).toBeNull();
  });

  it("are the reply it is writing now, until that has landed", () => {
    const reading = lines(["Before.", 1]);
    expect(lastWordsOf(reading, writing("Still going", 5))).toBe("Still going");
    expect(lastWordsOf(reading, writing("Still going", 5, 9))).toBe("Before.");
  });

  it("stand under its star and its state's word, read live", async () => {
    await feed(
      [VELA],
      [row({ runtimeRunId: "run-v", spark: "sp-vela01" as SparkId, status: "working" })],
    );
    transcript.reading = lines(["Two of the three are in.", 1]);
    const el = mount(livePicture(vela));
    const head = el.querySelector(".vf-card-inspect-threadhead");
    expect(head?.querySelector("b")?.textContent).toBe("Vela");
    expect(head?.lastElementChild?.textContent).toBe("Thinking");
    expect(el.querySelector(".vf-card-inspect-thread > p")?.textContent).toBe(
      "Two of the three are in.",
    );
    expect(transcript.asked.at(-1)).toBe("sp-vela01");
  });

  it("or in words why there are none: still reading, unreadable, nothing said, or a spark this desktop no longer has", async () => {
    const said = (): string | null | undefined => {
      const words = mount(livePicture(vela)).querySelector(".vf-card-inspect-thread > p");
      act(() => root?.unmount());
      return words?.textContent;
    };
    expect(said()).toBe(INSPECT_WORDS.sparks);
    await feed([VELA]);
    expect(said()).toBe("Reading Vela's conversation…");
    transcript.reading = { state: "unreadable", reason: "its record is locked" };
    expect(said()).toBe("Couldn't read Vela's conversation: its record is locked");
    transcript.reading = lines();
    expect(said()).toBe("Vela hasn't said anything yet.");
    await feed([]);
    expect(said()).toBe("Vela is not on this desktop any more.");
    expect(transcript.asked.at(-1)).toBeNull();
    await feed(new Error("no daemon"));
    expect(said()).toBe("Chat can't read your sparks: no daemon");
  });
});
