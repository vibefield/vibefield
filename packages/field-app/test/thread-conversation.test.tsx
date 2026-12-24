/**
 * HR-V5 — Chat's thread drawn by the shared view (`chat/ThreadConversation.tsx`, S10, S19.3, S20; DESIGN.md §8
 * "Chat's thread"): the conversation read from History's service over the chain the record's spine names, with what
 * VibeField draws in the view's places. Mounted over the room's own conversation fixture (`createConversationDemo`),
 * never a copy of the view.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type AgentFieldRow,
  type SparkSummary,
  SparkTranscriptPartial,
  type SparkTranscriptRun,
} from "@vibefield/contracts";
import { IndexStatus } from "@vibefield/contracts/agent-index";
import type { ConversationTurn } from "@vibefield/rosetta-protocol";
import type {
  ConversationLatest,
  ConversationSessionClient,
  ConversationSessionPort,
} from "@vibefield/rosetta-room/conversation";
import { createConversationDemo } from "@vibefield/rosetta-room/fixtures";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type SparkEntry, sparkEntriesOf } from "../src/chat/spark-status";
import { ThreadConversation } from "../src/chat/ThreadConversation";
import { type ThreadFact, threadFactsOf } from "../src/chat/thread-facts";
import { threadHistoryOf } from "../src/chat/thread-history";
import { ThreadBook, threadTopOf } from "../src/chat/thread-host";
import { ThreadCatchingUp } from "../src/chat/thread-slots";
import { threadSpineOf } from "../src/chat/thread-spine";
import { transcriptStream } from "../src/chat/thread-stream";
import { THREAD_WORDS } from "../src/chat/thread-words";
import { type TranscriptReading, transcriptReadingOf } from "../src/chat/transcript-port";
import { standConversationLayout } from "./conversation-layout";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(here, "../../contracts/fixtures", `${name}.json`), "utf8"));
const line = (name: string, over: Record<string, unknown> = {}) => ({
  ...fixture(`spark-transcript-line.${name}`),
  ...over,
});

const NOW = Date.UTC(2025, 9, 1, 12, 0, 0);
const AT = new Date(NOW - 60 * 60_000).toISOString();
const RUN: SparkTranscriptRun = { runtimeRunId: "run-01", startedAt: AT, fresh: true };

function entry(
  over: {
    spark?: Partial<SparkSummary>;
    row?: Partial<AgentFieldRow> | null;
    /** a spark that has never started: no session of its own */
    unstarted?: boolean;
  } = {},
): SparkEntry {
  const full: SparkSummary = {
    id: "sp-9q2wloft1",
    name: "Vela",
    face: { seed: 4242 },
    agent: "claude",
    profiles: ["this-mac"],
    thinksUnder: "this-mac",
    folder: "/f/vela",
    createdAt: AT,
    updatedAt: AT,
    turnedAt: AT,
    session: { runtimeRunId: RUN.runtimeRunId, terminalSessionId: "pty-1", live: true },
    ...over.spark,
  };
  const { session: _session, ...unstarted } = full;
  const spark: SparkSummary = over.unstarted === true ? unstarted : full;
  const row: AgentFieldRow = {
    runtimeRunId: RUN.runtimeRunId,
    spark: spark.id,
    revision: 1,
    kind: "claude",
    label: "Claude Code",
    tier: "managed",
    device: "dev-1",
    status: "idle",
    statusSince: AT,
    stateChangedAt: AT,
    createdAt: AT,
    alive: true,
    blockers: [],
    turnedAt: AT,
    ...over.row,
  };
  const made = sparkEntriesOf([spark], over.row === null ? [] : [row], { items: [] })[0];
  if (made === undefined) throw new Error("no entry");
  return made;
}

let host: HTMLElement | null = null;
let root: Root | null = null;
let unlay: (() => void) | null = null;

beforeEach(() => {
  unlay = standConversationLayout();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
  unlay?.();
  unlay = null;
});

async function settle(): Promise<void> {
  for (let round = 0; round < 8; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount(node: ReactElement): Promise<void> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(node));
  await settle();
}

const $ = (selector: string) => host?.querySelector<HTMLElement>(selector) ?? null;
const $$ = (selector: string) => [...(host?.querySelectorAll<HTMLElement>(selector) ?? [])];
const text = () => host?.textContent?.replace(/\s+/gu, " ") ?? "";

/** The shared view's sheet as the thread loads it, its imports inlined (a test's document loads no `@import`). */
function viewSheet(): string {
  const inline = (file: string): string =>
    readFileSync(file, "utf8").replace(/@import\s+"([^"]+)";/gu, (_, name: string) =>
      inline(join(dirname(file), name)),
    );
  return inline(
    createRequire(import.meta.url).resolve("@vibefield/rosetta-room/styles/conversation.css"),
  );
}

/** What a reply's words look like, element by element: each block's box and type, as the sheets compute them. */
const LOOK = [
  "display",
  "margin-top",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-bottom",
  "padding-left",
  "font-size",
  "font-weight",
  "line-height",
] as const;
const looksOf = (prose: Element | null): string[] =>
  [...(prose?.querySelectorAll("*") ?? [])].map((each) => {
    const style = getComputedStyle(each);
    return `${each.tagName.toLowerCase()} ${LOOK.map((name) => `${name}=${style.getPropertyValue(name)}`).join(" ")}`;
  });

/** The record as the window reads it, and the thread's facts and spine over it. */
function threadOf(lines: Record<string, unknown>[], who: SparkEntry = entry()) {
  const reading: TranscriptReading = transcriptReadingOf(
    [RUN],
    new Map([[RUN.runtimeRunId, lines]]),
  );
  const live = who.run?.alive === true ? who.run.runtimeRunId : null;
  const spine = threadSpineOf(reading, false, live);
  const facts: readonly ThreadFact[] = threadFactsOf({ entry: who, reading, spine });
  return { reading, spine, facts };
}

const sessionLine = (seq: number, session: string) => line("session", { seq, at: AT, session });

/** The demo's turns of one session, oldest first, as the view reads them. */
async function turnsOf(
  demo: ReturnType<typeof createConversationDemo>,
  session: string,
): Promise<readonly ConversationTurn[]> {
  const client = await demo.sessionPort.open(session);
  const page = await client.turns(session, { limit: 50 });
  demo.sessionPort.close(session);
  return page.turns;
}

function promptOf(turn: ConversationTurn): { text: string; at: number } | null {
  const row = turn.prompt;
  if (row === null || row.body.type !== "user" || row.body.text === null || row.at === null)
    return null;
  return {
    text: row.body.text.type === "inline" ? row.body.text.text : row.body.text.preview,
    at: row.at,
  };
}

