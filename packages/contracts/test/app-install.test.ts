// IN-3 / IN-4 (2026-12-03) — Install as App's shapes (app-install.ts): the ref the window holds, the states its ⋯
// shows, the result of a press, the host file inside an installed app and main's record of the apps it wrote.
// AP-7b (2026-12-04): Install as App is for an app alone; every shape that names what is installed refuses a page.
import { describe, expect, it } from "vitest";
import {
  APP_INSTALL,
  APP_INSTALL_PAGE_STATE,
  APP_INSTALL_REFUSALS,
  AppInstallRef,
  AppInstallResult,
  AppInstallState,
  appInstallKey,
  appInstallRefusalWords,
  DESKTOP_APP_ID,
  InstalledAppHostFile,
  InstalledAppRecord,
  InstalledAppsRecord,
  isPageTarget,
  SHELL_CLIENT_PROVIDER_METHODS,
  SHELL_INTERNAL_PROVIDER_METHODS,
  ShellAppsGoneParams,
  ShellAppsRetitledParams,
  ShellAppsToldResult,
  SystemShellAppsInstalledParams,
} from "../src/index";

/** a page's id (rosetta's 64 hex) */
const APP = "a".repeat(64);
const ARTIFACT = "01HZ0000000000000000000000";

const RECORD = {
  key: `app:${ARTIFACT}`,
  target: { kind: "app", artifactId: ARTIFACT },
  title: "Trip Planner",
  name: "Trip Planner",
  path: "/Users/someone/Applications/VibeField Apps/Trip Planner.app",
  bundleId: `${DESKTOP_APP_ID}.app.${"0".repeat(32)}`,
  cdhash: "1".repeat(40),
  hostFileDigest: "2".repeat(64),
  loaderDigest: "3".repeat(64),
  hostPath: "/Applications/VibeField.app",
  server: APP_INSTALL.SERVER_NAME,
  writtenAt: 1,
};

describe("Install as App's shapes", () => {
  it("names an app by its artifact id, and refuses a page (AP-7b)", () => {
    const page = { kind: "page", appId: APP };
    const app = { kind: "app", artifactId: ARTIFACT };
    expect(AppInstallRef.safeParse({ target: app, title: "Trip Planner" }).success).toBe(true);
    expect(AppInstallRef.safeParse({ target: page, title: "Trip Planner" }).success).toBe(false);
    // a field the window passes along rides with it
    const carried = AppInstallRef.parse({ target: { ...app, device: "desk-2" }, title: "x" });
    expect(carried.target).toMatchObject({ device: "desk-2" });
    // an id is AH's ULID; a title is never blank; there is no other kind
    expect(
      AppInstallRef.safeParse({ target: { ...app, artifactId: "x" }, title: "t" }).success,
    ).toBe(false);
    expect(
      AppInstallRef.safeParse({ target: { kind: "page", artifactId: ARTIFACT }, title: "t" })
        .success,
    ).toBe(false);
    expect(
      AppInstallRef.safeParse({ target: { kind: "made", appId: APP }, title: "t" }).success,
    ).toBe(false);
    expect(AppInstallRef.safeParse({ target: app, title: "   " }).success).toBe(false);
    // a door handed a page knows it for one, and says so in its own words
    expect(isPageTarget(page)).toBe(true);
    expect(isPageTarget(app)).toBe(false);
    expect(isPageTarget({ kind: "page", appId: "x" }), "not a page's id: not a page").toBe(false);
    expect(isPageTarget(undefined)).toBe(false);
    expect(APP_INSTALL_PAGE_STATE).toEqual({ state: "unavailable", reason: "page" });
  });

  it("keys an app by its id", () => {
    expect(appInstallKey({ kind: "app", artifactId: ARTIFACT })).toBe(`app:${ARTIFACT}`);
  });

  it("says each state ⋯ draws, and why there is no install", () => {
    for (const state of [
      { state: "available" },
      { state: "installing" },
      { state: "removing" },
      { state: "installed", name: "Trip Planner" },
      { state: "unavailable", reason: "platform" },
      { state: "unavailable", reason: "build" },
      { state: "unavailable", reason: "page" },
      // a window of a person other than the one the run's installer holds the record of (2026-12-20)
      { state: "unavailable", reason: "person" },
    ]) {
      expect(AppInstallState.safeParse(state).success).toBe(true);
    }
    expect(AppInstallState.safeParse({ state: "installed" }).success).toBe(false);
    expect(AppInstallState.safeParse({ state: "unavailable", reason: "later" }).success).toBe(
      false,
    );
  });

  it("answers a press with the state it ends in, and a refusal that carries no path", () => {
    expect(
      AppInstallResult.safeParse({ ok: true, state: { state: "installed", name: "Trip Planner" } })
        .success,
    ).toBe(true);
    expect(
      AppInstallResult.safeParse({
        ok: false,
        refusal: "name-taken",
        state: { state: "available" },
      }).success,
    ).toBe(true);
    expect(
      AppInstallResult.safeParse({ ok: false, refusal: "busy", state: { state: "available" } })
        .success,
    ).toBe(false);
    // a page asked about anyway: refused in the installer's own types
    expect(
      AppInstallResult.safeParse({
        ok: false,
        refusal: "not-an-app",
        state: APP_INSTALL_PAGE_STATE,
      }).success,
    ).toBe(true);
  });

  it("reads the host file an installed app carries, and none that names a page", () => {
    const file = {
      v: 1,
      host: { bundleId: DESKTOP_APP_ID, path: "/Applications/VibeField.app" },
      server: APP_INSTALL.SERVER_NAME,
      app: { kind: "app", artifactId: ARTIFACT },
    };
    expect(InstalledAppHostFile.safeParse(file).success).toBe(true);
    expect(InstalledAppHostFile.safeParse({ ...file, v: 2 }).success).toBe(false);
    expect(
      InstalledAppHostFile.safeParse({ ...file, app: { kind: "page", appId: APP } }).success,
    ).toBe(false);
  });

  it("keeps a record entry whole or not at all, and reads an unknown field as nothing", () => {
    expect(InstalledAppRecord.safeParse(RECORD).success).toBe(true);
    // an entry naming a page is not one (AP-7b): its reader drops it
    expect(
      InstalledAppRecord.safeParse({
        ...RECORD,
        key: `page:${APP}`,
        target: { kind: "page", appId: APP },
      }).success,
    ).toBe(false);
    expect(InstalledAppRecord.safeParse({ ...RECORD, later: true }).success).toBe(true);
    expect(InstalledAppRecord.safeParse({ ...RECORD, cdhash: "1".repeat(64) }).success).toBe(false);
    expect(InstalledAppsRecord.safeParse({ v: 1, apps: [RECORD, { junk: 1 }] }).success).toBe(true);
    expect(InstalledAppsRecord.safeParse({ v: 2, apps: [] }).success).toBe(false);
  });

  it("gives an app an id under VibeField's own, and a development build ids of its own", () => {
    expect(APP_INSTALL.BUNDLE_ID_PREFIX.startsWith(`${DESKTOP_APP_ID}.`)).toBe(true);
    expect(APP_INSTALL.DEV_BUNDLE_ID_PREFIX).not.toBe(APP_INSTALL.BUNDLE_ID_PREFIX);
    expect(APP_INSTALL.DEV_SERVER_NAME).not.toBe(APP_INSTALL.SERVER_NAME);
    // Electron's server name: letters, digits, `.`, `-` and `_` only
    for (const name of [APP_INSTALL.SERVER_NAME, APP_INSTALL.DEV_SERVER_NAME]) {
      expect(name).toMatch(/^[A-Za-z0-9._-]+$/);
    }
  });

  it("says every refusal in a sentence that names the app and no path or code", () => {
    for (const refusal of APP_INSTALL_REFUSALS) {
      for (const act of ["install", "remove"] as const) {
        const words = appInstallRefusalWords(refusal, "Trip Planner", act);
        if (words === null) {
          // ⋯ has no Install row then: not offered here, or a page
          expect((refusal === "unavailable" && act === "install") || refusal === "not-an-app").toBe(
            true,
          );
          continue;
        }
        expect(words.endsWith(".")).toBe(true);
        expect(words).not.toMatch(/\/|-[a-z]+-|shim|bundle|codesign/);
        if (refusal !== "loader-missing" || act === "remove")
          expect(words).toContain("Trip Planner");
      }
    }
  });
});

