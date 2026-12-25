// DS-2 (2026-09-30) — the facts ground, witnessed between TWO REAL daemons
// over loopback (the PeerLink e2e's harness, with one difference that removes
// its recorded divergence: each mock pins its OWN mesh identity, "dev-a" and
// "dev-b", so a window on A can route `{device: "dev-b"}` and B serves it as
// itself). The sidecar sim plays B's sidecar: it forwards A's dial to B's
// loopback door with the route secret and injects A's WhoIs login AND node id,
// which B correlates to "dev-a" through its own roster.
//
// The witnesses (thinking-desktop-sync-plane.md §11, DS-2): a forwarded act is
// audited with BOTH names (the calling node and the window behind it); a
// forward cut mid-flight reads "outcome unknown" and its retry applies once; a
// window carrying the envelope is refused; the locality wall still refuses
// guests and still keeps a `local` method on its device.
//
// IOS-12d (Q6; PC-L2): a needs-you answer forwarded to the item's desktop is
// answered there once, for every window and device: B's own subscriber drops
// it, A's merged list no longer lists it, and only B audits the answer.
//
// SA-4 (2026-12-24; PC-L2): a pin asked on A for a spark that B keeps is made on
// B: every window that follows B's sparks hears it, B's own and A's over the
// link; A's merged list has it; and only B audits it.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CATALOG,
  CONTRACTS_VERSION,
  ComposeSparksListResult,
  ComposeSparksPinResult,
  LAYOUT,
  NEEDS_RECORD_FORMAT,
  NeedsAnswerResult,
  NeedsListResult,
  type NeedsRecord,
  SOCKETS,
} from "@vibefield/contracts";
import type { AuditRecordV1 } from "@vibefield/contracts/diagnostics";
import type { WsCtor } from "@vibefield/fieldd-client";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { verifyAuditSegment } from "../src/audit-service";
import { bootstrap, type FielddDaemon } from "../src/index";
import { profileHomes } from "../src/store-homes";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { NeedsStore } from "../src/tool-plane/rooms/you/store";
import { SparkStore } from "../src/tool-plane/sparks";
import { productPathSecret, writeLinkFixture } from "./link-fixture";
import { nativeEndpoint } from "./native-harness";
import { desktopSlice } from "./peer-roster";
import { helloAs, until, WsRpc } from "./ws-rpc";

const LOGIN = "me@jamesyong42.com";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

async function startMock(dataDir: string, deviceId: string): Promise<MockMgmtServer> {
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  mock.meshDeviceId = deviceId; // this daemon's OWN mesh identity (D30)
  await mock.start();
  cleanup.push(() => mock.stop());
  return mock;
}

function makeDataDir(): string {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-ds2-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  writeLinkFixture(dataDir, LOGIN); // one person's two desktops (D35)
  return dataDir;
}

/** B's sidecar, simulated: A's dial to B's derived coordinate lands on B's
 * loopback door with the route secret, carrying A's login and A's NODE id. The
 * sockets are kept so a test can cut one mid-flight. */
function sidecar(loopback: () => string): { ctor: WsCtor; sockets: WebSocket[] } {
  const sockets: WebSocket[] = [];
  class SidecarSim extends WebSocket {
    constructor(url: string) {
      const target = url.includes("device-b.tailnet.ts.net") ? loopback() : "ws://127.0.0.1:1/";
      super(url.includes(".ts.net") ? target : url, {
        headers: { "Tailscale-User-Login": LOGIN, "Tailscale-Node-Id": "node-a" },
      });
      sockets.push(this);
    }
  }
  return { ctor: SidecarSim, sockets };
}

async function openRpc(url: string, headers?: Record<string, string>): Promise<WsRpc> {
  const ws = new WebSocket(url, headers !== undefined ? { headers } : {});
  cleanup.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  return new WsRpc(ws);
}

interface Pair {
  A: FielddDaemon;
  B: FielddDaemon;
  sockets: WebSocket[];
  bDoor: string;
  /** B's interrupts, as its runtime saw them; `hold` parks the next ones */
  interrupts: () => number;
  hold: () => () => void;
}

