import { EventEmitter } from "node:events";
import {
  ARTIFACT_SERVE_PREFIX,
  MeshEgressProxy,
  MeshEgressRouteAddParams,
  MeshEgressRouteBound,
  MeshEgressRouteRef,
  MeshEgressRouteTable,
  type NativeHealth,
  NativeMeshFunnelStatus,
  type PublicServeRoute,
  ServeConfig,
  ServeStatus,
} from "@vibefield/contracts";
import { isMeshNodeGate } from "./mesh-stream";
import type { NativeLink, NativeSubscribeOptions } from "./native-link";
import { RpcCallError } from "./native-link";
import { VaultServes, vaultRoute } from "./vault/serve-authorization";

// MeshClient (design-02 §3.4, C2/C3): fieldd's face of the mesh facade.
// The serve set is DECLARATIVE and owned here — "re-serving is re-creating":
// on every (re)connect to field-native, the desired set is reconciled against
// the node's list (add missing, remove strays we once declared). Store and
// peer calls are thin passthroughs over the mgmt channel; UNAVAILABLE (mesh
// disabled / not yet authed) is a normal answer, surfaced not retried.
//
// C3 adds the RUNTIME STREAM: after a reconcile reaches the node, MeshClient
// subscribes `native.mesh.serve.subscribe` and FUSES the node's live proxy
// status (ProxyEvent: started/stopped/error) into each serve's `status`.
// `serves()` returns that fused view; "serves-changed" fires on any per-serve
// status/url/error transition. The subscription is registered once; NativeLink
// replays it on reconnect (P5 — reconnect = fresh snapshot). Deltas are PARTIAL
// entries merged by serveId; a `.snapshot` (subscribe result, reconnect replay, or
// a broadcast-lag re-snapshot notification) replaces runtime state wholesale.
// Entries are keyed by serveId; legacy native floors omit it, in which case
// name remains the compatibility identity.

export interface ServeSpec {
  /** Set only on the final wire request; never retained in desired or observed UI state. */
  vaultLease?: string;
  /** Engine identity. Omitted by legacy callers, where it defaults to name. */
  serveId?: string;
  name: string;
  /** Tailnet listener independent of the source port. */
  listenPort?: number;
  target:
    | { kind: "port"; port: number; scheme?: "http" | "https" }
    | { kind: "dir"; path: string; fallback?: "/index.html"; staticIndexSha256?: string }
    /** TM-2 — a serve whose whole surface is `routes` below, with NO implicit
     * root route. The terminal-cell listener's shape. */
    | { kind: "routes" }
    /** PB-2 — the Mac's one public door, whose whole surface is `publicRoutes` (the floor composes its port, TLS and
     * Funnel). */
    | { kind: "public" };
  /** TM-2 — declared path routes, each a prefix onto ONE loopback port. Only
   * meaningful for `kind: "routes"`; every other kind ignores it. The native
   * side builds these with `stripPrefix` true (a cell door matches `/control`
   * and `/frames` exactly) and refuses an empty list. */
  routes?: Array<{ prefix: string; targetPort: number }>;
  /** PB-2 — the public door's routes, each a key onto a kept folder; only for `kind: "public"`. Changed in place by
   * `updatePublicRoutes`, never by a remove and add. */
  publicRoutes?: PublicServeRoute[];
  /** App-owned static route mounted ahead of the source root. */
  previewDir?: string;
  /** MA-3f (DR-D11 (a)) — response headers on every response of a `dir` serve: a made app's policy.
   * Forwarded verbatim to native.mesh.serve.add. */
  headers?: Array<{ name: string; value: string }>;
  /** PB-3 — the app API route a published app's `dir` serve carries (`ServeAppApi`). Forwarded verbatim. */
  appApi?: { targetPort: number; pathSecret: string };
  allow?: string[];
  /** false = plain HTTP inside WireGuard (the product serve's choice; no
   * MagicDNS-cert dependency). Forwarded verbatim to native.mesh.serve.add. */
  tls?: boolean;
  /** C3 provenance proof (design-01 §4): the secret route path the serve
   * registers so proxied requests prove they came through the sidecar.
   * Forwarded verbatim to native.mesh.serve.add. */
  pathSecret?: string;
  /** F1 — which door `pathSecret` proves to: the product door (`/t/`, the
   * default) or the freeway host's (`/f/`). Forwarded verbatim. */
  secretDoor?: "product" | "freeway";
}

/** One declared serve's public verdict. `status` is the FUSED truth — the C2
 * reconcile outcome (did we get it into the node's set) refined by the C3 live
 * runtime status (running/starting/stopped/error) from the serve stream:
 *   - pending — declared but not actively serving (mesh down / add pending /
 *     runtime starting or stopped — a stopped-but-desired serve is transitional,
 *     reconcile re-adds it, not failed)
 *   - active  — reconciled and the node reports the proxy running
 *   - error   — the add failed, or the node reports a runtime ProxyEvent::Error */
