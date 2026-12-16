import {
  type DocOpenResult,
  decodeJsonPayload,
  decodeLaneFrame,
  encodeJsonFrame,
  encodeLaneFrame,
  encodePresenceFrom,
  LANE_FRAME,
  type LaneFrame,
} from "@vibefield/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FielddRpcError } from "../src/client";
import { DocLaneClient, type LaneWsLike } from "../src/doclane";

// DocLaneClient against a scripted in-memory socket — the client half of the
// :9411 protocol, deterministic (fake timers, no network). The server half +
// the real end-to-end run live in packages/fieldd/test and apps/desktop/test.

const DOC_ID = "1f0d7a2e-3c44-4b8a-9e51-6d2f8c0a7b19";

type Handler = (ws: FakeLaneWs, frame: LaneFrame) => void;

class FakeLaneWs implements LaneWsLike {
  static instances: FakeLaneWs[] = [];
  static handler: Handler = () => {};
  binaryType = "blob";
  readyState = 0;
  sent: LaneFrame[] = [];
  private listeners = new Map<string, Set<(ev: unknown) => void>>();

  constructor(public url: string) {
    FakeLaneWs.instances.push(this);
    queueMicrotask(() => {
      if (this.readyState === 0) {
        this.readyState = 1;
        this.fire("open", {});
      }
    });
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  send(data: Uint8Array): void {
    const frame = decodeLaneFrame(data);
    this.sent.push(frame);
    // Reply on a microtask — a real message event never lands inside the
    // sender's own sync block (the client installs its waiter right after send).
    queueMicrotask(() => FakeLaneWs.handler(this, frame));
  }

  receive(frame: Uint8Array): void {
    // Deliver as ArrayBuffer, the browser/undici binaryType="arraybuffer" shape.
    const buf = frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.byteLength);
    this.fire("message", { data: buf });
  }

  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.fire("close", {});
  }

  /** Server-initiated drop (fieldd restart). */
  drop(): void {
    this.close();
  }

  private fire(type: string, ev: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
}

interface MemoryDoc {
  bytes: Uint8Array | null;
  updates?: Uint8Array[];
  revisionId?: string;
}

/** The well-behaved server script: HELLO→HELLO_OK, GET→DOC+updates, PUT→PUT_OK. */
function happyServer(store: MemoryDoc): Handler {
  let pendingPut: {
    byteLength: number;
    revisionId: string;
    kind?: "checkpoint" | "update";
    baseRevisionId?: string;
  } | null = null;
  return (ws, frame) => {
    if (frame.kind === LANE_FRAME.HELLO) {
      ws.receive(
        encodeJsonFrame(LANE_FRAME.HELLO_OK, 0, {
          docId: DOC_ID,
          hasDoc: store.bytes !== null,
          ...(store.bytes !== null && store.revisionId !== undefined
            ? {
                meta: {
                  engineSchema: 2,
                  savedAt: 1,
                  byteLength: store.bytes.byteLength,
                  baseEpoch: 0,
                  revisionId: store.revisionId,
                  journalEntries: store.updates?.length ?? 0,
                },
              }
            : {}),
        }),
      );
    } else if (frame.kind === LANE_FRAME.GET) {
      if (store.bytes === null)
        ws.receive(encodeJsonFrame(LANE_FRAME.ERR, 0, { kind: "NOT_FOUND", message: "no doc" }));
      else {
        ws.receive(encodeLaneFrame(LANE_FRAME.DOC, 0, store.bytes));
        const sendUpdate = (index: number): void => {
          const update = store.updates?.[index];
          if (update === undefined) return;
          queueMicrotask(() => {
            ws.receive(encodeLaneFrame(LANE_FRAME.DOC_UPDATE, 0, update));
            sendUpdate(index + 1);
          });
        };
        sendUpdate(0);
      }
    } else if (frame.kind === LANE_FRAME.PUT_META) {
      pendingPut = decodeJsonPayload(frame.payload) as typeof pendingPut;
    } else if (frame.kind === LANE_FRAME.PUT) {
      if (pendingPut === null || pendingPut.byteLength !== frame.payload.byteLength) {
        ws.receive(
          encodeJsonFrame(LANE_FRAME.ERR, 0, {
            kind: "PRECONDITION_FAILED",
            message: "meta mismatch",
          }),
        );
      } else {
        if ((pendingPut.kind ?? "checkpoint") === "update") {
          if (pendingPut.baseRevisionId !== store.revisionId) {
            ws.receive(
              encodeJsonFrame(LANE_FRAME.ERR, 0, {
                kind: "PRECONDITION_FAILED",
                message: "stale update base",
              }),
            );
            pendingPut = null;
            return;
          }
          store.updates = [...(store.updates ?? []), frame.payload];
        } else {
          store.bytes = frame.payload;
          store.updates = [];
        }
        store.revisionId = pendingPut.revisionId;
        ws.receive(
          encodeJsonFrame(LANE_FRAME.PUT_OK, 0, {
            revisionId: pendingPut.revisionId,
            byteLength: frame.payload.byteLength,
          }),
        );
      }
      pendingPut = null;
    }
  };
}

