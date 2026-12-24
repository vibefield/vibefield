// @vitest-environment happy-dom
/**
 * SA-5 (2026-12-24) — the window's feed hears its desktop's sparks as they change, and pins them
 * (`chat/sparks-feed.ts`; DESIGN.md §8 "The sparks' row"): the two doors over the window's client, read from the
 * contract's goldens (the window side of EL9: `compose.sparks.subscribe`, `compose.sparks.pin`); a frame, which is the
 * list whole; the stream refused, for good or until it can be asked again; a pin asked for here; the first job of a
 * spark heard before it is awake; and the row's ids, one array while no pin moves. The board, the queue and Chat's list
 * as it is drawn are chat-view.test.tsx's and needs-card.test.tsx's; a first job sent is chat-thread-items.test.tsx's;
 * which sparks stand in the row is spark-pins.test.ts's.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type AgentFieldRow,
  ComposeSparksListResult,
  ComposeSparksPinParams,
  ComposeSparksPinResult,
  SPARK_PINS_RESOURCE,
  type SparkId,
  type SparkSummary,
} from "@vibefield/contracts";
import { type FielddClient, FielddRpcError } from "@vibefield/fieldd-client";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  chooseSpark,
  refreshSparks,
  type SparksPort,
  sparkEntryNow,
  sparksPortOver,
  sparksReadingNow,
  startSparksFeed,
  takeFirstJob,
  useSparkPinner,
  useSparkPins,
  useSparksReading,
} from "../src/chat/sparks-feed";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const golden = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), `../../contracts/fixtures/${name}`),
      "utf8",
    ),
  );

const VELA: SparkId = "sp-vela01";
const JUNO: SparkId = "sp-j8n4w2re";
const LYRA: SparkId = "sp-lyra01";

/** The golden list as each answer brings it, every spark an object of its own: Juno, Lyra and Vela, by their last
 * activity, with Vela pinned first and Juno after it. `over` is what one of them says instead. */
function listed(over: Partial<Record<SparkId, Partial<SparkSummary>>> = {}): SparkSummary[] {
  const { sparks } = ComposeSparksListResult.parse(golden("compose-sparks-list.pinned.json"));
  return sparks.map((spark) => ({ ...spark, ...over[spark.id] }));
}
const KIWI = ComposeSparksPinResult.parse(golden("compose-sparks-pin.valid.json")).spark;

/** The golden board's rows: Vela's own run, and an agent that is no spark's. */
const BOARD = (golden("agent-field-snapshot.turned.json") as { rows: AgentFieldRow[] }).rows;
const VELAS_RUN = BOARD.find((row) => row.spark === VELA) as AgentFieldRow;
const AN_AGENT = BOARD.find((row) => row.spark === undefined) as AgentFieldRow;

const CLOSED = new FielddRpcError("UNAVAILABLE", "connection closed", true);
const NO_DOOR = new FielddRpcError("NOT_FOUND", "method not found", false);
const UNREADABLE = new FielddRpcError("UNAVAILABLE", "the sparks can't be read", true, {
  service: "compose",
  state: "records-unreadable",
});

