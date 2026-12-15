// WP12b — the ONE place electron-updater's singleton is touched: build the UpdateController over `autoUpdater`, with
// VibeField's custom provider (D3) as its feed. Called only for a packaged app with a staged identity.
// WP12c (L2b-ii) — and the ONE place Electron's own updater (Squirrel.Mac) is touched: the apply's port.

import { readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { AuditAppendV1 } from "@vibefield/contracts/diagnostics";
import type { FielddHandle } from "@vibefield/fieldd-supervisor";
import { app, dialog, net, autoUpdater as squirrel } from "electron";
import { autoUpdater, CancellationToken } from "electron-updater";
import { getAppCacheDir } from "electron-updater/out/AppAdapter";
import { readCensus, readPlainCensus, requestConsentedStop } from "../pair-stop";
import type { QuitFlow } from "../quit-flow";
import {
  type ApplyPort,
  type BoxContent,
  type CensusSnapshot,
  NOTICE_AUTOCLOSE_MS,
  type StageOutcome,
  type StopOutcome,
} from "./apply";
import {
  type StagedCachePort,
  UpdateController,
  type UpdateControllerOptions,
  type UpdaterPort,
} from "./controller";
import { readDisplayHeldAwake } from "./display-awake";
import type { UpdateIdentity } from "./identity";
import { readAppLocation } from "./location";
import { hashNativePlane } from "./native-plane";
import { VibeFieldUpdateProvider } from "./provider";
import { UpdateStateStore } from "./state-store";
import { type FetchBytes, feedFileFor } from "./verify-chain";

/** How long one document fetch of the click's fresh policy check may take (B2; the whole check is bounded too). */
const FETCH_BOUND_MS = 15_000;

/** L3b-ii (B6) — electron-updater's staged-update cache, found as electron-updater finds it (`AppUpdater.js:545-550`):
 * `<the OS cache dir>/<app-update.yml's updaterCacheDirName, else the app's name>`. `clear()` empties `pending/` — the
 * payload — and keeps the directory's other files (the previous `update.zip` the differential download reads). */
export function createStagedCache(resourcesPath: string, appName: string): StagedCachePort {
  const cacheDir = (async (): Promise<string> => {
    const config = await readFile(join(resourcesPath, "app-update.yml"), "utf8").catch(() => "");
    const named = config.match(/^updaterCacheDirName:[ \t]*['"]?([^'"\s]+)['"]?[ \t]*$/m)?.[1];
    return join(getAppCacheDir(), named ?? appName);
  })();
  const sizeOf = async (path: string): Promise<number> => {
    const info = await stat(path);
    if (!info.isDirectory()) return info.size;
    let total = 0;
    for (const name of await readdir(path)) total += await sizeOf(join(path, name));
    return total;
  };
  return {
    async clear() {
      const pending = join(await cacheDir, "pending");
      const names = await readdir(pending).catch((): string[] => []);
      await Promise.all(
        names.map((name) => rm(join(pending, name), { recursive: true, force: true })),
      );
    },
    async size() {
      return sizeOf(await cacheDir).catch(() => null);
    },
  };
}

/** L3b-i (B2) — the click's own byte fetcher, on Chromium's network stack (the system proxy, direct HTTPS — EDP-38),
 * like the provider's: a 404 is an absent file, every other answer or failure THROWS (unreachable, never a pass). */
export const electronFetchBytes: FetchBytes = async (url) => {
  const response = await net.fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_BOUND_MS),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status} for an update document`);
  return new Uint8Array(await response.arrayBuffer());
};

export function installUpdateController(options: {
  readonly identity: UpdateIdentity;
  /** `<userData>/updates/state.json` */
  readonly statePath: string;
  readonly appendAudit?: (record: AuditAppendV1) => Promise<void>;
  readonly log: UpdateControllerOptions["log"];
  readonly platform?: NodeJS.Platform;
  /** WP12c — the apply's port (`createElectronApplyPort`); absent, a staged update stays `apply-unbuilt` */
  readonly apply?: ApplyPort;
  readonly currentVersion?: string;
  readonly safeWindowContext?: UpdateControllerOptions["safeWindowContext"];
  /** L3b-i — the host OS's version (B1's floor), and the installed app's resources directory with this build's
   * release platform key (B3's native plane) */
  readonly hostOsVersion?: () => string | null;
  readonly resourcesPath?: string;
  readonly platformKey?: string;
  /** L3b-ii (B6) — the app's name, electron-updater's fallback for its cache directory */
  readonly appName?: string;
}): UpdateController {
  const resourcesPath = options.resourcesPath;
  return new UpdateController({
    updater: autoUpdater as unknown as UpdaterPort,
    feedOptions: (context) => ({
      provider: "custom",
      updateProvider: VibeFieldUpdateProvider,
      vibefield: context,
    }),
    newCancellationToken: () => new CancellationToken(),
    origin: options.identity.origin,
    rootKeys: options.identity.rootKeys,
    floors: options.identity.floors,
    buildChannel: options.identity.channel,
    feedFile: feedFileFor(options.platform ?? process.platform),
    store: new UpdateStateStore(options.statePath),
    ...(options.appendAudit !== undefined ? { appendAudit: options.appendAudit } : {}),
    ...(options.apply !== undefined ? { apply: options.apply } : {}),
    ...(options.currentVersion !== undefined ? { currentVersion: options.currentVersion } : {}),
    // AU-6 (LC-18) — when this build was made, from the staged identity (absent on a stage cut before AU-6)
    ...(options.identity.builtAt !== undefined ? { builtAt: options.identity.builtAt } : {}),
    ...(options.safeWindowContext !== undefined
      ? { safeWindowContext: options.safeWindowContext }
      : {}),
    fetch: electronFetchBytes,
    // B4 — the display clause, read fresh by each silent evaluation (`unknown` off macOS: closed)
    displayHeldAwake: () => readDisplayHeldAwake(options.platform ?? process.platform),
    // AU-7 — where the bundle runs (macOS; absent elsewhere), read once by the controller
    location: () => readAppLocation(app, { platform: options.platform ?? process.platform }),
    ...(resourcesPath !== undefined && options.appName !== undefined
      ? { stagedCache: createStagedCache(resourcesPath, options.appName) }
      : {}),
    ...(options.hostOsVersion !== undefined ? { hostOsVersion: options.hostOsVersion } : {}),
    ...(resourcesPath !== undefined && options.platformKey !== undefined
      ? { nativePlane: () => hashNativePlane(resourcesPath), platformKey: options.platformKey }
      : {}),
    log: options.log,
  });
}

/** How long fieldd's consented stop may take to answer (its own stop waits up to 5 s for the floor, then a ladder). */
const STOP_DAEMONS_BOUND_MS = 20_000;

/** WP12c (L2b-ii, `build-wp12-updater.md` §10) — the apply's world, from Electron. macOS only (§10 S5). */
export function createElectronApplyPort(deps: {
  readonly storageCompatible: (supportsVault: boolean) => boolean;
  readonly platform: NodeJS.Platform;
  readonly fieldd: {
    /** the live handle (may spawn — only ever called BEFORE the stop) */
    ensure(): Promise<FielddHandle>;
    /** hold the coordinator (nothing may start fieldd from here) and return the current handle */
    holdForStop(): FielddHandle | null;
    releaseHold(): void;
  };
  readonly quitFlow: () => QuitFlow | null;
  readonly quitApp: () => void;
  readonly restore: () => void;
  readonly log: UpdateControllerOptions["log"];
}): ApplyPort {
  let vaultVersion: string | null = null;
  const compatible = (version?: string) =>
    deps.storageCompatible(
      vaultVersion !== null && (version === undefined || version === vaultVersion),
    );
  return {
    verifiedVault(version) {
      vaultVersion = version;
    },
    get wired() {
      return deps.platform === "darwin" && compatible();
    },

    census(native): Promise<CensusSnapshot> {
      const client = async () => (await deps.fieldd.ensure()).client;
      // IL-D5 (a) — a list that names a cell older than its bound is unknown too (`censusOf`). Item 192 (RV #6) — a
      // release that leaves field-native alone stops fieldd alone, whose own census fieldd keeps (the agent runs it
      // ends)
      return native ? readCensus(client) : readPlainCensus(client);
    },

    async confirm(content: BoxContent): Promise<boolean> {
      const answer = await dialog.showMessageBox({
        type: "warning",
        message: content.message,
        detail: content.detail,
        buttons: [...content.buttons],
        defaultId: content.defaultId,
        cancelId: content.cancelId,
        noLink: true,
      });
      return answer.response !== content.cancelId;
    },

    quitForUpdate(plan) {
      if (!compatible()) return false;
      const flow = deps.quitFlow();
      if (flow === null || !flow.armUpdate(plan)) return false;
      deps.quitApp();
      return true;
    },

    async stopDaemons(sessions, version, native): Promise<StopOutcome> {
      if (!compatible(version))
        return { ok: false, reason: "Storage requires a compatible update" };
      // the hold FIRST: when fieldd goes, its client closes, and an unheld coordinator would start a new pair
      const handle = deps.fieldd.holdForStop();
      if (handle === null) {
        deps.fieldd.releaseHold();
        return { ok: false, reason: "fieldd is not attached" };
      }
      // B3: a release that leaves the floor's bytes alone stops fieldd alone (its plain stop), and the floor and its
      // sessions live on for the next fieldd to adopt. Item 192 (RV #6): that stop names the agent runs the person
      // consented to end (`sessions` are their run ids), and fieldd re-checks them as the floor re-checks its sessions
      const outcome = await requestConsentedStop(
        handle.client,
        { reason: "update", sessions, native, toVersion: version },
        STOP_DAEMONS_BOUND_MS,
      );
      if (!outcome.ok) {
        // a refusal stops nothing (fieldd re-checked and said no): the coordinator may recover again
        deps.fieldd.releaseHold();
        return outcome;
      }
      deps.log.info("desktop.update.daemons_stopped", "The daemons stopped for the update", {
        native: native ? (outcome.native ?? null) : "kept",
        sessions: sessions.length,
      });
      return { ok: true };
    },

    stage(boundMs): Promise<StageOutcome> {
      // The app can remain open between downloading and applying. Check
      // all profiles again immediately before arming Squirrel, also on quit.
      if (!compatible()) return Promise.resolve({ kind: "refused" });
      return new Promise<StageOutcome>((resolve) => {
        let settled = false;
        const done = (outcome: StageOutcome): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          squirrel.removeListener("update-downloaded", onStaged);
          squirrel.removeListener("error", onRefused);
          resolve(outcome);
        };
        const onStaged = (): void => done({ kind: "staged" });
        const onRefused = (error: Error): void => {
          deps.log.warn("desktop.update.squirrel_refused", "Squirrel refused the update payload", {
            error: error.message,
          });
          done({ kind: "refused" });
        };
        const timer = setTimeout(() => done({ kind: "timeout" }), boundMs);
        squirrel.once("update-downloaded", onStaged);
        squirrel.once("error", onRefused);
        try {
          // MacUpdater set Squirrel's feed to its local proxy when the download finished; this is the first moment
          // Squirrel takes the payload — after the daemons stopped (an irreversible step after the last refusal)
          squirrel.checkForUpdates();
        } catch (error) {
          onRefused(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },

    install(): void {
      squirrel.once("error", (error: Error) => {
        deps.quitFlow()?.updateInstallFailed(error.message);
      });
      autoUpdater.quitAndInstall();
    },

    async notify(content: BoxContent): Promise<void> {
      const close = new AbortController();
      const timer = setTimeout(() => close.abort(), NOTICE_AUTOCLOSE_MS);
      try {
        await dialog.showMessageBox({
          type: "info",
          message: content.message,
          detail: content.detail,
          buttons: [...content.buttons],
          defaultId: content.defaultId,
          cancelId: content.cancelId,
          noLink: true,
          signal: close.signal,
        });
      } catch {
        // an aborted or failed box still lets the exit go on — the reason is recorded in `lastApply`
      } finally {
        clearTimeout(timer);
      }
    },

    restore(): void {
      deps.restore();
    },
  };
}
