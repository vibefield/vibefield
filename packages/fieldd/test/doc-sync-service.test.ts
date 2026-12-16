// C6-3g — the routing half of cross-device doc sync.
//
// DocSyncService against fakes for the two transports, so every rule about WHO
// gets told WHAT is checked on every commit. The transports themselves are
// proven elsewhere: the lane carries bytes across a real tailnet (C6-3d), and
// a re-framed record converges (C6-3f). What is left here is routing, and the
// routing has one rule that matters more than the rest — a record that came
// FROM a peer is never sent back, because two devices echoing each other never
// stops and looks like a busy network rather than a bug.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  chunkDocSyncRecord,
  DOC_SYNC_RECORD,
  type DocSyncIntent,
  decodeDocSyncDigest,
  decodeDocSyncFrame,
  encodeDocSyncHave,
  encodeDocSyncRecord,
  encodeDocSyncVersion,
  MESHDATA_INBOUND_LANE_ID_BASE,
  type MeshSyncPosture,
} from "@vibefield/contracts";
import type { LogFields, Logger } from "@vibefield/logging";
import { LoroDoc } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import { resolveSyncIntent } from "../src/app-preferences";
import { contentIdOf } from "../src/board-revision";
import { type DocCommit, DocumentService } from "../src/doc-service";
import {
  type DocSyncOptions,
  DocSyncService,
  type LaneBytes,
  type LaneControl,
  type LaneInfo,
} from "../src/doc-sync";
import { profileHomes } from "../src/store-homes";
import { Renderer } from "./loro-renderer";

let dirs: string[] = [];
const teardowns: (() => void)[] = [];
afterEach(() => {
  // No write of ours is in flight here: a row that waited on a peer's record
  // waited on its COMMIT (`landed`), which the store announces only after the
  // registry write. Waiting on the record's size or journal instead — true
  // before that write lands — let this remove the directory under a tmp file
  // being renamed in (ENOTEMPTY, four sightings under load). Then the routing
  // stops and the store drops its timers before the directory goes; the
  // retries are a backstop, never the wait.
  for (const teardown of teardowns.splice(0)) teardown();
  for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  dirs = [];
});

class FakeControl implements LaneControl {
  opened: { laneId: number; peer: string; docId: string | undefined }[] = [];
  closed: number[] = [];
  lanes: LaneInfo[] = [];
  refuse = false;
  /** item 206's boot half: what a subscribe waits on, what it fails with, and how many were asked */
  subscribeGate: Promise<void> | null = null;
  subscribeRefusal: Error | null = null;
  subscribes = 0;
  #emit: ((payload: unknown, kind: "snapshot" | "delta") => void) | null = null;

  async open(req: {
    laneId: number;
    class: "reliable";
    peer: string;
    protocol: "doc-sync";
    docId?: string;
  }): Promise<void> {
    if (this.refuse) throw new Error("mesh node not up");
    this.opened.push({ laneId: req.laneId, peer: req.peer, docId: req.docId });
  }
  async close(laneId: number): Promise<void> {
    this.closed.push(laneId);
  }
  async subscribe(
    onEvent: (payload: unknown, kind: "snapshot" | "delta") => void,
  ): Promise<{ lanes: LaneInfo[] }> {
    this.subscribes += 1;
    await this.subscribeGate;
    if (this.subscribeRefusal !== null) throw this.subscribeRefusal;
    this.#emit = onEvent;
    return { lanes: this.lanes };
  }
  announce(payload: unknown, kind: "snapshot" | "delta" = "delta"): void {
    this.#emit?.(payload, kind);
  }
}

class FakeBytes implements LaneBytes {
  sent: { laneId: number; kind: number; payload: Uint8Array }[] = [];
  throwOnSend = false;
  #handlers = new Map<number, (payload: Uint8Array) => void>();

  send(laneId: number, payload: Uint8Array): boolean {
    if (this.throwOnSend) throw new Error("meshdata send buffer is full");
    // DS-5 — the wire now carries VERSION and CHUNK too: read it the way a
    // DS-5 peer does (the strict legacy reader throws on the new kinds).
    const record = decodeDocSyncFrame(payload);
    this.sent.push({ laneId, kind: record.kind, payload: record.payload });
    return true;
  }
  onLane(laneId: number, handler: (payload: Uint8Array) => void): void {
    this.#handlers.set(laneId, handler);
  }
  offLane(laneId: number): void {
    this.#handlers.delete(laneId);
  }
  deliver(laneId: number, payload: Uint8Array): void {
    this.#handlers.get(laneId)?.(payload);
  }
  claimed(laneId: number): boolean {
    return this.#handlers.has(laneId);
  }
}

function ice1(filler = "checkpoint"): Uint8Array {
  return new Uint8Array([0x49, 0x43, 0x45, 0x31, ...new TextEncoder().encode(filler)]);
}

function record(payload: Uint8Array, kind: number = DOC_SYNC_RECORD.UPDATE): Uint8Array {
  return encodeDocSyncRecord(kind, { baseEpoch: 0, engineSchema: 11, savedAt: 1 }, payload);
}

/** AWAITS the predicate. A `() => boolean` signature silently accepted async
 * predicates, and a pending Promise is truthy — so three assertions here passed
 * without ever checking anything. Caught by the typechecker, not by the suite,
 * which is the point of running it over tests too. */