export interface ServeState extends ServeSpec {
  url?: string;
  status: "active" | "pending" | "error";
  error?: string;
}

/** Raw native inventory. ArtifactService uses listener ports for allocation;
 * source config is intentionally absent because proxy.list does not expose it. */
export interface ObservedServe {
  serveId: string;
  name: string;
  listenPort: number;
  url?: string;
}

/** Live runtime status per serve, keyed by serveId — a faithful mirror of the node's
 * ProxyStatus, mapped to the fused `status` only in `fuse()`. */
interface RuntimeEntry {
  status: ServeStatus;
  url?: string;
  error?: string;
}

/** Node ProxyStatus → the fused serve status. `stopped` maps to pending, not
 * error: a serve we still desire that the node dropped is transitional — reconcile
 * re-adds it — not a failure (thinking-c3 §0.1, accepted). Only a live
 * ProxyEvent::Error is an error. */
const RUNTIME_TO_STATUS: Record<ServeStatus, "active" | "pending" | "error"> = {
  running: "active",
  starting: "pending",
  stopped: "pending",
  error: "error",
};

export class MeshClient extends EventEmitter {
  private desired = new Map<string, ServeSpec>();
  /** the reconcile layer: `status` here is the C2 reconcile outcome only */
  private states = new Map<string, ServeState>();
  /** the runtime layer, fused over `states` by `serves()` */
  private runtime = new Map<string, RuntimeEntry>();
  /** P0-S — the serves THIS client has placed on the node (a `serve.add` that
   * succeeded). `states` cannot answer that: it also holds `pending` records
   * written while the mesh was down. A desired serve the node lists that is not
   * in here is a PREDECESSOR's — see `doReconcile`. */
  private readonly placed = new Set<string>();
  /** registered once; NativeLink replays the subscription across reconnects */
  private serveSubscribed = false;
  /** signature of the last emitted fused view — "serves-changed" fires only on
   * an actual per-serve status/url/error transition, never on a no-op */
  private lastServesSig = "";
  /** reconciles SERIALIZE (never skip): a caller's pass always starts after
   * its own desired-set mutation — a skip-guard here silently no-ops. */
  private chain: Promise<void> = Promise.resolve();
  /** The node's state as the floor last reported it (`noteNodeState`);
   * `undefined` before the first report. */
  private nodeUp: boolean | undefined;

  private readonly vault: VaultServes | undefined;

  constructor(
    private readonly link: NativeLink,
    checkVault?: () => void,
    authorizeVault?: (spec: ServeSpec) => ServeSpec,
  ) {
    super();
    if (checkVault) this.vault = new VaultServes(checkVault, authorizeVault);
    link.on("connected", () => {
      void this.reconcile(); // fresh native boot may have an empty node — replay
    });
  }

  /** The mesh node's own state, as the floor's health reports it (its
   * `mesh-gateway` unit, `meshNodeUp`). On a turn to UP the desired set is
   * placed again — a node that was down, or that restarted, holds none of it —
   * and "node-up" is emitted for what could not even be declared while it was
   * down (the serve drivers). 2026-10-17: on a fresh pair start the node came
   * up a second after fieldd, and nothing re-declared the terminal doors. */
  noteNodeState(up: boolean): void {
    const was = this.nodeUp;
    this.nodeUp = up;
    if (!up || was === true) return;
    void this.reconcile();
    this.emit("node-up");
  }

  /** NR (`MeshStreamWake`, mesh-stream.ts) — the floor's health last said the node is up. That is its own word, never
   * inferred from a call that answered. Before the first report it reads not up. */
  nodeReadsUp(): boolean {
    return this.nodeUp === true;
  }

  /** NR (`MeshStreamWake`) — `fn` at each moment a refused native stream asks again: this link connected (a floor
   * anew, or the same one re-dialed), or the node turned up. Returns its off. */
  onRearm(fn: () => void): () => void {
    this.link.on("connected", fn);
    this.on("node-up", fn);
    return () => {
      this.link.off("connected", fn);
      this.off("node-up", fn);
    };
  }

  /** NR S3 — the link's "connected" alone: the wake of a stream whose owner hears node-up itself (the drive's holders,
   * which follow the pulls at a node-up, drive/holders.ts). Returns its off. */
  onConnected(fn: () => void): () => void {
    this.link.on("connected", fn);
    return () => {
      this.link.off("connected", fn);
    };
  }

  /** The authorization server checks this synchronously on every renewal.
   * The old table ceases to authorize as soon as desired intent changes. */
  setVaultPolicy(check: (spec: ServeSpec) => boolean) {
    this.vault?.setPolicy(check);
  }

  invalidateVaultLeases() {
    this.vault?.invalidate();
  }

  authorizesVaultLease(token: string): boolean {
    return this.vault?.accepts(token) ?? false;
  }

