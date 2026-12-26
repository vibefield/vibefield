// @vitest-environment happy-dom
/**
 * SA-7 (2026-12-24) — A SPARK'S CHAT OVER ANY VIEW, RUNNING (`SmallChat`; DESIGN.md §8 "A spark's chat, over any view"; §9
 * "The sparks' row's words"), beside Chat's own view in the one window both stand in, over a scripted feed. Which chat
 * stands is the store's (`frame/sparks/small-chat.ts`), driven by hand. The box it stands in, its growth, its keys and
 * where the caret goes back to are the frame's: a plain box stands for it here, which notes every key that reaches it and
 * whether something inside had taken it, as the frame's reads a key. What the chat looks like is the catalog's
 * (`SmallChatPreview`), its markup small-chat-view.test.tsx's, and Chat taking the thread chat-view.test.tsx's.
 */

import {
  AGENT_CATALOG,
  type AgentFieldRow,
  type AgentProviderSummary,
  type ComposeSparksSayParams,
  SPARK_PINS_RESOURCE,
  type SparkId,
  type SparkSummary,
} from "@vibefield/contracts";
import { FielddRpcError } from "@vibefield/fieldd-client";
import { createConversationDemo } from "@vibefield/rosetta-room/fixtures";
import { act, Profiler, type ReactElement, useLayoutEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ComposerPort } from "../src/chat/ChatComposer";
import { ChatView } from "../src/chat/ChatView";
import { useChatClock } from "../src/chat/chat-clock";
import type { CrewsDoor } from "../src/chat/crews-port";
import type { NightAgentsDoor } from "../src/chat/night-agents";
import { resetPendingSaysForTest } from "../src/chat/pending-says";
import { SmallChat } from "../src/chat/SmallChat";
import { pinsFullWords } from "../src/chat/spark-pins";
import { type SparksPort, startSparksFeed, threadOnScreen } from "../src/chat/sparks-feed";
import type { ThreadHistoryFeedLike } from "../src/chat/thread-history";
import { resetThreadKeepForTest, setThreadAct } from "../src/chat/thread-keep";
import type { ThreadPortsLike } from "../src/chat/thread-ports";
import { THREAD_WORDS } from "../src/chat/thread-words";
import { type CardTarget, cardTargets } from "../src/frame/cards/card-targets";
import { type Card, namedTextCardOf, pictureCardOf } from "../src/frame/cards/cards-model";
import type { FrameSurface } from "../src/frame/frame-surface";
import { SparkStarButton } from "../src/frame/SparkStarButton";
import {
  foldSmallChat,
  openSmallChat,
  resetSmallChatForTest,
  smallChatNow,
  useSmallChat,
} from "../src/frame/sparks/small-chat";
import { getStatusNotice, resetStatusLineForTest } from "../src/frame/status-line";
import { standConversationLayout } from "./conversation-layout";
import { NO_RUNS } from "./runs-door-fixture";
import {
  NO_TRANSCRIPTS,
  type ScriptedTranscripts,
  scriptedTranscripts,
  transcriptLine,
} from "./transcript-door-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// the thread is its own chunk: fetched once here, as the window fetches it at its first idle moment
beforeAll(async () => {
  await import("../src/chat/ThreadConversation");
});

const at = (minute: number): string => `2026-12-24T10:${String(minute).padStart(2, "0")}:00.000Z`;

/** An awake spark that has worked: `minute` is when it last did. */
function spark(name: string, minute: number, over: Partial<SparkSummary> = {}): SparkSummary {
  const id = `sp-${name.toLowerCase()}0001`;
  return {
    id,
    name,
    face: { seed: name.length * 977 },
    agent: AGENT_CATALOG[0].id,
    profiles: ["native"],
    thinksUnder: "native",
    folder: `/f/${name.toLowerCase()}`,
    createdAt: at(0),
    updatedAt: at(minute),
    turnedAt: at(minute),
    session: { runtimeRunId: `run-${id}`, terminalSessionId: `pty-${id}`, live: true },
    ...over,
  };
}

const VELA = spark("Vela", 9);
const JUNO = spark("Juno", 5);
const LYRA = spark("Lyra", 3);
/** Five more, all in the row: no room is left in it. */
const FIVE = ["Atlas", "Comet", "Draco", "Eris", "Fornax"].map((name, place) =>
  spark(name, 1, { pinnedAt: at(20 + place) }),
);

/** The board's row of an awake spark's own run. */
function run(of: SparkSummary, status: "idle" | "working" = "idle"): AgentFieldRow {
  return {
    runtimeRunId: `run-${of.id}`,
    spark: of.id,
    revision: 1,
    kind: AGENT_CATALOG[0].id,
    label: AGENT_CATALOG[0].label,
    tier: "managed",
    device: "dev-1",
    status,
    statusSince: of.updatedAt,
    stateChangedAt: of.updatedAt,
    createdAt: of.createdAt,
    alive: true,
    blockers: [],
  };
}

/** how often this Mac's agents were read, which fill a hello's starters */
let agentsRead = 0;
const PORT: ComposerPort & NightAgentsDoor = {
  profileSets: async () => [],
  models: async () => {
    throw new Error("no picker here");
  },
  providers: async (): Promise<AgentProviderSummary[]> => {
    agentsRead += 1;
    return [];
  },
};

