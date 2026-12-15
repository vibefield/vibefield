import { createHash, randomBytes } from "node:crypto";
import {
  accessSync,
  closeSync,
  constants,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  mkdir as mkdirAsync,
  open as openAsync,
  rename as renameAsync,
  writeFile as writeFileAsync,
} from "node:fs/promises";
import { connect as connectTcp } from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { connect as connectTls } from "node:tls";
import { isDeepStrictEqual } from "node:util";
import {
  ARTIFACT_INTENT_FILE,
  ARTIFACT_LIMITS,
  ARTIFACT_SERVE_PREFIX,
  ARTIFACT_TECHNICAL_NAME_PREFIX,
  ArtifactCatalogEntry,
  type ArtifactCatalogSlice,
  type ArtifactPublishedFacts,
  type ArtifactPublishParams,
  ArtifactPublishV2Params,
  ArtifactRefreshPreviewResult,
  type ArtifactSource,
  ArtifactStatus,
  type ArtifactUnpublishParams,
  type ArtifactUpdateParams,
  ArtifactView,
  type DealtIcon,
  type DeviceInfo,
  LAYOUT,
  LegacyArtifactPublishParams,
  LocalArtifactIntent,
  MESH_CONTROL_LIMITS,
  type ServeAppApi,
  type ServeHeader,
  ServeHeaders,
  ShellArtifactPreviewUrl,
  type ShellWebContentsCaptureArtifactPreviewParams,
  type ShellWebContentsCaptureArtifactPreviewResult,
  STORES,
} from "@vibefield/contracts";
import { createNoopLogger, durableRenameSync, type Logger } from "@vibefield/logging";
import { canonicalTailnetDnsName } from "./device-service";
import { MESH_BUS_CARRIES_CONTENT } from "./mesh-bus";
import type { ObservedServe, ServeSpec, ServeState } from "./mesh-client";
import { type NativeSubscribeOptions, RpcCallError } from "./native-link";
import { serveAllowGlob } from "./terminal-serve";

// ArtifactService (AH-1; artifact-hub §4/§5) owns source-local, durable serving
// intent. The Truffle listener is derived state: an intent fingerprints the
// complete effective config into serveId, so list-by-id is an equality proof
// even though Truffle deliberately does not echo routes/TLS/allow on list.
//
// This service never handles page bytes. It asks the mesh facade to create one
// HTTPS listener and performs only bounded control probes against the source.

export interface ArtifactServeBridge {
  /** Replace artifact serves; the daemon composes the product serve around it. */
  declare(specs: ServeSpec[]): Promise<void>;
  /** Remove one exact engine identity. NOT_FOUND is converged success. */
  remove(serveId: string): Promise<{ removed: boolean }>;
  /** Fused desired/runtime states, including the separately composed product serve. */
  states(): ServeState[];
  /** Raw native inventory used only to avoid listener-port collisions. */
  observed(): Promise<ObservedServe[]>;
  on(cb: () => void): () => void;
}

/** AH-2's narrow catalog seam. SyncedStore remains an opaque-JSON transport;
 * this service owns validation, self-slice authority, and global projection. */
export interface ArtifactCatalogBridge {
  bootId: string;
  currentDeviceId(): string;
  devices(): DeviceInfo[];
  /** NR — `opts` carries the service's owner of a refused replay down to NativeLink. */
  subscribe(
    cb: (payload: unknown, kind: "snapshot" | "delta") => void,
    opts?: NativeSubscribeOptions,
  ): Promise<{ snapshot: unknown; dispose: () => void }>;
  publish(slice: ArtifactCatalogSlice): Promise<void>;
  onMeshWake(cb: () => void): () => void;
  onDevicesChanged(cb: () => void): () => void;
}

export interface ArtifactServiceOptions {
  /** Rebind only retained publication views when a closed vault has moved. */
  managedReleases?: ReturnType<typeof import("./vault/adapters").storageFor>["publications"];
  dataDir: string;
  bridge: ArtifactServeBridge;
  /** UA-P-0c (D6) — the account an artifact's audience DEFAULTS to. Required,
   * with no fallback, because the fallback was the bug: `allow` defaulted to
   * `[]`, which truffle reads as "the whole tailnet" (RFC 023 §9.7), so every
   * artifact was published to every node unless the publisher said otherwise.
   * A caller that cannot answer this question cannot decide an audience, and
   * silently choosing the widest one for them is what this closes. */
  linkedLogin: () => string | null;
  /** UA-P-0e TEST SEAM — drive the catalog's BUS legs (subscribe + publish)
   * against a scripted bridge, the way `agent-field-publisher.test.ts` drove
   * its publisher (both retired 2026-10-01 with `field.agents.v1`, DS-D14).
   * Defaults to `MESH_BUS_CARRIES_CONTENT`, which UA-P-4 set
   * back to `true`; the daemon never passes it, and a boundary a caller could
   * turn off would not be a boundary. It exists so a focused unit row can drive
   * the bus legs without a mesh, and it kept the code alive and typechecked
   * through the window when the constant was off. */
  meshBus?: boolean;
  /** Required by production from AH-2 onward; optional only for focused AH-1
   * unit tests that exercise the local serving state machine in isolation. */
  catalog?: ArtifactCatalogBridge;
  logger?: Logger;
  now?: () => number;
  random?: () => number;
  /** Test seam; production uses the bounded TCP/TLS/stat probe below. */
  probe?: (source: ArtifactSource) => Promise<boolean>;
  /** false disables the 10s maintenance backstop (unit tests). */
  maintenanceMs?: number | false;
  /** Fault seam for atomic intent persistence. */
  writeIntent?: (path: string, body: string) => void;
  /** Fault seams for reconstructible cache and preview lifecycle work. */
  writeCatalogCache?: (path: string, body: string) => Promise<void>;
  ensurePreviewDir?: (path: string) => void;
  removePreviewDir?: (path: string) => void;
  /** AH-4 control-only shell seam. Electron owns all page/image bytes and the
   * destination path; ArtifactService supplies only revalidated identity. */
  capturePreview?: (
    params: ShellWebContentsCaptureArtifactPreviewParams,
  ) => Promise<ShellWebContentsCaptureArtifactPreviewResult>;
  /** Cheap liveness gate used to avoid scheduling add-time browser work when
   * no desktop provider is registered. Explicit refresh remains best-effort. */
  capturePreviewAvailable?: () => boolean;
  /** MA-3b (the build plan's L7 and L12) — the ports another service holds in
   * AH's range for life: the made apps' serves and the previews serve
   * (`MadeAppService.reservedPorts()`), closed ones included. One reservation
   * set for both, so no port is handed out twice: `#allocatePort` reads it at
   * every allocation, after its wait for the live listeners, beside this
   * service's own intents. Absent: no other holder. */
  otherReservedPorts?: () => ReadonlySet<number>;
  /** PB-3 (2026-12-04) — the data route a published app's PRIVATE serve carries (`/.vibefield/v1`, builder data's app
   * door: `appData.door.routeFor(artifactId, "private")`), asked only for an app whose version on show declares data
   * (`ArtifactPublishedFacts.data`). Read when the serve's spec and its canonical config are built and NEVER stored in
   * the intent: its secret is per fieldd boot. Absent, or answering undefined: no route. */
  appRoute?: (artifactId: string) => ServeAppApi | undefined;
  /** Synchronously retire the private credential and any open streams. */
  rotateAppRoute?: (artifactId: string) => void;
  /** AP-2 (2026-12-04; the lead's ruling 1, R3) — each app's dealt icon (the dealt-icon service's `of`), joined into
   * this desktop's own catalog entries (`ArtifactCatalogEntry.icon`), and told when one moves. Absent: none. */
  icons?: {
    of(target: { kind: "app"; artifactId: string }): DealtIcon | undefined;
    onChanged?(listener: () => void): () => void;
  };
}

interface IntentFileShape {
  v: 2;
  artifacts: unknown[];
}

interface LegacyRegistryShape {
  v?: unknown;
  artifacts?: unknown;
}

interface LegacyEntry {
  name: string;
  target: { kind: "port"; port: number } | { kind: "dir"; path: string };
  allow?: string[];
  publishedAt: number;
}

type ProbeState = "pending" | "ready" | "unavailable";

export interface ArtifactServiceHealth {
  count: number;
  storage: "ready" | "failed";
  sources: { ready: number; unavailable: number; pending: number };
  retiring: number;
}

export interface CanonicalServingConfigV1 {
  v: 1;
  listenPort: number;
  tls: true;
  allow: string[];
  routes: Array<Record<string, unknown>>;
  /** PB-1 — a published app's serve headers; absent on every other artifact, so its serve id is as before */
  headers?: Array<{ name: string; value: string }>;
  /** PB-3 — a published app's data route (its door's port and this boot's secret); absent on every other serve. Part
   * of the id ON PURPOSE: the secret is per fieldd boot, so a published app that keeps data is a NEW serve at each
   * boot (builder data's decision 2). The previous boot's serve, which the floor still holds on the app's port, is
   * retired before the new one is declared (`#retireStranded`), or the new add would find its port taken. */
  appApi?: { targetPort: number; pathSecret: string };
}

/** PB-8 (2026-12-04) — a URL page as the publish service hands it to this service's catalog (`setLinks`): a row of kind
 * `link` on this desktop's slice, which every self desktop reads. Nothing serves it: no intent, no port, no serve. */
export interface ArtifactLinkPage {
  artifactId: string;
  title: string;
  /** the page's own https address (`MadeAppHostedUrl`'s grammar) */
  link: string;
  publishedAt: number;
  updatedAt: number;
  /** its facts: `kind: "page"`, its target id, its version, who published it and from which session */
  published: ArtifactPublishedFacts;
}

/** PB-1 (track PB; PB-D2 (a), 2026-11-26) — what `publishKept` takes: a published app's VERSION, a folder VibeField
 * keeps (publish-service.ts), served as a folder artifact under the app's policy headers. */
export interface KeptArtifactParams {
  artifactId: string;
  title: string;
  /** the kept version's folder: absolute, under LAYOUT.ARTIFACT_PUBLISHED_DIR */
  folder: string;
  staticIndexSha256?: string;
  fallback?: "/index.html";
  /** the app's policy (`madeAppServeHeaders`), read again by `ServeHeaders` */
  headers: readonly ServeHeader[];
  published: ArtifactPublishedFacts;
}

const PORT_DOMAIN = "artifact-port-v1\0";
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
const PROBE_TIMEOUT_MS = 1_000;
const PROBE_CONCURRENCY = 4;
const DEFAULT_MAINTENANCE_MS = 10_000;
const MAX_RETIRING_IDS = 16;
const CATALOG_CACHE_FILE = "field.artifact-catalog-cache.v1.json";
const MAX_CACHED_ORIGINS = MESH_CONTROL_LIMITS.REMOTE_ORIGINS;
const MAX_CATALOG_SNAPSHOT_ORIGINS = MAX_CACHED_ORIGINS + 1;
const MAX_CATALOG_CACHE_BYTES = MAX_CACHED_ORIGINS * ARTIFACT_LIMITS.SLICE_BYTES * 2;

/** AH-D4's frozen first candidate. Linear probing is performed by the service. */
export function artifactPortCandidate(artifactId: string): number {
  const digest = createHash("sha256").update(PORT_DOMAIN).update(artifactId).digest();
  const width = ARTIFACT_LIMITS.LISTEN_PORT_MAX - ARTIFACT_LIMITS.LISTEN_PORT_MIN + 1;
  return ARTIFACT_LIMITS.LISTEN_PORT_MIN + (digest.readUInt32BE(0) % width);
}

/** Recursively key-sorted JSON, with arrays deliberately retaining route order. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortJson(value));
}

/** The complete serving config whose digest is carried in the engine id. */
export function canonicalArtifactServingConfig(
  intent: LocalArtifactIntent,
  previewDir: string,
  appApi?: ServeAppApi,
): CanonicalServingConfigV1 {
  const previewRoute = {
    allow: [],
    dir: previewDir,
    prefix: "/.vibefield/preview",
    stripPrefix: false,
  };
  const sourceRoute =
    intent.source.kind === "proxy"
      ? {
          allow: [],
          prefix: "/",
          stripPrefix: false,
          targetUrl: `${intent.source.scheme}://127.0.0.1:${intent.source.port}`,
        }
      : {
          allow: [],
          dir: intent.source.path,
          ...(intent.source.staticIndexSha256
            ? { staticIndexSha256: intent.source.staticIndexSha256 }
            : {}),
          ...(intent.source.spaFallback !== undefined
            ? { fallback: intent.source.spaFallback }
            : {}),
          prefix: "/",
          stripPrefix: false,
        };
  return {
    v: 1,
    listenPort: intent.listenPort,
    tls: true,
    allow: canonicalAllow(intent.allow),
    // Exact longest-prefix order is part of the digest even though Truffle's
    // matcher is order-independent.
    routes: [previewRoute, sourceRoute],
    // PB-1 — only a published app names headers, so every other serve's id is unchanged
    ...(intent.headers !== undefined && intent.headers.length > 0
      ? { headers: intent.headers.map(({ name, value }) => ({ name, value })) }
      : {}),
    // PB-3 — only a published app that declares data names a route, so every other serve's id is unchanged
    ...(appApi !== undefined
      ? { appApi: { targetPort: appApi.targetPort, pathSecret: appApi.pathSecret } }
      : {}),
  };
}