function Thread({
  demo,
  thread,
  who = entry(),
  working = false,
  history,
  onRestartHistory = () => Promise.resolve(),
}: {
  demo: ReturnType<typeof createConversationDemo>;
  thread: ReturnType<typeof threadOf>;
  who?: SparkEntry;
  working?: boolean;
  history?: IndexStatus | null;
  /** History's own restart, as the window's mount hands it (`ThreadHistoryFeed`) */
  onRestartHistory?: () => Promise<void>;
}): ReactElement {
  return (
    <ThreadConversation
      sessionPort={demo.sessionPort}
      assets={demo.assets}
      entry={who}
      reading={thread.reading}
      spine={thread.spine}
      facts={thread.facts}
      now={NOW}
      locale="en-US"
      face={{ seed: 4242, status: "ready" }}
      working={working}
      history={threadHistoryOf(history)}
      onRestartHistory={onRestartHistory}
    />
  );
}

/** History's status as the window hears it pushed, its daemon in `phase` (the contracts' own fixture otherwise); the
 * helper hands the thread its fold (`threadHistoryOf`), as the window's mount does. */
function historyIn(phase: string): IndexStatus {
  const status = IndexStatus.parse(fixture("index-status.valid"));
  return {
    ...status,
    phase: phase === "ready" ? status.phase : IndexStatus.shape.phase.parse(phase),
    rosettad: { ...status.rosettad, phase, pid: null },
  };
}

describe("Chat's thread reads History's service (HR-V5; DESIGN.md §8 \"The spark's transcript\")", () => {
  it("draws the conversation of the session the record's spine names, read from History's service, never from the record", async () => {
    const demo = createConversationDemo({ turns: 3, seed: 7, now: NOW });
    const turns = await turnsOf(demo, "c1");
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
      // the record's own reply is VibeField's old copy: never drawn
      line("reply", { seq: 3, at: AT, text: "a reply only the record holds" }),
    ]);
    await mount(<Thread demo={demo} thread={thread} />);
    const view = $(".vf-chat-flow.vf-chat-conv .tr-conv");
    expect(view).not.toBeNull();
    expect(view?.getAttribute("data-conv-state")).toBe("ready");
    expect($$('[data-conv-row="turn"]').length).toBe(turns.length);
    // History's prompts are drawn; the record's reply is not
    const first = turns[0] === undefined ? null : promptOf(turns[0]);
    expect(first).not.toBeNull();
    expect(text()).toContain(first?.text.slice(0, 24) ?? "");
    expect(text()).not.toContain("a reply only the record holds");
  });

  it("draws a prompt Chat sent as your bubble with its receipt, and that say nowhere else (S20.1)", async () => {
    const demo = createConversationDemo({ turns: 3, seed: 7, now: NOW });
    const turns = await turnsOf(demo, "c1");
    const last = turns[turns.length - 1];
    const prompt = last === undefined ? null : promptOf(last);
    if (prompt === null) throw new Error("the demo's newest turn has no prompt");
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
      line("you", {
        seq: 3,
        at: new Date(prompt.at - 30_000).toISOString(),
        text: prompt.text,
        input: "in-3",
        requestId: "say-30000000000",
        state: "queued",
        chips: undefined,
      }),
      line("outcome", {
        seq: 4,
        at: new Date(prompt.at - 1_000).toISOString(),
        of: "in-3",
        state: "delivered",
      }),
    ]);
    await mount(<Thread demo={demo} thread={thread} />);
    const yours = $$(".vf-chat-you");
    expect(yours).toHaveLength(1);
    expect(yours[0]?.querySelector(".vf-chat-receipt")?.textContent).toBe("Delivered");
    // it stands as the turn's prompt, not as an item of its own
    expect(yours[0]?.closest('[data-conv-row="turn"]')).not.toBeNull();
    expect($('[data-conv-row="item"] .vf-chat-you')).toBeNull();
  });

  it("stands a say History does not hold yet at its time as your bubble, and an act as VibeField's own line", async () => {
    const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW });
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
      line("you", {
        seq: 3,
        at: new Date(NOW + 60_000).toISOString(),
        text: "words no prompt holds yet",
        input: "in-3",
        requestId: "say-30000000000",
        state: "queued",
        chips: undefined,
      }),
      line("act", { seq: 4, at: new Date(NOW + 120_000).toISOString() }),
    ]);
    await mount(<Thread demo={demo} thread={thread} />);
    expect($('[data-conv-row="item"] .vf-chat-you')?.textContent).toContain(
      "words no prompt holds yet",
    );
    expect($('[data-conv-row="item"] [data-row="act"]')).not.toBeNull();
  });

  it("says Thinking… at the foot while the spark's own run works, and nothing there while it is idle", async () => {
    const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW });
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
    ]);
    await mount(<Thread demo={demo} thread={thread} working />);
    expect($('[data-conv-row="tail"] [data-row="thinking"]')?.textContent).toContain("Thinking…");
    act(() => root?.render(<Thread demo={demo} thread={thread} />));
    await settle();
    expect($('[data-conv-row="tail"]')).toBeNull();
  });

  it("says Not available, both lines and Try again, for a History service too old to read a conversation by its turns (HR-D5)", async () => {
    const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW });
    demo.unsupported();
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
    ]);
    await mount(<Thread demo={demo} thread={thread} />);
    expect($(".tr-conv")?.getAttribute("data-conv-state")).toBe("unavailable");
    expect(text()).toContain(THREAD_WORDS.unavailable("Vela"));
    expect(text()).toContain(THREAD_WORDS.restarting);
    expect($('[data-act="retry"]')?.textContent).toBe(THREAD_WORDS.tryAgain);
    // the living mark at 60 over it, at rest: a service too old to read by turns has no work moving (HG-L1)
    const marks = $$(".vf-chat-unavailable > .vf-chat-mark img");
    expect(marks.map((mark) => mark.getAttribute("width"))).toEqual(["60", "60"]);
    expect(
      $(".vf-chat-unavailable > .vf-chat-mark .vf-history-mark")?.hasAttribute("data-resting"),
    ).toBe(true);
  });

  it("says Catching up… beside the living mark at 36, moving while History's service reads again (HR-D5)", async () => {
    await mount(<ThreadCatchingUp />);
    const line = $(".vf-chat-catching-up");
    expect(line?.textContent).toBe(THREAD_WORDS.catchingUp);
    const marks = $$(".vf-chat-catching-up > .vf-chat-mark img");
    expect(marks.map((mark) => mark.getAttribute("width"))).toEqual(["36", "36"]);
    expect(
      $(".vf-chat-catching-up > .vf-chat-mark .vf-history-mark")?.hasAttribute("data-resting"),
    ).toBe(false);
  });

  it("is never blank: a spark that worked with nothing History holds says so at its top, and a new spark says hello", async () => {
    const demo = createConversationDemo({ turns: 0, seed: 3, now: NOW });
    // a run that names no session, not the live one: History holds nothing of it
    await mount(
      <Thread
        demo={demo}
        thread={threadOf([line("run", { seq: 1, at: AT, runtimeRunId: "run-00", fresh: true })])}
        who={entry({ row: { alive: false } })}
      />,
    );
    expect($('[data-row="honest"][data-honest="not-held"]')?.textContent).toBe(
      THREAD_WORDS.notHeld("Vela"),
    );
    act(() => root?.unmount());
    host?.remove();
    const fresh = entry({ spark: { turnedAt: null }, row: null, unstarted: true });
    await mount(<Thread demo={demo} thread={threadOf([], fresh)} who={fresh} />);
    expect($('[data-row="hello"]')).not.toBeNull();
  });
});