const VELA = "sp-vela00000000";
const QUESTION = "ny-0000000000c0ffee";

/** IOS-12d — B's user root with Vela's record and her question kept, signed, before B boots (needs-doors' seed). */
function seedVelaAsks(dataDir: string): void {
  new SparkStore({
    home: profileHomes(dataDir).sparks,
    keyPath: join(dataDir, ...LAYOUT.SPARKS_KEY_FILE),
  }).write({
    format: 1,
    id: VELA,
    name: "Vela",
    face: { seed: 7 },
    agent: AGENT_CATALOG[0]!.id,
    profiles: ["native"],
    thinksUnder: "native",
    folder: join(dataDir, "sparks", "vela"),
    createdAt: "2026-10-31T15:00:00.000Z",
    updatedAt: "2026-10-31T15:00:00.000Z",
  });
  const question: NeedsRecord = {
    format: NEEDS_RECORD_FORMAT,
    item: {
      id: QUESTION,
      kind: "question",
      state: "open",
      from: { name: "Vela", session: "run-vela", spark: VELA },
      spark: VELA,
      asked: "2026-10-31T16:00:00.000Z",
      words: "Push the fix to main now, or hold it for the review?",
      choices: ["Push", "Hold", "Not now"],
    },
  };
  new NeedsStore({
    dir: join(dataDir, ...LAYOUT.NEEDS_DIR),
    keyPath: join(dataDir, ...LAYOUT.NEEDS_KEY_FILE),
  }).write(question);
}

/** `seedB`: what B's user root keeps before it boots. */
async function bootPair(seedB?: (dataDir: string) => void): Promise<Pair> {
  const dirB = makeDataDir();
  seedB?.(dirB);
  const mockB = await startMock(dirB, "dev-b");
  // B's roster lists A, so B can correlate the node id A's sidecar names
  mockB.meshPeers = [
    {
      id: "node-a",
      deviceId: "dev-a",
      name: "device-a",
      online: true,
      whois: { login: LOGIN, deviceName: "device-a.tailnet.ts.net" },
    },
  ];
  // D1 (2026-10-01) — …and A's slice says it is a desktop (`docHost`): the
  // node id alone no longer mints the peer kind
  mockB.storeSlices = new Map<string, unknown>([["dev-a", desktopSlice("dev-a", "device-a")]]);
  const B = await bootstrap({ dataDir: dirB, controlPort: 0, dataPort: 0 });
  cleanup.push(() => B.stop());
  await until(
    () => B.health().mesh.serves.some((s) => s.name === "product" && s.url !== undefined),
    8000,
  );
  const bDoor = `ws://127.0.0.1:${B.controlPort}/t/${productPathSecret(mockB)}`;

  const { ctor, sockets } = sidecar(() => bDoor);
  const dirA = makeDataDir();
  const mockA = await startMock(dirA, "dev-a");
  mockA.meshPeers = [
    {
      id: "node-b",
      deviceId: "dev-b",
      name: "device-b",
      online: true,
      whois: { login: LOGIN, deviceName: "device-b.tailnet.ts.net" },
    },
  ];
  const A = await bootstrap({ dataDir: dirA, controlPort: 0, dataPort: 0, peerWebSocket: ctor });
  cleanup.push(() => A.stop());

  await until(() => A.devices.currentDeviceId() === "dev-a", 8000);
  await until(() => B.devices.currentDeviceId() === "dev-b", 8000);
  await until(() => A.devices.get("dev-b") !== undefined, 8000);
  await until(() => B.devices.deviceIdByNodeId("node-a") === "dev-a", 8000);
  await until(() => B.devices.isDocHost("dev-a"), 8000);

  // B's runtime, scripted: count the interrupts that really ran; park them on
  // demand so a test can cut the forward while one is in flight
  let count = 0;
  let gate: Promise<void> | null = null;
  (B.agents as unknown as { interrupt: (p: unknown) => Promise<unknown> }).interrupt = async () => {
    count += 1;
    if (gate !== null) await gate;
    return { accepted: true };
  };
  return {
    A,
    B,
    sockets,
    bDoor,
    interrupts: () => count,
    hold: () => {
      let release: () => void = () => {};
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        gate = null;
        release();
      };
    },
  };
}

