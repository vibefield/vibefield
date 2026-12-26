// @vitest-environment happy-dom
/**
 * SA-7 (2026-12-25) — A SPARK'S CHAT OVER ANY VIEW, IN THE WINDOW (DESIGN.md §8 "A spark's chat, over any view", "The
 * sparks' row"; §9 "The sparks' row's words"): what takes both halves of it, the chat and the frame it hangs in. The
 * views' frame with its keys, Chat's own view, the row and its chat, the New spark sheet, the desk's selection bar and
 * the status line are the product's own, set as `ChromeLayer.tsx` sets them, on one page over a stand-in for fieldd
 * alone. What lies behind the chat is in miniature: a note being written on the desk beside a spark's star, and a
 * terminal that takes the keyboard as it comes up.
 *
 * The chat by itself is small-chat.test's, where it hangs and where the keyboard goes sparks-anywhere.test's, the glass
 * small-chat-shell.test's and the row sparks-row.test's. What they look like is the catalog's (`SmallChatPreview`,
 * `SparksRowPreview`).
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Entity, setWidgetProps } from "@vibecook/ice";
import { createMemoryBlobStore } from "@vibecook/ice/desk/kit";
import { attachKeymap } from "@vibecook/ice/react";
import {
  AGENT_CATALOG,
  type AgentFieldRow,
  type AgentProviderSummary,
  type ComposeSparksSayParams,
  type FrameView,
  SPARK_PINS_RESOURCE,
  type SparkId,
  type SparkSummary,
} from "@vibefield/contracts";
import { type FielddClient, FielddRpcError } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { createConversationDemo } from "@vibefield/rosetta-room/fixtures";
import { act, Profiler, type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ChatView } from "../src/chat/ChatView";
import type { CrewsDoor } from "../src/chat/crews-port";
import { NewSparkSheet } from "../src/chat/NewSparkSheet";
import type { NewSparkPort } from "../src/chat/new-spark";
import { resetPendingSaysForTest } from "../src/chat/pending-says";
import { pinsFullWords } from "../src/chat/spark-pins";
import {
  resetChooseRequestForTest,
  type SparksPort,
  startSparksFeed,
  threadOnScreen,
} from "../src/chat/sparks-feed";
import { resetThreadKeepForTest } from "../src/chat/thread-keep";
import type { ThreadPortsLike } from "../src/chat/thread-ports";
import { FIXTURE_NATIVE } from "../src/design-system/profiles-fixtures";
import { SelectionBar } from "../src/field/desk/bar/SelectionBar";
import { deskObjects, type MountedDesk, publishDesk } from "../src/field/desk/desk-door";
import { DESK_KEYMAP } from "../src/field/desk/desk-keys";
import { buildRegistry, createFieldEngine, seedField } from "../src/field-engine";
import { type CardTarget, cardTargets } from "../src/frame/cards/card-targets";
import { type Card, namedTextCardOf, pictureCardOf } from "../src/frame/cards/cards-model";
import { cardsStore } from "../src/frame/cards/cards-store";
import { type FrameSurface, foldSurface } from "../src/frame/frame-surface";
import { SparkStarButton } from "../src/frame/SparkStarButton";
import { StatusLine } from "../src/frame/StatusLine";
import { openSparkChat } from "../src/frame/spark-chat-door";
import { SparksAnywhere, useFoldSurfaces } from "../src/frame/sparks/SparksAnywhere";
import {
  foldSmallChat,
  openSmallChat,
  resetSmallChatForTest,
  smallChatNow,
} from "../src/frame/sparks/small-chat";
import { resetStatusLineForTest } from "../src/frame/status-line";
import { ViewFrame } from "../src/frame/ViewFrame";
import {
  getActiveView,
  requestView,
  resetActiveViewForTest,
  useActiveView,
  useCovered,
  useViewIs,
} from "../src/frame/view-state";
import { type FieldHost, setHost } from "../src/host";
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

const nothing = (): void => undefined;

// ── THE SPARKS, AND FIELDD ───────────────────────────────────────────────────

const at = (minute: number): string => `2026-12-24T10:${String(minute).padStart(2, "0")}:00.000Z`;

const sessionOf = (id: SparkId): NonNullable<SparkSummary["session"]> => ({
  runtimeRunId: `run-${id}`,
  terminalSessionId: `pty-${id}`,
  live: true,
});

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
    session: sessionOf(id),
    ...over,
  };
}

/** One in the row; `minute` is when it was pinned. */
const pinned = (of: SparkSummary, minute = 20): SparkSummary => ({ ...of, pinnedAt: at(minute) });

