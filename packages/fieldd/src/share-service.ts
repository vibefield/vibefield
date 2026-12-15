// PB-2 (track PB, Publish and Share; PB-D5 (a) one public door per Mac with a secret path per share, PB-D6 (a) a
// visitor is nobody, PB-D7 (b) a link lives until it is stopped, PB-D8 (a) the phone shares by asking the Mac; The App
// Window's AW-D4 (a): the first Share asks nothing more) — this desktop's shares and its ONE public door.
//
// A share is the person's press (PB-L2): `artifact.share.open` from a window or the phone, never an agent's tool. It
// mints a key (128 random bits, lowercase base32) and keeps `{target, key, openedAt}` in the published apps' private
// registry (publish-service.ts holds the file; the key is in that file and in the door's route, and in no log, audit
// record or other file). The door is one Funnel serve on this Mac's node (`PUBLIC_SHARE.SERVE_ID`, inside AH's
// `artifact-` namespace, so a restarted fieldd adopts it and never sweeps it as a stray), whose whole surface is one
// route per share: `/s/<key>` onto the kept folder of the app's version on show (or the page's held file), under the
// app's own policy headers. Routes change IN PLACE (`native.mesh.serve.update`, truffle 0.7.31), so opening or stopping
// one share never drops another's visitors. The door opens with the first share and closes with the last.
//
// Honest states (`SHARE_STATES`, DESIGN.md §9 "Share's words"): the door is opened only when the node's Funnel status
// reads ready. Otherwise every share says why (needs-https, needs-approval with Tailscale's own link, unavailable with
// its reason) and the share is KEPT: the press was made, so the moment the person approves (the Funnel stream moves)
// the door opens without a second press. A target this desktop cannot serve (no linked login, no file) is answered
// unavailable and nothing is kept. `opening` covers the first reach of a newly opened door (PUBLIC_SHARE.OPENING_MS).
//
// What this service never does: read a byte of a shared folder (EL2: the sidecar serves it), log a key, or let a
// request through the door name anyone (PB-3's data calls ask `cameThroughPublicDoor`, contracts publish.ts).