async function until(predicate: () => boolean | Promise<boolean>, label: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting for: ${label}`);
}

interface CapturedLog {
  event: string;
  attrs?: LogFields | undefined;
}

/** Every log line, by event name — the refusals here are logged, and a log
 * line is part of what a refusal promises. */
function captureLogger(events: CapturedLog[]): Logger {
  const logger: Logger = {
    child: () => logger,
    trace: (event, _message, attrs) => events.push({ event, attrs }),
    debug: (event, _message, attrs) => events.push({ event, attrs }),
    info: (event, _message, attrs) => events.push({ event, attrs }),
    warn: (event, _message, attrs) => events.push({ event, attrs }),
    error: (event, _message, _error, attrs) => events.push({ event, attrs }),
    fatal: (event, _message, _error, attrs) => events.push({ event, attrs }),
    isLevelEnabled: () => true,
  };
  return logger;
}

function harness(
  peerIds: string[] = ["peer-a"],
  isSelfPeer?: (peer: string) => boolean,
  /** DS-5c — any further DocSyncService options (the doc-host gate, a logger). */
  extra: Partial<DocSyncOptions> = {},
) {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-syncsvc-"));
  dirs.push(dataDir);
  const control = new FakeControl();
  const bytes = new FakeBytes();
  let sync: DocSyncService | undefined;
  const commits: DocCommit[] = [];
  const docs = new DocumentService({
    home: profileHomes(dataDir).boards,
    onCommit: (c) => {
      commits.push(c);
      sync?.onCommit(c);
    },
  });
  /** How many of the peers' records `docId` has COMMITTED — the wait a row
   * ends on, since the store announces a commit only after its registry
   * write lands (the afterEach says why that matters). */
  const landed = (docId: string) =>
    commits.filter((c) => c.docId === docId && c.origin === "peer").length;
  /** id → online; tests flip entries to take a peer off the mesh (C6-4). */
  const peerState = new Map(peerIds.map((id) => [id, true]));
  /** UA-6: the daemon's own fold, in miniature — the doc's answer over the
   * user's posture. Wiring the REAL resolver here is the point: a test that
   * injected a hand-written predicate would prove the gates work and say
   * nothing about whether the daemon asks them the right question. */
  const posture = { value: "automatic" as MeshSyncPosture };
  let nextLaneId = 1;
  sync = new DocSyncService({
    docs,
    control,
    bytes,
    allocateLaneId: () => nextLaneId++,
    peers: async () => [...peerState].map(([id, online]) => ({ id, online })),
    resolveIntent: (docId) => resolveSyncIntent(docs.syncIntentOf(docId), posture.value),
    ...(isSelfPeer !== undefined ? { isSelfPeer } : {}),
    ...extra,
  });
  teardowns.push(() => {
    sync?.stop();
    docs.dispose();
  });
  return { docs, control, bytes, sync, peerState, posture, landed };
}

/** The C6-4 fold for one doc, as `doc.sync.subscribe` would publish it. */
function stateOf(sync: DocSyncService, docId: string): string | undefined {
  return sync.statuses().find((s) => s.docId === docId)?.state;
}

async function seeded(docs: DocumentService, intent?: DocSyncIntent): Promise<string> {
  const entry = await docs.create("board");
  // Before the first commit, deliberately: the gates must be in force for the
  // save that CREATES the content, not merely for the ones after it.
  if (intent !== undefined) await docs.setSyncIntent(entry.docId, intent);
  await docs.writeDoc(entry.docId, ice1(), {
    revisionId: randomUUID(),
    kind: "checkpoint",
    engineSchema: 11,
    savedAt: 1,
    byteLength: ice1().byteLength,
  });
  return entry.docId;
}

describe("claiming the lanes a peer opened", () => {
  it("claims what is already open when it starts", async () => {
    // fieldd restarts while field-native keeps running (the two-plane law), so
    // lanes opened before this service existed are the normal case.
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    control.lanes = [
      {
        laneId: MESHDATA_INBOUND_LANE_ID_BASE,
        peer: "p",
        protocol: "doc-sync",
        docId,
        inbound: true,
      },
    ];
    await sync.start();
    expect(bytes.claimed(MESHDATA_INBOUND_LANE_ID_BASE)).toBe(true);
  });

  it("claims a lane announced after it started, and applies what arrives", async () => {
    const { docs, control, bytes, sync, landed } = harness();
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 3;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "p",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });

    const update = new Uint8Array([7, 0, 0, 9]);
    bytes.deliver(laneId, record(update));
    await until(() => landed(docId) === 1, "the peer's record to land");
    expect(docs.list().find((d) => d.docId === docId)?.sizeBytes).toBeGreaterThan(
      ice1().byteLength,
    );
    const stored = await docs.readDoc(docId);
    expect([...(stored?.updates[0] ?? [])]).toEqual([...update]);
  });

  it("ignores lanes that are not ours to claim", async () => {
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    control.lanes = [
      // outbound — we opened it, nothing arrives on it
      { laneId: 1, peer: "p", protocol: "doc-sync", docId },
      // a different protocol on an inbound lane
      { laneId: MESHDATA_INBOUND_LANE_ID_BASE, peer: "p", protocol: "presence", inbound: true },
      // doc-sync with no doc — nowhere to deliver, so refused rather than guessed
      { laneId: MESHDATA_INBOUND_LANE_ID_BASE + 1, peer: "p", protocol: "doc-sync", inbound: true },
    ];
    await sync.start();
    expect(bytes.claimed(1)).toBe(false);
    expect(bytes.claimed(MESHDATA_INBOUND_LANE_ID_BASE)).toBe(false);
    expect(bytes.claimed(MESHDATA_INBOUND_LANE_ID_BASE + 1)).toBe(false);
  });

  it("re-derives its claims from a re-snapshot rather than patching them", async () => {
    // A re-snapshot means events were missed (broadcast lag, or a reconnect).
    // The lane table is the truth; the events are only how it is learned early.
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    const gone = MESHDATA_INBOUND_LANE_ID_BASE;
    const fresh = MESHDATA_INBOUND_LANE_ID_BASE + 9;
    control.lanes = [{ laneId: gone, peer: "p", protocol: "doc-sync", docId, inbound: true }];
    await sync.start();
    expect(bytes.claimed(gone)).toBe(true);

    control.announce(
      { lanes: [{ laneId: fresh, peer: "p", protocol: "doc-sync", docId, inbound: true }] },
      "snapshot",
    );
    expect(bytes.claimed(gone)).toBe(false);
    expect(bytes.claimed(fresh)).toBe(true);
  });

  it("drops a lane the peer closed", async () => {
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.lanes = [{ laneId, peer: "p", protocol: "doc-sync", docId, inbound: true }];
    await sync.start();
    control.announce({ kind: "closed", laneId, inbound: true, reason: "peer-closed" });
    expect(bytes.claimed(laneId)).toBe(false);
  });
});

describe("broadcasting what we commit", () => {
  it("opens a lane per peer and greets each with a HAVE, not with the document", async () => {
    // C6-3h. The old shape pushed the whole board down every new lane, because
    // the sender could not know what the peer held. It can now — by content id
    // — so a new lane costs a digest instead of a document.
    const { docs, control, bytes, sync } = harness(["peer-a", "peer-b"]);
    await sync.start();
    const docId = await seeded(docs); // the checkpoint IS the first commit
    await until(() => control.opened.length === 2, "a lane per peer");
    expect(control.opened.map((o) => o.peer)).toEqual(["peer-a", "peer-b"]);
    expect(control.opened.every((o) => o.docId === docId)).toBe(true);
    await until(() => bytes.sent.length >= 2, "the greetings to go out");
    expect(bytes.sent.every((s) => s.kind === DOC_SYNC_RECORD.HAVE)).toBe(true);
    // …and the greeting says what we hold, so the peer can ask for the rest.
    const digest = decodeDocSyncDigest(bytes.sent[0]?.payload ?? new Uint8Array());
    expect(digest.hasCheckpoint).toBe(true);
    expect(digest.records).toEqual([]);
  });

  it("item 206's boot half: a commit before start() asks for no lane — the start's own replication says it once the link is up", async () => {
    // the daemon builds the service at boot and starts it on the lane link's first HELLO_OK, which may come late
    const { docs, control, sync } = harness(["peer-a"]);
    const docId = await seeded(docs);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(control.opened).toHaveLength(0);
    await sync.start();
    // (a system document may open its own lane beside it)
    await until(
      () => control.opened.some((o) => o.docId === docId),
      "the doc's lane, once started",
    );
  });

  it("answers a HAVE with only what the peer lacks", async () => {
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    const first = new Uint8Array([1, 1]);
    const second = new Uint8Array([2, 2]);
    for (const [i, payload] of [first, second].entries()) {
      await docs.writeDoc(docId, payload, {
        revisionId: randomUUID(),
        kind: "update",
        baseRevisionId: (await docs.readDocMeta(docId))?.revisionId,
        engineSchema: 11,
        savedAt: 2 + i,
        byteLength: payload.byteLength,
      });
    }
    await sync.start();
    const digest = await docs.syncDigest(docId);
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.sent.length = 0;

    // The peer claims a checkpoint and the FIRST record only.
    bytes.deliver(
      laneId,
      encodeDocSyncHave(0, {
        hasCheckpoint: true,
        records: [digest?.records[0] as string],
      }),
    );
    await until(
      () => bytes.sent.some((s) => s.kind === DOC_SYNC_RECORD.UPDATE),
      "the missing record",
    );
    const content = bytes.sent.filter((s) => s.kind !== DOC_SYNC_RECORD.HAVE);
    expect(content).toHaveLength(1);
    expect([...(content[0]?.payload ?? [])]).toEqual([...second]);
  });

  it("sends the checkpoint only to a peer that has none", async () => {
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.sent.length = 0;
    bytes.deliver(laneId, encodeDocSyncHave(0, { hasCheckpoint: false, records: [] }));
    await until(
      () => bytes.sent.some((s) => s.kind === DOC_SYNC_RECORD.SNAPSHOT),
      "the bootstrap checkpoint",
    );
  });

  it("says nothing to a HAVE from another epoch", async () => {
    // Answering would push records across a compaction boundary — the one
    // thing the S4 fence exists to prevent. The peer re-bootstraps instead.
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.sent.length = 0;
    bytes.deliver(laneId, encodeDocSyncHave(9, { hasCheckpoint: false, records: [] }));
    await new Promise((r) => setTimeout(r, 120));
    expect(bytes.sent.filter((s) => s.kind !== DOC_SYNC_RECORD.HAVE)).toHaveLength(0);
  });

  it("takes a record it already holds as a no-op, not a second journal entry", async () => {
    // Content identity is what makes redelivery free — and redelivery is what
    // a reconnect, a second lane, or a crossed HAVE looks like from here.
    const { docs, control, bytes, sync, landed } = harness();
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    const payload = new Uint8Array([5, 5, 5]);
    bytes.deliver(laneId, record(payload));
    await until(() => landed(docId) === 1, "the first copy");
    bytes.deliver(laneId, record(payload));
    bytes.deliver(laneId, record(payload));
    await new Promise((r) => setTimeout(r, 120));
    expect((await docs.readDoc(docId))?.updates).toHaveLength(1);
    expect(landed(docId)).toBe(1);
    // a redelivery is not a problem — the doc must REACH in step. Awaited
    // rather than read at a deadline: `syncing` derives from work still in
    // flight, so under a loaded machine a fixed sleep was reading the queue's
    // depth, not the protocol's answer (it flaked in a full-workspace run).
    await until(() => stateOf(sync, docId) === "in-step", "the redelivery to settle");
  });

  it("reuses the lane for later commits and sends only the new record", async () => {
    const { docs, control, bytes, sync } = harness();
    await sync.start();
    const docId = await seeded(docs);
    await until(() => bytes.sent.length === 1, "the bootstrap snapshot");

    const update = new Uint8Array([1, 2, 3]);
    await docs.writeDoc(docId, update, {
      revisionId: randomUUID(),
      kind: "update",
      baseRevisionId: (await docs.readDocMeta(docId))?.revisionId,
      engineSchema: 11,
      savedAt: 2,
      byteLength: update.byteLength,
    });
    await until(() => bytes.sent.length === 2, "the update to be broadcast");
    expect(control.opened).toHaveLength(1); // no second lane
    expect(bytes.sent[1]?.kind).toBe(DOC_SYNC_RECORD.UPDATE);
    expect([...(bytes.sent[1]?.payload ?? [])]).toEqual([...update]);
  });

  it("NEVER sends a peer's record back to the peers", async () => {
    // The rule that matters. Two devices echoing each other's updates converges
    // instantly and then never stops.
    const { docs, control, bytes, sync, landed } = harness();
    const docId = await seeded(docs);
    await sync.start();
    await until(() => bytes.sent.length >= 1, "the bootstrap");
    const contentBefore = bytes.sent.filter((s) => s.kind !== DOC_SYNC_RECORD.HAVE).length;

    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "p",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.deliver(laneId, record(new Uint8Array([9, 9, 9])));

    await until(() => landed(docId) === 1, "the peer's record to be stored");
    expect((await docs.readDoc(docId))?.updates).toHaveLength(1);
    // Give any (wrong) broadcast a generous chance to happen. A HAVE going out
    // is fine and expected — greeting a peer is not echoing its data; what must
    // never travel back is the RECORD.
    await new Promise((r) => setTimeout(r, 120));
    expect(bytes.sent.filter((s) => s.kind !== DOC_SYNC_RECORD.HAVE).length).toBe(contentBefore);
  });

  it("survives a peer with no lane and retries on the next commit", async () => {
    // Mesh down, peer unreachable, node not up — all ordinary. Nothing is
    // queued waiting: a queue that outlives its reason is how memory vanishes.
    const { docs, control, bytes, sync } = harness();
    control.refuse = true;
    await sync.start();
    const docId = await seeded(docs);
    await new Promise((r) => setTimeout(r, 60));
    expect(bytes.sent).toHaveLength(0);

    control.refuse = false;
    const update = new Uint8Array([4, 5]);
    await docs.writeDoc(docId, update, {
      revisionId: randomUUID(),
      kind: "update",
      baseRevisionId: (await docs.readDocMeta(docId))?.revisionId,
      engineSchema: 11,
      savedAt: 2,
      byteLength: update.byteLength,
    });
    await until(() => bytes.sent.length >= 1, "the retry to open a lane and greet");
    // A greeting, not the document: the peer answers with what it needs.
    expect(bytes.sent[0]?.kind).toBe(DOC_SYNC_RECORD.HAVE);
  });

  it("mints lane ids from fieldd's half of the space", async () => {
    // field-native refuses an id from the inbound half at the door, so a mint
    // that wandered up there would fail every open.
    const { docs, control, sync } = harness();
    await sync.start();
    await seeded(docs);
    await until(() => control.opened.length === 1, "a lane");
    expect(control.opened[0]?.laneId).toBeLessThan(MESHDATA_INBOUND_LANE_ID_BASE);
  });

  it("does not let a wedged lane throw into the write path", async () => {
    // Sync is a CONSUMER of durability. A send that fails must never turn a
    // committed revision into a failed one.
    const { docs, bytes, sync } = harness();
    await sync.start();
    bytes.throwOnSend = true;
    const docId = await seeded(docs); // must not reject
    expect(docs.list().find((d) => d.docId === docId)).toBeDefined();
    await new Promise((r) => setTimeout(r, 60));
    expect((await docs.readDoc(docId))?.bytes.byteLength).toBe(ice1().byteLength);
  });

  it("reports a declined record as sync state rather than swallowing it", async () => {
    // EL5: no silent divergence. A record from another epoch is not applied,
    // and that has to be visible to whatever renders sync state (C6-4).
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "p",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.deliver(
      laneId,
      encodeDocSyncRecord(
        DOC_SYNC_RECORD.UPDATE,
        { baseEpoch: 4, engineSchema: 11, savedAt: 1 },
        new Uint8Array([1]),
      ),
    );
    await until(() => stateOf(sync, docId) === "epoch-stale", "the epoch-stale state");
  });

  it("keeps a lane alive through one undecodable record", async () => {
    // A peer running a newer build should degrade, not disconnect.
    const { docs, control, bytes, sync, landed } = harness();
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "p",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.deliver(laneId, new Uint8Array([1, 2])); // shorter than a header
    expect(bytes.claimed(laneId)).toBe(true);

    const good = new Uint8Array([8, 8]);
    bytes.deliver(laneId, record(good));
    await until(() => landed(docId) === 1, "the next good record to land");
    expect((await docs.readDoc(docId))?.updates).toHaveLength(1);
  });
});

describe("the honest sync state (C6-4)", () => {
  it("reads peer-offline, not in-step, when a commit reached nobody", async () => {
    // THE dishonesty this slice closes: the old shape settled back to idle
    // after a broadcast whether or not any lane carried it, so a doc read
    // "in step" while its commit reached no peer.
    const { docs, control, sync, peerState } = harness(["peer-a"]);
    peerState.set("peer-a", false);
    await sync.start();
    const docId = await seeded(docs);
    await until(() => stateOf(sync, docId) === "peer-offline", "the peer-offline state");
    // The roster already said offline — no dial was spent learning it.
    expect(control.opened).toHaveLength(0);
    const status = sync.statuses().find((s) => s.docId === docId);
    expect(status?.peers).toEqual([{ peer: "peer-a", reachable: false, lastExchangeAt: null }]);
  });

  it("reads peer-offline when the lane open itself fails", async () => {
    // An online-looking peer the mesh cannot actually reach: the failed open
    // is the fact, recorded per doc-peer rather than swallowed at info level.
    const { docs, control, sync } = harness(["peer-a"]);
    control.refuse = true;
    await sync.start();
    const docId = await seeded(docs);
    await until(() => stateOf(sync, docId) === "peer-offline", "the failed open to surface");
  });

  it("reads pending while a peer's digest names records we do not hold", async () => {
    // §8: a record whose causal dependencies have not arrived shows NOTHING in
    // the doc — however settled the board looks, it is not complete, and EL5
    // forbids the state saying otherwise.
    const { docs, control, bytes, sync, landed } = harness();
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    const enRoute = new Uint8Array([3, 1, 4]);
    bytes.deliver(
      laneId,
      encodeDocSyncHave(0, { hasCheckpoint: true, records: [contentIdOf(enRoute)] }),
    );
    await until(() => stateOf(sync, docId) === "pending", "the pending state");
    expect(sync.statuses().find((s) => s.docId === docId)?.pendingRecords).toBe(1);

    // The named record lands — by the SAME identity the digest spoke — and
    // the doc goes back to in step.
    bytes.deliver(laneId, record(enRoute));
    await until(() => stateOf(sync, docId) === "in-step", "the pending set to drain");
    await until(() => landed(docId) === 1, "the named record's commit");
  });

  it("reads pending while an update has no checkpoint underneath it", async () => {
    // The bootstrap race, made ordinary by the HAVE exchange: an update
    // arriving before the checkpoint is declined would-clobber and re-greeted
    // for — but until the bootstrap lands the doc is INCOMPLETE, not busy.
    const { docs, control, bytes, sync, landed } = harness();
    const entry = await docs.create("empty-here"); // registry entry, no content
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId: entry.docId,
      inbound: true,
    });
    bytes.deliver(laneId, record(new Uint8Array([7, 7])));
    await until(() => stateOf(sync, entry.docId) === "pending", "the incomplete state");

    bytes.deliver(laneId, record(ice1(), DOC_SYNC_RECORD.SNAPSHOT));
    await until(() => stateOf(sync, entry.docId) === "in-step", "the bootstrap to land");
    await until(() => landed(entry.docId) >= 1, "the bootstrap's commit");
  });

  it("names a doc it does not have as peer-declined with a null name", async () => {
    // Doc EXISTENCE does not replicate yet: a peer syncing a doc this device
    // never created is declined unknown-doc, and the status says so honestly
    // instead of the doc simply not existing anywhere visible.
    const { control, bytes, sync } = harness();
    await sync.start();
    const ghostDocId = randomUUID();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId: ghostDocId,
      inbound: true,
    });
    bytes.deliver(laneId, record(new Uint8Array([1, 2])));
    await until(() => stateOf(sync, ghostDocId) === "peer-declined", "the declined state");
    const status = sync.statuses().find((s) => s.docId === ghostDocId);
    expect(status?.name).toBeNull();
    expect(status?.reason).toBe("unknown-doc");
  });

  it("folds roster liveness in, and re-greets a peer that returns", async () => {
    const { docs, control, bytes, sync } = harness(["peer-a"]);
    await sync.start();
    const docId = await seeded(docs);
    await until(() => stateOf(sync, docId) === "in-step", "the greeting to settle");

    // The roster says offline: reachability flips in seconds, not the minutes
    // a dead QUIC lane takes to admit it (F-C6-22).
    let online = false;
    const listeners: Array<() => void> = [];
    sync.attachLiveness({
      list: () => [{ id: "peer-a", online }],
      on: (cb) => {
        listeners.push(cb);
        return () => {};
      },
    });
    for (const cb of listeners) cb();
    await until(() => stateOf(sync, docId) === "peer-offline", "the roster fold");

    // The peer returns: the re-greet is the catch-up, so "open the laptop"
    // means "the docs catch up", not "nothing until the next local edit".
    const greetings = bytes.sent.filter((s) => s.kind === DOC_SYNC_RECORD.HAVE).length;
    online = true;
    for (const cb of listeners) cb();
    await until(
      () => bytes.sent.filter((s) => s.kind === DOC_SYNC_RECORD.HAVE).length > greetings,
      "the return re-greet",
    );
    await until(() => stateOf(sync, docId) === "in-step", "reachability to recover");
  });

  it("publishes status changes to subscribers, and detaches cleanly", async () => {
    const { docs, control, bytes, sync, landed } = harness(["peer-a"]);
    await sync.start();
    const seen: string[][] = [];
    const off = sync.onStatusChanged((statuses) => seen.push(statuses.map((s) => s.state)));
    const docId = await seeded(docs);
    await until(() => seen.some((states) => states.includes("in-step")), "a published in-step");

    off();
    const before = seen.length;
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.deliver(laneId, record(new Uint8Array([6])));
    await until(() => landed(docId) === 1, "the record");
    expect((await docs.readDoc(docId))?.updates).toHaveLength(1);
    expect(seen.length).toBe(before); // detached means detached
  });

  it("marks the peer unreachable on a peer-unreachable lane close", async () => {
    // Minutes late (F-C6-22), but late truth is still truth — the close reason
    // is a per-peer fact, not floor litter.
    const { docs, control, sync } = harness(["peer-a"]);
    await sync.start();
    const docId = await seeded(docs);
    await until(() => control.opened.length === 1, "the outbound lane");
    const laneId = control.opened[0]?.laneId as number;
    control.announce({ kind: "closed", laneId, reason: "peer-unreachable" });
    await until(() => stateOf(sync, docId) === "peer-offline", "the unreachable fact");
  });
});

describe("sync intent — a doc that stays home (UA-D7)", () => {
  it("opens no lane for a local doc, however many times it is saved", async () => {
    // Gate (a). Not "opens one and sends nothing": the lane itself is traffic a
    // peer can see, and a doc that is staying home should be invisible on the
    // mesh rather than quietly present on it.
    const { docs, control, bytes, sync } = harness();
    await sync.start();
    const docId = await seeded(docs, "local");
    await docs.writeDoc(docId, new Uint8Array([1, 2, 3]), {
      revisionId: randomUUID(),
      kind: "update",
      baseRevisionId: (await docs.readDocMeta(docId))?.revisionId,
      engineSchema: 11,
      savedAt: 2,
      byteLength: 3,
    });
    // Generous, because the failure mode this guards is a LATE lane: the work
    // queue is async and an assertion that fired immediately would pass even
    // with every gate removed.
    await new Promise((r) => setTimeout(r, 120));
    expect(control.opened).toHaveLength(0);
    expect(bytes.sent).toHaveLength(0);
  });

  it("refuses the lane a peer opens for it, and opens no lane back", async () => {
    // Gate (b). The return lane matters as much as the handler: claiming used
    // to answer a peer's greeting with one, which for a local doc would put it
    // on the wire by way of being polite.
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs, "local");
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 5;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    await new Promise((r) => setTimeout(r, 120));
    expect(bytes.claimed(laneId)).toBe(false);
    expect(control.opened).toHaveLength(0);
  });

  it("keeps a local doc out of the published fold entirely", async () => {
    // EL5. A gated doc can never reach in-step, pending, or anything else here,
    // so a row for it would be a state it is not in. The absence IS the
    // statement — the same argument that keeps `solo` off the wire.
    const { docs, control, sync } = harness();
    const docId = await seeded(docs, "local");
    await sync.start();
    control.announce({
      kind: "peerOpened",
      laneId: MESHDATA_INBOUND_LANE_ID_BASE + 6,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    await new Promise((r) => setTimeout(r, 120));
    expect(sync.statuses().find((s) => s.docId === docId)).toBeUndefined();
  });

  it("stands the refusal up as peer-declined once the doc syncs again", async () => {
    // The refusal is recorded while it is invisible, and that is deliberate:
    // flip the doc back and the standing difference is what shows — "records
    // were refused while this stayed home, the devices may differ" — through
    // the EXISTING derivation, with `local-only` carried verbatim as the
    // reason. No new state was added for any of this.
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs, "local");
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 7;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    await until(
      () => sync.statuses().length === 0 && !bytes.claimed(laneId),
      "the lane to be refused",
    );

    await docs.setSyncIntent(docId, "sync");
    const status = sync.statuses().find((s) => s.docId === docId);
    expect(status?.state).toBe("peer-declined");
    expect(status?.reason).toBe("local-only");
  });

  it("stops accepting records on a lane it had already claimed", async () => {
    // Intent flips while a lane is live and its handler is registered. "Keep
    // this local" has to bind to the DOC, not to the lanes that happened to
    // exist when it was said.
    const { docs, control, bytes, sync, landed } = harness();
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 8;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.deliver(laneId, record(new Uint8Array([4, 4])));
    await until(() => landed(docId) === 1, "the first record to land while the doc still syncs");

    await docs.setSyncIntent(docId, "local");
    bytes.deliver(laneId, record(new Uint8Array([5, 5, 5])));
    await new Promise((r) => setTimeout(r, 120));
    expect((await docs.readDoc(docId))?.updates).toHaveLength(1);
    expect(landed(docId)).toBe(1);
  });

  it("lets the posture answer for a doc that never said anything", async () => {
    // opt-in means "ask me": silence is local. An explicit `sync` still wins
    // over it, because the doc's own answer is the more specific one.
    const { docs, control, sync, posture } = harness();
    posture.value = "opt-in";
    await sync.start();
    const quiet = await seeded(docs);
    await new Promise((r) => setTimeout(r, 120));
    expect(control.opened).toHaveLength(0);

    const spoken = await docs.create("shared");
    await docs.setSyncIntent(spoken.docId, "sync");
    await docs.writeDoc(spoken.docId, ice1(), {
      revisionId: randomUUID(),
      kind: "checkpoint",
      engineSchema: 11,
      savedAt: 1,
      byteLength: ice1().byteLength,
    });
    await until(() => control.opened.length === 1, "the opted-in doc's lane");
    expect(control.opened[0]?.docId).toBe(spoken.docId);
    expect(sync.statuses().find((s) => s.docId === quiet)).toBeUndefined();
  });

  it("changes nothing for a doc with no intent under the default posture", async () => {
    // The zero-behavior-change claim, stated as a test rather than as prose.
    const { docs, control, bytes, sync } = harness();
    await sync.start();
    const docId = await seeded(docs);
    await until(
      () => bytes.sent.some((s) => s.kind === DOC_SYNC_RECORD.HAVE),
      "the ordinary lane and its greeting",
    );
    expect(control.opened).toHaveLength(1);
    expect(control.opened[0]?.docId).toBe(docId);
    expect(docs.syncIntentOf(docId)).toBeUndefined();
    expect(stateOf(sync, docId)).toBeDefined();
  });
});

// UA-P-0f (D5) — "documents sync only among VibeField DESKTOPS that share the
// same tailscale login identity. A phone never receives a document."
//
// Before this, doc-sync had NO gate in either direction: the fan-out went to
// every app peer with the default `automatic` posture, and an inbound lane was
// claimed on the strength of naming a docId. On a shared tailnet that is other
// people's desktops receiving this account's documents.
describe("UA-P-0f — documents cross only within one account", () => {
  it("refuses an inbound lane from a peer outside the account, and closes it", async () => {
    const { docs, control, bytes, sync } = harness(["peer-mine"], (peer) => peer === "peer-mine");
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 11;
    const before = docs.list().find((d) => d.docId === docId)?.sizeBytes ?? 0;

    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-theirs",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });

    // UNCLAIMED — no handler registered, so what the peer already sent lands
    // nowhere rather than being applied and then regretted
    bytes.deliver(laneId, record(new Uint8Array([7, 0, 0, 9])));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(docs.list().find((d) => d.docId === docId)?.sizeBytes ?? 0).toBe(before);
    // and closed, so the peer is not left holding a stream that never answers
    expect(control.closed).toContain(laneId);
    // no return lane was opened toward them either
    expect(control.opened.some((o) => o.peer === "peer-theirs")).toBe(false);
  });

  it("admits the same lane from this account's peer", async () => {
    // the CONTROL: the refusal above is about WHOSE peer it is, and nothing
    // else about the lane changed between the two rows
    const { docs, control, bytes, sync, landed } = harness(
      ["peer-mine"],
      (peer) => peer === "peer-mine",
    );
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 12;

    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-mine",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });

    const update = new Uint8Array([7, 0, 0, 9]);
    bytes.deliver(laneId, record(update));
    await until(() => landed(docId) === 1, "this account's peer's record to land");
    expect(docs.list().find((d) => d.docId === docId)?.sizeBytes).toBeGreaterThan(
      ice1().byteLength,
    );
    expect(control.closed).not.toContain(laneId);
  });

  it("with no account, an inbound lane is refused — the same posture as the door", async () => {
    // `isSelfPeer` answering false for everyone is what an UNLINKED desktop
    // looks like: no captured login, so no peer can be compared to one. The
    // honest answer is nobody, not everybody.
    const { docs, control, bytes, sync } = harness(["peer-a"], () => false);
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 13;
    const before = docs.list().find((d) => d.docId === docId)?.sizeBytes ?? 0;

    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.deliver(laneId, record(new Uint8Array([7, 0, 0, 9])));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(docs.list().find((d) => d.docId === docId)?.sizeBytes ?? 0).toBe(before);
    expect(control.closed).toContain(laneId);
  });
});

describe("D3 (UA-P-D5) — a phone never receives a document, inbound included", () => {
  // The account gate ADMITS a phone: it is this account's, so it is in the
  // self-peer set. What tells it apart is the roster: a desktop's row says
  // `docHost`, and a phone publishes no row at all. Before DS-5c the inbound
  // half asked only the account gate, so a phone that sent a VERSION was
  // claimed, answered and given a return lane — D5 held outbound only.
  const docHost = (peer: string): boolean => peer === "desk-b";
  const sizeOf = (docs: DocumentService, docId: string): number =>
    docs.list().find((d) => d.docId === docId)?.sizeBytes ?? 0;

  it("refuses a phone's lane the account gate admits: unclaimed, closed, no return lane, logged", async () => {
    const logs: CapturedLog[] = [];
    const { docs, control, bytes, sync } = harness(["desk-b"], () => true, {
      isDocHost: docHost,
      logger: captureLogger(logs),
    });
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 21;
    const before = sizeOf(docs, docId);

    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "phone",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.deliver(
      laneId,
      encodeDocSyncVersion(
        { baseEpoch: 0, hasCheckpoint: false, loro: 1 },
        new LoroDoc().oplogVersion().encode(),
      ),
    );
    bytes.deliver(laneId, record(new Uint8Array([7, 0, 0, 9])));
    await new Promise((resolve) => setTimeout(resolve, 60));

    // left UNCLAIMED, exactly like the foreign-account refusal: no handler…
    expect(bytes.claimed(laneId)).toBe(false);
    // …nothing it sent landed…
    expect(sizeOf(docs, docId)).toBe(before);
    // …no return lane, so no checkpoint and no update ever left toward it…
    expect(control.opened.some((o) => o.peer === "phone")).toBe(false);
    // …and the lane is closed, so the phone is not left holding a dead stream.
    expect(control.closed).toContain(laneId);
    expect(logs.map((l) => l.event)).toContain("fieldd.doc_sync.lane_refused_not_doc_host");
  });

  it("admits the same lane from a desktop whose roster row says docHost", async () => {
    // the CONTROL: one bit differs between the rows — what the roster says
    const { docs, control, bytes, sync, landed } = harness(["desk-b"], () => true, {
      isDocHost: docHost,
    });
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 22;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "desk-b",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.deliver(laneId, record(new Uint8Array([7, 0, 0, 9])));
    await until(() => landed(docId) === 1, "the desktop's record to land");
    expect(sizeOf(docs, docId)).toBeGreaterThan(ice1().byteLength);
    expect(bytes.claimed(laneId)).toBe(true);
    expect(control.closed).not.toContain(laneId);
    await until(() => control.opened.some((o) => o.peer === "desk-b"), "the return lane");
  });

  it("the account gate still answers first: a foreign desktop is refused as foreign, not as a phone", async () => {
    const logs: CapturedLog[] = [];
    const { docs, control, sync } = harness(["desk-b"], (peer) => peer === "desk-b", {
      isDocHost: () => true,
      logger: captureLogger(logs),
    });
    const docId = await seeded(docs);
    await sync.start();
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 23;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "someone-else",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const events = logs.map((l) => l.event);
    expect(events).toContain("fieldd.doc_sync.lane_refused_foreign_account");
    expect(events).not.toContain("fieldd.doc_sync.lane_refused_not_doc_host");
    expect(control.closed).toContain(laneId);
  });
});

describe("DS-5c — the doc-sync beat", () => {
  /** A wider wait than `until`: the beat's own timers run under it. */
  async function untilLong(predicate: () => boolean, label: string): Promise<void> {
    const deadline = Date.now() + 8_000;
    while (!predicate()) {
      if (Date.now() > deadline) throw new Error(`timed out waiting for: ${label}`);
      await new Promise((r) => setTimeout(r, 5));
    }
  }

  it("a pair no send could reach is greeted again while the roster calls it online, each wait twice the last", async () => {
    const T = 40;
    const { docs, control, sync } = harness(["peer-a"], undefined, {
      beatMs: 5,
      answerTimeoutMs: T,
    });
    await sync.start();
    control.refuse = true; // the peer's node answers nothing: every open fails
    const opens: number[] = [];
    const open = control.open.bind(control);
    control.open = async (req) => {
      opens.push(Date.now());
      return open(req);
    };
    const docId = await seeded(docs); // its commit cannot reach peer-a
    await untilLong(() => opens.length >= 4, "three greetings after the first");
    const [, t1, t2, t3] = opens as [number, number, number, number];
    // bounded: each retry waits at least twice as long as the one before
    expect(t2 - t1).toBeGreaterThanOrEqual(2 * T - 5);
    expect(t3 - t2).toBeGreaterThanOrEqual(4 * T - 5);
    // the peer comes back: the next greeting reaches it, and the debt is paid
    control.refuse = false;
    await untilLong(
      () => control.opened.some((o) => o.peer === "peer-a" && o.docId === docId),
      "the greeting to reach the peer",
    );
    await untilLong(() => stateOf(sync, docId) !== "peer-offline", "the pair to read reachable");
    const settled = opens.length;
    await new Promise((r) => setTimeout(r, 6 * T));
    expect(opens.length).toBe(settled);
  }, 15_000);
});

describe("DS-5c — a version-speaker mark leaves with its peer", () => {
  it("a peer that left the peer set and returns speaking only HAVE is answered", async () => {
    // The review: the marks (`(doc, peer)` spoke VERSION, so its HAVE is
    // ignored) were never pruned — they grew with every peer ever met, and a
    // peer that came back as an older build had its HAVE ignored for good.
    const { docs, control, bytes, sync, peerState } = harness(["peer-a"], undefined, {
      beatMs: 10,
    });
    await sync.start();
    const { docId } = await docs.create("board");
    const w = new Renderer(1n);
    w.edit("k", "v");
    const checkpoint = w.checkpoint();
    await docs.writeDoc(docId, checkpoint, {
      revisionId: randomUUID(),
      kind: "checkpoint",
      engineSchema: 2,
      savedAt: 1,
      byteLength: checkpoint.byteLength,
    });
    const snapshotsSent = (): number =>
      bytes.sent.filter((s) => s.kind === DOC_SYNC_RECORD.SNAPSHOT).length;

    const lane1 = MESHDATA_INBOUND_LANE_ID_BASE + 60;
    control.announce({
      kind: "peerOpened",
      laneId: lane1,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    // It speaks VERSION (holding all we hold: nothing to answer), then a HAVE —
    // ignored, the VERSION's answer was exact.
    bytes.deliver(
      lane1,
      encodeDocSyncVersion(
        { baseEpoch: 0, hasCheckpoint: true, loro: 1 },
        w.doc.oplogVersion().encode(),
      ),
    );
    bytes.deliver(lane1, encodeDocSyncHave(0, { hasCheckpoint: false, records: [] }));
    await new Promise((r) => setTimeout(r, 60));
    expect(snapshotsSent()).toBe(0);

    // The peer leaves this account's doc peer set…
    peerState.delete("peer-a");
    control.announce({ kind: "closed", laneId: lane1 });
    await new Promise((r) => setTimeout(r, 80)); // several beats
    // …and comes back as a build that speaks only HAVE.
    peerState.set("peer-a", true);
    const lane2 = MESHDATA_INBOUND_LANE_ID_BASE + 61;
    control.announce({
      kind: "peerOpened",
      laneId: lane2,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    bytes.deliver(lane2, encodeDocSyncHave(0, { hasCheckpoint: false, records: [] }));
    await until(() => snapshotsSent() > 0, "the returning peer's HAVE to be answered");
  });
});

describe("DS-5c — reassembly is fair", () => {
  it("five large records arriving interleaved from one peer all complete", async () => {
    // The review: four reassembly slots per peer, shared across documents; a
    // fifth transfer EVICTED the oldest, whose next slice then opened a slot
    // of its own mid-stream and evicted the next — five at once thrashed until
    // none completed, freed only by the TTL.
    const { docs, control, bytes, sync, landed } = harness(["peer-a"]);
    await sync.start();
    const transfers: Uint8Array[][] = [];
    const docIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      const { docId } = await docs.create(`board ${i}`);
      docIds.push(docId);
      const whole = record(ice1(`checkpoint ${i} ${"x".repeat(600)}`), DOC_SYNC_RECORD.SNAPSHOT);
      transfers.push(chunkDocSyncRecord(whole, `peer-a-boot-${i}`, 64));
      control.announce({
        kind: "peerOpened",
        laneId: MESHDATA_INBOUND_LANE_ID_BASE + 40 + i,
        peer: "peer-a",
        protocol: "doc-sync",
        docId,
        inbound: true,
      });
    }
    // Round-robin: slice 0 of all five, then slice 1 of all five, …
    const longest = Math.max(...transfers.map((t) => t.length));
    expect(longest).toBeGreaterThan(5);
    for (let slice = 0; slice < longest; slice++) {
      for (const [i, chunks] of transfers.entries()) {
        const chunk = chunks[slice];
        if (chunk !== undefined) bytes.deliver(MESHDATA_INBOUND_LANE_ID_BASE + 40 + i, chunk);
      }
    }
    await until(
      () => docIds.every((docId) => landed(docId) === 1),
      "all five checkpoints to reassemble and land",
    );
    for (const docId of docIds) {
      expect(docs.list().find((d) => d.docId === docId)?.sizeBytes).toBeGreaterThan(0);
    }
  });

  it("a slice of a transfer never started here takes no slot (the guard on refusing, not evicting)", async () => {
    const { docs, control, bytes, sync, landed } = harness(["peer-a"]);
    await sync.start();
    const { docId } = await docs.create("board");
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + 50;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    const whole = record(ice1(`checkpoint ${"y".repeat(600)}`), DOC_SYNC_RECORD.SNAPSHOT);
    // Two transfers joined mid-stream (this fieldd restarted under a live
    // lane): their tails can never complete. Had they taken this document's
    // slots, a full set would REFUSE the next transfer until the TTL.
    for (const tail of ["peer-a-late-1", "peer-a-late-2"]) {
      for (const chunk of chunkDocSyncRecord(whole, tail, 64).slice(1))
        bytes.deliver(laneId, chunk);
    }
    // The same peer's next transfer, whole, still lands.
    for (const chunk of chunkDocSyncRecord(whole, "peer-a-next", 64)) bytes.deliver(laneId, chunk);
    await until(() => landed(docId) === 1, "the whole transfer to land");
    expect(docs.list().find((d) => d.docId === docId)?.sizeBytes).toBeGreaterThan(0);
  });
});

describe("DS-5 — system documents and eager replication, at the service seam", () => {
  it("a system document's commits reach only a peer that spoke VERSION for it", async () => {
    // A pre-DS-5 desktop knows no system document: a legacy UPDATE for one
    // would stand a phantom `unknown-doc` decline in ITS sync rows.
    const { docs, bytes, sync, control } = harness(["peer-a"]);
    await sync.start();
    const doc = new LoroDoc();
    const systemId = randomUUID();
    docs.registerSystemDoc(systemId, "Library", doc, { persist: async () => {} });
    doc.getMap("m").set("a", 1);
    doc.commit(); // opens the lane; its greeting is a VERSION
    await until(() => control.opened.some((o) => o.docId === systemId), "the system lane");
    const lane = control.opened.find((o) => o.docId === systemId)?.laneId;
    doc.getMap("m").set("b", 2);
    doc.commit(); // the peer has not spoken VERSION: nothing travels
    await new Promise((r) => setTimeout(r, 60));
    const updates = () =>
      bytes.sent.filter((s) => s.laneId === lane && s.kind === DOC_SYNC_RECORD.UPDATE);
    expect(updates()).toHaveLength(0);
    // The peer speaks VERSION: it is answered, and the next commit reaches it.
    const inbound = MESHDATA_INBOUND_LANE_ID_BASE + 7;
    control.announce({
      kind: "peerOpened",
      laneId: inbound,
      peer: "peer-a",
      protocol: "doc-sync",
      docId: systemId,
      inbound: true,
    });
    bytes.deliver(
      inbound,
      encodeDocSyncVersion(
        { baseEpoch: 0, hasCheckpoint: true, loro: 1 },
        new LoroDoc().oplogVersion().encode(),
      ),
    );
    await until(() => updates().length === 1, "the VERSION to be answered");
    doc.getMap("m").set("c", 3);
    doc.commit();
    await until(() => updates().length === 2, "the next commit to reach the peer");
  });

  it("attaching liveness replicates at once: a roster already whole does not wait for its next change", async () => {
    const { docs, control, sync, peerState } = harness([]);
    const docId = await seeded(docs);
    await sync.start();
    expect(control.opened).toHaveLength(0);
    peerState.set("peer-a", true);
    sync.attachLiveness({ list: () => [{ id: "peer-a", online: true }], on: () => () => {} });
    await until(
      () => control.opened.some((o) => o.docId === docId && o.peer === "peer-a"),
      "eager replication on attach",
    );
  });
});

// Item 206's boot half: the daemon starts this service late, so a shutdown can land inside the start, and a floor going
// away can fail it. The start runs again then, and `stop()` cannot prepare that: it lets go of what the boot attached.
describe("item 206's boot half — a start that is stopped, and one that fails", () => {
  it("R18: a stop() during start() ends it: the lane table that answers is not claimed", async () => {
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    control.lanes = [
      {
        laneId: MESHDATA_INBOUND_LANE_ID_BASE,
        peer: "p",
        protocol: "doc-sync",
        docId,
        inbound: true,
      },
    ];
    let release!: () => void;
    control.subscribeGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const starting = sync.start();
    sync.stop();
    release();
    await starting;
    expect(bytes.claimed(MESHDATA_INBOUND_LANE_ID_BASE)).toBe(false);
  });

  it("R19: a failed subscribe leaves the service startable, so the start can run again", async () => {
    const { control, sync } = harness();
    control.subscribeRefusal = new Error("not connected");
    await expect(sync.start()).rejects.toThrow("not connected");
    control.subscribeRefusal = null;
    await sync.start();
    expect(control.subscribes).toBe(2);
  });

  it("R24: after a stop() the lane table's stream claims nothing, as presence's does not", async () => {
    const { docs, control, bytes, sync } = harness();
    const docId = await seeded(docs);
    await sync.start();
    sync.stop();
    control.announce({
      kind: "peerOpened",
      laneId: MESHDATA_INBOUND_LANE_ID_BASE,
      peer: "p",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    expect(bytes.claimed(MESHDATA_INBOUND_LANE_ID_BASE)).toBe(false);
  });
});

describe("system document registration changes", () => {
  const owner = { persist: async () => {} };
  function claim(control: FakeControl, docId: string, index = 1) {
    const laneId = MESHDATA_INBOUND_LANE_ID_BASE + index;
    control.announce({
      kind: "peerOpened",
      laneId,
      peer: "peer-a",
      protocol: "doc-sync",
      docId,
      inbound: true,
    });
    return laneId;
  }

  it("reserves a retired system ID even when an ordinary document claims it", async () => {
    const { docs } = harness([]);
    const id = await seeded(docs);
    const off = docs.registerSystemDoc(id, "App data", new LoroDoc(), owner);
    off();
    expect(await docs.hostVersion(id)).toBeNull();
    expect(await docs.syncDigest(id)).toBeNull();
    expect(
      await docs.recordsMissing(id, { baseEpoch: 0, hasCheckpoint: false, records: [] }),
    ).toBeNull();
    expect(
      await docs.applyRemoteRecord(id, {
        kind: DOC_SYNC_RECORD.UPDATE,
        meta: { baseEpoch: 0, engineSchema: 11, savedAt: 1 },
        payload: ice1(),
      }),
    ).toEqual({ applied: false, reason: "unknown-doc" });
  });

  it("closes a lane that finishes opening after the same ID has been re-registered", async () => {
    const { docs, control, bytes, sync } = harness();
    await sync.start();
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const open = control.open.bind(control);
    control.open = async (request) => {
      await open(request);
      await gate;
    };
    const id = randomUUID();
    const first = new LoroDoc();
    const off = docs.registerSystemDoc(id, "App data", first, owner);
    first.getMap("m").set("row", 1);
    first.commit();
    await until(() => control.opened.length > 0, "lane awaiting transport");
    const old = control.opened[0]!.laneId;
    off();
    docs.registerSystemDoc(id, "App data", new LoroDoc(), owner);
    resume();
    await until(() => control.closed.includes(old), "stale lane closed");
    expect(bytes.sent).toEqual([]);
    sync.replicate([id], { regreet: true });
    await until(
      () => bytes.sent.some((s) => s.kind === DOC_SYNC_RECORD.VERSION),
      "new host greeted",
    );
    expect(bytes.sent.every((s) => s.laneId !== old)).toBe(true);
  });

  it("never rebroadcasts an unregistered host's update via the legacy path", async () => {
    let block = false;
    let entered = false;
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const { docs, bytes, sync } = harness(["peer-a"], undefined, {
      peers: async () => {
        if (block) {
          entered = true;
          await gate;
        }
        return [{ id: "peer-a", online: true }];
      },
    });
    await sync.start();
    const id = randomUUID();
    const first = new LoroDoc();
    const off = docs.registerSystemDoc(id, "App data", first, owner);
    first.getMap("m").set("row", 1);
    first.commit();
    await until(() => bytes.sent.some((s) => s.kind === DOC_SYNC_RECORD.VERSION), "legacy lane");
    block = true;
    first.getMap("m").set("row", 2);
    first.commit();
    await until(() => entered, "broadcast awaiting peers");
    off();
    resume();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(bytes.sent.map((s) => s.kind)).toEqual([DOC_SYNC_RECORD.VERSION]);
  });

  it("drops queued and late inbound frames when the system ID is reused", async () => {
    const { docs, control, bytes, sync } = harness();
    await sync.start();
    const id = randomUUID();
    const off = docs.registerSystemDoc(id, "App data", new LoroDoc(), owner);
    const lane = claim(control, id);
    const sender = new LoroDoc();
    sender.getMap("m").set("row", 1);
    const frame = record(sender.export({ mode: "update" }));
    bytes.deliver(lane, frame);
    off();
    const next = new LoroDoc();
    docs.registerSystemDoc(id, "App data", next, owner);
    sync.replicate([id], { regreet: true });
    await until(
      () => bytes.sent.some((s) => s.kind === DOC_SYNC_RECORD.VERSION),
      "replacement host",
    );
    expect(next.getMap("m").get("row")).toBeUndefined();
    bytes.deliver(lane, frame);
    expect(bytes.claimed(lane)).toBe(false);
    expect(control.closed).toContain(lane);
    bytes.deliver(claim(control, id, 2), frame);
    await until(() => next.getMap("m").get("row") === 1, "fresh lane accepted");
  });

  it("abandons a large version answer between chunks on revocation", async () => {
    const { docs, control, bytes, sync } = harness(["peer-a"], undefined, {
      maxRecordBytes: 128,
      chunkBytes: 64,
    });
    await sync.start();
    const id = randomUUID();
    const doc = new LoroDoc();
    doc.getMap("m").set("data", Array.from({ length: 60 }, () => randomUUID()).join(""));
    doc.commit();
    const off = docs.registerSystemDoc(id, "App data", doc, owner);
    const send = bytes.send.bind(bytes);
    bytes.send = (lane, value) => {
      const result = send(lane, value);
      if (bytes.sent.at(-1)?.kind === DOC_SYNC_RECORD.CHUNK) off();
      return result;
    };
    const lane = claim(control, id);
    bytes.deliver(
      lane,
      encodeDocSyncVersion(
        { baseEpoch: 0, hasCheckpoint: true, loro: 1 },
        new LoroDoc().oplogVersion().encode(),
      ),
    );
    await until(() => control.closed.length > 0, "transfer lane closed");
    expect(bytes.sent.filter((s) => s.kind === DOC_SYNC_RECORD.CHUNK)).toHaveLength(1);
  });
});
