// NativeLink concurrency regressions, reproduced deterministically against the
// scripted mock mgmt server (review findings 2026-07-21):
// - a delta arriving in the SAME socket chunk as the subscribe response;
// - exactly-one reconnect after connection loss (no duplicate timers);
// - a rejected subscription cannot poison later reconnects;
// - close is terminal, including before a connection attempt starts.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ErrorData,
  isPipeEndpoint,
  NATIVE_SUPERVISION,
  type NativeTickParams,
  NativeUnavailableDetails,
  SOCKETS,
  type TerminalRouteCell,
  type TerminalRouteSnapshot,
  type TerminalWorkloadClass,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  isNativeUnresponsive,
  type NativeDeadlineMiss,
  type NativeLateReply,
  NativeLink,
  type NativeLinkOptions,
  type RpcCallError,
} from "../src/native-link";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { nativeEndpoint } from "./native-harness";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

/** Where the mock binds under a fresh temp root, by the WIN-D1 law: a
 * `native/run/mgmt.sock` path on unix — its run dir created here, since no
 * field-native ran to create it, and reached through the alias the harness's
 * keeper made for a root over the sun_path line — and a root-scoped pipe name
 * on win32, which has no directory to make and would fail `listen()` if handed
 * a filesystem path at all. */
function mockEndpoint(dir: string): string {
  const endpoint = nativeEndpoint(dir, SOCKETS.MGMT);
  if (!isPipeEndpoint(endpoint)) mkdirSync(join(dir, "native", "run"), { recursive: true });
  return endpoint;
}