  private async removeNative(id: string) {
    try {
      await this.link.request("native.mesh.serve.remove", { serveId: id });
    } catch (error) {
      if (!(error instanceof RpcCallError && error.kind === "NOT_FOUND")) throw error;
    }
    this.placed.delete(id);
    this.states.delete(id);
    this.runtime.delete(id);
  }

  /** A matching serveId cannot prove a fieldd boot or attachment identity.
   * Keep only this process's exact, still-authorized generation. */
  private async sweepVault(live: Map<string, ListedServe>, strict = true) {
    if (!this.vault) return;
    let refused = false;
    for (const [id, entry] of live) {
      const wanted = this.desired.get(id);
      if (
        !vaultRoute(id, entry.target, true) &&
        !vaultRoute(id, wanted?.target) &&
        !vaultRoute(id, this.states.get(id)?.target)
      )
        continue;
      if (wanted && this.placed.has(id)) {
        if (this.vault.current(id, wanted)) continue;
        // Keep the existing public listener during an authorized table
        // change. The old token has already been revoked by retain().
        if (wanted.target.kind === "public" && wanted.publicRoutes) {
          try {
            await this.replaceVaultTable(id, wanted);
            continue;
          } catch {
            // A refusal or superseded response requires removal.
          }
        }
      }
      this.vault.revoke(id);
      try {
        await this.removeNative(id);
        live.delete(id);
      } catch {
        refused = true;
        if (wanted)
          this.states.set(id, {
            ...wanted,
            status: "error",
            error: "Unconfirmed vault route removal",
          });
      }
    }
    if (strict && refused) throw new Error("Unconfirmed vault route removal");
  }

  /** Run before loading even a malformed registry. Mesh-disabled boot has
   * no live proxy. A later node-up event must sweep before any add. */
  prepareVaultRoutes(): Promise<void> {
    if (!this.vault) return Promise.resolve();
    return this.enqueue(async () => {
      let listed: { serves: ListedServe[] };
      try {
        listed = (await this.link.request("native.mesh.serve.list", {})) as {
          serves: ListedServe[];
        };
      } catch (error) {
        if (isMeshNodeGate(error)) return;
        throw error;
      }
      await this.sweepVault(new Map(listed.serves.map((s) => [s.serveId ?? s.name, s])));
    });
  }

  suspendVaultRoutes(): Promise<void> {
    if (!this.vault) return Promise.resolve();
    this.vault.suspend();
    for (const [id, spec] of this.desired) if (vaultRoute(id, spec.target)) this.desired.delete(id);
    this.emitServesChanged();
    return this.prepareVaultRoutes();
  }

  /** Replace the desired serve set and reconcile now. */
  async setServes(specs: ServeSpec[]): Promise<ServeState[]> {
    if (this.vault && !this.vault.healthy())
      specs = specs.filter((s) => !vaultRoute(serveKey(s), s.target));
    this.desired = new Map(specs.map((s) => [serveKey(s), s]));
    this.vault?.retain(this.desired);
    await this.reconcile();
    return this.serves();
  }

  /** Remove one engine identity directly. ArtifactService uses this for its
   * crash-safe retiringServeIds queue before declaring a replacement config. */
  removeServe(serveId: string): Promise<{ removed: boolean }> {
    if (this.vault && vaultRoute(serveId, this.desired.get(serveId)?.target)) {
      this.vault.revoke(serveId);
      this.desired.delete(serveId);
    }
    return this.enqueue(async () => {
      await this.removeNative(serveId);
      this.desired.delete(serveId);
      this.emitServesChanged();
      return { removed: true };
    });
  }

  /** PB-2 — replace the public door's whole route table in place (`native.mesh.serve.update`): the listener never
   * closes, so opening or stopping one share never drops another's visitors. The desired spec takes the table too, so
   * a re-add after the node restarts carries it. Serialized with the reconcile, so a pass never re-adds an old table
   * over a newer one. Throws the floor's refusal: NOT_FOUND while the door is not placed. */
  updatePublicRoutes(serveId: string, publicRoutes: PublicServeRoute[]): Promise<void> {
    const spec = this.desired.get(serveId);
    const next = spec ? { ...spec, publicRoutes } : undefined;
    if (next) this.desired.set(serveId, next);
    this.vault?.retain(this.desired);
    return this.enqueue(async () => {
      if (!this.vault) {
        await this.link.request("native.mesh.serve.update", { serveId, publicRoutes });
        return;
      }
      if (!next || !vaultRoute(serveId, next.target) || !this.placed.has(serveId))
        throw new RpcCallError("NOT_FOUND", "The managed public door is not active", false);
      await this.replaceVaultTable(serveId, next);
    });
  }