export function artifactServeId(
  intent: LocalArtifactIntent,
  previewDir: string,
  appApi?: ServeAppApi,
): string {
  const bytes = Buffer.from(
    canonicalJson(canonicalArtifactServingConfig(intent, previewDir, appApi)),
  );
  const fingerprint = base32(createHash("sha256").update(bytes).digest()).slice(0, 16);
  return `${ARTIFACT_SERVE_PREFIX}${intent.artifactId}-${fingerprint}`;
}

export class ArtifactService {
  readonly #bridge: ArtifactServeBridge;
  // A retained entry reserves its port and audience. Only PublishService's
  // verified registry + owner check can authorize a directory this boot.
  readonly #pendingPublications = new Set<string>();
  readonly #managed: ArtifactServiceOptions["managedReleases"];
  readonly #catalog: ArtifactCatalogBridge | undefined;
  readonly #logger: Logger;
  readonly #now: () => number;
  readonly #random: () => number;
  readonly #linkedLogin: () => string | null;
  readonly #meshBus: boolean;
  readonly #probe: (source: ArtifactSource) => Promise<boolean>;
  readonly #maintenanceMs: number | false;
  readonly #writeIntent: (path: string, body: string) => void;
  readonly #writeCatalogCache: (path: string, body: string) => Promise<void>;
  readonly #ensurePreviewDir: (path: string) => void;
  readonly #removePreviewDir: (path: string) => void;
  readonly #capturePreview:
    | ((
        params: ShellWebContentsCaptureArtifactPreviewParams,
      ) => Promise<ShellWebContentsCaptureArtifactPreviewResult>)
    | undefined;
  readonly #capturePreviewAvailable: () => boolean;
  readonly #otherReservedPorts: () => ReadonlySet<number>;
  readonly #appRoute: ArtifactServiceOptions["appRoute"];
  readonly #rotateAppRoute: ArtifactServiceOptions["rotateAppRoute"];
  /** PB-3 — each app's route as this boot first answered it: the same for the whole boot, so a serve id never moves
   * within one (a door that closes at stop would otherwise answer none, and the id with it) */
  readonly #routes = new Map<string, ServeAppApi>();
  /** PB-3 — the first pass that read the node's serves has retired every serve of a published app that is not its
   * current one (a previous boot's, its route's secret now stale) */
  #strandedSwept = false;
  readonly #icons: ArtifactServiceOptions["icons"];
  readonly #registryDir: string;
  readonly #intentPath: string;
  readonly #legacyPath: string;
  readonly #catalogCachePath: string;
  readonly #previewRoot: string;

  #entries = new Map<string, LocalArtifactIntent>();
  /** MA-3f — a port picked and not yet committed, so a made app's allocation
   * cannot pick it in between. */
  readonly #claimedPorts = new Set<number>();
  #legacyEntries: LegacyEntry[] | null = null;
  readonly #probes = new Map<string, ProbeState>();
  readonly #removeErrors = new Set<string>();
  readonly #previewErrors = new Set<string>();
  readonly #listeners = new Set<(statuses: ArtifactStatus[]) => void>();
  /** IN-3 — told at this desktop's own removal of one of its apps (`unpublish`), and at nothing else */
  readonly #removedListeners = new Set<(artifactId: string) => void>();
  readonly #catalogListeners = new Set<(artifacts: ArtifactView[]) => void>();
  /** PB-8 — the URL pages this desktop keeps, as the publish service last handed them (`setLinks`) */
  #links: readonly ArtifactLinkPage[] = [];
  /** Last validated public slices. Peer removal deliberately does not erase a
   * row: DeviceService supplies liveness and a future retirement policy owns
   * garbage collection. The bounded safe cache survives fieldd restarts. */
  readonly #catalogSlices = new Map<string, ArtifactCatalogEntry[]>();
  readonly #availability = new Map<string, { state: ArtifactStatus["status"]; at: number }>();
  #bridgeOff: (() => void) | null = null;
  #catalogMeshOff: (() => void) | null = null;
  #catalogDevicesOff: (() => void) | null = null;
  #iconsOff: (() => void) | null = null;
  #catalogStoreOff: (() => void) | null = null;
  #maintenance: NodeJS.Timeout | null = null;
  #catalogEmitImmediate: NodeJS.Immediate | null = null;
  #catalogCacheImmediate: NodeJS.Immediate | null = null;
  #catalogCacheDirty = false;
  #catalogCacheWrite: Promise<void> = Promise.resolve();
  #chain: Promise<void> = Promise.resolve();
  #previewChain: Promise<void> = Promise.resolve();
  #activePreviewArtifactId: string | null = null;
  #lastSig = "";
  #lastCatalogSig = "";
  #catalogEmitQueued = false;
  #pendingCatalogArtifacts: ArtifactView[] | null = null;
  #lastPublishedCatalogSig = "";
  #catalogSelfDeviceId: string | null = null;
  #catalogSubscribed = false;
  #catalogSyncQueued = false;
  #catalogDirty = true;
  #storageOk = true;
  #started = false;
  #disposed = false;
  #disposePromise: Promise<void> | null = null;

  constructor(opts: ArtifactServiceOptions) {
    this.#bridge = opts.bridge;
    this.#catalog = opts.catalog;
    this.#linkedLogin = opts.linkedLogin;
    this.#meshBus = opts.meshBus ?? MESH_BUS_CARRIES_CONTENT;
    this.#logger = (opts.logger ?? createNoopLogger()).child({ component: "artifacts" });
    this.#now = opts.now ?? Date.now;
    this.#random = opts.random ?? Math.random;
    this.#probe = opts.probe ?? probeArtifactSource;
    this.#maintenanceMs = opts.maintenanceMs ?? DEFAULT_MAINTENANCE_MS;
    this.#writeIntent = opts.writeIntent ?? atomicWriteIntent;
    this.#writeCatalogCache = opts.writeCatalogCache ?? atomicWriteCache;
    this.#ensurePreviewDir =
      opts.ensurePreviewDir ?? ((path) => mkdirSync(path, { recursive: true, mode: 0o700 }));
    this.#removePreviewDir =
      opts.removePreviewDir ?? ((path) => rmSync(path, { recursive: true, force: true }));
    this.#capturePreview = opts.capturePreview;
    this.#capturePreviewAvailable =
      opts.capturePreviewAvailable ?? (() => opts.capturePreview !== undefined);
    this.#otherReservedPorts = opts.otherReservedPorts ?? (() => new Set<number>());
    this.#appRoute = opts.appRoute;
    this.#rotateAppRoute = opts.rotateAppRoute;
    this.#icons = opts.icons;
    this.#registryDir = join(opts.dataDir, ...LAYOUT.REGISTRIES_DIR);
    this.#intentPath = join(this.#registryDir, ARTIFACT_INTENT_FILE);
    this.#legacyPath = join(this.#registryDir, `${STORES.ARTIFACTS}.json`);
    this.#catalogCachePath = join(this.#registryDir, CATALOG_CACHE_FILE);
    this.#previewRoot = join(opts.dataDir, ...LAYOUT.ARTIFACT_PREVIEWS_DIR);
    this.#managed = opts.managedReleases;
    this.#load(opts.managedReleases);
    this.#loadCatalogCache();
  }

