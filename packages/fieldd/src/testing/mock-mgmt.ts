// Scripted mgmt-channel mock (exported at @vibefield/fieldd/testing): lets
// fieldd's own concurrency regressions AND fieldd-client integration tests run
// the full product spine without a cargo build. Speaks just enough of the mgmt
// protocol: hello, *.subscribe → {subId, snapshot}, everything else → {}.
import { readFileSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import {
  CUSTODY,
  DRIVE_LIMITS,
  ErrorData,
  isPipeEndpoint,
  LOG_STREAMS,
  MESH_FILE_TRANSFER,
  NativeFileTransferPullParams,
  NativeFileTransferRootsParams,
  NativeMarksSetParams,
  NativeTerminalStartedForSetParams,
  RPC_ERROR_CODES,
  SOCKETS,
  STORES,
} from "@vibefield/contracts";
import { ensureNativeSocketDir, nativeEndpoint } from "../boot-env";
import { ackMacMatches, computeAckMac, computePairingMac } from "../pairing";

/** Item 345's stand-in half: the endpoint a floor binds under `dataRoot`, after the
 * socket alias's keeper ran, as field-native runs it before each bind (and fieldd
 * before each dial). A root over the sun_path line binds through
 * `<parent>/vf-<uid>/<scope>`: a link into its run dir that only a keeper makes, in
 * a 0700 folder that only a keeper may make. A stand-in that listened there first
 * found no link, and a test that made the folder with a recursive mkdir left it
 * 0755, which every later keeper of that run refused (the CI red of 2026-11-15).
 * A root that fits touches nothing, and win32's pipes have nothing to keep. The
 * run dir stays the caller's to make, as the floor's is: the link may point at a
 * run dir not made yet. The parent is this process's (`SOCKET_ALIAS_PARENT_ENV`). */
export function standInEndpoint(
  dataRoot: string,
  socketFile: string = SOCKETS.MGMT,
  platform: NodeJS.Platform = process.platform,
): string {
  ensureNativeSocketDir(dataRoot, { warn: () => {} }, platform);
  return nativeEndpoint(dataRoot, socketFile, platform);
}

/** DS-1 — a scripted egress floor for `MockMgmtServer.egress`. */
export interface MockEgress {
  proxy: { address: string; username: string; credential: string };
  httpProxy: { address: string; username: string; credential: string };
  routes: Map<string, { id: string; target: string; listen: string }>;
  revision: number;
  /** the floor boot the table belongs to; a respawn is a new one, with the
   * table emptied and the revision back at zero */
  bootId: string;
  nextPort: number;
  /** targets the scripted sidecar refuses as non-peers */
  refuseTargets: Set<string>;
  /** every add asked, in order */
  adds: Array<{ id: string; target: string }>;
  /** every id removed, in order */
  removed: string[];
}

export function mockEgress(overrides: Partial<MockEgress> = {}): MockEgress {
  return {
    proxy: { address: "127.0.0.1:41641", username: "tsnet", credential: "mock-socks-credential" },
    httpProxy: {
      address: "127.0.0.1:41642",
      username: "tsnet",
      credential: "mock-http-credential",
    },
    routes: new Map(),
    revision: 0,
    bootId: "mock-native-boot",
    nextPort: 53_000,
    refuseTargets: new Set(),
    adds: [],
    removed: [],
    ...overrides,
  };
}

/** DR-3b — one pull a scripted file-transfer floor runs: its stream's snapshot row (contracts mgmt.ts
 * `NativeFileTransferRow`). */
export interface MockFileTransferRow {
  transferId: string;
  peer: string;
  root: string;
  digest: string;
  bytes: number;
  total?: number;
}

/** DR-3b — a scripted file-transfer floor for `MockMgmtServer.fileTransfer`: a floor whose truffle pulls by a named
 * root (truffle T-3, adopted at the `=0.7.27` pin; the floor pulls by it from the substrate slice on). A floor
 * before that slice, at either pin, is the `"unsupported"` default. *Corrected 2026-11-08 (EL8-TRUFFLE, truffle
 * 0.7.27): it said "which EL8-TRUFFLE adopts" and "The floor at the `=0.7.24` pin is the … default".* */
export interface MockFileTransfer {
  /** the node was built GATED (`loginAllow` non-empty): a declared root registers. Ungated, each root answers
   * `registered: false` with MESH_FILE_TRANSFER.ROOT_UNGATED, and the floor holds it. */
  gated: boolean;
  /** the set the floor holds: the last `roots` declaration it answered. A `native.mesh.retire` (the unlink) drops it,
   * as C1's nit 8 has the floor drop it at a stop or an unlink. Not modelled: the login the set is bound to, and a
   * stop (this mock has no `native.mesh.stop` arm). */
  roots: string[];
  /** every `roots` declaration the floor answered, in order */
  declared: string[][];
  /** the pulls running now, by transferId: what `subscribe` and `pushFileTransferSnapshot` list. A test ends one with
   * `pushFileTransferDelta` (completed or failed), deletes it to model an end the stream lost, or ends them all with
   * `endFileTransfers()` (a teardown, as a retire does). */
  running: Map<string, MockFileTransferRow>;
  /** every `pull` that passed the node gate and the capture check, its params as asked, in order: the ones refused
   * after that (params, CONFLICT, RESOURCE_EXHAUSTED) included */
  pulls: Array<Record<string, unknown>>;
  /** ONE-SHOT: the next pull the floor runs is answered behind a `.snapshot` of the table as it was before that pull
   * began, both in ONE write, one chunk, as `deltaInSameChunk` writes its race. A floor may write them in that order
   * (the snapshot write order, W3-16, VF-PM 2026-11-06, forbids only a snapshot written after the answer that omits
   * the pull while it runs). Cleared once written. */
  snapshotBeforeAnswer: boolean;
  /** ONE-SHOT: the next pull the floor runs is answered, then ends with no delta (its row deleted, as an end the
   * stream lost), then the `.snapshot` that loss is owed follows, all in ONE write, one chunk: the pull's end reaches
   * fieldd only in a snapshot read with its answer, which holds the pull until a re-subscribe's snapshot (pulls.ts
   * `#hold`, race#0 (b), VF-PM 2026-11-06). Cleared once written. */
  snapshotAfterAnswer: boolean;
  /** While set, the floor runs each pull (its row in; every refusal before it answered as ever) but holds its answer;
   * `MockMgmtServer.releaseFileTransferAnswers()` writes every held answer, then the `.snapshot` of the table as it
   * is then, in ONE write, one chunk: a reader that fell behind reads them together. It takes precedence over the
   * two one-shots above: a pull whose answer it holds leaves `snapshotBeforeAnswer`/`snapshotAfterAnswer` armed for
   * the next pull. */
  holdAnswers: boolean;
  /** ONE-SHOT: the next `subscribe` is RUN (it replaces the connection's stream, W3-20, VF-PM 2026-11-06) and its
   * answer is never written, as a floor that ran it past fieldd's deadline: fieldd reads its own TIMEOUT, and a late
   * answer would settle nothing (native-link.ts `noteLateReply`). Cleared once run. */
  subscribeUnanswered: boolean;
  /** The next this many `subscribe`s are refused RESOURCE_EXHAUSTED, as the floor answers every `native.mesh.*`
   * request that finds its mesh queue full (field-native `mgmt/mod.rs`'s `mesh_queue_full`): refused before it runs,
   * so the stream the connection holds stands. Counted down as each is refused. */
  refuseSubscribes: number;
  /** ONE-SHOT: the next `subscribe` answered is written as ONE chunk, one read, in the file's two replace orders
   * (mgmt/file_transfer.rs's `Stream::end` and `subscribe`): each `replaced` payload as a delta on the subId this
   * subscribe replaced, then the answer, then each `fresh` payload as a delta on the new subId. A `completed` or
   * `failed` among them ends its row before the answer's snapshot is built, as `pushFileTransferDelta`'s does.
   * Cleared once written. A `replaced` payload on a subscribe that replaced no stream (a connection's first, the
   * replay on a new socket included) has no subId to ride, and NativeLink drops such a line unread, so the mock
   * throws there, naming the misuse, and writes nothing. */
  subscribeChunk: { replaced?: unknown[]; fresh?: unknown[] } | null;
  /** root name → the word a `roots` declaration answers it `registered: false` with on a gated node, as the floor's
   * serve refuses a folder it could not make (services/file_transfer.rs `serve`: `io_word`'s FAILED_IO or
   * FAILED_NO_SPACE); an ungated node answers every root ROOT_UNGATED and never reaches it */
  refuseRoots: Map<string, string>;
  /** every subId the floor answered a `subscribe` with, in order */
  subscribed: string[];
  /** every subId a later `subscribe` on the same connection replaced, in order: the floor stopped its stream, and
   * nothing more is sent on it (W3-20, VF-PM 2026-11-06) */
  replaced: string[];
}

export function mockFileTransfer(overrides: Partial<MockFileTransfer> = {}): MockFileTransfer {
  return {
    gated: true,
    roots: [],
    declared: [],
    running: new Map(),
    pulls: [],
    snapshotBeforeAnswer: false,
    snapshotAfterAnswer: false,
    holdAnswers: false,
    subscribeUnanswered: false,
    refuseSubscribes: 0,
    subscribeChunk: null,
    refuseRoots: new Map(),
    subscribed: [],
    replaced: [],
    ...overrides,
  };
}

/** A file-transfer refusal as its contract golden holds it (`packages/contracts/fixtures/error-data.<name>.json`),
 * parsed through `ErrorData` (EL9): `file-transfer-conflict` (C1's nit 9: CONFLICT, retryable false, no details) and
 * `file-transfer-exhausted` (W3-15, VF-PM 2026-11-06: RESOURCE_EXHAUSTED, retryable true, no details). Read when
 * answered, so the mock's other consumers never read it. */
function fileTransferGolden(name: "file-transfer-conflict" | "file-transfer-exhausted"): ErrorData {
  const fixture = new URL(`../../../contracts/fixtures/error-data.${name}.json`, import.meta.url);
  return ErrorData.parse(JSON.parse(readFileSync(fixture, "utf8")));
}

export class MockMgmtServer {
  server: Server | null = null;
  sockets = new Set<Socket>();
  connections = 0;
  failNextHello = false;
  /** subscription methods in this set answer a persistent RPC error */
  rejectedSubscriptions = new Set<string>();
  /** TC-D2 — methods in this set are read and NEVER answered (a wedged floor:
   * transport up, control path silent). */
  silentMethods = new Set<string>();
  /** the boot id the ping ack carries (a changed value simulates a floor that
   * restarted underneath a surviving socket) */
  pingBootId = "mock-native-boot";
  /** DS-1b — when set, `native.lifecycle.health.subscribe` answers this
   * NativeHealth, so the daemon knows the floor's `bootId` (the generic
   * `{n: 0}` reads as a floor whose boot is unknown). `pushHealth` moves it,
   * as a respawned floor's re-snapshot would. */
  healthSnapshot: unknown = null;
  /** when set, subscribe responses are followed by a delta IN THE SAME write */
  deltaInSameChunk = false;
  /** send SUPERSEDED immediately after the next subscribe response */
  supersedeAfterSubscribe = false;
  /** when set, every native.mesh.* call answers UNAVAILABLE (node not up) */
  meshUnavailable = false;
  /** Item 206's boot half — decides each `native.mesh.lane.subscribe` before it is answered: "hold" keeps the answer
   * until `releaseLaneSubscribes()` (a floor that dies, or is slow, between the ask and the answer), "refuse" answers a
   * refusal that is not retryable. Here and not in `rejectedSubscriptions` or `silentMethods`: the mesh facade is
   * dispatched ahead of the first, and the second swallows the ask before `meshCalls` records it. */
  laneSubscribeGate: (() => "hold" | "refuse" | undefined) | null = null;
  private readonly heldLaneSubscribes: Array<() => void> = [];
  /** Item 423 — decides each `native.mesh.peers.subscribe` before it is answered: "hold" keeps the answer until
   * `releasePeersSubscribes()`. The peer stream is the roster's first pass's own ask (device-service's `doSync`, its
   * one caller), so a hold stands that pass still between the door's listen and its end. The form is
   * `laneSubscribeGate`'s, for the same reason. */
  peersSubscribeGate: (() => "hold" | undefined) | null = null;
  private readonly heldPeersSubscribes: Array<() => void> = [];
  /** Item 430 — decides each `native.mesh.peers.list` before it is answered: "hold" keeps the answer
   * until `releasePeersLists()`, which answers with the list as it stands THEN. A held list holds the
   * registry pass that asked it, so a row can count the passes asked behind it. */
  peersListGate: (() => "hold" | undefined) | null = null;
  private readonly heldPeersLists: Array<() => void> = [];
  /** Item 622 (2026-11-20) — decides each `native.mesh.serve.add` before it is ANSWERED: "hold" keeps the answer
   * until `releaseServeAdds()`. The add is recorded (`meshAddCalls`, `meshAddParams`) at receipt either way, so a
   * row's `productAt` turns true while the reconcile that asked it is still parked at the add, before any event it
   * emits after it. Null by default; no shipped path sets it. */
  serveAddGate: ((spec: Record<string, unknown>) => "hold" | undefined) | null = null;
  private readonly heldServeAdds: Array<() => void> = [];
  /** DS-1 — the floor's EGRESS, answered ahead of every mesh gate (as the real
   * floor's `mgmt/mesh_egress.rs` is). `"unsupported"` — the default — refuses
   * every verb `egress-unsupported`; `"mesh-down"` refuses the acts that need a
   * node while the table reads answer; a `MockEgress` serves from its own table.
   * `pushEgressTable()` / `resetEgress()` drive the table stream.
   *
   * field-native's default build is the truffle arm (TB-E), so a production
   * floor with NO node answers `"mesh-down"`, and one with a node serves real
   * routes (a `MockEgress` here). `"unsupported"` models a build without the
   * `truffle-egress` feature (TB-E's revert) or a sidecar below protocol 7. It
   * is the DEFAULT on purpose: it is the one answer whose road is the OS
   * network, and the suites that are not about egress dial their peers' doors
   * directly on loopback through `FloorEgress`. A `"mesh-down"` default would
   * fail every such dial closed (DS-L5). The production shape with no node is
   * asserted where egress is the subject (`test/egress.test.ts`, "the default
   * build with no node"). */
  egress: "unsupported" | "mesh-down" | MockEgress = "unsupported";
  /** DR-3b — the floor's FILE TRANSFER (`native.mesh.fileTransfer.*`), answered ahead of every mesh gate in the
   * floor's refusal order (C1's contracts mgmt.ts, W3-1). `"unsupported"` — the default — refuses every declared
   * verb `file-transfer-unsupported`, retryable false, as a floor answers until the substrate slice, at `=0.7.24`
   * and at `=0.7.27` alike (*corrected 2026-11-08 (EL8-TRUFFLE, truffle 0.7.27): it said "as the floor at the
   * `=0.7.24` pin answers"*)
   * (`error-data.file-transfer-unsupported.json`; drive-pulls.test.ts holds it to that golden). A `MockFileTransfer`
   * answers as a floor whose truffle pulls by a named root. On either, a name the contract does not declare answers
   * NOT_FOUND first. `pushFileTransferDelta()` / `pushFileTransferSnapshot()` / `endFileTransfers()` drive its
   * stream. */
  fileTransfer: "unsupported" | MockFileTransfer = "unsupported";
  /** UA-P-0j — the floor's mesh POSTURE, modelled only for a suite that opts
   * in; `undefined` (the default) keeps the scripted node every older row
   * expects. `null` is a floor holding NO posture — the real floor's boot
   * default, so a respawn is `meshPosture = null` plus `killClients()` — and
   * then every `native.mesh.*` call but `start` answers UNAVAILABLE with the
   * real floor's word for it, `disabled`. `native.mesh.start` records what it
   * was asked for, and `native.mesh.self` answers as that node. */
  meshPosture: { mode: string; login?: string } | null | undefined = undefined;
  /** Every `native.mesh.start` this floor was asked, with its params, in order. */
  readonly meshStarts: Array<Record<string, unknown>> = [];
  /** UA-P-0k — the real floor answers `native.mesh.self` from its AGGREGATED
   * health, which its own task refreshes after `start` has set the unit
   * (field-native `lib.rs` `health_refresh`), so the boot default can outlive
   * the `start` that ended it. With `meshPosture` opted in, this many
   * `native.mesh.self` calls after a `start` from NO posture still answer
   * `disabled`; `meshStaleAnswers` counts the ones given. */
  meshHealthLag = 0;
  meshStaleAnswers = 0;
  private meshStaleLeft = 0;
  /** NR S1 — the floor's node gate with no node yet, modelled only for a suite that sets it. `false` is a floor whose
   * node is still behind fieldd: a fresh pair start's bring-up, 3.494 s and 2.146 s on two linked dev lives
   * (`draft/thinking-native-replay-rearm.md`, Q3), or a node that never comes up. Every `native.mesh.*` call but
   * `start` and `stop` then answers the gate's UNAVAILABLE -32006, `meshNodeState` as the unit's state, until a row
   * sets it back to `true`. The egress and file-transfer facades answer first, on their own terms. */
  meshNodeUp = true;
  meshNodeState = "starting";
  /** TS-1 — the interactive sign-in a CAPTURE posture waits on, modelled only
   * for a suite that sets it. With no `login` the node is not up yet:
   * `native.mesh.self` answers UNAVAILABLE `starting` with `authUrl` (and the
   * not-up details' `mode`). Setting `login` is the person finishing in the
   * browser: `self` then answers as the node, signed in as that login. */
  meshCaptureSignIn: { authUrl: string; login?: string } | undefined = undefined;
  /** scripted node-side serve state (C2/AH-1 reconcile tests), keyed by serveId */
  meshServes = new Map<
    string,
    {
      serveId: string;
      name: string;
      listenPort: number;
      target: unknown;
      url: string;
      allow?: unknown;
      tls?: unknown;
      previewDir?: unknown;
    }
  >();
  meshAddCalls = 0;
  meshRemoveCalls = 0;
  /** TM-2 — every serve.add's FULL params, in order. `meshServes` projects a
   * serve the way `serve.list` does (which deliberately omits routes), so a
   * test that asserts WHAT WAS DECLARED — the cell prefixes, their loopback
   * targets, the allow gate — has to read the request, not the projection. */
  readonly meshAddParams: Array<Record<string, unknown>> = [];
  /** TM-2 — every serve.remove's serveId, in order: the remove-then-add dance
   * a route change costs is only visible as a SEQUENCE. */
  readonly meshRemovedServeIds: string[] = [];
  /** PB-2 — the node's Funnel status as `native.mesh.funnel.status` answers it, and each frame of its stream
   * (`pushFunnel`). `"unsupported"` answers UNAVAILABLE `public-unsupported`, as a floor whose sidecar cannot. */
  funnel: Record<string, unknown> | "unsupported" = { state: "ready", ports: [443, 8443, 10000] };
  /** PB-2 — every `native.mesh.serve.update`'s params, in order (the public door's route tables) */
  readonly meshUpdateParams: Array<Record<string, unknown>> = [];
  /** PB-2 — while set, answers every public serve's add with the engine's refusal code in its message (e.g.
   * `FUNNEL_NOT_GRANTED`), as field-native maps it: PRECONDITION_FAILED {code}. The engine refuses each ask alike. */
  refusePublicAdds: string | null = null;
  /** one-shot fault seams for crash-safe artifact reconciliation tests */
  failNextServeAdd = false;
  failNextServeRemove = false;
  /** scripted serve RUNTIME snapshot (C3): the ServeEntry[] answered by
   * native.mesh.serve.subscribe; deltas are pushed with pushServeDelta */
  serveSnapshot: unknown[] = [];
  /** simulate serves living in the node: a dropped daemon loses them */
  clearServesOnDisconnect = false;
  /** Native mesh identity answered by store.get and used for own-slice writes. */
  meshDeviceId = "dev-self";
  /** Scripted device-store state: deviceId → RAW slice data. */
  storeSlices = new Map<string, unknown>([["dev-self", { hello: 1 }]]);
  /** Every field.devices.v1 store.set, in order — C4 compatibility seam. */
  storeWrites: unknown[] = [];
  /** AH-2's independent public catalog store and writes. */
  artifactStoreSlices = new Map<string, unknown>();
  artifactStoreWrites: unknown[] = [];
  /** DR-3b — STORES.DRIVE's own slices and writes (`field.drive.v1`), apart from DEVICES', as ARTIFACTS' are: a
   * drive slice never shows in a devices snapshot. */
  driveStoreSlices = new Map<string, unknown>();
  driveStoreWrites: unknown[] = [];
  /** scripted tailnet peers answered by native.mesh.peers.list (default: none) */
  meshPeers: unknown[] = [];
  /** NF-3 — when set, the hello ack carries these terminal endpoints (NF-D8);
   * null = a floor-less native (pre-NF-2, or the unit degraded). */
  helloTerminal: { controlSocket: string; frameSocket: string; authToken: string } | null = null;
  /** TC-D15 (TC-S2) — when set, the hello ack carries this route snapshot AND
   * native.lifecycle.terminal.routes.subscribe answers it; null = a pre-TC-S2
   * floor, which says neither (and whose routes subscribe falls through to the
   * generic `{n:0}` handler — the payload fieldd must read as "not a snapshot",
   * tolerantly, rather than as a floor with no cells). Set it beside
   * `helloTerminal`, the legacy mirror a real floor keeps in lockstep. */
  terminalRoutes: unknown = null;
  /** MF-2i — what the ROUTES SUBSCRIPTION answers when it must DIFFER from the
   * hello's `terminalRoutes`. `undefined` (the default) is the lockstep a
   * well-formed floor keeps: the subscription answers exactly what the ack
   * carried. Set it to script the floor that predates the disclosure rule —
   * the mesh-flagged in-process serve QA met on 2026-09-13, whose hello
   * withheld its unrevised snapshot (and supplied `helloTerminal` instead)
   * while its subscription answered `{revision: 0, cells: []}` anyway. */
  routesSubscribeSnapshot: unknown = undefined;
  /** F1 — when set, `native.freeway.state.subscribe` answers this snapshot (and `pushDelta`
   * reaches it); null = a floor that predates the freeway, whose subscribe falls through to the
   * generic `{n:0}` — the payload fieldd must read as "not a state". */
  freewayState: unknown = null;
  /** F1 — every `native.freeway.declare`'s params, in order. */
  readonly freewayDeclarations: unknown[] = [];
  /** F1 — when set, `native.freeway.joins.subscribe` answers this first frame (and `pushDelta`
   * reaches it); null = the generic `{n:0}`. */
  freewayJoins: unknown = null;
  /** F1 — every `native.freeway.revoke`'s params, in order; answered `{closed}` below. */
  readonly freewayRevokes: unknown[] = [];
  /** Item 406 — how many links each revoke says it closed (0 unless a row sets it). */
  freewayRevokeCloses = 0;
  /** F1 — every `native.freeway.joins.ack`'s `through`, in order. */
  readonly freewayJoinAcks: number[] = [];
  /** TM-1 (MF-1l) — the floor's word that its terminal doors are PUBLISHED on
   * the tailnet, carried on the hello ack. `null` = a floor that predates the
   * field and says nothing, which every consumer must read as NO (a tappable
   * card for a session nothing can attach to is the failure it prevents). */
  helloTerminalMesh: boolean | null = null;
  /** GT-2d — the build label the hello ack carries; null = a floor predating
   * GT-2d, which fieldd must surface as "it did not say", never as a guess. */
  helloNativeBuild: string | null = null;
  /** WG-D6 — the pid the hello ack states (`HelloAck.pid`); null = a floor
   * predating WG-D6, which states none. */
  helloPid: number | null = null;
  /** AL-8a — how the previous management client left, as the hello ack states it (`HelloAck.lastManager`); null =
   * none held the slot before, or a floor predating AL-8a. */
  helloLastManager: { planned: boolean; at: number; sessions: number | null } | null = null;
  /** WG-D6 — every request this floor read, in order: its method, and its
   * `deadlineAt` exactly as sent (the key is absent when the request carried
   * none). Read before a silent method swallows it. */
  readonly requestLog: Array<{ method: string; deadlineAt?: unknown }> = [];
  /** The connections whose hello this floor answered (its paired clients, as
   * far as `pushTick` and `supersedeOnHello` are concerned). */
  readonly paired = new Set<Socket>();
  /** The real floor's single-client rule (mgmt/mod.rs `handle_hello`): an
   * answered hello sends `native.lifecycle.superseded` to every other paired
   * connection and ends it. Off by default — older suites hold several
   * connections at once. */
  supersedeOnHello = false;
  /** WIN-10 — the secret this mock proves possession of. Every suite writes
   * "ab" x 32 as its pairing file, so that is the default; a test with a
   * different file must set this to match or the client will refuse it. */
  pairingSecretHex = "ab".repeat(32);
  /** WIN-10 — set false to answer WITHOUT a proof, i.e. to impersonate a
   * pre-WIN-10 field-native (or a squatter that simply omits it). The client
   * must refuse: accepting absence is the downgrade the nonce exists to stop. */
  proveServerIdentity = true;
  /** WIN-10 — answer with THIS proof instead of the correct one: a squatter
   * that holds the endpoint but not the pairing secret. */
  forgedServerMac: string | null = null;
  /** OB custody (C3) — check the CLIENT's half of D8 as field-native does (mgmt/mod.rs `handle_hello`): a hello
   * whose MAC is not the one `pairingSecretHex` makes over its own bootId and ts is refused UNAUTHORIZED, in the
   * floor's words, and its connection ended. Off by default: every older suite pairs with a mock that never looked,
   * and some of them hand it a hello of their own making. A row that must know WHICH secret a fieldd paired with
   * turns it on. */
  verifyClientMac = false;
  /** OB custody (C3) — the hellos `verifyClientMac` refused */
  refusedHellos = 0;
  /** OB custody (C5) — the marks this floor holds, as field-native is specified to keep them: a
   * name and the highest value it was told, in memory. The hello ack carries them when there are any, as they
   * stand (a row may seed one no floor would hold, to see the client drop it). They are the floor's, not a
   * connection's: `killClients()` leaves them. A floor that DIED and came back is `marks.clear()` beside it. */
  readonly marks = new Map<string, number>();
  /** OB custody (C5) — every `native.marks.set` whose params parsed, in order, as asked: answered or refused. */
  readonly markSets: Array<{ name: string; value: number }> = [];
  /** OB custody (rule 6) — the started-for table this floor holds, as field-native is specified
   * to keep it: what each terminal was started for, by its session id, in memory (custody.ts `TerminalStartedFor`).
   * The hello ack hands it when there is any. It is the floor's, not a connection's: `killClients()` leaves it. */
  readonly startedFor = new Map<string, object>();
  /** OB custody (rule 6) — when a row sets it, the hello ack's `startedFor` is `said` AS IT STANDS, whatever this
   * floor holds: anything at all, so a row can plant what no floor would send and see the client read it on its own
   * terms. null = the table above. */
  helloStartedFor: { said: unknown } | null = null;
  /** OB custody (rule 6) — false: a floor that was NOT booted by the stdin hand-off. It keeps no table: its ack has
   * no `startedFor` key and its verb answers `PRECONDITION_FAILED`, `details.reason: "not-sealed"`. */
  startedForSealed = true;
  /** OB custody (rule 6) — the terminals this floor lists as running, for the verb's `NOT_FOUND`; null = every
   * session it is asked about is one. */
  startedForSessions: Set<string> | null = null;
  /** OB custody (rule 6) — true: a NEW terminal is refused `started-for-full`, as at `CUSTODY.STARTED_FOR_MAX`. */
  startedForFull = false;
  /** OB custody (rule 6) — when set, EVERY set is refused with this, whatever it asked: a refusal a row scripts. */
  startedForRefusal: { kind: string; message: string; details?: unknown } | null = null;
  /** OB custody (rule 6) — every `native.terminal.startedFor.set`'s params AS RECEIVED, in order, answered or
   * refused: a clear is one with no `startedFor` key. (A method in `silentMethods` is never recorded.) */
  readonly startedForAsks: unknown[] = [];
  /** NF-3 — when set, native.lifecycle.observed.subscribe answers this snapshot
   * (an ObservedState); null falls through to the generic `{n:0}` handler,
   * which the fieldd side must read as "no inventory" (tolerant reader). */
  observedState: unknown = null;
  // RETIRED 2026-09-14 (TM-3): `mirrorWriteCapability` and `mirrorWriteAsks`,
  // the scripted MF-2a floor secret and the ask counter that proved the grant
  // door never cached it. The verb they answered is deleted on the floor.
  /** MF-1 — the agent-field slices written into `field.agents.v1`, in order.
   * DS-D14 (2026-10-01): no daemon writes that store any more, and this record
   * is the witness that stays empty (`agent-field-daemon.test.ts`). */
  readonly agentFieldWrites: unknown[] = [];
  /** Schema-valid field-native ring used by LOG-L5 product projection tests. */
  diagnosticRecords: unknown[] = [];
  diagnosticLeases = new Map<string, unknown>();
  diagnosticBootId = "mock-native-boot";
  diagnosticCursor = 0;
  /** VT-1 — what `native.vitals.subscribe` answers: a floor whose meter runs and has read nothing yet. A test sets
   * its own (a backfill, `unavailable`, another boot), then pushes samples with `pushDelta("vitals.subscribe", …)`. */
  vitalsSnapshot: unknown = {
    v: 1,
    bootId: "mock-native-boot",
    state: "running",
    intervalMs: 1_000,
    oldestSeq: 0,
    samples: [],
  };
  /** VT-1 — every list `native.vitals.watch.set` was told, in order. */
  readonly vitalsWatchSets: Array<Array<{ pid: number; tree: boolean }>> = [];
  /** VT-2b — what each `native.vitals.watch.set` said of the recorder's switch, in order (`undefined`: not said). */
  readonly vitalsRecordingSets: Array<boolean | undefined> = [];
  /** VT-1 — a floor that predates the meter: both vitals verbs answer `method not found`. */
  vitalsAbsent = false;
  private storeVersion = 0;
  private nextSub = 1;
  private issued: Array<{ sock: Socket; subId: string; method: string; storeId?: string }> = [];
  /** DR-3b — the pull answers `MockFileTransfer.holdAnswers` held, in order */
  private heldFileTransferAnswers: Array<{ sock: Socket; answer: string }> = [];
  /** Historical subscribe requests, retained across scripted reconnects. */
  readonly subscriptionRequests: string[] = [];
  /** Every `native.mesh.*` method asked of this floor, in order — the facade's
   * own log, since it is dispatched ahead of the generic subscribe recorder
   * above. UA-P-0a needs it: a desktop with no account declares NO serve, so
   * "the reconcile ran" can no longer be inferred from a serve appearing. */
  readonly meshCalls: string[] = [];
  /** NR S1 — the store id of every `native.mesh.store.subscribe` ASKED of this floor, in order, answered or refused:
   * "was the docs store asked again after the node came up?" wants the ask, as `meshCalls` does. */
  readonly storeSubscribeAsks: string[] = [];
  /** UA-P-0f — every `native.mesh.lane.open` this floor was asked for, in
   * order. The outbound half of "documents sync only within one account" is a
   * decision about WHICH PEERS get a lane, so the witness is the list of lanes
   * asked for, not the bytes on them. */
  readonly meshLaneOpens: Array<{ peer: string; protocol: string; docId?: string }> = [];

  /** `endpoint` is a WIN-D1 endpoint, resolved by the suite (which owns its data
   * root) — a filesystem path on unix, a `\\.\pipe\…` name on win32. Node's
   * `listen`/`createConnection` speak both from the string alone. */
  constructor(public readonly endpoint: string) {}

  async start(): Promise<void> {
    // Unlink a stale inode from a previous bind — a unix-only act: a named pipe
    // has no filesystem presence for `rmSync` to find, and handing it a
    // `\\.\pipe\…` path asks the disk about a namespace it does not own.
    if (!isPipeEndpoint(this.endpoint)) rmSync(this.endpoint, { force: true });
    this.server = createServer((sock) => this.onConn(sock));
    await new Promise<void>((resolve, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(this.endpoint, resolve);
    });
  }

  private onConn(sock: Socket): void {
    this.connections += 1;
    this.sockets.add(sock);
    sock.on("close", () => {
      this.sockets.delete(sock);
      this.paired.delete(sock);
      this.issued = this.issued.filter((e) => e.sock !== sock);
      if (this.clearServesOnDisconnect) this.meshServes.clear();
    });
    let buf = "";
    sock.on("data", (d) => {
      buf += d.toString("utf8");
      let i: number;
      // biome-ignore lint/suspicious/noAssignInExpressions: canonical newline-split loop
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line.trim()) this.onLine(sock, JSON.parse(line));
      }
    });
    sock.on("error", () => {});
  }

  private onLine(
    sock: Socket,
    msg: { id: number; method: string; params?: Record<string, unknown>; deadlineAt?: unknown },
  ): void {
    this.requestLog.push({
      method: msg.method,
      ...("deadlineAt" in msg ? { deadlineAt: msg.deadlineAt } : {}),
    });
    // TC-D2 tests — a WEDGED floor: the request is read and never answered
    // (the socket stays open; only the reply is missing, exactly the wedge
    // shape the deadline/heartbeat machinery exists to catch).
    if (this.silentMethods.has(msg.method)) return;
    if (msg.method === "native.lifecycle.ping") {
      sock.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: { bootId: this.pingBootId, ts: Date.now() },
        }) + "\n",
      );
      return;
    }
    if (msg.method.startsWith("native.mesh.")) {
      this.onMesh(sock, msg);
      return;
    }
    if (msg.method === "native.lifecycle.hello") {
      if (this.failNextHello) {
        this.failNextHello = false;
        sock.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            error: {
              code: -32001,
              message: "nope",
              data: { kind: "UNAUTHORIZED", retryable: false },
            },
          }) + "\n",
        );
        sock.end();
        return;
      }
      // WIN-10 — answer the client's challenge, exactly as field-native does:
      // a client that offered a nonce REFUSES an ack without a valid proof, so
      // a mock that skipped this would fail every pairing in the suite. The
      // three knobs below let a test drive the refusal paths deliberately.
      const cred = (msg.params ?? {}) as {
        credential?: { bootId?: unknown; nonce?: unknown; ts?: unknown; mac?: unknown };
      };
      const nonce = cred.credential?.nonce;
      const bootId = cred.credential?.bootId;
      if (this.verifyClientMac) {
        // OB custody (C3) — the client's proof, checked as the floor checks it. No freshness window here: the rows
        // that turn this on ask which secret made the MAC, not when.
        const ts = cred.credential?.ts;
        const mac = cred.credential?.mac;
        const proven =
          typeof bootId === "string" &&
          typeof ts === "number" &&
          typeof mac === "string" &&
          ackMacMatches(computePairingMac(this.pairingSecretHex, bootId, ts), mac);
        if (!proven) {
          this.refusedHellos += 1;
          sock.write(
            `${JSON.stringify({
              jsonrpc: "2.0",
              id: msg.id,
              error: {
                code: -32001,
                message: "pairing verification failed",
                data: { kind: "UNAUTHORIZED", retryable: false },
              },
            })}\n`,
          );
          sock.end();
          return;
        }
      }
      let serverMac: string | undefined;
      if (this.proveServerIdentity && typeof nonce === "string" && typeof bootId === "string") {
        serverMac = this.forgedServerMac ?? computeAckMac(this.pairingSecretHex, nonce, bootId);
      }
      if (this.supersedeOnHello) {
        const superseded = JSON.stringify({
          jsonrpc: "2.0",
          method: "native.lifecycle.superseded",
          params: { reason: "new hello" },
        });
        for (const old of this.paired) {
          if (old === sock) continue;
          old.end(`${superseded}\n`);
          this.paired.delete(old);
        }
      }
      this.paired.add(sock);
      sock.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            contractsVersion: "0.1.0",
            serverKind: "field-native",
            grantedScopes: [],
            ...(this.helloNativeBuild !== null ? { nativeBuild: this.helloNativeBuild } : {}),
            ...(this.helloTerminalMesh !== null ? { terminalMesh: this.helloTerminalMesh } : {}),
            ...(this.helloTerminal !== null ? { terminal: this.helloTerminal } : {}),
            ...(this.terminalRoutes !== null ? { terminalRoutes: this.terminalRoutes } : {}),
            ...(this.helloPid !== null ? { pid: this.helloPid } : {}),
            ...(this.helloLastManager !== null ? { lastManager: this.helloLastManager } : {}),
            // OB custody (C5) — `HelloAck.marks`: absent when the floor holds none
            ...(this.marks.size > 0 ? { marks: Object.fromEntries(this.marks) } : {}),
            // OB custody (rule 6) — `HelloAck.startedFor`
            ...this.ackStartedFor(),
            ...(serverMac !== undefined ? { serverMac } : {}),
          },
        }) + "\n",
      );
      return;
    }
    if (msg.method === "native.marks.set") {
      // OB custody (C5) — as the floor is specified to answer it (mgmt.ts `NativeMarksSet*`): a
      // mark only rises, a name off the pattern is the params' own parse failure, and one name more than
      // `CUSTODY.MARKS_MAX` is refused with the door's roots' error shape.
      const refuse = (message: string, details?: unknown): void => {
        sock.write(
          `${JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            error: {
              code: RPC_ERROR_CODES.PRECONDITION_FAILED,
              message,
              data: {
                kind: "PRECONDITION_FAILED",
                retryable: false,
                ...(details !== undefined ? { details } : {}),
              },
            },
          })}\n`,
        );
      };
      const asked = NativeMarksSetParams.safeParse(msg.params);
      if (!asked.success) {
        refuse("native.marks.set takes a mark's name and a count");
        return;
      }
      const { name, value } = asked.data;
      this.markSets.push({ name, value });
      const held = this.marks.get(name);
      if (held === undefined && this.marks.size >= CUSTODY.MARKS_MAX) {
        refuse("this floor holds no more marks", { reason: "marks-full" });
        return;
      }
      const mark = Math.max(held ?? 0, value);
      this.marks.set(name, mark);
      sock.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: { value: mark },
        })}\n`,
      );
      return;
    }
    if (msg.method === "native.terminal.startedFor.set") {
      // OB custody (rule 6) — as the floor answers it (mgmt.ts `NativeTerminalStartedForSet*`;
      // field-native `mgmt/started_for.rs`), in the floor's order: a floor not booted by the hand-off keeps no table,
      // and says so before a word of the params is read; params that are not the contract's are refused; the
      // terminal must be one it lists as running; a set with no `startedFor` clears (clearing nothing is no error);
      // a NEW terminal past the bound is refused; a terminal it holds is always replaced.
      const refuse = (kind: string, message: string, details?: unknown): void => {
        const known: Record<string, number | undefined> = RPC_ERROR_CODES;
        const code = known[kind] ?? RPC_ERROR_CODES.INTERNAL;
        const data = { kind, retryable: false, ...(details !== undefined ? { details } : {}) };
        const reply = { jsonrpc: "2.0", id: msg.id, error: { code, message, data } };
        sock.write(`${JSON.stringify(reply)}\n`);
      };
      this.startedForAsks.push(msg.params);
      if (this.startedForRefusal !== null) {
        const { kind, message, details } = this.startedForRefusal;
        refuse(kind, message, details);
        return;
      }
      if (!this.startedForSealed) {
        refuse("PRECONDITION_FAILED", "this floor keeps no started-for table", {
          reason: "not-sealed",
        });
        return;
      }
      const asked = NativeTerminalStartedForSetParams.safeParse(msg.params);
      if (!asked.success) {
        // The floor's ONE refusal for params that are not the contract's, a `process.pid` below 2 among them: the
        // error registry has no kind for invalid params, so it is `PRECONDITION_FAILED` with NO `details.reason`,
        // in a fixed sentence that quotes nothing of them. (*Corrected 2026-11-10: this answered JSON-RPC's -32602,
        // which field-native never sends for this verb.*)
        refuse("PRECONDITION_FAILED", "bad started-for: the params are not the contract's");
        return;
      }
      const { sessionId, startedFor } = asked.data;
      if (this.startedForSessions !== null && !this.startedForSessions.has(sessionId)) {
        refuse("NOT_FOUND", "the floor lists no such running terminal");
        return;
      }
      if (startedFor === undefined) {
        this.startedFor.delete(sessionId);
      } else {
        const full = this.startedForFull || this.startedFor.size >= CUSTODY.STARTED_FOR_MAX;
        if (!this.startedFor.has(sessionId) && full) {
          refuse("PRECONDITION_FAILED", "this floor remembers no more terminals", {
            reason: "started-for-full",
          });
          return;
        }
        this.startedFor.set(sessionId, startedFor);
      }
      sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: {} })}\n`);
      return;
    }
    if (msg.method === "native.lifecycle.health.subscribe" && this.healthSnapshot !== null) {
      const subId = `s${this.nextSub++}`;
      this.issued.push({ sock, subId, method: msg.method });
      sock.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: { subId, snapshot: this.healthSnapshot },
        })}\n`,
      );
      return;
    }
    if (msg.method === "native.lifecycle.observed.subscribe" && this.observedState !== null) {
      const subId = `s${this.nextSub++}`;
      this.issued.push({ sock, subId, method: msg.method });
      sock.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: { subId, snapshot: this.observedState },
        })}\n`,
      );
      return;
    }
    // AL-8a — fieldd's goodbye before a planned stop (witnessed through `requestLog`)
    if (msg.method === "native.lifecycle.detach") {
      sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { noted: true } })}\n`);
      return;
    }
    if (msg.method === "native.freeway.declare") {
      this.freewayDeclarations.push(msg.params);
      sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: {} })}\n`);
      return;
    }
    if (msg.method === "native.freeway.joins.ack") {
      this.freewayJoinAcks.push(Number((msg.params as { through?: unknown } | undefined)?.through));
      sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: {} })}\n`);
      return;
    }
    if (msg.method === "native.freeway.revoke") {
      this.freewayRevokes.push(msg.params);
      const result = { closed: this.freewayRevokeCloses };
      sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result })}\n`);
      return;
    }
    if (msg.method === "native.freeway.joins.subscribe" && this.freewayJoins !== null) {
      this.subscriptionRequests.push(msg.method);
      const subId = `s${this.nextSub++}`;
      this.issued.push({ sock, subId, method: msg.method });
      sock.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: { subId, snapshot: this.freewayJoins },
        })}\n`,
      );
      return;
    }
    if (msg.method === "native.freeway.state.subscribe" && this.freewayState !== null) {
      this.subscriptionRequests.push(msg.method);
      const subId = `s${this.nextSub++}`;
      this.issued.push({ sock, subId, method: msg.method });
      sock.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: { subId, snapshot: this.freewayState },
        })}\n`,
      );
      return;
    }
    if (msg.method === "native.lifecycle.terminal.routes.subscribe") {
      const snapshot =
        this.routesSubscribeSnapshot !== undefined
          ? this.routesSubscribeSnapshot
          : this.terminalRoutes;
      // A floor that says nothing at all still falls through to the generic
      // `{n:0}` handler — the pre-TC-S2 payload fieldd must read tolerantly.
      if (snapshot !== null) {
        // Recorded like every other subscribe, so a test can assert the stream
        // was armed (and re-armed) rather than infer it from a payload.
        this.subscriptionRequests.push(msg.method);
        const subId = `s${this.nextSub++}`;
        this.issued.push({ sock, subId, method: msg.method });
        sock.write(
          `${JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: { subId, snapshot },
          })}\n`,
        );
        return;
      }
    }
    if (msg.method === "native.vitals.subscribe" || msg.method === "native.vitals.watch.set") {
      if (this.vitalsAbsent) {
        sock.write(
          `${JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            error: {
              code: -32601,
              message: "method not found",
              data: { kind: "NOT_FOUND", retryable: false },
            },
          })}\n`,
        );
        return;
      }
      if (msg.method === "native.vitals.watch.set") {
        const watch = (msg.params?.["watch"] ?? []) as Array<{ pid: number; tree: boolean }>;
        this.vitalsWatchSets.push(watch);
        const recording = msg.params?.["recording"];
        this.vitalsRecordingSets.push(typeof recording === "boolean" ? recording : undefined);
        sock.write(
          `${JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              watching: watch.length,
              ...(typeof recording === "boolean" ? { recording } : {}),
            },
          })}\n`,
        );
        return;
      }
      const subId = `s${this.nextSub++}`;
      this.subscriptionRequests.push(msg.method);
      this.issued.push({ sock, subId, method: msg.method });
      sock.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: { subId, snapshot: this.vitalsSnapshot },
        })}\n`,
      );
      return;
    }
    if (msg.method === "native.diagnostics.query") {
      sock.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: this.diagnosticSnapshot(),
        }) + "\n",
      );
      return;
    }
    if (msg.method === "native.diagnostics.subscribe") {
      const subId = `s${this.nextSub++}`;
      this.issued.push({ sock, subId, method: msg.method });
      sock.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: { subId, snapshot: this.diagnosticSnapshot() },
        }) + "\n",
      );
      return;
    }
    if (msg.method === "native.diagnostics.lease.create") {
      const lease = msg.params?.["lease"];
      const leaseId =
        typeof lease === "object" && lease !== null && "leaseId" in lease
          ? lease.leaseId
          : undefined;
      if (typeof leaseId === "string") this.diagnosticLeases.set(leaseId, lease);
      sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: lease ?? {} })}\n`);
      return;
    }
    if (msg.method === "native.diagnostics.lease.list") {
      sock.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            v: 1,
            observedAt: Date.now(),
            leases: [...this.diagnosticLeases.values()],
          },
        })}\n`,
      );
      return;
    }
    if (msg.method === "native.diagnostics.lease.revoke") {
      const leaseId = msg.params?.["leaseId"];
      const revoked = typeof leaseId === "string" ? this.diagnosticLeases.delete(leaseId) : false;
      sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { revoked } })}\n`);
      return;
    }
    if (msg.method.endsWith(".subscribe")) {
      this.subscriptionRequests.push(msg.method);
      if (this.rejectedSubscriptions.has(msg.method)) {
        sock.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            error: {
              code: -32601,
              message: "subscription rejected",
              data: { kind: "NOT_FOUND", retryable: false },
            },
          }) + "\n",
        );
        return;
      }
      const subId = `s${this.nextSub++}`;
      this.issued.push({ sock, subId, method: msg.method });
      const resp = JSON.stringify({
        jsonrpc: "2.0",
        id: msg.id,
        result: { subId, snapshot: { n: 0 } },
      });
      if (this.supersedeAfterSubscribe) {
        this.supersedeAfterSubscribe = false;
        const superseded = JSON.stringify({
          jsonrpc: "2.0",
          method: "native.lifecycle.superseded",
          params: { reason: "scripted takeover" },
        });
        sock.write(`${resp}\n${superseded}\n`);
      } else if (this.deltaInSameChunk) {
        const delta = JSON.stringify({
          jsonrpc: "2.0",
          method: msg.method.replace(/\.subscribe$/, ".delta"),
          params: { subId, payload: { n: 1 } },
        });
        sock.write(`${resp}\n${delta}\n`); // ONE write, one chunk — the race repro
      } else {
        sock.write(resp + "\n");
      }
      return;
    }
    sock.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: {} }) + "\n");
  }

  private onMesh(
    sock: Socket,
    msg: { id: number; method: string; params?: Record<string, unknown> },
  ): void {
    // Recorded before anything is decided about the call, `meshUnavailable`
    // included: a test asking "did fieldd get that far?" wants the ASK, not the
    // answer. (`subscriptionRequests` never sees these — the mesh facade is
    // dispatched ahead of the generic `*.subscribe` recorder.)
    this.meshCalls.push(msg.method);
    if (msg.method === "native.mesh.store.subscribe") {
      this.storeSubscribeAsks.push(String(msg.params?.["storeId"]));
    }
    if (msg.method.startsWith("native.mesh.egress.")) {
      this.onEgress(sock, msg);
      return;
    }
    if (msg.method.startsWith("native.mesh.fileTransfer.")) {
      this.onFileTransfer(sock, msg);
      return;
    }
    if (msg.method === "native.mesh.lane.open") {
      const p = msg.params ?? {};
      this.meshLaneOpens.push({
        peer: String(p["peer"]),
        protocol: String(p["protocol"]),
        ...(typeof p["docId"] === "string" ? { docId: p["docId"] } : {}),
      });
    }
    const reply = (body: object) =>
      sock.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...body }) + "\n");
    const notUp = (state: string) =>
      reply({
        error: {
          code: -32006,
          message: "mesh node not up",
          data: {
            kind: "UNAVAILABLE",
            retryable: true,
            details: { service: "mesh-gateway", state },
          },
        },
      });
    if (msg.method === "native.mesh.start") this.meshStarts.push({ ...(msg.params ?? {}) });
    // NR S1 — the node gate (`meshNodeUp`), as the real floor's sits after start and stop (`mgmt/mesh.rs`).
    if (
      !this.meshNodeUp &&
      msg.method !== "native.mesh.start" &&
      msg.method !== "native.mesh.stop"
    ) {
      notUp(this.meshNodeState);
      return;
    }
    if (this.meshPosture !== undefined) {
      const p = msg.params ?? {};
      if (msg.method === "native.mesh.start") {
        const mode = String(p["mode"]);
        if (this.meshPosture === null) this.meshStaleLeft = this.meshHealthLag;
        this.meshPosture = {
          mode,
          ...(typeof p["login"] === "string" ? { login: p["login"] } : {}),
        };
        reply({ result: { mode, started: true } });
        return;
      }
      if (msg.method === "native.mesh.self" && this.meshStaleLeft > 0) {
        this.meshStaleLeft -= 1;
        this.meshStaleAnswers += 1;
        // its own write, after the `start` answer — as the floor's writer task
        // sends them — so the client has settled the ask before this arrives
        setTimeout(() => {
          if (!sock.destroyed) notUp("disabled");
        }, 10);
        return;
      }
      if (this.meshPosture === null) {
        notUp("disabled");
        return;
      }
      const signIn = this.meshCaptureSignIn;
      if (msg.method === "native.mesh.self" && signIn !== undefined) {
        if (this.meshPosture.mode === "capture" && signIn.login === undefined) {
          reply({
            error: {
              code: -32006,
              message: "mesh node not up",
              data: {
                kind: "UNAVAILABLE",
                retryable: true,
                details: {
                  service: "mesh-gateway",
                  state: "starting",
                  authUrl: signIn.authUrl,
                  mode: "capture",
                },
              },
            },
          });
          return;
        }
        const login = this.meshPosture.login ?? signIn.login;
        reply({
          result: {
            deviceId: "mock-device",
            mode: this.meshPosture.mode,
            ...(login !== undefined ? { login } : {}),
            loginAllow:
              this.meshPosture.mode === "linked" && this.meshPosture.login !== undefined
                ? [this.meshPosture.login]
                : [],
          },
        });
        return;
      }
      if (msg.method === "native.mesh.self") {
        const login = this.meshPosture.login;
        reply({
          result: {
            deviceId: "mock-device",
            ...(login !== undefined ? { login } : {}),
            loginAllow: login !== undefined && this.meshPosture.mode === "linked" ? [login] : [],
          },
        });
        return;
      }
    }
    if (this.meshUnavailable) {
      notUp("starting");
      return;
    }
    let p = msg.params ?? {};
    // Match field-native's serve_params before recording or applying a
    // declaration. A mixed envelope must never become a legacy serve.
    if (msg.method === "native.mesh.serve.add" || msg.method === "native.mesh.serve.update") {
      const inner = p["vaultV1"];
      if (
        Object.keys(p).length === 1 &&
        typeof inner === "object" &&
        inner !== null &&
        "vaultLease" in inner &&
        typeof inner.vaultLease === "string"
      ) {
        p = inner as Record<string, unknown>;
      } else if ("vaultV1" in p || "vaultLease" in p) {
        reply({ error: { code: -32602, message: "invalid managed serve envelope" } });
        return;
      }
    }
    switch (msg.method) {
      // the floor's unlink: the node is retired and its serves with it
      case "native.mesh.retire":
        this.meshServes.clear();
        // DR-3b — and its file transfer's held roots, and every pull it ran (C1's nit 8; W3-2)
        if (typeof this.fileTransfer === "object") this.fileTransfer.roots = [];
        this.endFileTransfers();
        reply({ result: { retired: true, archivedTo: null } });
        return;
      case "native.mesh.serve.list":
        reply({ result: { serves: [...this.meshServes.values()] } });
        return;
      case "native.mesh.serve.add": {
        this.meshAddCalls += 1;
        this.meshAddParams.push({ ...p });
        if (this.failNextServeAdd) {
          this.failNextServeAdd = false;
          reply({
            error: {
              code: -32000,
              message: "scripted serve add failure",
              data: { kind: "INTERNAL", retryable: true },
            },
          });
          return;
        }
        const name = String(p["name"]);
        const serveId = typeof p["serveId"] === "string" ? p["serveId"] : name;
        const target = p["target"] as { port?: unknown; kind?: unknown } | undefined;
        if (target?.kind === "public" && this.refusePublicAdds !== null) {
          const code = this.refusePublicAdds;
          reply({
            error: {
              code: -32005,
              message: `proxy error: [${code}] the tailnet refused a public serve`,
              data: { kind: "PRECONDITION_FAILED", retryable: false, details: { code } },
            },
          });
          return;
        }
        // PB-2 — the floor composes the public door's listener: port 443, TLS (mesh.rs's public arm)
        const doorPort = target?.kind === "public" ? 443 : undefined;
        const listenPort =
          doorPort ??
          (typeof p["listenPort"] === "number"
            ? p["listenPort"]
            : typeof target?.port === "number"
              ? target.port
              : 0);
        const collision = [...this.meshServes.values()].find(
          (entry) => entry.listenPort === listenPort && entry.serveId !== serveId,
        );
        if (collision !== undefined) {
          reply({
            error: {
              code: -32004,
              message: "listener port already in use",
              data: { kind: "CONFLICT", retryable: true },
            },
          });
          return;
        }
        const scheme = p["tls"] === false ? "http" : "https";
        const entry = {
          serveId,
          name,
          listenPort,
          target: p["target"],
          url:
            doorPort !== undefined
              ? "https://mock.ts.net"
              : `${scheme}://mock.ts.net:${listenPort}`,
          ...(p["allow"] !== undefined ? { allow: p["allow"] } : {}),
          ...(p["tls"] !== undefined ? { tls: p["tls"] } : {}),
          ...(p["previewDir"] !== undefined ? { previewDir: p["previewDir"] } : {}),
        };
        this.meshServes.set(serveId, entry);
        const answer = (): void => {
          reply({ result: { ...p, serveId, listenPort, url: entry.url } });
        };
        if (this.serveAddGate?.({ ...p }) === "hold") this.heldServeAdds.push(answer);
        else answer();
        return;
      }
      case "native.mesh.serve.remove": {
        this.meshRemoveCalls += 1;
        if (this.failNextServeRemove) {
          this.failNextServeRemove = false;
          reply({
            error: {
              code: -32000,
              message: "scripted serve removal failure",
              data: { kind: "INTERNAL", retryable: true },
            },
          });
          return;
        }
        const serveId = String(p["serveId"] ?? p["name"]);
        this.meshRemovedServeIds.push(serveId);
        if (!this.meshServes.delete(serveId)) {
          reply({
            error: {
              code: -32003,
              message: "serve not found",
              data: { kind: "NOT_FOUND", retryable: false },
            },
          });
          return;
        }
        reply({ result: { serveId, removed: true } });
        return;
      }
      // PB-2 — the public door's routes in place, and the node's Funnel status (field-native mgmt/mesh.rs)
      case "native.mesh.serve.update": {
        this.meshUpdateParams.push({ ...p });
        const serveId = String(p["serveId"]);
        const entry = this.meshServes.get(serveId) as { target?: { kind?: unknown } } | undefined;
        if (entry === undefined) {
          reply({
            error: {
              code: -32003,
              message: "serve not found",
              data: { kind: "NOT_FOUND", retryable: false },
            },
          });
          return;
        }
        if (entry.target?.kind !== "public") {
          reply({
            error: {
              code: -32005,
              message: "only a public serve's routes change in place",
              data: {
                kind: "PRECONDITION_FAILED",
                retryable: false,
                details: { code: "NOT_PUBLIC" },
              },
            },
          });
          return;
        }
        const routes = Array.isArray(p["publicRoutes"]) ? p["publicRoutes"].length : 0;
        reply({ result: { serveId, routes } });
        return;
      }
      case "native.mesh.funnel.status":
      case "native.mesh.funnel.subscribe": {
        if (this.funnel === "unsupported") {
          reply({
            error: {
              code: -32006,
              message: "this node cannot open a public door",
              data: {
                kind: "UNAVAILABLE",
                retryable: false,
                details: { service: "mesh", state: "public-unsupported" },
              },
            },
          });
          return;
        }
        if (msg.method === "native.mesh.funnel.status") {
          reply({ result: { ...this.funnel } });
          return;
        }
        const subId = `s${this.nextSub++}`;
        this.issued.push({ sock, subId, method: msg.method });
        reply({ result: { subId, snapshot: { ...this.funnel } } });
        return;
      }
      case "native.mesh.serve.subscribe": {
        // C3 runtime stream: snapshot is `{serves: FullEntry[]}` (the shape the
        // Rust forwarder sends). The sub is recorded in `issued` so pushServeDelta
        // / pushServeSnapshot can target it (as the generic *.subscribe handler
        // does for the lifecycle stream).
        const subId = `s${this.nextSub++}`;
        this.issued.push({ sock, subId, method: msg.method });
        reply({ result: { subId, snapshot: { serves: [...this.serveSnapshot] } } });
        return;
      }
      case "native.mesh.peers.list": {
        const answer = (): void => {
          reply({ result: { peers: [...this.meshPeers] } });
        };
        if (this.peersListGate?.() === "hold") this.heldPeersLists.push(answer);
        else answer();
        return;
      }
      case "native.mesh.peers.subscribe": {
        // UA-P-0e — the peer registry's stream. Recorded in `issued` like every
        // other subscription so `pushPeersDelta` can target it; the snapshot is
        // the same list `peers.list` answers with, which is what the real
        // forwarder sends.
        const answer = (): void => {
          const subId = `s${this.nextSub++}`;
          this.issued.push({ sock, subId, method: msg.method });
          reply({ result: { subId, snapshot: { peers: [...this.meshPeers] } } });
        };
        if (this.peersSubscribeGate?.() === "hold") this.heldPeersSubscribes.push(answer);
        else answer();
        return;
      }
      case "native.mesh.lane.subscribe": {
        // The lane table's stream, in the real forwarder's shape (`{subId,
        // snapshot: {lanes}}`; no lane is open on a fresh floor). The generic
        // `{}` answer below failed doc sync's start for want of a subId — which
        // no suite noticed, because a suite needs a meshdata bridge as well to
        // get that far (the landing review's B1 witness binds one).
        const gate = this.laneSubscribeGate?.();
        if (gate === "refuse") {
          reply({
            error: {
              code: -32601,
              message: "subscription rejected",
              data: { kind: "NOT_FOUND", retryable: false },
            },
          });
          return;
        }
        const answer = (): void => {
          const subId = `s${this.nextSub++}`;
          this.issued.push({ sock, subId, method: msg.method });
          reply({ result: { subId, snapshot: { lanes: [] } } });
        };
        if (gate === "hold") this.heldLaneSubscribes.push(answer);
        else answer();
        return;
      }
      case "native.mesh.store.open": {
        const storeId = String(p["storeId"]);
        reply({ result: this.storeSnapshot(storeId) });
        return;
      }
      case "native.mesh.store.get": {
        const storeId = p["storeId"];
        const deviceId = p["deviceId"];
        if (typeof deviceId === "string") {
          // a specific peer's slice (mesh.rs: {storeId, deviceId, slice}) —
          // shape-faithful, though DeviceService only uses the no-deviceId arm.
          const data = this.storeFor(String(storeId)).get(deviceId);
          reply({
            result: { storeId, deviceId, slice: data === undefined ? null : { data, version: 1 } },
          });
        } else {
          // NO deviceId → the node's OWN mesh identity + local slice. This is
          // how DeviceService discovers its device_id (D30); mesh.rs replies
          // {storeId, deviceId: store.device_id(), data: store.local()}.
          reply({
            result: {
              storeId,
              deviceId: this.meshDeviceId,
              data: this.storeFor(String(storeId)).get(this.meshDeviceId) ?? null,
            },
          });
        }
        return;
      }
      case "native.mesh.store.set": {
        // store.set writes the OWN slice only; mesh.rs replies {storeId, version}.
        const storeId = String(p["storeId"]);
        this.storeFor(storeId).set(this.meshDeviceId, p["data"]);
        if (storeId === STORES.DEVICES) this.storeWrites.push(p["data"]);
        if (storeId === STORES.ARTIFACTS) this.artifactStoreWrites.push(p["data"]);
        if (storeId === STORES.DRIVE) this.driveStoreWrites.push(p["data"]);
        // MF-1 — every agent-field slice this daemon published, in order. It was
        // the witness that the DAEMON wired its publisher; since DS-D14
        // (2026-10-01) the publisher is deleted and it is the witness that the
        // daemon writes nothing here, through every edge the publisher answered.
        if (storeId === STORES.AGENT_FIELD) this.agentFieldWrites.push(p["data"]);
        reply({ result: { storeId, version: ++this.storeVersion } });
        return;
      }
      case "native.mesh.store.subscribe": {
        const storeId = String(p["storeId"]);
        const subId = `s${this.nextSub++}`;
        this.issued.push({ sock, subId, method: msg.method, storeId });
        reply({ result: { subId, snapshot: this.storeSnapshot(storeId) } });
        return;
      }
      default:
        reply({ result: {} });
    }
  }

  /** DS-1 — the egress facade, in the real floor's refusal order. */
  private onEgress(
    sock: Socket,
    msg: { id: number; method: string; params?: Record<string, unknown> },
  ): void {
    const reply = (body: object) =>
      sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...body })}\n`);
    const refuse = (code: number, kind: string, message: string, details?: unknown) =>
      reply({
        error: {
          code,
          message,
          data: {
            kind,
            retryable: kind === "UNAVAILABLE" && code === -32006 && this.egress === "mesh-down",
            ...(details !== undefined ? { details } : {}),
          },
        },
      });
    if (this.egress === "unsupported") {
      refuse(-32006, "UNAVAILABLE", "egress is unsupported", {
        service: "mesh",
        state: "egress-unsupported",
      });
      return;
    }
    const egress = this.egress;
    const table = () => ({
      routes: egress === "mesh-down" ? [] : [...egress.routes.values()],
      revision: egress === "mesh-down" ? 0 : egress.revision,
      bootId: egress === "mesh-down" ? "mock-native-boot" : egress.bootId,
    });
    const p = msg.params ?? {};
    switch (msg.method) {
      case "native.mesh.egress.route.list":
        reply({ result: table() });
        return;
      case "native.mesh.egress.route.subscribe": {
        const subId = `s${this.nextSub++}`;
        this.issued.push({ sock, subId, method: msg.method });
        reply({ result: { subId, snapshot: table() } });
        return;
      }
      case "native.mesh.egress.route.remove": {
        const id = String(p["id"]);
        if (egress === "mesh-down" || !egress.routes.delete(id)) {
          refuse(-32003, "NOT_FOUND", "egress route not found");
          return;
        }
        egress.removed.push(id);
        egress.revision += 1;
        reply({ result: { id } });
        this.pushEgressTable();
        return;
      }
      default:
        break;
    }
    if (egress === "mesh-down") {
      refuse(-32006, "UNAVAILABLE", "egress needs a mesh node and none is up", {
        service: "mesh",
        state: "mesh-down",
        gatewayState: "disabled",
      });
      return;
    }
    switch (msg.method) {
      case "native.mesh.egress.proxy":
        reply({ result: { ...egress.proxy } });
        return;
      case "native.mesh.egress.httpProxy":
        reply({ result: { ...egress.httpProxy } });
        return;
      case "native.mesh.egress.route.add": {
        const id = String(p["id"]);
        const target = String(p["target"]);
        egress.adds.push({ id, target });
        const bound = egress.routes.get(id);
        if (bound !== undefined && bound.target !== target) {
          refuse(-32004, "CONFLICT", "that route id is bound to another target", {
            code: "EGRESS_ROUTE_CONFLICT",
            boundTarget: bound.target,
          });
          return;
        }
        if (egress.refuseTargets.has(target)) {
          refuse(-32005, "PRECONDITION_FAILED", `${target} is not a peer this node admits`, {
            code: "TARGET_NOT_PEER",
          });
          return;
        }
        const listen = bound?.listen ?? `127.0.0.1:${egress.nextPort++}`;
        egress.routes.set(id, { id, target, listen });
        egress.revision += 1;
        reply({ result: { id, listen, revision: egress.revision, bootId: egress.bootId } });
        this.pushEgressTable();
        return;
      }
      default:
        refuse(-32601, "NOT_FOUND", "method not found");
    }
  }

  /** DR-3b — the file transfer's facade, in the floor's refusal order (C1's contracts mgmt.ts, W3-1 and W3-2):
   *  0. a name the contract does not declare (methods.ts declares `roots`, `pull` and `subscribe`; `offer` stays
   *     reserved) answers NOT_FOUND on either arm, ahead of step 1, as VF-FLOOR's facade reads the method first;
   *  1. `file-transfer-unsupported` first, for every declared verb, node or no node;
   *  2. `subscribe` is answered with no node up: its stream outlives node rebuilds. One on a connection that already
   *     holds a file-transfer stream REPLACES it, and the old subId goes quiet (W3-20, VF-PM 2026-11-06).
   *     `MockFileTransfer.refuseSubscribes` refuses it unrun, as a full mesh queue does (at the floor that refusal
   *     comes ahead of step 0, for any `native.mesh.*` request);
   *  3. `roots` and `pull` with no node answer the node gate (`meshPosture: null`, `meshUnavailable`);
   *  4. in capture mode they are refused MESH_CAPTURING;
   *  5. params the floor cannot read are PRECONDITION_FAILED;
   *  6. `roots` registers each root or answers it ROOT_UNGATED, and `pull` is refused CONFLICT (by its id, then by
   *     its digest), then RESOURCE_EXHAUSTED past DRIVE_LIMITS.PULLS_IN_FLIGHT, each built from its golden
   *     (`error-data.file-transfer-conflict.json`, C1's nit 9; `error-data.file-transfer-exhausted.json`, W3-15,
   *     VF-PM 2026-11-06). */
  private onFileTransfer(
    sock: Socket,
    msg: { id: number; method: string; params?: Record<string, unknown> },
  ): void {
    const reply = (body: object) =>
      sock.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...body })}\n`);
    const refuse = (
      code: number,
      kind: string,
      message: string,
      retryable: boolean,
      details?: unknown,
    ) =>
      reply({
        error: {
          code,
          message,
          data: { kind, retryable, ...(details !== undefined ? { details } : {}) },
        },
      });
    const subscribe = msg.method === "native.mesh.fileTransfer.subscribe";
    const roots = msg.method === "native.mesh.fileTransfer.roots";
    if (!subscribe && !roots && msg.method !== "native.mesh.fileTransfer.pull") {
      refuse(-32601, "NOT_FOUND", "method not found", false);
      return;
    }
    const transfer = this.fileTransfer;
    if (transfer === "unsupported") {
      refuse(-32006, "UNAVAILABLE", "this floor cannot pull by a named root", false, {
        service: MESH_FILE_TRANSFER.SERVICE,
        state: MESH_FILE_TRANSFER.STATE_UNSUPPORTED,
      });
      return;
    }
    if (subscribe) {
      if (transfer.refuseSubscribes > 0) {
        transfer.refuseSubscribes -= 1;
        const code = RPC_ERROR_CODES.RESOURCE_EXHAUSTED;
        refuse(code, "RESOURCE_EXHAUSTED", "mesh request queue is full", true, {
          service: "mesh-gateway",
        });
        return;
      }
      // the stream this connection held, if any, is stopped, and its subId goes quiet (W3-20, VF-PM 2026-11-06)
      const stopped: string[] = [];
      for (const e of this.issued) {
        if (e.sock === sock && e.method === msg.method) stopped.push(e.subId);
      }
      transfer.replaced.push(...stopped);
      this.issued = this.issued.filter((e) => e.sock !== sock || e.method !== msg.method);
      const subId = `s${this.nextSub++}`;
      this.issued.push({ sock, subId, method: msg.method });
      transfer.subscribed.push(subId);
      if (transfer.subscribeUnanswered) {
        transfer.subscribeUnanswered = false;
        return;
      }
      const chunk = transfer.subscribeChunk;
      transfer.subscribeChunk = null;
      const replaced = chunk?.replaced ?? [];
      if (replaced.length > 0 && stopped.length === 0) {
        throw new Error(
          "MockFileTransfer.subscribeChunk.replaced was set for a subscribe that replaced no stream: its deltas " +
            "would carry no subId, and NativeLink drops them unread",
        );
      }
      const fresh = chunk?.fresh ?? [];
      for (const payload of [...replaced, ...fresh]) this.endFileTransferRow(payload);
      const result = { subId, snapshot: { transfers: [...transfer.running.values()] } };
      const answer = `${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result })}\n`;
      const delta = (on: string | undefined, payload: unknown) =>
        `${JSON.stringify({
          jsonrpc: "2.0",
          method: "native.mesh.fileTransfer.delta",
          params: { subId: on, payload },
        })}\n`;
      const before = replaced.map((payload) => delta(stopped[0], payload)).join("");
      const after = fresh.map((payload) => delta(subId, payload)).join("");
      sock.write(`${before}${answer}${after}`);
      return;
    }
    let down: string | undefined;
    if (this.meshPosture === null) down = "disabled";
    else if (this.meshUnavailable) down = "starting";
    if (down !== undefined) {
      refuse(-32006, "UNAVAILABLE", "mesh node not up", true, {
        service: "mesh-gateway",
        state: down,
      });
      return;
    }
    if (this.meshPosture?.mode === "capture") {
      refuse(-32005, "PRECONDITION_FAILED", "the mesh is capturing a tailscale login", true, {
        code: "MESH_CAPTURING",
      });
      return;
    }
    const p = msg.params ?? {};
    if (roots) {
      const asked = NativeFileTransferRootsParams.safeParse(p);
      if (!asked.success) {
        refuse(-32005, "PRECONDITION_FAILED", "roots outside its contract", false);
        return;
      }
      transfer.roots = [...asked.data.roots];
      transfer.declared.push([...asked.data.roots]);
      const answered: Array<{ name: string; registered: boolean; reason?: string }> = [];
      for (const name of asked.data.roots) {
        // the gate first: an ungated node never reaches the folder a gated one could not make
        const ungated = MESH_FILE_TRANSFER.ROOT_UNGATED;
        const reason = transfer.gated ? transfer.refuseRoots.get(name) : ungated;
        if (reason !== undefined) answered.push({ name, registered: false, reason });
        else answered.push({ name, registered: true });
      }
      reply({ result: { roots: answered } });
      return;
    }
    transfer.pulls.push({ ...p });
    const asked = NativeFileTransferPullParams.safeParse(p);
    if (!asked.success) {
      refuse(-32005, "PRECONDITION_FAILED", "pull outside its contract", false);
      return;
    }
    const { transferId, peer, root, digest } = asked.data;
    const running = [...transfer.running.values()];
    if (transfer.running.has(transferId) || running.some((row) => row.digest === digest)) {
      const golden = fileTransferGolden("file-transfer-conflict");
      refuse(
        RPC_ERROR_CODES[golden.kind],
        golden.kind,
        "a pull of that id or that digest is running",
        golden.retryable,
        golden.details,
      );
      return;
    }
    if (running.length >= DRIVE_LIMITS.PULLS_IN_FLIGHT) {
      const golden = fileTransferGolden("file-transfer-exhausted");
      refuse(
        RPC_ERROR_CODES[golden.kind],
        golden.kind,
        "the floor's pulls are all running",
        golden.retryable,
        golden.details,
      );
      return;
    }
    transfer.running.set(transferId, { transferId, peer, root, digest, bytes: 0 });
    const answer = `${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { transferId } })}\n`;
    if (transfer.holdAnswers) {
      // written by `releaseFileTransferAnswers()`, with the snapshot of the table as it is then
      this.heldFileTransferAnswers.push({ sock, answer });
      return;
    }
    if (!transfer.snapshotBeforeAnswer && !transfer.snapshotAfterAnswer) {
      reply({ result: { transferId } });
      return;
    }
    if (transfer.snapshotBeforeAnswer) {
      transfer.snapshotBeforeAnswer = false;
      // the table before this pull began (`running`), then its answer: ONE write, one chunk
      sock.write(`${this.fileTransferSnapshots(sock, running)}${answer}`);
      return;
    }
    transfer.snapshotAfterAnswer = false;
    // its answer, its end with no delta, then the snapshot of the table without it: ONE write, one chunk
    transfer.running.delete(transferId);
    const after = [...transfer.running.values()];
    sock.write(`${answer}${this.fileTransferSnapshots(sock, after)}`);
  }

  /** DR-3b — one `native.mesh.fileTransfer.snapshot` line listing `transfers` for each file-transfer subscription on
   * `sock`, for a test that writes it in one chunk with an answer. */
  private fileTransferSnapshots(sock: Socket, transfers: MockFileTransferRow[]): string {
    let lines = "";
    for (const e of this.issued) {
      if (e.sock !== sock || e.method !== "native.mesh.fileTransfer.subscribe") continue;
      lines += `${JSON.stringify({
        jsonrpc: "2.0",
        method: "native.mesh.fileTransfer.snapshot",
        params: { subId: e.subId, payload: { transfers } },
      })}\n`;
    }
    return lines;
  }

  /** DR-3b — push one `native.mesh.fileTransfer.delta` to every file-transfer subscription. A `completed` or `failed`
   * ends its row in `running` first, as the floor drops a row once its end is final (mgmt.ts
   * `NativeFileTransferSnapshot`). The payload goes as given, so a test can push one outside the contract. */
  pushFileTransferDelta(payload: unknown): void {
    this.endFileTransferRow(payload);
    this.pushDelta("mesh.fileTransfer.subscribe", payload);
  }

  /** DR-3b — a `completed` or `failed` delta's end in the table: its row leaves `running`. */
  private endFileTransferRow(payload: unknown): void {
    const delta = payload as { kind?: unknown; transferId?: unknown } | null;
    const transferId = delta?.transferId;
    const ends = delta?.kind === "completed" || delta?.kind === "failed";
    if (ends && typeof transferId === "string" && typeof this.fileTransfer === "object") {
      this.fileTransfer.running.delete(transferId);
    }
  }

  /** DR-3b — a pull's end that the floor's table shows before its stream forwards it, as an owed `.snapshot` built
   * while the event waits in the broadcast: its row ends in `running`, then a `.snapshot` notification of the table
   * without it and the delta follow, in ONE write per file-transfer subscription, one chunk. A fresh stream's own
   * shape, its answer with a delta behind it, is `MockFileTransfer.subscribeChunk`'s. The payload goes as given. */
  pushFileTransferSnapshotThenDelta(payload: unknown): void {
    const transfer = this.fileTransfer;
    if (typeof transfer !== "object") return;
    const transferId = (payload as { transferId?: unknown } | null)?.transferId;
    if (typeof transferId === "string") transfer.running.delete(transferId);
    const transfers = [...transfer.running.values()];
    for (const e of this.issued) {
      if (e.method !== "native.mesh.fileTransfer.subscribe" || e.sock.destroyed) continue;
      const delta = `${JSON.stringify({
        jsonrpc: "2.0",
        method: "native.mesh.fileTransfer.delta",
        params: { subId: e.subId, payload },
      })}\n`;
      e.sock.write(`${this.fileTransferSnapshots(e.sock, transfers)}${delta}`);
    }
  }

  /** DR-3b — the node goes (a retire here; a stop or a rebuild at the floor): every pull it ran ends `failed`
   * NODE_DOWN on the same stream, as C1's W3-2 has the floor send it. Setting the node gate is the test's. */
  endFileTransfers(): void {
    const transfer = this.fileTransfer;
    if (typeof transfer !== "object") return;
    for (const transferId of [...transfer.running.keys()]) {
      this.pushFileTransferDelta({
        kind: "failed",
        transferId,
        reason: MESH_FILE_TRANSFER.FAILED_NODE_DOWN,
        message: "the node that ran this pull is gone",
      });
    }
  }

  /** DR-3b — push a `native.mesh.fileTransfer.snapshot` (the lag resync, P5) to every file-transfer subscription:
   * the running table, or `payload` as given. */
  pushFileTransferSnapshot(payload?: unknown): void {
    const transfer = this.fileTransfer;
    const transfers = typeof transfer === "object" ? [...transfer.running.values()] : [];
    const snapshot = payload === undefined ? { transfers } : payload;
    for (const e of this.issued) {
      if (e.method !== "native.mesh.fileTransfer.subscribe" || e.sock.destroyed) continue;
      e.sock.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          method: "native.mesh.fileTransfer.snapshot",
          params: { subId: e.subId, payload: snapshot },
        })}\n`,
      );
    }
  }

  /** DR-3b — write every pull answer `MockFileTransfer.holdAnswers` held, then one `.snapshot` of the table as it is
   * now for each file-transfer subscription on that connection (`fileTransferSnapshots`): ONE write per connection,
   * one chunk. */
  releaseFileTransferAnswers(): void {
    const held = this.heldFileTransferAnswers.splice(0);
    const transfer = this.fileTransfer;
    const transfers = typeof transfer === "object" ? [...transfer.running.values()] : [];
    for (const sock of new Set(held.map((h) => h.sock))) {
      if (sock.destroyed) continue;
      const answers = held.filter((h) => h.sock === sock).map((h) => h.answer);
      sock.write(`${answers.join("")}${this.fileTransferSnapshots(sock, transfers)}`);
    }
  }

  /** DS-1 — push the egress table to every `route.subscribe` (a `.snapshot`,
   * as the floor's forwarder sends it). */
  pushEgressTable(): void {
    if (typeof this.egress !== "object") return;
    const payload = {
      routes: [...this.egress.routes.values()],
      revision: this.egress.revision,
      bootId: this.egress.bootId,
    };
    for (const e of this.issued) {
      if (e.method !== "native.mesh.egress.route.subscribe" || e.sock.destroyed) continue;
      e.sock.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          method: "native.mesh.egress.route.snapshot",
          params: { subId: e.subId, payload },
        })}\n`,
      );
    }
  }

  /** DS-1 — a node teardown: the table empties, its revision moves, the
   * stream says so. */
  resetEgress(): void {
    if (typeof this.egress !== "object") return;
    this.egress.routes.clear();
    this.egress.revision += 1;
    this.pushEgressTable();
  }

  /** Push a delta on every live subscription whose method ends with the suffix. */
  pushDelta(methodSuffix: string, payload: unknown, storeId?: string): void {
    for (const e of this.issued) {
      if (
        !e.method.endsWith(methodSuffix) ||
        e.sock.destroyed ||
        (storeId !== undefined && e.storeId !== storeId)
      )
        continue;
      e.sock.write(
        JSON.stringify({
          jsonrpc: "2.0",
          method: e.method.replace(/\.subscribe$/, ".delta"),
          params: { subId: e.subId, payload },
        }) + "\n",
      );
    }
  }

  /** WG-D6 — the floor's own tick (`native.lifecycle.tick`), written to every
   * paired connection as the real floor's tick task writes it: a notification
   * with no id and no subId. */
  pushTick(params: { bootId: string; ts: number; seq: number }): void {
    const line = `${JSON.stringify({ jsonrpc: "2.0", method: "native.lifecycle.tick", params })}\n`;
    for (const sock of this.paired) if (!sock.destroyed) sock.write(line);
  }

  /** DS-1b — push a fresh NativeHealth to every health subscription (a new
   * `bootId` is a new floor boot to the daemon). */
  pushHealth(health: unknown): void {
    this.healthSnapshot = health;
    this.pushDelta("lifecycle.health.subscribe", health);
  }

  /** NF-3 — push a fresh ObservedState to every observed subscription. */
  pushObserved(state: unknown): void {
    this.observedState = state;
    this.pushDelta("lifecycle.observed.subscribe", state);
  }

  /** TC-D15 — push a FULL route snapshot as a delta (state transfer, never
   * edges: a delta on this stream IS a whole snapshot). The stored snapshot
   * moves with it, so a reconnect re-reads the state this pushed rather than
   * the one the floor started with — which is what a real floor does. */
  pushRoutesDelta(snapshot: unknown): void {
    this.terminalRoutes = snapshot;
    this.pushDelta("terminal.routes.subscribe", snapshot);
  }

  /** E-F1 — the floor's node arriving AFTER the hello, scripted.
   *
   * A real floor answers `HelloAck.terminalMesh` at a moment it is predictably
   * false (its mesh node is installed by a spawned bring-up task that returns
   * before the node exists) and then pushes the correction on the routes
   * stream, because nothing re-hellos. This is that push: the CURRENT snapshot,
   * unchanged and at its existing revision, under a new boolean — which is
   * exactly what the floor emits, and what a reader keyed only on `revision`
   * would silently drop. */
  pushTerminalMeshPublished(published: boolean): void {
    const snapshot = (this.terminalRoutes ?? { revision: 1, cells: [] }) as Record<string, unknown>;
    this.pushRoutesDelta({ ...snapshot, terminalMesh: published });
  }

  pushDiagnosticRecord(record: unknown): void {
    this.diagnosticCursor += 1;
    this.diagnosticRecords.push(record);
    if (this.diagnosticRecords.length > 1_000) this.diagnosticRecords.shift();
    this.pushDelta("diagnostics.subscribe", {
      v: 1,
      cursor: `native:${this.diagnosticBootId}:${this.diagnosticCursor}`,
      records: [record],
      droppedSincePrevious: 0,
    });
  }

  pushDiagnosticSnapshot(): void {
    for (const entry of this.issued) {
      if (!entry.method.endsWith("diagnostics.subscribe") || entry.sock.destroyed) continue;
      entry.sock.write(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "native.diagnostics.snapshot",
          params: { subId: entry.subId, payload: this.diagnosticSnapshot() },
        }) + "\n",
      );
    }
  }

  /** Push a serve runtime delta — a PARTIAL entry {serveId, status, url?, error?}
   * (native.mesh.serve.subscribe → native.mesh.serve.delta). */
  /** UA-P-0e — push a peer-registry delta to every live peers subscription.
   * `meshPeers` is the list a subsequent `peers.list` answers with; set it
   * first, then push, the way a real registry moves. */
  pushPeersDelta(payload: unknown): void {
    this.pushDelta("mesh.peers.subscribe", payload);
  }

  /** PB-2 — the node's Funnel access moved: `funnel` is what a later status answers, and each funnel stream hears it. */
  pushFunnel(status: Record<string, unknown>): void {
    this.funnel = status;
    this.pushDelta("mesh.funnel.subscribe", status);
  }

  pushServeDelta(entry: unknown): void {
    this.pushDelta("mesh.serve.subscribe", entry);
  }

  /** Push a FULL serve re-snapshot (the broadcast-lag path) as a
   * native.mesh.serve.snapshot notification — NativeLink routes `.snapshot`
   * notifications to the subscription callback with kind "snapshot". */
  pushServeSnapshot(serves: unknown[]): void {
    for (const e of this.issued) {
      if (!e.method.endsWith("mesh.serve.subscribe") || e.sock.destroyed) continue;
      e.sock.write(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "native.mesh.serve.snapshot",
          params: { subId: e.subId, payload: { serves } },
        }) + "\n",
      );
    }
  }

  /** Push a store delta on every live store subscription (mirrors mesh.rs
   * spawn_store_forwarder). Payload kinds: {kind:"peerUpdated", deviceId, data,
   * version} / {kind:"peerRemoved", deviceId} / {kind:"localChanged", deviceId,
   * data}. Routed native.mesh.store.subscribe → native.mesh.store.delta. */
  pushStoreDelta(payload: unknown, storeId: string = STORES.DEVICES): void {
    this.pushDelta("mesh.store.subscribe", payload, storeId);
  }

  pushArtifactStoreDelta(payload: unknown): void {
    this.pushStoreDelta(payload, STORES.ARTIFACTS);
  }

  /** Push a wholesale store re-snapshot (broadcast-lag path) as a
   * native.mesh.store.snapshot notification. `slices` is deviceId → RAW data;
   * each is wrapped {data, version} to match store_snapshot. */
  pushStoreSnapshot(slices: Record<string, unknown>, storeId: string = STORES.DEVICES): void {
    const wrapped: Record<string, unknown> = {};
    for (const [dev, data] of Object.entries(slices)) wrapped[dev] = { data, version: 1 };
    for (const e of this.issued) {
      if (!e.method.endsWith("mesh.store.subscribe") || e.sock.destroyed || e.storeId !== storeId)
        continue;
      e.sock.write(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "native.mesh.store.snapshot",
          params: { subId: e.subId, payload: { storeId, slices: wrapped } },
        }) + "\n",
      );
    }
  }

  /** SyncedStore snapshot shape (mesh.rs store_snapshot): {storeId, slices},
   * each slice wrapped {data, version} from the raw storeSlices map. */
  private storeSnapshot(storeId: string): { storeId: string; slices: Record<string, unknown> } {
    const slices: Record<string, unknown> = {};
    for (const [dev, data] of this.storeFor(storeId)) slices[dev] = { data, version: 1 };
    return { storeId, slices };
  }

  private storeFor(storeId: string): Map<string, unknown> {
    if (storeId === STORES.DRIVE) return this.driveStoreSlices;
    return storeId === STORES.ARTIFACTS ? this.artifactStoreSlices : this.storeSlices;
  }

  private diagnosticSnapshot(): unknown {
    const zeroBuffer = {
      records: 0,
      bytes: 0,
      highWaterRecords: 0,
      highWaterBytes: 0,
      capacityRecords: 2_000,
      capacityBytes: 2 * 1024 * 1024,
    };
    const producer = {
      producerId: `field-native:${this.diagnosticBootId}`,
      service: "field-native",
      stream: LOG_STREAMS.SYSTEM_FIELD_NATIVE,
      bootId: this.diagnosticBootId,
      instanceId: this.diagnosticBootId,
      oldestCursor:
        this.diagnosticRecords.length === 0
          ? this.diagnosticCursor
          : Math.max(0, this.diagnosticCursor - this.diagnosticRecords.length + 1),
      newestCursor: this.diagnosticCursor,
      droppedBefore: 0,
      health: {
        v: 1,
        stream: LOG_STREAMS.SYSTEM_FIELD_NATIVE,
        service: "field-native",
        bootId: this.diagnosticBootId,
        instanceId: this.diagnosticBootId,
        writerState: "healthy",
        currentLevel: this.diagnosticLeases.size > 0 ? "debug" : "info",
        activeLeaseCount: this.diagnosticLeases.size,
        activeSegmentBytes: 0,
        queue: { ...zeroBuffer, capacityRecords: 8_192, capacityBytes: 8 * 1024 * 1024 },
        ring: { ...zeroBuffer, records: this.diagnosticRecords.length },
        counters: {
          accepted: this.diagnosticCursor,
          rejected: 0,
          truncated: 0,
          droppedTrace: 0,
          droppedDebug: 0,
          droppedInfo: 0,
          droppedWarn: 0,
          droppedError: 0,
          bytesWritten: 0,
          rotations: 0,
          cleanupDeletions: 0,
          emergencyFallbacks: 0,
        },
      },
    };
    return {
      v: 1,
      producers: [producer],
      records: [...this.diagnosticRecords],
      nextCursor: `native:${this.diagnosticBootId}:${this.diagnosticCursor}`,
      droppedBefore: 0,
    };
  }

  /** OB custody (rule 6) — the hello ack's `startedFor`: what a row planted, as it stands; else this floor's table,
   * each entry with its terminal beside it; and NO key from a floor that holds none or was not booted by the
   * hand-off. */
  private ackStartedFor(): { startedFor?: unknown } {
    if (this.helloStartedFor !== null) return { startedFor: this.helloStartedFor.said };
    if (!this.startedForSealed || this.startedFor.size === 0) return {};
    const table: object[] = [];
    for (const [sessionId, entry] of this.startedFor) table.push({ sessionId, ...entry });
    return { startedFor: table };
  }

  killClients(): void {
    for (const s of this.sockets) s.destroy();
  }

  /** Item 206's boot half — answers what `laneSubscribeGate` held. */
  releaseLaneSubscribes(): void {
    for (const answer of this.heldLaneSubscribes.splice(0)) answer();
  }

  /** Item 423 — how many peer-stream asks `peersSubscribeGate` holds now. */
  get heldPeersSubscribeCount(): number {
    return this.heldPeersSubscribes.length;
  }

  /** Item 423 — answers what `peersSubscribeGate` held. */
  releasePeersSubscribes(): void {
    for (const answer of this.heldPeersSubscribes.splice(0)) answer();
  }

  /** Item 430 — how many peer-list asks `peersListGate` holds now. */
  get heldPeersListCount(): number {
    return this.heldPeersLists.length;
  }

  /** Item 430 — answers what `peersListGate` held, each with the list as it stands now. */
  releasePeersLists(): void {
    for (const answer of this.heldPeersLists.splice(0)) answer();
  }

  /** Item 622 (2026-11-20) — how many serve adds `serveAddGate` holds now. */
  get heldServeAddCount(): number {
    return this.heldServeAdds.length;
  }

  /** Item 622 (2026-11-20) — answers what `serveAddGate` held. */
  releaseServeAdds(): void {
    for (const answer of this.heldServeAdds.splice(0)) answer();
  }

  async stop(): Promise<void> {
    this.killClients();
    await new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
    this.server = null;
  }
}