  private async replaceVaultTable(serveId: string, next: ServeSpec) {
    if (!this.vault || !next.publicRoutes) throw new Error("Invalid public door");
    try {
      const { vaultLease } = this.vault.authorize(serveId, next, this.desired);
      await this.link.request("native.mesh.serve.update", {
        vaultV1: { serveId, publicRoutes: next.publicRoutes, vaultLease },
      });
      if (!this.vault.current(serveId, next)) throw new Error("Vault route update superseded");
      const state = this.states.get(serveId);
      if (state) this.states.set(serveId, { ...state, publicRoutes: next.publicRoutes });
    } catch (error) {
      this.vault.revoke(serveId);
      throw error;
    }
  }

  /** PB-2 — whether this node may open a public door (`native.mesh.funnel.status`). Throws the floor's refusal: the
   * node gate while the node is down, UNAVAILABLE `public-unsupported` on a floor that cannot. */
  async funnelStatus(): Promise<NativeMeshFunnelStatus> {
    return NativeMeshFunnelStatus.parse(await this.link.request("native.mesh.funnel.status", {}));
  }

  /** PB-2 — the node's Funnel status, then each change (`native.mesh.funnel.subscribe`), for a `MeshStream`. */
  subscribeFunnel(
    onEvent: (payload: unknown, kind: "snapshot" | "delta") => void,
    opts: NativeSubscribeOptions = {},
  ): Promise<{ snapshot: unknown; dispose: () => void }> {
    return this.link.subscribe("native.mesh.funnel.subscribe", {}, onEvent, opts);
  }

  /** Read the node's complete serve inventory without changing desired state. */
  async observedServes(): Promise<ObservedServe[]> {
    const listed = (await this.link.request("native.mesh.serve.list", {})) as {
      serves?: unknown;
    };
    if (!Array.isArray(listed.serves)) return [];
    const out: ObservedServe[] = [];
    for (const raw of listed.serves) {
      if (typeof raw !== "object" || raw === null) continue;
      const entry = raw as Record<string, unknown>;
      const name = entry["name"];
      const serveId = typeof entry["serveId"] === "string" ? entry["serveId"] : name;
      const listenPort = entry["listenPort"];
      if (
        typeof name !== "string" ||
        typeof serveId !== "string" ||
        typeof listenPort !== "number" ||
        !Number.isInteger(listenPort)
      ) {
        continue;
      }
      out.push({
        serveId,
        name,
        listenPort,
        ...(typeof entry["url"] === "string" ? { url: entry["url"] } : {}),
      });
    }
    return out;
  }

  /** The fused public view: every DESIRED serve, its reconcile outcome fused with
   * live runtime status. Runtime-only entries (present on the node but not
   * desired here) are never surfaced. */
  serves(): ServeState[] {
    const out: ServeState[] = [];
    for (const [serveId, spec] of this.desired) {
      const rec = this.states.get(serveId) ?? { ...spec, status: "pending" as const };
      out.push(this.fuse(rec));
    }
    return out;
  }