/** The demo's sessions, each read whose turns subscription the port ends at once (`closed`): as VibeField's session
 * port does when History's service refuses the lease's grant for good (a ticket refused, not retryable). */
function closingPort(demo: ReturnType<typeof createConversationDemo>): ConversationSessionPort {
  return {
    async open(sessionId: string) {
      const client = await demo.sessionPort.open(sessionId);
      const closing: ConversationSessionClient = Object.assign(Object.create(client), {
        subscribeTurns(_session: string, handlers: { onStatus?: (status: "closed") => void }) {
          setTimeout(() => handlers.onStatus?.("closed"), 0);
          return { close: () => undefined };
        },
      });
      return closing;
    },
    close: (sessionId: string) => demo.sessionPort.close(sessionId),
  };
}

describe("Chat's thread with a session held whose read History's service closed (the smoke mends' review, finding 6)", () => {
  it("says the first line alone, its mark at rest, under a service that is not coming back by itself; Try again reads it again", async () => {
    const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW });
    const thread = () =>
      threadOf([
        line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
        sessionLine(2, demo.chain[0] ?? "c1"),
      ]);
    const read = async (phase: string | null) => {
      await mount(
        <ThreadConversation
          sessionPort={closingPort(demo)}
          assets={demo.assets}
          entry={entry()}
          reading={thread().reading}
          spine={thread().spine}
          facts={thread().facts}
          now={NOW}
          locale="en-US"
          face={{ seed: 4242, status: "ready" }}
          working={false}
          history={threadHistoryOf(phase === null ? undefined : historyIn(phase))}
        />,
      );
      const said = $('[data-row="unavailable"]');
      const facts = {
        state: $(".tr-conv")?.getAttribute("data-conv-state") ?? null,
        line: said?.querySelector(".vf-chat-unavailable-line")?.textContent ?? null,
        sub: said?.querySelector(".vf-chat-unavailable-sub")?.textContent ?? null,
        resting: said?.querySelector(".vf-history-mark")?.hasAttribute("data-resting") ?? null,
        retry: said?.querySelector('[data-act="retry"]')?.textContent ?? null,
      };
      act(() => root?.unmount());
      host?.remove();
      return facts;
    };
    // not set up, failed or stopped: VibeField is not restarting it, so the second line is not said
    for (const phase of ["unconfigured", "failed", "stopped"])
      expect(await read(phase), phase).toEqual({
        state: "unavailable",
        line: THREAD_WORDS.unavailable("Vela"),
        sub: null,
        resting: true,
        retry: THREAD_WORDS.tryAgain,
      });
    // coming back, serving, or not heard: both lines, as written, the mark at work
    for (const phase of ["restarting", "ready", null])
      expect(await read(phase), String(phase)).toEqual({
        state: "unavailable",
        line: THREAD_WORDS.unavailable("Vela"),
        sub: THREAD_WORDS.restarting,
        resting: false,
        retry: THREAD_WORDS.tryAgain,
      });
  });
});