let stopFeed: (() => void) | null = null;
const roots: Root[] = [];
afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  stopFeed?.();
  stopFeed = null;
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** A port the test drives: the list's answer, the stream's, the board's rows, a pin's, and the client's reconnects. */
function scripted() {
  const port = {
    /** the list's next answer, or its refusal */
    list: listed() as SparkSummary[] | Error,
    lists: 0,
    /** the stream's next answer: the sparks it opens with, or its refusal */
    stream: listed() as SparkSummary[] | Error,
    streams: 0,
    stopped: 0,
    /** a pin's answer, or its refusal */
    pin: KIWI as SparkSummary | Error,
    /** the list from a pin's answer on, where it isn't the one before it */
    afterPin: null as SparkSummary[] | null,
    pinned: [] as { readonly spark: SparkId; readonly pinned: boolean }[],
  };
  const reconnects = new Set<() => void>();
  let hear: ((sparks: readonly SparkSummary[]) => void) | null = null;
  let move: ((payload: unknown, kind: "snapshot" | "delta") => void) | null = null;
  let revision = 0;
  const elsewhere = async (): Promise<never> => {
    throw new Error("not asked here");
  };
  const door: SparksPort = {
    list: async () => {
      port.lists += 1;
      if (port.list instanceof Error) throw port.list;
      return structuredClone(port.list);
    },
    watch: async (onFrame) => {
      move = onFrame;
      onFrame({ revision, rows: [] }, "snapshot");
      return () => undefined;
    },
    watchNeeds: async (onItems) => {
      onItems([]);
      return () => undefined;
    },
    watchSparks: async (onSparks) => {
      port.streams += 1;
      if (port.stream instanceof Error) throw port.stream;
      hear = onSparks;
      onSparks(structuredClone(port.stream));
      return () => {
        port.stopped += 1;
      };
    },
    pin: async (spark, pinned) => {
      port.pinned.push({ spark, pinned });
      // fieldd takes the pin after the ask, so a list asked for beside it, and not after it, is the old one
      await Promise.resolve();
      if (port.afterPin !== null) port.list = port.afterPin;
      if (port.pin instanceof Error) throw port.pin;
      return port.pin;
    },
    onReconnected: (listener) => {
      reconnects.add(listener);
      return () => reconnects.delete(listener);
    },
    answer: elsewhere,
    open: elsewhere,
    say: elsewhere,
    pause: elsewhere,
    terminate: elsewhere,
  };
  return {
    port,
    door,
    /** the stream says the sparks as they stand now */
    frame: async (sparks: readonly SparkSummary[]) => {
      if (hear === null) throw new Error("no stream stands");
      const tell = hear;
      await act(async () => tell(structuredClone(sparks)));
    },
    /** the board gains a row */
    board: async (row: AgentFieldRow) => {
      const since = revision;
      revision += 1;
      await act(async () => move?.({ since, revision, upserts: [row], removed: [] }, "delta"));
      await settle();
    },
    reconnect: async () => {
      await act(async () => {
        for (const listener of [...reconnects]) listener();
      });
      await settle();
    },
  };
}

async function start(door: SparksPort): Promise<void> {
  act(() => {
    stopFeed = startSparksFeed(door);
  });
  await settle();
}

/** The list asked again, as a hatch or a wake asks it. */
async function askList(): Promise<void> {
  await act(async () => refreshSparks());
  await settle();
}

/** What a component that reads `hook` alone was drawn with, draw by draw. */
function drawn<T>(hook: () => T): { readonly draws: readonly T[]; now(): T } {
  const draws: T[] = [];
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  const Reader = (): null => {
    draws.push(hook());
    return null;
  };
  act(() => root.render(createElement(Reader)));
  return { draws, now: () => draws.at(-1) as T };
}

/** The names in Chat's list, in its order. */
function names(): string[] {
  const reading = drawn(useSparksReading).now();
  return reading.state === "ready" ? reading.entries.map((entry) => entry.spark.name) : [];
}
const pins = (): readonly SparkId[] => drawn(useSparkPins).now();

