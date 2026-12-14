import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { APP_DATA_LIMITS } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { AppDataDoor, type AppDataPublicDoor } from "./app-data-door";
import {
  type AppDataAppInfo,
  type AppDataApps,
  type AppDataLedger,
  type AppDataPerson,
  AppDataService,
} from "./app-data-service";
import { AppDataStore, type AppDataStoreOptions } from "./app-data-store";
import { canonicalTailnetDnsName } from "./device-service";

// PB-3 — the app data plane as the daemon builds it: the store (one synced document per app), the service (the four
// checks and the rooms), the door (the loopback listener the edge forwards `/.vibefield/v1` to), and the one port that
// says which apps this Mac serves. Kept apart from daemon.ts so the daemon's part is a construction, a mount, a start
// and a stop step.
//
// WHICH THINGS CARRY THE ROUTE (the lead's ruling 1 of 2026-12-04, R1): an APP, a row of the `artifact.*` doors, and of
// those a PUBLISHED one (PB-1: an AH artifact served from a version VibeField keeps, its `vibefield.app.json` naming its
// collections). Its document is keyed by its `artifactId`. A PAGE (`IndexApp`, a "made app" in the code) keeps no data
// of its own (AP-D1 (a)), and its serve carries no `/.vibefield/v1`: the route's secret is per fieldd boot, so a serve
// that carried it would be declared again at every boot for nothing. A page an agent publishes is a new app, with its
// own row, and its serve carries the route.
//
// THE HOOK, AND ITS TRAP: the route rides a published app's private serve as `ServeConfig.appApi`, read from
// `door.routeFor(artifactId)` where AH builds the serve's spec and its canonical config (never written into the app's
// persisted intent: the secret is per boot). Because the secret is part of the config, the serve's id moves at every
// fieldd boot. AH retires only the ids it recorded and the floor outlives fieldd, so the hook needs, in the same
// change, AH retiring the previous boot's `artifact-<artifactId>-*` serve (persist the id it last placed and retire it
// at boot, or sweep the ids the node lists that are not current, as the made-app service's `#sweepStrays` does), or the
// new add fails CONFLICT on the app's port and the old serve stays for life.

/** The file an app declares itself in, at its served folder's root (DR-D3 (a), PB's manifest). */
const MANIFEST_FILE = "vibefield.app.json";
const MANIFEST_CACHE = 64;

/** One published app this Mac serves, as PB-1's registry knows it (`PublishService.servedApp`, with the port from its
 * kept intent and the public origin from the share service). */
export interface ServedAppFacts {
  /** Its lasting key across Macs and versions: its `artifactId` (the manifest's `id` is the `artifactId`). */
  key: string;
  name?: string;
  /** The version on show (1, 2, 3…). */
  version?: number;
  /** The folder its version on show is served from: its `vibefield.app.json` is read there. */
  folder: string;
  indexedManifest?: { value: unknown };
  /** The port its listener answers at on this Mac, for life; absent while it has none, and then no page's origin is
   * its own. */
  listenPort?: number;
  /** Its public door's origin while it is shared (PB-2, `https://<this Mac>`); absent otherwise. */
  publicOrigin?: string;
}

/** THE PORT PB-1 FILLS: the published app a serve's route names (`AppDataDoor.routeFor(artifactId)`, the id its serve
 * carries in `appApi`), or undefined for anything else, a page included. */
export interface ServedApps {
  app(artifactId: string): ServedAppFacts | undefined;
}

/** Until PB-1's registry answers, no app this Mac serves carries the route, and a call that reaches the door anyway is
 * answered UNAVAILABLE `no-app`. */
export const NO_SERVED_APPS_YET: ServedApps = { app: () => undefined };

/** The apps this Mac serves, as the data service asks after them: what the registry says of one, the
 * `vibefield.app.json` at the root of the folder its version on show is served from (read when its file changes), and
 * the origins its pages are served at (`https://<this Mac's MagicDNS name>:<its port>`, and its public door's while it
 * is shared). */