function makeClient(opts?: { opTimeoutMs?: number }) {
  const openLane = vi.fn(
    async (): Promise<DocOpenResult> => ({
      docId: DOC_ID,
      laneUrl: "ws://127.0.0.1:0",
      ticket: `ticket-${openLane.mock.calls.length}`,
      hasDoc: false,
    }),
  );
  const client = new DocLaneClient({
    openLane,
    webSocket: FakeLaneWs as unknown as new (url: string) => LaneWsLike,
    ...(opts?.opTimeoutMs !== undefined ? { opTimeoutMs: opts.opTimeoutMs } : {}),
  });
  return { client, openLane };
}

const envelope = (fill: number) => {
  const b = new Uint8Array(64);
  b.set([0x49, 0x43, 0x45, 0x31]); // "ICE1"
  b.fill(fill, 4);
  return b;
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeLaneWs.instances = [];
  FakeLaneWs.handler = () => {};
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DocLaneClient", () => {
  it("attaches, reads null on NOT_FOUND, round-trips a put", async () => {
    const store = { bytes: null as Uint8Array | null };
    FakeLaneWs.handler = happyServer(store);
    const { client } = makeClient();

    const { hasDoc } = await client.attach();
    expect(hasDoc).toBe(false);
    expect(client.status).toBe("attached");
    expect(await client.get()).toBeNull();

    const bytes = envelope(7);
    const receipt = await client.put(bytes, { engineSchema: 2, savedAt: 123 });
    expect(receipt.byteLength).toBe(bytes.byteLength);
    expect(receipt.revisionId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(client.lastPutAt).not.toBeNull();
    expect(Array.from(store.bytes ?? [])).toEqual(Array.from(bytes));
    expect(Array.from((await client.get()) ?? [])).toEqual(Array.from(bytes));
    client.close();
  });

  it("WO mend B: hands a PRESENCE_FROM snapshot to its listeners with the room's sender, and drops one that does not read", async () => {
    const store: MemoryDoc = { bytes: envelope(2), updates: [] };
    FakeLaneWs.handler = happyServer(store);
    const { client } = makeClient();
    const heard: { bytes: number[]; from: string | undefined }[] = [];
    client.onPresence((payload, from) => heard.push({ bytes: Array.from(payload), from }));
    await client.attach();
    const ws = FakeLaneWs.instances[0];
    ws?.receive(
      encodeLaneFrame(
        LANE_FRAME.PRESENCE_FROM,
        0,
        encodePresenceFrom("nPeerA", new Uint8Array([4, 5])),
      ),
    );
    ws?.receive(encodeLaneFrame(LANE_FRAME.PRESENCE_FROM, 0, new Uint8Array([9, 1])));
    ws?.receive(encodeLaneFrame(LANE_FRAME.PRESENCE_PUSH, 0, new Uint8Array([6])));
    expect(heard).toEqual([
      { bytes: [4, 5], from: "nPeerA" },
      { bytes: [6], from: undefined },
    ]);
    client.close();
  });

  it("routes unsolicited presence before the persistence waiter and isolates listener faults", async () => {
    const store: MemoryDoc = { bytes: envelope(2), updates: [] };
    const happy = happyServer(store);
    const pushed: number[] = [];
    FakeLaneWs.handler = (ws, frame) => {
      if (frame.kind === LANE_FRAME.GET || frame.kind === LANE_FRAME.PUT) {
        ws.receive(encodeLaneFrame(LANE_FRAME.PRESENCE_PUSH, 0, new Uint8Array([frame.kind])));
      }
      happy(ws, frame);
    };
    const { client } = makeClient();
    client.onPresence(() => {
      throw new Error("one observer is broken");
    });
    client.onPresence((payload) => pushed.push(payload[0] ?? -1));

    await client.attach();
    expect(Array.from((await client.get()) ?? [])).toEqual(Array.from(store.bytes ?? []));
    await client.put(envelope(4), { engineSchema: 2, savedAt: 9 });
    client.sendPresence(new Uint8Array([7, 8, 9]));
    await Promise.resolve();

    expect(pushed).toEqual([LANE_FRAME.GET, LANE_FRAME.PUT]);
    expect(FakeLaneWs.instances[0]?.sent.at(-1)).toMatchObject({
      kind: LANE_FRAME.PRESENCE_PUBLISH,
      payload: new Uint8Array([7, 8, 9]),
    });
    client.close();
  });

  it("maps server LaneErr to a typed FielddRpcError", async () => {
    FakeLaneWs.handler = (ws, frame) => {
      if (frame.kind === LANE_FRAME.HELLO)
        ws.receive(encodeJsonFrame(LANE_FRAME.HELLO_OK, 0, { docId: DOC_ID, hasDoc: true }));
      else
        ws.receive(
          encodeJsonFrame(LANE_FRAME.ERR, 0, { kind: "UNAVAILABLE", message: "compacting" }),
        );
    };
    const { client } = makeClient();
    await client.attach();
    await expect(client.get()).rejects.toMatchObject({ kind: "UNAVAILABLE" });
    client.close();
  });

  it("transactionally attaches a checkpoint and its ordered update journal", async () => {
    const base = envelope(3);
    const updates = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
    const store: MemoryDoc = {
      bytes: base,
      updates,
      revisionId: "120d7a2e-3c44-4b8a-9e51-6d2f8c0a7b19",
    };
    FakeLaneWs.handler = happyServer(store);
    const { client } = makeClient();

    const snapshot = await client.attachSnapshot();
    expect(Array.from(snapshot.initialBytes ?? [])).toEqual(Array.from(base));
    expect(snapshot.initialUpdates.map((update) => Array.from(update))).toEqual(
      updates.map((update) => Array.from(update)),
    );

    const next = new Uint8Array([6, 7, 8]);
    const receipt = await client.putUpdate(next, { engineSchema: 2, savedAt: 5 });
    expect(store.revisionId).toBe(receipt.revisionId);
    expect(Array.from(store.updates?.at(-1) ?? [])).toEqual(Array.from(next));
    client.close();
  });

  it("times an op out, closes the socket, and rejects TIMEOUT", async () => {
    FakeLaneWs.handler = (ws, frame) => {
      if (frame.kind === LANE_FRAME.HELLO)
        ws.receive(encodeJsonFrame(LANE_FRAME.HELLO_OK, 0, { docId: DOC_ID, hasDoc: true }));
      // GET is never answered — the deadline must fire
    };
    const { client } = makeClient({ opTimeoutMs: 1_000 });
    await client.attach();
    const get = client.get();
    const failed = expect(get).rejects.toBeInstanceOf(FielddRpcError);
    await vi.advanceTimersByTimeAsync(1_100);
    await failed;
    await expect(get).rejects.toMatchObject({ kind: "TIMEOUT" });
    expect(FakeLaneWs.instances[0]?.readyState).toBe(3);
    client.close();
  });

  it("a failed transactional attach leaves no reconnecting provisional lane", async () => {
    FakeLaneWs.handler = (ws, frame) => {
      if (frame.kind === LANE_FRAME.HELLO) {
        ws.receive(encodeJsonFrame(LANE_FRAME.HELLO_OK, 0, { docId: DOC_ID, hasDoc: true }));
      }
      // Initial GET is deliberately unanswered.
    };
    const { client, openLane } = makeClient({ opTimeoutMs: 1_000 });
    const opening = client.attachSnapshot();
    const failed = expect(opening).rejects.toMatchObject({ kind: "TIMEOUT" });
    await vi.advanceTimersByTimeAsync(1_100);
    await failed;
    expect(client.status).toBe("closed");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(openLane).toHaveBeenCalledTimes(1);
  });

  it("re-attaches after a drop with a FRESH ticket and re-puts the last envelope", async () => {
    const store = { bytes: null as Uint8Array | null };
    FakeLaneWs.handler = happyServer(store);
    const { client, openLane } = makeClient();

    await client.attach();
    const bytes = envelope(9);
    await client.put(bytes, { engineSchema: 2, savedAt: 456 });
    store.bytes = null; // the daemon "lost" it (restart with a wiped tmp dir)

    FakeLaneWs.instances[0]?.drop();
    expect(client.status).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(600); // first backoff step is 500ms

    expect(client.status).toBe("attached");
    expect(openLane).toHaveBeenCalledTimes(2); // one-shot tickets: every dial re-opens
    expect(FakeLaneWs.instances).toHaveLength(2);
    // The reconnect law: re-attach is PUT-only — lastPut re-synced the daemon.
    expect(Array.from(store.bytes ?? [])).toEqual(Array.from(bytes));
    const kinds = FakeLaneWs.instances[1]?.sent.map((f) => f.kind) ?? [];
    expect(kinds).not.toContain(LANE_FRAME.GET);
    client.close();
  });

  it("stays attached when the daemon refuses the re-put: the next save goes, and lands", async () => {
    const store = { bytes: null as Uint8Array | null };
    const happy = happyServer(store);
    FakeLaneWs.handler = happy;
    const { client, openLane } = makeClient();
    await client.attach();
    await client.put(envelope(1), { engineSchema: 2, savedAt: 1 });
    store.bytes = null;

    // the daemon that comes back has a full disk
    FakeLaneWs.handler = (ws, frame) => {
      if (frame.kind !== LANE_FRAME.PUT) return happy(ws, frame);
      ws.receive(encodeJsonFrame(LANE_FRAME.ERR, 0, { kind: "UNAVAILABLE", message: "ENOSPC" }));
    };
    FakeLaneWs.instances[0]?.drop();
    await vi.advanceTimersByTimeAsync(600);
    expect(client.lastError?.kind).toBe("UNAVAILABLE");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(client.status).toBe("attached");
    expect(openLane).toHaveBeenCalledTimes(2);
    await expect(client.put(envelope(2), { engineSchema: 2, savedAt: 2 })).rejects.toMatchObject({
      kind: "UNAVAILABLE",
    });
    FakeLaneWs.handler = happy;
    await client.put(envelope(3), { engineSchema: 2, savedAt: 3 });
    expect(Array.from(store.bytes ?? [])).toEqual(Array.from(envelope(3)));
    client.close();
  });

  it("does not say again what was refused for good, though the refusal ended the socket", async () => {
    const happy = happyServer({ bytes: null });
    let puts = 0;
    // a frame over the lane's ceiling: refused, and the socket closed (fieldd doc-lane.ts)
    FakeLaneWs.handler = (ws, frame) => {
      if (frame.kind !== LANE_FRAME.PUT) return happy(ws, frame);
      puts += 1;
      ws.receive(
        encodeJsonFrame(LANE_FRAME.ERR, 0, {
          kind: "PRECONDITION_FAILED",
          message: "frame exceeds lane ceiling",
        }),
      );
      ws.drop();
    };
    const { client, openLane } = makeClient();
    await client.attach();
    await expect(client.put(envelope(1), { engineSchema: 2, savedAt: 1 })).rejects.toMatchObject({
      kind: "PRECONDITION_FAILED",
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(client.status).toBe("attached");
    expect(puts).toBe(1);
    expect(openLane).toHaveBeenCalledTimes(2);
    client.close();
  });

  it("DS-5: routes DOC_PUSH to push listeners, never to the persistence waiter", async () => {
    const store: MemoryDoc = { bytes: envelope(2), updates: [] };
    const happy = happyServer(store);
    FakeLaneWs.handler = (ws, frame) => {
      // A peer's merge lands while a GET and a PUT are each awaiting a reply.
      if (frame.kind === LANE_FRAME.GET || frame.kind === LANE_FRAME.PUT) {
        ws.receive(encodeLaneFrame(LANE_FRAME.DOC_PUSH, 0, new Uint8Array([0xd0, frame.kind])));
      }
      happy(ws, frame);
    };
    const { client } = makeClient();
    const pushed: number[][] = [];
    client.onPush(() => {
      throw new Error("one observer is broken");
    });
    client.onPush((update) => pushed.push(Array.from(update)));
    await client.attach();
    expect(Array.from((await client.get()) ?? [])).toEqual(Array.from(store.bytes ?? []));
    const receipt = await client.put(envelope(4), { engineSchema: 2, savedAt: 9 });
    expect(receipt.byteLength).toBe(64); // the save was not failed by the push
    expect(pushed).toEqual([
      [0xd0, LANE_FRAME.GET],
      [0xd0, LANE_FRAME.PUT],
    ]);
    client.close();
  });

  it("DS-5: keeps only the LATEST push while nobody listens, and hands it to the first listener", async () => {
    const store: MemoryDoc = { bytes: envelope(2), updates: [] };
    FakeLaneWs.handler = happyServer(store);
    const { client } = makeClient();
    await client.attach();
    const ws = FakeLaneWs.instances[0];
    ws?.receive(encodeLaneFrame(LANE_FRAME.DOC_PUSH, 0, new Uint8Array([1])));
    ws?.receive(encodeLaneFrame(LANE_FRAME.DOC_PUSH, 0, new Uint8Array([2])));
    const heard: number[][] = [];
    client.onPush((update) => heard.push(Array.from(update)));
    // Each push covers every earlier one (fieldd exports from what it can PROVE
    // this window holds), so the latest alone loses nothing.
    expect(heard).toEqual([[2]]);
    ws?.receive(encodeLaneFrame(LANE_FRAME.DOC_PUSH, 0, new Uint8Array([3])));
    expect(heard).toEqual([[2], [3]]);
    client.close();
  });

  it("DS-5: HELLO declares push, and `resume` only when the same window re-attaches", async () => {
    const store = { bytes: null as Uint8Array | null };
    FakeLaneWs.handler = happyServer(store);
    const { client } = makeClient();
    await client.attach();
    const hello = (i: number) =>
      decodeJsonPayload(
        FakeLaneWs.instances[i]?.sent.find((f) => f.kind === LANE_FRAME.HELLO)?.payload ??
          new Uint8Array(),
      ) as { accepts?: string[]; resume?: boolean };
    // WO mend B (2026-11-28): and presence with its sender (`presence-from`)
    expect(hello(0).accepts).toEqual(["push", "presence-from"]);
    expect(hello(0).resume).toBeUndefined();
    FakeLaneWs.instances[0]?.drop();
    await vi.advanceTimersByTimeAsync(600);
    expect(client.status).toBe("attached");
    expect(hello(1)).toMatchObject({ accepts: ["push", "presence-from"], resume: true });
    client.close();
  });

  it("close() is terminal: no reconnect timer survives", async () => {
    const store = { bytes: null as Uint8Array | null };
    FakeLaneWs.handler = happyServer(store);
    const { client, openLane } = makeClient();
    await client.attach();
    client.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(openLane).toHaveBeenCalledTimes(1);
    expect(client.status).toBe("closed");
  });
});