describe("the sparks' stream and a pin over the window's client (the window side of EL9)", () => {
  /** A client whose subscribe hears `early` before it answers `snapshot`, as a busy socket can. */
  function streaming(snapshot: unknown, early: readonly unknown[] = []) {
    const asked: unknown[] = [];
    let stopped = 0;
    const client = {
      subscribe: async (
        method: string,
        params: unknown,
        onEvent: (payload: unknown, kind: "snapshot" | "delta") => void,
      ) => {
        asked.push([method, params]);
        for (const payload of early) onEvent(payload, "delta");
        return {
          subId: "ps-1",
          snapshot,
          unsubscribe: () => {
            stopped += 1;
          },
        };
      },
    } as unknown as FielddClient;
    return { client, asked, stopped: () => stopped };
  }

  it("hears its own desktop's sparks: the golden's list whole, and a change heard before that answer after it", async () => {
    const heard: string[][] = [];
    const s = streaming(golden("compose-sparks-list.pinned.json"), [{ sparks: [] }]);
    const stop = await sparksPortOver(s.client).watchSparks((sparks) =>
      heard.push(sparks.map((spark) => `${spark.name} ${spark.pinnedAt ?? "not pinned"}`)),
    );
    expect(s.asked).toEqual([["compose.sparks.subscribe", {}]]);
    expect(heard).toEqual([
      ["Juno 2026-12-24T09:13:02.551Z", "Lyra not pinned", "Vela 2026-12-24T09:12:40.318Z"],
      [],
    ]);
    stop();
    expect(s.stopped()).toBe(1);
  });

  it("passes over a spark it cannot read and tells the rest, and tells nobody of a frame with no list", async () => {
    const heard: string[][] = [];
    const { sparks } = golden("compose-sparks-list.pinned.json") as { sparks: unknown[] };
    const s = streaming({ sparks: [{ id: LYRA, name: 7 }, ...sparks.slice(1)] }, [
      { sparks: "nope" },
      { items: [] },
      null,
      42,
    ]);
    await sparksPortOver(s.client).watchSparks((told) => heard.push(told.map(({ name }) => name)));
    expect(heard).toEqual([["Lyra", "Vela"]]);
  });

  it("pins a spark by saying on or off outright, and reads the spark fieldd hands back", async () => {
    const ask = ComposeSparksPinParams.parse(golden("compose-sparks-pin-params.valid.json"));
    const asked: unknown[] = [];
    const client = {
      request: async (method: string, body: unknown) => {
        asked.push([method, body]);
        return golden("compose-sparks-pin.valid.json");
      },
    } as unknown as FielddClient;
    const kiwi = await sparksPortOver(client).pin(ask.spark, true);
    expect([kiwi.id, kiwi.pinnedAt]).toEqual([ask.spark, "2026-12-24T09:15:27.006Z"]);
    await sparksPortOver(client).pin(ask.spark, false);
    // the golden's own ask names another desktop, as a phone's can: a window asks its own, and names none
    expect(asked).toEqual([
      ["compose.sparks.pin", { spark: ask.spark, pinned: true }],
      ["compose.sparks.pin", { spark: ask.spark, pinned: false }],
    ]);
    // a reply that is not a spark is a refusal thrown, never a guess
    const garbled = { request: async () => ({ spark: { id: 7 } }) } as unknown as FielddClient;
    await expect(sparksPortOver(garbled).pin(ask.spark, true)).rejects.toThrow();
  });
});

describe("a frame of the stream", () => {
  it("is the list from then on: a pin and a spark made on another screen are here with nothing asked", async () => {
    const s = scripted();
    await start(s.door);
    expect([names(), pins()]).toEqual([
      ["Juno", "Lyra", "Vela"],
      [VELA, JUNO],
    ]);
    const asked = s.port.lists;
    await s.frame([...listed({ [LYRA]: { pinnedAt: "2026-12-24T09:14:00.000Z" } }), KIWI]);
    expect([names(), pins()]).toEqual([
      ["Juno", "Lyra", "Vela", "Kiwi"],
      [VELA, JUNO, LYRA, KIWI.id],
    ]);
    await s.frame(listed().filter((spark) => spark.id !== VELA));
    expect([names(), pins()]).toEqual([["Juno", "Lyra"], [JUNO]]);
    expect(s.port.lists).toBe(asked);
  });

  it("gives way to an ask answered after it, and an ask to a frame: the one that comes last was read last", async () => {
    const s = scripted();
    await start(s.door);
    const lyraToo = listed({ [LYRA]: { pinnedAt: "2026-12-24T09:14:00.000Z" } });
    await s.frame(lyraToo);
    // Lyra's pin was taken off before fieldd read the list it answers with
    await askList();
    expect(pins()).toEqual([VELA, JUNO]);
    await s.frame(lyraToo);
    expect(pins()).toEqual([VELA, JUNO, LYRA]);
  });

  it("opens Chat where the list was refused, and a refusal after it leaves its sparks standing", async () => {
    const s = scripted();
    s.port.list = UNREADABLE;
    // the stream stands, and says nothing yet
    let hear: ((sparks: readonly SparkSummary[]) => void) | null = null;
    await start({
      ...s.door,
      watchSparks: async (onSparks) => {
        hear = onSparks;
        return () => undefined;
      },
    });
    expect(drawn(useSparksReading).now()).toEqual({
      state: "unavailable",
      reason: "the sparks can't be read",
    });
    await act(async () => hear?.(listed()));
    expect(names()).toEqual(["Juno", "Lyra", "Vela"]);
    await askList();
    expect(names()).toEqual(["Juno", "Lyra", "Vela"]);
  });

  it("moves no spark in Chat's list by its pin: newest activity first, as before", async () => {
    const s = scripted();
    const none = { [VELA]: { pinnedAt: null }, [JUNO]: { pinnedAt: null } };
    s.port.list = listed(none);
    s.port.stream = listed(none);
    await start(s.door);
    expect([names(), pins()]).toEqual([["Juno", "Lyra", "Vela"], []]);
    await s.frame(listed({ ...none, [VELA]: { pinnedAt: "2026-12-24T09:12:40.318Z" } }));
    expect([names(), pins()]).toEqual([["Juno", "Lyra", "Vela"], [VELA]]);
  });
});