  /** Load/migrate, drain durable removals, and declare eligible serves. Mesh
   * unavailability is a normal starting state and never fails daemon boot. */
  start(): Promise<void> {
    return this.#enqueue(async () => {
      if (this.#started || this.#disposed) return;
      this.#started = true;
      this.#bridgeOff = this.#bridge.on(() => {
        if (this.#disposed) return;
        void this.#enqueue(async () => {
          if (this.#disposed) return;
          await this.#adoptObservedUrls();
          this.#emit();
        });
      });
      if (this.#catalog !== undefined) {
        this.#catalogMeshOff = this.#catalog.onMeshWake(() => this.#scheduleCatalogSync());
        this.#catalogDevicesOff = this.#catalog.onDevicesChanged(() => {
          if (this.#disposed) return;
          this.#refreshLocalCatalog(this.statuses());
          this.#emitCatalog();
          this.#scheduleCatalogSync();
        });
      }
      // AP-2 — an app was dealt, or its picture is served now: its own entry carries the new icon
      this.#iconsOff =
        this.#icons?.onChanged?.(() => {
          if (this.#disposed || this.#catalog === undefined) return;
          this.#refreshLocalCatalog(this.statuses());
          this.#emitCatalog();
          this.#scheduleCatalogSync();
        }) ?? null;
      await this.#migrateLegacy();
      await this.#reconcile();
      await this.#syncCatalog();
      void this.#enqueue(async () => {
        await this.#probeAll();
        this.#emit();
      });
      this.#scheduleMaintenance();
    });
  }

  publish(params: ArtifactPublishParams): Promise<ArtifactStatus> {
    const published = this.#enqueue(async () => {
      const normalized = await this.#normalizePublish(params);
      const existing = this.#entries.get(normalized.artifactId);
      if (existing?.published !== undefined && existing.desired === "published")
        throw publishedAppRefusal(normalized.artifactId);
      if (existing === undefined && this.#entries.size >= ARTIFACT_LIMITS.LOCAL_OBJECTS) {
        throw new RpcCallError(
          "RESOURCE_EXHAUSTED",
          `at most ${ARTIFACT_LIMITS.LOCAL_OBJECTS} local artifacts may exist`,
          false,
          { resource: "artifacts", limit: ARTIFACT_LIMITS.LOCAL_OBJECTS },
        );
      }

      const now = this.#now();
      const listenPort = existing?.listenPort ?? (await this.#allocatePort(normalized.artifactId));
      let next: LocalArtifactIntent;
      try {
        next = LocalArtifactIntent.parse({
          artifactId: normalized.artifactId,
          title: normalized.title,
          source: normalized.source,
          listenPort,
          allow: normalized.allow,
          publicTls: true,
          desired: "published",
          retiringServeIds: existing?.retiringServeIds ?? [],
          ...(existing?.lastPublishedUrl !== undefined
            ? { lastPublishedUrl: existing.lastPublishedUrl }
            : {}),
          ...(existing?.previewRevision !== undefined
            ? { previewRevision: existing.previewRevision }
            : {}),
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
          ...(normalized.legacyName !== undefined ? { legacyName: normalized.legacyName } : {}),
        });
        if (existing !== undefined) this.#retireChangedConfig(existing, next);

        const entries = new Map(this.#entries);
        entries.set(next.artifactId, next);
        this.#commit(entries);
      } finally {
        this.#claimedPorts.delete(listenPort);
      }
      this.#probes.set(next.artifactId, "pending");
      await this.#probeOne(next);
      await this.#reconcile();
      return this.#statusFor(this.#entries.get(next.artifactId) ?? next);
    }, true);
    if (this.#capturePreview !== undefined && this.#capturePreviewAvailable()) {
      void published.then(
        (status) => this.#scheduleInitialPreview(status.artifactId),
        () => undefined,
      );
    }
    return published;
  }

  update(params: ArtifactUpdateParams): Promise<ArtifactStatus> {
    return this.#enqueue(async () => {
      const current = this.#entries.get(params.artifactId);
      if (current === undefined) throw artifactNotFound(params.artifactId);
      if (current.desired === "absent") {
        throw new RpcCallError("CONFLICT", "artifact removal is already in progress", true);
      }
      // PB-1 — a published app's source is the version it shows: a version is changed by its own doors
      if (current.published !== undefined && params.source !== undefined)
        throw publishedAppRefusal(params.artifactId);
      const source =
        params.source === undefined ? current.source : normalizeSource(params.source, true);
      const allow = params.allow === undefined ? current.allow : canonicalAllow(params.allow);
      const next = LocalArtifactIntent.parse({
        ...current,
        ...(params.title !== undefined ? { title: params.title } : {}),
        source,
        allow,
        updatedAt: this.#now(),
      });
      const rotate = this.#retireChangedConfig(
        current,
        next,
        !isDeepStrictEqual(current.allow, next.allow),
      );
      const entries = new Map(this.#entries);
      entries.set(next.artifactId, next);
      this.#commit(entries);
      if (rotate) this.#rotate(current);
      if (params.source !== undefined) {
        this.#probes.set(next.artifactId, "pending");
        await this.#probeOne(next);
      }
      await this.#reconcile();
      return this.#statusFor(this.#entries.get(next.artifactId) ?? next);
    }, true);
  }

  unpublish(params: ArtifactUnpublishParams | string): Promise<{ removed: boolean }> {
    return this.#enqueue(async () => {
      const current = this.#findForUnpublish(params);
      if (current === undefined) return { removed: false };
      if (current.desired === "absent") {
        this.#tellRemoved(current.artifactId);
        await this.#reconcile();
        return { removed: true };
      }
      const currentId = this.#serveIdOf(current);
      const retiring = appendRetiring(current.retiringServeIds, currentId);
      const next = LocalArtifactIntent.parse({
        ...current,
        desired: "absent",
        retiringServeIds: retiring,
        updatedAt: this.#now(),
      });
      const entries = new Map(this.#entries);
      entries.set(next.artifactId, next);
      this.#commit(entries);
      this.#rotate(current);
      // IN-3 — the removal is durable now (the intent says absent): an installed copy of it may follow
      this.#tellRemoved(next.artifactId);
      await this.#reconcile();
      return { removed: true };
    }, true);
  }

  /** IN-3 (2026-12-04) — told when this desktop REMOVES one of its own apps: an unpublish, the person's or an agent's,
   * once its intent says absent. The one fact that says an app is gone. Never said at a start, for an intent this
   * desktop could not read, or for another desktop's app (its replicated slice carries no tombstone: an origin that
   * could not read its own record publishes a slice without the app, the same as one whose person removed it). */
  onRemoved(fn: (artifactId: string) => void): () => void {
    this.#removedListeners.add(fn);
    return () => this.#removedListeners.delete(fn);
  }

  #tellRemoved(artifactId: string): void {
    for (const fn of [...this.#removedListeners]) {
      try {
        fn(artifactId);
      } catch (error) {
        this.#logger.warn("fieldd.artifacts.removed_listener_failed", "A removal listener threw", {
          error: errorName(error),
        });
      }
    }
  }

  /** PB-1 — publish, or re-point, a published app at one of its kept versions (`KeptArtifactParams`): a folder artifact
   * whose source is VibeField's own copy, served under the app's policy headers, defaulted to the linked login's
   * audience as every publish is. Its port is the app's for life; a new folder retires the old serve id and declares
   * the new one (remove-before-add, as every source change here). Facts alone (a version dropped) change no serve id.
   * The Live doors refuse to change such an app's source (`publishedAppRefusal`). */
  publishKept(params: KeptArtifactParams): Promise<ArtifactStatus> {
    const kept = this.#enqueue(async () => {
      this.#managed?.check();
      const headers = ServeHeaders.safeParse([...params.headers]);
      if (!headers.success)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "a published app's headers are unreadable",
          false,
        );
      const existing = this.#entries.get(params.artifactId);
      if (existing === undefined && this.#entries.size >= ARTIFACT_LIMITS.LOCAL_OBJECTS) {
        throw new RpcCallError(
          "RESOURCE_EXHAUSTED",
          `at most ${ARTIFACT_LIMITS.LOCAL_OBJECTS} local artifacts may exist`,
          false,
          { resource: "artifacts", limit: ARTIFACT_LIMITS.LOCAL_OBJECTS },
        );
      }
      if (existing !== undefined && existing.published === undefined)
        throw new RpcCallError(
          "CONFLICT",
          "that id names a Live app, which a published version never replaces",
          false,
          { artifactId: params.artifactId },
        );
      const source = normalizeSource(
        {
          kind: "folder",
          path: params.folder,
          ...(params.staticIndexSha256 ? { staticIndexSha256: params.staticIndexSha256 } : {}),
          ...(params.fallback !== undefined ? { spaFallback: params.fallback } : {}),
        },
        true,
        true,
      );
      if (
        this.#managed &&
        (source.kind !== "folder" ||
          source.path !== params.folder ||
          dirname(source.path) !== join(this.#managed.releases, params.artifactId) ||
          !/^[a-f0-9]{64}$/.test(basename(source.path)) ||
          Boolean(this.#managed.repository) !== Boolean(params.staticIndexSha256))
      )
        throw new RpcCallError("PRECONDITION_FAILED", "Invalid managed release", false);
      const allow =
        existing !== undefined && existing.desired === "published"
          ? existing.allow
          : this.#defaultAllow();
      const now = this.#now();
      const listenPort = existing?.listenPort ?? (await this.#allocatePort(params.artifactId));
      let next: LocalArtifactIntent;
      try {
        next = LocalArtifactIntent.parse({
          artifactId: params.artifactId,
          title: params.title,
          source,
          listenPort,
          allow,
          publicTls: true,
          desired: "published",
          retiringServeIds: existing?.retiringServeIds ?? [],
          ...(existing?.lastPublishedUrl !== undefined
            ? { lastPublishedUrl: existing.lastPublishedUrl }
            : {}),
          ...(existing?.previewRevision !== undefined
            ? { previewRevision: existing.previewRevision }
            : {}),
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
          headers: headers.data,
          published: params.published,
          ...(existing?.public === true ? { public: true } : {}),
        });
        const rotate =
          existing !== undefined &&
          !this.#pendingPublications.has(existing.artifactId) &&
          this.#retireChangedConfig(existing, next, true);
        const entries = new Map(this.#entries);
        entries.set(next.artifactId, next);
        this.#managed?.check();
        this.#commit(entries);
        if (rotate && existing) this.#rotate(existing);
        this.#pendingPublications.delete(next.artifactId);
      } finally {
        this.#claimedPorts.delete(listenPort);
      }
      const moved =
        this.#managed !== undefined ||
        existing === undefined ||
        existing.source.kind !== "folder" ||
        existing.source.path !== source.path;
      if (moved) {
        this.#probes.set(next.artifactId, "pending");
        await this.#probeOne(next);
      }
      await this.#reconcile();
      this.#emit();
      return this.#statusFor(this.#entries.get(next.artifactId) ?? next);
    }, true);
    if (this.#capturePreview !== undefined && this.#capturePreviewAvailable()) {
      void kept.then(
        (status) => this.#scheduleInitialPreview(status.artifactId),
        () => undefined,
      );
    }
    return kept;
  }

  /** PB-2 (AP-D9 (a)) — mark an app shared, or not: a fact on its rows, never its serve (the public door is its own
   * serve). Unknown or absent apps change nothing and answer false. */
  setPublic(artifactId: string, shared: boolean): Promise<boolean> {
    return this.#enqueue(async () => {
      const current = this.#entries.get(artifactId);
      if (current === undefined || current.desired === "absent") return false;
      if ((current.public === true) === shared) return true;
      const { public: _was, ...rest } = current;
      const next = LocalArtifactIntent.parse({
        ...rest,
        ...(shared ? { public: true } : {}),
        updatedAt: this.#now(),
      });
      const entries = new Map(this.#entries);
      entries.set(artifactId, next);
      this.#commit(entries);
      this.#emit();
      return true;
    }, true);
  }

  /** PB-1 — a published app's intent as this desktop holds it (its kept folder, its facts), or undefined. */
  keptIntent(artifactId: string): LocalArtifactIntent | undefined {
    const entry = this.#entries.get(artifactId);
    return entry?.published !== undefined &&
      entry.desired === "published" &&
      !this.#pendingPublications.has(artifactId)
      ? entry
      : undefined;
  }

  /** A lease binds the audience, preview root and process-local data door
   * just as tightly as the publication's version and immutable path. */
  allowsPublication(artifactId: string, spec: ServeSpec): boolean {
    const intent = this.keptIntent(artifactId);
    return (
      !!intent &&
      !this.#disposed &&
      !intent.retiringServeIds.length &&
      isDeepStrictEqual(this.#serveSpec(intent), spec)
    );
  }

  refreshPreview(artifactId: string): Promise<ArtifactRefreshPreviewResult> {
    return this.#enqueuePreview(() => this.#captureArtifactPreview(artifactId, false));
  }

  #scheduleInitialPreview(artifactId: string): void {
    if (this.#disposed || this.#capturePreview === undefined || !this.#capturePreviewAvailable())
      return;
    void this.#enqueuePreview(() => this.#captureArtifactPreview(artifactId, true)).catch(
      (error: unknown) => {
        this.#logger.info(
          "fieldd.artifacts.initial_preview_deferred",
          "The add-time artifact preview did not complete",
          { artifactId, error: errorName(error) },
        );
      },
    );
  }

  async #captureArtifactPreview(
    artifactId: string,
    initialOnly: boolean,
  ): Promise<ArtifactRefreshPreviewResult> {
    const prepared = await this.#prepareArtifactPreview(artifactId, initialOnly);
    if (!prepared.ready) return prepared.result;

    try {
      let captured: ShellWebContentsCaptureArtifactPreviewResult;
      try {
        captured = await prepared.capture(prepared.params);
      } catch (error) {
        const reason = previewCaptureFailure(error);
        this.#logger.info(
          "fieldd.artifacts.preview_capture_failed",
          "An artifact preview capture failed safely",
          { artifactId, error: errorName(error) },
        );
        return ArtifactRefreshPreviewResult.parse({ artifactId, captured: false, reason });
      }

      return await this.#enqueue(async () => {
        const current = this.#entries.get(artifactId);
        if (current === undefined || current.desired === "absent") {
          return ArtifactRefreshPreviewResult.parse({
            artifactId,
            captured: false,
            reason: "artifact is no longer published",
          });
        }
        // Re-read the authoritative intent after browser work. The listener
        // may have been reconfigured while capture ran; it must still own a
        // validated root URL on its reserved port before a revision can move.
        if (captureUrlFor(current) === undefined) {
          return ArtifactRefreshPreviewResult.parse({
            artifactId,
            captured: false,
            reason: "artifact URL changed during preview capture",
          });
        }
        if (current.previewRevision === Number.MAX_SAFE_INTEGER) {
          return ArtifactRefreshPreviewResult.parse({
            artifactId,
            captured: false,
            reason: "preview revision limit reached",
          });
        }

        const title =
          captured.title !== undefined &&
          current.previewRevision === undefined &&
          current.title === generatedArtifactTitle(current)
            ? captured.title
            : current.title;
        const next = LocalArtifactIntent.parse({
          ...current,
          title,
          previewRevision: (current.previewRevision ?? 0) + 1,
          updatedAt: this.#now(),
        });
        const entries = new Map(this.#entries);
        entries.set(artifactId, next);
        this.#commit(entries);
        this.#emit();
        return ArtifactRefreshPreviewResult.parse({
          artifactId,
          captured: true,
          previewRevision: next.previewRevision,
          ...(title !== current.title ? { title } : {}),
        });
      }, true);
    } finally {
      // The broker has answered. After a result or a refusal, Electron's
      // operation, its atomic file replace included, has settled. After a
      // timeout the broker answered on its own timer and sent Electron a
      // cancel, so Electron may still be working. Unpublish cleanup may remove
      // the preview directory now even so: Electron writes a temporary file in
      // that directory and renames it over the picture last, so removing the
      // directory takes the write with it, and an absent intent is kept until
      // its directory is gone. The one leftover this allows is an empty
      // directory, when Electron begins a capture only after the broker gave up
      // on it. (Corrected 2026-11-17, item 517: this said Electron's operation
      // had always settled here.)
      this.#activePreviewArtifactId = null;
      await this.#enqueue(async () => {
        if (!this.#disposed && this.#entries.get(artifactId)?.desired === "absent") {
          await this.#reconcile();
        }
      });
    }
  }

  #prepareArtifactPreview(
    artifactId: string,
    initialOnly: boolean,
  ): Promise<
    | { ready: false; result: ArtifactRefreshPreviewResult }
    | {
        ready: true;
        capture: NonNullable<ArtifactServiceOptions["capturePreview"]>;
        params: ShellWebContentsCaptureArtifactPreviewParams;
      }
  > {
    return this.#enqueue(async () => {
      const current = this.#entries.get(artifactId);
      if (current === undefined) throw artifactNotFound(artifactId);
      if (current.desired === "absent") {
        throw new RpcCallError("CONFLICT", "artifact removal is already in progress", true);
      }
      if (initialOnly && current.previewRevision !== undefined) {
        return {
          ready: false as const,
          result: ArtifactRefreshPreviewResult.parse({
            artifactId,
            captured: false,
            reason: "artifact already has a preview",
          }),
        };
      }
      if (current.previewRevision === Number.MAX_SAFE_INTEGER) {
        return {
          ready: false as const,
          result: ArtifactRefreshPreviewResult.parse({
            artifactId,
            captured: false,
            reason: "preview revision limit reached",
          }),
        };
      }
      const capture = this.#capturePreview;
      if (capture === undefined || !this.#capturePreviewAvailable()) {
        return {
          ready: false as const,
          result: ArtifactRefreshPreviewResult.parse({
            artifactId,
            captured: false,
            reason: "desktop preview capture is unavailable",
          }),
        };
      }
      const url = captureUrlFor(current);
      if (url === undefined) {
        return {
          ready: false as const,
          result: ArtifactRefreshPreviewResult.parse({
            artifactId,
            captured: false,
            reason: "artifact URL is not ready",
          }),
        };
      }
      this.#activePreviewArtifactId = artifactId;
      return { ready: true as const, capture, params: { artifactId, url } };
    }, true);
  }

  statuses(): ArtifactStatus[] {
    return [...this.#entries.values()]
      .filter((entry) => !this.#pendingPublications.has(entry.artifactId))
      .map((entry) => this.#statusFor(entry))
      .sort((a, b) => b.updatedAt - a.updatedAt || a.title.localeCompare(b.title));
  }

  /** AH-2 authoritative global union. Remote URL claims cross this boundary
   * only after transport-owned origin binding; local source details never do.
   *
   * UA-P-4 CONSIDERED AND REJECTED a registry-authority drop here, the one
   * DeviceService applies to its own slices: an owner the roster does not list
   * would contribute no row at all. It collides with a ratified AH-2 behaviour
   * — a departed peer's catalog is RETAINED as last-known-safe metadata across
   * peer removal and a fieldd restart, which is what makes a peer's artifacts
   * legible while it is away. The safety the drop would buy is already bought
   * by `projectCatalogEntry`: an entry whose origin is not in the roster is
   * projected `offline`, NOT openable, and with its URL withheld, because a URL
   * is bound by the transport's own view of the origin and never by the slice's
   * claim. So an unlisted owner yields an inert row rather than a hidden one,
   * and the hostile case (a peer asserting somebody else's DNS name) stays
   * closed. */
  artifacts(): ArtifactView[] {
    if (this.#catalog === undefined) return [];
    const selfDeviceId = this.#catalog.currentDeviceId();
    const devices = new Map(this.#catalog.devices().map((device) => [device.deviceId, device]));
    const out: ArtifactView[] = [];
    for (const [owner, entries] of this.#catalogSlices) {
      const origin = devices.get(owner);
      const self = owner === selfDeviceId;
      for (const entry of entries) {
        const projected = projectCatalogEntry(entry, owner, origin, self);
        if (projected !== null) out.push(projected);
      }
    }
    return out.sort(
      (a, b) =>
        b.updatedAt - a.updatedAt ||
        a.title.localeCompare(b.title) ||
        a.artifactKey.localeCompare(b.artifactKey),
    );
  }

  onChanged(fn: (statuses: ArtifactStatus[]) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }

  /** PB-8 (2026-12-04) — the URL pages this desktop keeps, whole: they join this desktop's catalog slice as rows of kind
   * `link` (no intent, no port, no serve), which every self desktop and the phone's home read. */
  setLinks(links: readonly ArtifactLinkPage[]): void {
    this.#links = [...links];
    if (this.#catalog === undefined) return;
    this.#refreshLocalCatalog(this.statuses());
    this.#emitCatalog();
    this.#scheduleCatalogSync();
  }

  onCatalogChanged(fn: (artifacts: ArtifactView[]) => void): () => void {
    this.#catalogListeners.add(fn);
    return () => this.#catalogListeners.delete(fn);
  }

  /** MA-3f — every port this service holds: each committed intent's, absent
   * ones included, and one picked and not committed yet. The made apps read it
   * at every allocation, so no port is handed out twice. */
  reservedPorts(): ReadonlySet<number> {
    const ports = new Set<number>(this.#claimedPorts);
    for (const entry of this.#entries.values()) ports.add(entry.listenPort);
    return ports;
  }

  health(): ArtifactServiceHealth {
    const sources = { ready: 0, unavailable: 0, pending: 0 };
    for (const entry of this.#entries.values()) {
      if (entry.desired === "absent") continue;
      sources[this.#probes.get(entry.artifactId) ?? "pending"] += 1;
    }
    return {
      count: this.#entries.size,
      storage: this.#storageOk ? "ready" : "failed",
      sources,
      retiring: [...this.#entries.values()].reduce(
        (count, entry) => count + entry.retiringServeIds.length,
        0,
      ),
    };
  }

  /** Begin shutdown synchronously, then resolve only after already-running
   * work and the final reconstructible cache checkpoint have settled. */
  dispose(): Promise<void> {
    if (this.#disposePromise !== null) return this.#disposePromise;
    this.#disposed = true;
    this.#bridgeOff?.();
    this.#bridgeOff = null;
    this.#catalogMeshOff?.();
    this.#catalogMeshOff = null;
    this.#catalogDevicesOff?.();
    this.#catalogDevicesOff = null;
    this.#iconsOff?.();
    this.#iconsOff = null;
    this.#catalogStoreOff?.();
    this.#catalogStoreOff = null;
    if (this.#maintenance !== null) clearTimeout(this.#maintenance);
    this.#maintenance = null;
    if (this.#catalogEmitImmediate !== null) clearImmediate(this.#catalogEmitImmediate);
    this.#catalogEmitImmediate = null;
    if (this.#catalogCacheImmediate !== null) clearImmediate(this.#catalogCacheImmediate);
    this.#catalogCacheImmediate = null;
    this.#listeners.clear();
    this.#catalogListeners.clear();
    this.#disposePromise = (async () => {
      await Promise.all([this.#chain, this.#previewChain]);
      // Preview completion may append its revision/cleanup checkpoint after
      // disposal began, so take one final mutation-lane barrier.
      await this.#chain;
      await this.#flushCatalogCache();
      await this.#catalogCacheWrite;
    })();
    return this.#disposePromise;
  }

  // ---- normalization and identity ---------------------------------------

  /**
   * UA-P-0c (D6) — the audience a publish that names none gets.
   *
   * James: "an artifact's allow-list defaults to the linked login; sharing with
   * the tailnet is an explicit act." Before this, an absent `allow` and an
   * explicit `[]` were the same value by the time anything read them, and that
   * value means THE WHOLE TAILNET at the sidecar (`ProxyConfig.allow`, truffle
   * RFC 023 §9.7 — "EMPTY = WHOLE TAILNET"). So the quiet path and the
   * deliberate one had one meaning, and it was the wide one.
   *
   * `undefined` and `[]` are different acts now, which is why `allow` is
   * optional on both publish shapes and why this is the one place that decides:
   * absent means the owner, `[]` still means the tailnet and still says so.
   *
   * WITH NO LINKED LOGIN THIS REFUSES, rather than falling back to the old
   * default. It is not a convenience that is being withheld: an unlinked
   * desktop does not know who its owner IS, so "just me" is not a list it can
   * write, and under UA-P-0a it has no node and could not serve the artifact
   * anyway. Choosing the widest audience on the caller's behalf — and having it
   * go live the moment they link — is precisely the outcome D6 closes. An
   * explicit `allow` still publishes, so a caller with an audience in mind is
   * never blocked.
   */
  #defaultAllow(): string[] {
    const login = this.#linkedLogin();
    if (login === null) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "this desktop is not linked to a tailscale account, so there is no owner to " +
          "default an artifact's audience to — link the account, or publish with an " +
          "explicit allow list (an empty one means the whole tailnet)",
        false,
        { reason: "not_linked" },
      );
    }
    // the sidecar matches with Go path.Match, lowercased both sides — a login
    // is a LITERAL in a pattern slot, so its glob metacharacters are escaped
    // (the same spelling `terminal-serve.ts` and the product serve use)
    return canonicalAllow([serveAllowGlob(login)]);
  }

  async #normalizePublish(params: ArtifactPublishParams): Promise<{
    artifactId: string;
    title: string;
    source: ArtifactSource;
    allow: string[];
    legacyName?: string;
  }> {
    const v2 = ArtifactPublishV2Params.safeParse(params);
    if (v2.success) {
      return {
        artifactId: v2.data.artifactId,
        title: v2.data.title,
        source: normalizeSource(v2.data.source, true),
        allow: v2.data.allow === undefined ? this.#defaultAllow() : canonicalAllow(v2.data.allow),
      };
    }
    const legacy = LegacyArtifactPublishParams.parse(params);
    const prior = [...this.#entries.values()].find((entry) => entry.legacyName === legacy.name);
    return {
      artifactId: prior?.artifactId ?? mintUlid(this.#now()),
      title: legacy.name,
      source: normalizeSource(
        legacy.target.kind === "port"
          ? { kind: "proxy", port: legacy.target.port, scheme: "http" }
          : { kind: "folder", path: legacy.target.path },
        true,
      ),
      allow: legacy.allow === undefined ? this.#defaultAllow() : canonicalAllow(legacy.allow),
      legacyName: legacy.name,
    };
  }

  // The old id must be journaled with the old secret. Advance only after
  // committing the intent, before awaiting a probe or a mesh operation.
  #rotate(entry: LocalArtifactIntent) {
    if (!this.#rotateAppRoute || !entry.published?.data) return;
    this.#routes.delete(entry.artifactId);
    this.#rotateAppRoute(entry.artifactId);
  }

  /** Caller has revoked the entire door epoch synchronously. Drain any
   * stranded ids on the next serialized reconciliation, including relinks
   * which occurred while a prior pass was waiting for the native floor. */
  refreshAppRoutes() {
    this.#routes.clear();
    return this.#enqueue(async () => {
      this.#strandedSwept = false;
      await this.#reconcile();
    });
  }

  #retireChangedConfig(
    current: LocalArtifactIntent,
    next: LocalArtifactIntent,
    renew = false,
  ): boolean {
    const previewDir = this.#previewDir(current.artifactId);
    const oldId = artifactServeId(current, previewDir, this.#routeOf(current));
    const nextId = artifactServeId(next, previewDir, this.#routeOf(next));
    const rotate = renew && !!this.#rotateAppRoute && current.published?.data === true;
    if (rotate || oldId !== nextId)
      next.retiringServeIds = appendRetiring(next.retiringServeIds, oldId);
    return rotate;
  }

  async #allocatePort(artifactId: string): Promise<number> {
    const live: number[] = [];
    try {
      for (const serve of await this.#bridge.observed()) {
        if (Number.isInteger(serve.listenPort) && serve.listenPort > 0) live.push(serve.listenPort);
      }
    } catch {
      // Mesh down is normal. Persisted reservations remain authoritative and a
      // later unexpected native collision is surfaced as an add error.
    }
    // MA-3f: both reservation sets are read AFTER the wait, and the pick is held
    // until its commit or failure (`publish` releases it), so a made app's
    // allocation cannot hand out the same port. Nothing awaits from here to the pick.
    const used = new Set<number>([...this.#otherReservedPorts(), ...this.reservedPorts(), ...live]);
    const first = artifactPortCandidate(artifactId);
    const width = ARTIFACT_LIMITS.LISTEN_PORT_MAX - ARTIFACT_LIMITS.LISTEN_PORT_MIN + 1;
    for (let offset = 0; offset < width; offset += 1) {
      const candidate =
        ARTIFACT_LIMITS.LISTEN_PORT_MIN +
        ((first - ARTIFACT_LIMITS.LISTEN_PORT_MIN + offset) % width);
      if (!used.has(candidate)) {
        this.#claimedPorts.add(candidate);
        return candidate;
      }
    }
    throw new RpcCallError("RESOURCE_EXHAUSTED", "no artifact listener port is available", true, {
      resource: "artifact-listen-port",
      min: ARTIFACT_LIMITS.LISTEN_PORT_MIN,
      max: ARTIFACT_LIMITS.LISTEN_PORT_MAX,
    });
  }

  #previewDir(artifactId: string): string {
    return join(this.#previewRoot, artifactId);
  }

  #serveSpec(intent: LocalArtifactIntent): ServeSpec {
    const appApi = this.#routeOf(intent);
    return {
      serveId: this.#serveIdOf(intent),
      name: `${ARTIFACT_TECHNICAL_NAME_PREFIX}${intent.artifactId}`,
      listenPort: intent.listenPort,
      target:
        intent.source.kind === "proxy"
          ? {
              kind: "port",
              port: intent.source.port,
              scheme: intent.source.scheme,
            }
          : {
              kind: "dir",
              path: intent.source.path,
              ...(intent.source.staticIndexSha256
                ? { staticIndexSha256: intent.source.staticIndexSha256 }
                : {}),
              ...(intent.source.spaFallback !== undefined
                ? { fallback: intent.source.spaFallback }
                : {}),
            },
      previewDir: this.#previewDir(intent.artifactId),
      allow: intent.allow,
      tls: true,
      ...(intent.headers !== undefined && intent.headers.length > 0
        ? { headers: intent.headers.map(({ name, value }) => ({ name, value })) }
        : {}),
      // PB-3 — the data route, beside the folder: the floor mounts `/.vibefield/v1` onto the app door
      ...(appApi !== undefined
        ? { appApi: { targetPort: appApi.targetPort, pathSecret: appApi.pathSecret } }
        : {}),
    };
  }

  /** PB-3 — the data route of a published app whose version on show declares data, as this boot first answered it. */
  #routeOf(intent: LocalArtifactIntent): ServeAppApi | undefined {
    if (intent.published?.data !== true || this.#appRoute === undefined) return undefined;
    const held = this.#routes.get(intent.artifactId);
    if (held !== undefined) return held;
    const route = this.#appRoute(intent.artifactId);
    if (route !== undefined) this.#routes.set(intent.artifactId, route);
    return route;
  }

  #serveIdOf(intent: LocalArtifactIntent): string {
    return artifactServeId(intent, this.#previewDir(intent.artifactId), this.#routeOf(intent));
  }

  /** PB-3 — once per boot, before the first declare that reads the node: every serve the node lists under a published
   * app's id prefix (`artifact-<artifactId>-`) that is not its current id is queued for retirement. A data route's
   * secret is per boot, so the previous boot's serve of such an app has an id this boot can no longer compute, and AH
   * retires only the ids it recorded; the floor outlives fieldd, so that serve still holds the app's port. A node that
   * cannot be read is asked again at the next pass. */
  async #retireStranded(): Promise<void> {
    if (this.#strandedSwept) return;
    const published = [...this.#entries.values()].filter(
      (entry) =>
        entry.published !== undefined &&
        entry.desired === "published" &&
        !this.#pendingPublications.has(entry.artifactId),
    );
    if (published.length === 0) {
      this.#strandedSwept = true;
      return;
    }
    let observed: ObservedServe[];
    try {
      observed = await this.#bridge.observed();
    } catch {
      return;
    }
    let entries: Map<string, LocalArtifactIntent> | null = null;
    for (const entry of published) {
      const prefix = `${ARTIFACT_SERVE_PREFIX}${entry.artifactId}-`;
      const current = this.#serveIdOf(entry);
      const latest = entries?.get(entry.artifactId) ?? entry;
      let retiring = latest.retiringServeIds;
      for (const serve of observed) {
        if (!serve.serveId.startsWith(prefix) || serve.serveId === current) continue;
        if (retiring.includes(serve.serveId)) continue;
        // the queue's bound: what is left over is found again by the next boot's pass
        if (retiring.length >= MAX_RETIRING_IDS) break;
        retiring = appendRetiring(retiring, serve.serveId);
      }
      if (retiring === latest.retiringServeIds) continue;
      entries ??= new Map(this.#entries);
      entries.set(
        entry.artifactId,
        LocalArtifactIntent.parse({ ...latest, retiringServeIds: retiring }),
      );
    }
    if (entries !== null) this.#commit(entries);
    this.#strandedSwept = true;
  }

  // ---- reconciliation ----------------------------------------------------

  async #reconcile(): Promise<void> {
    if (this.#disposed) return;
    await this.#retireStranded();

    // Drain the durable queue first. The replacement is deliberately excluded
    // from declare until every old id converges, preserving the stable port's
    // remove-before-add law across crashes and transient failures.
    for (const snapshot of [...this.#entries.values()]) {
      let current = this.#entries.get(snapshot.artifactId);
      if (current === undefined) continue;
      for (const serveId of [...current.retiringServeIds]) {
        try {
          await this.#bridge.remove(serveId);
          const latest = this.#entries.get(snapshot.artifactId);
          if (latest === undefined) break;
          const next = LocalArtifactIntent.parse({
            ...latest,
            retiringServeIds: latest.retiringServeIds.filter((id) => id !== serveId),
          });
          const entries = new Map(this.#entries);
          entries.set(next.artifactId, next);
          if (!this.#tryCommit(entries, "retirement checkpoint")) break;
          this.#removeErrors.delete(next.artifactId);
          current = next;
        } catch (error) {
          this.#removeErrors.add(snapshot.artifactId);
          this.#logger.info(
            "fieldd.artifacts.remove_deferred",
            "An artifact listener removal will be retried",
            { artifactId: snapshot.artifactId, error: errorName(error) },
          );
          break;
        }
      }
    }

    // An absent intent is deleted only after the removal queue is durably
    // empty AND preview cleanup succeeds. Keeping the absent row is the retry
    // record: a crash or filesystem failure can never strand an untracked
    // preview directory forever.
    for (const entry of [...this.#entries.values()]) {
      if (entry.desired !== "absent" || entry.retiringServeIds.length > 0) continue;
      if (entry.artifactId === this.#activePreviewArtifactId) continue;
      try {
        this.#removePreviewDir(this.#previewDir(entry.artifactId));
        this.#previewErrors.delete(entry.artifactId);
      } catch (error) {
        this.#previewErrors.add(entry.artifactId);
        this.#logger.info(
          "fieldd.artifacts.preview_cleanup_deferred",
          "Artifact preview cleanup will be retried",
          { artifactId: entry.artifactId, error: errorName(error) },
        );
        continue;
      }
      const entries = new Map(this.#entries);
      entries.delete(entry.artifactId);
      if (!this.#tryCommit(entries, "unpublish checkpoint")) continue;
      this.#probes.delete(entry.artifactId);
      this.#removeErrors.delete(entry.artifactId);
      this.#previewErrors.delete(entry.artifactId);
    }

    const eligible: LocalArtifactIntent[] = [];
    for (const entry of this.#entries.values()) {
      if (
        this.#pendingPublications.has(entry.artifactId) ||
        entry.desired !== "published" ||
        entry.retiringServeIds.length > 0
      )
        continue;
      try {
        this.#ensurePreviewDir(this.#previewDir(entry.artifactId));
        this.#previewErrors.delete(entry.artifactId);
        eligible.push(entry);
      } catch (error) {
        this.#previewErrors.add(entry.artifactId);
        this.#logger.info(
          "fieldd.artifacts.preview_prepare_deferred",
          "Artifact preview storage is unavailable and will be retried",
          { artifactId: entry.artifactId, error: errorName(error) },
        );
      }
    }
    try {
      await this.#bridge.declare(eligible.map((entry) => this.#serveSpec(entry)));
    } catch (error) {
      this.#logger.info(
        "fieldd.artifacts.declare_deferred",
        "Artifact listeners are not carried yet",
        { error: errorName(error) },
      );
    }
    await this.#adoptObservedUrls();
    this.#emit();
  }

  async #adoptObservedUrls(): Promise<void> {
    const states = new Map(
      this.#bridge.states().map((state) => [state.serveId ?? state.name, state] as const),
    );
    let entries: Map<string, LocalArtifactIntent> | null = null;
    for (const entry of this.#entries.values()) {
      if (
        this.#pendingPublications.has(entry.artifactId) ||
        entry.desired !== "published" ||
        entry.retiringServeIds.length > 0
      )
        continue;
      const id = this.#serveIdOf(entry);
      const url = states.get(id)?.url;
      if (
        url === undefined ||
        url === entry.lastPublishedUrl ||
        url.length > ARTIFACT_LIMITS.URL_CHARS
      ) {
        continue;
      }
      entries ??= new Map(this.#entries);
      entries.set(entry.artifactId, LocalArtifactIntent.parse({ ...entry, lastPublishedUrl: url }));
    }
    if (entries !== null) this.#tryCommit(entries, "observed URL checkpoint");
  }

  // ---- source health -----------------------------------------------------

  async #probeOne(entry: LocalArtifactIntent): Promise<void> {
    if (
      this.#pendingPublications.has(entry.artifactId) ||
      entry.desired === "absent" ||
      this.#disposed
    )
      return;
    let ready = false;
    try {
      ready = await this.#probe(entry.source);
    } catch {
      ready = false;
    }
    this.#probes.set(entry.artifactId, ready ? "ready" : "unavailable");
  }

  async #probeAll(): Promise<void> {
    const queue = [...this.#entries.values()].filter((entry) => entry.desired === "published");
    let cursor = 0;
    const worker = async () => {
      for (;;) {
        const index = cursor++;
        const entry = queue[index];
        if (entry === undefined) return;
        await this.#probeOne(entry);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(PROBE_CONCURRENCY, queue.length) }, () => worker()),
    );
  }

  #scheduleMaintenance(): void {
    if (this.#maintenanceMs === false || this.#disposed) return;
    const jitter = Math.floor(this.#maintenanceMs * 0.2 * (this.#random() - 0.5));
    this.#maintenance = setTimeout(
      () => {
        this.#maintenance = null;
        void this.#enqueue(async () => {
          await this.#probeAll();
          await this.#reconcile();
          this.#scheduleMaintenance();
        });
      },
      Math.max(100, this.#maintenanceMs + jitter),
    );
    this.#maintenance.unref();
  }

  // ---- projection --------------------------------------------------------

  #statusFor(entry: LocalArtifactIntent): ArtifactStatus {
    const id = this.#serveIdOf(entry);
    const serve = this.#bridge.states().find((state) => (state.serveId ?? state.name) === id);
    const probe = this.#probes.get(entry.artifactId) ?? "pending";
    let status: ArtifactStatus["status"];
    let error: string | undefined;

    if (entry.desired === "absent" || entry.retiringServeIds.length > 0) {
      status = "removing";
      if (this.#removeErrors.has(entry.artifactId)) error = "artifact listener removal is retrying";
      else if (this.#previewErrors.has(entry.artifactId))
        error = "artifact preview cleanup is retrying";
    } else if (!this.#storageOk) {
      status = "error";
      error = "artifact intent storage is unavailable";
    } else if (this.#previewErrors.has(entry.artifactId)) {
      status = "error";
      error = "artifact preview storage is unavailable";
    } else if (serve === undefined || serve.status === "pending") {
      status = "starting";
    } else if (serve.status === "error" && !isSourceRuntimeError(serve.error)) {
      status = "error";
      error = safeServeError(serve.error);
    } else if (probe === "pending") {
      status = "starting";
    } else if (probe === "unavailable") {
      status = "source-unavailable";
      error = "source is unavailable";
    } else {
      // A successful independent probe clears Truffle's sticky source-runtime
      // error; listener/config errors took the branch above.
      status = "active";
    }

    return ArtifactStatus.parse({
      artifactId: entry.artifactId,
      title: entry.title,
      kind: entry.source.kind,
      status,
      ...(entry.lastPublishedUrl !== undefined ? { url: entry.lastPublishedUrl } : {}),
      ...(error !== undefined ? { error } : {}),
      ...(entry.previewRevision !== undefined ? { previewRevision: entry.previewRevision } : {}),
      publishedAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      ...(entry.legacyName !== undefined ? { name: entry.legacyName } : {}),
      ...(entry.published !== undefined ? { published: entry.published } : {}),
      ...(entry.public === true ? { public: true } : {}),
    });
  }

  #emit(): void {
    const statuses = this.statuses();
    const sig = JSON.stringify(statuses);
    if (sig !== this.#lastSig) {
      this.#lastSig = sig;
      for (const fn of this.#listeners) {
        try {
          fn(statuses);
        } catch (error) {
          this.#logger.warn("fieldd.artifacts.listener_failed", "An artifact listener threw", {
            error: errorName(error),
          });
        }
      }
    }
    if (this.#catalog !== undefined) {
      this.#refreshLocalCatalog(statuses);
      this.#emitCatalog();
      this.#scheduleCatalogSync();
    }
  }

  // ---- AH-2 public catalog ----------------------------------------------

  /** Replace only this device's public slice from durable local truth. */
  #refreshLocalCatalog(statuses: ArtifactStatus[]): void {
    const catalog = this.#catalog;
    if (catalog === undefined) return;
    const owner = catalog.currentDeviceId();
    if (this.#catalogSelfDeviceId !== null && this.#catalogSelfDeviceId !== owner) {
      this.#catalogSlices.delete(this.#catalogSelfDeviceId);
      this.#lastPublishedCatalogSig = "";
      this.#catalogDirty = true;
    }
    this.#catalogSelfDeviceId = owner;

    const seen = new Set<string>();
    const artifacts = statuses.map((status) => {
      seen.add(status.artifactId);
      const prior = this.#availability.get(status.artifactId);
      const availability =
        prior?.state === status.status
          ? prior
          : { state: status.status, at: Math.max(0, Math.trunc(this.#now())) };
      this.#availability.set(status.artifactId, availability);
      // PB-8 — a page is never dealt, so a page's row wears no icon
      const icon =
        status.published?.kind === "page"
          ? undefined
          : this.#icons?.of({ kind: "app", artifactId: status.artifactId });
      return ArtifactCatalogEntry.parse({
        artifactId: status.artifactId,
        title: status.title,
        kind: status.kind,
        originDeviceId: owner,
        originBootId: catalog.bootId,
        ...(status.url !== undefined ? { url: status.url } : {}),
        ...(status.previewRevision !== undefined
          ? { previewRevision: status.previewRevision }
          : {}),
        advertisedAvailability: status.status,
        availabilityAt: availability.at,
        publishedAt: status.publishedAt,
        updatedAt: status.updatedAt,
        ...(status.published !== undefined ? { published: status.published } : {}),
        ...(status.public === true ? { public: true } : {}),
        ...(icon !== undefined ? { icon } : {}),
      });
    });
    for (const artifactId of this.#availability.keys()) {
      if (!seen.has(artifactId)) this.#availability.delete(artifactId);
    }
    // PB-8 — the URL pages this desktop keeps (`setLinks`), after its serves, within the slice's bound
    for (const page of this.#links) {
      if (artifacts.length >= ARTIFACT_LIMITS.LOCAL_OBJECTS) break;
      if (seen.has(page.artifactId)) continue;
      artifacts.push(
        ArtifactCatalogEntry.parse({
          artifactId: page.artifactId,
          title: page.title,
          kind: "link",
          originDeviceId: owner,
          originBootId: catalog.bootId,
          advertisedAvailability: "active",
          availabilityAt: page.updatedAt,
          publishedAt: page.publishedAt,
          updatedAt: page.updatedAt,
          published: page.published,
          link: page.link,
        }),
      );
    }
    this.#catalogSlices.set(owner, artifacts);
    const sig = canonicalJson({ v: 1, artifacts });
    if (sig !== this.#lastPublishedCatalogSig) this.#catalogDirty = true;
  }

  #emitCatalog(): void {
    const artifacts = this.artifacts();
    const sig = JSON.stringify(artifacts);
    if (sig === this.#lastCatalogSig) return;
    this.#lastCatalogSig = sig;
    this.#pendingCatalogArtifacts = artifacts;
    if (this.#catalogEmitQueued) return;
    this.#catalogEmitQueued = true;
    this.#catalogEmitImmediate = setImmediate(() => {
      this.#catalogEmitImmediate = null;
      this.#catalogEmitQueued = false;
      const pending = this.#pendingCatalogArtifacts;
      this.#pendingCatalogArtifacts = null;
      if (pending === null || this.#disposed) return;
      for (const fn of this.#catalogListeners) {
        try {
          fn(pending);
        } catch (error) {
          this.#logger.warn(
            "fieldd.artifacts.catalog_listener_failed",
            "An artifact catalog listener threw",
            { error: errorName(error) },
          );
        }
      }
    });
  }

  #scheduleCatalogSync(): void {
    if (this.#catalog === undefined || this.#disposed || this.#catalogSyncQueued) return;
    this.#catalogSyncQueued = true;
    void this.#enqueue(async () => {
      this.#catalogSyncQueued = false;
      await this.#syncCatalog();
    });
  }

  async #syncCatalog(): Promise<void> {
    const catalog = this.#catalog;
    if (catalog === undefined || this.#disposed) return;
    this.#refreshLocalCatalog(this.statuses());
    // UA-P-0e (D2) — the catalog's BUS legs are off; its local half is not.
    // `field.artifacts.v1` carries every artifact's title and URL to every
    // VibeField node on the tailnet, and a per-artifact allow (UA-P-0c) says
    // nothing about who may read a catalog that names it. So: no subscription
    // (no foreign slice is adopted) and no publish (nothing of ours goes out).
    //
    // `#refreshLocalCatalog` above stays, and it is load-bearing: it is what
    // puts this device's OWN artifacts into the view `artifact.list` answers
    // from. Turning the bus off must not hide the user's own work from them.
    if (!this.#meshBus) {
      this.#emitCatalog();
      return;
    }
    if (!this.#catalogSubscribed) {
      try {
        const subscription = await catalog.subscribe(
          (payload, kind) => {
            if (this.#disposed) return;
            void this.#enqueue(async () => {
              if (this.#disposed) return;
              this.#onCatalogEvent(payload, kind);
              if (kind === "snapshot") {
                // NativeLink replay means the native store may have restarted or
                // missed our previous best-effort write. Republish whole truth.
                this.#lastPublishedCatalogSig = "";
                this.#catalogDirty = true;
              }
              this.#refreshLocalCatalog(this.statuses());
              this.#emitCatalog();
              await this.#publishCatalogIfNeeded();
            });
          },
          {
            // NR (row 8b of the note's §6.1) — a refused replay ENDS the catalog's stream on the link. So the latch is
            // let go, or the next mesh wake finds it set and never asks again. One sync is asked now, for a node that
            // came up while the pass ran. Refused, that sync is deferred as a first subscribe is, to the next wake.
            onReplayFailed: () => {
              this.#catalogSubscribed = false;
              this.#catalogStoreOff = null;
              this.#scheduleCatalogSync();
            },
          },
        );
        if (this.#disposed) {
          subscription.dispose();
          return;
        }
        this.#catalogStoreOff = subscription.dispose;
        this.#catalogSubscribed = true;
        this.#applyCatalogSnapshot(subscription.snapshot);
        this.#lastPublishedCatalogSig = "";
        this.#catalogDirty = true;
      } catch (error) {
        this.#logger.info(
          "fieldd.artifacts.catalog_subscribe_deferred",
          "Artifact catalog subscription will be retried",
          { error: errorName(error) },
        );
        this.#emitCatalog();
        return;
      }
    }
    this.#refreshLocalCatalog(this.statuses());
    this.#emitCatalog();
    await this.#publishCatalogIfNeeded();
  }

  async #publishCatalogIfNeeded(): Promise<void> {
    if (!this.#meshBus) return; // UA-P-0e (D2) — see #syncCatalog
    const catalog = this.#catalog;
    const owner = this.#catalogSelfDeviceId;
    if (catalog === undefined || owner === null || !this.#catalogDirty) return;
    const slice: ArtifactCatalogSlice = {
      v: 1,
      artifacts: this.#catalogSlices.get(owner) ?? [],
    };
    const encoded = canonicalJson(slice);
    if (Buffer.byteLength(encoded, "utf8") > ARTIFACT_LIMITS.SLICE_BYTES) {
      // The writer is narrower than the tolerant reader; this is an internal
      // invariant failure, never a partially published slice.
      this.#logger.error(
        "fieldd.artifacts.catalog_self_oversize",
        "The local artifact catalog exceeded its encoded limit",
        { bytes: Buffer.byteLength(encoded, "utf8"), limit: ARTIFACT_LIMITS.SLICE_BYTES },
      );
      return;
    }
    try {
      await catalog.publish(slice);
      this.#lastPublishedCatalogSig = encoded;
      this.#catalogDirty = false;
    } catch (error) {
      this.#catalogDirty = true;
      this.#logger.info(
        "fieldd.artifacts.catalog_publish_deferred",
        "The local artifact catalog will be republished",
        { error: errorName(error) },
      );
    }
  }

  #onCatalogEvent(payload: unknown, kind: "snapshot" | "delta"): void {
    if (kind === "snapshot") {
      this.#applyCatalogSnapshot(payload);
      return;
    }
    const event = payload as { kind?: unknown; deviceId?: unknown; data?: unknown } | null;
    if (event === null || typeof event.deviceId !== "string") return;
    // SyncedStore emits peerRemoved when transport removes a peer slice. AH-D6
    // retains last-known safe metadata; DeviceService liveness makes it offline.
    if (event.kind === "peerRemoved") return;
    if (this.#adoptCatalogSlice(event.deviceId, event.data)) this.#scheduleCatalogCachePersist();
  }

  #applyCatalogSnapshot(payload: unknown): void {
    const snapshot = payload as { slices?: Record<string, { data?: unknown }> } | null;
    if (
      snapshot === null ||
      typeof snapshot.slices !== "object" ||
      snapshot.slices === null ||
      Array.isArray(snapshot.slices)
    ) {
      return;
    }
    // Merge owners present in the authoritative snapshot but retain absent
    // owners as last-known metadata. An explicit empty owner slice still
    // removes that origin's artifacts immediately.
    let inspected = 0;
    let changed = false;
    for (const owner in snapshot.slices) {
      if (!Object.hasOwn(snapshot.slices, owner)) continue;
      if (inspected >= MAX_CATALOG_SNAPSHOT_ORIGINS) {
        this.#logger.warn(
          "fieldd.artifacts.catalog_snapshot_origin_limit",
          "An artifact catalog snapshot exceeded its origin inspection limit",
          { limit: MAX_CATALOG_SNAPSHOT_ORIGINS },
        );
        break;
      }
      inspected += 1;
      changed = this.#adoptCatalogSlice(owner, snapshot.slices[owner]?.data) || changed;
    }
    if (changed) this.#scheduleCatalogCachePersist();
  }

  #adoptCatalogSlice(owner: string, raw: unknown): boolean {
    if (owner === this.#catalog?.currentDeviceId()) return false;
    const parsed = parseCatalogSlice(owner, raw);
    if (!parsed.ok) {
      this.#logger.warn(
        "fieldd.artifacts.catalog_slice_dropped",
        "One artifact catalog slice was rejected",
        { owner: bounded(owner, 128), issue: parsed.issue },
      );
      return false;
    }
    if (!this.#catalogSlices.has(owner) && this.#remoteCatalogOriginCount() >= MAX_CACHED_ORIGINS) {
      this.#logger.warn(
        "fieldd.artifacts.catalog_origin_limit",
        "An artifact catalog origin was dropped at the cache limit",
        { limit: MAX_CACHED_ORIGINS },
      );
      return false;
    }
    const prior = this.#catalogSlices.get(owner);
    if (prior !== undefined && canonicalJson(prior) === canonicalJson(parsed.entries)) return false;
    this.#catalogSlices.set(owner, parsed.entries);
    if (parsed.dropped > 0) {
      this.#logger.warn(
        "fieldd.artifacts.catalog_entries_dropped",
        "Malformed artifact catalog entries were dropped",
        { owner: bounded(owner, 128), dropped: parsed.dropped },
      );
    }
    return true;
  }

  #loadCatalogCache(): void {
    if (this.#catalog === undefined) return;
    let raw: unknown;
    try {
      if (statSync(this.#catalogCachePath).size > MAX_CATALOG_CACHE_BYTES) {
        throw new Error("catalog cache exceeds limit");
      }
      raw = JSON.parse(readFileSync(this.#catalogCachePath, "utf8")) as unknown;
    } catch (error) {
      if (!isCode(error, "ENOENT")) {
        this.#logger.warn(
          "fieldd.artifacts.catalog_cache_unreadable",
          "The retained artifact catalog cache was ignored",
          { error: errorName(error) },
        );
      }
      return;
    }
    const cache = raw as { v?: unknown; slices?: unknown } | null;
    if (
      cache === null ||
      cache.v !== 1 ||
      typeof cache.slices !== "object" ||
      cache.slices === null ||
      Array.isArray(cache.slices)
    ) {
      return;
    }
    const self = this.#catalog.currentDeviceId();
    let remotes = 0;
    for (const [owner, slice] of Object.entries(cache.slices)) {
      // The cache is reconstructible and locally mutable evidence, not an
      // authority for our own slice. It also may not make self consume one of
      // the 256 remote-origin slots.
      if (owner === self) continue;
      if (remotes >= MAX_CACHED_ORIGINS) break;
      const parsed = parseCatalogSlice(owner, slice);
      if (parsed.ok) {
        this.#catalogSlices.set(owner, parsed.entries);
        remotes += 1;
      }
    }
  }

  #remoteCatalogOriginCount(): number {
    const self = this.#catalog?.currentDeviceId();
    let count = 0;
    for (const owner of this.#catalogSlices.keys()) if (owner !== self) count += 1;
    return count;
  }

  #scheduleCatalogCachePersist(): void {
    this.#catalogCacheDirty = true;
    if (this.#disposed || this.#catalogCacheImmediate !== null) return;
    this.#catalogCacheImmediate = setImmediate(() => {
      this.#catalogCacheImmediate = null;
      void this.#flushCatalogCache();
    });
  }

  async #flushCatalogCache(): Promise<void> {
    if (!this.#catalogCacheDirty) return await this.#catalogCacheWrite;
    this.#catalogCacheWrite = this.#catalogCacheWrite.then(async () => {
      // Coalesce everything that arrived while one checkpoint was in flight
      // into at most one following whole-cache write.
      while (this.#catalogCacheDirty) {
        this.#catalogCacheDirty = false;
        try {
          const body = this.#catalogCacheBody();
          await this.#writeCatalogCache(this.#catalogCachePath, body);
        } catch (error) {
          this.#logger.warn(
            "fieldd.artifacts.catalog_cache_write_failed",
            "The retained artifact catalog cache could not be written",
            { error: errorName(error) },
          );
        }
      }
    });
    return await this.#catalogCacheWrite;
  }

  #catalogCacheBody(): string {
    const self = this.#catalogSelfDeviceId;
    const slices: Record<string, ArtifactCatalogSlice> = {};
    for (const [owner, artifacts] of this.#catalogSlices) {
      if (owner !== self) slices[owner] = { v: 1, artifacts };
    }
    return `${JSON.stringify({ v: 1, slices }, null, 2)}\n`;
  }

  // ---- persistence and migration ----------------------------------------

  #load(managedReleases?: ArtifactServiceOptions["managedReleases"]): void {
    const v2 = this.#readJson(this.#intentPath, "intent");
    if (v2 !== undefined) {
      if (
        typeof v2 !== "object" ||
        v2 === null ||
        (v2 as IntentFileShape).v !== 2 ||
        !Array.isArray((v2 as IntentFileShape).artifacts)
      ) {
        this.#quarantine(this.#intentPath, "intent");
      } else {
        const rawArtifacts = (v2 as IntentFileShape).artifacts;
        if (rawArtifacts.length > ARTIFACT_LIMITS.LOCAL_OBJECTS) {
          this.#logger.warn(
            "fieldd.artifacts.intent_entries_truncated",
            "Artifact intent exceeded the local object limit",
            { count: rawArtifacts.length, limit: ARTIFACT_LIMITS.LOCAL_OBJECTS },
          );
        }
        for (const raw of rawArtifacts.slice(0, ARTIFACT_LIMITS.LOCAL_OBJECTS)) {
          const parsed = LocalArtifactIntent.safeParse(raw);
          if (parsed.success) {
            try {
              const source = parsed.data.source;
              const pending = managedReleases && parsed.data.published !== undefined;
              if (pending && source.kind !== "folder")
                throw new Error("Invalid retained publication");
              const normalized = LocalArtifactIntent.parse({
                ...parsed.data,
                source: pending
                  ? source
                  : normalizeSource(source, false, parsed.data.published !== undefined),
                allow: canonicalAllow(parsed.data.allow),
              });
              if (this.#entries.has(normalized.artifactId)) {
                throw new Error("duplicate artifact id");
              }
              if (pending) this.#pendingPublications.add(normalized.artifactId);
              this.#entries.set(normalized.artifactId, normalized);
              this.#probes.set(normalized.artifactId, "pending");
            } catch (error) {
              this.#logger.warn(
                "fieldd.artifacts.intent_entry_dropped",
                "One artifact intent entry was unreadable",
                { issue: errorName(error) },
              );
            }
          } else {
            this.#logger.warn(
              "fieldd.artifacts.intent_entry_dropped",
              "One artifact intent entry was unreadable",
              { issue: parsed.error.issues[0]?.message ?? "unknown" },
            );
          }
        }
        return; // a valid v2 file, including an empty one, wins over legacy
      }
    }

    const legacy = this.#readJson(this.#legacyPath, "legacy registry");
    if (legacy === undefined) return;
    const rawEntries = (legacy as LegacyRegistryShape | null)?.artifacts;
    if (!Array.isArray(rawEntries)) {
      this.#quarantine(this.#legacyPath, "legacy registry");
      return;
    }
    const entries: LegacyEntry[] = [];
    for (const raw of rawEntries.slice(0, ARTIFACT_LIMITS.LOCAL_OBJECTS)) {
      const candidate = raw as Record<string, unknown> | null;
      const parsed = LegacyArtifactPublishParams.safeParse(candidate);
      const publishedAt = candidate?.["publishedAt"];
      if (parsed.success && typeof publishedAt === "number" && Number.isSafeInteger(publishedAt)) {
        entries.push({
          name: parsed.data.name,
          target: parsed.data.target,
          ...(parsed.data.allow !== undefined ? { allow: parsed.data.allow } : {}),
          publishedAt,
        });
      } else {
        this.#logger.warn(
          "fieldd.artifacts.legacy_entry_dropped",
          "One legacy artifact entry was unreadable",
        );
      }
    }
    this.#legacyEntries = entries;
  }

  async #migrateLegacy(): Promise<void> {
    if (this.#legacyEntries === null) return;
    const occupied = new Set<number>();
    try {
      for (const serve of await this.#bridge.observed()) {
        if (serve.listenPort > 0) occupied.add(serve.listenPort);
      }
    } catch {
      // mesh down: legacy ids are still retired before replacements are added;
      // any unrelated collision remains an honest add error.
    }
    const entries = new Map<string, LocalArtifactIntent>();
    for (const legacy of this.#legacyEntries) {
      try {
        const artifactId = mintUlid(this.#now());
        let listenPort = artifactPortCandidate(artifactId);
        const width = ARTIFACT_LIMITS.LISTEN_PORT_MAX - ARTIFACT_LIMITS.LISTEN_PORT_MIN + 1;
        let found = false;
        for (let offset = 0; offset < width; offset += 1) {
          const candidate =
            ARTIFACT_LIMITS.LISTEN_PORT_MIN +
            ((listenPort - ARTIFACT_LIMITS.LISTEN_PORT_MIN + offset) % width);
          if (!occupied.has(candidate)) {
            listenPort = candidate;
            found = true;
            break;
          }
        }
        if (!found) {
          this.#storageOk = false;
          this.#logger.error(
            "fieldd.artifacts.migration_ports_exhausted",
            "Legacy artifacts could not be migrated because the listener range is full",
          );
          return;
        }
        const createdAt = Math.max(0, legacy.publishedAt);
        const source = normalizeSource(
          legacy.target.kind === "port"
            ? { kind: "proxy", port: legacy.target.port, scheme: "http" }
            : { kind: "folder", path: legacy.target.path },
          false,
        );
        const intent = LocalArtifactIntent.parse({
          artifactId,
          title: legacy.name,
          source,
          listenPort,
          allow: canonicalAllow(legacy.allow),
          publicTls: true,
          desired: "published",
          retiringServeIds: [`${ARTIFACT_SERVE_PREFIX}${legacy.name}`],
          createdAt,
          updatedAt: this.#now(),
          legacyName: legacy.name,
        });
        occupied.add(listenPort);
        entries.set(artifactId, intent);
        this.#probes.set(artifactId, "pending");
      } catch (error) {
        // Legacy input is hostile evidence too. One malformed Go glob, path,
        // or future-invalid row cannot reject the daemon's entire bootstrap.
        this.#logger.warn(
          "fieldd.artifacts.legacy_entry_dropped",
          "One legacy artifact entry could not be migrated",
          { name: bounded(legacy.name, 64), issue: errorName(error) },
        );
      }
    }
    try {
      this.#commit(entries);
    } catch (error) {
      this.#logger.error(
        "fieldd.artifacts.migration_failed",
        "Legacy artifact intent could not be migrated",
        { error: errorName(error) },
      );
      return;
    }
    const backup = `${this.#legacyPath}.migrated-${this.#now()}`;
    try {
      durableRenameSync(this.#legacyPath, backup);
    } catch (error) {
      // v2 is already durable and wins next boot. Keeping the old evidence is
      // safe; never roll back the new intent after that commit point.
      this.#logger.warn(
        "fieldd.artifacts.legacy_backup_failed",
        "The migrated legacy registry could not be renamed",
        { error: errorName(error) },
      );
    }
    this.#legacyEntries = null;
    this.#logger.info(
      "fieldd.artifacts.migrated",
      "Legacy artifacts were migrated to stable HTTPS listeners",
      { count: entries.size, backup },
    );
  }

  #readJson(path: string, label: string): unknown | undefined {
    let raw: string;
    try {
      raw = readFileSync(path, "utf8");
    } catch (error) {
      if (isCode(error, "ENOENT")) return undefined;
      this.#storageOk = false;
      this.#logger.error("fieldd.artifacts.read_failed", `Artifact ${label} could not be read`, {
        error: errorName(error),
      });
      return undefined;
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      this.#quarantine(path, label);
      return undefined;
    }
  }

  #quarantine(path: string, label: string): void {
    const backup = `${path}.bad-${this.#now()}`;
    try {
      durableRenameSync(path, backup);
    } catch {
      this.#storageOk = false;
    }
    this.#logger.error(
      "fieldd.artifacts.registry_unreadable",
      `Artifact ${label} was unreadable; it was moved aside`,
      { backup },
    );
  }

  #commit(entries: Map<string, LocalArtifactIntent>): void {
    const body = `${JSON.stringify(
      { v: 2, artifacts: [...entries.values()] } satisfies IntentFileShape,
      null,
      2,
    )}\n`;
    try {
      this.#writeIntent(this.#intentPath, body);
      this.#entries = entries;
      this.#storageOk = true;
    } catch (error) {
      this.#storageOk = false;
      this.#emit();
      throw new RpcCallError("INTERNAL", "artifact intent could not be persisted", true, {
        service: "artifact-storage",
        state: "failed",
        code: errorName(error),
      });
    }
  }

  #tryCommit(entries: Map<string, LocalArtifactIntent>, checkpoint: string): boolean {
    try {
      this.#commit(entries);
      return true;
    } catch (error) {
      this.#logger.error(
        "fieldd.artifacts.checkpoint_failed",
        `Artifact ${checkpoint} could not be persisted`,
        { error: errorName(error) },
      );
      return false;
    }
  }

  #findForUnpublish(params: ArtifactUnpublishParams | string): LocalArtifactIntent | undefined {
    if (typeof params === "string") {
      return [...this.#entries.values()].find((entry) => entry.legacyName === params);
    }
    if (typeof params.artifactId === "string") return this.#entries.get(params.artifactId);
    return [...this.#entries.values()].find((entry) => entry.legacyName === params.name);
  }

  #assertActive(): void {
    if (this.#disposed) {
      throw new RpcCallError("UNAVAILABLE", "artifact service is stopping", true, {
        service: "artifacts",
        state: "stopping",
      });
    }
  }

  #enqueue<T>(operation: () => Promise<T>, rejectWhenDisposed = false): Promise<T> {
    if (rejectWhenDisposed && this.#disposed) {
      return Promise.reject(
        new RpcCallError("UNAVAILABLE", "artifact service is stopping", true, {
          service: "artifacts",
          state: "stopping",
        }),
      );
    }
    const run = this.#chain.then(async () => {
      if (rejectWhenDisposed) this.#assertActive();
      return await operation();
    });
    this.#chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /** Preview work is serialized separately from durable artifact mutations.
   * Publishing B therefore never waits for A's browser load, while Electron
   * still sees at most one capture operation at a time. */
  #enqueuePreview<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.#previewChain.then(operation);
    this.#previewChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

