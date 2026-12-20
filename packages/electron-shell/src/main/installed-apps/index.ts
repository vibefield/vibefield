import {
  APP_INSTALL_PAGE_STATE,
  AppInstallRef,
  type AppInstallRef as AppInstallRefType,
  type AppInstallResult,
  type AppInstallState,
  appInstallKey,
  isPageTarget,
  type ShellAppsGoneParams,
  type ShellAppsRetitledParams,
  type ShellAppsToldResult,
  SystemShellAppsInstalledResult,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { AppShim, InstalledAppHost } from "./host";
import type { AppTarget } from "./ports";
import { recordFileOf } from "./record";
import type { AppWriter } from "./writer";

// IN-3 and IN-4 (2026-12-03) — Install as App's ONE door in Electron main. The window's ⋯ (builder win's strip, through
// its preload) asks it: `state` decides the rows (Install as App…, or Installed and Remove), `installApp` and
// `removeApp` are the two presses, and the window's one open door asks `openInstalled` first, so an installed app
// opens in its own tile. Contracts: `app-install.ts`. Nothing here is a wire of its own; every input is parsed.
// AP-7b (2026-12-04; an app and a page are two kinds: a page is never installed as an app): every door takes an app
// alone. A page handed to one is answered in the installer's own types and nothing else happens: `state` says
// `unavailable` with `page` (⋯ shows no Install row), `installApp` and `removeApp` are refused `not-an-app`,
// `openInstalled` is false, and `appChanged` does nothing. fieldd tells nothing about a page (its two facts' params
// take an app alone).

export interface InstalledApps {
  state(ref: AppInstallRefType): AppInstallState;
  installApp(ref: AppInstallRefType): Promise<AppInstallResult>;
  removeApp(ref: AppInstallRefType): Promise<AppInstallResult>;
  /** True: the app is installed and was opened in its own tile. False: open it as any app opens. */
  openInstalled(ref: AppInstallRefType): Promise<boolean>;
  /** The app as the person sees it now (its title moved, say): an installed copy follows it. */
  appChanged(ref: AppInstallRefType): Promise<void>;
  /** The app itself is gone (removed: this desktop unpublished its own app): its installed copy goes to the Trash.
   * fieldd says it (`shell.apps.gone`, IN-3 2026-12-04), carried here by `toldByFieldd`. */
  appRemoved(key: string): Promise<void>;
  onChanged(listener: (key: string, state: AppInstallState) => void): () => void;
  /** Whether the record this door holds is the one in `userRoot`: the door is started once, for the person VibeField
   * started as. False where there is no installer. */
  holdsRecordOf(userRoot: string): boolean;
  /** The door as a window of the person at `userRoot` meets it (2026-12-20): this door, where its record is that
   * person's; for anybody else (and with nobody attached) a door that offers nothing, `unavailable` with `person`.
   * Delete all data moves every app of a record to the Trash, so nobody else's install may go into it. A door with no
   * installer answers itself. */
  forWindowOf(userRoot: string | null): InstalledApps;
  /** Delete all data (2026-12-19): the person whose root is `userRoot` has deleted everything VibeField keeps for
   * them. When this door's record is theirs, every app it names is closed and goes to the Trash by the writer's own
   * removal, and the answer says how many still stand in the folder. Null when the record here is another person's,
   * or there is no installer: nothing was touched. */
  uninstallAll(userRoot: string): Promise<{ trashed: number; left: number } | null>;
  dispose(): void;
}

/** Main tells its own fieldd this desktop's WHOLE installed set after its record is read and after every install or
 * removal (`system.shell.appsInstalled`), so a lost call heals at the next; fieldd follows each installed app's title
 * and removal from it (`shell.apps.retitled`, `shell.apps.gone`). Its name is AT-D2 (a)'s, which it was built for: an
 * installed page's serve stayed open by it until AP-7b (2026-12-04), when a page stopped being installed; an app's serve
 * has no idle close, so nothing stays open by it now. */
export interface AppStaysOpenPort {
  installedAre(targets: readonly AppTarget[]): Promise<void>;
}

/** Through the local fieldd: `request` is main's own client (the shell-main principal on loopback). */
export function staysOpenThroughFieldd(
  request: (method: string, params: unknown) => Promise<unknown>,
  logger: Logger = createNoopLogger(),
): AppStaysOpenPort {
  return {
    installedAre: async (targets) => {
      const answer = SystemShellAppsInstalledResult.safeParse(
        await request("system.shell.appsInstalled", { targets }),
      );
      if (!answer.success) {
        logger.warn(
          "desktop.apps.stays_open_unread",
          "fieldd's answer for the installed apps was not read",
        );
        return;
      }
      if (answer.data.changed) {
        logger.info("desktop.apps.stays_open_told", "fieldd holds this desktop's installed apps", {
          installed: answer.data.installed,
        });
      }
    },
  };
}

/** IN-3 (2026-12-04) — what fieldd tells main about a thing this desktop installed (`shell.apps.retitled`,
 * `shell.apps.gone`; app-install.ts), carried to the door of the moment. fieldd decides what is told: a title that
 * moved, and a removal that is this desktop's own (gone is strict there). Here a retitle brings the installed copy up
 * to date (a moved title renames it, the same title moves nothing), and a removal puts it in the Trash, never a
 * delete: the writer logs the bundle id and never the title. A door with no installer (a harness, another system)
 * hears and does nothing. Each answers once the door has acted. */
export function toldByFieldd(door: () => InstalledApps): {
  retitled(params: ShellAppsRetitledParams): Promise<ShellAppsToldResult>;
  gone(params: ShellAppsGoneParams): Promise<ShellAppsToldResult>;
} {
  return {
    retitled: async ({ target, title }) => {
      await door().appChanged({ target, title });
      return { heard: true };
    },
    gone: async ({ target }) => {
      await door().appRemoved(appInstallKey(target));
      return { heard: true };
    },
  };
}

/** No fieldd to tell (a test, a build without one): said once in the log. */
export function staysOpenNowhere(logger: Logger = createNoopLogger()): AppStaysOpenPort {
  let said = false;
  return {
    installedAre: async () => {
      if (said) return;
      said = true;
      logger.info(
        "desktop.apps.stays_open_unbuilt",
        "No fieldd to tell: an installed app's title and removal are not followed",
      );
    },
  };
}

const MALFORMED: AppInstallResult = {
  ok: false,
  refusal: "failed",
  state: { state: "available" },
};

/** AP-7b: what an install or a removal of a page answers. */
const PAGE_REFUSED: AppInstallResult = {
  ok: false,
  refusal: "not-an-app",
  state: APP_INSTALL_PAGE_STATE,
};

/** A door's raw input that names a page (any `AppTarget` page), never an app. */
const namesPage = (raw: unknown): boolean =>
  typeof raw === "object" && raw !== null && isPageTarget((raw as { target?: unknown }).target);

/** Not on this system, or not in this build: every app says why, and nothing is written. */
export function unavailableInstalledApps(reason: "platform" | "build" | "person"): InstalledApps {
  const state: AppInstallState = { state: "unavailable", reason };
  const door: InstalledApps = {
    state: (raw) => (namesPage(raw) ? APP_INSTALL_PAGE_STATE : state),
    installApp: async (raw) =>
      namesPage(raw) ? PAGE_REFUSED : { ok: false, refusal: "unavailable", state },
    removeApp: async (raw) =>
      namesPage(raw) ? PAGE_REFUSED : { ok: false, refusal: "unavailable", state },
    openInstalled: async () => false,
    appChanged: async () => undefined,
    appRemoved: async () => undefined,
    onChanged: () => () => undefined,
    holdsRecordOf: () => false,
    forWindowOf: () => door,
    uninstallAll: async () => null,
    dispose: () => undefined,
  };
  return door;
}

export interface ComposeInstalledAppsOptions<S extends AppShim> {
  writer: AppWriter;
  host: InstalledAppHost<S>;
  staysOpen: AppStaysOpenPort;
  logger?: Logger;
  /** after the start, how long before apps written for another VibeField are written again (an app that started
   * VibeField connects first, against the record it was written for) */
  repairDelayMs?: number;
  setTimer?: (fn: () => void, ms: number) => () => void;
}

const REPAIR_DELAY_MS = 20_000;

export function composeInstalledApps<S extends AppShim>(
  options: ComposeInstalledAppsOptions<S>,
): InstalledApps {
  const { writer, host, staysOpen } = options;
  const log = options.logger ?? createNoopLogger();
  // this desktop's whole installed set, told after the record is read and after every settled change; one call at a
  // time, and a change during a call sends the set again after it
  let telling = false;
  let tellAgain = false;
  const tell = (): void => {
    if (telling) {
      tellAgain = true;
      return;
    }
    telling = true;
    void (async () => {
      do {
        tellAgain = false;
        await staysOpen
          .installedAre(writer.records().map((record) => record.target))
          .catch((error: unknown) => {
            log.warn(
              "desktop.apps.stays_open_failed",
              "fieldd was not told this desktop's installed apps",
              {
                error: error instanceof Error ? error.name : typeof error,
              },
            );
          });
      } while (tellAgain);
      telling = false;
    })();
  };
  const offChanged = writer.onChanged((_key, state) => {
    if (state.state === "installed" || state.state === "available") tell();
  });
  void writer.load().then(tell);
  host.start();
  const setTimer =
    options.setTimer ??
    ((fn: () => void, ms: number) => {
      const timer = setTimeout(fn, ms);
      timer.unref?.();
      return () => clearTimeout(timer);
    });
  const cancelRepair = setTimer(() => {
    void writer.repairAll((key) => host.running(key));
  }, options.repairDelayMs ?? REPAIR_DELAY_MS);
  const elsewhere = unavailableInstalledApps("person");
  const door: InstalledApps = {
    state(raw) {
      if (namesPage(raw)) return APP_INSTALL_PAGE_STATE;
      const ref = AppInstallRef.safeParse(raw);
      return ref.success ? writer.state(appInstallKey(ref.data.target)) : { state: "available" };
    },
    async installApp(raw) {
      if (namesPage(raw)) return PAGE_REFUSED;
      const ref = AppInstallRef.safeParse(raw);
      if (!ref.success) return MALFORMED;
      const result = await writer.install(ref.data);
      if (result.ok) {
        // the tile comes: the app opens in it, and its window moves there
        void host.open(ref.data).catch(() => false);
      }
      return result;
    },
    async removeApp(raw) {
      if (namesPage(raw)) return PAGE_REFUSED;
      const ref = AppInstallRef.safeParse(raw);
      if (!ref.success) return MALFORMED;
      host.quit(appInstallKey(ref.data.target));
      return await writer.remove(appInstallKey(ref.data.target), "person");
    },
    async openInstalled(raw) {
      const ref = AppInstallRef.safeParse(raw);
      if (!ref.success) return false;
      return host.open(ref.data);
    },
    async appChanged(raw) {
      const ref = AppInstallRef.safeParse(raw);
      if (ref.success) await writer.sync(ref.data);
    },
    async appRemoved(key) {
      if (writer.record(key) === undefined) return;
      host.quit(key);
      await writer.remove(key, "app-gone");
    },
    onChanged: (listener) => writer.onChanged(listener),
    holdsRecordOf: (userRoot) => recordFileOf(userRoot) === writer.recordFile,
    forWindowOf: (userRoot) =>
      userRoot !== null && recordFileOf(userRoot) === writer.recordFile ? door : elsewhere,
    async uninstallAll(userRoot) {
      if (recordFileOf(userRoot) !== writer.recordFile) return null;
      await writer.loaded();
      for (const record of writer.records()) host.quit(record.key);
      return await writer.removeAll();
    },
    dispose() {
      cancelRepair();
      offChanged();
      host.stop();
    },
  };
  return door;
}

/** Delete all data's two asks of the installed apps for the person at `profile` (2026-12-20; delete-all.ts's
 * `DeletionScope`). The door holds the record of the person VibeField started as, and only that person installs into
 * it (`forWindowOf`). For that person every app their record names goes to the Trash, and the door then writes
 * nothing more in this run (`retire`: its record lies in the root being removed). For anybody else this run has no
 * writer of theirs: what their own record names stays in Applications, and the sheet is told so beforehand. */
export function deletionAppsOf(
  door: () => InstalledApps,
  profile: string,
  ports: { retire(): void; standing(userRoot: string): Promise<number> },
): { appsStay(): Promise<boolean>; uninstallApps(): Promise<number> } {
  return {
    appsStay: async () => !door().holdsRecordOf(profile) && (await ports.standing(profile)) > 0,
    uninstallApps: async () => {
      const answer = await door().uninstallAll(profile);
      if (answer === null) return await ports.standing(profile);
      ports.retire();
      return answer.left;
    },
  };
}