describe("Chat's thread with no session held while History's service is down (prf-9's mend; DESIGN.md §8 \"The thread's states\")", () => {
  // the spark's live run, bound to no session (History's service writes the spine, and it is not serving): your words
  // were delivered and the turn ended, and nothing of it can be drawn from History
  const unbound = () =>
    threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      line("you", {
        seq: 2,
        at: AT,
        text: "words History never read",
        input: "in-2",
        requestId: "say-20000000000",
        state: "queued",
        chips: undefined,
      }),
      line("outcome", { seq: 3, at: AT, of: "in-2", state: "delivered" }),
    ]);

  it("is never blank: a ready reading whose run names no session says Not available after your bubble", async () => {
    const demo = createConversationDemo({ turns: 0, seed: 3, now: NOW });
    await mount(<Thread demo={demo} thread={unbound()} history={historyIn("unconfigured")} />);
    const said = $('[data-row="unavailable"]');
    expect(said).not.toBeNull();
    expect(said?.querySelector(".vf-chat-unavailable-line")?.textContent).toBe(
      THREAD_WORDS.unavailable("Vela"),
    );
    // 2026-11-30 (DESIGN.md §8, Not available, amended): an index that is not set up is not being restarted, so the
    // state says its first line alone (this case held "VibeField is restarting it." under it before)
    expect(said?.querySelector(".vf-chat-unavailable-sub")).toBeNull();
    expect(said?.textContent).not.toContain(THREAD_WORDS.restarting);
    // 2026-11-30 (DESIGN.md §8, Not available, amended again, the smoke mends' review finding 1): nothing in Chat can
    // start an index that is not set up, so no Try again is drawn (this case held one before: a press that did nothing)
    expect(said?.querySelector('[data-act="retry"]')).toBeNull();
    // after the thread's own rows: your bubble, Delivered, stands before it
    const bubble = $('[data-conv-row="item"] .vf-chat-you');
    expect(bubble?.querySelector(".vf-chat-receipt")?.textContent).toBe("Delivered");
    expect(
      bubble !== null &&
        said !== null &&
        (bubble.compareDocumentPosition(said) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
    // an index that is not configured does not come back by itself: its mark rests (HG-L1)
    expect(
      $(".vf-chat-unavailable > .vf-chat-mark .vf-history-mark")?.hasAttribute("data-resting"),
    ).toBe(true);
  });

  it("moves its mark while the service restarts, and stands above Thinking… while the run works", async () => {
    const demo = createConversationDemo({ turns: 0, seed: 3, now: NOW });
    await mount(
      <Thread demo={demo} thread={unbound()} history={historyIn("restarting")} working />,
    );
    const said = $('[data-row="unavailable"]');
    expect(said?.textContent).toContain(THREAD_WORDS.unavailable("Vela"));
    // coming back: VibeField is restarting it, and the second line says so
    expect(said?.querySelector(".vf-chat-unavailable-sub")?.textContent).toBe(
      THREAD_WORDS.restarting,
    );
    expect(
      $(".vf-chat-unavailable > .vf-chat-mark .vf-history-mark")?.hasAttribute("data-resting"),
    ).toBe(false);
    const thinking = $('[data-conv-row="tail"] [data-row="thinking"]');
    expect(thinking).not.toBeNull();
    expect(
      said !== null &&
        thinking !== null &&
        (said.compareDocumentPosition(thinking) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
  });

  it("says the first line alone, its mark at rest, for every service that does not come back by itself; both lines for one coming back (2026-11-30)", async () => {
    const demo = createConversationDemo({ turns: 0, seed: 3, now: NOW });
    const read = async (phase: string) => {
      await mount(<Thread demo={demo} thread={unbound()} history={historyIn(phase)} />);
      const said = $('[data-row="unavailable"]');
      const facts = {
        line: said?.querySelector(".vf-chat-unavailable-line")?.textContent ?? null,
        sub: said?.querySelector(".vf-chat-unavailable-sub")?.textContent ?? null,
        resting: said?.querySelector(".vf-history-mark")?.hasAttribute("data-resting") ?? null,
        retry: said?.querySelector('[data-act="retry"]')?.textContent ?? null,
      };
      act(() => root?.unmount());
      host?.remove();
      return facts;
    };
    // Try again only where a press does something (2026-11-30, finding 1): a failed service is started again by it;
    // nothing in Chat starts one not set up or stopped, and one coming back needs no press
    for (const phase of ["unconfigured", "stopped"])
      expect(await read(phase), phase).toEqual({
        line: THREAD_WORDS.unavailable("Vela"),
        sub: null,
        resting: true,
        retry: null,
      });
    expect(await read("failed")).toEqual({
      line: THREAD_WORDS.unavailable("Vela"),
      sub: null,
      resting: true,
      retry: THREAD_WORDS.tryAgain,
    });
    for (const phase of ["starting", "restarting", "rebuilding"])
      expect(await read(phase), phase).toEqual({
        line: THREAD_WORDS.unavailable("Vela"),
        sub: THREAD_WORDS.restarting,
        resting: false,
        retry: null,
      });
  });

  it("asks History's service to start again from Try again over a failed service, and then follows the service (2026-11-30)", async () => {
    const demo = createConversationDemo({ turns: 0, seed: 3, now: NOW });
    let asked = 0;
    let answer: (() => void) | null = null;
    const restart = () => {
      asked += 1;
      return new Promise<void>((resolve) => {
        answer = resolve;
      });
    };
    await mount(
      <Thread
        demo={demo}
        thread={unbound()}
        history={historyIn("failed")}
        onRestartHistory={restart}
      />,
    );
    const retry = () => $('[data-row="unavailable"] [data-act="retry"]');
    expect(retry()?.textContent).toBe(THREAD_WORDS.tryAgain);
    act(() => retry()?.click());
    expect(asked).toBe(1);
    // a press while the ask is out asks nothing more
    act(() => retry()?.click());
    expect(asked).toBe(1);
    // the service comes back by itself now: both lines, no Try again, the mark at work
    act(() =>
      root?.render(
        <Thread
          demo={demo}
          thread={unbound()}
          history={historyIn("starting")}
          onRestartHistory={restart}
        />,
      ),
    );
    await act(async () => answer?.());
    await settle();
    const said = $('[data-row="unavailable"]');
    expect(said?.querySelector(".vf-chat-unavailable-sub")?.textContent).toBe(
      THREAD_WORDS.restarting,
    );
    expect(retry()).toBeNull();
    expect(said?.querySelector(".vf-history-mark")?.hasAttribute("data-resting")).toBe(false);
    // it fails again: the first line alone, and Try again asks again
    act(() =>
      root?.render(
        <Thread
          demo={demo}
          thread={unbound()}
          history={historyIn("failed")}
          onRestartHistory={restart}
        />,
      ),
    );
    await settle();
    act(() => retry()?.click());
    expect(asked).toBe(2);
    // it serves: the state leaves
    act(() =>
      root?.render(
        <Thread
          demo={demo}
          thread={unbound()}
          history={historyIn("ready")}
          onRestartHistory={restart}
        />,
      ),
    );
    await act(async () => answer?.());
    await settle();
    expect($('[data-row="unavailable"]')).toBeNull();
  });

  it("says no earlier conversation isn't in History while the service is down: that would be a guess (2026-11-30)", async () => {
    const demo = createConversationDemo({ turns: 0, seed: 3, now: NOW });
    // a run that ended (not the live one) and names no session: while History serves it is one History does not hold
    const ended = () =>
      threadOf([line("run", { seq: 1, at: AT, runtimeRunId: "run-00", fresh: true })]);
    const who = entry({ row: { alive: false } });
    await mount(<Thread demo={demo} thread={ended()} who={who} history={historyIn("ready")} />);
    expect($('[data-row="honest"][data-honest="not-held"]')?.textContent).toBe(
      THREAD_WORDS.notHeld("Vela"),
    );
    expect($('[data-row="unavailable"]')).toBeNull();
    // the service down: nothing could list the run, so the thread says only that its conversation is not available
    for (const phase of ["failed", "unconfigured", "restarting"]) {
      act(() =>
        root?.render(<Thread demo={demo} thread={ended()} who={who} history={historyIn(phase)} />),
      );
      await settle();
      expect($('[data-row="honest"][data-honest="not-held"]'), phase).toBeNull();
      expect($('[data-row="unavailable"] .vf-chat-unavailable-line')?.textContent, phase).toBe(
        THREAD_WORDS.unavailable("Vela"),
      );
    }
  });

  it("says nothing of the service while it serves, or before its first frame is heard, or over a new spark's hello", async () => {
    const demo = createConversationDemo({ turns: 0, seed: 3, now: NOW });
    await mount(<Thread demo={demo} thread={unbound()} history={historyIn("ready")} />);
    expect($('[data-row="unavailable"]')).toBeNull();
    act(() => root?.render(<Thread demo={demo} thread={unbound()} />));
    await settle();
    expect($('[data-row="unavailable"]')).toBeNull();
    act(() => root?.render(<Thread demo={demo} thread={unbound()} history={null} />));
    await settle();
    expect($('[data-row="unavailable"]')).toBeNull();
    act(() => root?.unmount());
    host?.remove();
    const fresh = entry({ spark: { turnedAt: null }, row: null, unstarted: true });
    await mount(
      <Thread
        demo={demo}
        thread={threadOf([], fresh)}
        who={fresh}
        history={historyIn("unconfigured")}
      />,
    );
    expect($('[data-row="hello"]')).not.toBeNull();
    expect($('[data-row="unavailable"]')).toBeNull();
  });
});

describe('a reply as it arrives (HR-V5b; S18; DESIGN.md §8 "A reply as it arrives")', () => {
  const partial = (text: string, over: Record<string, unknown> = {}) =>
    SparkTranscriptPartial.parse({
      ...fixture("spark-transcript-frame.partial"),
      run: RUN.runtimeRunId,
      text,
      at: new Date(NOW).toISOString(),
      ...over,
    });

  it("stands at the foot in Thinking…'s place as it grows, in the view's own prose, and gives way when its reply lands", async () => {
    const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW, live: true });
    const stream = transcriptStream();
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
    ]);
    const streamed = { ...thread, reading: { ...thread.reading, stream } as TranscriptReading };
    await mount(<Thread demo={demo} thread={streamed} working />);
    // the view has told its newest turn (still at work, no reply yet): Thinking… stands
    expect($('[data-conv-row="tail"] [data-row="thinking"]')).not.toBeNull();
    act(() => stream.heard(partial("The badge")));
    act(() => stream.heard(partial("The badge took its **ink**")));
    await settle();
    const preview = $('[data-conv-row="tail"] [data-row="preview"]');
    expect(preview?.querySelector(".tr-conv__prose")?.textContent).toContain(
      "The badge took its ink",
    );
    // drawn as the view draws a landed reply's words: its markdown read
    expect(preview?.querySelector(".tr-conv__prose strong")?.textContent).toBe("ink");
    expect($('[data-conv-row="tail"] [data-row="thinking"]')).toBeNull();
    // the reply lands from History's service: the render that draws it draws no growing one
    act(() => demo.append("and then?"));
    await settle();
    expect($('[data-row="preview"]')).toBeNull();
    stream.dispose();
  });

  it("a spark whose run History holds no session of yet: the growing reply stands at the foot of the thread's own items", async () => {
    const demo = createConversationDemo({ turns: 0, seed: 3, now: NOW });
    const stream = transcriptStream();
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
    ]);
    await mount(
      <Thread
        demo={demo}
        thread={{ ...thread, reading: { ...thread.reading, stream } as TranscriptReading }}
        working
      />,
    );
    expect($('[data-conv-row="tail"] [data-row="thinking"]')).not.toBeNull();
    act(() => stream.heard(partial("First words")));
    expect($('[data-conv-row="tail"] [data-row="preview"]')?.textContent).toContain("First words");
    stream.dispose();
    await settle();
    expect($('[data-row="preview"]')).toBeNull();
    expect($('[data-conv-row="tail"] [data-row="thinking"]')).not.toBeNull();
  });

  it("with no view drawn, the growing reply wears the view's own prose, as it does in the view: nothing changes look when it lands", async () => {
    // 2026-11-28 (S10.1, S18; DESIGN.md §8 "A reply as it arrives", amended 2026-11-27): the view's sheet scopes every
    // prose rule under its root's class, and with no session held no view is drawn, so the growing reply stands under
    // that class of its own. Its look is read from the sheets the thread wears, in the order the window loads them: the
    // flow's with the window's own (SA-7, 2026-12-24), then the chunk's
    const sheet = document.createElement("style");
    const ownSheet = (name: string) => readFileSync(join(here, "../src/chat", name), "utf8");
    sheet.textContent = [
      ownSheet("thread-flow.css"),
      viewSheet(),
      ownSheet("thread-slots.css"),
      ownSheet("thread-conversation.css"),
    ].join("\n");
    document.head.appendChild(sheet);
    const words =
      "## The badge\n\nIt took its **ink** and `the frame`.\n\nThen:\n\n- one\n- two\n\n```ts\nconst ink = 1;\n```\n\nAnd the last words";
    const proseOf = () => $('[data-conv-row="tail"] [data-row="preview"] .tr-conv__prose');
    try {
      // in the view: the view has told its newest turn, still at work with no reply yet
      const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW, live: true });
      const viewed = transcriptStream();
      const inView = threadOf([
        line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
        sessionLine(2, "c1"),
      ]);
      await mount(
        <Thread
          demo={demo}
          thread={{
            ...inView,
            reading: { ...inView.reading, stream: viewed } as TranscriptReading,
          }}
          working
        />,
      );
      act(() => viewed.heard(partial(words)));
      await settle();
      expect(proseOf()?.closest(".tr-conv")?.getAttribute("data-conv-state")).toBe("ready");
      const drawnInView = looksOf(proseOf());
      expect(drawnInView.length).toBeGreaterThan(6);
      viewed.dispose();
      act(() => root?.unmount());
      host?.remove();

      // no view: a spark whose run History holds no session of yet
      const stream = transcriptStream();
      const alone = threadOf([
        line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      ]);
      await mount(
        <Thread
          demo={createConversationDemo({ turns: 0, seed: 3, now: NOW })}
          thread={{ ...alone, reading: { ...alone.reading, stream } as TranscriptReading }}
          working
        />,
      );
      expect($(".tr-conv[data-conv-state]")).toBeNull();
      act(() => stream.heard(partial(words)));
      await settle();
      expect(looksOf(proseOf())).toEqual(drawnInView);
      // the view's root class over the reply's words alone, its layout taken off: no view is drawn, and nothing else of
      // the thread stands under it
      const scope = proseOf()?.closest<HTMLElement>(".tr-conv") ?? null;
      expect(scope).not.toBeNull();
      expect(scope?.hasAttribute("data-conv-state")).toBe(false);
      expect(scope?.closest('[data-row="preview"]')).not.toBeNull();
      expect(scope === null ? null : getComputedStyle(scope).display).toBe("block");
      expect($$(".tr-conv")).toHaveLength(1);
      stream.dispose();
    } finally {
      sheet.remove();
    }
  });

  it("a later conversation History holds no session of yet: the growing reply stands, though the view of the one before told its newest turn", async () => {
    // 2026-11-28 (S18, the baseline is the view's newest turn): the view tells its newest turn and never takes it back
    // as it goes. Folded, a fresh conversation whose run names no session yet has no view, and a message first held
    // then took the earlier conversation's newest turn as its baseline: Thinking… stood until the row landed
    const demo = createConversationDemo({ turns: 2, seed: 3, now: NOW });
    const stream = transcriptStream();
    const streamed = (thread: ReturnType<typeof threadOf>) => ({
      ...thread,
      reading: { ...thread.reading, stream } as TranscriptReading,
    });
    const before = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
      sessionLine(2, "c1"),
    ]);
    await mount(<Thread demo={demo} thread={streamed(before)} working />);
    expect($(".tr-conv")?.getAttribute("data-conv-state")).toBe("ready");
    expect($$('[data-conv-row="turn"]').length).toBeGreaterThan(0);

    // the spark starts a fresh conversation; folded, the reader holds its run's lines alone, and none names a session
    const next: SparkTranscriptRun = {
      runtimeRunId: "run-02",
      startedAt: new Date(NOW - 60_000).toISOString(),
      fresh: true,
    };
    const who = entry({
      spark: {
        session: { runtimeRunId: next.runtimeRunId, terminalSessionId: "pty-2", live: true },
      },
      row: { runtimeRunId: next.runtimeRunId, status: "working" },
    });
    const reading = transcriptReadingOf(
      [RUN, next],
      new Map([
        [
          next.runtimeRunId,
          [
            line("run", {
              seq: 1,
              at: next.startedAt,
              runtimeRunId: next.runtimeRunId,
              fresh: true,
            }),
          ],
        ],
      ]),
    );
    const spine = threadSpineOf(reading, false, next.runtimeRunId);
    expect(spine.chain).toEqual([]);
    const after = { reading, spine, facts: threadFactsOf({ entry: who, reading, spine }) };
    act(() => root?.render(<Thread demo={demo} thread={streamed(after)} who={who} working />));
    await settle();
    expect($(".tr-conv")).toBeNull();
    expect($('[data-conv-row="tail"] [data-row="thinking"]')).not.toBeNull();

    act(() => stream.heard(partial("The next conversation's first words", { run: "run-02" })));
    await settle();
    expect($('[data-conv-row="tail"] [data-row="preview"]')?.textContent).toContain(
      "The next conversation's first words",
    );
    expect($('[data-conv-row="tail"] [data-row="thinking"]')).toBeNull();
    stream.dispose();
  });

  it("a new spark's first reply stands while no view is drawn, still stands when the view first names its session with no reply, and leaves in the render that draws the row", async () => {
    // 2026-11-28 (S18 as amended, rule 1: a new session takes the message): the reply fell back to Thinking… in the
    // render the view first named the new session's turn, though its row had not landed
    const demo = createConversationDemo({ turns: 1, seed: 3, now: NOW, live: true });
    const stream = transcriptStream();
    const streamed = (thread: ReturnType<typeof threadOf>) => ({
      ...thread,
      reading: { ...thread.reading, stream } as TranscriptReading,
    });
    const runLine = line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true });
    const alone = threadOf([runLine]);
    expect(alone.spine.chain).toEqual([]);
    await mount(<Thread demo={demo} thread={streamed(alone)} working />);
    act(() => stream.heard(partial("The first words")));
    await settle();
    expect($(".tr-conv[data-conv-state]")).toBeNull();
    expect($('[data-conv-row="tail"] [data-row="preview"]')?.textContent).toContain(
      "The first words",
    );

    // the run names its session: the view is drawn, its newest turn still at work with no reply
    const held = threadOf([runLine, sessionLine(2, "c1")]);
    act(() => root?.render(<Thread demo={demo} thread={streamed(held)} working />));
    await settle();
    expect($(".tr-conv")?.getAttribute("data-conv-state")).toBe("ready");
    expect($('[data-conv-row="tail"] [data-row="preview"]')?.textContent).toContain(
      "The first words",
    );
    expect($('[data-conv-row="tail"] [data-row="thinking"]')).toBeNull();

    // the reply lands from History's service: the render that draws it draws no growing one
    act(() => demo.append("and then?"));
    await settle();
    expect(text()).toContain("and then?");
    expect($('[data-row="preview"]')).toBeNull();
    stream.dispose();
  });

  it("the caret follows the last words of the reply's last text block, and stands after no code block or table", async () => {
    // 2026-11-28 (DESIGN.md §8 "A reply as it arrives", amended): the view draws a list item's words as a paragraph
    // inside it, so a caret after the item stood on a line of its own under them; a table stands in a box of its own,
    // which the caret's `:not(table)` let through, and the caret stood under it. jsdom draws no layout: the rule's
    // own selectors are read from the sheet, and what each matches is asserted on the elements
    const sheet = readFileSync(join(here, "../src/chat/thread-slots.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//gu,
      "",
    );
    const rule = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].find(([, , body]) =>
      (body ?? "").includes('content: ""'),
    );
    const caret = (rule?.[1] ?? "").replace(/::after/gu, "").trim();
    expect(caret).not.toBe("");
    const stream = transcriptStream();
    const thread = threadOf([
      line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
    ]);
    await mount(
      <Thread
        demo={createConversationDemo({ turns: 0, seed: 3, now: NOW })}
        thread={{ ...thread, reading: { ...thread.reading, stream } as TranscriptReading }}
        working
      />,
    );
    const caretsIn = async (words: string) => {
      act(() => stream.heard(partial(words)));
      await settle();
      const prose = $('[data-conv-row="tail"] [data-row="preview"] .tr-conv__prose');
      expect(prose).not.toBeNull();
      return [...(prose?.querySelectorAll("*") ?? [])].filter((each) => each.matches(caret));
    };
    // a list that ends the reply: the last paragraph of its last item, nothing else
    const listed = await caretsIn("Then:\n\n- one\n- the last words");
    expect(listed.map((each) => `${each.tagName} ${each.textContent}`)).toEqual([
      "P the last words",
    ]);
    expect(listed[0]?.parentElement?.tagName).toBe("LI");
    // a paragraph, a heading and a quote that end it
    expect((await caretsIn("One.\n\nThe last words")).map((each) => each.tagName)).toEqual(["P"]);
    expect((await caretsIn("One.\n\n## The last words")).map((each) => each.tagName)).toEqual([
      "H2",
    ]);
    expect(
      (await caretsIn("One.\n\n> the last words")).map((each) => each.parentElement?.tagName),
    ).toEqual(["BLOCKQUOTE"]);
    // a table or a fenced code block that ends it: none
    expect(await caretsIn("One.\n\n| a | b |\n| - | - |\n| 1 | 2 |")).toEqual([]);
    expect(await caretsIn("One.\n\n```ts\nconst ink = 1;\n```")).toEqual([]);
    stream.dispose();
  });
});