// IN-3 (2026-12-04) — an installed copy follows the thing it stands for: fieldd tells its shell a title moved, or the
// thing was removed, on the shell's internal channel.
describe("the two facts fieldd tells its shell about an installed thing", () => {
  it("are internal methods, never a client's", () => {
    for (const method of ["shell.apps.retitled", "shell.apps.gone"] as const) {
      expect(SHELL_INTERNAL_PROVIDER_METHODS).toContain(method);
      expect(SHELL_CLIENT_PROVIDER_METHODS as readonly string[]).not.toContain(method);
    }
  });

  it("name the thing by its target, a title only for a retitle, and answer that main heard", () => {
    const app = { kind: "app", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" };
    expect(ShellAppsRetitledParams.parse({ target: app, title: " Trip Planner " }).title).toBe(
      "Trip Planner",
    );
    expect(ShellAppsRetitledParams.safeParse({ target: app, title: "  " }).success).toBe(false);
    expect(ShellAppsRetitledParams.safeParse({ target: app }).success).toBe(false);
    // a page is never installed, so no fact is told about one (AP-7b)
    const page = { kind: "page", appId: APP };
    expect(ShellAppsGoneParams.parse({ target: app }).target.kind).toBe("app");
    expect(ShellAppsGoneParams.safeParse({ target: page }).success).toBe(false);
    expect(ShellAppsRetitledParams.safeParse({ target: page, title: "Trip" }).success).toBe(false);
    expect(SystemShellAppsInstalledParams.safeParse({ targets: [app] }).success).toBe(true);
    expect(
      SystemShellAppsInstalledParams.safeParse({ targets: [app, page] }).success,
      "a set that names a page is refused whole",
    ).toBe(false);
    expect(
      ShellAppsGoneParams.safeParse({ key: `page:${APP}` }).success,
      "a key is no target",
    ).toBe(false);
    expect(ShellAppsToldResult.safeParse({ heard: false }).success).toBe(false);
  });
});