const VELA = spark("Vela", 9);
const JUNO = spark("Juno", 5);
const LYRA = spark("Lyra", 3);
/** Five more, all in the row: no room is left in it. */
const FIVE = ["Atlas", "Comet", "Draco", "Eris", "Fornax"].map((name, place) =>
  pinned(spark(name, 1), 20 + place),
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

/** fieldd as one window hears it: its sparks, whole at each change; the board's rows; and what was asked of it. */
function fieldd(listed: readonly SparkSummary[]) {
  let sparks = [...listed];
  let tell: (next: readonly SparkSummary[]) => void = nothing;
  let frame: (payload: unknown, kind: "snapshot" | "delta") => void = nothing;
  let revision = 0;
  const asked = {
    /** the sparks it was asked to wake, or to start */
    opened: [] as SparkId[],
    said: [] as ComposeSparksSayParams[],
    pinned: [] as [SparkId, boolean][],
    /** what the next pin is refused with; none, it is made */
    refusal: null as Error | null,
    /** a pin is answered once this settles */
    held: null as Promise<void> | null,
  };
  /** One record is written, and the window hears the list whole. */
  const write = (id: SparkId, over: Partial<SparkSummary>): SparkSummary => {
    sparks = sparks.map((each) => (each.id === id ? { ...each, ...over } : each));
    tell(sparks);
    const written = sparks.find((each) => each.id === id);
    if (written === undefined) throw new Error("no such spark");
    return written;
  };
  const elsewhere = async (): Promise<never> => {
    throw new Error("not asked here");
  };
  const door: SparksPort = {
    list: async () => sparks,
    watch: async (onFrame) => {
      frame = onFrame;
      onFrame({ revision, rows: listed.map((each) => run(each)) }, "snapshot");
      return nothing;
    },
    watchNeeds: async (onItems) => {
      onItems([]);
      return nothing;
    },
    watchSparks: async (onSparks) => {
      tell = onSparks;
      onSparks(sparks);
      return nothing;
    },
    onReconnected: () => nothing,
    open: async (id) => {
      asked.opened.push(id);
      return write(id, { session: sessionOf(id) });
    },
    pin: async (id, on) => {
      asked.pinned.push([id, on]);
      if (asked.held !== null) await asked.held;
      if (asked.refusal !== null) throw asked.refusal;
      return write(id, { pinnedAt: on ? at(40) : null });
    },
    say: async (params) => {
      asked.said.push(params);
      return { spark: params.spark, requestId: params.requestId, queued: true, state: "queued" };
    },
    answer: elsewhere,
    pause: elsewhere,
    terminate: elsewhere,
  };
  return {
    door,
    asked,
    /** what was said, and to whom */
    said: () => asked.said.map((each) => [each.spark, each.text]),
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

/** The window's own client: its frame listens there for History, and nothing is said. */
const CLIENT = {
  status: "ready",
  onStatusChange: () => nothing,
  request: async () => ({}),
  subscribe: async () => {
    throw new Error("nothing is pushed here");
  },
} as unknown as FielddClient;

/** An agent of this Mac that can be a spark. */
const AGENT: AgentProviderSummary = {
  id: AGENT_CATALOG[0].id,
  label: AGENT_CATALOG[0].label,
  available: true,
  resumable: true,
  personas: [],
  briefing: {
    mcpServers: true,
    allowTools: true,
    instructions: true,
    mcpServerProcess: "terminal",
  },
  offers: { spawn: true, spark: true },
};
/** how often this Mac's agents were read, which fill a hello's starters */
let agentsRead = 0;
/** What the New spark sheet's Create comes to. */
let hatch: NewSparkPort["hatch"] = () => Promise.reject(new Error("none is made here"));
const PORT: NewSparkPort = {
  profileSets: async () => [FIXTURE_NATIVE],
  models: async () => {
    throw new Error("no picker here");
  },
  providers: async () => {
    agentsRead += 1;
    return [AGENT];
  },
  hatch: (params) => hatch(params),
};

interface Doors {
  readonly transcripts?: ScriptedTranscripts["door"];
  readonly thread?: ThreadPortsLike;
  readonly crews?: CrewsDoor;
}

/** A spark that has talked: its record names the one session History's service reads out of `demo`. */
function talked(
  of: SparkSummary,
  demo: ThreadPortsLike = createConversationDemo({ turns: 2, seed: 5 }),
): Doors {
  const transcripts = scriptedTranscripts();
  transcripts.keep(
    of.id,
    [{ runtimeRunId: `run-${of.id}`, startedAt: at(1), fresh: true }],
    new Map([[`run-${of.id}`, [transcriptLine(2, "session", at(1), { session: "c1" })]]]),
  );
  return {
    transcripts: transcripts.door,
    thread: { sessionPort: demo.sessionPort, assets: demo.assets },
  };
}

// ── THE WINDOW ───────────────────────────────────────────────────────────────

/** The desk, as far as the keyboard goes: a note being written on it, and a star of Vela's. A cover puts it out of
 * reach. */
function Desk(): ReactElement {
  return (
    <div className="desk" inert={useCovered()}>
      <textarea aria-label="Note" />
      <SparkStarButton
        spark={VELA.id}
        name={VELA.name}
        seed={VELA.face.seed}
        status="ready"
        size={34}
        onOpen={openSparkChat}
      />
    </div>
  );
}

/** How long after Godview shows its terminal takes the keyboard, ms; null: it takes none by itself. */
let terminalAfter: number | null = null;

/** Godview, as far as the keyboard goes: one terminal, which takes it as the view shows, at once or once it is up. */
function Godview(): ReactElement {
  const shows = useViewIs("godview");
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!shows || terminalAfter === null) return;
    const take = (): void => input.current?.focus({ preventScroll: true });
    if (terminalAfter === 0) return take();
    const due = window.setTimeout(take, terminalAfter);
    return () => window.clearTimeout(due);
  }, [shows]);
  return (
    <div className="vf-godview">
      <textarea ref={input} aria-label="Terminal" />
    </div>
  );
}

/** The frame's open surface. */
let surfaceNow: FrameSurface | null = null;
let openSettings: (open: boolean) => void = nothing;
/** Called in each commit of the window, on the page as that commit left it. */
let inCommit: () => void = nothing;

function AppWindow({ doors }: { readonly doors: Doors }): ReactElement {
  const view = useActiveView();
  const [surface, setSurface] = useState<FrameSurface | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  surfaceNow = surface;
  openSettings = setSettingsOpen;
  const onFoldSurfaces = useFoldSurfaces({
    surface,
    onSurfaceChange: setSurface,
    settingsOpen,
    onCloseSettings: useCallback(() => setSettingsOpen(false), []),
  });
  const handed = {
    surface,
    onSurfaceChange: setSurface,
    port: PORT,
    agents: PORT,
    runs: NO_RUNS,
    transcripts: doors.transcripts ?? NO_TRANSCRIPTS,
    thread: doors.thread,
    crews: doors.crews,
  };
  return (
    <FielddProvider client={CLIENT}>
      <Desk />
      <ViewFrame
        godview={<Godview />}
        history={() => <div />}
        chat={(active) => <ChatView active={active} keys="mac" {...handed} />}
        surface={surface}
        onSurfaceChange={setSurface}
      />
      <NewSparkSheet
        open={surface === "new-spark"}
        port={PORT}
        onClose={() => setSurface(foldSurface(surface, "new-spark"))}
      />
      <SelectionBar
        surface={surface}
        onSurfaceChange={setSurface}
        hidden={view !== "canvas" || settingsOpen}
        keys="mac"
      />
      <SparksAnywhere
        view={view}
        keys="mac"
        onFoldSurfaces={onFoldSurfaces}
        settingsOpen={settingsOpen}
        {...handed}
      />
      <StatusLine />
    </FielddProvider>
  );
}

let root: Root | null = null;
/** What a test stood beside the window, put away after it. */
let putAway: (() => void)[] = [];