/** fieldd as one window hears it: its sparks, whole at each change; what was said to one; and what a pin came to. */
function fieldd(listed: readonly SparkSummary[]) {
  let sparks = [...listed];
  let tell: (next: readonly SparkSummary[]) => void = () => undefined;
  let frame: (payload: unknown, kind: "snapshot" | "delta") => void = () => undefined;
  let revision = 0;
  const asked = {
    said: [] as ComposeSparksSayParams[],
    pinned: [] as [SparkId, boolean][],
    /** what the next pin is refused with; none, it is made */
    refusal: null as Error | null,
    /** a pin is answered once this settles */
    held: null as Promise<void> | null,
  };
  const elsewhere = async (): Promise<never> => {
    throw new Error("not asked here");
  };
  const door: SparksPort = {
    list: async () => sparks,
    watch: async (onFrame) => {
      frame = onFrame;
      onFrame({ revision, rows: listed.map((each) => run(each)) }, "snapshot");
      return () => undefined;
    },
    watchNeeds: async (onItems) => {
      onItems([]);
      return () => undefined;
    },
    watchSparks: async (onSparks) => {
      tell = onSparks;
      onSparks(sparks);
      return () => undefined;
    },
    onReconnected: () => () => undefined,
    pin: async (id, pinned) => {
      asked.pinned.push([id, pinned]);
      if (asked.held !== null) await asked.held;
      if (asked.refusal !== null) throw asked.refusal;
      sparks = sparks.map((each) =>
        each.id === id ? { ...each, pinnedAt: pinned ? at(40) : null } : each,
      );
      tell(sparks);
      const made = sparks.find((each) => each.id === id);
      if (made === undefined) throw new Error("no such spark");
      return made;
    },
    say: async (params) => {
      asked.said.push(params);
      return { spark: params.spark, requestId: params.requestId, queued: true, state: "queued" };
    },
    answer: elsewhere,
    open: elsewhere,
    pause: elsewhere,
    terminate: elsewhere,
  };
  return {
    door,
    asked,
    hears: (next: readonly SparkSummary[]) =>
      act(async () => {
        sparks = [...next];
        tell(sparks);
      }),
    /** the board's rows move */
    moves: (upserts: readonly AgentFieldRow[]) =>
      act(async () => {
        const since = revision;
        revision += 1;
        frame({ since, revision, upserts, removed: [] }, "delta");
      }),
  };
}

interface Doors {
  readonly transcripts?: ScriptedTranscripts["door"];
  readonly thread?: ThreadPortsLike;
  readonly crews?: CrewsDoor;
  readonly historyFeed?: ThreadHistoryFeedLike;
}

/** A key that reached the chat's box, and whether something inside had taken it. */
let heard: string[] = [];
/** What in the chat had the keyboard as it folded, read where the frame reads it, once that fold is drawn: the frame gives
 * the keyboard back to what had it before the chat only where the chat still has it then. */
let hadAsItFolded: Element | null = null;
/** the draft's caret, each time something put the keyboard anywhere: whether it was told to scroll nothing */
let focused: { readonly on: Element; readonly quiet: boolean }[] = [];

/** The last opening by hand, as the frame counts them for the caret: a chat that opens by itself, as a spark just made's
 * does, moves it by nothing. */
let byHand = 0;
function openByHand(id: SparkId): void {
  openSmallChat(id, null);
  const now = smallChatNow();
  if (now?.open) byHand = now.seq;
}

/** how often the window drew Chat's own view, on the screen or hidden */
let chatDrawn = 0;

/** The window: Chat's own view, mounted whatever the view is, as the frame keeps it, and, in any other, the chat that
 * stands over it in the frame's box, out of reach while it is folded or `covered`, as Settings covers it. The frame owns
 * the one open surface. A star of Vela's stands by, as the row's does. */
function Window({
  view,
  doors,
  covered,
}: {
  view: "chat" | "canvas";
  doors: Doors;
  covered: boolean;
}): ReactElement {
  const small = useSmallChat();
  const [surface, setSurface] = useState<FrameSurface | null>(null);
  const box = useRef<HTMLElement>(null);
  const folded = small?.open === false;
  useLayoutEffect(() => {
    const on = document.activeElement;
    if (folded) hadAsItFolded = box.current?.contains(on) === true ? on : null;
  }, [folded]);
  const handed = {
    port: PORT,
    agents: PORT,
    runs: NO_RUNS,
    surface,
    onSurfaceChange: setSurface,
    transcripts: doors.transcripts ?? NO_TRANSCRIPTS,
    thread: doors.thread,
    crews: doors.crews,
    historyFeed: doors.historyFeed,
  };
  return (
    <>
      <SparkStarButton
        spark={VELA.id}
        name={VELA.name}
        seed={VELA.face.seed}
        status="ready"
        size={30}
        onOpen={openByHand}
      />
      <div data-view="chat">
        <Profiler id="chat" onRender={() => (chatDrawn += 1)}>
          <ChatView active={view === "chat"} {...handed} />
        </Profiler>
      </div>
      {view === "chat" || small === null ? null : (
        <section
          ref={box}
          data-box=""
          inert={!small.open || covered}
          onKeyDown={(event) =>
            heard.push(event.defaultPrevented ? `${event.key}, taken` : event.key)
          }
        >
          <SmallChat
            spark={small.spark}
            active={small.open && !covered}
            folded={!small.open}
            openings={byHand}
            onMinimize={foldSmallChat}
            onOpenInChat={() => show("chat")}
            {...handed}
          />
        </section>
      )}
    </>
  );
}