async function auditRecords(daemon: FielddDaemon): Promise<AuditRecordV1[]> {
  const out: AuditRecordV1[] = [];
  for (const name of readdirSync(daemon.audit.root)
    .filter((n) => n.endsWith(".jsonl"))
    .sort()) {
    const verified = await verifyAuditSegment(join(daemon.audit.root, name));
    out.push(...verified.records);
  }
  return out;
}

async function windowOn(daemon: FielddDaemon): Promise<WsRpc> {
  const rpc = await openRpc(`ws://127.0.0.1:${daemon.controlPort}`);
  await helloAs(rpc, daemon.shellToken, "shell-main");
  return rpc;
}

/** IOS-12d — a renderer window on `daemon` holding `sparks.use`, minted by its shell as the Mac's window is. */
async function sparkWindowOn(daemon: FielddDaemon, suffix: string): Promise<WsRpc> {
  const shell = await windowOn(daemon);
  const minted = (await shell.call("system.mintWindowToken", {
    scopes: ["sparks.use"],
    label: `window-${suffix}`,
    rendererParticipant: {
      participantId: `renderer:desktop-test:window-${suffix}`,
      incarnation: `renderer:desktop-test:window-${suffix}:document-1`,
    },
  })) as { token: string };
  const rpc = await openRpc(`ws://127.0.0.1:${daemon.controlPort}`);
  await helloAs(rpc, minted.token, "renderer");
  return rpc;
}