  reconcile(): Promise<void> {
    return this.enqueue(() => this.doReconcile());
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.chain.then(operation);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async doReconcile(): Promise<void> {
    try {
      const listed = (await this.link.request("native.mesh.serve.list", {})) as {
        serves: ListedServe[];
      };
      const live = new Map(listed.serves.map((s) => [s.serveId ?? s.name, s]));

      if (this.vault) {
        if (!this.vault.healthy()) {
          for (const [id, spec] of this.desired)
            if (vaultRoute(id, spec.target)) this.desired.delete(id);
        }
        // The background reconcile retries removal later. A refused
        // predecessor stays unauthorized and cannot be adopted below.
        await this.sweepVault(live, false);
      }
      // Remove managed strays before adding replacements. A failure deliberately
      // retains states[id], so the next reconcile really retries it.
      for (const [serveId] of live) {
        // AH-1 owns artifact removals with a durable retiringServeIds queue.
        // A generic best-effort removal here would bypass that checkpoint and
        // make an outliving listener invisible after a crash.
        if (serveId.startsWith(ARTIFACT_SERVE_PREFIX)) continue;
        if (!this.desired.has(serveId) && this.states.has(serveId)) {
          try {
            await this.link.request("native.mesh.serve.remove", { serveId });
            this.states.delete(serveId);
            this.runtime.delete(serveId);
            this.placed.delete(serveId);
            live.delete(serveId);
          } catch (error) {
            if (error instanceof RpcCallError && error.kind === "NOT_FOUND") {
              this.states.delete(serveId);
              this.runtime.delete(serveId);
              this.placed.delete(serveId);
              live.delete(serveId);
            }
            // Any other failure keeps the tracking record for the next pass.
          }
        }
      }

      for (const [serveId, spec] of this.desired) {
        const existing = live.get(serveId);
        const gate = this.vault && vaultRoute(serveId, spec.target) ? this.vault : undefined;
        if (gate && existing && !gate.current(serveId, spec)) continue;
        // F1 (FW-L10) — A FREEWAY-DOOR SERVE IS THE FLOOR'S. Its target is the
        // floor-held listener and its secret the floor boot's, and the floor
        // admits no other freeway-door serve (`serve.add`), so one the node
        // lists is this floor boot's own whoever placed it. A restarted fieldd
        // therefore ADOPTS it when its declared listener, target, allow and tls
        // equal this spec — replacing it would drop every phone link on it —
        // and replaces it (below) when they differ, placed or not: a new login,
        // or a spec replayed from an earlier floor boot.
        const floorDoor = spec.secretDoor === "freeway";
        if (existing !== undefined && floorDoor && sameFloorDoorServe(existing, spec)) {
          this.placed.add(serveId);
          this.states.set(serveId, {
            ...spec,
            status: "active",
            ...(existing.url ? { url: existing.url } : {}),
          });
          continue; // keep runtime — the node's live status is the truth
        }
        // AH-1's artifact serves are adopted as before: their own durable
        // remove-before-add queue owns what a restart left behind.
        if (
          existing !== undefined &&
          !floorDoor &&
          (this.placed.has(serveId) || serveId.startsWith(ARTIFACT_SERVE_PREFIX))
        ) {
          this.states.set(serveId, {
            ...spec,
            status: "active",
            ...(existing.url ? { url: existing.url } : {}),
          });
          continue; // keep runtime — the node's live status is the truth
        }
        if (existing !== undefined) {
          // P0-S — a serve this client never placed is a PREDECESSOR's. The
          // floor outlives fieldd, so a fieldd that restarts under it finds its
          // own old `product` serve still listed — aimed at the dead control
          // port, gated by the old per-boot path secret — and adopting it left
          // the phone's door forwarding to nothing until the floor itself
          // restarted (measured 2026-09-24: the target stayed 52522 six seconds
          // after the new fieldd bound 52527). `serve.list` carries no target,
          // secret or allow to compare, so first sight REPLACES: remove, then
          // add. truffle's proxy has no update; the one blink is on a listener
          // whose backend is already gone. *(2026-10-17, F1: the listing does
          // carry the declared target, allow and tls — the floor re-hydrates
          // them from its cache, `serve_entry_json` — but never the secret, and
          // a fieldd-owned serve's secret is per fieldd boot, so first sight
          // still replaces. The floor-owned freeway serve is the exception
          // above.)*
          try {
            await this.link.request("native.mesh.serve.remove", { serveId });
          } catch (error) {
            if (!(error instanceof RpcCallError && error.kind === "NOT_FOUND")) {
              this.states.set(serveId, {
                ...spec,
                status: "error",
                error: `a predecessor's serve could not be replaced: ${
                  error instanceof Error ? error.message : String(error)
                }`,
              });
              continue; // not placed, so the next reconcile tries again
            }
          }
          this.runtime.delete(serveId);
        }
        try {
          // A pre-lease companion ignores unknown fields. It must see no
          // usable legacy parameters and fail before placing a listener.
          const params = contractValidSpec(
            gate ? gate.authorize(serveId, spec, this.desired) : spec,
          );
          const added = (await this.link.request(
            "native.mesh.serve.add",
            gate ? { vaultV1: params } : params,
          )) as {
            url?: string;
          };
          if (gate && !gate.current(serveId, spec)) {
            await this.removeNative(serveId);
            continue;
          }
          this.placed.add(serveId);
          this.states.set(serveId, {
            ...spec,
            status: "active",
            ...(added.url ? { url: added.url } : {}),
          });
          // a fresh proxy — discard any stale runtime status; the node's started
          // event refreshes it (this is how a stopped serve "flips back")
          this.runtime.delete(serveId);
        } catch (e) {
          gate?.revoke(serveId);
          this.states.set(serveId, {
            ...spec,
            status: "error",
            error: gate ? "Vault route unavailable" : e instanceof Error ? e.message : String(e),
          });
        }
      }
      this.emit("reconciled", this.serves());
      // C3: with the node reachable, ensure the serve runtime stream is live so
      // ProxyEvents fuse into serves(). Idempotent — subscribes once, then
      // NativeLink replays it (fresh snapshot) on every reconnect.
      await this.ensureServeSubscription();
      this.emitServesChanged();
    } catch (e) {
      // mesh not up (disabled/auth pending) — mark everything pending, not failed
      if (e instanceof RpcCallError && e.kind === "UNAVAILABLE") {
        for (const [serveId, spec] of this.desired) {
          const prev = this.states.get(serveId);
          if (prev?.status !== "active") this.states.set(serveId, { ...spec, status: "pending" });
        }
        this.emit("unavailable", e.details);
        this.emitServesChanged();
      } else {
        throw e;
      }
    }
  }

  // ---- C3 serve runtime stream (fuse node ProxyEvents into serves()) ----

  /** Subscribe to the serve runtime stream exactly once. UNAVAILABLE (mesh
   * disabled / node not up) is a normal answer — stay unsubscribed and pending;
   * the next successful reconcile retries. Never throws (tolerant): a subscribe
   * failure must not break the reconcile chain. */
  private async ensureServeSubscription(): Promise<void> {
    if (this.serveSubscribed) return;
    try {
      const { snapshot } = await this.link.subscribe(
        "native.mesh.serve.subscribe",
        {},
        (payload, kind) => this.onServeEvent(payload, kind),
        {
          // NR (row 5 of the note's §6.1) — a refused replay ENDS the stream on the link, so the latch is let go.
          // Otherwise the next good reconcile, a node-up's included, finds it set and never asks. Nothing is asked
          // here. The owner is told right after "connected", and this client's own "connected" listener has queued a
          // reconcile on the chain, which runs after this and asks whenever the node answers. A direct ask outside
          // the chain could race that reconcile into a second subscription (the S2 review).
          onReplayFailed: () => {
            this.serveSubscribed = false;
          },
        },
      );
      this.serveSubscribed = true;
      this.applyServeSnapshot(snapshot);
      this.emitServesChanged();
    } catch {
      // UNAVAILABLE (mesh disabled) or a transient subscribe failure: stay
      // unsubscribed; serves keep their reconcile verdict, the next pass retries.
    }
  }

  /** Runtime stream handler. kind "snapshot" (subscribe result, reconnect replay,
   * or a broadcast-lag re-snapshot) replaces runtime state wholesale; kind
   * "delta" merges one PARTIAL entry by serveId. */
  private onServeEvent(payload: unknown, kind: "snapshot" | "delta"): void {
    if (kind === "snapshot") this.applyServeSnapshot(payload);
    else {
      const entry = coerceRuntimeEntry(payload);
      if (entry) this.mergeRuntime(entry);
    }
    this.emitServesChanged();
  }

  /** Wholesale replace: the snapshot is `{ serves: FullEntry[] }` (a bare array is
   * tolerated). Each entry carries live status; entries absent from the snapshot
   * lose their runtime layer and fall back to the reconcile verdict. */
  private applyServeSnapshot(payload: unknown): void {
    this.runtime.clear();
    const list = Array.isArray(payload)
      ? payload
      : Array.isArray((payload as { serves?: unknown } | null)?.serves)
        ? (payload as { serves: unknown[] }).serves
        : [];
    for (const raw of list) {
      const entry = coerceRuntimeEntry(raw);
      if (entry) this.mergeRuntime(entry);
    }
  }

  /** Merge one entry into the runtime layer by serveId. Deltas are PARTIAL — a
   * stopped entry carries no url, so url is STICKY (last-known carried forward);
   * error is scoped to error runs (cleared on any healthy/transitional status so
   * a later stop never shows a stale message). */
  private mergeRuntime(entry: { name: string } & Partial<RuntimeEntry>): void {
    const existing = this.runtime.get(entry.name);
    const status = entry.status ?? existing?.status ?? "running";
    const url = entry.url ?? existing?.url;
    const error = entry.error ?? (status === "error" ? existing?.error : undefined);
    const value: RuntimeEntry = { status };
    if (url !== undefined) value.url = url;
    if (status === "error" && error !== undefined) value.error = error;
    this.runtime.set(entry.name, value);
  }

  /** Fuse one serve's reconcile record with its live runtime status. Runtime
   * status, when known, refines the reconcile verdict (running→active,
   * starting/stopped→pending, error→error) and carries the runtime url/error;
   * with no runtime signal the reconcile verdict stands. */
  private fuse(rec: ServeState): ServeState {
    const rt = this.runtime.get(serveKey(rec));
    if (rt === undefined) return { ...rec };
    const status = RUNTIME_TO_STATUS[rt.status];
    const out: ServeState = { ...rec, status };
    const url = rt.url ?? rec.url;
    if (url !== undefined) out.url = url;
    else delete out.url;
    if (status === "error") {
      const msg = rt.error ?? rec.error;
      if (msg !== undefined) out.error = msg;
      else delete out.error;
    } else {
      delete out.error;
    }
    return out;
  }

  /** Emit "serves-changed" only on an actual transition of the fused view. */
  private emitServesChanged(): void {
    const states = this.serves();
    const sig = JSON.stringify(states);
    if (sig === this.lastServesSig) return;
    this.lastServesSig = sig;
    this.emit("serves-changed", states);
  }

  // ---- thin passthroughs ----

  async peers(): Promise<unknown[]> {
    const r = (await this.link.request("native.mesh.peers.list", {})) as { peers: unknown[] };
    return r.peers;
  }

  /** NR — with its `dispose`, so its owner can end it, and with the owner's replay option (`NativeSubscribeOptions`). */
  async subscribePeers(
    onEvent: (payload: unknown, kind: "snapshot" | "delta") => void,
    opts: NativeSubscribeOptions = {},
  ): Promise<{ snapshot: unknown; dispose: () => void }> {
    return await this.link.subscribe("native.mesh.peers.subscribe", {}, onEvent, opts);
  }

  async openStore(storeId: string): Promise<unknown> {
    return await this.link.request("native.mesh.store.open", { storeId });
  }

  async setSlice(storeId: string, data: unknown): Promise<unknown> {
    return await this.link.request("native.mesh.store.set", { storeId, data });
  }

  async getSlice(storeId: string, deviceId?: string): Promise<unknown> {
    return await this.link.request("native.mesh.store.get", {
      storeId,
      ...(deviceId ? { deviceId } : {}),
    });
  }

  async subscribeStore(
    storeId: string,
    onEvent: (payload: unknown, kind: "snapshot" | "delta") => void,
  ): Promise<unknown> {
    const { snapshot } = await this.link.subscribe(
      "native.mesh.store.subscribe",
      { storeId },
      onEvent,
    );
    return snapshot;
  }

  /** NR — with the owner's replay option (`NativeSubscribeOptions`). */
  async subscribeStoreManaged(
    storeId: string,
    onEvent: (payload: unknown, kind: "snapshot" | "delta") => void,
    opts: NativeSubscribeOptions = {},
  ): Promise<{ snapshot: unknown; dispose: () => void }> {
    return await this.link.subscribe("native.mesh.store.subscribe", { storeId }, onEvent, opts);
  }

  // ---- DS-1 egress (design-02 §2.4's egress bullet; shapes in contracts mgmt.ts) ----
  //
  // Thin, but not blind: every answer is held to its contract before a caller
  // sees it, and every ask is held to it before the wire does (the F-H3 law
  // `contractValidSpec` states for serves). A refusal is the floor's
  // `RpcCallError`, untouched — `egress.ts` reads its details, because an
  // UNAVAILABLE here is an ANSWER (`egress-unsupported`, `mesh-down`), not a
  // transport failure to retry.

  /** E1 — the node's own SOCKS5 proxy and its credential. `deadlineMs`
   * bounds the ask below the mgmt default (a dial waits on it). */
  async egressProxy(opts?: { deadlineMs?: number }): Promise<MeshEgressProxy> {
    return egressAnswer(
      MeshEgressProxy,
      "native.mesh.egress.proxy",
      await this.link.request("native.mesh.egress.proxy", {}, opts),
    );
  }

  /** E3 — the node's authenticated HTTP CONNECT proxy. */
  async egressHttpProxy(): Promise<MeshEgressProxy> {
    return egressAnswer(
      MeshEgressProxy,
      "native.mesh.egress.httpProxy",
      await this.link.request("native.mesh.egress.httpProxy", {}),
    );
  }

  /** E2 — bind (or re-answer) a loopback route to a fixed tailnet target. */
  async egressRouteAdd(params: MeshEgressRouteAddParams): Promise<MeshEgressRouteBound> {
    const ask = MeshEgressRouteAddParams.safeParse(params);
    if (!ask.success) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `egress route does not match MeshEgressRouteAddParams (${issues(ask.error)})`,
        false,
      );
    }
    return egressAnswer(
      MeshEgressRouteBound,
      "native.mesh.egress.route.add",
      await this.link.request("native.mesh.egress.route.add", params),
    );
  }

  /** E2 — drop a route. NOT_FOUND (already gone) is the floor's to say. */
  async egressRouteRemove(id: string): Promise<MeshEgressRouteRef> {
    return egressAnswer(
      MeshEgressRouteRef,
      "native.mesh.egress.route.remove",
      await this.link.request("native.mesh.egress.route.remove", { id }),
    );
  }

  /** E2 — the node's route table. */
  async egressRouteList(): Promise<MeshEgressRouteTable> {
    return egressAnswer(
      MeshEgressRouteTable,
      "native.mesh.egress.route.list",
      await this.link.request("native.mesh.egress.route.list", {}),
    );
  }

  /** E2 — the route table's stream: the snapshot now, then the WHOLE table on
   * every move. An emptied table is the facade's reset (a node teardown or
   * rebuild), and NativeLink replays the subscription on reconnect with a
   * fresh snapshot, so a floor restart reads the same way (P5). A payload
   * outside the contract is dropped, never guessed at. */
  async subscribeEgressRoutes(
    onTable: (table: MeshEgressRouteTable) => void,
  ): Promise<{ snapshot: MeshEgressRouteTable; dispose: () => void }> {
    const { snapshot, dispose } = await this.link.subscribe(
      "native.mesh.egress.route.subscribe",
      {},
      (payload) => {
        const table = MeshEgressRouteTable.safeParse(payload);
        if (table.success) onTable(table.data);
      },
    );
    try {
      return {
        snapshot: egressAnswer(
          MeshEgressRouteTable,
          "native.mesh.egress.route.subscribe",
          snapshot,
        ),
        dispose,
      };
    } catch (error) {
      dispose();
      throw error;
    }
  }
}

