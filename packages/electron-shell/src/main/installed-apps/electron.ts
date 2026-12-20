import { join } from "node:path";
import { APP_INSTALL, APP_INSTALL_WORDS } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { app, Menu, shell } from "electron";
import { menuTemplate } from "../app-menu";
import { type AppShimServer, type AppWindowPort, InstalledAppHost } from "./host";
import { readHostFacts } from "./host-facts";
import {
  type AppStaysOpenPort,
  composeInstalledApps,
  type InstalledApps,
  staysOpenNowhere,
  unavailableInstalledApps,
} from "./index";
import type { AppIconPort } from "./ports";
import { recordFileOf } from "./record";
import type { InstalledAppSeal } from "./seal";
import { codesignSigner } from "./signer";
import { AppWriter } from "./writer";

// IN-3 and IN-4 (2026-12-03) — Install as App, composed on Electron: the shim server is `app.startAppShimServer`, a
// launch is LaunchServices' (`shell.openPath`), an uninstall is the system Trash (`shell.trashItem`). The only file of
// installed-apps that imports Electron.

export type ElectronAppShim = Electron.AppShimHost;

function electronShimServer(): AppShimServer<ElectronAppShim> {
  return {
    start: (name) => app.startAppShimServer({ name }),
    stop: () => app.stopAppShimServer(),
    onConnected: (listener) => {
      const handler = (_event: Electron.Event, shim: ElectronAppShim): void => listener(shim);
      app.on("app-shim-connected", handler);
      return () => {
        app.off("app-shim-connected", handler);
      };
    },
    onVersionMismatch: (listener) => {
      const handler = (_event: Electron.Event, bundlePath: string): void => listener(bundlePath);
      app.on("app-shim-version-mismatch", handler);
      return () => {
        app.off("app-shim-version-mismatch", handler);
      };
    },
  };
}

/** IN-2's window in an app's own tile is builder win's: until its one window-making function is wired here, an
 * installed app gets no window, says so in the log, and ends (its tile does not stand empty). */
export function appWindowsUnbuilt(
  logger: Logger = createNoopLogger(),
): AppWindowPort<ElectronAppShim> {
  return {
    open: async () => {
      logger.warn(
        "desktop.apps.window_unbuilt",
        "An installed app connected, but VibeField's app window is not built into this build yet",
      );
      return null;
    },
  };
}

export interface StartInstalledAppsInput {
  platform: NodeJS.Platform;
  /** a test harness's run (`isSmokeLike`): it installs nothing */
  harness: boolean;
  /** `app.isPackaged` */
  packaged: boolean;
  /** the attached user's root: the record lives in its `apps/` */
  userRoot: string;
  /** the person's home: a packaged VibeField writes to `~/Applications/VibeField Apps` */
  home: string;
  /** `process.execPath` */
  execPath: string;
  windows: AppWindowPort<ElectronAppShim>;
  /** IN-4 (ruling 2): custody's level, and at `sealed` the record's seal key (seal.ts) */
  seal: InstalledAppSeal;
  icons?: AppIconPort;
  staysOpen?: AppStaysOpenPort;
  logger?: Logger;
}

/** The apps folder: `~/Applications/VibeField Apps` in a packaged VibeField. A development build writes into its own
 * user root instead, so its apps (which name a development Electron) never stand beside the packaged app's in the
 * person's Applications. */
export function appsFolderOf(
  input: Pick<StartInstalledAppsInput, "packaged" | "home" | "userRoot">,
): string {
  return input.packaged
    ? join(input.home, "Applications", APP_INSTALL.FOLDER)
    : join(input.userRoot, "apps", APP_INSTALL.FOLDER);
}

export async function startInstalledApps(input: StartInstalledAppsInput): Promise<InstalledApps> {
  const logger = input.logger ?? createNoopLogger();
  if (input.platform !== "darwin") return unavailableInstalledApps("platform");
  if (input.harness) return unavailableInstalledApps("build");
  if (typeof app.startAppShimServer !== "function") {
    logger.warn(
      "desktop.apps.no_shims",
      "This Electron has no app shims; Install as App is not offered",
    );
    return unavailableInstalledApps("build");
  }
  const facts = await readHostFacts({ execPath: input.execPath, development: !input.packaged });
  if (facts === null) {
    logger.warn(
      "desktop.apps.no_host_facts",
      "VibeField's own bundle could not be read; Install as App is not offered",
    );
    return unavailableInstalledApps("build");
  }
  const signer = codesignSigner();
  const writer = new AppWriter({
    folder: appsFolderOf(input),
    recordFile: recordFileOf(input.userRoot),
    host: facts,
    signer,
    trash: (path) => shell.trashItem(path),
    ...(input.icons === undefined ? {} : { icons: input.icons }),
    about: APP_INSTALL_WORDS.about,
    seal: input.seal,
    logger,
  });
  const host = new InstalledAppHost<ElectronAppShim>({
    writer,
    server: electronShimServer(),
    serverName: facts.server,
    windows: input.windows,
    signer,
    launch: (path) => shell.openPath(path),
    setMenu: (shim, items) => shim.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(items))),
    logger,
  });
  return composeInstalledApps({
    writer,
    host,
    staysOpen: input.staysOpen ?? staysOpenNowhere(logger),
    logger,
  });
}