describe("DS-2 — forwarding between two real daemons", () => {
  it("a forwarded act is authorized as the peer daemon and audited with BOTH names: the calling node and the window behind it", async () => {
    const { A, B, interrupts } = await bootPair();
    const win = await windowOn(A);
    const answer = await win.call("agent.interrupt", { device: "dev-b", runtimeRunId: "run-1" });
    expect(answer).toEqual({ accepted: true });
    expect(interrupts()).toBe(1); // it ran on B, the run's owner

    const attempts = (await auditRecords(B)).filter(
      (r) => r.action === "agent.session.interrupt" && r.phase === "attempt",
    );
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.actor).toMatchObject({
      // authorized as: the peer daemon, its id transport-derived from the node
      kind: "peer-fieldd",
      id: "dev-a",
      nodeId: "node-a",
      // recorded as: the window on A it acted for
      onBehalfOf: {
        clientKind: "shell-main",
        deviceId: "dev-a",
        windowId: expect.stringMatching(/^conn_/),
      },
    });
    expect(attempts[0]?.transportProvenance).toBe("ws-tailnet");
    // A forwarded; it did not act, so it wrote no interrupt of its own
    expect(
      (await auditRecords(A)).filter((r) => r.action === "agent.session.interrupt"),
    ).toHaveLength(0);
  }, 40_000);

  it("a forward cut mid-flight reads outcome-unknown, and its retry with the same key applies once", async () => {
    const { A, sockets, interrupts, hold } = await bootPair();
    const win = await windowOn(A);
    const release = hold();
    const pending = win.callErr("agent.interrupt", { device: "dev-b", runtimeRunId: "run-1" });
    await until(() => interrupts() === 1, 8000); // it reached B and is running
    for (const socket of sockets) socket.terminate(); // the link is cut mid-flight

    const lost = await pending;
    expect(lost.data?.kind).toBe("UNAVAILABLE");
    const details = lost.data?.details as { state: string; device: string; idempotencyKey: string };
    expect(details).toMatchObject({ device: "dev-b", state: "outcome-unknown" });
    const key = details.idempotencyKey;
    expect(key).toMatch(/^fk_/);
    // never success, never a plain failure: the receipt door says so
    expect(await win.call("forward.receipt", { idempotencyKey: key })).toMatchObject({
      idempotencyKey: key,
      method: "agent.interrupt",
      device: "dev-b",
      state: "outcome-unknown",
    });

    release(); // B finishes the act the cut hid from A
    await new Promise((resolve) => setTimeout(resolve, 100));

    // the retry is the same call carrying the same key: B answers it from its
    // receipt, so the interrupt that already ran is not run again
    const retried = await win.call("agent.interrupt", {
      device: "dev-b",
      runtimeRunId: "run-1",
      forward: { idempotencyKey: key },
    });
    expect(retried).toEqual({ accepted: true });
    expect(interrupts()).toBe(1);
    expect(await win.call("forward.receipt", { idempotencyKey: key })).toMatchObject({
      state: "applied",
    });

    // a NEW act is a new key and runs again
    await win.call("agent.interrupt", { device: "dev-b", runtimeRunId: "run-1" });
    expect(interrupts()).toBe(2);
  }, 40_000);

  it("a window carrying who it is for is refused on both desktops; nothing runs", async () => {
    const { A, B, interrupts } = await bootPair();
    const behalf = { clientKind: "renderer", deviceId: "dev-z", windowId: "forged" };
    const onA = await windowOn(A);
    const routed = await onA.callErr("agent.interrupt", {
      device: "dev-b",
      runtimeRunId: "run-1",
      forward: { onBehalfOf: behalf },
    });
    expect(routed.data?.kind).toBe("PRECONDITION_FAILED");
    expect(routed.data?.details).toMatchObject({ reason: "forwarding envelope from a non-peer" });
    const onB = await windowOn(B);
    const direct = await onB.callErr("agent.interrupt", {
      runtimeRunId: "run-1",
      forward: { onBehalfOf: behalf, idempotencyKey: "fk_forged_key_01" },
    });
    expect(direct.data?.kind).toBe("PRECONDITION_FAILED");
    expect(interrupts()).toBe(0);
  }, 40_000);

  it("the wall still refuses guests everywhere, and a `local` method still stays on its device", async () => {
    const { A, bDoor, interrupts } = await bootPair();
    // a tailnet stranger on B's door: a guest, refused every reclassified door
    const guest = await openRpc(bDoor, { "Tailscale-User-Login": "stranger@example.com" });
    await guest.call("system.hello", {
      contractsVersion: CONTRACTS_VERSION,
      minCompatible: CONTRACTS_VERSION,
      clientKind: "ios",
    });
    for (const [method, params] of [
      ["agent.interrupt", { runtimeRunId: "run-1" }],
      ["agent.spawn", { provider: "scripted" }],
      ["agent.list", {}],
      ["index.status", {}],
      ["index.search", { q: "x" }],
    ] as const) {
      const refused = await guest.callErr(method, params);
      expect(refused.data?.kind, method).toBe("FORBIDDEN_SCOPE");
      expect(refused.message, method).toBe("guest access: method not available");
    }
    expect(interrupts()).toBe(0);

    // a LOCAL method refuses a foreign device before the forwarder…
    const win = await windowOn(A);
    const routed = await win.callErr("agents.profiles.list", { device: "dev-b" });
    expect(routed.data?.kind).toBe("PRECONDITION_FAILED");
    expect(routed.data?.details).toMatchObject({ locality: "local" });
    // …and a peer daemon calling one is refused at the owner
    await expect(A.peers.request("dev-b", "agents.profiles.list", {})).rejects.toMatchObject({
      kind: "FORBIDDEN_SCOPE",
      details: { locality: "local" },
    });
  }, 40_000);

  it("IOS-12d — a needs-you answer forwarded to its item's desktop is answered there once: B's own window drops it, A's merged list no longer lists it, and only B audits it", async () => {
    const { A, B } = await bootPair(seedVelaAsks);
    const onA = await sparkWindowOn(A, "a");
    const onB = await sparkWindowOn(B, "b");
    // B's own window holds B's queue, whole
    const sub = (await onB.call("needs.subscribe", {})) as { subId: string; snapshot: unknown };
    expect(NeedsListResult.parse(sub.snapshot).items.map((item) => item.id)).toEqual([QUESTION]);
    // A's merge lists B's question, naming the desktop that holds it
    const merged = NeedsListResult.parse(await onA.call("needs.list", { scope: "mesh" }));
    expect(merged.items.map((item) => [item.id, item.device])).toEqual([[QUESTION, "dev-b"]]);

    // answered on A, made on B
    const answered = NeedsAnswerResult.parse(
      await onA.call("needs.answer", { item: QUESTION, choice: 0, device: "dev-b" }),
    );
    expect(answered.item).toMatchObject({ id: QUESTION, state: "answered" });
    expect(answered.item.answer).toMatchObject({ choice: 0, outcome: "done" });

    // B's window drops it, and A's merge no longer lists it
    await until(() =>
      onB.notifications.some(
        (n) =>
          n.method === "needs.delta" &&
          n.params.subId === sub.subId &&
          NeedsListResult.parse(n.params.payload).items.length === 0,
      ),
    );
    const after = NeedsListResult.parse(await onA.call("needs.list", { scope: "mesh" }));
    expect(after.items).toEqual([]);

    // audited once, on B, as the peer daemon carrying A's window
    const attempts = (await auditRecords(B)).filter(
      (r) => r.action === "needs.answer" && r.phase === "attempt",
    );
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.actor).toMatchObject({
      kind: "peer-fieldd",
      id: "dev-a",
      onBehalfOf: { clientKind: "renderer", deviceId: "dev-a" },
    });
    expect((await auditRecords(A)).filter((r) => r.action === "needs.answer")).toHaveLength(0);
  }, 40_000);

  it("SA-4 — a pin asked on A for a spark B keeps is made on B: B's own window hears it, and A's that follows B's sparks; A's merged list has it, and only B audits it", async () => {
    const { A, B } = await bootPair(seedVelaAsks);
    const onA = await sparkWindowOn(A, "a");
    const onB = await sparkWindowOn(B, "b");
    // B's sparks as they change, on B's window and, over the link, on A's
    const follow = async (window: WsRpc, params: { device?: string }) => {
      const sub = (await window.call("compose.sparks.subscribe", params)) as {
        subId: string;
        snapshot: unknown;
      };
      expect(ComposeSparksListResult.parse(sub.snapshot).sparks).toEqual([
        expect.objectContaining({ id: VELA, device: "dev-b" }),
      ]);
      return () =>
        window.notifications
          .filter((n) => n.method === "compose.sparks.delta" && n.params.subId === sub.subId)
          .map((n) => ComposeSparksListResult.parse(n.params.payload).sparks);
    };
    const heard = [await follow(onB, {}), await follow(onA, { device: "dev-b" })];

    // asked on A, made on B
    const { spark } = ComposeSparksPinResult.parse(
      await onA.call("compose.sparks.pin", { spark: VELA, pinned: true, device: "dev-b" }),
    );
    expect(spark).toMatchObject({ id: VELA, device: "dev-b", pinnedAt: expect.any(String) });
    for (const frames of heard) await until(() => frames().length > 0);
    for (const frames of heard) expect(frames()).toEqual([[spark]]);
    const merged = ComposeSparksListResult.parse(
      await onA.call("compose.sparks.list", { scope: "mesh" }),
    );
    expect(merged.sparks).toEqual([spark]);

    // audited once, on B, as the peer daemon carrying A's window
    const attempts = (await auditRecords(B)).filter(
      (r) => r.action === "compose.spark.pin" && r.phase === "attempt",
    );
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.actor).toMatchObject({
      kind: "peer-fieldd",
      id: "dev-a",
      onBehalfOf: { clientKind: "renderer", deviceId: "dev-a" },
    });
    expect((await auditRecords(A)).filter((r) => r.action === "compose.spark.pin")).toHaveLength(0);
  }, 40_000);
});