async function settle(): Promise<void> {
  for (let round = 0; round < 6; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
const waits = (ms: number): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
async function until(come: () => boolean): Promise<void> {
  for (let round = 0; round < 60 && !come(); round += 1) await settle();
  expect(come()).toBe(true);
}

/** The window's one owner shows `view`. */
async function goTo(view: FrameView): Promise<void> {
  await act(async () => requestView(view));
  await settle();
}

/** The window on Canvas, where Chat was last on the newest of `sparks`, or was never opened. */
async function stand(sparks: readonly SparkSummary[], doors: Doors = {}, chatOpened = true) {
  resetActiveViewForTest();
  let show: (state: { readonly view: FrameView }) => void = nothing;
  setHost({
    platform: "darwin",
    view: {
      set: async (view: FrameView) => {
        show({ view });
        return { view };
      },
      onState: (tell: typeof show) => {
        show = tell;
        return nothing;
      },
    },
  } as unknown as FieldHost);
  const field = fieldd(sparks);
  putAway.push(startSparksFeed(field.door));
  const host = document.createElement("div");
  document.body.appendChild(host);
  putAway.push(() => host.remove());
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <Profiler id="window" onRender={() => inCommit()}>
        <AppWindow doors={doors} />
      </Profiler>,
    ),
  );
  await settle();
  if (chatOpened) {
    await goTo("assistant");
    await goTo("canvas");
  }
  return field;
}

const realFocus = HTMLElement.prototype.focus;

afterEach(() => {
  inCommit = nothing;
  act(() => root?.unmount());
  root = null;
  // a sentence whose chat went under it is over by a press
  window.dispatchEvent(new PointerEvent("pointerdown"));
  for (const away of putAway.reverse()) away();
  putAway = [];
  HTMLElement.prototype.focus = realFocus;
  terminalAfter = null;
  hatch = () => Promise.reject(new Error("none is made here"));
  agentsRead = 0;
  resetChooseRequestForTest();
  resetPendingSaysForTest();
  resetThreadKeepForTest();
  resetSmallChatForTest();
  resetStatusLineForTest();
});

// ── WHAT IS ON THE PAGE ──────────────────────────────────────────────────────

const there = (selector: string): boolean => document.querySelector(selector) !== null;
function $<E extends HTMLElement = HTMLElement>(selector: string): E {
  const found = document.querySelector<E>(selector);
  if (found === null) throw new Error(`nothing is ${selector}`);
  return found;
}

const note = (): HTMLElement => $('.desk [aria-label="Note"]');
const deskStar = (): HTMLElement => $(".desk .vf-spark-star");
const terminal = (): HTMLTextAreaElement => $('.vf-godview [aria-label="Terminal"]');
/** A pinned spark's star, or that of the one whose chat is open. */
const rowStar = (of: SparkSummary): HTMLElement => $(`.vf-sparks-star[id$="${of.id}"]`);
/** Who stands in the row, left to right as it is read. */
const row = (): (string | undefined)[] =>
  ($(".vf-sparks-row").getAttribute("aria-owns") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.getAttribute("aria-label")?.split("'s chat")[0]);

/** The composers in the page, each by the place it stands in and what is written in it. */
const drafts = (): string[] =>
  [...document.querySelectorAll<HTMLElement>(".vf-chat-input")].map(
    (input) =>
      `${input.closest(".vf-small-chat") === null ? "Chat" : "small"}: ${input.textContent}`,
  );
const draft = (): HTMLElement => $(".vf-small-chat .vf-chat-input");
/** Whose chat stands over the view, by the name in its head; null while its box is empty. */
const headName = (): string | null =>
  document.querySelector(".vf-small-chat-head .vf-chat-thread-name")?.textContent ?? null;
const status = (): string => $(".vf-small-chat-status").textContent ?? "";
/** Whose thread Chat's own view is on: by the name in its head, and by the row it says is chosen. */
const chatOn = (): readonly [string | undefined, string | undefined] => [
  document.querySelector(".vf-chat-thread-head .vf-chat-thread-name")?.textContent ?? undefined,
  document.querySelector<HTMLElement>('.vf-chat-row[aria-pressed="true"]')?.dataset.spark,
];

// ── WHAT A PERSON DOES ───────────────────────────────────────────────────────

