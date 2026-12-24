// @vitest-environment happy-dom
/**
 * WHO IS ASKED WHETHER A CARD'S THING IS THERE (CF, 2026-12-17; DESIGN.md §8 "The hand", a card goes with its thing), each on
 * the real thing: a board on ICE's engine and its document; fieldd's own board of agents and terminals
 * (`model-board-fixture.ts`); the window's feed of runs and sparks.
 */

import type { SessionSummary } from "@vibecook/ghosttea-protocol";
import { type CanvasEngine, type DocSession, type Entity, setWidgetProps } from "@vibecook/ice";
import { createMemoryBlobStore } from "@vibecook/ice/desk/kit";
import type { AgentFieldRow, SparkSummary } from "@vibefield/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { feedThings } from "../src/chat/feed-things";
import { type SparksPort, startSparksFeed } from "../src/chat/sparks-feed";
import { deskThings, seenOnTheDesk } from "../src/field/desk/copy/desk-things";
import { deskObjects, type MountedDesk, publishDesk } from "../src/field/desk/desk-door";
import { buildRegistry, createFieldEngine, seedField } from "../src/field-engine";
import type { DoorClient } from "../src/godview/monitor/doors";
import { handBoardOver, sessionThings } from "../src/godview/monitor/session-things";
import { type FieldHost, setHost } from "../src/host";
import { managedSummary } from "./managed-session-fixture";
import { type ScriptedModelBoard, scriptedModelBoard, terminalInfoOf } from "./model-board-fixture";

const PEER = "desk-peer";
const turns = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe("a desk object, asked of its board", () => {
  let ce: CanvasEngine;
  /** a note, and a pad beside it */
  let objects: readonly [Entity, Entity];
  let unpublish: () => void;
  const keyOf = (entity: Entity): string =>
    (ce.docs.current() as DocSession).store.keyOf(entity) as string;
  const deskOf = (docId: string): MountedDesk =>
    ({ engine: ce, docId, generation: 1, mount: 0, theme: "light" }) as unknown as MountedDesk;
  const object = (key: string, docId = "board-1") => ({ is: "object", docId, key }) as const;

  beforeEach(async () => {
    ce = createFieldEngine(buildRegistry());
    await seedField(ce, ce.docs.create(), createMemoryBlobStore(), undefined, { examples: true });
    const one = (type: string) => deskObjects(ce, type)[0]?.entity as Entity;
    objects = [one("desk.note"), one("vibefield.comment-pad")];
    unpublish = publishDesk(deskOf("board-1"));
  });
  afterEach(() => {
    unpublish();
    ce.dispose();
  });

  it("is there until it is deleted, and back with an undo; the one beside it never moves", async () => {
    const [first, second] = objects.map(keyOf) as [string, string];
    const moved = vi.fn();
    const off = deskThings.follow(moved);
    expect(deskThings.read(object(first))).toBe("there");
    expect(deskThings.read(object(second))).toBe("there");
    ce.ops.setSelection([objects[0]]);
    ce.ops.deleteSelection();
    await turns();
    expect(moved).toHaveBeenCalled();
    expect(deskThings.read(object(first))).toEqual({
      gone: "That object is no longer on the desk",
    });
    expect(deskThings.read(object(second))).toBe("there");
    off();
    const heard = moved.mock.calls.length;
    ce.docs.undo();
    await turns();
    expect(moved).toHaveBeenCalledTimes(heard);
  });

  it("stays there while it is written on", async () => {
    const key = keyOf(objects[0]);
    expect(deskThings.read(object(key))).toBe("there");
    const { store } = ce.docs.current() as DocSession;
    setWidgetProps(store, ce.world, objects[0], { text: "Ship it." });
    await turns();
    expect(deskThings.read(object(key))).toBe("there");
  });

  it("can't tell of another board's, of a board not open, or of one put up that never held it", async () => {
    const key = keyOf(objects[0]);
    expect(deskThings.read(object(key))).toBe("there");
    expect(deskThings.read(object(key, "board-2"))).toBe("unsure");
    // the same board opened again, blank: a document of its own, which has never held the key
    ce.docs.close();
    expect(deskThings.read(object(key))).toBe("unsure");
    ce.docs.create();
    expect(deskThings.read(object(key))).toBe("unsure");
    unpublish();
    expect(deskThings.read(object(key))).toBe("unsure");
    unpublish = publishDesk(deskOf("board-1"));
  });

  it("knows what a card is being made from, so one deleted before its card is dealt has gone", async () => {
    const key = keyOf(objects[0]);
    const off = deskThings.follow(() => undefined);
    seenOnTheDesk(deskOf("board-1"), [key]);
    ce.ops.setSelection([objects[0]]);
    ce.ops.deleteSelection();
    await turns();
    expect(deskThings.read(object(key))).toMatchObject({ gone: expect.any(String) });
    off();
  });
});