async function setup(
  options: Pick<
    NativeLinkOptions,
    "maxFrameBytes" | "reconnect" | "helloTimeoutMs" | "timedOutRecordCap"
  > = {},
): Promise<{ mock: MockMgmtServer; link: NativeLink }> {
  const dir = mkdtempSync(join(tmpdir(), "vf-mock-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const pairingFile = join(dir, "pairing");
  writeFileSync(pairingFile, "ab".repeat(32));
  const endpoint = mockEndpoint(dir);
  const mock = new MockMgmtServer(endpoint);
  await mock.start();
  cleanup.push(() => mock.stop());
  const link = new NativeLink({
    socketPath: endpoint,
    pairingFile,
    bootId: "test-boot",
    ...options,
  });
  cleanup.push(() => link.close());
  return { mock, link };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ROUTES_SUBSCRIBE = "native.lifecycle.terminal.routes.subscribe";

/** The NF-D8 endpoints a PRE-TC-S2 floor puts on the hello ack, and the same
 * ones a TC-S2 floor keeps there as the legacy single-cell mirror. */
const LEGACY_ENDPOINTS = {
  controlSocket: "/mock/native/run/termctl.sock",
  frameSocket: "/mock/native/run/termframe.sock",
  authToken: "legacy-mirror-token",
};

/** The route stream is armed just AFTER the dial completes — the same instant
 * the daemon arms its observed subscription — so a row that drives deltas waits
 * for the subscribe to land before pushing one. The wait is also the assertion
 * that the arm happened at all. */
async function awaitRoutesArmed(mock: MockMgmtServer, count = 1): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (mock.subscriptionRequests.filter((m) => m === ROUTES_SUBSCRIBE).length >= count) return;
    await sleep(10);
  }
  throw new Error(`the terminal routes subscription was never armed (${count})`);
}

/** A one-cell TC-D15 snapshot in the floor's own shape. The socket names carry
 * the cell's ordinal (`termctl.<n>.sock`) because a cell restart is never a
 * rebind, so a REPLACEMENT moves the paths as well as the identity — which is
 * what makes "did the endpoints follow the new cell?" an assertable question. */
function routes(revision: number, instance: number, cellBootId: string): TerminalRouteSnapshot {
  return { revision, cells: [cellRow(instance, cellBootId)] };
}

function cellRow(instance: number, cellBootId: string): TerminalRouteCell {
  return {
    cellInstanceId: instance,
    cellBootId,
    pid: 4000 + instance,
    tokenGeneration: instance,
    endpoints: {
      controlSocket: `/mock/native/run/termctl.${instance}.sock`,
      frameSocket: `/mock/native/run/termframe.${instance}.sock`,
      authToken: `token-${cellBootId}`,
    },
  };
}

/** TC-S3 — the same row, wearing its class and role. */
function classCell(
  instance: number,
  cellBootId: string,
  workloadClass: TerminalWorkloadClass,
  role: "class" | "solo",
): TerminalRouteCell {
  return { ...cellRow(instance, cellBootId), workloadClass, role };
}

describe("NativeLink concurrency", () => {
  it("retries until native is ready — including past a stale unix inode", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vf-stale-native-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const pairingFile = join(dir, "pairing");
    const endpoint = mockEndpoint(dir);
    writeFileSync(pairingFile, "ab".repeat(32));
    // The unix half of the premise: a dead daemon strands its socket inode, and
    // the dial must read that as not-yet rather than as gone. A named pipe has
    // no inode to strand, so on win32 the endpoint is simply unbound — which is
    // the same question asked of the pipe-aware guard in NativeLink, and the
    // only test here that asks it before the mock exists.
    if (!isPipeEndpoint(endpoint)) writeFileSync(endpoint, "stale socket inode");

    const link = new NativeLink({
      socketPath: endpoint,
      pairingFile,
      bootId: "test-boot",
      waitForDaemonMs: 1_500,
    });
    cleanup.push(() => link.close());
    const connecting = link.connect();

    await sleep(150);
    const mock = new MockMgmtServer(endpoint);
    await mock.start();
    cleanup.push(() => mock.stop());

    await connecting;
    expect(link.connected).toBe(true);
    expect(mock.connections).toBe(1);
  });

  it("does not retry a terminal initial hello rejection", async () => {
    const { mock, link } = await setup();
    mock.failNextHello = true;

    await expect(link.connect()).rejects.toMatchObject({
      kind: "UNAUTHORIZED",
      retryable: false,
    });
    expect(mock.connections).toBe(1);
  });

  it("applies the returned snapshot before a same-chunk delta", async () => {
    const { mock, link } = await setup();
    mock.deltaInSameChunk = true;
    await link.connect();
    const order: string[] = [];
    let state: unknown = null;
    const { snapshot } = await link.subscribe("x.y.subscribe", {}, (p, kind) => {
      order.push(kind);
      state = p;
    });
    order.push("returned-snapshot");
    state = snapshot;
    await sleep(50);
    expect(order).toEqual(["returned-snapshot", "delta"]);
    expect(state).toEqual({ n: 1 });
  });

  // AL-8a (`thinking-app-lifecycle.md` §8.3.1) — how the previous management client left the floor is believed on this
  // process's FIRST hello alone (a re-pair's record is about this link's own dropped connection), and the goodbye is
  // said only on a paired link.
  it("believes the floor's lastManager on the first hello only, and says detach only while paired", async () => {
    const { mock, link } = await setup();
    mock.helloLastManager = { planned: false, at: 1_000, sessions: 2 };
    await link.connect();
    expect(link.lastManager).toEqual({ planned: false, at: 1_000, sessions: 2 });
    link.lastManager = undefined; // the daemon takes it once
    mock.killClients();
    await sleep(900); // first backoff is 500ms
    expect(link.connected).toBe(true);
    expect(link.lastManager).toBeUndefined();
    await link.detach();
    expect(mock.requestLog.map((request) => request.method)).toContain("native.lifecycle.detach");
    link.close();
    const before = mock.requestLog.length;
    await link.detach(); // a closed link says nothing, and does not wait
    expect(mock.requestLog.length).toBe(before);
  });

  it("reconnects once and replays snapshot before a same-chunk delta", async () => {
    const { mock, link } = await setup();
    await link.connect();
    const events: Array<{ kind: string; payload: unknown }> = [];
    let state: unknown = null;
    await link.subscribe("x.y.subscribe", {}, (p, kind) => {
      events.push({ kind, payload: p });
      state = p;
    });
    expect(mock.connections).toBe(1);

    mock.deltaInSameChunk = true;
    mock.killClients();
    await sleep(900); // first backoff is 500ms
    expect(link.connected).toBe(true);
    expect(mock.connections).toBe(2); // exactly one reconnect
    expect(events).toEqual([
      { kind: "snapshot", payload: { n: 0 } },
      { kind: "delta", payload: { n: 1 } },
    ]);
    expect(state).toEqual({ n: 1 });

    await sleep(400);
    expect(mock.connections).toBe(2); // and it stays that way — no duplicate timers
  });

  it("a hello failure during reconnect converges to a single live connection", async () => {
    const { mock, link } = await setup();
    await link.connect();
    expect(mock.connections).toBe(1);

    mock.failNextHello = true; // the first reconnect attempt will be rejected at hello
    mock.killClients();

    await sleep(2500); // 500ms → failed hello → 1000ms → success
    expect(link.connected).toBe(true);
    expect(mock.connections).toBe(3); // initial + rejected + successful — sequential, never parallel

    await sleep(400);
    expect(mock.connections).toBe(3);
  });

  it("removes a rejected subscription so the next reconnect can recover", async () => {
    const { mock, link } = await setup();
    await link.connect();
    mock.rejectedSubscriptions.add("x.rejected.subscribe");

    await expect(link.subscribe("x.rejected.subscribe", {}, () => {})).rejects.toMatchObject({
      kind: "NOT_FOUND",
    });
    expect(link.connected).toBe(true);

    mock.killClients();
    await sleep(900);
    expect(link.connected).toBe(true);
    expect(mock.connections).toBe(2);
  });

  it("a disposed subscription is not replayed after reconnect", async () => {
    const { mock, link } = await setup();
    await link.connect();
    const subscription = await link.subscribe("x.disposed.subscribe", {}, () => {});
    expect(
      mock.subscriptionRequests.filter((method) => method === "x.disposed.subscribe"),
    ).toHaveLength(1);
    subscription.dispose();

    mock.killClients();
    await sleep(900);
    expect(link.connected).toBe(true);
    expect(
      mock.subscriptionRequests.filter((method) => method === "x.disposed.subscribe"),
    ).toHaveLength(1);
  });

  it("closes the native connection when one unterminated frame exceeds the cap", async () => {
    // The cap is an artificial seam (production is MGMT_FRAME_BYTES, 80 MB) and
    // it must stay clear of a LEGITIMATE ack: WIN-10's 64-char server proof took
    // the hello response past the old 128-byte ceiling, so the dial itself
    // failed and this row timed out instead of proving the overflow path.
    const { mock, link } = await setup({ maxFrameBytes: 512, reconnect: false });
    await link.connect();
    for (const socket of mock.sockets) socket.write("x".repeat(513));

    await sleep(50);
    expect(link.connected).toBe(false);
    expect(mock.sockets.size).toBe(0);
  });

  it("cancels an in-flight dial when close makes the link terminal", async () => {
    const { mock, link } = await setup();
    const connecting = link.connect();
    link.close();

    await expect(connecting).rejects.toThrow(/closed|dialing/);
    await sleep(50);
    expect(link.connected).toBe(false);
    expect(mock.sockets.size).toBe(0);
  });

  it("a refused REPLAY keeps the link alive; the kept sub retries next cycle (C3)", async () => {
    // The mesh case: serve.subscribe replays UNAVAILABLE while the node is
    // down — pre-fix that failed the whole dial and cycled the link forever,
    // health stream included.
    const { mock, link } = await setup();
    await link.connect();
    const events: string[] = [];
    await link.subscribe("x.keep.subscribe", {}, (_p, kind) => events.push(`keep:${kind}`));
    await link.subscribe("x.flaky.subscribe", {}, (_p, kind) => events.push(`flaky:${kind}`));
    expect(mock.connections).toBe(1);

    mock.rejectedSubscriptions.add("x.flaky.subscribe"); // its backend went down
    mock.killClients();
    await sleep(900); // first backoff is 500ms
    expect(link.connected).toBe(true); // the dial survived the refused replay
    expect(mock.connections).toBe(2);
    expect(events).toContain("keep:snapshot"); // the healthy sub replayed fine

    mock.rejectedSubscriptions.delete("x.flaky.subscribe"); // backend recovered
    mock.killClients();
    await sleep(900);
    expect(link.connected).toBe(true);
    expect(mock.connections).toBe(3);
    // the KEPT entry retried on the next cycle and recovered its stream
    expect(events.filter((e) => e === "flaky:snapshot").length).toBeGreaterThanOrEqual(1);
  });
});