let root: Root | null = null;
let host: HTMLElement | null = null;
let stop: (() => void) | null = null;
let standing: Doors = {};
let unlay: (() => void) | null = null;

function show(view: "chat" | "canvas", covered = false): void {
  root?.render(<Window view={view} doors={standing} covered={covered} />);
}

async function settle(): Promise<void> {
  for (let round = 0; round < 6; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function until(come: () => boolean): Promise<void> {
  for (let round = 0; round < 60 && !come(); round += 1) await settle();
  expect(come()).toBe(true);
}

/** The window on Canvas, where Chat was last on the newest of `sparks`. */
async function stand(sparks: readonly SparkSummary[], doors: Doors = {}) {
  const field = fieldd(sparks);
  stop = startSparksFeed(field.door);
  standing = doors;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => show("chat"));
  await settle();
  await act(async () => show("canvas"));
  await settle();
  return field;
}

const realFocus = HTMLElement.prototype.focus;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  stop?.();
  stop = null;
  unlay?.();
  unlay = null;
  HTMLElement.prototype.focus = realFocus;
  heard = [];
  hadAsItFolded = null;
  focused = [];
  agentsRead = 0;
  byHand = 0;
  chatDrawn = 0;
  resetPendingSaysForTest();
  resetThreadKeepForTest();
  resetSmallChatForTest();
  resetStatusLineForTest();
});

const $ = (selector: string): HTMLElement => {
  const found = host?.querySelector<HTMLElement>(selector) ?? null;
  if (found === null) throw new Error(`nothing is ${selector}`);
  return found;
};
const there = (selector: string): boolean => (host?.querySelector(selector) ?? null) !== null;

async function open(id: SparkId): Promise<void> {
  await act(async () => openByHand(id));
  await settle();
}
/** A chat that opens by itself, as a spark just made in another view opens its own. */
async function comes(id: SparkId): Promise<void> {
  await act(async () => openSmallChat(id, null));
  await settle();
}
async function fold(): Promise<void> {
  await act(async () => foldSmallChat());
  await settle();
}

/** The composers in the page, each by the place it stands in and what is written in it. */
const drafts = (): string[] =>
  [...(host?.querySelectorAll<HTMLElement>(".vf-chat-input") ?? [])].map(
    (input) =>
      `${input.closest(".vf-small-chat") === null ? "Chat" : "small"}: ${input.textContent}`,
  );
const draft = (): HTMLElement => $(".vf-small-chat .vf-chat-input");
/** Whose chat stands over the view, by the name in its head; null while its box is empty. */
const headName = (): string | null =>
  host?.querySelector(".vf-small-chat-head .vf-chat-thread-name")?.textContent ?? null;
const status = (): string => $(".vf-small-chat-status").textContent ?? "";