describe("the lines at the thread's top, over the reading the window holds (threadTopOf)", () => {
  it("folded, an earlier conversation not read is behind the row, and says nothing of what History holds", () => {
    // 2026-11-27 (in the product's own top lines): folded, the reader holds the latest
    // conversation's lines alone, so an earlier one's runs name no session; read as unbound, they said "isn't in
    // History" at a new conversation's start, though History holds it
    const earlier: SparkTranscriptRun = {
      runtimeRunId: "run-00",
      startedAt: new Date(NOW - 3 * 60 * 60_000).toISOString(),
      fresh: true,
    };
    const reading = transcriptReadingOf(
      [earlier, RUN],
      new Map([
        [
          RUN.runtimeRunId,
          [
            line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
            sessionLine(2, "c2"),
          ],
        ],
      ]),
    );
    const who = entry({ row: { status: "working" } });
    const spine = threadSpineOf(reading, false, RUN.runtimeRunId);
    const facts = threadFactsOf({ entry: who, reading, spine });
    // the view has told the new conversation's first turn: its prompt, no reply yet
    const latest = {
      sessionId: "c2",
      turnKey: "t-1",
      firstAt: NOW - 30_000,
      replies: 0,
      lastReplyOrdinal: null,
      outcome: { state: "open" },
      running: true,
    } as unknown as ConversationLatest;
    const lines = threadTopOf({ entry: who, reading, spine, facts, latest });
    expect(lines.map((top) => top.line)).toEqual(["earlier"]);
    expect(lines[0]?.count).toBe(1);
  });

  it("after a clear, a later conversation does not start under the cleared line, with no view or one (S20.4 as amended 2026-11-28)", () => {
    // 2026-11-28 (S20.4 as amended): two conversations after the clear, folded, the later one live with no
    // reply yet. The line said the earlier conversations were cleared at the later one's start, beside "Earlier
    // conversations (1)", which holds a conversation that was not cleared
    const clearedAt = new Date(NOW - 5 * 60 * 60_000).toISOString();
    const second: SparkTranscriptRun = {
      runtimeRunId: "run-02",
      startedAt: new Date(NOW - 3 * 60 * 60_000).toISOString(),
      fresh: true,
    };
    const third: SparkTranscriptRun = {
      runtimeRunId: "run-03",
      startedAt: new Date(NOW - 60_000).toISOString(),
      fresh: true,
    };
    const who = entry({
      spark: {
        historyClearedAt: clearedAt,
        session: { runtimeRunId: third.runtimeRunId, terminalSessionId: "pty-3", live: true },
      },
      row: { runtimeRunId: third.runtimeRunId, status: "working" },
    });
    const thirdLines = (named: boolean) => [
      line("run", { seq: 1, at: third.startedAt, runtimeRunId: third.runtimeRunId, fresh: true }),
      ...(named ? [sessionLine(2, "c3")] : []),
    ];
    const latest = {
      sessionId: "c3",
      turnKey: "t-1",
      firstAt: NOW - 30_000,
      replies: 0,
      lastReplyOrdinal: null,
      outcome: { state: "open" },
      running: true,
    } as unknown as ConversationLatest;
    const topOf = (runs: readonly SparkTranscriptRun[], named: boolean) => {
      const reading = transcriptReadingOf(runs, new Map([[third.runtimeRunId, thirdLines(named)]]));
      const spine = threadSpineOf(reading, false, third.runtimeRunId);
      expect(spine.chain).toEqual(named ? ["c3"] : []);
      const facts = threadFactsOf({ entry: who, reading, spine });
      return threadTopOf({ entry: who, reading, spine, facts, latest: named ? latest : null }).map(
        (top) => top.line,
      );
    };
    // no view (its run names no session yet), and the view on its first turn with no reply
    expect(topOf([second, third], false)).toEqual(["earlier"]);
    expect(topOf([second, third], true)).toEqual(["earlier"]);
    // with the one conversation after the clear, the line stands while it holds no reply
    expect(topOf([third], false)).toEqual(["cleared"]);
    expect(topOf([third], true)).toEqual(["cleared"]);
  });

  it("after a clear, a later turn of the next conversation with no reply yet does not bring the cleared line back (S20.4 as amended 2026-11-28)", () => {
    // 2026-11-28 (S20.4 as amended): the line read the view's newest turn alone, so once the conversation after the
    // clear had its first reply, its next prompt brought the line back until that prompt's reply landed
    const clearedAt = NOW - 5 * 60 * 60_000;
    const who = entry({ spark: { historyClearedAt: new Date(clearedAt).toISOString() } });
    const { reading, spine, facts } = threadOf(
      [
        line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
        sessionLine(2, "c1"),
      ],
      who,
    );
    const told = (turnKey: string, firstAt: number, replies: number) =>
      ({
        sessionId: "c1",
        turnKey,
        firstAt,
        replies,
        lastReplyOrdinal: replies > 0 ? 7 : null,
        outcome: { state: replies > 0 ? "finished" : "open" },
        running: replies === 0,
      }) as unknown as ConversationLatest;
    const book = new ThreadBook();
    const topOf = (latest: ConversationLatest) => {
      book.noteLatest(latest);
      return threadTopOf({
        entry: who,
        reading,
        spine,
        facts,
        latest,
        repliedSince: (since) => book.repliedSince(spine.chain, since),
      }).map((top) => top.line);
    };
    // one conversation after the clear: t-1 with no reply, t-1 replied, t-2 with no reply, t-2 replied
    expect(topOf(told("t-1", NOW - 60_000, 0))).toEqual(["cleared"]);
    expect(topOf(told("t-1", NOW - 60_000, 1))).toEqual([]);
    expect(topOf(told("t-2", NOW - 30_000, 0))).toEqual([]);
    expect(topOf(told("t-2", NOW - 30_000, 1))).toEqual([]);
    // a reply told of a turn before a later clear stands for nothing after it
    const before = new ThreadBook();
    before.noteLatest(told("t-1", NOW - 60_000, 1));
    const later = entry({ spark: { historyClearedAt: new Date(NOW - 45_000).toISOString() } });
    expect(
      threadTopOf({
        entry: later,
        reading,
        spine,
        facts,
        latest: told("t-2", NOW - 30_000, 0),
        repliedSince: (since) => before.repliedSince(spine.chain, since),
      }).map((top) => top.line),
    ).toEqual(["cleared"]);
  });
});