function captureUrlFor(intent: LocalArtifactIntent): string | undefined {
  const parsed = ShellArtifactPreviewUrl.safeParse(intent.lastPublishedUrl);
  if (!parsed.success) return undefined;
  const url = new URL(parsed.data);
  return Number(url.port) === intent.listenPort ? parsed.data : undefined;
}

function generatedArtifactTitle(intent: LocalArtifactIntent): string {
  return intent.source.kind === "proxy"
    ? `localhost:${intent.source.port}`
    : basename(intent.source.path) || "Folder";
}

function previewCaptureFailure(error: unknown): string {
  if (error instanceof RpcCallError) {
    if (error.kind === "UNAVAILABLE") return "desktop preview capture is unavailable";
    if (error.kind === "TIMEOUT") return "preview capture timed out; check Tailscale HTTPS";
    if (error.kind === "CONFLICT") return "another preview capture is in progress";
    if (error.kind === "PRECONDITION_FAILED") {
      return "artifact preview was refused; check tailnet access and try again";
    }
    if (error.kind === "RESOURCE_EXHAUSTED") return "preview image exceeds the 256 KiB limit";
    if (error.kind === "AUDIT_UNAVAILABLE") return "preview capture audit is unavailable";
  }
  return "preview capture failed; check Tailscale HTTPS and try again";
}