/** What `egressAnswer` needs of a contract schema — structural, so fieldd
 * reads zod's `safeParse` without depending on zod itself. */
interface Contract<T> {
  safeParse(raw: unknown): { success: true; data: T } | { success: false; error: ContractIssues };
}
interface ContractIssues {
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>;
}

/** Hold a floor's egress answer to its contract. The floor outlives fieldd, so
 * a skewed floor is an ordinary case; a shape outside the contract is an
 * INTERNAL failure with the reason, never a partially trusted value. */
function egressAnswer<T>(schema: Contract<T>, method: string, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new RpcCallError(
    "INTERNAL",
    `${method} answered outside its contract (${issues(parsed.error)})`,
    false,
  );
}

function issues(error: ContractIssues): string {
  return error.issues
    .map((issue) => `${issue.path.map(String).join(".") || "<root>"}: ${issue.message}`)
    .join("; ");
}

/** Tolerant reader for a serve stream entry — full (snapshot) or partial (delta).
 * `status` is validated against the contract enum; a missing name is the only
 * hard reject. */
function coerceRuntimeEntry(raw: unknown): ({ name: string } & Partial<RuntimeEntry>) | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const serveId = typeof o["serveId"] === "string" ? o["serveId"] : o["name"];
  if (typeof serveId !== "string") return null;
  const out: { name: string } & Partial<RuntimeEntry> = { name: serveId };
  const st = ServeStatus.safeParse(o["status"]);
  if (st.success) out.status = st.data;
  if (typeof o["url"] === "string") out.url = o["url"];
  if (typeof o["error"] === "string") out.error = o["error"];
  return out;
}