describe("the book keeps the replies of the newest turns the view told (S20.4 as amended 2026-11-28)", () => {
  const told = (sessionId: string, firstAt: number | null, replies: number) =>
    ({
      sessionId,
      turnKey: "t-1",
      firstAt,
      replies,
      lastReplyOrdinal: replies > 0 ? 3 : null,
      outcome: { state: "finished" },
      running: false,
    }) as unknown as ConversationLatest;

  it("keeps a newest turn that held a reply by its session and its time, and a later turn with none takes nothing back", () => {
    const book = new ThreadBook();
    expect(book.noteLatest(null)).toBe(false);
    expect(book.noteLatest(told("c1", 1_000, 0))).toBe(false);
    expect(book.repliedSince(["c1"], Number.NEGATIVE_INFINITY)).toBe(false);
    expect(book.noteLatest(told("c1", 1_000, 1))).toBe(true);
    expect(book.noteLatest(told("c1", 1_000, 2))).toBe(false);
    expect(book.noteLatest(told("c1", 2_000, 0))).toBe(false);
    expect(book.repliedSince(["c1"], 1_000)).toBe(true);
    expect(book.repliedSince(["c1"], 1_001)).toBe(false);
    // only the sessions of the chain asked
    expect(book.repliedSince(["c2"], Number.NEGATIVE_INFINITY)).toBe(false);
    expect(book.repliedSince(["c2", "c1"], 500)).toBe(true);
    // a later turn's reply moves the time on; one with no time counts at or after any
    expect(book.noteLatest(told("c1", 3_000, 1))).toBe(true);
    expect(book.repliedSince(["c1"], 2_500)).toBe(true);
    expect(book.noteLatest(told("c2", null, 1))).toBe(true);
    expect(book.repliedSince(["c2"], Number.MAX_SAFE_INTEGER)).toBe(true);
  });
});