function normalizeSource(
  source: ArtifactSource,
  requireReadableFolder: boolean,
  kept = false,
): ArtifactSource {
  if (source.kind === "proxy") {
    // Product mutation schemas are tolerant readers, but private intent is a
    // narrow writer. Never persist caller-supplied extension fields beside a
    // local source address.
    return { kind: "proxy", port: source.port, scheme: source.scheme };
  }
  const absolute = resolve(source.path);
  let rooted = absolute;
  try {
    rooted = realpathSync(absolute);
  } catch {
    if (requireReadableFolder) throw invalidFolder();
  }
  if (requireReadableFolder) {
    try {
      if (!statSync(rooted).isDirectory()) throw invalidFolder();
      // Directory traversal needs search/execute permission as well as read.
      // Checking both catches the ordinary invalid-root case at the product
      // door; Truffle's os.OpenRoot binding remains the authoritative,
      // race-safe check immediately before listener installation.
      accessSync(rooted, constants.R_OK | constants.X_OK);
    } catch {
      throw invalidFolder();
    }
  }
  if (rooted.length > ARTIFACT_LIMITS.PATH_CHARS) {
    throw new RpcCallError("PRECONDITION_FAILED", "folder path is too long", false);
  }
  return {
    kind: "folder",
    path: rooted,
    ...(kept && source.staticIndexSha256 ? { staticIndexSha256: source.staticIndexSha256 } : {}),
    ...(source.spaFallback !== undefined ? { spaFallback: source.spaFallback } : {}),
  };
}