describe("a terminal, and another desktop's agent, asked of fieldd's board", () => {
  let board: ScriptedModelBoard;
  const shell = (id: string) =>
    terminalInfoOf({
      id,
      createdAtMs: Date.parse("2026-12-17T08:00:00.000Z"),
      cwd: "/Users/me/vibe-field",
    } as SessionSummary);
  const terminal = (id: string, device?: string) =>
    ({ is: "terminal", terminal: id, ...(device === undefined ? {} : { device }) }) as const;
  const agent = (run: string) => ({ is: "agent", run, device: PEER }) as const;

  beforeEach(() => {
    board = scriptedModelBoard();
  });
  afterEach(() => board.dispose());

  it("is there while its desktop lists it; an agent started in it is told apart from its closing", async () => {
    board.floor([shell("pty-1"), shell("pty-2")]);
    const things = sessionThings(board.port);
    const moved = vi.fn();
    const off = things.follow(moved);
    expect(things.read(terminal("pty-1"))).toBe("unsure"); // the board has not answered
    await turns();
    expect(things.read(terminal("pty-1"))).toBe("there");
    expect(things.read(terminal("pty-2"))).toBe("there");
    moved.mockClear();
    board.publish([managedSummary({ runtimeRunId: "run-1", terminalSessionId: "pty-1" })]);
    await turns();
    expect(moved).toHaveBeenCalled();
    expect(things.read(terminal("pty-1"))).toEqual({
      gone: "An agent is running in that terminal now",
    });
    board.floor([shell("pty-1")]);
    await turns();
    expect(things.read(terminal("pty-2"))).toEqual({ gone: "That terminal has closed" });
    off();
  });

  it("another desktop's agent is there until its run ends; asleep, nothing on that desktop has gone", async () => {
    const run = managedSummary({ runtimeRunId: "run-p" });
    board.peer({ device: PEER, rows: [run], terminals: [shell("pty-p")] });
    const things = sessionThings(board.port);
    const off = things.follow(() => undefined);
    await turns();
    expect(things.read(agent("run-p"))).toBe("there");
    expect(things.read(terminal("pty-p", PEER))).toBe("there");
    board.push({ device: PEER, state: "asleep", asOf: new Date().toISOString() });
    await turns();
    expect(things.read(agent("run-p"))).toBe("unsure");
    expect(things.read(terminal("pty-p", PEER))).toBe("unsure");
    board.push({ device: PEER, state: "live", asOf: new Date().toISOString() });
    board.peer({ device: PEER, state: "live", rows: [], terminals: [shell("pty-p")] });
    await turns();
    expect(things.read(agent("run-p"))).toEqual({ gone: "That agent has ended" });
    expect(things.read(terminal("pty-p", PEER))).toBe("there");
    off();
  });

  it("says nothing of a terminal the board has not listed yet", async () => {
    const things = sessionThings(board.port);
    const off = things.follow(() => undefined);
    await turns();
    expect(things.read(terminal("pty-new"))).toBe("unsure");
    off();
  });

  it("asks only while a card is followed, once for all of them", async () => {
    const things = sessionThings(board.port);
    expect(board.opened()).toBe(0);
    const offs = [things.follow(() => undefined), things.follow(() => undefined)];
    await turns();
    expect(board.opened()).toBe(1);
    offs[0]?.();
    expect(board.closed()).toBe(0);
    offs[1]?.();
    expect(board.closed()).toBe(1);
    expect(things.read(terminal("pty-1"))).toBe("unsure");
  });

  it("reads the remote cut at a person's pace and never as a screen, so no agent is marked seen by a card", async () => {
    const asked: unknown[] = [];
    const request = vi.fn();
    const client = {
      request,
      subscribe: async (method: string, params: unknown) => {
        asked.push([method, params]);
        return { snapshot: { devices: [] }, unsubscribe: () => undefined };
      },
    } as unknown as DoorClient;
    const things = sessionThings(handBoardOver(client));
    const off = things.follow(() => undefined);
    await turns();
    off();
    expect(asked).toEqual([
      ["agent.subscribe", { projection: "remote", scope: "mesh", minIntervalMs: 1_000 }],
    ]);
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps terminals and other desktops' agents; this desktop's agents are the feed's", () => {
    const things = sessionThings(board.port);
    const feed = feedThings();
    const here = { is: "agent", run: "run-1" } as const;
    expect([things.keeps(here), feed.keeps(here)]).toEqual([false, true]);
    expect([things.keeps(agent("run-p")), feed.keeps(agent("run-p"))]).toEqual([true, false]);
    expect([things.keeps(terminal("pty-1")), feed.keeps(terminal("pty-1"))]).toEqual([true, false]);
  });
});