/** The demo's port, telling each turn the test has not let through without its replies: a turn still waiting for its
 * reply, as the view reads it (the demo writes every turn with one). */
function withholdingReplies(
  demo: ReturnType<typeof createConversationDemo>,
  whole: ReadonlySet<string>,
): ConversationSessionPort {
  const told = (turn: ConversationTurn): ConversationTurn =>
    whole.has(turn.key)
      ? turn
      : { ...turn, parts: turn.parts.filter((part) => part.kind !== "reply") };
  return {
    open(sessionId) {
      const client = demo.sessionPort.open(sessionId) as ConversationSessionClient;
      return {
        ...client,
        subscribeTurns: (id, handlers, options) =>
          client.subscribeTurns(
            id,
            {
              ...handlers,
              onSnapshot: (snapshot) =>
                handlers.onSnapshot?.({ ...snapshot, turns: snapshot.turns.map(told) }),
              onTurn: (turn) => handlers.onTurn?.(told(turn)),
            },
            options,
          ),
        turns: async (id, options, signal) => {
          const page = await client.turns(id, options, signal);
          return { ...page, turns: page.turns.map(told) };
        },
      };
    },
    close: (sessionId) => demo.sessionPort.close(sessionId),
  };
}

describe("the lines at the thread's top, as the view tells its newest turn (S20.4 as amended 2026-11-28)", () => {
  // 2026-11-28 (S20.4 as amended; DESIGN.md §8, the line "leaves when the next conversation has its first reply"): the
  // thread's top read a reply from the view's newest turn alone, so each later prompt of the conversation, a newest
  // turn with no reply yet, brought the line back at the thread's top until that turn's reply landed
  const earlier: SparkTranscriptRun = {
    runtimeRunId: "run-00",
    startedAt: new Date(NOW - 3 * 60 * 60_000).toISOString(),
    fresh: true,
  };
  const runLines = [
    line("run", { seq: 1, at: AT, runtimeRunId: RUN.runtimeRunId, fresh: true }),
    sessionLine(2, "c1"),
  ];
  const threadOver = (runs: readonly SparkTranscriptRun[], who: SparkEntry) => {
    const reading = transcriptReadingOf(
      runs,
      new Map([
        [
          earlier.runtimeRunId,
          [line("run", { seq: 1, at: earlier.startedAt, runtimeRunId: "run-00", fresh: true })],
        ],
        [RUN.runtimeRunId, runLines],
      ]),
    );
    const spine = threadSpineOf(reading, false, RUN.runtimeRunId);
    expect(spine.chain).toEqual(["c1"]);
    return { reading, spine, facts: threadFactsOf({ entry: who, reading, spine }) };
  };
  const SHAPES = [
    {
      line: "cleared",
      // the one conversation after the clear
      who: entry({ spark: { historyClearedAt: new Date(NOW - 5 * 60 * 60_000).toISOString() } }),
      runs: [RUN],
    },
    {
      line: "not-held",
      // an earlier conversation whose run names no session: History does not hold it
      who: entry(),
      runs: [earlier, RUN],
    },
  ] as const;

  it.each(SHAPES)(
    "the $line line stays gone at the conversation's next prompt once a turn of it held a reply",
    async ({ line: which, who, runs }) => {
      const demo = createConversationDemo({ turns: 1, seed: 3, now: NOW });
      const [first] = await turnsOf(demo, "c1");
      if (first === undefined) throw new Error("no turn");
      const whole = new Set<string>();
      const port = withholdingReplies(demo, whole);
      const drawn = () => $(`[data-row="honest"][data-honest="${which}"]`) !== null;
      await mount(
        <Thread demo={{ ...demo, sessionPort: port }} thread={threadOver(runs, who)} who={who} />,
      );
      expect($(".tr-conv")?.getAttribute("data-conv-state")).toBe("ready");
      // the conversation's first turn, no reply yet: the line stands
      expect(drawn()).toBe(true);

      // its reply lands: the line leaves
      whole.add(first.key);
      act(() => demo.reset());
      await settle();
      expect(drawn()).toBe(false);

      // the next prompt, its reply not yet in: the line does not come back
      act(() => demo.append("And the next one?"));
      await settle();
      expect(text()).toContain("And the next one?");
      expect(drawn()).toBe(false);
    },
  );
});