export function servedAppDataApps(opts: {
  served: ServedApps;
  selfDnsName: () => string | undefined;
  logger?: Logger;
}): AppDataApps {
  const log = opts.logger ?? createNoopLogger();
  const manifests = new Map<string, { mtimeMs: number; manifest: unknown }>();
  const manifestOf = (folder: string): unknown => {
    const path = join(folder, MANIFEST_FILE);
    let mtimeMs: number;
    try {
      const stat = statSync(path);
      if (!stat.isFile() || stat.size > APP_DATA_LIMITS.BODY_BYTES) return undefined;
      mtimeMs = stat.mtimeMs;
    } catch {
      return undefined;
    }
    const held = manifests.get(path);
    if (held !== undefined && held.mtimeMs === mtimeMs) return held.manifest;
    let manifest: unknown;
    try {
      manifest = JSON.parse(readFileSync(path, "utf8")) as unknown;
    } catch {
      log.info("fieldd.app_data.manifest_unreadable", "An app's vibefield.app.json is not JSON");
      manifest = undefined;
    }
    if (manifests.size >= MANIFEST_CACHE) manifests.clear();
    manifests.set(path, { mtimeMs, manifest });
    return manifest;
  };
  return {
    describe(appId: string): AppDataAppInfo | undefined {
      const facts = opts.served.app(appId);
      if (facts === undefined) return undefined;
      const self = canonicalTailnetDnsName(opts.selfDnsName());
      const manifest = facts.indexedManifest
        ? facts.indexedManifest.value
        : manifestOf(facts.folder);
      return {
        appId,
        key: facts.key,
        ...(facts.name !== undefined ? { name: facts.name } : {}),
        ...(facts.version !== undefined ? { version: facts.version } : {}),
        ...(manifest !== undefined ? { manifest } : {}),
        origins: {
          private:
            self === undefined || facts.listenPort === undefined
              ? []
              : [`https://${self}:${facts.listenPort}`],
          public: facts.publicOrigin === undefined ? [] : [facts.publicOrigin],
        },
      };
    },
  };
}

/** One line in fieldd's log per call that changed something or was refused (PB-L15). */
export function loggedAppDataLedger(logger: Logger): AppDataLedger {
  return {
    line: (entry) => {
      logger.info("fieldd.app_data.call", "An app's data call", { ...entry });
    },
  };
}

export interface AppDataPlaneOptions {
  storage?: AppDataStoreOptions["storage"];
  dataDir: string;
  register: AppDataStoreOptions["register"];
  replicate: (docIds: readonly string[]) => void;
  apps: AppDataApps;
  person: AppDataPerson;
  publicDoor?: AppDataPublicDoor;
  logger?: Logger;
}

export interface AppDataPlane {
  store: AppDataStore;
  service: AppDataService;
  door: AppDataDoor;
  /** Close the door (every live stream with it), then put every document's writes on disk. */
  close(): Promise<void>;
}

export function createAppDataPlane(opts: AppDataPlaneOptions): AppDataPlane {
  const logger = (opts.logger ?? createNoopLogger()).child({ component: "app_data" });
  const store = new AppDataStore({
    ...(opts.storage ? { storage: opts.storage } : {}),
    dataDir: opts.dataDir,
    register: opts.register,
    replicate: opts.replicate,
    logger,
  });
  const service = new AppDataService({
    store,
    apps: opts.apps,
    person: opts.person,
    ledger: loggedAppDataLedger(logger),
    logger,
  });
  const door = new AppDataDoor({
    service,
    ...(opts.publicDoor !== undefined ? { publicDoor: opts.publicDoor } : {}),
    logger,
  });
  return {
    store,
    service,
    door,
    close: async () => {
      await door.close();
      await store.dispose();
    },
  };
}