function invalidFolder(): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    "selected folder is missing, unreadable, or not a directory",
    false,
    { code: "STATIC_ROOT_INVALID" },
  );
}

export function canonicalAllow(allow: readonly string[] | undefined): string[] {
  const canonical = [...new Set((allow ?? []).map((glob) => glob.trim().toLowerCase()))].sort();
  for (const glob of canonical) {
    if (glob.length === 0 || glob.length > ARTIFACT_LIMITS.ALLOW_GLOB_CHARS) {
      throw new RpcCallError("PRECONDITION_FAILED", "allow glob is empty or too long", false);
    }
    if (!validGoPathMatchPattern(glob)) {
      throw new RpcCallError("PRECONDITION_FAILED", "allow glob is malformed", false);
    }
  }
  if (canonical.length > ARTIFACT_LIMITS.ALLOW_GLOBS) {
    throw new RpcCallError(
      "PRECONDITION_FAILED",
      `at most ${ARTIFACT_LIMITS.ALLOW_GLOBS} allow globs are accepted`,
      false,
    );
  }
  return canonical;
}

/** Syntax validation matching Go path.Match's malformed-pattern cases. */
function validGoPathMatchPattern(pattern: string): boolean {
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "\\") {
      i += 1;
      if (i >= pattern.length) return false;
      continue;
    }
    if (char !== "[") continue;
    i += 1;
    if (pattern[i] === "^") i += 1;
    let ranges = 0;
    for (;;) {
      if (i >= pattern.length) return false;
      if (pattern[i] === "]" && ranges > 0) break;
      const lo = escapedCodePoint(pattern, i);
      if (lo === null) return false;
      i = lo.next;
      let hi = lo.value;
      if (pattern[i] === "-") {
        const parsed = escapedCodePoint(pattern, i + 1);
        if (parsed === null) return false;
        hi = parsed.value;
        i = parsed.next;
      }
      if (lo.value > hi) return false;
      ranges += 1;
    }
  }
  return true;
}