describe("the record's failed line, over the turns the view drew (S20.2 as amended 2026-11-27)", () => {
  const CHAIN = ["c1"];
  const failed = (at: number): ThreadFact => ({
    kind: "failed",
    key: `failed:run-01:${at}`,
    at,
    side: "none",
    words: "Vela couldn't finish — what happened is in Vela's terminal",
    session: "c1",
  });
  const turn = (key: string, firstAt: number, lastAt: number, state = "unknown", index = 0) => ({
    sessionId: "c1",
    turnKey: key,
    index,
    outcome: { state } as ConversationTurn["outcome"],
    tools: 0,
    mcp: [],
    firstAt,
    lastAt,
  });

  // 2026-11-27 (S20.2 as amended): this drew a line two spans hold after the FIRST of
  // them; the seam gives it to the later turn alone
  it("draws a line two turns' spans hold once, after the later of them", () => {
    const book = new ThreadBook();
    const first = turn("t-1", 1_000, 10_000);
    const second = turn("t-2", 9_000, 20_000, "unknown", 1);
    const facts = [failed(9_500)];
    book.noteTurn(first);
    book.noteTurn(second);
    expect(book.failedAfter(first, CHAIN, facts)).toEqual([]);
    expect(book.failedAfter(second, CHAIN, facts).map((fact) => fact.at)).toEqual([9_500]);
  });

  it("draws the line after the newest turn, still open, of an agent whose ends History does not record", () => {
    const book = new ThreadBook();
    const open = turn("t-1", 1_000, 2_000, "open");
    book.noteTurn(open);
    expect(book.failedAfter(open, CHAIN, [failed(60_000)]).map((fact) => fact.at)).toEqual([
      60_000,
    ]);
  });

  it("draws nothing after a turn whose end History's service says", () => {
    const book = new ThreadBook();
    const ended = turn("t-1", 1_000, 10_000, "failed");
    book.noteTurn(ended);
    expect(book.failedAfter(ended, CHAIN, [failed(5_000)])).toEqual([]);
    // a line written past its span stands as nothing either: History's own line said it
    expect(book.failedPlaces(CHAIN, [failed(30_000)]).items).toEqual([]);
  });

  it("places a line no drawn span holds as an item, once a turn at or before it is drawn", () => {
    const book = new ThreadBook();
    const late = failed(30_000);
    const early = failed(500);
    book.noteTurn(turn("t-1", 1_000, 10_000));
    const places = book.failedPlaces(CHAIN, [early, late]);
    expect(places.items.map((fact) => fact.at)).toEqual([30_000]);
    expect([...places.after.keys()]).toEqual([]);
  });
});