describe("a stream refused", () => {
  it("for good (a fieldd without the door) leaves the asked list standing, and is never asked for again", async () => {
    const s = scripted();
    s.port.stream = NO_DOOR;
    await start(s.door);
    expect([names(), pins()]).toEqual([
      ["Juno", "Lyra", "Vela"],
      [VELA, JUNO],
    ]);
    await s.reconnect();
    s.port.list = listed({ [JUNO]: { pinnedAt: null } });
    await askList();
    // the list is still asked for, and its pins are the row's
    expect(pins()).toEqual([VELA]);
    expect(s.port.streams).toBe(1);
  });

  it("as the connection closed under the ask is asked for once the client is connected again, and no more once it stands", async () => {
    const s = scripted();
    s.port.stream = CLOSED;
    await start(s.door);
    expect([names(), s.port.streams]).toEqual([["Juno", "Lyra", "Vela"], 1]);
    s.port.stream = [...listed(), KIWI];
    await s.reconnect();
    expect([names(), s.port.streams]).toEqual([["Juno", "Lyra", "Vela", "Kiwi"], 2]);
    // a stream that stands is the client's to replay
    await s.reconnect();
    await askList();
    expect(s.port.streams).toBe(2);
  });

  it("while fieldd can't read its sparks is asked for once a list is read, since no reconnect will come", async () => {
    const s = scripted();
    s.port.list = UNREADABLE;
    s.port.stream = UNREADABLE;
    await start(s.door);
    await askList();
    expect([sparksReadingNow(), s.port.streams]).toEqual(["unavailable", 1]);
    s.port.list = listed();
    // still refused: said by nothing, and asked for once for each list read
    await askList();
    expect([names(), s.port.streams]).toEqual([["Juno", "Lyra", "Vela"], 2]);
    s.port.stream = listed();
    await askList();
    expect(s.port.streams).toBe(3);
    await s.frame([...listed(), KIWI]);
    expect(names()).toEqual(["Juno", "Lyra", "Vela", "Kiwi"]);
    await askList();
    expect(s.port.streams).toBe(3);
  });
});

describe("a pin asked for in this window", () => {
  it("answers the spark as fieldd left it, and shows at once: the list is asked for after it, with or without a stream", async () => {
    const s = scripted();
    s.port.stream = NO_DOOR;
    await start(s.door);
    const pinner = drawn(useSparkPinner).now();
    s.port.afterPin = [...listed(), KIWI];
    let answered: SparkSummary | undefined;
    await act(async () => {
      answered = await pinner?.(KIWI.id, true);
    });
    await settle();
    expect(answered).toBe(KIWI);
    expect(s.port.pinned).toEqual([{ spark: KIWI.id, pinned: true }]);
    expect(pins()).toEqual([VELA, JUNO, KIWI.id]);
  });

  it("throws fieldd's refusal for the act that asked to say, and asks for the list then too", async () => {
    const s = scripted();
    await start(s.door);
    const pinner = drawn(useSparkPinner).now();
    const full = new FielddRpcError("RESOURCE_EXHAUSTED", "at most 5 sparks can be pinned", false, {
      resource: SPARK_PINS_RESOURCE,
      limit: 5,
    });
    s.port.pin = full;
    // the row filled up on another screen, which this window hears by asking, ahead of the stream
    const mira = { ...KIWI, id: "sp-mira01", name: "Mira", pinnedAt: "2026-12-24T09:16:00.000Z" };
    const lyraToo = listed({ [LYRA]: { pinnedAt: "2026-12-24T09:14:00.000Z" } });
    s.port.afterPin = [...lyraToo, KIWI, mira];
    const asked = s.port.lists;
    await act(async () => {
      await expect(pinner?.("sp-nova01", true)).rejects.toBe(full);
    });
    await settle();
    expect(s.port.lists).toBe(asked + 1);
    expect(pins()).toEqual([VELA, JUNO, LYRA, KIWI.id, mira.id]);
  });

  it("can be asked for while a feed runs, its sparks read or not, and never while none does", async () => {
    expect(drawn(useSparkPinner).now()).toBeNull();
    const s = scripted();
    s.port.list = UNREADABLE;
    s.port.stream = UNREADABLE;
    await start(s.door);
    expect(sparksReadingNow()).toBe("unavailable");
    expect(drawn(useSparkPinner).now()).toBeTypeOf("function");
    s.port.list = listed();
    await askList();
    expect(sparksReadingNow()).toBe("ready");
    expect(drawn(useSparkPinner).now()).toBeTypeOf("function");
    act(() => stopFeed?.());
    expect(drawn(useSparkPinner).now()).toBeNull();
  });
});