describe("NativeLink terminal routes (TC-D15)", () => {
  it("prefers the ack's route snapshot over the legacy mirror, and keeps its identity", async () => {
    // A TC-S2 floor sends BOTH: the snapshot and the single-cell `terminal`
    // mirror it keeps in lockstep for pre-routes readers. They are two readings
    // of one floor, so the reader picks — it never merges — and the snapshot is
    // the one carrying the identity every later comparison keys on.
    const { mock, link } = await setup();
    mock.helloTerminal = LEGACY_ENDPOINTS;
    mock.terminalRoutes = routes(7, 1, "cell-a");
    await link.connect();

    expect(link.terminalEndpoints?.authToken).toBe("token-cell-a");
    expect(link.terminalEndpoints?.controlSocket).toBe("/mock/native/run/termctl.1.sock");
    expect(link.terminalRoutes?.revision).toBe(7);
    expect(link.terminalRoutes?.cells[0]?.cellBootId, "the identity, not the token").toBe("cell-a");
    expect(link.terminalRoutes?.cells[0]?.pid, "diagnostics targeting, never authority").toBe(4001);
  });

  it("a pre-TC-S2 floor still delivers endpoints from the legacy mirror alone", async () => {
    // The floor that never heard of routes: no `terminalRoutes` on the ack, and
    // a routes subscribe it answers with something that is not a snapshot at
    // all (the mock's generic payload). Both readings must leave the pre-routes
    // behaviour byte-identical rather than blanking a live floor.
    const { mock, link } = await setup();
    mock.helloTerminal = LEGACY_ENDPOINTS;
    await link.connect();
    await sleep(50);

    expect(link.terminalEndpoints).toMatchObject(LEGACY_ENDPOINTS);
    expect(link.terminalRoutes, "an unparseable payload is never adopted").toBeUndefined();
  });

  it("a delta naming a NEW cell fires exactly one change and moves the endpoints", async () => {
    const { mock, link } = await setup();
    mock.terminalRoutes = routes(1, 1, "cell-a");
    await link.connect();
    await awaitRoutesArmed(mock);

    const seen: Array<string | undefined> = [];
    link.on("terminal-endpoints", () => seen.push(link.terminalEndpoints?.authToken));
    mock.pushRoutesDelta(routes(2, 2, "cell-b"));
    await sleep(50);

    expect(seen, "one change, one event").toEqual(["token-cell-b"]);
    expect(link.terminalEndpoints?.controlSocket).toBe("/mock/native/run/termctl.2.sock");
    expect(link.terminalRoutes?.cells[0]?.cellBootId).toBe("cell-b");
  });

  it("a delta at the SAME revision changes nothing — state transfer is idempotent", async () => {
    // The payload here is deliberately impossible from a correct floor (a
    // revision increments at every change), because that is what pins the KEY:
    // `revision`, not a deep-equal over the cells. Re-sending identical state
    // is something the reconnect path does on purpose, and consumers drop live
    // control connections on this event.
    const { mock, link } = await setup();
    mock.terminalRoutes = routes(3, 1, "cell-a");
    await link.connect();
    await awaitRoutesArmed(mock);

    const seen: string[] = [];
    link.on("terminal-endpoints", () => seen.push("changed"));
    mock.pushRoutesDelta(routes(3, 9, "cell-imposter"));
    await sleep(50);

    expect(seen).toEqual([]);
    expect(link.terminalRoutes?.cells[0]?.cellBootId).toBe("cell-a");
    expect(link.terminalEndpoints?.authToken).toBe("token-cell-a");
  });

  it("empty cells are an honest state: no endpoints, and the floor still said so", async () => {
    // "The floor is up and has no engine right now" is a reading, not a blank —
    // so the snapshot survives while the endpoints are absent, and a cell
    // coming up afterwards is a change like any other.
    const { mock, link } = await setup();
    mock.terminalRoutes = { revision: 4, cells: [] };
    await link.connect();
    await awaitRoutesArmed(mock);

    expect(link.terminalEndpoints).toBeUndefined();
    expect(link.terminalRoutes?.revision).toBe(4);

    mock.pushRoutesDelta(routes(5, 1, "cell-a"));
    await sleep(50);
    expect(link.terminalEndpoints?.authToken).toBe("token-cell-a");
  });

  it("a malformed delta keeps the last good snapshot (tolerant reader)", async () => {
    const { mock, link } = await setup();
    mock.terminalRoutes = routes(1, 1, "cell-a");
    await link.connect();
    await awaitRoutesArmed(mock);

    const seen: string[] = [];
    link.on("terminal-endpoints", () => seen.push("changed"));
    mock.pushDelta("terminal.routes.subscribe", { revision: "seven", cells: [] });
    await sleep(50);

    expect(seen, "garbage is never a change").toEqual([]);
    expect(link.terminalEndpoints?.authToken).toBe("token-cell-a");
    expect(link.terminalRoutes?.revision).toBe(1);
  });

  it("the legacy mirror is the INTERACTIVE class's create target (TC-S3)", async () => {
    // With K=2 cells the mirror is no longer "the floor's endpoints" — it is
    // one cell's, and the one every pre-routes reader means is the deck's. The
    // agent cell is listed FIRST so `cells[0]`, the pre-TC-S3 derivation, would
    // give the wrong answer here.
    const { mock, link } = await setup();
    mock.terminalRoutes = {
      revision: 2,
      cells: [
        classCell(2, "cell-agent", "agent", "class"),
        classCell(1, "cell-deck", "interactive", "class"),
      ],
    } satisfies TerminalRouteSnapshot;
    await link.connect();

    expect(link.terminalEndpoints?.authToken).toBe("token-cell-deck");
    expect(link.terminalRoutes?.cells, "both rows survive; only the mirror picks").toHaveLength(2);
  });

  it("a floor with only SOLO agent cells mirrors nothing — an honest blank", async () => {
    // No interactive cell means no deck host, and the mirror says so rather
    // than handing a pre-routes reader an agent isolation cell to attach to.
    // The snapshot is still a live reading, and routes-aware consumers use it.
    const { mock, link } = await setup();
    mock.terminalRoutes = {
      revision: 3,
      cells: [classCell(5, "solo-5", "agent", "solo")],
    } satisfies TerminalRouteSnapshot;
    await link.connect();

    expect(link.terminalEndpoints).toBeUndefined();
    expect(link.terminalRoutes?.revision).toBe(3);
  });

  it("reconnect re-reads the routes, and the stream is armed exactly once per dial", async () => {
    // TC-D15's reconnect half. The cell is replaced while the link is DOWN, so
    // the hello ack is what re-reads it; the replayed subscription then
    // delivers the same revision, which must be silent (P5 re-snapshots on
    // every reconnect by design).
    const { mock, link } = await setup();
    mock.terminalRoutes = routes(1, 1, "cell-a");
    await link.connect();
    await awaitRoutesArmed(mock);

    const seen: Array<string | undefined> = [];
    link.on("terminal-endpoints", () => seen.push(link.terminalEndpoints?.authToken));
    mock.terminalRoutes = routes(2, 2, "cell-b");
    mock.killClients();
    await sleep(900); // the first backoff is 500ms

    expect(link.connected).toBe(true);
    // GT-5b's clear, then the re-pair's fresh reading — and NOT a third event
    // from the replayed snapshot, which carries the revision already in hand
    expect(seen).toEqual([undefined, "token-cell-b"]);
    expect(link.terminalRoutes?.cells[0]?.cellBootId).toBe("cell-b");
    await awaitRoutesArmed(mock, 2);
    expect(
      mock.subscriptionRequests.filter((m) => m === ROUTES_SUBSCRIBE),
      "re-subscribed by the replay path, never armed twice per connect",
    ).toHaveLength(2);
  });

  // ---- E-F1 — the floor's node arriving AFTER the hello ----

  it("a mesh push at the SAME revision flips terminalMeshPublished and fires the event", async () => {
    // THE DEFECT THIS CLOSES. `HelloAck.terminalMesh` is written once, at a
    // moment it is predictably false: the floor's mesh node is installed by a
    // spawned bring-up task that returns before the node exists, while the mgmt
    // listener binds immediately after start_all and this link hellos as soon
    // as the socket answers. tsnet takes seconds. Nothing re-hellos, and the
    // ack was the only writer — so a cold boot with both flags set read false
    // forever, no route was declared, and terminal.openTicket refused
    // `doors_not_published` on a floor whose doors came up two seconds later.
    //
    // The push carries the UNCHANGED snapshot at its EXISTING revision, because
    // a node flip moves no route state. That is what makes the revision
    // short-circuit the hazard: a reader keyed on it alone drops this message.
    const { mock, link } = await setup();
    mock.helloTerminalMesh = false;
    mock.terminalRoutes = routes(4, 1, "cell-a");
    await link.connect();
    await awaitRoutesArmed(mock);
    expect(link.terminalMeshPublished(), "the hello was answered before the node").toBe(false);

    const seen: boolean[] = [];
    link.on("terminal-endpoints", () => seen.push(link.terminalMeshPublished()));
    mock.pushTerminalMeshPublished(true);
    await sleep(50);

    expect(link.terminalMeshPublished(), "the floor corrected it on the stream").toBe(true);
    expect(seen, "the serve driver listens on this event and must be woken").toEqual([true]);
    expect(link.terminalRoutes?.revision, "a node flip moves no route state").toBe(4);
    expect(link.terminalEndpoints?.authToken, "and no coordinates").toBe("token-cell-a");
  });

  it("a payload with no terminalMesh leaves the hello's answer alone", async () => {
    // A floor predating E-F1 sends exactly this shape on every delta. ABSENT is
    // not `false` — it is a payload that says nothing about the mesh — and
    // reading it as a denial would blank a floor that really is publishing.
    const { mock, link } = await setup();
    mock.helloTerminalMesh = true;
    mock.terminalRoutes = routes(1, 1, "cell-a");
    await link.connect();
    await awaitRoutesArmed(mock);
    expect(link.terminalMeshPublished()).toBe(true);

    mock.pushRoutesDelta(routes(2, 2, "cell-b"));
    await sleep(50);

    expect(link.terminalMeshPublished(), "silence is not a denial").toBe(true);
    expect(link.terminalEndpoints?.authToken, "the ROUTE half still applied").toBe("token-cell-b");
  });

  it("a push that withdraws the doors is heard too", async () => {
    // The same mechanism in the direction that matters for safety: a gateway
    // that goes away un-publishes the doors, and a consumer still advertising a
    // tappable card for them is the failure the boolean exists to prevent.
    const { mock, link } = await setup();
    mock.helloTerminalMesh = true;
    mock.terminalRoutes = routes(6, 1, "cell-a");
    await link.connect();
    await awaitRoutesArmed(mock);
    expect(link.terminalMeshPublished()).toBe(true);

    const seen: boolean[] = [];
    link.on("terminal-endpoints", () => seen.push(link.terminalMeshPublished()));
    mock.pushTerminalMeshPublished(false);
    await sleep(50);

    expect(link.terminalMeshPublished()).toBe(false);
    expect(seen).toEqual([false]);
  });

  it("a repeated push at the same value is silent — the event drops live connections", async () => {
    const { mock, link } = await setup();
    mock.helloTerminalMesh = false;
    mock.terminalRoutes = routes(2, 1, "cell-a");
    await link.connect();
    await awaitRoutesArmed(mock);

    mock.pushTerminalMeshPublished(true);
    await sleep(50);
    const seen: string[] = [];
    link.on("terminal-endpoints", () => seen.push("changed"));
    mock.pushTerminalMeshPublished(true);
    await sleep(50);

    expect(seen, "a reading that did not move is not a change").toEqual([]);
    expect(link.terminalMeshPublished()).toBe(true);
  });
});

