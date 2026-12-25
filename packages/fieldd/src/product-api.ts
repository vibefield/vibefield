import { randomBytes, timingSafeEqual } from "node:crypto";
import { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import {
  type CallerContext,
  type ClientKind,
  CONTRACTS_VERSION,
  DEVICE_REFUSALS,
  type ErrorKind,
  Hello,
  IdempotencyKey,
  isKeyedForward,
  MESH_CONTROL_LIMITS,
  METHODS,
  type MethodDef,
  NAMESPACES,
  PEER_FIELDD_SCOPES,
  PRODUCT_API_LIMITS,
  PRODUCT_NOTIFICATIONS,
  type RendererParticipantIdentity,
  RPC_ERROR_CODES,
  resolveSubscriptionAdmission,
  type Scope,
  type ShellClientProviderMethod,
  type ShellWebContentsCaptureArtifactPreviewParams,
  type ShellWebContentsCaptureArtifactPreviewResult,
  type SubscriptionCaller,
  TAILNET_GUEST_SCOPES,
  TAILNET_SCOPES,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { type WebSocket, WebSocketServer } from "ws";
import {
  forwardProvenance,
  nonPeerEnvelopeRefusal,
  type OutboundEnvelope,
  readPeerEnvelope,
  splitForwardEnvelope,
} from "./forward-envelope";
import { forwardDigest, mintForwardKey, OwnerForwardJournal } from "./forward-receipts";
import { RpcCallError } from "./native-link";
import { type ShellPairingVerdict, ShellPairingVerifier } from "./shell-pairing";
import { ShellProviderBroker, type ShellProviderTransport } from "./shell-provider";

// ProductAPI — the fabric's control binding (design-02 §3.3, D27): loopback WS
// :9410, JSON text frames, hello-gated with scoped bearer tokens, per-method
// scope checks from the generated method registry. Subscriptions follow the
// mgmt-channel convention (P5): subscribe → {subId, snapshot}, then
// `<base>.delta {subId, payload}` notifications until system.unsubscribe or
// connection close. The :9411 binary data-lane socket is served separately by
// DocLane + DocumentService (doc.open mints the one-shot tickets that gate it).
//
// C3 — ONE stack, two doors (thinking-c3 §1): the same listener also backs the
// tailnet serve. Provenance, not headers, decides trust: only upgrades on the
// secret route path `/t/<tailnetPathSecret>` — a path known solely to fieldd
// and the sidecar's route config — may mint a tailnet principal from the
// sidecar-injected Tailscale-User-* headers. Headers on ANY other path are
// ignored outright: EL7's same-uid adversary can dial 127.0.0.1 and type
// headers, but cannot know the secret. On the secret path a non-empty login
// header is REQUIRED (the serve's allow-glob is the proxy-side belt; this is
// the suspenders), and the hello credential becomes optional — a verified
// token still wins (its scopes are a real local grant), else the caller gets
// the D32 TAILNET_SCOPES preset.

const WS_OPEN = 1;
const PRODUCT_WS_MAX_INBOUND_BYTES = PRODUCT_API_LIMITS.WS_MAX_INBOUND_BYTES;
const PRODUCT_WS_MAX_OUTBOUND_BYTES = MESH_CONTROL_LIMITS.PRODUCT_FRAME_BYTES;
const PRODUCT_WS_MAX_BUFFERED_BYTES = MESH_CONTROL_LIMITS.PRODUCT_QUEUED_BYTES;
// PG-1c — a phone's subscription that can resync is held past this, and
// re-snapshotted once its queue drains to half of it
const TAILNET_QUEUED_BYTES = PRODUCT_API_LIMITS.TAILNET_QUEUED_BYTES;
const SOURCE_LOCAL_ARTIFACT_METHODS = new Set([
  "artifact.publish",
  "artifact.update",
  "artifact.unpublish",
  "artifact.refreshPreview",
]);

export type Handler = (ctx: CallerContext, params: unknown) => Promise<unknown> | unknown;

/** Returns the snapshot plus a dispose; `emit` pushes deltas until dispose.
 * MAY be async (P5 — settings snapshots read files); the dispatcher awaits. */
export interface SubscriptionInstall {
  readonly snapshot: unknown;
  readonly dispose: () => void;
  /** Called only after ProductAPI installed disposal and sent the subscribe reply. Producers use
   * this to flush events that raced registration without delivering a delta before its subId. */
  readonly start?: () => void;
  /** PG-1c — re-emit this subscriber's whole current value as ONE `snapshot`
   * frame, synchronously through the same emit, so the next delta chains from
   * it. A producer that declares it lets the door stop sending a phone's
   * deltas once that connection's queue reaches `TAILNET_QUEUED_BYTES`, and
   * re-snapshot it when the queue drains to half; without it the subscription
   * keeps the 128 MiB shed. */
  readonly resync?: () => void;
}

/** PG-1c — a phone's subscription that can resync: its deltas stop while it is
 * `behind`, and its producer's resync answers the drain. `inflight` is the
 * bytes of its own snapshots (its open, each resync) still queued: they never
 * count toward holding it, or a board past the cap would hold itself again with
 * every snapshot and never come back to deltas. */
interface Hold {
  behind: boolean;
  inflight: number;
  readonly resync: () => void;
}

/** PG-1c — a write its caller counts: its bytes as queued, and as landed. */
interface WriteTrack {
  sent(bytes: number): void;
  landed(bytes: number): void;
}

/** A hold's own snapshots, counted while they are queued. */
function ownSnapshots(hold: Hold): WriteTrack {
  return {
    sent: (bytes) => {
      hold.inflight += bytes;
    },
    landed: (bytes) => {
      hold.inflight -= bytes;
    },
  };
}

export type SubscriptionHandler = (
  ctx: CallerContext,
  params: unknown,
  /** A producer reboot may replace the stream with a fresh snapshot. */
  emit: (payload: unknown, kind?: "delta" | "snapshot") => void,
) => SubscriptionInstall | Promise<SubscriptionInstall>;

export interface ProductApiOptions {
  port: number; // 0 = ephemeral (tests)
  tokens: TokenServiceLike;
  /** Origin allowlist for browser clients. Non-browser clients send no Origin — allowed. */
  allowedOrigins?: string[];
  /** C3: the serve route secret. Unset ⇒ the tailnet door is closed entirely. */
  tailnetPathSecret?: string;
  /** T1 §1: map a sidecar-injected Tailscale node id (WhoIs `Node.StableID`)
   * to the roster's ULID deviceId — DeviceService's registry correlation.
   * *D1 (2026-10-01): unset, or a miss (peer not yet published / roster
   * stale), no longer falls back to the C5 hello claim — a hello asking for
   * the peer kind without a correlated node is admitted as `tailnet` (see the
   * hello's self arm). The claim used to stand in for this here.* */
  correlateNodeId?: (nodeId: string) => string | undefined;
  /** D1 (2026-10-01) — does the roster row of a CORRELATED device host
   * documents (`capabilities.docHost`, a desktop: DeviceService.isDocHost)?
   * The second transport fact `peer-fieldd` needs. Unset ⇒ no device is one,
   * so no hello is minted the peer kind (an embedded or unit door that wants a
   * peer says which devices are desktops). */
  isDocHost?: (deviceId: string) => boolean;
  /** the door's own lines (a demoted peer claim, a re-hello asked of one);
   * absent ⇒ silent */
  logger?: Logger;
  /** UA-2 — the user this daemon serves (users.json userId). Asserted in every
   * hello ack; a client hello carrying a DIFFERENT expectation is refused
   * INCOMPATIBLE. Unset for embedded/unit daemons (ack reports null). */
  userId?: string;
  /** UA-4 — the login recorded in link.json at link time (UA-D13), null while
   * unlinked or pre-capture. Read fresh at every hello, so a capture landing
   * mid-uptime activates the comparison law without a restart. */
  getLinkedLogin?: () => string | null;
  /** DS-2 — the owner's receipt journal for keyed forwarded mutations; tests
   * inject one to read it, a daemon takes the default. */
  forwardReceipts?: OwnerForwardJournal;
  /** SP-1 — the keepalive's interval (`system.tick`); tests shorten it. The
   * registry's `PRODUCT_API_LIMITS.TICK_INTERVAL_MS` by default. */
  tickIntervalMs?: number;
  /** AL-7 — a connection closed: the shell lease reads its holders' closes (`shell-lease.ts`) */
  onConnectionClosed?: (connectionId: string) => void;
  /** Item 406 (Q-PM2) — a hello this door accepted, with the context it fixed, told after its
   * answer is sent: the daemon remembers a phone that hellos as one (`phoneAtHello`). Never a
   * gate, and a listener that throws never touches the hello. */
  onHello?: (ctx: CallerContext) => void;
  /** Item 406 (S3; VF-PM's Q-PM5) — is this node one Remove refused (`DeviceService.isRefusedNode`,
   * the account's refusals as the roster last read them)? Read at the upgrade on the secret path
   * (`classifyDoor`), and its hello is answered the removed word. Unset: no node is. */
  isRefusedNode?: (nodeId: string) => boolean;
  /** Item 406 (S3; Q-PM6) — does any refusal stand (`DeviceService.hasRefusals`)? While one does,
   * a same-login caller the sidecar named no node for is refused in its own word: the door cannot
   * tell it from the removed phone. Unset: none does. */
  refusalsStand?: () => boolean;
  /** Item 406 (S3) — is this durable id one Remove refused (`DeviceService.isRefused`)? A peer
   * daemon's forward FOR it (`onBehalfOf.clientDeviceId`) is refused before it runs. Unset:
   * none is. */
  isRefusedDevice?: (deviceId: string) => boolean;
  /** Item 430 — while a refusal stands, the node of a same-login hello on the secret path is asked
   * after (`DeviceService.confirmNode`): "seen" goes on, "refused" hears the removed word, "unseen"
   * hears UNAVAILABLE {devices, confirming}, retryable. Unset: no node waits. */
  confirmNode?: (nodeId: string) => Promise<"seen" | "refused" | "unseen">;
  /** OB custody (C2) — set by a `sealed` daemon: the shell PAIRS at this door and no bearer makes a `shell-main`
   * (`ShellPairingDoor`). Unset is `files`: the door is today's in every byte. */
  shellPairing?: ShellPairingDoor;
}

/** Item 406 (S3) — why the tailnet door refuses a caller of this account outright: the two words
 * the contract gives (`DeviceRemovedDetails`, `DeviceUnidentifiedDetails`). */
type DoorRefusal = (typeof DEVICE_REFUSALS)[keyof typeof DEVICE_REFUSALS];

/** The refusal's message beside its typed word (the word is what a client reads). */
const DOOR_REFUSAL_MESSAGES: Record<DoorRefusal, string> = {
  [DEVICE_REFUSALS.REASON_REMOVED]: "this device was removed from this account's computers",
  [DEVICE_REFUSALS.REASON_UNIDENTIFIED]:
    "the calling device is not named, and this account has a removed device",
};

/** OB custody (C2; contracts custody.ts, shell-pairing.ts) — the door of a daemon handed custody. A hello that says
 * `clientKind: "shell-main"` is admitted on loopback by the pairing's MAC and by nothing else: a string credential is
 * refused whatever it is (no shell bearer exists under `sealed`), and so is every failure of the pairing, each in
 * the words a bad token gets. Every other client kind, and every window's token, is as it was. */
export interface ShellPairingDoor {
  /** the shell's pairing secret for this user root (`CustodyHandoff.shell`), 64 hex characters; never sent */
  secretHex: string;
  /** this daemon's boot, as `product.json` and the ready line state it */
  bootId: string;
  /** what a paired shell is granted: every scope, as the bearer's grant was */
  scopes: Scope[];
  /** An id for a paired connection's principal, in the token id space and with no bearer behind it
   * (`TokenService.holdId`): the audit names its actor by it, and a drop closes connections by it. */
  holdId(): string;
  /** The connection that held the id closed. */
  releaseId(tokenId: string): void;
  /** Test seam: the verifier's clock, unix milliseconds. */
  now?: () => number;
}

/** DS-L7/DS-D15 — `envelope` is what the forwarding hop adds beside the
 * method's params: `onBehalfOf`, built from the CALLING context (never from
 * the params), and on a mutation the `idempotencyKey` the owner journals its
 * receipt under. The forwarder puts it on the wire (PeerLink.request). */
export type DeviceForwarder = (
  device: string,
  method: string,
  params: unknown,
  ctx: CallerContext,
  /** Optional at the type since the landing of 2026-10-01: a wrapper (DS-4's
   * `forwardVia`) or a test may invoke a forwarder with no envelope, and
   * `withEnvelope` already takes `undefined` as "nothing to add". */
  envelope?: OutboundEnvelope,
) => Promise<unknown>;

/** C6-5/D35 — the subscription half of the `device?` convention: installs a
 * federated proxy (ref-counted upstream, re-snapshot on recovery) and returns
 * the upstream snapshot plus a dispose for this local subscriber — and, like a
 * local producer's `SubscriptionInstall.start`, a `start` this API calls once
 * its reply is sent: the proxy hands over what the upstream sent right behind
 * its open answer then (2026-10-01), since a frame emitted before the reply
 * has no subId the client can route. */
export type DeviceSubscriptionForwarder = (
  device: string,
  method: string,
  params: unknown,
  ctx: CallerContext,
  emit: (payload: unknown, kind?: "delta" | "snapshot") => void,
) => Promise<{ snapshot: unknown; dispose: () => void; start?: () => void }>;

/** PG-3b — a method's own say around ITS forward (`ProductApi.wrapForward`): run after the door's gates (scope,
 * locality, source-local) and before anything is carried, with the carry in hand. It may refuse (throw), order the
 * carry behind its own, or note what was carried; it never changes what is carried or who it is for. */
export type ForwardHook = (
  ctx: CallerContext,
  device: string,
  params: unknown,
  carry: () => Promise<unknown>,
) => Promise<unknown>;

/** PG-3b (the 3b review [4]) — a hook's carry: the forward once, a second call refused (a hook may order or refuse
 * what is carried, never carry it twice). */
function onceCarry(method: string, carry: () => Promise<unknown>): () => Promise<unknown> {
  let used = false;
  return () => {
    if (used)
      return Promise.reject(new Error(`a forward hook carries ${method} once; it was carried`));
    used = true;
    return carry();
  };
}

/** The slice of TokenService the API needs (keeps the dependency one-way). */
export interface TokenServiceLike {
  verify(token: string): {
    tokenId: string;
    scopes: Scope[];
    label: string;
    pluginId?: string;
    shellMain?: true;
    rendererParticipant?: RendererParticipantIdentity;
  } | null;
}

/** P4 — the dynamic-method router (ServiceRegistry): any "x."-prefixed method
 * routes here instead of the static METHODS table (§14.6 exact map). */
export interface DynamicRouterLike {
  kindOf(method: string): "call" | "subscription" | undefined;
  call(ctx: CallerContext, method: string, params: unknown): Promise<unknown>;
  subscribe(
    ctx: CallerContext,
    method: string,
    params: unknown,
    emit: (payload: unknown) => void,
  ): Promise<{ snapshot: unknown; dispose: () => void }>;
}

interface ConnState {
  authed: boolean;
  ctx: CallerContext | null;
  /** effective grant for THIS connection (a tailnet principal carries no
   * scopes field — the grant is connection state, not identity) */
  scopes: Scope[];
  /** non-null ⇒ the upgrade arrived on the secret route path with a verified
   * login header — the sidecar-proxied door */
  tailnetLogin: string | null;
  /** the sidecar-injected node id (v3+ sidecars only; T1 §1) — the caller's
   * transport-derived DEVICE identity. null on the same door means an older
   * sidecar proxied the request, never an anonymous caller. */
  tailnetNodeId: string | null;
  /** D1 (2026-10-01) — this connection's hello asked for the peer daemon's
   * kind and was admitted as `tailnet` because the transport did not show it
   * (no node id, an uncorrelated node, a row that is not a desktop). Logged
   * once; `reconsiderPeerClaims` closes the connection for a fresh hello when
   * the roster would admit it. */
  peerClaimDemoted: boolean;
  /** DS-D15 — an opaque id for this connection, minted at upgrade: the window
   * a forwarded call names when the grant carries no renderer participant. */
  connectionId: string;
  /** live subscriptions on this connection: subId → dispose. Every removal goes
   * through `removeSub`, so `subKeys` and `heldByKey` move with it. */
  subs: Map<string, () => void>;
  /** Item 476 (2026-11-16) — each live subscription's admission key
   * (`resolveSubscriptionAdmission`): subId → key, beside `subs`, so a removal
   * gives back the count of the key it was admitted under. */
  subKeys: Map<string, string>;
  /** Item 470 (2026-11-16) — subscriptions admitted and still opening (their
   * handler is out): each holds a slot from the check until its install takes
   * the slot as a `subs` entry, or its handler fails and gives it back.
   * *Item 476 (2026-11-16):* the slot is its key's, counted in `heldByKey`; this
   * stays the total of them, so `sum(heldByKey) = subs.size + pendingSubs`. */
  pendingSubs: number;
  /** Item 476 (2026-11-16) — per admission key, how many this connection holds:
   * installed plus still opening. A key is deleted when its count falls to
   * zero, so asks refused by their handler (a thing that does not exist) leave
   * no entry behind. */
  heldByKey: Map<string, number>;
  /** Item 467 (2026-11-16) — a refusal is logged once per burst: a storm of
   * refusals says one line and a later burst says its own. *Item 476
   * (2026-11-16):* per KEY, not per connection: under keys other feeds are
   * admitted all the time, so a flag any admission cleared would let one key
   * refused in a loop log at every ask. A key enters at a logged refusal and
   * leaves when it is admitted again or its count falls to zero. */
  refusedLogged: Set<string>;
  /** Item 476 (2026-11-16) — the methods this connection asked that the
   * admission table has no row for, each logged once (the census test says
   * there are none; the door never refuses for a missing row). */
  undeclaredLogged: Set<string>;
  /** Aborted by the socket's close, and only there, in the same turn that
   * disposes and clears `subs`: an install that resumes after an await reads it
   * to know the connection is gone (item 474). */
  abortController: AbortController;
  shellTransport: ShellProviderTransport;
  /** SP-1 — this connection's keepalive (`system.tick`), armed by its first
   * successful hello and cleared when it closes: one timer per connection. */
  tick: ReturnType<typeof setInterval> | null;
  /** Item 406 (S3) — the upgrade's mark (`classifyDoor`): this caller's hello is answered this
   * word and the door closes, before any credential is read. null: none. */
  refused: DoorRefusal | null;
  /** OB custody (C2) — the id this connection's paired `shell-main` principal carries (`ShellPairingDoor.holdId`),
   * held from its first pairing until it closes; null for a connection that never paired. */
  pairedTokenId: string | null;
}

/** Item 476 (2026-11-16) — the admission's answer: the key whose slot it
 * reserved, or the refusal to reply. */
type AdmissionVerdict =
  | { readonly admitted: true; readonly key: string }
  | { readonly admitted: false; readonly refusal: unknown };

/** Item 476 (2026-11-16) — who asks, as the admission table keys it: a plugin
 * principal's own id (an absent `pluginId` on `storage.settings` means that
 * plugin) and, at the federated site alone, the routed desktop. Nothing else of
 * the caller reaches a key. */
function subscriptionCaller(ctx: CallerContext, device?: string): SubscriptionCaller {
  const pluginId = ctx.principal.kind === "plugin" ? ctx.principal.id : undefined;
  return {
    ...(pluginId !== undefined ? { pluginId } : {}),
    ...(device !== undefined ? { device } : {}),
  };
}

/** Item 476 (2026-11-16) — the ONE give-back of a key's count: a reservation's
 * `finally` at each install site, and every removal of a live subscription
 * (`removeSub`: an unsubscribe, a `start` that threw, the close). A key is
 * deleted at zero, and leaves `refusedLogged` with it, so a key nobody holds
 * leaves no entry and its next refusal is a new burst. Never below zero: a
 * give-back for a key already gone is a no-op. */
function releaseKey(state: ConnState, key: string): void {
  const held = (state.heldByKey.get(key) ?? 0) - 1;
  if (held > 0) {
    state.heldByKey.set(key, held);
    return;
  }
  state.heldByKey.delete(key);
  state.refusedLogged.delete(key);
}

/** Item 476 (2026-11-16) — a reservation becomes a live subscription: its
 * `subs` entry, its key beside it, and its key's count taken again (the
 * reservation's `finally` gave the slot back in the same turn, nothing awaiting
 * between). */
function installSub(state: ConnState, subId: string, key: string, dispose: () => void): void {
  state.subs.set(subId, dispose);
  state.subKeys.set(subId, key);
  state.heldByKey.set(key, (state.heldByKey.get(key) ?? 0) + 1);
}

/** OB custody (C2) — a hello's params that say `clientKind: "shell-main"`, read before their shape is known. */
function isShellMainHello(params: unknown): params is Record<string, unknown> {
  return (
    typeof params === "object" &&
    params !== null &&
    (params as Record<string, unknown>)["clientKind"] === "shell-main"
  );
}

/** Item 476 (2026-11-16) — a live subscription removed whole: out of `subs` and
 * `subKeys`, its key's count given back, then disposed. The ledger moves before
 * the dispose runs, so a dispose that throws cannot leave a count behind. Every
 * removal goes through here. Answers whether there was one. */
function removeSub(state: ConnState, subId: string): boolean {
  const dispose = state.subs.get(subId);
  if (dispose === undefined) return false;
  state.subs.delete(subId);
  const key = state.subKeys.get(subId);
  if (key !== undefined) {
    state.subKeys.delete(subId);
    releaseKey(state, key);
  }
  dispose();
  return true;
}

export class ProductApi extends EventEmitter {
  private wss: WebSocketServer | null = null;
  private handlers = new Map<string, Handler>();
  private subHandlers = new Map<string, SubscriptionHandler>();
  private nextSubId = 1;
  private ownDeviceId: (() => string) | null = null;
  private forwarder: DeviceForwarder | null = null;
  private subForwarder: DeviceSubscriptionForwarder | null = null;
  private readonly forwardHooks = new Map<string, ForwardHook>();
  private dynamicRouter: DynamicRouterLike | null = null;
  private readonly shellProvider = new ShellProviderBroker();
  /** VT-3 — hears each registered method's time from arrival to reply (`observeRequests`); null until asked */
  private requestObserver: ((method: string, ms: number) => void) | null = null;
  /** live authed connections — the §15.4 revocation path closes by principal */
  private readonly liveConns = new Set<{ ws: WebSocket; state: ConnState }>();
  /** PG-1c — per connection, its phone subscriptions that can resync */
  private readonly holds = new WeakMap<WebSocket, Map<string, Hold>>();

  /** §15.4 — sever every connection whose principal IS this plugin: leases are
   * already revoked by the caller, so a reconnect dies at hello; live subs die
   * with the socket. */
  dropPluginConnections(pluginId: string): number {
    let dropped = 0;
    for (const conn of [...this.liveConns]) {
      const principal = conn.state.ctx?.principal;
      if (principal?.kind === "plugin" && principal.id === pluginId) {
        conn.ws.terminate();
        this.liveConns.delete(conn);
        dropped += 1;
      }
    }
    return dropped;
  }

  /** D1 (2026-10-01) — the roster moved: a connection whose hello asked for
   * the peer kind and was demoted (`peerClaimDemoted`) is CLOSED when its node
   * now correlates to a desktop (`correlateNodeId` + `isDocHost`), so its
   * client dials again and its next hello is minted the peer it is. The race
   * this closes: a desktop's PeerLink re-dials within a second of a restart,
   * often before this daemon's roster has the dialler's slice, and the
   * connection's principal is fixed at hello — demoted then, the link would
   * stay `tailnet` (its forwards refused as a non-peer's envelope, its replays
   * refused the peer's doors) for as long as it stood. A connection with no
   * node id can never be admitted and is left alone. Returns how many closed;
   * the daemon calls it on every roster change. */
  reconsiderPeerClaims(): number {
    let closed = 0;
    for (const conn of [...this.liveConns]) {
      const { state } = conn;
      if (!state.peerClaimDemoted || state.tailnetNodeId === null) continue;
      // still the demoted claim: a later hello on the socket (a verified
      // token wins on either door) made it something else
      if (state.ctx?.principal.kind !== "tailnet") continue;
      const derived = this.opts.correlateNodeId?.(state.tailnetNodeId);
      if (derived === undefined || this.opts.isDocHost?.(derived) !== true) continue;
      state.peerClaimDemoted = false; // one close per demotion, however often the roster moves
      this.logger.info(
        "fieldd.product_api.peer_claim_rehello",
        "The roster now shows a demoted peer claim's node as a desktop; its connection closes for a fresh hello",
        { nodeId: state.tailnetNodeId, deviceId: derived },
      );
      // 1012 "service restart": the client's reconnect is the re-hello
      conn.ws.close(1012, "peer admitted: hello again");
      closed += 1;
    }
    return closed;
  }

  /** A revoked window bearer must lose its already-authenticated socket too.
   * TokenService blocks reconnects; this closes the live half immediately. */
  dropTokenConnections(tokenId: string): number {
    let dropped = 0;
    for (const conn of [...this.liveConns]) {
      const principal = conn.state.ctx?.principal;
      if (
        (principal?.kind === "local-token" ||
          principal?.kind === "shell-main" ||
          principal?.kind === "plugin") &&
        principal.tokenId === tokenId
      ) {
        conn.ws.terminate();
        this.liveConns.delete(conn);
        dropped += 1;
      }
    }
    return dropped;
  }

  /** Item 406 (S3) — Remove's third step (`DeviceRemoval`): every connection the sidecar delivered
   * from one of these nodes closes, its hello said or not yet (a refused phone's product sockets,
   * as `dropTokenConnections` closes a revoked window's). Its client dials again and hears the
   * removed word at its hello. Returns how many closed. */
  dropNodeConnections(nodeIds: readonly string[]): number {
    const nodes = new Set(nodeIds);
    let dropped = 0;
    for (const conn of [...this.liveConns]) {
      const nodeId = conn.state.tailnetNodeId;
      if (nodeId === null || !nodes.has(nodeId)) continue;
      conn.ws.terminate();
      this.liveConns.delete(conn);
      dropped += 1;
    }
    return dropped;
  }

  /** P4 — arm the x.* dynamic-method path (the ServiceRegistry). */
  setDynamicRouter(router: DynamicRouterLike): void {
    this.dynamicRouter = router;
  }

  callShellProvider(
    ctx: CallerContext,
    method: ShellClientProviderMethod,
    params: unknown,
  ): Promise<unknown> {
    return this.shellProvider.call(ctx, method, params);
  }

  captureArtifactPreview(
    params: ShellWebContentsCaptureArtifactPreviewParams,
  ): Promise<ShellWebContentsCaptureArtifactPreviewResult> {
    return this.shellProvider.callInternal(
      "shell.webcontents.captureArtifactPreview",
      params,
    ) as Promise<ShellWebContentsCaptureArtifactPreviewResult>;
  }

  requestRendererReplacement(
    params: import("@vibefield/contracts").ShellRendererRequestReplacementParams,
  ): Promise<import("@vibefield/contracts").ShellRendererRequestReplacementResult> {
    return this.shellProvider.callInternal("shell.renderer.requestReplacement", params) as Promise<
      import("@vibefield/contracts").ShellRendererRequestReplacementResult
    >;
  }

  artifactPreviewCaptureAvailable(): boolean {
    return this.shellProvider.provides("shell.webcontents.captureArtifactPreview");
  }

  /** AP-2 (2026-12-03) — one dealt icon drawn by the shell (`shell.icons.draw`). Internal, like the capture door: only
   * fieldd's dealt-icon service enters, with an explicit fieldd caller. */
  drawDealtIcon(
    params: import("@vibefield/contracts").ShellIconsDrawParams,
  ): Promise<import("@vibefield/contracts").ShellIconsDrawResult> {
    return this.shellProvider.callInternal("shell.icons.draw", params) as Promise<
      import("@vibefield/contracts").ShellIconsDrawResult
    >;
  }

  dealtIconDrawAvailable(): boolean {
    return this.shellProvider.provides("shell.icons.draw");
  }

  /** IN-3 (2026-12-04) — tell the shell an installed thing's title moved, or that it was removed
   * (`shell.apps.retitled`, `shell.apps.gone`). Internal: only fieldd's installed-apps follower enters. */
  tellInstalledApp(
    method: "shell.apps.retitled" | "shell.apps.gone",
    params:
      | import("@vibefield/contracts").ShellAppsRetitledParams
      | import("@vibefield/contracts").ShellAppsGoneParams,
  ): Promise<import("@vibefield/contracts").ShellAppsToldResult> {
    return this.shellProvider.callInternal(method, params) as Promise<
      import("@vibefield/contracts").ShellAppsToldResult
    >;
  }

  installedAppsTellable(): boolean {
    return this.shellProvider.provides("shell.apps.gone");
  }

  /** Item 588 (2026-11-19): told when a shell newly registers, so a capture owed while none could draw is drawn.
   * Internal, like the capture door; answers its own stop. */
  onShellRegistered(listener: () => void): () => void {
    return this.shellProvider.onRegistered(listener);
  }

  /** Show a path in the OS file manager — internal, like the capture door:
   * only fieldd's own services enter (the agent distribution service for a
   * path its inventory holds; GT-7's terminal service for the overlay path the
   * floor reports), with an explicit fieldd caller. */
  revealPath(
    params: import("@vibefield/contracts").ShellRevealPathParams,
  ): Promise<import("@vibefield/contracts").ShellRevealPathResult> {
    return this.shellProvider.callInternal("shell.revealPath", params) as Promise<
      import("@vibefield/contracts").ShellRevealPathResult
    >;
  }

  revealPathAvailable(): boolean {
    return this.shellProvider.provides("shell.revealPath");
  }

  /** GT-8a — a terminal link's web half: the default browser, for a URL the
   * `terminal.link.open` door has already classified (terminal-links.ts).
   * Internal, like revealPath: main sees fieldd, never the renderer that
   * clicked. */
  openLink(
    params: import("@vibefield/contracts").ShellOpenLinkParams,
  ): Promise<import("@vibefield/contracts").ShellOpenLinkResult> {
    return this.shellProvider.callInternal("shell.openLink", params) as Promise<
      import("@vibefield/contracts").ShellOpenLinkResult
    >;
  }

  /** MA-D16 (2026-11-24) — a made app's local view, opened as a file in the
   * default browser: `artifact.open`'s road on a desktop with no linked login.
   * Internal, like openLink: main sees fieldd, never the window that asked,
   * and it is told the app and its page's digest, never a path. */
  openMadeApp(
    params: import("@vibefield/contracts").ShellOpenMadeAppParams,
  ): Promise<import("@vibefield/contracts").ShellOpenMadeAppResult> {
    return this.shellProvider.callInternal("shell.openMadeApp", params) as Promise<
      import("@vibefield/contracts").ShellOpenMadeAppResult
    >;
  }

  /** IN-2 (2026-12-03) — an app in a window of its own on this Mac: where `openLink` handed the browser an app's
   * URL, main opens (or brings forward) the app's window, on its own partition and through the page proxy (DS-9).
   * Internal, like openLink: main sees fieldd, never the window that pressed. */
  openAppWindow(
    params: import("@vibefield/contracts").ShellOpenAppWindowParams,
  ): Promise<import("@vibefield/contracts").ShellOpenAppWindowResult> {
    return this.shellProvider.callInternal("shell.openAppWindow", params) as Promise<
      import("@vibefield/contracts").ShellOpenAppWindowResult
    >;
  }

  /** GT-7 — a native open dialog for one file, locked to one purpose.
   * Internal: only the terminal service enters, and it reads the file the user
   * picked — main returns a path, never bytes. */
  pickFile(
    params: import("@vibefield/contracts").ShellDialogPickFileParams,
  ): Promise<import("@vibefield/contracts").ShellDialogPickFileResult> {
    return this.shellProvider.callInternal("shell.dialog.pickFile", params) as Promise<
      import("@vibefield/contracts").ShellDialogPickFileResult
    >;
  }

  /** GT-7 — a native save dialog, locked to one purpose; the terminal service
   * writes where it says. */
  saveFile(
    params: import("@vibefield/contracts").ShellDialogSaveFileParams,
  ): Promise<import("@vibefield/contracts").ShellDialogSaveFileResult> {
    return this.shellProvider.callInternal("shell.dialog.saveFile", params) as Promise<
      import("@vibefield/contracts").ShellDialogSaveFileResult
    >;
  }

  // DT-1 — the SurfaceService's typed doors to the main-side authority. Like
  // the capture door, these are deliberately not ProductAPI methods: only the
  // fieldd service enters, with an explicit fieldd caller (policy — scopes,
  // audit, idempotency — has already run in the service).
  surfacesEnumerate(
    params: import("@vibefield/contracts").ShellSurfacesEnumerateParams,
  ): Promise<import("@vibefield/contracts").ShellSurfacesEnumerateResult> {
    return this.shellProvider.callInternal("shell.surfaces.enumerate", params) as Promise<
      import("@vibefield/contracts").ShellSurfacesEnumerateResult
    >;
  }

  surfacesMint(
    params: import("@vibefield/contracts").ShellSurfacesMintParams,
  ): Promise<import("@vibefield/contracts").ShellSurfacesMintResult> {
    return this.shellProvider.callInternal("shell.surfaces.mint", params) as Promise<
      import("@vibefield/contracts").ShellSurfacesMintResult
    >;
  }

  surfacesRelease(
    params: import("@vibefield/contracts").ShellSurfacesReleaseParams,
  ): Promise<import("@vibefield/contracts").ShellSurfacesReleaseResult> {
    return this.shellProvider.callInternal("shell.surfaces.release", params) as Promise<
      import("@vibefield/contracts").ShellSurfacesReleaseResult
    >;
  }

  /** EY-2 (2b, 2026-11-19) — the pages room's door to main's broker: one checked command of a run's, in a read or act
   * window, under the method's own deadline. Answers a ShellSurfacesControlResult, which the room reads. */
  surfacesControl(
    params: import("@vibefield/contracts").ShellSurfacesControlParams,
  ): Promise<unknown> {
    return this.shellProvider.callInternal("shell.surfaces.control", params);
  }

  /** Only the simulator room can send checked gestures for a granted desk object. */
  simulatorControl(
    params: import("@vibefield/contracts").ShellSimulatorControlParams,
    signal?: AbortSignal,
  ): Promise<unknown> {
    return this.shellProvider.callInternal("shell.surfaces.simulatorControl", params, signal);
  }

  /** PT-S2 (R11) — the attach's device list: this Mac's simulator devices, redacted in main. */
  surfacesSimulatorDevices(
    params: import("@vibefield/contracts").ShellSurfacesSimulatorDevicesParams,
  ): Promise<import("@vibefield/contracts").ShellSurfacesSimulatorDevicesResult> {
    return this.shellProvider.callInternal("shell.surfaces.simulatorDevices", params) as Promise<
      import("@vibefield/contracts").ShellSurfacesSimulatorDevicesResult
    >;
  }

  surfaceAuthorityAvailable(): boolean {
    return this.shellProvider.provides("shell.surfaces.mint");
  }

  /** The dynamic execution tail: the router owns gating and validation; this
   * owns only the wire protocol (subId minting + delta frames, P5 shape). */
  private async executeDynamic(
    ws: WebSocket,
    state: ConnState,
    id: unknown,
    method: string,
    params: unknown,
    reply: (v: unknown) => void,
    // DS-2b — this CALL's context: a peer's recorded provenance rides it
    callCtx?: CallerContext,
  ): Promise<void> {
    const router = this.dynamicRouter;
    const ctx = callCtx ?? state.ctx;
    if (router === null || !ctx) return;
    const kind = router.kindOf(method);
    if (kind === undefined) {
      reply(this.err(id, "NOT_FOUND", `no provider for ${method}`, false, undefined, -32601));
      return;
    }
    if (kind === "subscription") {
      // Item 476 — a plugin-provided method is admitted by the table's plugin
      // entry: the method is its key, bounded on this connection
      const admission = this.subscriptionAdmissionRefusal(
        state,
        id,
        method,
        params,
        subscriptionCaller(ctx),
      );
      if (!admission.admitted) {
        reply(admission.refusal);
        return;
      }
      const { key } = admission;
      const subId = `ps-${this.nextSubId++}`;
      let active = true;
      const emit = (payload: unknown) => {
        if (active && ws.readyState === WS_OPEN)
          this.sendBounded(ws, {
            jsonrpc: "2.0",
            method: `${method}.delta`,
            params: { subId, payload },
          });
      };
      // Item 470 — the check reserved this slot; it is held while the provider
      // opens, and handed to the install below in the same turn (never counted
      // twice), or given back if the provider throws
      let opened: { snapshot: unknown; dispose: () => void };
      try {
        opened = await router.subscribe(ctx, method, params, emit);
      } finally {
        state.pendingSubs -= 1;
        releaseKey(state, key);
      }
      const { snapshot, dispose } = opened;
      // Item 474 — the connection closed while the provider was out: its close
      // has already disposed and cleared `subs`, so nothing would ever dispose
      // this one. It is let go now, and nothing is installed (item 476: the
      // `finally` above gave its key's count back; it never takes one)
      if (state.abortController.signal.aborted) {
        active = false;
        dispose();
        return;
      }
      installSub(state, subId, key, () => {
        active = false;
        dispose();
      });
      reply({ jsonrpc: "2.0", id, result: { subId, snapshot } });
      return;
    }
    const result = await router.call(ctx, method, params);
    reply({ jsonrpc: "2.0", id, result });
  }

  /** DS-2 — every keyed forwarded mutation this daemon OWNS runs through it:
   * applied once per {calling peer, key}; a retry reads the outcome. */
  private readonly ownerReceipts: OwnerForwardJournal;
  private readonly logger: Logger;
  /** SP-1 — the keepalive's interval, and every live keepalive timer */
  readonly tickIntervalMs: number;
  private readonly ticks = new Set<ReturnType<typeof setInterval>>();
  /** OB custody (C2) — a `sealed` door's pairing (what the daemon handed it, and its verifier); null at `files` */
  private readonly sealed: { door: ShellPairingDoor; verifier: ShellPairingVerifier } | null;
  /** OB custody (C2) — the port this door is bound to, which a pairing's MAC is made over; null until `listen` */
  private boundPort: number | null = null;

  constructor(private readonly opts: ProductApiOptions) {
    super();
    this.logger = opts.logger ?? createNoopLogger();
    const door = opts.shellPairing;
    this.sealed =
      door === undefined
        ? null
        : {
            door,
            verifier: new ShellPairingVerifier({
              secretHex: door.secretHex,
              bootId: door.bootId,
              // the daemon's configured user, or the empty string when it has none (the recipe's own rule)
              userId: opts.userId ?? "",
              ...(door.now !== undefined ? { now: door.now } : {}),
            }),
          };
    this.tickIntervalMs = opts.tickIntervalMs ?? PRODUCT_API_LIMITS.TICK_INTERVAL_MS;
    this.ownerReceipts =
      opts.forwardReceipts ??
      new OwnerForwardJournal({ device: () => this.ownDeviceId?.() ?? "unknown" });
  }

  /** C5/D35 — arm the `device?` routing pair (set post-construction: PeerLink
   * and DeviceService are built after the api). A call whose params carry a
   * foreign `device` forwards WHOLE over PeerLink — the LOCAL scope check runs
   * first, so local restrictions never launder through a peer; the remote end
   * enforces its own. `device` = own id strips and serves locally. Un-armed ⇒
   * `device` is inert extra params (tolerant reader). C6-5: `subForwarder`
   * arms the subscription half (the federated proxy); without it, a device on
   * a subscription keeps the honest refusal. */
  setDeviceRouting(
    ownDeviceId: () => string,
    forwarder: DeviceForwarder,
    subForwarder?: DeviceSubscriptionForwarder,
  ): void {
    this.ownDeviceId = ownDeviceId;
    this.forwarder = forwarder;
    this.subForwarder = subForwarder ?? null;
  }

  /** PG-3b — the hook around one method's forward (`ForwardHook`): `agent.reportShown`'s home check and order. A
   * call-and-answer READ that forwards only (the 3b review [4]): never a subscription (the proxy carries those), a
   * local method (it never forwards) or a keyed mutation (its receipt is the door's to bind, until one needs a hook).
   * One hook per method; the hook's carry runs once (`onceCarry`). */
  wrapForward(method: string, hook: ForwardHook): void {
    const def = this.lookup(method);
    if (def.subscription) throw new Error(`a subscription forwards through the proxy: ${method}`);
    if (def.locality === "local") throw new Error(`a local method never forwards: ${method}`);
    if (isKeyedForward(def)) throw new Error(`a keyed mutation takes no forward hook: ${method}`);
    if (this.forwardHooks.has(method)) throw new Error(`a forward hook is already set: ${method}`);
    this.forwardHooks.set(method, hook);
  }

  /** PG-3b — carry a READ this daemon sends of its own accord for a client (a closing reader's empty
   * `agent.reportShown`, a re-dial's replay), as the door would carry that client's own call: the same forwarder,
   * the same provenance (`onBehalfOf` from the client's context, DS-L7). Only for a method that set a forward hook
   * (the 3b review [4]): its hook is what judged, at the client's own call, that the client may report through
   * here, so this path carries nothing that check never saw. */
  forwardFor(
    ctx: CallerContext,
    device: string,
    method: string,
    params: unknown,
  ): Promise<unknown> {
    this.lookup(method);
    if (!this.forwardHooks.has(method))
      throw new Error(`forwardFor carries only a method with a forward hook: ${method}`);
    const forwarder = this.forwarder;
    if (forwarder === null)
      return Promise.reject(
        new RpcCallError("UNAVAILABLE", "device routing is not armed", true, {
          service: "peer-link",
          device,
          state: "starting",
        }),
      );
    return forwarder(device, method, params, ctx, { onBehalfOf: this.provenance(ctx) });
  }

  /** DS-L7 — who a call this daemon forwards is for, from the CALLING context (a peer's relayed call restates what
   * that peer said); never from params. F1b — the phone behind it is named by the device this door's own roster
   * correlates its node to (the same correlation the hello reads). */
  private provenance(ctx: CallerContext): ReturnType<typeof forwardProvenance> {
    return forwardProvenance(ctx, {
      deviceId: this.ownDeviceId?.() ?? "",
      userId: this.opts.userId,
      correlateNodeId: this.opts.correlateNodeId,
    });
  }

  /** VT-3 — fieldd's own vitals hear how long each request took to its reply: the method's registered name and a
   * duration, nothing of its parameters or its caller. One observer; a name no handler is registered for is never
   * passed on (it is the caller's text). */
  observeRequests(observer: ((method: string, ms: number) => void) | null): void {
    this.requestObserver = observer;
  }

  register(method: string, handler: Handler): void {
    const def = this.lookup(method);
    if (def.subscription)
      throw new Error(`subscription method needs registerSubscription: ${method}`);
    this.handlers.set(method, handler);
  }

  registerSubscription(method: string, handler: SubscriptionHandler): void {
    const def = this.lookup(method);
    if (!def.subscription) throw new Error(`not a subscription method in the registry: ${method}`);
    this.subHandlers.set(method, handler);
  }

  private lookup(method: string): MethodDef {
    const def = METHODS.find((m) => m.method === method && m.surface === "product");
    if (!def)
      throw new Error(`method not in the registry (D36 — unregistered doesn't ship): ${method}`);
    return def;
  }

  async listen(): Promise<number> {
    const wss = new WebSocketServer({
      port: this.opts.port,
      host: "127.0.0.1",
      maxPayload: PRODUCT_WS_MAX_INBOUND_BYTES,
      // SP-L7 (DS wave 2 landing, 2026-10-01): the keepalive is BIDIRECTIONAL —
      // the sidecar reaps each direction of a served WebSocket on its own clock,
      // so the door's `system.tick` keeps door→phone alive and the kit's
      // protocol PING keeps phone→door alive. `ws` pongs by default; this is the
      // explicit pin (door-tick.test.ts has the row that trips if it goes).
      autoPong: true,
    });
    this.wss = wss;
    wss.on("connection", (ws, req) => this.onConnection(ws, req));
    wss.once("close", () => {
      if (this.wss === wss) this.wss = null;
    });
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        wss.off("listening", onListening);
        wss.off("error", onError);
        wss.off("close", onClose);
        fn();
      };
      const onListening = () => finish(resolve);
      const onError = (error: Error) => finish(() => reject(error));
      const onClose = () =>
        finish(() => reject(new Error("Product API closed before it started listening")));
      wss.once("listening", onListening);
      wss.once("error", onError);
      wss.once("close", onClose);
    });
    const addr = wss.address();
    if (typeof addr !== "object" || !addr)
      throw new Error("Product API closed before startup completed");
    this.boundPort = addr.port;
    return addr.port;
  }

  private onConnection(ws: WebSocket, req: IncomingMessage): void {
    /** the connection once it is this door's: null for one refused below */
    let admitted: ConnState | null = null;
    // FIRST, ahead of the refusals below. `ws` answers a frame it cannot take
    // (over `maxPayload`, malformed, unmasked) with its own close code (1009,
    // 1002) and then emits "error" on the socket, a refused one included until
    // its close completes. With nobody listening Node throws that error, and one
    // frame from a caller nobody authenticated ended the daemon. The close is
    // already sent: this only hears it. A caller that said hello is one of ours,
    // so its line is there to be found; anybody can dial, so the rest is debug's
    // and cannot push the log's history out.
    ws.on("error", (error: Error & { code?: unknown }) => {
      const reason = typeof error.code === "string" ? error.code : error.name;
      this.logger[admitted?.authed === true ? "info" : "debug"](
        "fieldd.product_api.frame_refused",
        "A client sent a frame its connection cannot take; the connection closes",
        { reason, ...(admitted !== null ? { connectionId: admitted.connectionId } : {}) },
      );
    });
    const origin = req.headers.origin;
    if (origin !== undefined && !(this.opts.allowedOrigins ?? []).includes(origin)) {
      ws.close(1008, "origin not allowed");
      return;
    }
    const door = this.classifyDoor(req);
    if (door === "reject") {
      // a wrong/partial secret path, or the secret path without an identity
      // header — probing or a misconfigured proxy; nothing to negotiate
      ws.close(1008, "unauthorized");
      return;
    }
    const identity = {};
    const shellTransport: ShellProviderTransport = {
      identity,
      notify: (method, params) => this.sendBounded(ws, { jsonrpc: "2.0", method, params }),
    };
    const state: ConnState = {
      authed: false,
      ctx: null,
      scopes: [],
      tailnetLogin: door?.login ?? null,
      tailnetNodeId: door?.nodeId ?? null,
      peerClaimDemoted: false,
      connectionId: `conn_${randomBytes(9).toString("base64url")}`,
      subs: new Map(),
      subKeys: new Map(),
      pendingSubs: 0,
      heldByKey: new Map(),
      refusedLogged: new Set(),
      undeclaredLogged: new Set(),
      abortController: new AbortController(),
      shellTransport,
      tick: null,
      refused: door?.refused ?? null,
      pairedTokenId: null,
    };
    admitted = state;
    const conn = { ws, state };
    this.liveConns.add(conn);
    ws.on("message", (raw) => {
      // nothing awaits a message: a throw no arm below answers would be an
      // unhandled rejection, which ends the daemon. It costs this connection.
      this.onMessage(ws, state, raw.toString()).catch((error: unknown) => {
        this.logger.error(
          "fieldd.product_api.message_failed",
          "A message's handling threw past its own answers; its connection closes",
          error,
          { connectionId: state.connectionId },
        );
        ws.close(1011, "internal error");
      });
    });
    ws.on("close", () => {
      this.liveConns.delete(conn);
      this.disarmTick(state);
      state.abortController.abort();
      this.shellProvider.withdraw(state.shellTransport);
      this.closeSubscriptions(state);
      this.holds.delete(ws);
      this.opts.onConnectionClosed?.(state.connectionId);
      // OB custody (C2) — a paired connection's id goes with it
      if (state.pairedTokenId !== null) {
        this.sealed?.door.releaseId(state.pairedTokenId);
        state.pairedTokenId = null;
      }
    });
  }

  /** Which door did this upgrade come through? null = the ordinary local door
   * (token-gated; any Tailscale-* headers are IGNORED — a same-uid local
   * caller can type headers but cannot know the route secret). An identity
   * object = the sidecar-proxied door, with item 406's mark (`refusalAt`).
   * "reject" = drop the socket. */
  private classifyDoor(
    req: IncomingMessage,
  ): { login: string; nodeId: string | null; refused: DoorRefusal | null } | null | "reject" {
    const secret = this.opts.tailnetPathSecret;
    const path = req.url ?? "/";
    if (secret === undefined || secret.length === 0) return null;
    if (!path.startsWith("/t/")) return null;
    const candidate = path.slice(3).split(/[/?#]/, 1)[0] ?? "";
    const a = Buffer.from(candidate);
    const b = Buffer.from(secret);
    const match = a.length === b.length && timingSafeEqual(a, b);
    if (!match) return "reject";
    const login = req.headers["tailscale-user-login"];
    // The sidecar strips inbound Tailscale-* then injects verified values, so
    // on the secret path these headers are trustworthy. login is REQUIRED (a
    // tagged node / WhoIs miss arrives headerless and has no identity to
    // grant); the node id arrives only from v3+ sidecars (T1 §1) — absent
    // means an older proxy, so it stays optional through the fleet upgrade.
    if (typeof login !== "string" || login.length === 0) return "reject";
    const nodeHeader = req.headers["tailscale-node-id"];
    const nodeId = typeof nodeHeader === "string" && nodeHeader.length > 0 ? nodeHeader : null;
    return { login, nodeId, refused: this.refusalAt(login, nodeId) };
  }

  /** Item 406 (S3; VF-PM's Q-PM5, Q-PM6) — the refusal this door holds for a tailnet caller, judged
   * at the upgrade from the transport's facts alone, on the secret path where they are the
   * sidecar's (never a caller's): a node Remove refused hears the removed word; while any refusal
   * stands, a caller of the LINKED login the sidecar named no node for hears its own word, since
   * the node is the one fact that tells this account's devices apart and so the door can tell it
   * neither from the removed phone nor that it is it. Another login is a guest, as it always was
   * (never one of this account's devices), and so is every login on an unlinked desktop. */
  private refusalAt(login: string, nodeId: string | null): DoorRefusal | null {
    if (nodeId !== null)
      return this.opts.isRefusedNode?.(nodeId) === true ? DEVICE_REFUSALS.REASON_REMOVED : null;
    const linked = this.opts.getLinkedLogin?.() ?? null;
    return linked !== null && login === linked && this.opts.refusalsStand?.() === true
      ? DEVICE_REFUSALS.REASON_UNIDENTIFIED
      : null;
  }

  private async onMessage(ws: WebSocket, state: ConnState, raw: string): Promise<void> {
    let parsedFrame: unknown;
    try {
      parsedFrame = JSON.parse(raw);
    } catch {
      this.sendBounded(ws, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "parse error" },
      });
      return;
    }
    // JSON, but no request: `null`, a number, a string, a batch (this door has none)
    if (parsedFrame === null || typeof parsedFrame !== "object" || Array.isArray(parsedFrame)) {
      this.sendBounded(ws, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "invalid request" },
      });
      return;
    }
    const msg = parsedFrame as Record<string, unknown>;
    const id = msg["id"];
    // never `String(…)` of what a caller sent: an object can refuse the conversion and throw
    const method = typeof msg["method"] === "string" ? msg["method"] : "";
    const params = msg["params"];
    const arrivedAt = performance.now();
    const reply = (v: unknown, track?: WriteTrack) => {
      if (id !== undefined && id !== null) {
        const observer = this.requestObserver;
        if (observer !== null && (this.handlers.has(method) || this.subHandlers.has(method))) {
          try {
            observer(method, performance.now() - arrivedAt);
          } catch {
            // a measure never costs a caller its reply
          }
        }
        this.sendBounded(ws, v, track);
      }
    };

    if (method === "system.hello") {
      // full contract hello: shape-validated, version-gated (mirrors field-native)
      const asked = Hello.safeParse(params);
      // OB custody (C2) — at a `sealed` door, a `shell-main` hello whose credential alone has no shape is the pairing's
      // own "shape" failure, not a malformed hello: it parses without the credential, and the sealed arm below hands
      // the credential as it came to the verifier, which refuses it in a bad token's words. Every other malformed
      // hello, and every hello at a `files` door, is answered as before.
      const bare =
        !asked.success && this.sealed !== null && isShellMainHello(params)
          ? Hello.safeParse({ ...params, credential: undefined })
          : null;
      const parsed = bare?.success ? bare : asked;
      const unshaped =
        bare?.success && isShellMainHello(params) ? { credential: params["credential"] } : null;
      if (!parsed.success) {
        reply(this.err(id, "PRECONDITION_FAILED", "malformed hello", false));
        ws.close(1008, "bad hello");
        return;
      }
      const oursMajor = CONTRACTS_VERSION.split(".")[0];
      if (String(parsed.data.contractsVersion).split(".")[0] !== oursMajor) {
        // EL7 (WP12 L2a): this refusal goes out BEFORE the credential is checked, so it carries no server
        // details — an unauthenticated caller learns only that the major differs
        reply(this.err(id, "INCOMPATIBLE", "contracts major mismatch", false));
        ws.close(1008, "incompatible");
        return;
      }
      // Item 406 (S3; VF-PM's Q-PM5, Q-PM6) — a caller the upgrade marked (`refusalAt`) hears its
      // typed word and the door closes, BEFORE the verified-token arm below, which otherwise wins
      // on either door: no credential a removed phone carries buys it a grant. The word is the
      // client's to read (a close before an answer is silent to the kit); the close is the door's.
      if (state.refused !== null) {
        const reason = state.refused;
        reply(this.err(id, "UNAUTHORIZED", DOOR_REFUSAL_MESSAGES[reason], false, { reason }));
        ws.close(1008, reason);
        return;
      }
      // Item 430 (James's pick, 2026-11-14T23:06:40.956Z; VF-PM 23:12:22Z) — WHILE A REFUSAL STANDS,
      // A NODE THIS DESKTOP HAS NOT SEEN WAITS FOR THE DEVICE LIST, before any arm below can admit it
      // (a credential's included: a phone registered again may still hold one). The door is keyed by
      // node, and only a registry pass carries a refused phone's NEW node into the refusals, so the
      // hello asks for one (`confirmNode`, bounded): refused → the removed word; seen → on as today;
      // not listed, or the bound out → UNAVAILABLE {devices, confirming}, retryable, and the door
      // closes: nothing unadmitted is kept open. Another login is a guest and never waits.
      if (
        state.tailnetLogin !== null &&
        state.tailnetNodeId !== null &&
        this.opts.confirmNode !== undefined &&
        state.tailnetLogin === (this.opts.getLinkedLogin?.() ?? null) &&
        this.opts.refusalsStand?.() === true
      ) {
        const verdict = await this.opts.confirmNode(state.tailnetNodeId);
        if (verdict === "refused") {
          const reason = DEVICE_REFUSALS.REASON_REMOVED;
          reply(this.err(id, "UNAUTHORIZED", DOOR_REFUSAL_MESSAGES[reason], false, { reason }));
          ws.close(1008, reason);
          return;
        }
        if (verdict === "unseen") {
          reply(
            this.err(id, "UNAVAILABLE", "this device is being confirmed", true, {
              service: "devices",
              state: "confirming",
            }),
          );
          ws.close(1013, "confirming");
          return;
        }
      }
      // DS-D15 — the connection's provenance, fixed at hello and carried on
      // every principal's context: read only to say who a call is for when
      // this daemon forwards it, never by a gate.
      const connection: { id: string; helloClientKind: ClientKind } = {
        id: state.connectionId,
        helloClientKind: parsed.data.clientKind,
      };
      const token = parsed.data.credential;
      // OB custody (C2) — at a `sealed` door a hello that says `shell-main` PAIRS (`ShellPairingDoor`), and is
      // never looked up as a bearer: no token makes a shell there, whatever it would verify as.
      const sealed = this.sealed;
      const pairs = sealed !== null && parsed.data.clientKind === "shell-main";
      const grant = !pairs && typeof token === "string" ? this.opts.tokens.verify(token) : null;
      /** the ack's proof that this daemon holds the pairing secret; a paired hello's alone */
      let serverMac: string | undefined;
      if (sealed !== null && parsed.data.clientKind === "shell-main") {
        // On loopback alone, as the bearer made a shell on loopback alone: the shell never comes through the
        // sidecar's door, and the port under its MAC is this listener's own. The verifier checks in the spec's order
        // (the shape, this boot, the clock's window, the nonce, the MAC in constant time). Every failure, a string
        // credential and a missing one among them, is answered as a bad token is: the same words, no detail, 1008.
        let verdict: ShellPairingVerdict | null = null;
        if (state.tailnetLogin === null && this.boundPort !== null)
          verdict = sealed.verifier.verify(
            unshaped === null ? token : unshaped.credential,
            this.boundPort,
          );
        if (verdict === null || !verdict.ok) {
          this.logger.debug(
            "fieldd.product_api.shell_pairing_refused",
            "A shell-main hello did not pair at this sealed door",
            { reason: verdict === null ? "door" : verdict.reason },
          );
          reply(this.err(id, "UNAUTHORIZED", "invalid token", false));
          ws.close(1008, "unauthorized");
          return;
        }
        serverMac = verdict.serverMac;
        // the principal's id: held in the token id space with no bearer behind it, until this connection closes
        const tokenId = state.pairedTokenId ?? sealed.door.holdId();
        state.pairedTokenId = tokenId;
        state.authed = true;
        state.scopes = [...sealed.door.scopes];
        state.ctx = {
          principal: { kind: "shell-main", tokenId, scopes: [...sealed.door.scopes] },
          transport: "ws-loopback",
          receivedAt: Date.now(),
          clientKind: parsed.data.clientKind,
          signal: state.abortController.signal,
          connection,
        };
      } else if (grant) {
        // a verified token is a real local grant — it wins on either door.
        // P4: a plugin-bound grant derives the {kind:"plugin"} principal (D20
        // — identity comes from the mint, never from the caller's claims).
        state.authed = true;
        state.scopes = grant.scopes;
        state.ctx = {
          principal:
            grant.pluginId !== undefined
              ? {
                  kind: "plugin",
                  id: grant.pluginId,
                  scopes: grant.scopes,
                  tokenId: grant.tokenId,
                }
              : grant.shellMain === true &&
                  parsed.data.clientKind === "shell-main" &&
                  state.tailnetLogin === null
                ? { kind: "shell-main", tokenId: grant.tokenId, scopes: grant.scopes }
                : {
                    kind: "local-token",
                    tokenId: grant.tokenId,
                    scopes: grant.scopes,
                    ...(grant.rendererParticipant === undefined
                      ? {}
                      : { rendererParticipant: { ...grant.rendererParticipant } }),
                  },
          transport: state.tailnetLogin !== null ? "ws-tailnet" : "ws-loopback",
          receivedAt: Date.now(),
          clientKind: parsed.data.clientKind, // §11.2 kind gate reads it (restrict-only)
          signal: state.abortController.signal,
          connection,
        };
      } else if (state.tailnetLogin !== null) {
        // UA-4 — the stored-login comparison law (spec §7.3, UA-D5/UA-D13):
        // the peer's WhoIs-verified login against the login recorded in
        // link.json at link time — no live self-lookup per request. The
        // comparison, not the clientKind, decides — a peer-fieldd hello from
        // a colleague's login is a guest like any other.
        //
        // UA-P-0a (D1) — NO STORED LOGIN IS NO LONGER A FULL GRANT. It used to
        // be: an unlinked (or pre-capture, or corrupt-link) desktop handed the
        // whole `TAILNET_SCOPES` preset — canvas.write, agent.spawn,
        // agent.control, approval.respond, terminal.attach — to any login the
        // tailnet verified. James ruled the posture derives from the link, so
        // that state cannot arise any more: unlinked means no node and no
        // serve; capturing means a node with nothing declared. This branch is
        // therefore unreachable from the product's own paths.
        //
        // It is kept, as a GUEST mint, because "unreachable" is a claim about
        // the paths we know: a serve left live across a posture change (the C3
        // remove-then-add debt), a sidecar still holding an old route, a
        // future caller. The safe answer to "somebody reached the door and we
        // do not know which account we are" is zero scopes, not every scope.
        const storedLogin = this.opts.getLinkedLogin?.() ?? null;
        if (storedLogin === null || state.tailnetLogin !== storedLogin) {
          state.authed = true;
          state.scopes = [...TAILNET_GUEST_SCOPES];
          state.ctx = {
            principal: {
              kind: "tailnet-guest",
              login: state.tailnetLogin,
              // DS-D15 — the node that dialled, so a guest's refusals name it
              ...(state.tailnetNodeId !== null ? { tailscaleId: state.tailnetNodeId } : {}),
            },
            transport: "ws-tailnet",
            receivedAt: Date.now(),
            signal: state.abortController.signal,
            connection,
          };
        } else {
          // the sidecar-proxied door: identity is the WhoIs-verified login; the
          // grant is the D32 tailnet preset (design-04 — tokens.mint/native.*/
          // push.manage/plugins.manage never federate). The peer-fieldd device
          // identity is TRANSPORT-DERIVED (T1 §1): a v3+ sidecar injects the
          // WhoIs node id, and the registry correlation maps it to the roster
          // deviceId — the caller's claim cannot move it.
          //
          // D1 (2026-10-01, the DS wave 1 review) — AND SO IS THE KIND. The
          // `peer-fieldd` principal carries more than the phone's preset (the
          // `index.search` of PEER_FIELDD_SCOPES, the catalog door's admission,
          // the desk board), and it used to be minted from the hello's
          // self-declared `clientKind`, the C5 device claim standing in for a
          // node the roster could not correlate — so a self-login phone that
          // claimed the kind got what SP-D13 (open) and SP-L4 withhold. *SP-D13
          // RULED (a), 2026-10-03: `index.search` is the phone's own now, so
          // what the kind still withholds is the catalog door, the desk board
          // and history answers unbounded by INDEX_TAILNET_LIMITS.* It is
          // minted now only when the transport says so twice: the node id
          // correlates to a roster device, AND that roster row hosts documents
          // (`capabilities.docHost` — a desktop, DS-D7; DeviceService.isDocHost).
          // The hello still has to ASK for the kind (a node names a device,
          // never the software that dialled), but asking no longer buys it. A
          // claim without both — no node header (an older sidecar proxied the
          // hop: the mixed fleet the C5 claim covered), a node the roster cannot
          // correlate yet, a node whose row is a phone — is admitted as the
          // `tailnet` principal the phone gets: logged once for the connection,
          // never refused, because the same login is still the person. The
          // claimed device id names nothing any more; it rides that log line
          // alone. A demoted connection is closed for a fresh hello the moment
          // the roster would admit it (`reconsiderPeerClaims`), so a desktop
          // that dialled before its slice arrived is not demoted for the life
          // of its link.
          const claimRaw = parsed.data.deviceId;
          const claim = typeof claimRaw === "string" && claimRaw.length > 0 ? claimRaw : undefined;
          const derived =
            state.tailnetNodeId !== null
              ? this.opts.correlateNodeId?.(state.tailnetNodeId)
              : undefined;
          const asksPeer = parsed.data.clientKind === "peer-fieldd";
          const peer = asksPeer && derived !== undefined && this.opts.isDocHost?.(derived) === true;
          if (asksPeer && !peer && !state.peerClaimDemoted) {
            this.logger.info(
              "fieldd.product_api.peer_claim_demoted",
              "A hello asked for the peer daemon's kind without the transport to show it; admitted as a tailnet principal",
              {
                reason:
                  state.tailnetNodeId === null
                    ? "no-node-id"
                    : derived === undefined
                      ? "node-not-in-roster"
                      : "not-a-doc-host",
                ...(claim !== undefined ? { claimedDeviceId: claim } : {}),
                ...(state.tailnetNodeId !== null ? { nodeId: state.tailnetNodeId } : {}),
                ...(derived !== undefined ? { deviceId: derived } : {}),
              },
            );
          }
          state.peerClaimDemoted = asksPeer && !peer;
          state.authed = true;
          // DS-D8 (search by asking) — a self peer DAEMON carries one scope the
          // phone's preset does not: `index.search`, so a person's desktops
          // can ask each other's history (PEER_FIELDD_SCOPES, derived from the
          // preset). A `tailnet` principal keeps the preset — SP-D13 is open.
          // *SP-D13 RULED (a), 2026-10-03: the preset carries `index.search`
          // too, so the two grants are EQUAL today. The branch stays because
          // they are two rulings (DS-D8's, SP-D13's), and the KIND it mints is
          // what differs: a `tailnet` caller's history answers are bounded at
          // the doors (`tailnet-rows.ts`), a peer daemon's are not.*
          state.scopes = peer ? [...PEER_FIELDD_SCOPES] : [...TAILNET_SCOPES];
          state.ctx = {
            principal: peer
              ? {
                  kind: "peer-fieldd",
                  deviceId: derived as string,
                  // DS-D15 — the audit actor names the NODE: the id the
                  // sidecar injected, recorded beside the correlated device
                  ...(state.tailnetNodeId !== null ? { tailscaleId: state.tailnetNodeId } : {}),
                }
              : {
                  // UA-P-0a — reaching here means the login MATCHED the stored
                  // one, so `self` is unconditionally true. It used to be
                  // conditional because pre-capture also landed here; that
                  // state is a guest now, and a `tailnet` principal without
                  // `self` can no longer arise on a linked desktop.
                  kind: "tailnet",
                  login: state.tailnetLogin,
                  self: true,
                  // T1 §1 — the declared slot, filled from the transport fact
                  ...(state.tailnetNodeId !== null ? { tailscaleId: state.tailnetNodeId } : {}),
                },
            transport: "ws-tailnet",
            receivedAt: Date.now(),
            signal: state.abortController.signal,
            connection,
          };
        }
      } else {
        reply(this.err(id, "UNAUTHORIZED", "invalid token", false));
        ws.close(1008, "unauthorized");
        return;
      }
      // UA-2 — identity threading: the client MAY carry its expectation of
      // which user this daemon serves; a configured daemon refuses a mismatch
      // the way it refuses a version mismatch. Restrict-only: the claim can
      // narrow a connection, never escalate one. EL7 (WP12 L2a): checked only
      // AFTER the credential — until then an unauthenticated local caller was
      // told this daemon's userId — and the half-granted connection is
      // withdrawn before the refusal goes out.
      const expectedUser = parsed.data.userId;
      if (
        expectedUser !== undefined &&
        this.opts.userId !== undefined &&
        expectedUser !== this.opts.userId
      ) {
        state.authed = false;
        state.scopes = [];
        state.ctx = null;
        reply(
          this.err(id, "INCOMPATIBLE", "user mismatch", false, {
            server: this.opts.userId,
            client: expectedUser,
          }),
        );
        ws.close(1008, "user mismatch");
        return;
      }
      const ackDevice =
        state.ctx?.principal.kind === "tailnet-guest" ? undefined : this.ownDeviceId?.();
      reply({
        jsonrpc: "2.0",
        id,
        result: {
          contractsVersion: CONTRACTS_VERSION,
          serverKind: "fieldd",
          grantedScopes: state.scopes,
          // UA-2 — the pair asserts which user it serves (null = unconfigured)
          userId: this.opts.userId ?? null,
          // DS-D15's client half (2026-10-01) — the device this daemon IS, so a
          // client can tell a call routed to its own daemon from one carried
          // to another desktop; a guest is told nothing
          ...(ackDevice !== undefined && ackDevice.length > 0 ? { deviceId: ackDevice } : {}),
          // OB custody (C2) — a paired shell is shown that the answerer holds the secret too
          ...(serverMac !== undefined ? { serverMac } : {}),
        },
      });
      this.armTick(ws, state);
      if (state.ctx !== null) this.tellHello(state.ctx);
      return;
    }

    if (!state.authed || !state.ctx) {
      reply(this.err(id, "UNAUTHORIZED", "hello required first", false));
      return;
    }

    // UA-4 — the guest choke (spec §7.3, UA-D14): a tailnet-guest principal
    // passes ONLY methods that declare guestOk. Sits BEFORE every dispatch
    // path — the shell-provider built-ins, system.unsubscribe, the dynamic
    // router, and the registry choke — because the scope check alone would
    // pass scope:null methods (system.health tells its internals to no one).
    if (state.ctx.principal.kind === "tailnet-guest") {
      const def = METHODS.find((m) => m.method === method && m.surface === "product");
      if (def?.guestOk !== true) {
        reply(
          this.err(id, "FORBIDDEN_SCOPE", "guest access: method not available", false, { method }),
        );
        return;
      }
    }

    const def = METHODS.find((m) => m.method === method && m.surface === "product");
    // DS-L7 / DS-D15 (2026-09-30) — the forwarding envelope: ONE member,
    // `forward: {onBehalfOf?, idempotencyKey?}`, beside a method's params (a
    // method's own `idempotencyKey` — surface.open, artifact.publish/update —
    // is a param and never the envelope's). It is the PEER LINK's to add: a
    // `peer-fieldd` caller's is read (tolerantly — forward-envelope.ts),
    // stripped from the params, and the provenance rides this call's context so
    // the audit actor names the window behind the calling node. Authority does
    // not move: the principal stays the peer daemon, scoped by the preset it
    // was granted at hello. Any other caller carrying `onBehalfOf` is refused
    // before anything runs — a window cannot assert who it is acting for — and
    // may carry the key only on a mutation it routes to another device (DS-2,
    // below).
    //
    // DS-2b (2026-10-01; the review's DS-2 list) — "before anything runs" is
    // literal now: the block sits ahead of EVERY dispatch path. The
    // shell-provider built-ins, `system.unsubscribe` and the dynamic router
    // returned before it, so a caller that is not a peer daemon carried the
    // envelope there unrefused, and a peer's was never stripped (the dynamic
    // router got `forward` among its params, and no provenance). `def` is
    // undefined for those (and for an unknown name): no routed mutation, so a
    // non-peer's envelope is refused there whatever it carries.
    const baseCtx = state.ctx;
    if (!baseCtx) return; // unreachable past the authed gate; keeps the type honest
    let callCtx: CallerContext = baseCtx;
    let callParams: unknown = params;
    let inboundKey: string | undefined;
    const envelope = splitForwardEnvelope(params);
    if (envelope.carried && baseCtx.principal.kind !== "peer-fieldd") {
      // DS-2 — the ONE member a caller that is not a peer daemon may carry: the
      // key of a MUTATION it routes to another device. That key is what the
      // forward's receipt is bound to — the caller's own, or the one an
      // `outcome-unknown` answer handed back, which is how the retry reads the
      // owner's receipt instead of applying twice. `onBehalfOf` is never a
      // caller's to assert.
      //
      // NARROWED 2026-10-01 (the lead's ruling on DS-D15's client half — the
      // self-device trap): the refusal is for what ASSERTS — `onBehalfOf`,
      // authority by assertion — and for what cannot be read (a `forward`
      // that is not an object, a key the contract would not journal). A lone
      // well-formed key anywhere else used to be refused too, but a client
      // keys every call in the forwarded set it routes by `device` and cannot
      // always tell its own device from another, so a key on a call that turns
      // out to be served here, or on a read, is SET ASIDE (a debug line): the
      // call runs without it, and no receipt binds it anywhere (local
      // idempotency is outside DS-D15, named).
      if (envelope.malformed || envelope.hasOnBehalfOf) {
        const refusal = nonPeerEnvelopeRefusal(method);
        reply(this.err(id, refusal.kind, refusal.message, false, refusal.details));
        return;
      }
      if (envelope.hasIdempotencyKey) {
        const key = IdempotencyKey.safeParse(envelope.rawIdempotencyKey);
        if (!key.success) {
          reply(
            this.err(id, "PRECONDITION_FAILED", "malformed forwarding envelope", false, {
              method,
              reason: "malformed idempotencyKey",
            }),
          );
          return;
        }
        const target = (envelope.rest as { device?: unknown } | null | undefined)?.device;
        const routed =
          typeof target === "string" && this.forwarder !== null && target !== this.ownDeviceId?.();
        // a keyed forward: a mutation, never a subscription — `subscription`
        // read by PRESENCE (SP-1's descriptor makes it an object)
        if (routed && def !== undefined && isKeyedForward(def)) inboundKey = key.data;
        else
          this.logger.debug(
            "fieldd.product_api.forward_key_set_aside",
            "A caller's idempotency key rode a call that binds none; set aside",
            { method, reason: routed ? "not-a-mutation" : "served-here" },
          );
      }
      callParams = envelope.rest;
    } else if (envelope.carried) {
      const read = readPeerEnvelope(envelope);
      if (!read.ok) {
        reply(
          this.err(id, "PRECONDITION_FAILED", "malformed forwarding envelope", false, {
            method,
            reason: read.reason,
          }),
        );
        return;
      }
      // Item 406 (S3) — the belt behind the phone's home: the home refuses a removed phone at its
      // own door, and this desktop refuses a forward FOR one (by the durable id the home's roster
      // correlated, F1b) before anything runs, not retryable, so no home asks again. Without it a
      // forgotten phone reads as one this roster does not know: `freeway.approve`'s
      // `uncorrelated`, retryable. A federated subscription carries no `onBehalfOf`; the home's own
      // refusal is its gate.
      const behind = read.onBehalfOf?.clientDeviceId;
      if (behind !== undefined && this.opts.isRefusedDevice?.(behind) === true) {
        const reason = DEVICE_REFUSALS.REASON_REMOVED;
        reply(this.err(id, "UNAUTHORIZED", DOOR_REFUSAL_MESSAGES[reason], false, { reason }));
        return;
      }
      callParams = envelope.rest;
      if (read.onBehalfOf !== undefined) callCtx = { ...baseCtx, onBehalfOf: read.onBehalfOf };
      inboundKey = read.idempotencyKey;
    }
    // AH-3 — these two lifecycle calls bind to this exact transport. They are
    // intercepted before the ordinary handler map because a CallerContext
    // alone intentionally carries no writable connection handle.
    if (method === "shell.provider.register" || method === "shell.provider.resolve") {
      try {
        const result =
          method === "shell.provider.register"
            ? this.shellProvider.register(callCtx, state.shellTransport, callParams)
            : this.shellProvider.resolve(callCtx, state.shellTransport, callParams);
        reply({ jsonrpc: "2.0", id, result });
      } catch (e) {
        if (e instanceof RpcCallError) {
          reply(this.err(id, e.kind as ErrorKind, e.message, e.retryable, e.details));
        } else {
          reply(this.err(id, "INTERNAL", "shell provider lifecycle failed", false));
        }
      }
      return;
    }

    // built-in: dropping a subscription needs the connection's own sub table
    if (method === "system.unsubscribe") {
      const subId = (callParams as { subId?: unknown } | undefined)?.subId;
      // Item 476 — removed whole: disposed, and its key's count given back
      const removed = typeof subId === "string" && removeSub(state, subId);
      reply({ jsonrpc: "2.0", id, result: { removed } });
      return;
    }

    // P4 — dynamic services (§14): "x."-prefixed methods live in the
    // registered-namespace exact map, never in METHODS; the router runs its
    // own §14.4 pipeline (capability gate included — no static scope here).
    if (method.startsWith(NAMESPACES.DYNAMIC_PREFIX) && this.dynamicRouter !== null) {
      try {
        await this.executeDynamic(ws, state, id, method, callParams, reply, callCtx);
      } catch (e) {
        if (e instanceof RpcCallError) {
          reply(this.err(id, e.kind as ErrorKind, e.message, e.retryable, e.details));
        } else {
          reply(this.err(id, "INTERNAL", e instanceof Error ? e.message : "internal error", false));
        }
      }
      return;
    }

    const handler = this.handlers.get(method);
    const subHandler = this.subHandlers.get(method);
    if (!def || (!handler && !subHandler)) {
      reply(this.err(id, "NOT_FOUND", "method not found", false, undefined, -32601));
      return;
    }
    if (def.scope !== null) {
      // the grant lives on the CONNECTION (a tailnet principal has no scopes
      // field — its preset was fixed at hello)
      if (!state.scopes.includes(def.scope)) {
        reply(
          this.err(id, "FORBIDDEN_SCOPE", `requires ${def.scope}`, false, { required: def.scope }),
        );
        return;
      }
    }
    // D36 (enforced 2026-09-13, AR-4b): the registry's `locality` column is
    // read here, not only declared. A `local` method is THIS device's: it is
    // never served for a peer (a peer-fieldd principal calling it is refused
    // outright, whatever scopes the tailnet preset grants) and never forwarded
    // to one (a foreign `device` on it is refused before the forwarder). The
    // gap this closes: every method declared local federated in fact, and the
    // agent doors — a spawn, a resume that terminates a PTY — were the first
    // declared local into it.
    if (def.locality === "local" && state.ctx?.principal.kind === "peer-fieldd") {
      reply(
        this.err(
          id,
          "FORBIDDEN_SCOPE",
          `${method} is local to its device; it does not federate`,
          false,
          {
            method,
            locality: def.locality,
          },
        ),
      );
      return;
    }
    try {
      // C5/D35 — the `device?` convention: route AFTER the local scope check
      // (above), BEFORE execution. Own id strips and serves locally; a foreign
      // id forwards whole. C6-5: a device on a subscription installs the
      // federated proxy — same wire shape as a local subscription (subId +
      // <base>.delta/.snapshot frames), the payloads being the PEER's.
      const device = (callParams as { device?: unknown } | null | undefined)?.device;
      // DS-2 — a PEER's keyed mutation served here runs through the owner's
      // receipt journal: applied once, its retry answered from the receipt
      const receiptKey =
        inboundKey !== undefined &&
        isKeyedForward(def) && // contracts' one statement of the keyed-forward rule
        callCtx.principal.kind === "peer-fieldd"
          ? inboundKey
          : undefined;
      if (
        typeof device === "string" &&
        def.locality === "local" &&
        device !== this.ownDeviceId?.()
      ) {
        reply(
          this.err(
            id,
            "PRECONDITION_FAILED",
            `${method} is local to its device and rejects device routing`,
            false,
            { method, locality: def.locality },
          ),
        );
        return;
      }
      if (typeof device === "string" && SOURCE_LOCAL_ARTIFACT_METHODS.has(method)) {
        reply(
          this.err(
            id,
            "PRECONDITION_FAILED",
            `${method} is source-local and rejects device routing`,
            false,
            { method },
          ),
        );
        return;
      }
      const forwarder = this.forwarder;
      if (typeof device === "string" && forwarder !== null) {
        if (device !== this.ownDeviceId?.()) {
          if (def.subscription) {
            const subForwarder = this.subForwarder;
            if (subForwarder === null) {
              reply(
                this.err(id, "PRECONDITION_FAILED", "federated subscriptions unavailable", false, {
                  device,
                }),
              );
              return;
            }
            // Item 476 — the routed desktop is part of the key: one feed read
            // from two desktops is two keys
            const federated = this.subscriptionAdmissionRefusal(
              state,
              id,
              method,
              callParams,
              subscriptionCaller(callCtx, device),
            );
            if (!federated.admitted) {
              reply(federated.refusal);
              return;
            }
            const { key } = federated;
            const subId = `ps-${this.nextSubId++}`;
            const base = method.replace(/\.subscribe$/, "");
            let active = true;
            const emit = (payload: unknown, kind: "delta" | "snapshot" = "delta") => {
              if (active && ws.readyState === WS_OPEN)
                this.sendBounded(ws, {
                  jsonrpc: "2.0",
                  method: `${base}.${kind}`,
                  params: { subId, payload },
                });
            };
            // DS-2 — a federated subscription carries no `onBehalfOf`: its
            // upstream is SHARED by every local reader (ref-counted per
            // {device, method, params}, PF6), so it is this daemon's own read.
            // Item 470 — the slot the check reserved is held while the peer
            // opens it, then handed to the install in the same turn, or given
            // back if the forward fails
            let opened: Awaited<ReturnType<DeviceSubscriptionForwarder>>;
            try {
              opened = await subForwarder(device, method, callParams, callCtx, emit);
            } finally {
              state.pendingSubs -= 1;
              releaseKey(state, key);
            }
            const { snapshot, dispose, start } = opened;
            // Item 474 — the connection closed while the peer was opening it:
            // its close has already disposed and cleared `subs`, so this one is
            // let go now (the upstream's reference with it), and nothing starts
            // (item 476: the `finally` above gave its key's count back)
            if (state.abortController.signal.aborted) {
              active = false;
              dispose();
              return;
            }
            installSub(state, subId, key, () => {
              active = false;
              dispose();
            });
            reply({ jsonrpc: "2.0", id, result: { subId, snapshot } });
            // what the upstream sent behind its open answer, now that the
            // reply routes it (the local path's `start`, for the proxy)
            try {
              start?.();
            } catch {
              removeSub(state, subId);
              ws.terminate();
            }
            return;
          }
          // DS-L7 — who the call is for (`provenance`, from the CALLING context).
          // DS-2 — every forwarded MUTATION carries a key (the caller's, a
          // relaying peer's, else a fresh one); a read carries none
          const idempotencyKey = isKeyedForward(def) ? (inboundKey ?? mintForwardKey()) : undefined;
          const outbound: OutboundEnvelope = {
            onBehalfOf: this.provenance(callCtx),
            ...(idempotencyKey !== undefined ? { idempotencyKey } : {}),
          };
          const carry = () => forwarder(device, method, callParams, callCtx, outbound);
          // PG-3b — after the gates above, before anything is carried: the
          // method's own say (`agent.reportShown`: the home carries a report
          // only for a reader holding its mesh board, in order per owner),
          // with a carry that runs once
          const hook = this.forwardHooks.get(method);
          const result = await (hook !== undefined
            ? hook(callCtx, device, callParams, onceCarry(method, carry))
            : carry());
          reply({ jsonrpc: "2.0", id, result });
          return;
        }
        // device === self: strip the routing key, serve locally
        const { device: _self, ...rest } = callParams as Record<string, unknown>;
        await this.execute(ws, state, id, method, rest, handler, subHandler, reply, {
          ctx: callCtx,
          ...(receiptKey !== undefined ? { receiptKey } : {}),
        });
        return;
      }
      await this.execute(ws, state, id, method, callParams, handler, subHandler, reply, {
        ctx: callCtx,
        ...(receiptKey !== undefined ? { receiptKey } : {}),
      });
    } catch (e) {
      if (e instanceof RpcCallError) {
        reply(this.err(id, e.kind as ErrorKind, e.message, e.retryable, e.details));
      } else {
        reply(this.err(id, "INTERNAL", e instanceof Error ? e.message : "internal error", false));
      }
    }
  }

  /** The execution tail (subscription install / handler call), shared by the
   * direct path and the device-stripped self path. Throws propagate to
   * onMessage's error mapping. */
  private async execute(
    ws: WebSocket,
    state: ConnState,
    id: unknown,
    method: string,
    params: unknown,
    handler: Handler | undefined,
    subHandler: SubscriptionHandler | undefined,
    reply: (v: unknown, track?: WriteTrack) => void,
    // DS-2 — this CALL's context (a peer's recorded provenance rides it; the
    // connection's own context otherwise) and, for a peer's keyed mutation,
    // the key its receipt is journaled under. Trailing, so the positional
    // shape the lifecycle tests drive stays as it was.
    call: { ctx?: CallerContext; receiptKey?: string } = {},
  ): Promise<void> {
    const ctx = call.ctx ?? state.ctx;
    if (!ctx) return; // unreachable past the authed gate; keeps the type honest
    const receiptKey = call.receiptKey;
    if (subHandler) {
      // Item 476 — `device` naming this desktop was stripped before this
      // site, so `{}` and `{device: self}` are one key here
      const admission = this.subscriptionAdmissionRefusal(
        state,
        id,
        method,
        params,
        subscriptionCaller(ctx),
      );
      if (!admission.admitted) {
        reply(admission.refusal);
        return;
      }
      const { key } = admission;
      const subId = `ps-${this.nextSubId++}`;
      const base = method.replace(/\.subscribe$/, "");
      let active = true;
      let hold: Hold | null = null;
      const emit = (payload: unknown, kind: "delta" | "snapshot" = "delta") => {
        if (!active || ws.readyState !== WS_OPEN) return;
        // PG-1c — a phone behind the cap misses deltas, never a snapshot (one
        // restates everything, and a paged run stays whole). The hold sticks
        // until the drain's resync, so the phone's chain never breaks.
        if (hold !== null && kind === "delta") {
          if (hold.behind) return;
          if (ws.bufferedAmount - hold.inflight >= TAILNET_QUEUED_BYTES) {
            hold.behind = true;
            return;
          }
        }
        this.sendBounded(
          ws,
          { jsonrpc: "2.0", method: `${base}.${kind}`, params: { subId, payload } },
          hold !== null && kind === "snapshot" ? ownSnapshots(hold) : undefined,
        );
      };
      // Item 470 — the check reserved this slot; it is held while the handler
      // opens, and handed to the install below in the same turn (nothing awaits
      // between), or given back if the handler throws
      let opened: SubscriptionInstall;
      try {
        opened = await subHandler(ctx, params, emit);
      } finally {
        state.pendingSubs -= 1;
        releaseKey(state, key);
      }
      const { snapshot, dispose, start, resync } = opened;
      // Item 474 — the connection closed while the handler was out: its close
      // has already disposed and cleared `subs` (and dropped its holds), so
      // nothing would ever dispose this one. It is let go now: no hold, no
      // install, no `start` (item 476: the `finally` above gave its key's
      // count back; it never takes one)
      if (state.abortController.signal.aborted) {
        active = false;
        dispose();
        return;
      }
      // the phone alone (the `tailnet` principal, as `tailnet-rows.ts` bounds
      // it): a peer daemon on the same door keeps the shed and its heartbeats
      if (resync !== undefined && ctx.principal.kind === "tailnet") {
        hold = { behind: false, inflight: 0, resync };
        let held = this.holds.get(ws);
        if (held === undefined) {
          held = new Map();
          this.holds.set(ws, held);
        }
        held.set(subId, hold);
      }
      installSub(state, subId, key, () => {
        active = false;
        this.holds.get(ws)?.delete(subId);
        dispose();
      });
      // the open is the hold's own snapshot too
      reply(
        { jsonrpc: "2.0", id, result: { subId, snapshot } },
        hold !== null ? ownSnapshots(hold) : undefined,
      );
      try {
        start?.();
      } catch {
        removeSub(state, subId);
        ws.terminate();
      }
      return;
    }
    const run = handler!;
    if (receiptKey !== undefined && ctx.principal.kind === "peer-fieldd") {
      const result = await this.ownerReceipts.run(
        {
          peer: ctx.principal.deviceId,
          key: receiptKey,
          method,
          digest: forwardDigest(params),
          ...(ctx.onBehalfOf !== undefined ? { onBehalfOf: ctx.onBehalfOf } : {}),
        },
        async () => await run(ctx, params),
      );
      reply({ jsonrpc: "2.0", id, result });
      return;
    }
    const result = await run(ctx, params);
    reply({ jsonrpc: "2.0", id, result });
  }

  /** SP-1 / SP-L7 (`thinking-sync-planes.md` §1.9 item 1) — the door's
   * keepalive. truffle's sidecar reaps a served WebSocket silent for ten
   * minutes, and an idle board sends nothing by design, so every hello'd
   * connection — loopback and tailnet alike, a guest's too — hears a
   * `system.tick` NOTIFICATION (no `id`) every `tickIntervalMs`: `{at,
   * intervalMs}`, the interval said so a reader sets its own dead-door
   * deadline from this door. One timer per connection; a second hello on the
   * same socket arms nothing; the close clears it. */
  private armTick(ws: WebSocket, state: ConnState): void {
    if (state.tick !== null || !state.authed) return;
    const intervalMs = this.tickIntervalMs;
    const tick = setInterval(() => {
      this.sendBounded(ws, {
        jsonrpc: "2.0",
        method: PRODUCT_NOTIFICATIONS.TICK,
        params: { at: Date.now(), intervalMs },
      });
    }, intervalMs);
    tick.unref?.();
    state.tick = tick;
    this.ticks.add(tick);
  }

  private disarmTick(state: ConnState): void {
    if (state.tick === null) return;
    clearInterval(state.tick);
    this.ticks.delete(state.tick);
    state.tick = null;
  }

  /** Item 406 — tell `onHello` of an accepted hello. Its listener never touches the hello: one
   * that throws is logged, and the connection stands as it was answered. */
  private tellHello(ctx: CallerContext): void {
    try {
      this.opts.onHello?.(ctx);
    } catch (error) {
      this.logger.warn(
        "fieldd.product_api.hello_listener_failed",
        "A hello's listener threw; the hello stands",
        { error: String(error) },
      );
    }
  }

  /** How many keepalive timers are live — one per hello'd connection that has
   * not closed (the witness that a timer dies with its connection). */
  liveTicks(): number {
    return this.ticks.size;
  }

  /** Bound both a single projection and the ws library's queued bytes. On
   * overload the connection is shed; reconnect gives state subscriptions a
   * fresh authoritative snapshot instead of retaining an unbounded delta tail.
   * A `track` counts this write's bytes as queued and again as landed (PG-1c). */
  private sendBounded(ws: WebSocket, value: unknown, track?: WriteTrack): boolean {
    if (ws.readyState !== WS_OPEN) return false;
    let encoded: string;
    try {
      encoded = JSON.stringify(value);
    } catch {
      ws.terminate();
      return false;
    }
    const bytes = Buffer.byteLength(encoded, "utf8");
    if (
      bytes > PRODUCT_WS_MAX_OUTBOUND_BYTES ||
      ws.bufferedAmount + bytes > PRODUCT_WS_MAX_BUFFERED_BYTES
    ) {
      ws.close(1013, "client is not keeping up");
      return false;
    }
    track?.sent(bytes);
    ws.send(encoded, (error) => {
      if (error) {
        ws.terminate();
        return;
      }
      track?.landed(bytes);
      this.drained(ws);
    });
    return true;
  }

  /** PG-1c — after each write. A held connection always has writes pending, so
   * its last one lands here: once the queue is at half the cap, each
   * subscription held behind it is re-snapshotted, one at a time, re-reading
   * the queue between them (the rest wait for the next write). The hold clears
   * before the resync, whose snapshot is the chain's new head. */
  private drained(ws: WebSocket): void {
    const held = this.holds.get(ws);
    if (held === undefined) return;
    for (const hold of held.values()) {
      if (ws.bufferedAmount > TAILNET_QUEUED_BYTES / 2) return;
      if (!hold.behind) continue;
      hold.behind = false;
      try {
        hold.resync();
      } catch {
        // a producer that cannot restate its value leaves the phone a gap it
        // cannot see: the connection goes, and the redial opens fresh
        ws.terminate();
        return;
      }
    }
  }

  /** EL7 — a connection's subscription admission. A subscription is recurring
   * WORK (the field projection lists and encodes per subscriber per flush), so
   * an unbounded map let one socket buy the daemon's tick budget. Checked BEFORE
   * the subscribe runs at all three install sites — the local handler, the
   * federated proxy and a plugin provider's own method — so the refusal costs
   * nothing and disturbs nothing already live.
   *
   * Item 470 (2026-11-16) — admission RESERVES the slot. The check ran before
   * the handler's await and the install after it, so subscribes asked together
   * at 31 each passed and a connection held more than the bound. An admission
   * now holds one slot in `pendingSubs` (counted with `subs`), which each install
   * site hands to its `subs` entry or gives back if its handler throws.
   *
   * Item 467 (2026-11-16) — the refusal is logged, once per burst: a budget hit
   * used to leave no trace in the daemon's log, so a window that had filled its
   * connection could not be told after the fact. The line names the method
   * asked, the count the check read (installed and still opening, `opening`
   * saying how many on the connection are opening), the limit and the
   * connection, never the params (a feed's params can name what the person
   * reads). The flag lives on the connection and dies with it; while no refusal
   * happens it costs one read.
   *
   * Item 476 (2026-11-16) — admission BY KEY; the pool of 32 is retired. One
   * pool shared by every feature of a window let opening one view starve
   * another, filled with what a person installs (a plugin's update lane each),
   * and bounded one connection, not a caller (the bound per caller is item
   * 480's). The contract's admission table
   * (`resolveSubscriptionAdmission`) names each ask's KEY — its method and its
   * declared identity params, defaults filled, tuning and passthrough dropped,
   * a plugin principal's own id and a routed desktop added — and that key's
   * LIMIT: the holders one connection may keep of it, or a `bounded` method's
   * bound, whose key is the method. An ask is refused when its key already
   * holds its limit, installed plus opening; unrelated feeds no longer compete,
   * and the costly doors are held tighter per key than the pool held them. The
   * reservation, the install and every removal count per key (`heldByKey`,
   * given back through `releaseKey` alone), and the burst flag is per key. The
   * refusal keeps its shape and words: `details` is `{resource, limit}` with the
   * limit that refused, and the log line keeps its event name, adds the key's
   * class and `declared: false` when the table had no row, and never carries
   * the key, which holds identity params. A method with no row (the census test
   * says none) is admitted as one key at the default holders, and said once. */
  private subscriptionAdmissionRefusal(
    state: ConnState,
    id: unknown,
    method: string,
    params: unknown,
    caller: SubscriptionCaller,
  ): AdmissionVerdict {
    const admission = resolveSubscriptionAdmission(method, params, caller);
    const principal = state.ctx?.principal.kind ?? "unauthenticated";
    if (!admission.declared && !state.undeclaredLogged.has(method)) {
      state.undeclaredLogged.add(method);
      this.logger.warn(
        "fieldd.product_api.subscription_admission_undeclared",
        "A subscription method has no admission row; admitted as one key at the default holders",
        { method, limit: admission.limit, connectionId: state.connectionId, principal },
      );
    }
    const held = state.heldByKey.get(admission.key) ?? 0;
    if (held < admission.limit) {
      state.heldByKey.set(admission.key, held + 1);
      state.pendingSubs += 1;
      // admitted again: this key's next refusal begins a new burst
      state.refusedLogged.delete(admission.key);
      return { admitted: true, key: admission.key };
    }
    if (!state.refusedLogged.has(admission.key)) {
      state.refusedLogged.add(admission.key);
      this.logger.warn(
        "fieldd.product_api.subscription_budget_refused",
        "A live subscription past its key's limit was refused until the connection releases one",
        {
          method,
          class: admission.class,
          count: held,
          opening: state.pendingSubs,
          limit: admission.limit,
          connectionId: state.connectionId,
          principal,
          ...(admission.declared ? {} : { declared: false }),
        },
      );
    }
    return {
      admitted: false,
      refusal: this.err(
        id,
        "RESOURCE_EXHAUSTED",
        "this connection holds too many live subscriptions",
        // not retryable as-is: retrying the same call with the same key full
        // fails identically. The caller lets one of that key go first.
        false,
        { resource: "subscriptions", limit: admission.limit },
      ),
    };
  }

  /** The close's half for subscriptions: every live one removed whole
   * (`removeSub`), and the refusal flags dropped with the connection. Item 476
   * (2026-11-16) — a subscription still opening keeps its key's count until its
   * own `finally` gives it back, in the turn its handler answers (item 474 then
   * lets it go), so `sum(heldByKey) = subs.size + pendingSubs` holds across the
   * close and the ledger ends EMPTY. */
  private closeSubscriptions(state: ConnState): void {
    for (const subId of [...state.subs.keys()]) removeSub(state, subId);
    state.refusedLogged.clear();
  }

  private err(
    id: unknown,
    kind: ErrorKind | string,
    message: string,
    retryable: boolean,
    details?: unknown,
    codeOverride?: number,
  ): unknown {
    const code = codeOverride ?? RPC_ERROR_CODES[kind as ErrorKind] ?? -32000;
    const data: Record<string, unknown> = { kind, retryable };
    if (details !== undefined) data["details"] = details;
    return { jsonrpc: "2.0", id: id ?? null, error: { code, message, data } };
  }

  /** Sever every live client but keep listening (reconnect drills, ops kick). */
  dropConnections(): void {
    for (const client of this.wss?.clients ?? []) client.terminate();
  }

  close(): void {
    this.shellProvider.dispose();
    for (const client of this.wss?.clients ?? []) client.terminate();
    this.wss?.close();
  }
}