function type(field: HTMLElement, text: string): void {
  act(() => {
    field.focus();
    field.textContent = "";
    const node = document.createTextNode(text);
    field.append(node);
    const range = document.createRange();
    range.setStart(node, node.length);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** A key goes down on what has the keyboard, or again while it is held; answers whether something took it. */
async function press(key: string, repeat = false): Promise<boolean> {
  const event = new KeyboardEvent("keydown", { key, repeat, bubbles: true, cancelable: true });
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  await settle();
  return event.defaultPrevented;
}

/** A press with the pointer, each of its events drawn before the next, as a browser's are. Unless something keeps it from
 * doing so, a browser gives the keyboard to the button under it. */
async function pressOn(selector: string): Promise<void> {
  const on = $(selector);
  const init = { bubbles: true, cancelable: true };
  await act(async () => void on.dispatchEvent(new PointerEvent("pointerdown", init)));
  await act(async () => {
    if (on.dispatchEvent(new MouseEvent("mousedown", init))) on.focus();
  });
  await act(async () => on.click());
  await settle();
}

async function pressAct(name: string): Promise<void> {
  await act(async () => $(`.vf-small-chat-acts button[aria-label="${name}"]`).click());
  await settle();
}

describe('one thread in the window (DESIGN.md §8 "A spark\'s chat, over any view")', () => {
  it("mounts one composer whatever stands: Chat's, the chat's over another view, folded, turned to another spark, and Chat's again", async () => {
    await stand([VELA, JUNO]);
    type($(".vf-chat-input"), "carry on");
    expect(drafts()).toEqual(["Chat: carry on"]);
    // the spark Chat was last on: her half-written message is there
    await open(VELA.id);
    expect(drafts()).toEqual(["small: carry on"]);
    await fold();
    expect(drafts()).toEqual(["small: carry on"]);
    // another spark's star turns it in place, to that spark's own draft
    await open(VELA.id);
    const box = $(".vf-small-chat");
    await open(JUNO.id);
    expect([headName(), drafts()]).toEqual(["Juno", ["small: "]]);
    expect([$(".vf-small-chat"), box.dataset.spark]).toEqual([box, JUNO.id]);
    type(draft(), "and you");
    await open(VELA.id);
    expect(drafts()).toEqual(["small: carry on"]);
    await act(async () => show("chat"));
    await settle();
    expect(drafts()).toEqual(["Chat: carry on"]);
  });

  it("takes the conversation from the hidden Chat: its session is let go once and taken once, and a fold keeps it", async () => {
    unlay = standConversationLayout();
    const transcripts = scriptedTranscripts();
    transcripts.keep(
      VELA.id,
      [{ runtimeRunId: `run-${VELA.id}`, startedAt: at(1), fresh: true }],
      new Map([[`run-${VELA.id}`, [transcriptLine(2, "session", at(1), { session: "c1" })]]]),
    );
    const demo = createConversationDemo({ turns: 2, seed: 5 });
    const leases: string[] = [];
    const thread: ThreadPortsLike = {
      assets: demo.assets,
      sessionPort: {
        open: (id) => {
          leases.push("open");
          return demo.sessionPort.open(id);
        },
        close: (id) => {
          leases.push("close");
          demo.sessionPort.close(id);
        },
      },
    };
    await stand([VELA], { transcripts: transcripts.door, thread });
    expect(leases).toEqual(["open"]);
    await open(VELA.id);
    expect(leases).toEqual(["open", "close", "open"]);
    const flow = $(".vf-small-chat .tr-conv");
    expect(flow.querySelectorAll('[data-conv-row="turn"]')).toHaveLength(2);
    // folded and opened again it is the same conversation, where it was scrolled to, with what was half written
    const scroller = $(".vf-small-chat .tr-conv__scroll");
    type(draft(), "half a sen");
    scroller.scrollTop = 120;
    await fold();
    await open(VELA.id);
    expect($(".vf-small-chat .tr-conv__scroll")).toBe(scroller);
    expect(scroller.scrollTop).toBe(120);
    expect(drafts()).toEqual(["small: half a sen"]);
    expect(leases).toEqual(["open", "close", "open"]);
  });

  it("shows Chat its own thread unread: Chat, last on Lyra, shown with Juno's chat open is on Juno, and Lyra has not been read", async () => {
    const lyra = { ...LYRA, updatedAt: at(12) };
    const field = await stand([lyra, JUNO]);
    await field.moves([run(lyra, "working")]);
    await open(JUNO.id);
    expect(threadOnScreen()).toBe(JUNO.id);
    // her turn ends while nobody looks
    await field.moves([run(lyra)]);
    await pressAct("Open in Chat");
    expect($(".vf-chat-thread").getAttribute("aria-label")).toBe("Juno's thread");
    expect(smallChatNow()).toBeNull();
    expect(threadOnScreen()).toBe(JUNO.id);
    expect($(`.vf-chat-row[data-spark="${LYRA.id}"] .vf-chat-row-dot`).dataset.mark).toBe("unread");
  });

  it("says that a conversation isn't available while History's service is down, as Chat does", async () => {
    await stand([VELA], {
      historyFeed: ({ children }) => children("failed", async () => undefined),
    });
    await open(VELA.id);
    expect($('.vf-small-chat [data-row="unavailable"]').textContent).toContain(
      THREAD_WORDS.unavailable("Vela"),
    );
  });

  it("reads nothing while it is folded, and neither does the Chat hidden behind it", async () => {
    let held: SparkId[] = [];
    const crews: CrewsDoor = {
      watch: async (id) => {
        held = [...held, id];
        return () => {
          held = held.filter((each) => each !== id);
        };
      },
      onReconnected: () => () => undefined,
    };
    await stand([VELA, JUNO], { crews });
    expect([held, threadOnScreen()]).toEqual([[], null]);
    await open(JUNO.id);
    expect([held, threadOnScreen()]).toEqual([[JUNO.id], JUNO.id]);
    await fold();
    expect([held, threadOnScreen()]).toEqual([[], null]);
  });
});

describe("what a letter costs", () => {
  it("draws nothing of the Chat hidden behind it, though the thread is Chat's own too", async () => {
    await stand([VELA, JUNO]);
    await open(VELA.id);
    type(draft(), "h");
    chatDrawn = 0;
    type(draft(), "ha");
    type(draft(), "hal");
    expect([drafts(), chatDrawn]).toEqual([["small: hal"], 0]);
    // what Chat does draw of the thread, its Wake, it hears
    act(() => setThreadAct(VELA.id, { state: "busy" }));
    expect(chatDrawn).toBe(1);
  });
});

describe("whose chat it is", () => {
  it("lets go of a spark the list held and no longer holds, and shows nobody else", async () => {
    const field = await stand([VELA, JUNO]);
    await open(JUNO.id);
    expect(headName()).toBe("Juno");
    await field.hears([VELA]);
    expect(smallChatNow()).toBeNull();
    expect(there(".vf-small-chat")).toBe(false);
    // the hidden Chat has its own thread again
    expect(drafts()).toEqual(["Chat: "]);
  });

  it("lets go of one that leaves while it is folded, too", async () => {
    const field = await stand([VELA, JUNO]);
    await open(JUNO.id);
    await fold();
    await field.hears([VELA]);
    expect(smallChatNow()).toBeNull();
  });

  it("keeps its spark and the draft while the feed starts again, which holds no list for a moment", async () => {
    await stand([VELA, JUNO]);
    await open(JUNO.id);
    type(draft(), "half a sen");
    await act(async () => stop?.());
    expect($(".vf-small-chat").childElementCount).toBe(0);
    expect(smallChatNow()?.spark).toBe(JUNO.id);
    await act(async () => {
      stop = startSparksFeed(fieldd([VELA, JUNO]).door);
    });
    await settle();
    expect([smallChatNow()?.spark, headName(), drafts()]).toEqual([
      JUNO.id,
      "Juno",
      ["small: half a sen"],
    ]);
  });

  it("waits in an empty box for a spark the list has not held yet, as one just made, then stands its hello", async () => {
    const field = await stand([VELA]);
    await comes("sp-nova0001");
    // a reading without it changes nothing: it has not come yet
    await field.hears([{ ...VELA, updatedAt: at(11) }]);
    expect(smallChatNow()?.spark).toBe("sp-nova0001");
    expect($(".vf-small-chat").dataset.spark).toBe("sp-nova0001");
    expect($(".vf-small-chat").childElementCount).toBe(0);
    expect([drafts(), agentsRead]).toEqual([[], 0]);
    const nova = spark("Nova", 12, { turnedAt: null });
    await field.moves([run(nova)]);
    await field.hears([VELA, nova]);
    await settle();
    expect(headName()).toBe("Nova");
    expect(there('.vf-small-chat .vf-chat-flow [data-row="hello"]')).toBe(true);
    // its starters are filled from this Mac's agents, and one pressed is sent as Send sends
    expect(agentsRead).toBe(1);
    const [starter] = $(".vf-small-chat").querySelectorAll<HTMLElement>(".vf-chat-starter");
    await act(async () => starter?.click());
    await settle();
    expect(field.asked.said.map((each) => [each.spark, each.text])).toEqual([
      [nova.id, starter?.textContent],
    ]);
    // it is held now: gone, it is let go
    await field.hears([VELA]);
    expect(smallChatNow()).toBeNull();
  });
});

describe("the caret, opened by hand", () => {
  const watchFocus = (): void => {
    HTMLElement.prototype.focus = function focus(this: HTMLElement, options?: FocusOptions) {
      focused.push({ on: this, quiet: options?.preventScroll === true });
      realFocus.call(this, options);
    };
  };

  it("stands in the draft at each opening, scrolling nothing, and at no other moment", async () => {
    await stand([VELA, JUNO]);
    watchFocus();
    await open(VELA.id);
    expect(document.activeElement).toBe(draft());
    expect(focused).toEqual([{ on: draft(), quiet: true }]);
    // folded, and opened again
    await fold();
    act(() => (document.activeElement as HTMLElement).blur());
    await open(VELA.id);
    expect(document.activeElement).toBe(draft());
    // turned to another spark: her own draft
    act(() => (document.activeElement as HTMLElement).blur());
    await open(JUNO.id);
    expect([headName(), document.activeElement]).toEqual(["Juno", draft()]);
    // nothing else puts it there: a view drawn again, or Settings closed from over the chat
    act(() => (document.activeElement as HTMLElement).blur());
    for (const covered of [false, true, false]) {
      await act(async () => show("canvas", covered));
      await settle();
    }
    expect(document.activeElement).toBe(document.body);
  });

  it("comes as soon as there is a draft to hold it", async () => {
    const field = await stand([VELA]);
    const nova = spark("Nova", 12, { turnedAt: null });
    // the frame's own door opens none by hand before its row is read; the chat asks for no such order
    await open(nova.id);
    expect(document.activeElement).toBe(document.body);
    await field.hears([VELA, nova]);
    expect(document.activeElement).toBe(draft());
  });

  it("stays where you were writing when a chat opens by itself, as a spark just made's does, until you open it", async () => {
    const field = await stand([VELA]);
    const nova = spark("Nova", 12, { turnedAt: null });
    await open(VELA.id);
    act(() => $(".vf-spark-star").focus());
    await comes(nova.id);
    await field.hears([VELA, nova]);
    expect([headName(), document.activeElement]).toEqual(["Nova", $(".vf-spark-star")]);
    await fold();
    await open(nova.id);
    expect(document.activeElement).toBe(draft());
  });

  it("sends nothing of a kept draft while Return is held on the star that opens it, and sends it once at a fresh Return", async () => {
    const field = await stand([VELA]);
    await open(VELA.id);
    type(draft(), "ship it when");
    await fold();
    act(() => $(".vf-spark-star").focus());
    await press("Enter");
    expect(smallChatNow()?.open).toBe(true);
    expect(document.activeElement).toBe(draft());
    for (let held = 0; held < 4; held += 1) expect(await press("Enter", true)).toBe(true);
    expect(field.asked.said).toEqual([]);
    expect(drafts()).toEqual(["small: ship it when"]);
    await press("Enter");
    expect(field.asked.said.map((each) => [each.spark, each.text])).toEqual([
      [VELA.id, "ship it when"],
    ]);
  });

  it("types nothing into it while Space is held on the star", async () => {
    await stand([VELA]);
    await open(VELA.id);
    type(draft(), "ship it when");
    await fold();
    act(() => $(".vf-spark-star").focus());
    await press(" ");
    expect(document.activeElement).toBe(draft());
    // each is taken before the draft hears it, so the browser types none
    for (let held = 0; held < 4; held += 1) expect(await press(" ", true)).toBe(true);
    expect(heard).toEqual([]);
    // let go and pressed anew it is the draft's own
    expect(await press(" ")).toBe(false);
  });
});

describe("Pin and Unpin", () => {
  it("pins its spark and takes the pin off, and says nothing of it", async () => {
    const field = await stand([VELA]);
    await open(VELA.id);
    await pressAct("Pin");
    expect(field.asked.pinned).toEqual([[VELA.id, true]]);
    await pressAct("Unpin");
    expect(field.asked.pinned).toEqual([
      [VELA.id, true],
      [VELA.id, false],
    ]);
    expect(there('.vf-small-chat-acts button[aria-label="Pin"]')).toBe(true);
    expect(status()).toBe("Ready");
  });

  it("asks for nothing with five pinned: it says so in the status's place, to a reader too, until the next act", async () => {
    const field = await stand([VELA, JUNO, ...FIVE]);
    const full = pinsFullWords("Vela");
    await open(VELA.id);
    await pressAct("Pin");
    expect(field.asked.pinned).toEqual([]);
    expect(status()).toBe(full);
    expect($(".vf-small-chat-status").dataset.tone).toBe("attention");
    expect($('.vf-small-chat-status [role="status"]').textContent).toBe(full);
    // Pin stays a press, answered again
    await pressAct("Pin");
    expect(status()).toBe(full);
    // a message sent is the thread's next act
    type(draft(), "never mind");
    await press("Enter");
    expect(field.asked.said).toHaveLength(1);
    expect(status()).toBe("Ready");
    // it is said of this opening alone: not of another spark, nor of this one opened again
    await pressAct("Pin");
    expect(status()).toBe(full);
    for (const turn of [open, comes]) {
      await turn(JUNO.id);
      expect([headName(), status()]).toEqual(["Juno", "Ready"]);
      await open(VELA.id);
      expect(status()).toBe("Ready");
      await pressAct("Pin");
      expect(status()).toBe(full);
    }
    await fold();
    await open(VELA.id);
    expect(status()).toBe("Ready");
  });

  it("says the same of a sixth pin that fieldd refuses, and any other refusal in fieldd's own words", async () => {
    const field = await stand([VELA]);
    await open(VELA.id);
    // five were pinned from another screen, and this window has not heard it yet
    field.asked.refusal = new FielddRpcError(
      "RESOURCE_EXHAUSTED",
      "at most 5 sparks can be pinned",
      false,
      { resource: SPARK_PINS_RESOURCE, limit: 5 },
    );
    await pressAct("Pin");
    expect(status()).toBe(pinsFullWords("Vela"));
    field.asked.refusal = new FielddRpcError("UNAVAILABLE", "the sparks' records can't be read");
    await pressAct("Pin");
    expect(status()).toBe("Couldn't pin Vela: the sparks' records can't be read");
    // another full bound on the same call is not the row's
    field.asked.refusal = new FielddRpcError("RESOURCE_EXHAUSTED", "too much is waiting");
    await pressAct("Pin");
    expect(status()).toBe("Couldn't pin Vela: too much is waiting");
    // the next press clears it as it is made
    field.asked.refusal = null;
    await pressAct("Pin");
    expect(status()).toBe("Ready");
    field.asked.refusal = new FielddRpcError("UNAVAILABLE", "the sparks' records can't be read");
    await pressAct("Unpin");
    expect(status()).toBe("Couldn't unpin Vela: the sparks' records can't be read");
  });

  it("says that the row is full only while it is: until there is room, or the spark is in it, from another screen", async () => {
    const field = await stand([VELA, ...FIVE]);
    const full = pinsFullWords("Vela");
    await open(VELA.id);
    for (const [now, offered] of [
      [[VELA, ...FIVE.slice(1)], "Pin"],
      [[{ ...VELA, pinnedAt: at(45) }, ...FIVE.slice(1)], "Unpin"],
    ] as const) {
      await field.hears([VELA, ...FIVE]);
      await pressAct("Pin");
      expect(status()).toBe(full);
      await field.hears(now);
      expect(status()).toBe("Ready");
      expect(there(`.vf-small-chat-acts button[aria-label="${offered}"]`)).toBe(true);
    }
    // fieldd says it of a sixth before this window has heard of the five: it stands as they come, and goes with one
    await field.hears([VELA]);
    field.asked.refusal = new FielddRpcError("RESOURCE_EXHAUSTED", "at most 5", false, {
      resource: SPARK_PINS_RESOURCE,
      limit: 5,
    });
    await pressAct("Pin");
    await field.hears([VELA, ...FIVE]);
    expect(status()).toBe(full);
    await field.hears([VELA, ...FIVE.slice(1)]);
    expect(status()).toBe("Ready");
    // any other refusal is not about the row, and stands until the next act
    field.asked.refusal = new FielddRpcError("UNAVAILABLE", "the sparks' records can't be read");
    await pressAct("Pin");
    await field.hears([VELA, ...FIVE]);
    await field.hears([VELA]);
    expect(status()).toBe("Couldn't pin Vela: the sparks' records can't be read");
  });

  it.each([
    ["folded", fold],
    ["gone to Chat", () => pressAct("Open in Chat")],
  ])(
    "says an answer that comes once the chat is %s on the status line, where it is still seen",
    async (_, goes) => {
      const field = await stand([VELA]);
      field.asked.refusal = new FielddRpcError("UNAVAILABLE", "the sparks' records can't be read");
      let answer: () => void = () => undefined;
      field.asked.held = new Promise((resolve) => {
        answer = resolve;
      });
      await open(VELA.id);
      await pressAct("Pin");
      await goes();
      expect(getStatusNotice()).toBeNull();
      await act(async () => answer());
      await settle();
      expect(getStatusNotice()?.text).toBe("Couldn't pin Vela: the sparks' records can't be read");
    },
  );

  it("asks once while an answer is on its way, and says one that comes once another spark has its place on the status line", async () => {
    const field = await stand([VELA, JUNO]);
    field.asked.refusal = new FielddRpcError("UNAVAILABLE", "the sparks' records can't be read");
    for (const turn of [open, comes]) {
      let answer: () => void = () => undefined;
      field.asked.held = new Promise((resolve) => {
        answer = resolve;
      });
      field.asked.pinned.length = 0;
      await open(VELA.id);
      await pressAct("Pin");
      await pressAct("Pin");
      expect(field.asked.pinned).toEqual([[VELA.id, true]]);
      await turn(JUNO.id);
      await act(async () => answer());
      await settle();
      // never in Juno's head
      expect([headName(), status()]).toEqual(["Juno", "Ready"]);
      expect(getStatusNotice()?.text).toBe("Couldn't pin Vela: the sparks' records can't be read");
      act(() => resetStatusLineForTest());
    }
  });
});

describe("what is open in it keeps its own Escape", () => {
  it("folds the profile under the name first, and the next one is the box's", async () => {
    await stand([VELA]);
    await open(VELA.id);
    await act(async () => $(".vf-small-chat .vf-spark-name-door").click());
    expect(there(".vf-small-chat-words .vf-spark-profile")).toBe(true);
    await press("Escape");
    expect(there(".vf-spark-profile")).toBe(false);
    expect(heard).toEqual([]);
    await press("Escape");
    expect(heard).toEqual(["Escape"]);
  });

  it("folds @'s list first, and the next one gives the keyboard back and is the box's", async () => {
    await stand([VELA]);
    await open(VELA.id);
    type(draft(), "ask @");
    await settle();
    expect(there(".vf-small-chat .vf-chat-at")).toBe(true);
    await press("Escape");
    expect(there(".vf-chat-at")).toBe(false);
    expect(heard).toEqual([]);
    await press("Escape");
    expect(heard).toEqual(["Escape"]);
    expect(document.activeElement).toBe(document.body);
  });

  it("closes an enlarged picture first, and the box hears that press as taken", async () => {
    unlay = standConversationLayout();
    const transcripts = scriptedTranscripts();
    transcripts.keep(
      VELA.id,
      [{ runtimeRunId: `run-${VELA.id}`, startedAt: at(1), fresh: true }],
      new Map([[`run-${VELA.id}`, [transcriptLine(2, "session", at(1), { session: "c1" })]]]),
    );
    const demo = createConversationDemo({ turns: 6, seed: 9, media: true });
    await stand([VELA], {
      transcripts: transcripts.door,
      thread: { sessionPort: demo.sessionPort, assets: demo.assets },
    });
    await open(VELA.id);
    const picture = $(".vf-small-chat .tr-conv-media button");
    await act(async () => {
      picture.focus();
      picture.click();
    });
    // its code comes with the first press
    await until(() => document.querySelector('[role="dialog"]') !== null);
    expect(document.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(true);
    await press("Escape");
    await until(() => document.querySelector('[role="dialog"]') === null);
    expect(heard).not.toContain("Escape");
    expect(smallChatNow()?.open).toBe(true);
    heard = [];
    act(() => draft().focus());
    await press("Escape");
    expect(heard).toEqual(["Escape"]);
  }, 20_000);
});

describe("folded, nothing goes on in it unseen", () => {
  it("says no times by the clock", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      await stand([VELA]);
      const others = vi.getTimerCount();
      await open(VELA.id);
      expect(vi.getTimerCount()).toBe(others + 1);
      await fold();
      expect(vi.getTimerCount()).toBe(others);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads none of this Mac's agents for a hello, until it is opened", async () => {
    const field = await stand([VELA]);
    const nova = spark("Nova", 12, { turnedAt: null });
    await open(nova.id);
    await fold();
    await field.moves([run(nova)]);
    await field.hears([VELA, nova]);
    expect([headName(), agentsRead]).toEqual(["Nova", 0]);
    await open(nova.id);
    expect(agentsRead).toBe(1);
  });

  it("stands as its fold drew it, whatever its spark and other agents do, and says the news as it opens", async () => {
    const field = await stand([VELA, JUNO]);
    await open(VELA.id);
    const before = status();
    await fold();
    await field.moves([run(VELA, "working"), run(JUNO, "working")]);
    expect(status()).toBe(before);
    await open(VELA.id);
    expect(status()).not.toBe(before);
    expect(status()).toBe("Thinking");
  });

  it("goes on drawing under Settings, where it is still seen", async () => {
    const field = await stand([VELA]);
    await open(VELA.id);
    await act(async () => show("canvas", true));
    await field.moves([run(VELA, "working")]);
    expect(status()).toBe("Thinking");
  });

  it("pauses a video", async () => {
    await stand([VELA]);
    await open(VELA.id);
    const video = document.createElement("video");
    const pause = vi.fn();
    video.pause = pause;
    $(".vf-small-chat .vf-chat-flow").append(video);
    expect(pause).not.toHaveBeenCalled();
    await fold();
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it("folds @'s list, which is the window's open surface, and does not bring it back", async () => {
    await stand([VELA]);
    await open(VELA.id);
    type(draft(), "ask @");
    await settle();
    expect(there(".vf-chat-at")).toBe(true);
    await fold();
    expect(there(".vf-chat-at")).toBe(false);
    await open(VELA.id);
    expect(there(".vf-chat-at")).toBe(false);
    expect(drafts()).toEqual(["small: ask @"]);
  });

  it.each([
    ["the message", async () => undefined, ".vf-chat-input"],
    [
      "the spark's name, by the keyboard",
      async () => act(() => $(".vf-small-chat .vf-spark-name-door").focus()),
      ".vf-spark-name-door",
    ],
    [
      "its profile's card",
      () => pressOn(".vf-small-chat .vf-spark-name-door"),
      ".vf-spark-profile",
    ],
  ])(
    "still has the keyboard as the fold is drawn, on %s, for the frame to give back",
    async (_, goes, on) => {
      await stand([VELA]);
      await open(VELA.id);
      await goes();
      const holds = $(`.vf-small-chat ${on}`);
      expect(document.activeElement).toBe(holds);
      await fold();
      expect(hadAsItFolded).toBe(holds);
    },
  );

  it("has it on the name after a press on the name and one on Minimize, which folds the card first", async () => {
    await stand([VELA]);
    await open(VELA.id);
    await pressOn(".vf-small-chat .vf-spark-name-door");
    expect(there(".vf-spark-profile")).toBe(true);
    const name = $(".vf-small-chat .vf-spark-name-door");
    await pressOn('.vf-small-chat-acts button[aria-label="Minimize"]');
    expect(smallChatNow()?.open).toBe(false);
    expect(hadAsItFolded).toBe(name);
  });

  it("takes the profile's card with it, which would go on taking the window's Escape", async () => {
    await stand([VELA]);
    await open(VELA.id);
    await act(async () => $(".vf-small-chat .vf-spark-name-door").click());
    expect(there(".vf-spark-profile")).toBe(true);
    await fold();
    expect(there(".vf-spark-profile")).toBe(false);
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await press("Escape")).toBe(false);
  });
});

describe("the clock a chat's times are said by", () => {
  it("is read as the chat shows and each half minute while it does, and stands while it is hidden", () => {
    vi.useFakeTimers({ now: Date.parse(at(0)) });
    try {
      let said = 0;
      function Reads({ active }: { active: boolean }): null {
        said = useChatClock(active);
        return null;
      }
      host = document.createElement("div");
      root = createRoot(host);
      const passes = (seconds: number): void =>
        act(() => void vi.advanceTimersByTime(seconds * 1000));
      act(() => root?.render(<Reads active />));
      expect(said).toBe(Date.parse(at(0)));
      passes(60);
      expect(said).toBe(Date.parse(at(1)));
      act(() => root?.render(<Reads active={false} />));
      passes(180);
      expect(said).toBe(Date.parse(at(1)));
      act(() => root?.render(<Reads active />));
      expect(said).toBe(Date.parse(at(4)));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a card over the thread (DESIGN.md §8 "Chat\'s composer", A card from the hand)', () => {
  const text = (paste: string): Card =>
    namedTextCardOf(
      paste,
      { title: "Ship it", body: paste },
      { id: "t1", origin: { view: "history", place: "rosetta", how: "copy" }, at: 0 },
    );
  const PICTURE = pictureCardOf(
    { title: "Snapshot", width: 1440, height: 900, src: "vibefield-still:one" },
    { id: "p1", origin: { view: "canvas", how: "snapshot" }, at: 0 },
  );
  const THREAD = new DOMRect(800, 56, 440, 600);
  const COMPOSER = new DOMRect(812, 592, 416, 52);
  /** over what was said, far from the composer */
  const POINT = { x: 1000, y: 200 } as const;

  const box = (selector: string, rect: DOMRect): HTMLElement => {
    const element = $(selector);
    element.getBoundingClientRect = () => rect;
    return element;
  };
  const under = (top: Element): CardTarget | null => cardTargets.at(POINT.x, POINT.y, top);

  for (const [where, thread] of [
    ["the chat over another view", ".vf-small-chat"],
    ["Chat's own view", ".vf-chat-thread"],
  ] as const) {
    it(`is the composer's in ${where}: it rings the composer, says its words, and lands as a chip in the draft`, async () => {
      await stand([VELA]);
      if (thread === ".vf-small-chat") await open(VELA.id);
      else await act(async () => show("chat"));
      await settle();
      box(thread, THREAD);
      box(`${thread} .vf-chat-composer`, COMPOSER);
      const place = under($(`${thread} .vf-chat-flow`));
      expect(place?.answer(text("ship the tray"), POINT)).toMatchObject({
        ok: true,
        label: "Add to your message to Vela",
        ring: COMPOSER,
      });
      expect(place?.answer(PICTURE, POINT)).toMatchObject({
        ok: false,
        label: "A picture with no file can't be pasted yet",
      });
      expect(place?.destination?.(POINT)).toEqual({
        at: "chat",
        spark: VELA.id,
        handle: "Vela",
      });
      const played = await act(async () => place?.play(text("ship the tray"), "text", POINT));
      expect(played).toEqual({ ok: true, note: "Added to your message to Vela" });
      expect($(`${thread} .vf-chat-input [data-chip="card"]`).textContent).toContain("Ship it");
      // what stands over the thread there takes no card for it: the row, a menu, an enlarged picture
      expect(under(document.body)).toBeNull();
    });
  }

  it("is nobody's while the chat is folded, or while its box waits for its spark", async () => {
    await stand([VELA]);
    await open(VELA.id);
    box(".vf-small-chat", THREAD);
    box(".vf-small-chat .vf-chat-composer", COMPOSER);
    // the frame puts it out of reach under Settings: it takes no card there
    $("[data-box]").setAttribute("inert", "");
    expect(under($(".vf-small-chat .vf-chat-flow"))).toBeNull();
    $("[data-box]").removeAttribute("inert");
    expect(under($(".vf-small-chat .vf-chat-flow"))).not.toBeNull();
    await fold();
    expect(cardTargets.list()).toEqual([]);
    await open("sp-nova0001");
    box(".vf-small-chat", THREAD);
    expect(under($(".vf-small-chat"))).toBeNull();
  });
});