describe("NativeLink deadlines + ping (TC-D2)", () => {
  it("a request that outlives its deadline rejects TIMEOUT; the link stays usable", async () => {
    const { mock, link } = await setup();
    await link.connect();
    mock.silentMethods.add("x.hang"); // read, never answered — the wedge shape
    await expect(link.request("x.hang", {}, { deadlineMs: 80 })).rejects.toMatchObject({
      kind: "TIMEOUT",
      retryable: true,
    });
    // a late/never reply must not poison the connection for the next request
    const ok = await link.request("x.normal", {});
    expect(ok).toEqual({});
  });

  it("ping answers a PingAck riding the full control path", async () => {
    const { link } = await setup();
    await link.connect();
    const ack = await link.ping(1_000);
    expect(ack.bootId).toBe("mock-native-boot");
    expect(typeof ack.ts).toBe("number");
  });

  it("a wedged control path times ping out at its own tight deadline", async () => {
    const { mock, link } = await setup();
    await link.connect();
    mock.silentMethods.add("native.lifecycle.ping");
    const t0 = Date.now();
    await expect(link.ping(60)).rejects.toMatchObject({ kind: "TIMEOUT" });
    // the deadline is the probe's own, not the 10s request default
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
});

/** WG-D0 — every request id the floor side reads, by method, so a row can
 * answer one after its deadline: the late reply the link must attribute.
 * Listens beside the mock's own reader on the sockets it accepted. */
function watchRequestIds(mock: MockMgmtServer): Map<string, number[]> {
  const ids = new Map<string, number[]>();
  for (const socket of mock.sockets) {
    let buffered = "";
    socket.on("data", (chunk: Buffer) => {
      buffered += chunk.toString("utf8");
      let newline = buffered.indexOf("\n");
      while (newline !== -1) {
        const line = buffered.slice(0, newline);
        buffered = buffered.slice(newline + 1);
        newline = buffered.indexOf("\n");
        if (!line.trim()) continue;
        const msg = JSON.parse(line) as { id?: unknown; method?: unknown };
        if (typeof msg.id === "number" && typeof msg.method === "string") {
          ids.set(msg.method, [...(ids.get(msg.method) ?? []), msg.id]);
        }
      }
    });
  }
  return ids;
}

/** The floor's side of a late reply: an answer written for an id whose request
 * has already settled on fieldd's side. */
function answerLate(mock: MockMgmtServer, id: number, result: unknown): void {
  const line = `${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`;
  for (const socket of mock.sockets) socket.write(line);
}

/** fieldd's own loop stalling: nothing on this thread runs — no timer, no
 * socket read, and not the in-process mock either — until it returns. */
function stallLoop(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

describe("NativeLink wedge evidence (WG-D0)", () => {
  it("a late pong settles nothing: its caller saw one TIMEOUT, and late-reply carries the floor's ts", async () => {
    const { mock, link } = await setup();
    await link.connect();
    const ids = watchRequestIds(mock);
    const lates: NativeLateReply[] = [];
    link.on("late-reply", (late: NativeLateReply) => lates.push(late));
    mock.silentMethods.add("native.lifecycle.ping");

    const outcomes: string[] = [];
    await link.ping(40).then(
      () => outcomes.push("resolved"),
      (error: RpcCallError) => outcomes.push(error.kind),
    );
    expect(outcomes).toEqual(["TIMEOUT"]);
    const pingId = ids.get("native.lifecycle.ping")?.[0];
    if (pingId === undefined) throw new Error("the floor never read the ping");

    await sleep(30);
    const pong = { bootId: "mock-native-boot", ts: 1_760_000_000_123 };
    answerLate(mock, pingId, pong);
    answerLate(mock, pingId, pong); // the same answer again is attributed once
    await sleep(50);

    expect(outcomes, "the late reply resolved and rejected nothing").toEqual(["TIMEOUT"]);
    expect(lates).toHaveLength(1);
    const [late] = lates;
    expect(late).toMatchObject({ method: "native.lifecycle.ping", floorTs: 1_760_000_000_123 });
    expect(late?.lateByMs).toBeGreaterThanOrEqual(25);
    // one clock, one origin: the round trip is the deadline plus the lateness
    expect((late?.roundTripMs ?? 0) - (late?.lateByMs ?? 0)).toBeCloseTo(40, 6);

    // and the link is no worse for it
    mock.silentMethods.delete("native.lifecycle.ping");
    await expect(link.ping(1_000)).resolves.toMatchObject({ bootId: "mock-native-boot" });
  });

  it("the timed-out record is bounded: past the cap the oldest is forgotten first", async () => {
    const { mock, link } = await setup({ timedOutRecordCap: 2 });
    await link.connect();
    const ids = watchRequestIds(mock);
    const lates: NativeLateReply[] = [];
    link.on("late-reply", (late: NativeLateReply) => lates.push(late));
    const methods = ["x.hang.first", "x.hang.second", "x.hang.third"];
    for (const method of methods) mock.silentMethods.add(method);

    // equal deadlines armed in order time out in that order
    const settled = await Promise.all(
      methods.map((method) =>
        link.request(method, {}, { deadlineMs: 20 }).then(
          () => "resolved",
          (error: RpcCallError) => error.kind,
        ),
      ),
    );
    expect(settled).toEqual(["TIMEOUT", "TIMEOUT", "TIMEOUT"]);
    const [first, second, third] = methods.map((method) => ids.get(method)?.[0]);
    if (first === undefined || second === undefined || third === undefined)
      throw new Error("the floor never read all three requests");

    answerLate(mock, first, {}); // forgotten when the third timed out
    answerLate(mock, third, {});
    answerLate(mock, second, {});
    await sleep(50);

    expect(lates.map((late) => late.method)).toEqual(["x.hang.third", "x.hang.second"]);
    expect(
      lates.every((late) => late.floorTs === undefined),
      "only a pong carries the floor's clock",
    ).toBe(true);
  });

  it("deadline-miss says how late fieldd's own timer fired — its loop stalled, not the floor", async () => {
    const { mock, link } = await setup();
    await link.connect();
    const misses: NativeDeadlineMiss[] = [];
    link.on("deadline-miss", (miss: NativeDeadlineMiss) => misses.push(miss));
    mock.silentMethods.add("x.hang");

    const settled = link.request("x.hang", {}, { deadlineMs: 20 }).then(
      () => "resolved",
      (error: RpcCallError) => error.kind,
    );
    stallLoop(150); // the deadline passes while this thread cannot run its timer
    await expect(settled).resolves.toBe("TIMEOUT");

    expect(misses).toHaveLength(1);
    expect(misses[0]).toMatchObject({ method: "x.hang", deadlineMs: 20 });
    expect(misses[0]?.firedLateMs).toBeGreaterThanOrEqual(100);
  });
});

/** Polls `cond` until it holds, or fails the row after `ms`. */
async function waitFor(cond: () => boolean, ms = 3_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error("waitFor: the condition never held");
    await sleep(10);
  }
}

const TICK: NativeTickParams = { bootId: "mock-native-boot", ts: 1_792_376_701_000, seq: 7 };

// WG-D6 and WG-E4 (draft/thinking-floor-wedge.md §4, §5.3): what the link
// hands the supervisor's ladder — every request's deadline, the floor's pid and
// tick, a "reply" for every response — and the redial, whose replaced
// connection stays a witness while the new hello goes unanswered.
describe("NativeLink — the ladder's witnesses and its redial (WG-D6, WG-E4)", () => {
  it("every request but the heartbeat and the hello carries deadlineAt: when fieldd gives up on it, in unix ms", async () => {
    const { mock, link } = await setup();
    await link.connect();
    const before = Date.now();
    await link.request("x.normal", {}, { deadlineMs: 4_321 });
    await link.subscribe("x.y.subscribe", {}, () => {});
    await link.ping(1_000);
    const after = Date.now();

    const sent = (method: string) => mock.requestLog.find((r) => r.method === method);
    const hello = sent("native.lifecycle.hello");
    expect(hello, "the hello keeps its own dial deadline").not.toHaveProperty("deadlineAt");
    const ping = sent("native.lifecycle.ping");
    expect(ping, "a late pong is evidence").not.toHaveProperty("deadlineAt");
    const normal = sent("x.normal")?.deadlineAt as number;
    expect(normal).toBeGreaterThanOrEqual(before + 4_321);
    expect(normal).toBeLessThanOrEqual(after + 4_321);
    // a subscription rides the default deadline like any request
    const subscribed = sent("x.y.subscribe")?.deadlineAt as number;
    expect(subscribed).toBeGreaterThanOrEqual(before + NATIVE_SUPERVISION.REQUEST_DEADLINE_MS);
    expect(subscribed).toBeLessThanOrEqual(after + NATIVE_SUPERVISION.REQUEST_DEADLINE_MS);
  });

  it("a TIMEOUT says how late fieldd's own timer fired, so the supervisor can discount its own stall (WG-E1)", async () => {
    const { mock, link } = await setup();
    await link.connect();
    mock.silentMethods.add("x.hang");
    const error = await link.request("x.hang", {}, { deadlineMs: 20 }).then(
      () => undefined,
      (e: RpcCallError) => e,
    );
    expect(error?.kind).toBe("TIMEOUT");
    expect(error?.details).toMatchObject({ method: "x.hang", deadlineMs: 20 });
    expect(typeof (error?.details as { firedLateMs?: unknown } | undefined)?.firedLateMs).toBe(
      "number",
    );
  });

  it("the hello ack's pid is the floor's own, for as long as a paired connection is open", async () => {
    const { mock, link } = await setup();
    mock.helloPid = 25_821;
    await link.connect();
    expect(link.floorPid).toBe(25_821);

    // a floor predating WG-D6 states none, and the next pairing says so
    mock.helloPid = null;
    mock.killClients();
    await sleep(50);
    expect(link.floorPid, "no paired connection, no floor to name").toBeUndefined();
    expect(link.lastFloorPid, "the floor it was paired with").toBe(25_821);
    await waitFor(() => link.connected);
    expect(link.floorPid).toBeUndefined();
    expect(link.lastFloorPid, "the last one paired stated none").toBeUndefined();
  });

  it("a tick is the floor's news, never a reply: emitted with its numbers, settling nothing", async () => {
    const { mock, link } = await setup();
    await link.connect();
    await sleep(50); // the routes arm's reply lands before the count starts
    const ticks: NativeTickParams[] = [];
    let replies = 0;
    link.on("tick", (tick: NativeTickParams) => ticks.push(tick));
    link.on("reply", () => {
      replies += 1;
    });

    mock.pushTick(TICK);
    // a malformed tick is a floor that did not say (tolerant reader)
    const malformed = { jsonrpc: "2.0", method: "native.lifecycle.tick", params: { seq: "x" } };
    for (const sock of mock.paired) sock.write(`${JSON.stringify(malformed)}\n`);
    await sleep(50);

    expect(ticks).toEqual([TICK]);
    expect(replies, "a tick restarts no clock").toBe(0);
  });

  it("every response is a reply — on time, refused, and late", async () => {
    const { mock, link } = await setup();
    await link.connect();
    await sleep(50);
    let replies = 0;
    link.on("reply", () => {
      replies += 1;
    });

    await link.ping(1_000);
    mock.rejectedSubscriptions.add("x.no.subscribe");
    await link.subscribe("x.no.subscribe", {}, () => {}).catch(() => undefined);
    const ids = watchRequestIds(mock);
    mock.silentMethods.add("x.hang");
    await link.request("x.hang", {}, { deadlineMs: 20 }).catch(() => undefined);
    const hangId = ids.get("x.hang")?.[0];
    if (hangId === undefined) throw new Error("the floor never read the request");
    expect(replies, "a request that timed out has had no reply").toBe(2);

    answerLate(mock, hangId, {});
    await sleep(50);
    expect(replies).toBe(3);
  });

  it("redial fails the calls in flight UNAVAILABLE and dials again at once, with no backoff", async () => {
    const { mock, link } = await setup();
    await link.connect();
    let reconnecting = 0;
    link.on("reconnecting", () => {
      reconnecting += 1;
    });
    mock.silentMethods.add("x.hang");
    const hung = link.request("x.hang", {}).then(
      () => undefined,
      (e: RpcCallError) => e,
    );
    await sleep(20);

    link.redial();
    expect(link.connected, "the paired connection is dropped at once").toBe(false);
    expect(await hung).toMatchObject({
      kind: "UNAVAILABLE",
      retryable: true,
      message: "the management link was redialled",
    });
    await waitFor(() => link.connected);
    expect(mock.connections).toBe(2);
    expect(reconnecting, "a redial that pairs never takes the backoff path").toBe(0);
  });

  it("a redial whose hello never answers keeps the replaced connection reading: its ticks, its late replies and its floor's pid", async () => {
    const { mock, link } = await setup({ helloTimeoutMs: 300 });
    mock.helloPid = 4_242;
    await link.connect();
    const ids = watchRequestIds(mock);
    mock.silentMethods.add("x.hang");
    void link.request("x.hang", {}).catch(() => undefined);
    await sleep(20);
    const [replaced] = [...mock.sockets];
    if (replaced === undefined) throw new Error("no paired connection");
    const ticks: NativeTickParams[] = [];
    let replies = 0;
    link.on("tick", (tick: NativeTickParams) => ticks.push(tick));
    link.on("reply", () => {
      replies += 1;
    });

    // the wedge sits where a fresh reader meets it too: the new hello goes unanswered
    mock.silentMethods.add("native.lifecycle.hello");
    link.redial();
    await waitFor(() => mock.connections >= 2);
    expect(link.connected).toBe(false);
    expect(link.floorPid, "the replaced connection is still the floor's paired client").toBe(4_242);

    mock.pushTick(TICK); // the floor ticks to its paired client: the replaced one
    const hangId = ids.get("x.hang")?.[0];
    if (hangId === undefined) throw new Error("the floor never read the request");
    replaced.write(`${JSON.stringify({ jsonrpc: "2.0", id: hangId, result: {} })}\n`);
    await sleep(50);
    expect(ticks).toEqual([TICK]);
    expect(replies, "the old reader moved: a reply like any other").toBe(1);

    // the new hello times out and the link redials on its backoff; the witness stays
    await sleep(900);
    mock.pushTick({ ...TICK, seq: 8 });
    await sleep(50);
    expect(ticks.map((tick) => tick.seq)).toEqual([7, 8]);
    expect(link.superseded).toBe(false);
  });

  it("the floor superseding the replaced connection is the redial landing, never a takeover", async () => {
    const { mock, link } = await setup();
    mock.supersedeOnHello = true;
    await link.connect();
    let superseded = 0;
    link.on("superseded", () => {
      superseded += 1;
    });

    link.redial();
    await waitFor(() => link.connected && mock.connections === 2);
    await sleep(50);
    expect(link.superseded).toBe(false);
    expect(superseded).toBe(0);
    expect(link.connected).toBe(true);
    expect(mock.sockets.size, "the replaced connection is gone").toBe(1);
  });
});

// WIN-10 — the pairing MAC proves the CLIENT to the server. Until now nothing
// proved the SERVER to the client, and on unix nothing had to: the socket lived
// inside a 0700 run directory, so only the owner could have created the thing
// answering. The Windows pipe namespace is flat and machine-wide (WIN-D1) and
// the scope is a hash of a guessable data root — another local account can
// publish our name first, and fieldd's connect-probe reads that squatter as a
// live native, so no real one is even spawned. These rows are the wall.
describe("WIN-10 — the native plane must prove itself", () => {
  it("pairs when the answer carries a valid proof", async () => {
    const { link, mock } = await setup();
    await link.connect();
    expect(link.connected).toBe(true);
    expect(mock.connections).toBe(1);
  });

  it("REFUSES an ack with no proof — the downgrade an attacker would just ask for", async () => {
    const { link, mock } = await setup();
    // exactly what a squatter (or a field-native predating WIN-10) answers
    mock.proveServerIdentity = false;
    await expect(link.connect()).rejects.toThrow(/did not prove possession/);
    expect(link.connected).toBe(false);
  });

  it("REFUSES a forged proof from something holding the endpoint but not the secret", async () => {
    const { link, mock } = await setup();
    mock.forgedServerMac = "00".repeat(32);
    await expect(link.connect()).rejects.toThrow(/invalid pairing proof/);
    expect(link.connected).toBe(false);
  });

  it("REFUSES a proof computed with the wrong secret", async () => {
    const { link, mock } = await setup();
    // The squatter's real position: it can answer, and it can compute a MAC —
    // over a secret it does not have. Shape is right, key is wrong.
    mock.pairingSecretHex = "cd".repeat(32);
    await expect(link.connect()).rejects.toThrow(/invalid pairing proof/);
    expect(link.connected).toBe(false);
  });

  it("does not hang forever on an endpoint that accepts and then says nothing", async () => {
    // Silence would otherwise beat a wrong answer: the proof check never runs,
    // connect()'s budget is only re-checked BETWEEN dials, and no request
    // carried a deadline — so a stalling squatter hung a standalone boot.
    const dir = mkdtempSync(join(tmpdir(), "vf-mute-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const pairingFile = join(dir, "pairing");
    writeFileSync(pairingFile, "ab".repeat(32));
    const endpoint = mockEndpoint(dir);
    // accepts every connection, answers nothing, ever
    const mute = createServer(() => {});
    await new Promise<void>((resolve) => mute.listen(endpoint, resolve));
    cleanup.push(() => {
      mute.close();
    });

    const link = new NativeLink({
      socketPath: endpoint,
      pairingFile,
      bootId: "test-boot",
      reconnect: false,
      helloTimeoutMs: 300,
    });
    cleanup.push(() => link.close());
    await expect(link.connect()).rejects.toThrow(/never answered the hello/);
    expect(link.connected).toBe(false);
  }, 15_000);

  it("never adopts terminal endpoints from an unproven answer (the escalation)", async () => {
    // The concrete prize: the mgmt ack carries the terminal control/frame
    // endpoints AND the floor's auth token. An unproven ack naming its own
    // endpoints would have fieldd dialling the attacker with its own token.
    const { link, mock } = await setup();
    mock.helloTerminal = {
      controlSocket: "\\.pipeattacker-control",
      frameSocket: "\\.pipeattacker-frame",
      authToken: "attacker-token",
    };
    mock.proveServerIdentity = false;
    await expect(link.connect()).rejects.toThrow(/did not prove possession/);
    expect(link.terminalEndpoints).toBeUndefined();
  });
});

// WG-D4 (draft/thinking-floor-wedge.md §11): while the supervisor holds the
// floor unresponsive, a product door's call is refused at once — never sent,
// never left to wait out its deadline — and the supervision's own verbs pass.
describe("NativeLink — the doors while the floor is held unresponsive (WG-D4)", () => {
  const HELD: NativeUnavailableDetails = {
    service: "native",
    state: "unresponsive",
    since: 1_792_376_632_000,
    detail: "the control path stopped answering (process alive)",
  };

  it("a door's request or subscription is refused UNAVAILABLE {native, unresponsive} at once and never sent", async () => {
    const { mock, link } = await setup();
    await link.connect();
    await sleep(50); // the routes arm's request lands before the count starts
    let held: NativeUnavailableDetails | undefined = HELD;
    link.setDoorGate(() => held);
    const before = mock.requestLog.length;

    const refused = await link.request("native.mesh.serve.list", {}).then(
      () => undefined,
      (e: RpcCallError) => e,
    );
    expect(refused).toMatchObject({ kind: "UNAVAILABLE", retryable: true, details: HELD });
    expect(isNativeUnresponsive(refused)).toBe(true);
    // the wire shape is the contract's, as error-data.native-unresponsive.json pins it
    const wire = ErrorData.parse({
      kind: refused?.kind,
      retryable: refused?.retryable,
      details: refused?.details,
    });
    expect(NativeUnavailableDetails.parse(wire.details)).toEqual(HELD);
    const fixture = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../../contracts/fixtures/error-data.native-unresponsive.json"),
        "utf8",
      ),
    ) as { details: Record<string, unknown> };
    expect(Object.keys(wire.details as object).sort()).toEqual(Object.keys(fixture.details).sort());

    const subscribed = await link
      .subscribe("native.mesh.peers.subscribe", {}, () => {})
      .then(
        () => undefined,
        (e: RpcCallError) => e,
      );
    expect(subscribed).toMatchObject({ kind: "UNAVAILABLE", details: { service: "native" } });

    // the supervision's own verbs pass: the heartbeat, an update's stop
    await expect(link.ping(1_000)).resolves.toMatchObject({ bootId: "mock-native-boot" });
    await link.request("native.lifecycle.prepareRestart", { reason: "update" });
    expect(mock.requestLog.slice(before).map((r) => r.method)).toEqual([
      "native.lifecycle.ping",
      "native.lifecycle.prepareRestart",
    ]);

    // the floor answers again: the doors pass
    held = undefined;
    await expect(link.request("native.mesh.serve.list", {})).resolves.toBeDefined();
  });

  it("with no gate set every door waits out its own deadline, as an embedded link does", async () => {
    const { mock, link } = await setup();
    await link.connect();
    link.setDoorGate(null);
    await expect(link.request("x.normal", {})).resolves.toEqual({});
    expect(mock.requestLog.some((r) => r.method === "x.normal")).toBe(true);
  });
});