/** A star of the spark's is pressed, or its key: its chat opens, the one that stood turns to it, or its own folds. */
async function open(id: SparkId): Promise<void> {
  await act(async () => {
    expect(openSparkChat(id, null)).toBe(true);
  });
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
async function settings(isOpen: boolean): Promise<void> {
  await act(async () => openSettings(isOpen));
  await settle();
}

/** Has `text` written in `field`, the caret after it. */
function write(field: HTMLElement, text: string): void {
  act(() => {
    field.focus();
    field.textContent = "";
    const words = document.createTextNode(text);
    field.append(words);
    document.getSelection()?.collapse(words, words.length);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** A key goes down on what has the keyboard, or again while it is held; answers whether something took it. */
async function press(key: string, over: KeyboardEventInit = {}): Promise<boolean> {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...over });
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  await settle();
  return event.defaultPrevented;
}
/** ⌘ and a key, a digit by the physical one. */
const chord = (key: string): Promise<boolean> =>
  press(key, { metaKey: true, ...(/\d/u.test(key) ? { code: `Digit${key}` } : {}) });

/** Letters, each to what has the keyboard by then and at its caret, as a browser types them. A field that was given the
 * keyboard and no caret starts at its beginning. */
async function types(words: string): Promise<void> {
  for (const letter of words) {
    const taken = await press(letter);
    const on = document.activeElement;
    if (taken || on === null) continue;
    if (on instanceof HTMLTextAreaElement) on.value += letter;
    if (!on.matches("[contenteditable]")) continue;
    act(() => {
      const selection = document.getSelection();
      let [place, offset] = [selection?.anchorNode ?? null, selection?.anchorOffset ?? 0];
      if (!(place instanceof Text) || !on.contains(place)) {
        const before = place === on ? (on.childNodes[offset] ?? null) : on.firstChild;
        place = on.insertBefore(document.createTextNode(""), before);
        offset = 0;
      }
      (place as Text).insertData(offset, letter);
      selection?.collapse(place, offset + 1);
      on.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
}

/** A press with the pointer, each of its events drawn before the next, as a browser's are. Unless something keeps it from
 * doing so, a browser gives the keyboard to the nearest thing under the press that takes it, and to nothing where there is
 * none. */
async function pressOn(on: Element): Promise<void> {
  const init = { bubbles: true, cancelable: true, detail: 1 };
  await act(async () => void on.dispatchEvent(new PointerEvent("pointerdown", init)));
  await act(async () => {
    if (!on.dispatchEvent(new MouseEvent("mousedown", init))) return;
    const takes = on.closest<HTMLElement>("button, textarea, [contenteditable], [tabindex]");
    if (takes === null) (document.activeElement as HTMLElement | null)?.blur();
    else takes.focus();
  });
  await act(async () => void on.dispatchEvent(new MouseEvent("click", init)));
  await settle();
}
const pressAct = (name: string): Promise<void> =>
  pressOn($(`.vf-small-chat-acts button[aria-label="${name}"]`));

/** The desk, as its selection bar reads it, with a note that has words selected on it, and its own keys, which ICE hears on
 * the window. */
async function selectNote() {
  const ce = createFieldEngine(buildRegistry());
  await seedField(ce, ce.docs.create(), createMemoryBlobStore(), undefined, { examples: true });
  const made = deskObjects(ce, "desk.note")[0]?.entity as Entity;
  const doc = ce.docs.current()?.store;
  if (doc === undefined) throw new Error("no document");
  setWidgetProps(doc, ce.world, made, { text: "Ship the desk by Friday." });
  ce.world.sync();
  ce.ops.setSelection([made]);
  const anchor = {
    box: { x0: 400, y0: 300, x1: 600, y1: 450 },
    count: 1,
    locked: false,
    gesturing: false,
    editing: false,
    view: { width: 1180, height: 780 },
    rulers: { margin: 0, band: 26 },
  };
  const desk = {
    engine: ce,
    handle: {
      selection: { anchor: () => anchor, subscribe: () => nothing },
      pick: () => null,
      tryOn: nothing,
      canvas: document.createElement("canvas"),
      status: () => ({ state: "ready" }),
      capture: async () => undefined,
      perf: () => ({ frames: 0 }),
      dirty: () => false,
    },
    generation: 1,
    mount: 0,
    theme: "light",
    words: (type: string) => ({ type, title: "Note", state: null, label: "Note" }),
  } as unknown as MountedDesk;
  putAway.push(() => ce.dispose());
  putAway.push(attachKeymap(ce, window, DESK_KEYMAP));
  await act(async () => void putAway.push(publishDesk(desk)));
  /** how many notes lie on the desk */
  const notes = (): number => {
    ce.world.sync();
    return deskObjects(ce, "desk.note").length;
  };
  return { notes };
}

// ── THE ROWS ─────────────────────────────────────────────────────────────────

describe('one thread in the window (DESIGN.md §8 "A spark\'s chat, over any view")', () => {
  it("mounts one composer whatever stands: Chat's, the chat's over another view, folded, turned to another spark, and Chat's again", async () => {
    await stand([VELA, JUNO]);
    /** how many any one commit held, at the most: two of one thread are never drawn at once */
    let most = 0;
    inCommit = () => {
      most = Math.max(most, drafts().length);
    };
    await goTo("assistant");
    write($(".vf-chat-input"), "carry on");
    expect(drafts()).toEqual(["Chat: carry on"]);
    // the spark Chat was last on: her half-written message is there
    await goTo("canvas");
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
    write(draft(), "and you");
    await open(VELA.id);
    expect(drafts()).toEqual(["small: carry on"]);
    await goTo("assistant");
    expect(drafts()).toEqual(["Chat: carry on"]);
    expect(most).toBe(1);
  });

  it("takes the conversation from the hidden Chat, and what was half written there: its session is let go once and taken once, and a fold keeps both", async () => {
    putAway.push(standConversationLayout());
    const demo = createConversationDemo({ turns: 2, seed: 5 });
    const leases: string[] = [];
    const sessionPort: ThreadPortsLike["sessionPort"] = {
      open: (id) => {
        leases.push("open");
        return demo.sessionPort.open(id);
      },
      close: (id) => {
        leases.push("close");
        demo.sessionPort.close(id);
      },
    };
    await stand([VELA], talked(VELA, { sessionPort, assets: demo.assets }));
    await goTo("assistant");
    write($(".vf-chat-input"), "half a sen");
    await goTo("canvas");
    expect(leases).toEqual(["open"]);
    await pressOn(deskStar());
    expect(leases).toEqual(["open", "close", "open"]);
    expect(drafts()).toEqual(["small: half a sen"]);
    expect(document.querySelectorAll('.vf-small-chat [data-conv-row="turn"]')).toHaveLength(2);
    // folded and opened again it is the same conversation, where it was scrolled to, with what was half written
    const scroller = $(".vf-small-chat .tr-conv__scroll");
    scroller.scrollTop = 120;
    await types("tence");
    await fold();
    await pressOn(deskStar());
    expect($(".vf-small-chat .tr-conv__scroll")).toBe(scroller);
    expect(scroller.scrollTop).toBe(120);
    expect(drafts()).toEqual(["small: half a sentence"]);
    expect(leases).toEqual(["open", "close", "open"]);
  });

  it.each([
    ["last on another spark, unread since", true],
    ["never opened in this window", false],
  ])(
    "is Chat's from the first drawing of it that ⌘4 shows: Chat, %s, is on the spark whose chat was open",
    async (_, chatOpened) => {
      const lyra = { ...LYRA, updatedAt: at(12) };
      const field = await stand([lyra, JUNO], {}, chatOpened);
      await field.moves([run(lyra, "working")]);
      await open(JUNO.id);
      expect(threadOnScreen()).toBe(JUNO.id);
      // her turn ends while nobody looks
      await field.moves([run(lyra)]);
      const drawn: ReturnType<typeof chatOn>[] = [];
      const seen: (SparkId | null)[] = [];
      inCommit = () => {
        if (!there('[data-cover-view="assistant"]:not([inert]) .vf-chat')) return;
        drawn.push(chatOn());
        seen.push(threadOnScreen());
      };
      await chord("4");
      expect(drawn.length).toBeGreaterThan(0);
      for (const each of drawn) expect(each).toEqual(["Juno", JUNO.id]);
      // a thread on the screen is read, and hers never was
      expect(seen).not.toContain(lyra.id);
      expect([smallChatNow(), threadOnScreen()]).toEqual([null, JUNO.id]);
      expect($(`.vf-chat-row[data-spark="${LYRA.id}"] .vf-chat-row-dot`).dataset.mark).toBe(
        "unread",
      );
    },
  );

  it("reads nothing while it is folded, and neither does the Chat hidden behind it", async () => {
    let held: SparkId[] = [];
    const crews: CrewsDoor = {
      watch: async (id) => {
        held = [...held, id];
        return () => {
          held = held.filter((each) => each !== id);
        };
      },
      onReconnected: () => nothing,
    };
    await stand([VELA, JUNO], { crews });
    expect([held, threadOnScreen()]).toEqual([[], null]);
    await open(JUNO.id);
    expect([held, threadOnScreen()]).toEqual([[JUNO.id], JUNO.id]);
    await fold();
    expect([held, threadOnScreen()]).toEqual([[], null]);
  });
});

describe("the caret, where Chat takes a chat over", () => {
  it.each([
    ["⌘4", () => chord("4")],
    ["Open in Chat", () => pressAct("Open in Chat")],
  ])("stays in the message you are writing: %s", async (_, goes) => {
    await stand([VELA, JUNO]);
    await open(JUNO.id);
    await types("one");
    await goes();
    await types(" two");
    expect([chatOn(), drafts()]).toEqual([["Juno", JUNO.id], ["Chat: one two"]]);
  });

  it("is given to nobody who was not writing in it", async () => {
    await stand([VELA]);
    await open(VELA.id);
    await pressOn($(".desk"));
    await chord("4");
    await until(() => drafts()[0] === "Chat: ");
    expect(document.activeElement).toBe(document.body);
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

  it("goes from under your hands with its spark, and what you go on typing is written nowhere: not in the terminal you came from, nor in the hidden Chat", async () => {
    terminalAfter = 0;
    const field = await stand([VELA, pinned(JUNO)]);
    await chord("2");
    expect(document.activeElement).toBe(terminal());
    await chord("5");
    await types("half a ");
    expect(drafts()).toEqual(["small: half a "]);
    await field.hears([VELA]);
    await types("thought");
    expect(document.activeElement).toBe(document.body);
    expect([terminal().value, drafts()]).toEqual(["", ["Chat: "]]);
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
    const starter = $(".vf-small-chat .vf-chat-starter");
    await pressOn(starter);
    expect(field.said()).toEqual([[nova.id, starter.textContent]]);
    // it is held now: gone, it is let go
    await field.hears([VELA]);
    expect(smallChatNow()).toBeNull();
  });
});

describe("what you go on typing once a chat has gone with its spark", () => {
  /** Over Canvas, with a note selected on it, Juno leaves the list while you write to it. */
  async function goes() {
    const field = await stand([VELA, pinned(JUNO)]);
    const desk = await selectNote();
    await chord("5");
    await types("half a ");
    await field.hears([VELA]);
    expect([smallChatNow(), document.activeElement]).toEqual([null, document.body]);
    return desk;
  }

  it("is no key of the desk's: B opens nothing and ⌫ deletes nothing, ⌘2 shows Godview still, and a press gives the desk its keys again", async () => {
    const { notes } = await goes();
    const stood = notes();
    await types("b");
    await press("Backspace");
    expect([surfaceNow, notes()]).toEqual([null, stood]);
    await chord("2");
    expect(getActiveView()).toBe("godview");
    // nor is it once you are back, with nothing done meanwhile that would give it the keyboard
    await chord("1");
    await types("b");
    expect([getActiveView(), surfaceNow]).toEqual(["canvas", null]);
    await pressOn($(".desk"));
    await press("Backspace");
    expect(notes()).toBe(stood - 1);
    await press("b");
    expect(surfaceNow).toBe("objects");
  });

  it.each([
    // which goes on, to what it comes to
    ["Tab", async () => expect(await press("Tab")).toBe(false)],
    ["Escape", () => press("Escape")],
    [
      "something else that takes the keyboard and hears a key",
      async () => {
        act(() => note().focus());
        await types("x");
        expect(note()).toMatchObject({ value: "x" });
      },
    ],
  ])("is over by %s, and the keys are the desk's again", async (_, ends) => {
    await goes();
    await types("b");
    expect(surfaceNow).toBeNull();
    await ends();
    act(() => (document.activeElement as HTMLElement).blur());
    await press("b");
    expect(surfaceNow).toBe("objects");
  });

  it("lets a chord with ⌘ through, which is no part of a sentence", async () => {
    const { notes } = await goes();
    const stood = notes();
    expect(await chord("d")).toBe(true);
    expect(notes()).toBe(stood + 1);
  });

  it("is nobody's either where the keyboard was in the chat and not in its message", async () => {
    const field = await stand([pinned(JUNO)]);
    await chord("5");
    await pressOn($(".vf-small-chat-head"));
    expect(document.activeElement).toBe($(".vf-small-chat-glass"));
    await field.hears([VELA]);
    await types("b");
    expect(surfaceNow).toBeNull();
  });

  it("is only ever what was typed in the chat: B is the desk's at once where the keyboard was elsewhere, or where Chat has had the chat", async () => {
    const field = await stand([VELA, pinned(JUNO)]);
    await chord("5");
    await types("half a ");
    // the chat is drawn again while you write in it
    await field.moves([run(JUNO, "working")]);
    await chord("4");
    act(() => (document.activeElement as HTMLElement).blur());
    await chord("1");
    await press("b");
    expect(surfaceNow).toBe("objects");
    await chord("5");
    act(() => (document.activeElement as HTMLElement).blur());
    await field.hears([VELA]);
    expect([smallChatNow(), surfaceNow]).toEqual([null, null]);
    await press("b");
    expect(surfaceNow).toBe("objects");
  });
});

describe("the caret, opened by hand", () => {
  it("stands in the draft at each opening, scrolling nothing, and at no other moment", async () => {
    /** each time something put the keyboard anywhere: where, and whether it was told to scroll nothing */
    const focused: { readonly on: Element; readonly quiet: boolean }[] = [];
    await stand([VELA, JUNO]);
    HTMLElement.prototype.focus = function focus(this: HTMLElement, options?: FocusOptions) {
      focused.push({ on: this, quiet: options?.preventScroll === true });
      realFocus.call(this, options);
    };
    const letGo = (): void => act(() => (document.activeElement as HTMLElement).blur());
    await open(VELA.id);
    expect(document.activeElement).toBe(draft());
    expect(focused).toEqual([{ on: draft(), quiet: true }]);
    // folded, and opened again
    await fold();
    letGo();
    await open(VELA.id);
    expect(document.activeElement).toBe(draft());
    // turned to another spark: her own draft
    letGo();
    await open(JUNO.id);
    expect([headName(), document.activeElement]).toEqual(["Juno", draft()]);
    // nothing else puts it there: another view, or Settings closed from over the chat
    letGo();
    await goTo("history");
    await goTo("canvas");
    await settings(true);
    await settings(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("stays where you were writing when a chat opens by itself, as a spark just made's does, until you open it", async () => {
    const field = await stand([VELA]);
    const nova = spark("Nova", 12, { turnedAt: null });
    await open(VELA.id);
    act(() => note().focus());
    await comes(nova.id);
    expect(document.activeElement).toBe(note());
    await field.hears([VELA, nova]);
    expect([headName(), document.activeElement]).toEqual(["Nova", note()]);
    await fold();
    await open(nova.id);
    expect(document.activeElement).toBe(draft());
  });

  it.each([
    ["Return, on a star of the desk", "Enter", deskStar],
    ["Return, in the row", "Enter", () => rowStar(VELA)],
    ["Space, on a star of the desk", " ", deskStar],
    ["Space, in the row", " ", () => rowStar(VELA)],
  ])(
    "sends nothing of a kept draft and types nothing into it while the key that opened it is held, and a fresh Return sends it once: %s",
    async (_, key, star) => {
      const field = await stand([pinned(VELA)]);
      await open(VELA.id);
      write(draft(), "ship it when");
      await fold();
      act(() => star().focus());
      await press(key);
      expect(document.activeElement).toBe(draft());
      // each is taken before the draft hears it, so the browser types none
      for (let held = 0; held < 4; held += 1) expect(await press(key, { repeat: true })).toBe(true);
      expect(smallChatNow()?.open).toBe(true);
      expect([field.said(), drafts()]).toEqual([[], ["small: ship it when"]]);
      // pressed anew it is the draft's own
      expect(await press(" ")).toBe(false);
      await press("Enter");
      expect(field.said()).toEqual([[VELA.id, "ship it when"]]);
    },
  );

  it("stays in the message as you send it, so what you type next is no key of the desk's", async () => {
    const field = await stand([VELA]);
    await open(VELA.id);
    await types("ship it");
    await press("Enter");
    await until(() => draft().textContent === "");
    expect(field.said()).toEqual([[VELA.id, "ship it"]]);
    expect(document.activeElement).toBe(draft());
    await types("b");
    expect([surfaceNow, drafts()]).toEqual([null, ["small: b"]]);
  });
});

describe("the stars and their keys", () => {
  it("opens, folds and turns it by ⌘5 to ⌘9, the pins from the first to the fifth", async () => {
    await stand(FIVE);
    for (const [place, each] of FIVE.entries()) {
      const key = String(5 + place);
      // over the one before, which it turns
      await chord(key);
      expect([headName(), document.activeElement]).toEqual([each.name, draft()]);
      expect(rowStar(each).getAttribute("aria-expanded")).toBe("true");
      await chord(key);
      expect([smallChatNow()?.open, document.activeElement]).toEqual([false, document.body]);
      await chord(key);
      expect(smallChatNow()?.open).toBe(true);
    }
  });

  it("chooses Chat's thread by them in Chat's own view, where no chat stands", async () => {
    await stand(FIVE);
    await goTo("assistant");
    for (const [place, each] of FIVE.entries()) {
      await chord(String(5 + place));
      expect([chatOn(), smallChatNow()]).toEqual([[each.name, each.id], null]);
    }
  });

  it("puts the caret in the message of the thread they choose in Chat, and so does the star", async () => {
    await stand([pinned(VELA, 20), pinned(JUNO, 21)]);
    await goTo("assistant");
    await chord("6");
    await types("two");
    expect([chatOn(), drafts()]).toEqual([["Juno", JUNO.id], ["Chat: two"]]);
    await chord("5");
    await types("one");
    expect([chatOn(), drafts()]).toEqual([["Vela", VELA.id], ["Chat: one"]]);
    await pressOn(rowStar(JUNO));
    await types(" and three");
    expect([chatOn(), drafts()]).toEqual([["Juno", JUNO.id], ["Chat: two and three"]]);
  });

  it("leaves a digit with no pin behind it to what has the keyboard: the message, or a terminal", async () => {
    await stand([pinned(VELA), JUNO]);
    await chord("5");
    const heard: string[] = [];
    for (const field of [draft(), terminal()])
      field.addEventListener("keydown", (event) => {
        heard.push(`${field.getAttribute("aria-label")} ${event.key}`);
      });
    expect(await chord("6")).toBe(false);
    await chord("2");
    await pressOn(terminal());
    expect(await chord("6")).toBe(false);
    expect(heard).toEqual(["Message Vela 6", "Terminal 6"]);
    expect(headName()).toBe("Vela");
  });

  it("stands a spark whose pin you take off in its own chat at the row's left end until the chat folds", async () => {
    await stand([pinned(VELA, 20), pinned(JUNO, 21)]);
    await chord("6");
    expect(row()).toEqual(["Vela", "Juno"]);
    const star = rowStar(JUNO);
    await pressAct("Unpin");
    expect(row()).toEqual(["Juno", "Vela"]);
    // the same star, its chat's ring on it all along
    expect([rowStar(JUNO), star.dataset.open]).toEqual([star, "true"]);
    await fold();
    expect(row()).toEqual(["Vela"]);
    await waits(300);
    expect(star.isConnected).toBe(false);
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
    write(draft(), "never mind");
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

  it("says the same on the status line for the same act in Chat's own head, which has no room for a sentence", async () => {
    const field = await stand([VELA, ...FIVE]);
    await goTo("assistant");
    expect(chatOn()[0]).toBe("Vela");
    await pressOn($('.vf-chat-thread-act[data-act="pin"]'));
    expect(field.asked.pinned).toEqual([]);
    expect($(".vf-status-line").textContent).toBe(pinsFullWords("Vela"));
    expect($(".vf-chat-thread-status").textContent).toBe("Ready");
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

  it("asks once while an answer is on its way, and says one that comes once another spark has its place on the status line", async () => {
    const field = await stand([VELA, JUNO]);
    field.asked.refusal = new FielddRpcError("UNAVAILABLE", "the sparks' records can't be read");
    for (const turn of [open, comes]) {
      let answer: () => void = nothing;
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
      expect($(".vf-status-line").textContent).toBe(
        "Couldn't pin Vela: the sparks' records can't be read",
      );
      act(() => resetStatusLineForTest());
    }
  });
});

describe("Escape, and where the keyboard is after it", () => {
  /** What opens inside the chat, how, and what stands on the page while it does. */
  const INSIDE: readonly (readonly [string, () => Promise<void>, string])[] = [
    ["@'s list", () => types("ask @"), ".vf-small-chat .vf-chat-at"],
    [
      "the profile under its name",
      () => pressOn($(".vf-small-chat .vf-spark-name-door")),
      ".vf-small-chat .vf-spark-profile",
    ],
    [
      "an enlarged picture",
      () => pressOn($(".vf-small-chat .tr-conv-media button")),
      '[role="dialog"].ah-fileview',
    ],
  ];

  it.each(INSIDE)(
    "folds %s first, and the chat by the next one, which leaves the caret back where it was",
    async (_, opens, what) => {
      putAway.push(standConversationLayout());
      const demo = createConversationDemo({ turns: 6, seed: 9, media: true });
      await stand([pinned(VELA)], talked(VELA, demo));
      act(() => note().focus());
      await chord("5");
      expect(document.activeElement).toBe(draft());
      await opens();
      await until(() => there(what));
      await press("Escape");
      await until(() => !there(what));
      expect(smallChatNow()?.open).toBe(true);
      await press("Escape");
      expect(smallChatNow()?.open).toBe(false);
      expect(document.activeElement).toBe(note());
    },
    20_000,
  );

  const name = (): HTMLElement => $(".vf-small-chat .vf-spark-name-door");
  it.each([
    ["the name has the keyboard", async () => act(() => name().focus()), () => chord("5")],
    ["the name was pressed, and then Minimize", () => pressOn(name()), () => pressAct("Minimize")],
    ["its profile stands open", () => pressOn(name()), () => chord("5")],
  ])(
    "gives the keyboard back to what had it where the chat folds and %s",
    async (_, goes, folds) => {
      await stand([pinned(VELA)]);
      act(() => note().focus());
      await chord("5");
      await goes();
      expect($(".vf-small-chat-head").contains(document.activeElement)).toBe(true);
      await folds();
      expect(smallChatNow()?.open).toBe(false);
      expect(there(".vf-spark-profile")).toBe(false);
      expect(document.activeElement).toBe(note());
    },
  );

  it("leaves the keyboard with nothing where nothing had it, and B is the desk's again", async () => {
    await stand([pinned(VELA)]);
    await pressOn(rowStar(VELA));
    expect(document.activeElement).toBe(draft());
    await types("b");
    expect([surfaceNow, drafts()]).toEqual([null, ["small: b"]]);
    await press("Escape");
    expect(document.activeElement).toBe(document.body);
    await press("b");
    expect(surfaceNow).toBe("objects");
  });

  it("goes back to where you were through a turn made while search, or the palette, had the keyboard", async () => {
    await stand([pinned(VELA, 20), pinned(JUNO, 21)]);
    await chord("2");
    await pressOn(terminal());
    await chord("5");
    const search = document.createElement("input");
    document.body.append(search);
    act(() => search.focus());
    await chord("6");
    // the turn folds it, and its field leaves the page
    search.remove();
    expect([headName(), document.activeElement]).toEqual(["Juno", draft()]);
    await press("Escape");
    expect(document.activeElement).toBe(terminal());
  });

  it("goes back to where you were through a turn to another spark, whose message is another field", async () => {
    await stand([pinned(VELA, 20), pinned(JUNO, 21)]);
    await chord("2");
    await pressOn(terminal());
    await chord("5");
    await types("half");
    await chord("6");
    expect([headName(), document.activeElement]).toEqual(["Juno", draft()]);
    await press("Escape");
    expect(document.activeElement).toBe(terminal());
  });
});

describe("a terminal that comes up behind it", () => {
  it.each([
    ["at once", 0],
    ["200 ms later", 200],
  ])(
    "doesn't take the caret as ⌘2 shows Godview, %s: what is typed goes on in the message",
    async (_, after) => {
      terminalAfter = after;
      await stand([pinned(VELA)]);
      await chord("5");
      await types("half a ");
      await chord("2");
      await waits(after + 50);
      await types("thought");
      expect([drafts(), terminal().value]).toEqual([["small: half a thought"], ""]);
    },
  );

  it("has the caret by a press, and keeps it", async () => {
    terminalAfter = 0;
    await stand([pinned(VELA)]);
    await chord("5");
    await types("half a ");
    await chord("2");
    await pressOn(terminal());
    await types("ls");
    expect([drafts(), terminal().value]).toEqual([["small: half a "], "ls"]);
    expect([smallChatNow()?.open, document.activeElement]).toEqual([true, terminal()]);
  });
});

describe("⌘C, with a note selected on the desk", () => {
  const cards = (): readonly Card[] => cardsStore.snapshot().cards;
  afterEach(() => {
    for (const card of cards()) cardsStore.remove(card.id);
  });

  it("copies the chat's words after a press on them, and is the desk's Make a card after a press there", async () => {
    putAway.push(standConversationLayout());
    await stand([VELA], talked(VELA));
    await selectNote();
    await open(VELA.id);
    await pressOn($('.vf-small-chat [data-conv-row="turn"] p'));
    expect($(".vf-small-chat-glass").contains(document.activeElement)).toBe(true);
    // the browser's own copy, of what is selected there
    expect(await chord("c")).toBe(false);
    expect(cards()).toEqual([]);
    await pressOn($(".desk"));
    expect(document.activeElement).toBe(document.body);
    expect(await chord("c")).toBe(true);
    await until(() => cards().length === 1);
    expect(smallChatNow()?.open).toBe(true);
  });
});

describe("a spark made in the window", () => {
  /** Create is pressed on the New spark sheet, opened from Chat. The spark, whose first session is still starting, and
   * the way fieldd's answer comes. */
  async function create(): Promise<{
    readonly made: SparkSummary;
    readonly answer: () => Promise<void>;
  }> {
    const { session: _, ...made } = spark("Polaris", 12, { turnedAt: null });
    let done: (spark: SparkSummary) => void = nothing;
    hatch = () =>
      new Promise((resolve) => {
        done = resolve;
      });
    await goTo("assistant");
    await chord("n");
    expect(surfaceNow).toBe("new-spark");
    const button = $<HTMLButtonElement>(".vf-new-spark-foot button:last-child");
    await until(() => !button.disabled);
    await pressOn(button);
    return {
      made,
      answer: async () => {
        await act(async () => done(made));
        await settle();
      },
    };
  }

  it("on Canvas by the time it is, its chat opens there: it waits for its row, says hello, and your first message starts it", async () => {
    const field = await stand([VELA]);
    const { made, answer } = await create();
    await chord("1");
    expect([surfaceNow, smallChatNow()]).toEqual([null, null]);
    await answer();
    expect(smallChatNow()).toMatchObject({ spark: made.id, open: true });
    expect($(".vf-small-chat").childElementCount).toBe(0);
    // no hand opened it
    expect(document.activeElement).toBe(document.body);
    await field.hears([VELA, made]);
    await settle();
    // nor has the message it has now taken a caret
    expect([headName(), document.activeElement]).toEqual(["Polaris", document.body]);
    expect(there('.vf-small-chat [data-row="hello"]')).toBe(true);
    expect(row()).toEqual(["Polaris"]);
    await pressOn(draft());
    await types("hi");
    await press("Enter");
    expect(field.asked.opened).toEqual([made.id]);
    expect(field.said()).toEqual([[made.id, "hi"]]);
    // Chat keeps the thread it was on
    await fold();
    await goTo("assistant");
    expect(chatOn()).toEqual(["Vela", VELA.id]);
  });

  it("in Chat all along, it is Chat's, and no chat opens over it or over the next view", async () => {
    const field = await stand([VELA]);
    const { made, answer } = await create();
    await field.hears([VELA, made]);
    await answer();
    await until(() => surfaceNow === null);
    expect([chatOn(), smallChatNow()]).toEqual([["Polaris", made.id], null]);
    await goTo("canvas");
    expect(there(".vf-small-chat")).toBe(false);
  });
});

describe("folded, nothing goes on in it unseen", () => {
  it("stands as its fold drew it while its spark goes to work, and says so as it opens", async () => {
    const field = await stand([VELA]);
    await open(VELA.id);
    const before = status();
    await fold();
    await field.moves([run(VELA, "working")]);
    expect(status()).toBe(before);
    await open(VELA.id);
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
    await types("ask @");
    expect([surfaceNow, there(".vf-chat-at")]).toEqual(["at", true]);
    await fold();
    expect([surfaceNow, there(".vf-chat-at")]).toEqual([null, false]);
    await open(VELA.id);
    expect(there(".vf-chat-at")).toBe(false);
    expect(drafts()).toEqual(["small: ask @"]);
  });

  it("takes the profile's card with it, which would go on taking the window's Escape", async () => {
    await stand([VELA]);
    await open(VELA.id);
    await pressOn($(".vf-small-chat .vf-spark-name-door"));
    expect(there(".vf-spark-profile")).toBe(true);
    await fold();
    expect(there(".vf-spark-profile")).toBe(false);
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await press("Escape")).toBe(false);
  });
});

describe("in reach, and in motion", () => {
  it("is out of Tab's way while it is folded, and under Settings, which leaves it standing", async () => {
    await stand([VELA]);
    /** how much of the chat Tab can come to */
    const stops = (): number =>
      [
        ...$(".vf-small-chat-glass").querySelectorAll<HTMLElement>(
          "button, [contenteditable], [tabindex]",
        ),
      ].filter((each) => each.tabIndex >= 0 && each.closest("[inert]") === null).length;
    await open(VELA.id);
    const all = stops();
    expect(all).toBeGreaterThan(3);
    await settings(true);
    expect([smallChatNow()?.open, stops()]).toEqual([true, 0]);
    await settings(false);
    expect(stops()).toBe(all);
    await fold();
    expect(stops()).toBe(0);
  });

  it("grows out of its star, and where motion is reduced stands at its size from the first and only fades", async () => {
    const { device } = (
      window as unknown as {
        happyDOM: { settings: { device: { prefersReducedMotion: string } } };
      }
    ).happyDOM.settings;
    const asked = device.prefersReducedMotion;
    const src = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
    const sheet = document.createElement("style");
    sheet.textContent = readFileSync(join(src, "frame/sparks/small-chat-shell.css"), "utf8");
    document.head.append(sheet);
    putAway.push(() => {
      device.prefersReducedMotion = asked;
      sheet.remove();
    });
    await stand([VELA]);
    /** the glass's box, and what of it moves */
    const glass = (): { readonly box: string[]; readonly moves: string[] } => {
      const { top, right, width, height, transition } = getComputedStyle($(".vf-small-chat-glass"));
      return {
        box: [top, right, width, height],
        moves: transition.split(/,(?![^(]*\))/u).map((each) => each.trim().split(" ")[0] ?? ""),
      };
    };
    const OPEN = ["0px", "0px", "100%", "100%"];
    await open(VELA.id);
    expect(glass().box).toEqual(OPEN);
    await fold();
    expect(glass().box).not.toEqual(OPEN);
    device.prefersReducedMotion = "reduce";
    for (const turn of [() => open(VELA.id), fold]) {
      await turn();
      expect(glass()).toEqual({ box: OPEN, moves: ["opacity", "visibility"] });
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

  const box = (selector: string, rect: DOMRect): void => {
    $(selector).getBoundingClientRect = () => rect;
  };
  const under = (top: Element): CardTarget | null => cardTargets.at(POINT.x, POINT.y, top);

  it.each([
    ["the chat over another view", ".vf-small-chat", () => open(VELA.id)],
    ["Chat's own view", ".vf-chat-thread", () => goTo("assistant")],
  ])(
    "is the composer's in %s: it rings the composer, says its words, and lands as a chip in the draft",
    async (_, thread, shows) => {
      await stand([VELA]);
      await shows();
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
    },
  );

  it("is nobody's while the chat is folded, under Settings, or while its box waits for its spark", async () => {
    await stand([VELA]);
    await open(VELA.id);
    box(".vf-small-chat", THREAD);
    box(".vf-small-chat .vf-chat-composer", COMPOSER);
    const flow = $(".vf-small-chat .vf-chat-flow");
    expect(under(flow)).not.toBeNull();
    await settings(true);
    expect(under(flow)).toBeNull();
    await settings(false);
    expect(under(flow)).not.toBeNull();
    await fold();
    expect(cardTargets.list()).toEqual([]);
    await comes("sp-nova0001");
    box(".vf-small-chat", THREAD);
    expect(under($(".vf-small-chat"))).toBeNull();
  });
});