/** EL9 / contracts-first (F-H3, 2026-09-14) — the spec as THE CONTRACT
 * describes it, or a throw before a byte reaches the node.
 *
 * `ServeConfig` is what the floor's mgmt handler and the typify'd Rust twin are
 * both built from, and this client used to forward whatever a caller handed it.
 * That is how the terminal listener's `target: {kind: "routes"}` and its
 * `routes` array shipped for a whole slice while the contract still described
 * two target arms and no routes at all: the wire moved and the golden fixture
 * kept pinning a shape nothing on this seam sent. A parse here is what makes
 * that impossible to repeat — a spec the contract cannot describe never
 * reaches the wire, and lands in the serve's `error` state with the reason
 * instead of silently becoming a live proxy.
 *
 * The SPEC is returned, never zod's output: this VALIDATES, it does not
 * reshape. (The schema is `.passthrough()`, so a caller's unknown fields ride
 * along exactly as the tolerant-reader law says they must.) */
/** One serve as `native.mesh.serve.list` projects it: the declared target,
 * allow and tls re-hydrated from the floor's cache, never a secret. */
interface ListedServe {
  serveId?: string;
  name: string;
  url?: string;
  listenPort?: number;
  target?: { kind?: string; port?: number; path?: string; staticIndexSha256?: string } | null;
  allow?: string[] | null;
  tls?: boolean;
}