describe("the first job of a spark heard before it is awake", () => {
  const JOB = "Keep track of my agents";
  /** Kiwi's record as its hatch first writes it, which the stream tells before its session starts. */
  const { session: _session, pinnedAt: _pinnedAt, ...BORN } = KIWI;

  it("waits until the list names its session, so that Chat never asks to wake a spark that is up, and goes once", async () => {
    const s = scripted();
    await start(s.door);
    await s.frame([...listed(), BORN]);
    // the hatch answers, and the sheet hands Chat the job while the list still says the spark as it was born
    act(() => chooseSpark(KIWI.id, JOB));
    expect(takeFirstJob(KIWI.id)).toBeNull();
    await s.frame([...listed(), KIWI]);
    expect([takeFirstJob(KIWI.id), takeFirstJob(KIWI.id)]).toEqual([JOB, null]);
  });

  it("goes as soon as its run shows on the board, though the list doesn't name the session yet", async () => {
    const s = scripted();
    await start(s.door);
    s.port.list = [...listed(), BORN];
    await s.frame([...listed(), BORN]);
    act(() => chooseSpark(KIWI.id, JOB));
    expect(takeFirstJob(KIWI.id)).toBeNull();
    await s.board({ ...VELAS_RUN, runtimeRunId: "run-kiwi", spark: KIWI.id });
    expect(sparkEntryNow(KIWI.id)?.spark.session).toBeUndefined();
    expect(takeFirstJob(KIWI.id)).toBe(JOB);
  });
});

describe("the row's ids (useSparkPins)", () => {
  it("are one array while no pin moves, so the row draws again only when one does", async () => {
    const s = scripted();
    await start(s.door);
    const row = drawn(useSparkPins);
    const chat = drawn(useSparksReading);
    const held = row.now();
    const before = { row: row.draws.length, chat: chat.draws.length, lists: s.port.lists };
    expect(held).toEqual([VELA, JUNO]);
    // an agent at work on the board; Vela's own run there, for which the list is asked again; a record that moved
    await s.board(AN_AGENT);
    await s.board(VELAS_RUN);
    await s.frame(listed({ [LYRA]: { updatedAt: "2026-12-24T10:00:00.000Z" } }));
    expect(s.port.lists).toBe(before.lists + 1);
    expect(chat.draws.length).toBeGreaterThanOrEqual(before.chat + 3);
    expect(row.now()).toBe(held);
    expect(row.draws.length).toBe(before.row);
    // Vela's pin taken off and made again: the same two sparks, Vela last
    await s.frame(listed({ [VELA]: { pinnedAt: "2026-12-24T10:01:00.000Z" } }));
    expect(row.now()).toEqual([JUNO, VELA]);
  });

  it("are none before the sparks are read, and none once the feed stops", async () => {
    const s = scripted();
    s.port.list = UNREADABLE;
    s.port.stream = UNREADABLE;
    const row = drawn(useSparkPins);
    const none = row.now();
    expect(none).toEqual([]);
    await start(s.door);
    expect(row.now()).toBe(none);
    s.port.list = listed();
    await askList();
    expect(row.now()).toEqual([VELA, JUNO]);
    act(() => stopFeed?.());
    expect(row.now()).toBe(none);
  });
});

describe("the feed stopped", () => {
  it("stops its stream, and hears nothing more", async () => {
    const s = scripted();
    await start(s.door);
    expect(sparkEntryNow(VELA)?.spark.name).toBe("Vela");
    act(() => stopFeed?.());
    expect(s.port.stopped).toBe(1);
    await s.frame(listed());
    expect(sparksReadingNow()).toBe("opening");
  });

  it("stops a stream that answers only after it", async () => {
    const s = scripted();
    let answer: (stop: () => void) => void = () => undefined;
    let stopped = 0;
    await start({
      ...s.door,
      watchSparks: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    act(() => stopFeed?.());
    await act(async () =>
      answer(() => {
        stopped += 1;
      }),
    );
    expect(stopped).toBe(1);
  });
});