import { randomBytes } from "node:crypto";
import {
  type NativeMeshFunnelStatus,
  PUBLIC_SHARE,
  type PublicDoorView,
  type PublicServeRoute,
  publicShareLink,
  type ServeHeader,
  type ShareBoard,
  type ShareRecord,
  type ShareTarget,
  type ShareView,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { ServeSpec, ServeState } from "./mesh-client";
import { isMeshNodeGate } from "./mesh-stream";
import { RpcCallError } from "./native-link";
import type { PublicGrants } from "./vault/public-grants";

/** What one share serves: a folder this desktop keeps, with its policy. */
export interface SharedFolder {
  readonly folder: string;
  readonly staticIndexSha256?: string;
  readonly fallback?: "/index.html";
  readonly headers: readonly ServeHeader[];
}

/** The two kinds of thing a share opens, as this desktop holds them (daemon.ts adapts the real services). */
export interface ShareTargets {
  /** a published app's version on show (PublishService.served); undefined while it has none */
  app(artifactId: string): SharedFolder | undefined;
  /** whether this desktop publishes the app at all (a share of an app that is gone is dropped) */
  hasApp(artifactId: string): boolean;
  /** a page's held file (the made app's built view); undefined when VibeField holds none. Absent: no page shares. */
  page?(appId: string): SharedFolder | undefined;
  /** AP-D9's mark on the app's row (ArtifactService.setPublic) */
  markApp(artifactId: string, shared: boolean): Promise<unknown>;
  /** PB-8 — the artifact id of a page this desktop published (`publishedPageId`), whose row wears the mark as an app's
   * does; undefined for a History page (its mark is the fold's door's join) */
  rowOfPage?(appId: string): string | undefined;
}

/** Where the share records live: the published apps' registry (PublishService), one durable write each. */
export interface ShareStore {
  readonly publicGrants?: PublicGrants | undefined;
  shares(): readonly ShareRecord[];
  setShares(shares: readonly ShareRecord[]): void;
}

/** The public door as the mesh holds it (daemon.ts over MeshClient). */
export interface PublicDoorPort {
  /** Put the door's spec (with its whole table) into the desired serves, or take it out (null), and reconcile. */
  declare(spec: ServeSpec | null): Promise<void>;
  /** Close the door: its serve removed (the `artifact-` namespace is never swept as a stray). */
  remove(): Promise<void>;
  /** Replace the door's routes in place. Throws NOT_FOUND while the door is not placed. */
  update(routes: PublicServeRoute[]): Promise<void>;
  /** The door's serve as the mesh last reported it. */
  state(): ServeState | undefined;
  /** Whether the node lists the door now (a predecessor's, adopted across a fieldd restart). Throws while the node is
   * down. */
  present(): Promise<boolean>;
  /** This node's Funnel status; throws the floor's refusal. */
  funnel(): Promise<NativeMeshFunnelStatus>;
  /** This Mac's MagicDNS name, when the mesh has said it. */
  host(): string | undefined;
  /** Follow the node's Funnel status while any share is kept; the answer stops it. */
  watchFunnel(onChange: () => void): () => void;
  /** The moments the door's serve state may have moved (the serves changed); the answer stops listening. */
  onServes(onChange: () => void): () => void;
}

export interface ShareServiceOptions {
  readonly targets: ShareTargets;
  readonly store: ShareStore;
  readonly door: PublicDoorPort;
  /** whether this desktop has a linked login (no login, no node, no door) */
  readonly linked: () => boolean;
  /** this desktop's id, said on each share (the phone composes `asleep` for a Mac that does not answer) */
  readonly deviceId?: () => string | undefined;
  readonly logger?: Logger;
  readonly now?: () => number;
  /** a key's 26 characters (tests) */
  readonly mintKey?: () => string;
}

/** Why the door cannot open now, as a share says it. */
interface DoorProblem {
  readonly state: "needs-https" | "needs-approval" | "unavailable";
  readonly reason?: string;
  readonly enableUrl?: string;
  readonly text?: string;
}

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/** 128 random bits as 26 lowercase base32 characters (`PUBLIC_SHARE.KEY_CHARS`, the floor's KEY_PATTERN). */
export function mintShareKey(): string {
  const bytes = randomBytes(16);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** One target's identity, compared by value. */
export function shareTargetKey(target: ShareTarget): string {
  return target.kind === "app" ? `app:${target.artifactId}` : `page:${target.appId}`;
}

/** The engine's refusal codes (field-native `PUBLIC_REFUSAL_CODES`), as a share says each. */
function problemOfCode(text: string | undefined): DoorProblem | undefined {
  if (text === undefined) return undefined;
  if (text.includes("[FUNNEL_HTTPS_OFF]")) return { state: "needs-https" };
  if (text.includes("[FUNNEL_NOT_GRANTED]")) return { state: "needs-approval" };
  if (text.includes("[FUNNEL_PORT_NOT_ALLOWED]") || text.includes("[FUNNEL_UNAVAILABLE]"))
    return { state: "unavailable", reason: PUBLIC_SHARE.REASON_CONTROL };
  return undefined;
}

/** A Funnel status that is not ready, as a share says it. */
function problemOfFunnel(status: NativeMeshFunnelStatus): DoorProblem | undefined {
  switch (status.state) {
    case "ready":
      return undefined;
    case "needsHttps":
      return { state: "needs-https", ...(status.text !== undefined ? { text: status.text } : {}) };
    case "needsGrant":
      return {
        state: "needs-approval",
        ...(status.enableUrl !== undefined ? { enableUrl: status.enableUrl } : {}),
        ...(status.text !== undefined ? { text: status.text } : {}),
      };
    default:
      return {
        state: "unavailable",
        reason: PUBLIC_SHARE.REASON_CONTROL,
        ...((status.text ?? status.reason) !== undefined
          ? { text: (status.text ?? status.reason) as string }
          : {}),
      };
  }
}

/** A refused Funnel read, as a share says it: the node down, a floor that cannot, or anything else. */
function problemOfRefusal(error: unknown): DoorProblem {
  if (isMeshNodeGate(error)) return { state: "unavailable", reason: PUBLIC_SHARE.REASON_NO_MESH };
  const details = (error as { details?: { state?: unknown } } | null)?.details;
  if (error instanceof RpcCallError && details?.state === "public-unsupported")
    return { state: "unavailable", reason: PUBLIC_SHARE.REASON_NOT_SUPPORTED };
  return { state: "unavailable", reason: PUBLIC_SHARE.REASON_FAILED };
}

type PendingShare = { created?: ShareRecord };

export class ShareService {
  readonly #opts: ShareServiceOptions;
  readonly #log: Logger;
  readonly #now: () => number;
  /** the sync chain: one pass at a time, each after the act that asked it */
  #chain: Promise<void> = Promise.resolve();
  /** the door is in the desired set (this process declared it) */
  #declared = false;
  readonly #opening = new Map<string, PendingShare>();
  /** A last close can persist before a native refusal. Retry the removal
   * before reporting "stopped", including on a repeated close. */
  readonly #stopping = new Map<string, { prefix: string; target: ShareTarget }>();
  /** when this process saw the door it opened answer active: the start of its first reach */
  #openedAt: number | undefined;
  /** the door was already active when this process first saw it (adopted across a restart): no first reach */
  #adopted = false;
  /** why the door cannot open, from the last pass's Funnel read or the door's own error */
  #problem: DoorProblem | undefined;
  /** the apps this service marked public */
  readonly #marked = new Set<string>();
  readonly #listeners = new Set<(board: ShareBoard) => void>();
  #offFunnel: (() => void) | null = null;
  #offServes: (() => void) | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #lastBoard = "";
  #disposed = false;
  /** the first pass looked for a door no share stands behind (a crash between the last Stop and the door's close) */
  #swept = false;

  constructor(opts: ShareServiceOptions) {
    this.#opts = opts;
    this.#log = (opts.logger ?? createNoopLogger()).child({ component: "share" });
    this.#now = opts.now ?? Date.now;
  }

  /** The boot pass: the door adopted or reopened with the kept shares' table, and the apps' marks set. */
  start(): Promise<void> {
    this.#offServes = this.#opts.door.onServes(() => this.#emit());
    return this.sync();
  }

  dispose(): void {
    this.#disposed = true;
    // An unconfirmed audit outcome cannot become an approved restart.
    for (const { created } of this.#opening.values())
      if (created) this.#opts.store.publicGrants?.withdraw(created);
    this.#opening.clear();
    try {
      this.#opts.store.publicGrants?.finish();
    } catch {
      this.#log.warn(
        "fieldd.share.checkpoint_failed",
        "Links require a new Share decision on restart",
        {},
      );
    }
    this.#offServes?.();
    this.#offFunnel?.();
    this.#offFunnel = null;
    if (this.#timer !== null) clearTimeout(this.#timer);
  }

  /** A Stop invalidates an earlier Share even if its audit attempt has
   * not reached the mutation yet. Roll back only this attempt's new key,
   * never a pre-existing approval or a later explicit Share. */
  async openAudited(
    target: ShareTarget,
    audit: (effect: () => Promise<ShareView>, rollback?: () => Promise<void>) => Promise<ShareView>,
  ) {
    if (!this.#opts.store.publicGrants) return audit(() => this.open(target));
    const id = shareTargetKey(target);
    if (this.#opening.has(id) || this.#stopping.has(id))
      return audit(async () => {
        throw new RpcCallError("UNAVAILABLE", "A sharing change is already in progress", true);
      });
    const pending: PendingShare = {};
    this.#opening.set(id, pending);
    const check = () => {
      if (this.#disposed || this.#opening.get(id) !== pending)
        throw new RpcCallError("UNAVAILABLE", "Share was cancelled", true);
    };
    const rollback = async () => {
      if (
        this.#opening.get(id) === pending &&
        pending.created &&
        this.#opts.store.shares().includes(pending.created)
      )
        await this.close(target);
    };
    try {
      const result = await audit(async () => {
        check();
        const view = await this.#open(target, pending);
        check();
        return view;
      }, rollback);
      check();
      return result;
    } catch (error) {
      // The audit service invokes rollback on outcome failures. Also cover
      // an exception in the effect itself, preserving the original failure.
      await rollback().catch(() => undefined);
      throw error;
    } finally {
      if (this.#opening.get(id) === pending) this.#opening.delete(id);
    }
  }

  /** The person's press: a share opened (or the one standing, with its key), answered with its state. A target this
   * desktop cannot serve answers `unavailable` and keeps nothing; an app it does not publish is NOT_FOUND. */
  open(target: ShareTarget): Promise<ShareView> {
    return this.#open(target);
  }

  async #open(target: ShareTarget, pending?: PendingShare): Promise<ShareView> {
    if (!this.#opts.linked()) return this.#unavailable(target, PUBLIC_SHARE.REASON_NOT_LINKED);
    if (target.kind === "app" && !this.#opts.targets.hasApp(target.artifactId))
      throw new RpcCallError("NOT_FOUND", "no app by that id is published on this computer", false);
    if (this.#folderOf(target) === undefined)
      return this.#unavailable(target, PUBLIC_SHARE.REASON_NO_FILE);
    const id = shareTargetKey(target);
    const records = this.#opts.store.shares();
    if (this.#stopping.has(id))
      throw new RpcCallError("UNAVAILABLE", "Retry Stop Sharing before opening another link", true);
    const prior = records.find((record) => shareTargetKey(record.target) === id);
    if (!prior || !this.#allowed(prior)) {
      if (!prior && records.length >= PUBLIC_SHARE.SHARES)
        throw new RpcCallError(
          "RESOURCE_EXHAUSTED",
          "this computer shares as many as it can",
          false,
          {
            resource: "shares",
            limit: PUBLIC_SHARE.SHARES,
          },
        );
      const key = (this.#opts.mintKey ?? mintShareKey)();
      const openedAt = this.#now();
      const fresh = this.#opts.store.publicGrants?.mint(target, key, openedAt) ?? {
        target,
        key,
        openedAt,
      };
      this.#opts.store.setShares([...records.filter((row) => row !== prior), fresh]);
      if (pending) pending.created = fresh;
    }
    await this.sync();
    return this.view(target);
  }

  #allowed(record: ShareRecord) {
    return (
      !this.#stopping.has(shareTargetKey(record.target)) &&
      (this.#opts.store.publicGrants?.allows(record) ?? true)
    );
  }

  #withhold(previous: ShareRecord) {
    this.#stopping.set(shareTargetKey(previous.target), {
      target: previous.target,
      prefix: PUBLIC_SHARE.PATH_PREFIX + previous.key,
    });
    this.#opts.store.publicGrants?.withdraw(previous);
  }

  /** Only after caller admission and parameter validation. Suspend consent in
   * memory before audit can stall or fail. The audit gate still owns every
   * registry edit. Until clean shutdown the profile is already armed. */
  async closeAudited(
    target: ShareTarget,
    audit: (effect: () => Promise<ShareView>) => Promise<ShareView>,
  ) {
    this.#opening.delete(shareTargetKey(target));
    const prior =
      this.#opts.store.publicGrants &&
      this.#opts.store
        .shares()
        .find((row) => shareTargetKey(row.target) === shareTargetKey(target));
    if (prior) this.#withhold(prior);
    let entered = false;
    try {
      return await audit(() => {
        entered = true;
        // A second Stop might have completed and the person explicitly
        // shared again while this audit was blocked. Never revoke a newer grant.
        if (
          this.#opts.store.publicGrants &&
          this.#opts.store
            .shares()
            .find((row) => shareTargetKey(row.target) === shareTargetKey(target)) !== prior
        )
          throw new RpcCallError(
            "UNAVAILABLE",
            "The shared link changed. Review the current link.",
            true,
          );
        return this.#close(target);
      });
    } catch (error) {
      if (prior && !entered) await this.sync();
      throw error;
    }
  }

  /** The person's Stop: the route goes at once, the link opens nothing, and the key is never used again. */
  close(target: ShareTarget): Promise<ShareView> {
    this.#opening.delete(shareTargetKey(target));
    return this.#close(target);
  }

  async #close(target: ShareTarget): Promise<ShareView> {
    const id = shareTargetKey(target);
    const records = this.#opts.store.shares();
    const kept = records.filter((record) => shareTargetKey(record.target) !== id);
    const previous = records.find((record) => shareTargetKey(record.target) === id);
    if (previous) {
      // Stop granting access synchronously, even if the registry volume is
      // full. A failed write must never be reported as a durable Stop.
      this.#withhold(previous);
      try {
        this.#opts.store.setShares(kept);
      } catch {
        await this.sync();
        throw new RpcCallError(
          "UNAVAILABLE",
          this.#opts.store.publicGrants
            ? "The link is blocked. Retry Stop Sharing to finish removing it."
            : "Could not save Stop Sharing. Retry before restarting or the link may reopen.",
          true,
        );
      }
    }
    if (this.#stopping.has(id)) {
      await this.sync(true);
      this.#stopping.delete(id);
      this.#emit();
    }
    return { target, state: "stopped", ...this.#device() };
  }

  /** A native table may outlive its owner or a failed update. A pending
   * Stop denies that table even if the old record remains on disk. */
  permitsPublicRoutes(routes: readonly PublicServeRoute[]) {
    if (this.#disposed) return false;
    if (this.#opts.store.publicGrants) {
      const allowed = new Set(
        this.#opts.store
          .shares()
          .filter((row) => this.#allowed(row))
          .map((row) => PUBLIC_SHARE.PATH_PREFIX + row.key),
      );
      return routes.every((route) => allowed.has(route.prefix));
    }
    if (!this.#stopping.size) return true;
    const pending = new Set([...this.#stopping.values()].map((row) => row.prefix));
    return routes.every((route) => !pending.has(route.prefix));
  }

  /** A share's state as this desktop holds it. */
  view(target: ShareTarget): ShareView {
    const id = shareTargetKey(target);
    const record = this.#opts.store.shares().find((r) => shareTargetKey(r.target) === id);
    if (this.#opts.store.publicGrants && this.#stopping.has(id)) return this.#stoppingView(target);
    if (record === undefined) return { target, state: "off", ...this.#device() };
    return this.#viewOf(record);
  }

  /** The door and every share, whole (`artifact.share.subscribe`'s value). */
  board(): ShareBoard {
    const records = this.#opts.store.shares();
    const shares = records.map((record) => this.#viewOf(record));
    if (this.#opts.store.publicGrants && this.#stopping.size) {
      const shown = new Set(records.map((row) => shareTargetKey(row.target)));
      for (const [id, { target }] of this.#stopping)
        if (!shown.has(id)) shares.push(this.#stoppingView(target));
    }
    return { door: this.#doorView(shares), shares };
  }

  /** PB-3's port: the origin a visitor reaches a shared app at (`https://<this Mac's MagicDNS name>`), while its share
   * is routed (opening or on); otherwise undefined. Never the key: the origin is the door's, the path is the share's. */
  publicOrigin(target: ShareTarget): string | undefined {
    const view = this.view(target);
    if (view.state !== "on" && view.state !== "opening") return undefined;
    const host = this.#opts.door.host();
    return host === undefined ? undefined : `https://${host}`;
  }

  /** Whether an app's or a page's share stands (the rows' public mark). */
  isShared(target: ShareTarget): boolean {
    const id = shareTargetKey(target);
    return this.#opts.store
      .shares()
      .some((record) => shareTargetKey(record.target) === id && this.#allowed(record));
  }

  /** `artifact.share.subscribe`: every whole board that differs from the last; the answer stops listening. */
  onBoard(listener: (board: ShareBoard) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** One pass: the records held to what still exists, the door declared or closed, its table replaced, the marks set.
   * Background repairs update share state. A user's Stop must confirm the
   * replacement or removal, or explicitly report a retryable failure. */
  sync(confirmStop = false): Promise<void> {
    const run = this.#chain.then(() => this.#pass(confirmStop));
    this.#chain = run.catch(() => undefined);
    return run.catch((error: unknown) => {
      if (confirmStop)
        throw new RpcCallError("UNAVAILABLE", "Could not confirm removal of the shared link", true);
      this.#log.warn(
        "fieldd.share.sync_failed",
        "The public door could not be brought up to date",
        {
          error: error instanceof Error ? error.name : "unknown",
        },
      );
    });
  }

  async #pass(confirmStop: boolean): Promise<void> {
    if (this.#disposed) {
      if (confirmStop) throw new Error("Public door stopped");
      return;
    }
    const door = this.#opts.door;
    // a share of an app this desktop no longer publishes goes with it
    const records = this.#opts.store.shares();
    const retained = records.filter(
      (record) =>
        record.target.kind !== "app" || this.#opts.targets.hasApp(record.target.artifactId),
    );
    if (retained.length !== records.length) this.#opts.store.setShares(retained);
    const live = retained.filter((record) => this.#allowed(record));

    await this.#mark(live);
    if (live.length === 0 || !this.#opts.linked()) {
      this.#offFunnel?.();
      this.#offFunnel = null;
      this.#problem = undefined;
      if (this.#declared || (confirmStop && (await door.present()))) {
        this.#openedAt = undefined;
        this.#adopted = false;
        await door.declare(null);
        await door.remove();
        this.#declared = false;
      } else if (!this.#swept && (await door.present().catch(() => false))) {
        // a door the floor kept with no share behind it (fieldd stopped between the last Stop and the close): closed
        await door.remove().catch(() => undefined);
      }
      this.#swept = true;
      this.#emit();
      return;
    }
    this.#swept = true;
    this.#offFunnel ??= door.watchFunnel(() => void this.sync());

    const routes = this.#routes(live);
    if (!this.#declared) {
      // a door the floor kept across a fieldd restart is adopted as it stands: no first reach, and its routes replaced
      this.#adopted = confirmStop ? await door.present() : await door.present().catch(() => false);
      if (!this.#adopted) {
        // a new door opens only when the node may funnel; a share kept meanwhile opens at the Funnel stream's change
        try {
          this.#problem = problemOfFunnel(await door.funnel());
        } catch (error) {
          this.#problem = problemOfRefusal(error);
        }
        if (this.#problem !== undefined) {
          this.#emit();
          return;
        }
      }
      this.#declared = true;
    }
    // Marking, discovery and declaration all yield. Stop invalidates
    // consent synchronously and queues the next repair behind this pass.
    const checkCurrent = () => {
      if (this.#opts.store.publicGrants && live.some((record) => !this.#allowed(record)))
        throw new Error("Public grants changed during renewal");
    };
    checkCurrent();
    await door.declare(this.#spec(routes));
    checkCurrent();
    try {
      await door.update(routes);
      this.#problem = undefined;
    } catch (error) {
      // the add itself failed (the door's serve carries the engine's words), or the floor cannot change routes
      this.#problem =
        problemOfCode(door.state()?.error) ??
        (error instanceof RpcCallError && error.kind === "NOT_FOUND"
          ? undefined
          : problemOfRefusal(error));
      if (confirmStop && !(error instanceof RpcCallError && error.kind === "NOT_FOUND"))
        throw error;
    }
    this.#emit();
  }

  #spec(routes: PublicServeRoute[]): ServeSpec {
    return {
      serveId: PUBLIC_SHARE.SERVE_ID,
      name: PUBLIC_SHARE.SERVE_NAME,
      target: { kind: "public" },
      publicRoutes: routes,
    };
  }

  #routes(records: readonly ShareRecord[]): PublicServeRoute[] {
    const routes: PublicServeRoute[] = [];
    for (const record of records) {
      const folder = this.#folderOf(record.target);
      if (folder === undefined) continue;
      routes.push({
        prefix: `${PUBLIC_SHARE.PATH_PREFIX}${record.key}`,
        dir: folder.folder,
        ...(folder.staticIndexSha256 ? { staticIndexSha256: folder.staticIndexSha256 } : {}),
        ...(folder.fallback !== undefined ? { fallback: folder.fallback } : {}),
        ...(folder.headers.length > 0 ? { headers: [...folder.headers] } : {}),
      });
    }
    return routes;
  }

  #folderOf(target: ShareTarget): SharedFolder | undefined {
    return target.kind === "app"
      ? this.#opts.targets.app(target.artifactId)
      : this.#opts.targets.page?.(target.appId);
  }

  async #mark(records: readonly ShareRecord[]): Promise<void> {
    const shared = new Set(
      records.flatMap((record) => {
        if (record.target.kind === "app") return [record.target.artifactId];
        const row = this.#opts.targets.rowOfPage?.(record.target.appId);
        return row === undefined ? [] : [row];
      }),
    );
    if (!this.#swept && this.#opts.store.publicGrants) {
      // Clear stale public badges left behind by an interrupted session.
      for (const { target } of this.#opts.store.shares()) {
        const id =
          target.kind === "app" ? target.artifactId : this.#opts.targets.rowOfPage?.(target.appId);
        if (id !== undefined && !shared.has(id)) this.#marked.add(id);
      }
    }
    for (const artifactId of shared) {
      if (this.#marked.has(artifactId)) continue;
      await this.#opts.targets.markApp(artifactId, true).catch(() => undefined);
      this.#marked.add(artifactId);
    }
    for (const artifactId of [...this.#marked]) {
      if (shared.has(artifactId)) continue;
      await this.#opts.targets.markApp(artifactId, false).catch(() => undefined);
      this.#marked.delete(artifactId);
    }
  }

  /** The door's own state, from the last pass and the mesh's word on its serve. */
  #doorState(): { state: PublicDoorView["state"]; problem?: DoorProblem } {
    if (!this.#declared) {
      if (this.#problem !== undefined)
        return { state: this.#problem.state, problem: this.#problem };
      return { state: "closed" };
    }
    const serve = this.#opts.door.state();
    if (this.#problem !== undefined) return { state: this.#problem.state, problem: this.#problem };
    if (serve?.status === "error") {
      const problem = problemOfCode(serve.error) ?? {
        state: "unavailable" as const,
        reason: PUBLIC_SHARE.REASON_FAILED,
      };
      return { state: problem.state, problem };
    }
    if (serve?.status !== "active") return { state: "opening" };
    if (this.#adopted) return { state: "open" };
    const now = this.#now();
    this.#openedAt ??= now;
    return now - this.#openedAt < PUBLIC_SHARE.OPENING_MS
      ? { state: "opening" }
      : { state: "open" };
  }

  #doorView(shares: readonly ShareView[]): PublicDoorView {
    const { state, problem } = this.#doorState();
    return {
      state: shares.length === 0 && !this.#declared ? "closed" : state,
      ...(problem?.enableUrl !== undefined ? { enableUrl: problem.enableUrl } : {}),
      ...(problem?.reason !== undefined ? { reason: problem.reason } : {}),
      ...(problem?.text !== undefined ? { text: problem.text } : {}),
      shares: shares.filter((share) => share.state === "on" || share.state === "opening").length,
    };
  }

  #stoppingView(target: ShareTarget): ShareView {
    return {
      ...this.#unavailable(target, PUBLIC_SHARE.REASON_STOP_PENDING),
      text: "Stop Sharing needs confirmation. Retry to finish removing this link.",
    };
  }
  #viewOf(record: ShareRecord): ShareView {
    const target = record.target;
    if (this.#stopping.has(shareTargetKey(target)))
      return this.#opts.store.publicGrants
        ? this.#stoppingView(target)
        : this.#unavailable(target, PUBLIC_SHARE.REASON_FAILED, record.openedAt);
    if (!this.#allowed(record))
      return {
        ...this.#unavailable(target, PUBLIC_SHARE.REASON_INACTIVE_LINK, record.openedAt),
        text: "This link is inactive. Choose Share again to create a new link.",
      };
    if (!this.#opts.linked())
      return this.#unavailable(target, PUBLIC_SHARE.REASON_NOT_LINKED, record.openedAt);
    if (this.#folderOf(target) === undefined)
      return this.#unavailable(target, PUBLIC_SHARE.REASON_NO_FILE, record.openedAt);
    const { state, problem } = this.#doorState();
    const since = { since: record.openedAt };
    if (problem !== undefined || state === "closed") {
      const said = problem ?? { state: "unavailable" as const, reason: PUBLIC_SHARE.REASON_FAILED };
      return {
        target,
        state: said.state,
        ...(said.enableUrl !== undefined ? { enableUrl: said.enableUrl } : {}),
        ...(said.reason !== undefined ? { reason: said.reason } : {}),
        ...(said.text !== undefined ? { text: said.text } : {}),
        ...since,
        ...this.#device(),
      };
    }
    const host = this.#opts.door.host();
    const link = host === undefined ? undefined : publicShareLink(host, record.key);
    // no name to say yet: the door is up and the link is not, so it is still opening
    const shown = link === undefined ? "opening" : state === "open" ? "on" : "opening";
    return {
      target,
      state: shown,
      ...(link !== undefined ? { link, code: link } : {}),
      ...since,
      ...this.#device(),
    };
  }

  #unavailable(target: ShareTarget, reason: string, since?: number): ShareView {
    return {
      target,
      state: "unavailable",
      reason,
      ...(since !== undefined ? { since } : {}),
      ...this.#device(),
    };
  }

  #device(): { device?: string } {
    const device = this.#opts.deviceId?.();
    return device !== undefined ? { device } : {};
  }

  /** Tell the board's listeners when it moved, and wake once more when a first reach ends. */
  #emit(): void {
    if (this.#disposed) return;
    const board = this.board();
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    if (board.door.state === "opening" && this.#openedAt !== undefined) {
      const left = this.#openedAt + PUBLIC_SHARE.OPENING_MS - this.#now();
      if (left > 0) {
        this.#timer = setTimeout(() => {
          this.#timer = null;
          this.#emit();
        }, left + 50);
        this.#timer.unref?.();
      }
    }
    const said = JSON.stringify(board);
    if (said === this.#lastBoard) return;
    this.#lastBoard = said;
    for (const listener of this.#listeners) {
      try {
        listener(board);
      } catch {
        // a listener's fault is its own
      }
    }
  }
}