/** Whether a listed freeway-door serve is the one this spec declares: the same
 * listener, port target, allow and tls. The secret cannot be compared and need
 * not be — the floor admits a freeway-door serve only with its own. */
function sameFloorDoorServe(listed: ListedServe, spec: ServeSpec): boolean {
  if (spec.target.kind !== "port" || listed.target?.kind !== "port") return false;
  return (
    listed.listenPort === spec.listenPort &&
    listed.target.port === spec.target.port &&
    JSON.stringify(listed.allow ?? []) === JSON.stringify(spec.allow ?? []) &&
    (listed.tls ?? null) === (spec.tls ?? null)
  );
}

function contractValidSpec(spec: ServeSpec): ServeSpec {
  const parsed = ServeConfig.safeParse(spec);
  if (parsed.success) return spec;
  const why = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
    .join("; ");
  throw new Error(`serve "${serveKey(spec)}" does not match ServeConfig (${why})`);
}

function serveKey(spec: Pick<ServeSpec, "serveId" | "name">): string {
  return spec.serveId ?? spec.name;
}

/** Whether the floor's health says its mesh node is UP: the `mesh-gateway`
 * unit (contracts `UnitHealth`) at `up`. The node's own word, read where the
 * floor publishes it — never inferred from a call that happened to answer.
 * Tolerant: the payload arrives cast, and a floor that sends no `units` (an
 * older or skewed one) reads as "not known up", never as a throw. */
export function meshNodeUp(health: NativeHealth | undefined): boolean {
  const units: readonly NativeHealth["units"][number][] | undefined = health?.units;
  return units?.some((unit) => unit.unit === "mesh-gateway" && unit.state === "up") ?? false;
}