function escapedCodePoint(value: string, offset: number): { value: number; next: number } | null {
  if (offset >= value.length || value[offset] === "]") return null;
  let index = offset;
  if (value[index] === "\\") {
    index += 1;
    if (index >= value.length) return null;
  }
  const point = value.codePointAt(index);
  if (point === undefined) return null;
  return { value: point, next: index + (point > 0xffff ? 2 : 1) };
}

function appendRetiring(existing: readonly string[], id: string): string[] {
  if (existing.includes(id)) return [...existing];
  if (existing.length >= MAX_RETIRING_IDS) {
    throw new RpcCallError(
      "RESOURCE_EXHAUSTED",
      "too many artifact listener replacements are awaiting removal",
      true,
      { resource: "artifact-retiring-listeners", limit: MAX_RETIRING_IDS },
    );
  }
  return [...existing, id];
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (typeof value !== "object" || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const item = (value as Record<string, unknown>)[key];
    if (item !== undefined) out[key] = sortJson(item);
  }
  return out;
}

function base32(bytes: Uint8Array): string {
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

function mintUlid(now: number): string {
  const timestamp = BigInt(Math.max(0, Math.min(Math.trunc(now), 0xffffffffffff)));
  const entropy = BigInt(`0x${randomBytes(10).toString("hex")}`);
  let value = (timestamp << 80n) | entropy;
  let out = "";
  for (let i = 0; i < 26; i += 1) {
    out = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"[Number(value & 31n)] + out;
    value >>= 5n;
  }
  return out;
}

async function probeArtifactSource(source: ArtifactSource): Promise<boolean> {
  if (source.kind === "folder") {
    try {
      if (!statSync(source.path).isDirectory()) return false;
      accessSync(source.path, constants.R_OK | constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  return await new Promise<boolean>((resolveProbe) => {
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolveProbe(ready);
    };
    const socket =
      source.scheme === "https"
        ? connectTls({ host: "127.0.0.1", port: source.port, rejectUnauthorized: false }, () =>
            finish(true),
          )
        : connectTcp({ host: "127.0.0.1", port: source.port }, () => finish(true));
    socket.setTimeout(PROBE_TIMEOUT_MS, () => finish(false));
    socket.once("error", () => finish(false));
  });
}

function atomicWriteIntent(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, body, { mode: 0o600 });
  // "r+", not "r": Windows FlushFileBuffers (fsync) needs a WRITE-access handle,
  // so fsync of a read-only fd throws EACCES there. r+ works on both platforms.
  const file = openSync(tmp, "r+");
  try {
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  // WIN-10: the commit point, retried past a scanner's handle on win32.
  durableRenameSync(tmp, path);
  // Persist the rename itself. Windows cannot open a directory handle for fsync
  // (EPERM) — the file is still atomically replaced, so skip it there (matching
  // the audit store and doc-service). Elsewhere, some filesystems still reject
  // it, so only propagate errors from platforms that support the operation.
  if (process.platform !== "win32") {
    let directory: number | null = null;
    try {
      directory = openSync(dirname(path), "r");
      fsyncSync(directory);
    } catch (error) {
      if (!isCode(error, "EINVAL") && !isCode(error, "ENOTSUP")) throw error;
    } finally {
      if (directory !== null) closeSync(directory);
    }
  }
}

async function atomicWriteCache(path: string, body: string): Promise<void> {
  await mkdirAsync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp`;
  await writeFileAsync(tmp, body, { mode: 0o600 });
  // "r+", not "r": Windows fsync (FlushFileBuffers) needs a write-access handle.
  const file = await openAsync(tmp, "r+");
  try {
    await file.sync();
  } finally {
    await file.close();
  }
  await renameAsync(tmp, path);
  // Directory fsync: Windows cannot open a dir handle for fsync (EPERM) — the
  // atomic rename holds, so skip it there (matching the audit store, doc-service,
  // and atomicWriteIntent above). Other filesystems may reject it too.
  if (process.platform !== "win32") {
    let directory: Awaited<ReturnType<typeof openAsync>> | null = null;
    try {
      directory = await openAsync(dirname(path), "r");
      await directory.sync();
    } catch (error) {
      if (!isCode(error, "EINVAL") && !isCode(error, "ENOTSUP")) throw error;
    } finally {
      await directory?.close();
    }
  }
}

type ParsedCatalogSlice =
  | { ok: true; entries: ArtifactCatalogEntry[]; dropped: number }
  | { ok: false; issue: string };

/** Hostile-input gate. Encoded bytes and entry count are checked before any
 * per-entry schema allocation; then one malformed entry is isolated rather
 * than poisoning its siblings. */
export function parseCatalogSlice(owner: string, raw: unknown): ParsedCatalogSlice {
  if (owner.length === 0 || owner.length > MESH_CONTROL_LIMITS.OWNER_CHARS) {
    return { ok: false, issue: "owner id exceeds limit" };
  }
  const candidate = raw as { v?: unknown; artifacts?: unknown } | null;
  if (
    candidate === null ||
    typeof candidate !== "object" ||
    candidate.v !== 1 ||
    !Array.isArray(candidate.artifacts)
  ) {
    return { ok: false, issue: "malformed slice envelope" };
  }
  if (candidate.artifacts.length > ARTIFACT_LIMITS.LOCAL_OBJECTS) {
    return { ok: false, issue: "entry count exceeds limit" };
  }
  let encoded: string | undefined;
  try {
    encoded = JSON.stringify(raw);
  } catch {
    return { ok: false, issue: "not JSON-encodable" };
  }
  if (encoded === undefined) return { ok: false, issue: "not a JSON object" };
  if (Buffer.byteLength(encoded, "utf8") > ARTIFACT_LIMITS.SLICE_BYTES) {
    return { ok: false, issue: "encoded slice exceeds limit" };
  }

  const entries: ArtifactCatalogEntry[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const item of candidate.artifacts) {
    const parsed = ArtifactCatalogEntry.safeParse(item);
    if (!parsed.success || parsed.data.originDeviceId !== owner) {
      dropped += 1;
      continue;
    }
    if (seen.has(parsed.data.artifactId)) {
      dropped += 1;
      continue;
    }
    if (parsed.data.kind === "link") {
      // PB-8 — a URL page: its link and no served address, or it is no row
      if (parsed.data.url !== undefined || parsed.data.link === undefined) {
        dropped += 1;
        continue;
      }
    } else if (parsed.data.url === undefined) {
      if (
        parsed.data.advertisedAvailability !== "starting" &&
        parsed.data.advertisedAvailability !== "error"
      ) {
        dropped += 1;
        continue;
      }
    } else if (catalogUrlClaim(parsed.data.url) === null) {
      dropped += 1;
      continue;
    }
    seen.add(parsed.data.artifactId);
    // Tolerant object readers accept future fields, but the retained cache and
    // ProductAPI projection are narrow writers. Never preserve an extension
    // field such as a path, source port, allow-list, or native error string.
    entries.push(narrowCatalogEntry(parsed.data));
  }
  return { ok: true, entries, dropped };
}

function narrowCatalogEntry(entry: ArtifactCatalogEntry): ArtifactCatalogEntry {
  return {
    artifactId: entry.artifactId,
    title: entry.title,
    kind: entry.kind,
    originDeviceId: entry.originDeviceId,
    originBootId: entry.originBootId,
    ...(entry.url !== undefined ? { url: entry.url } : {}),
    ...(entry.previewRevision !== undefined ? { previewRevision: entry.previewRevision } : {}),
    advertisedAvailability: entry.advertisedAvailability,
    availabilityAt: entry.availabilityAt,
    publishedAt: entry.publishedAt,
    updatedAt: entry.updatedAt,
    // PB-1, PB-2 — a published app's facts and its public mark, each read already by the tolerant schema
    ...(entry.published !== undefined
      ? {
          published: {
            version: entry.published.version,
            versions: entry.published.versions,
            by: entry.published.by,
            // PB-8b — the agent that published the version on show (the maker's seal) is replicated
            ...(entry.published.provider !== undefined
              ? { provider: entry.published.provider }
              : {}),
            // PB-8 — the declared kind, a page's target id and an app's icon word are replicated
            ...(entry.published.kind !== undefined ? { kind: entry.published.kind } : {}),
            ...(entry.published.pageId !== undefined ? { pageId: entry.published.pageId } : {}),
            ...(entry.published.iconWord !== undefined
              ? { iconWord: entry.published.iconWord }
              : {}),
            // PB-1 — the session that last published it is replicated; its project is every door's own join
            ...(entry.published.sessionId !== undefined
              ? { sessionId: entry.published.sessionId }
              : {}),
            ...(entry.published.rootSessionId !== undefined
              ? { rootSessionId: entry.published.rootSessionId }
              : {}),
          },
        }
      : {}),
    ...(entry.public === true ? { public: true as const } : {}),
    ...(entry.icon !== undefined ? { icon: narrowIcon(entry.icon, entry.originDeviceId) } : {}),
    ...(entry.kind === "link" && entry.link !== undefined ? { link: entry.link } : {}),
  };
}

/** AP-2 — an app's icon as a narrow writer keeps it: the deal, the glyph, and `servedBy` only when it names the
 * entry's own origin (an app's picture is served by its own listener, nowhere else). */
function narrowIcon(icon: DealtIcon, origin: string): DealtIcon {
  return {
    pattern: icon.pattern,
    palette: icon.palette,
    ...(icon.glyph !== undefined ? { glyph: icon.glyph } : {}),
    ...(icon.servedBy === origin ? { servedBy: origin } : {}),
  };
}

interface CatalogUrlClaim {
  raw: string;
  hostname: string;
}

/** Validate every URL property that does not depend on knowing the origin.
 * The hostname equality check happens later against DeviceService. */
function catalogUrlClaim(raw: string): CatalogUrlClaim | null {
  if (raw !== raw.trim() || !/^[!-~]+$/.test(raw) || raw.includes("%") || raw.includes("\\"))
    return null;
  // Validate the raw spelling before WHATWG URL normalization. Only Truffle's
  // exact root HTTPS authority form is admitted: no credentials, encoded host,
  // path normalization, or non-canonical port spelling can hide in it.
  const match = /^https:\/\/([^/:?#@]+):(\d{1,5})\/?$/.exec(raw);
  if (match === null) return null;
  const hostname = canonicalTailnetDnsName(match[1]);
  const portText = match[2];
  const port = Number(portText);
  if (
    hostname === undefined ||
    match[1] !== hostname ||
    !Number.isInteger(port) ||
    String(port) !== portText ||
    port < ARTIFACT_LIMITS.LISTEN_PORT_MIN ||
    port > ARTIFACT_LIMITS.LISTEN_PORT_MAX
  ) {
    return null;
  }
  return { raw, hostname };
}

function projectCatalogEntry(
  entry: ArtifactCatalogEntry,
  owner: string,
  origin: DeviceInfo | undefined,
  self: boolean,
): ArtifactView | null {
  const { url: _untrustedUrl, ...safeEntry } = entry;
  const claim = entry.url === undefined ? null : catalogUrlClaim(entry.url);
  let url: string | undefined;
  if (claim !== null) {
    if (self) {
      // The local URL is the exact result adopted from our own Truffle add.
      url = claim.raw;
    } else {
      const authenticatedHost = canonicalTailnetDnsName(origin?.tailnetDnsName);
      if (authenticatedHost !== undefined) {
        if (authenticatedHost !== claim.hostname) return null;
        url = claim.raw;
      }
      // Missing transport binding is non-fatal: keep metadata, strip address.
    }
  }

  const originOnline = self || origin?.online === true;
  // PB-8 — a URL page is a site VibeField does not serve: it opens by its link on every device, whatever its origin's
  // state (its origin only keeps the record)
  const link = entry.kind === "link" ? entry.link : undefined;
  const availability =
    self || link !== undefined
      ? entry.advertisedAvailability
      : !originOnline
        ? "offline"
        : origin?.bootId !== entry.originBootId
          ? "unknown"
          : entry.advertisedAvailability;
  let thumbnailUrl: string | undefined;
  if (url !== undefined && entry.previewRevision !== undefined) {
    const thumbnail = new URL(url);
    thumbnail.pathname = "/.vibefield/preview/thumbnail.jpg";
    thumbnail.search = `?v=${entry.previewRevision}`;
    thumbnailUrl = thumbnail.toString();
  }
  const error = projectedAvailabilityError(availability);
  return ArtifactView.parse({
    ...safeEntry,
    artifactKey: `${owner}:${entry.artifactId}`,
    originDeviceName:
      origin?.name !== undefined && origin.name.trim().length > 0 ? origin.name : owner,
    originOnline,
    ...(url !== undefined ? { url } : {}),
    ...(thumbnailUrl !== undefined ? { thumbnailUrl } : {}),
    openable: url !== undefined || link !== undefined,
    availability,
    editable: self,
    ...(error !== undefined ? { error } : {}),
  });
}

function projectedAvailabilityError(
  availability: ArtifactView["availability"],
): string | undefined {
  switch (availability) {
    case "source-unavailable":
      return "source is unavailable";
    case "error":
      return "artifact listener is unavailable";
    case "offline":
      return "origin device is offline";
    case "unknown":
      return "origin status is not current";
    default:
      return undefined;
  }
}

function bounded(value: string, chars: number): string {
  return value.length <= chars ? value : `${value.slice(0, chars - 1)}…`;
}

function isSourceRuntimeError(error: string | undefined): boolean {
  return error !== undefined && /CONNECTION_(?:REFUSED|RESET)|BACKEND_(?:CONNECT|TLS)/i.test(error);
}

function safeServeError(error: string | undefined): string {
  if (error?.includes("STATIC_ROOT_INVALID")) return "folder is unavailable";
  if (/cert|tls/i.test(error ?? "")) return "tailnet HTTPS listener could not start";
  if (/bind|address.*use|port/i.test(error ?? "")) return "artifact listener port is unavailable";
  return "artifact listener could not start";
}

/** PB-1 — a published app's version is changed by publish and the versions doors, never by the Live doors. */
function publishedAppRefusal(artifactId: string): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    "this is a published app: its source is the version it shows, changed by publishing or by its versions",
    false,
    { artifactId, problem: "published" },
  );
}

function artifactNotFound(artifactId: string): RpcCallError {
  return new RpcCallError("NOT_FOUND", `no such artifact: ${artifactId}`, false);
}

function errorName(error: unknown): string {
  if (error instanceof RpcCallError) return error.kind;
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code.slice(0, 64);
  }
  return error instanceof Error ? error.name : "UNKNOWN";
}

function isCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}