describe("this desktop's agents and sparks, asked of the window's feed", () => {
  const row = (run: string, alive = true) =>
    ({
      runtimeRunId: run,
      revision: 1,
      kind: "claude",
      label: "Claude Code",
      tier: "managed",
      device: "mac",
      status: "idle",
      statusSince: "2026-12-17T08:00:00.000Z",
      stateChangedAt: "2026-12-17T08:00:00.000Z",
      createdAt: "2026-12-17T08:00:00.000Z",
      alive,
      blockers: [],
    }) as unknown as AgentFieldRow;
  const spark = {
    id: "sp-vela01",
    name: "Vela",
    face: { seed: 29 },
    profiles: [],
    createdAt: "2026-12-17T08:00:00.000Z",
    updatedAt: "2026-12-17T08:00:00.000Z",
  } as unknown as SparkSummary;
  let frame: (payload: unknown, kind: "snapshot" | "delta") => void = () => undefined;
  let stop: () => void = () => undefined;
  const start = async (rows: readonly AgentFieldRow[], refuse = false): Promise<void> => {
    setHost({
      logger: { child: () => ({ info: () => undefined, warn: () => undefined }) },
    } as unknown as FieldHost);
    stop = startSparksFeed({
      list: async () => [spark],
      watch: async (onFrame: typeof frame) => {
        if (refuse) throw new Error("no board");
        frame = onFrame;
        onFrame({ revision: 1, rows }, "snapshot");
        return () => undefined;
      },
      watchNeeds: async () => () => undefined,
      watchSparks: async () => () => undefined,
      onReconnected: () => () => undefined,
    } as unknown as SparksPort);
    await turns();
  };
  afterEach(() => stop());
  const agent = (run: string) => ({ is: "agent", run }) as const;

  it("an agent is there while its run is alive, and gone as it ends or leaves the board", async () => {
    await start([row("run-1"), row("run-2")]);
    const things = feedThings();
    const moved = vi.fn();
    const off = things.follow(moved);
    expect(things.read(agent("run-1"))).toBe("there");
    expect(things.read(agent("run-2"))).toBe("there");
    frame({ since: 1, revision: 2, upserts: [row("run-1", false)], removed: ["run-2"] }, "delta");
    expect(moved).toHaveBeenCalled();
    expect(things.read(agent("run-1"))).toEqual({ gone: "That agent has ended" });
    expect(things.read(agent("run-2"))).toEqual({ gone: "That agent has ended" });
    off();
  });

  it("can't tell of a run the board has not held, nor of any while it can't be read", async () => {
    await start([]);
    const things = feedThings();
    expect(things.read(agent("run-new"))).toBe("unsure");
    stop();
    await start([], true);
    expect(things.read(agent("run-1"))).toBe("unsure");
  });

  it("a spark is there while the list holds it, and can't be told before it is read", async () => {
    const things = feedThings();
    expect(things.read({ is: "spark", spark: "sp-vela01" })).toBe("unsure");
    await start([]);
    expect(things.read({ is: "spark", spark: "sp-vela01" })).toBe("there");
    expect(things.read({ is: "spark", spark: "sp-other" })).toBe("unsure");
  });
});
