// IN-4 (2026-12-03) — the window in its app (installed-apps/host.ts): VibeField gives a window only to a connecting app
// its record names, whose running code is what it signed, whose host file and seal are its own; the app's menu bar; its
// window closing ends it; an open of an installed app goes to its tile. Electron's shim, server and window are stand-ins
// here; a probe on a copy of Electron 45.6.0 ran the real ones once (2026-12-04), outside this suite.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  APP_INSTALL,
  APP_INSTALL_PAGE_STATE,
  type AppInstallRef,
  appInstallKey,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import type { AppMenuItem } from "../src/main/app-menu-model";
import { codeRequirementOf } from "../src/main/installed-apps/bundle";
import { InstalledAppHost } from "../src/main/installed-apps/host";
import { composeInstalledApps, deletionAppsOf } from "../src/main/installed-apps/index";
import { appsStandingOutside, writeInstalledRecord } from "../src/main/installed-apps/record";
import { AppWriter, type HostFacts } from "../src/main/installed-apps/writer";
import {
  contentHash,
  FakeServer,
  FakeShim,
  FakeWindow,
  fakeSigner,
  keyOf,
  OTHER_APP_ID,
  PAGE_ID,
  pageRefOf,
  type Rig,
  refOf,
  rig,
  until,
} from "./installed-apps-fakes";

let rigs: Rig[] = [];
afterEach(() => {
  for (const r of rigs) r.cleanup();
  rigs = [];
});

async function setup(
  options: {
    windowFails?: boolean;
    serverThrows?: boolean;
    rig?: Rig;
    host?: Partial<HostFacts>;
  } = {},
) {
  const r = options.rig ?? rig();
  if (options.rig === undefined) rigs.push(r);
  const signer = fakeSigner();
  const writer = new AppWriter({
    folder: r.folder,
    recordFile: r.recordFile,
    host: { ...r.host, ...options.host },
    signer,
    trash: (path) => r.trash(path),
    about: "a",
  });
  await writer.load();
  const server = new FakeServer();
  server.throws = options.serverThrows === true;
  const windows: Array<{ ref: AppInstallRef; shim: FakeShim; window: FakeWindow }> = [];
  const menus: Array<{ shim: FakeShim; items: AppMenuItem[] }> = [];
  const launched: string[] = [];
  const host = new InstalledAppHost<FakeShim>({
    writer,
    server,
    serverName: APP_INSTALL.SERVER_NAME,
    windows: {
      open: async (ref, extra) => {
        if (options.windowFails === true) return null;
        const window = new FakeWindow();
        windows.push({ ref, shim: extra.appShim, window });
        return window;
      },
    },
    signer,
    launch: async (path) => {
      launched.push(path);
      return "";
    },
    setMenu: (shim, items) => menus.push({ shim, items }),
  });
  return { r, signer, writer, server, host, windows, menus, launched };
}

/** A shim of the app the writer installed, as the system would start it: its running code is what was signed. */
async function installedShim(
  s: Awaited<ReturnType<typeof setup>>,
  title = "Trip Planner",
  appId?: string,
): Promise<FakeShim> {
  const ref = appId === undefined ? refOf(title) : refOf(title, appId);
  await s.writer.install(ref);
  const record = s.writer.record(appInstallKey(ref.target));
  if (record === undefined) throw new Error("not installed");
  const requirement = codeRequirementOf(record);
  return new FakeShim(join(s.r.folder, `${record.name}.app`), (asked) => asked === requirement);
}

describe("IN-4: the window in its app", () => {
  it("starts the server under VibeField's name for it", async () => {
    const s = await setup();
    expect(s.host.start()).toBe(true);
    expect(s.server.started).toEqual([APP_INSTALL.SERVER_NAME]);
    s.host.stop();
    expect(s.server.stopped).toBe(1);
  });

  it("says it cannot serve when the server does not start, and opens nothing in a tile", async () => {
    const s = await setup({ serverThrows: true });
    expect(s.host.start()).toBe(false);
    await s.writer.install(refOf("Trip Planner"));
    expect(await s.host.open(refOf("Trip Planner"))).toBe(false);
    expect(s.launched).toEqual([]);
  });

  it("gives an app it wrote its window, inside the app, with the app's own menu bar", async () => {
    const s = await setup();
    s.host.start();
    const shim = await installedShim(s);
    s.server.connect(shim);
    await until(() => expect(s.windows).toHaveLength(1));
    expect(s.windows[0]?.shim).toBe(shim);
    expect(s.windows[0]?.ref).toEqual(refOf("Trip Planner"));
    expect(shim.quits).toBe(0);
    expect(s.host.running(keyOf())).toBe(true);
    // the menu bar: the app's name first, then File, Edit, View with Reload, Window; nothing of VibeField's
    const menu = s.menus[0]?.items ?? [];
    expect(menu.map((item) => item.label ?? item.role)).toEqual([
      "Trip Planner",
      "File",
      "editMenu",
      "View",
      "windowMenu",
    ]);
    expect(menu[0]?.submenu?.map((item) => item.role ?? item.type)).toEqual([
      "about",
      "separator",
      "hide",
      "hideOthers",
      "unhide",
      "separator",
      "quit",
    ]);
    const reload = menu[3]?.submenu?.[0];
    expect(reload?.label).toBe("Reload");
    reload?.click?.();
    expect(s.windows[0]?.window.reloads).toBe(1);
  });

  it("refuses an app its record does not name", async () => {
    const s = await setup();
    s.host.start();
    const stranger = new FakeShim(join(s.r.folder, "Stranger.app"), () => true);
    s.server.connect(stranger);
    await until(() => expect(stranger.quits).toBe(1));
    expect(stranger.quits).toBe(1);
    expect(s.windows).toEqual([]);
  });

  it("refuses an app at its place whose running code is not what VibeField signed", async () => {
    const s = await setup();
    s.host.start();
    const shim = await installedShim(s);
    const impostor = new FakeShim(shim.bundlePath, () => false);
    s.server.connect(impostor);
    await until(() => expect(impostor.quits).toBe(1));
    expect(impostor.quits).toBe(1);
    expect(impostor.requirements[0]).toMatch(
      new RegExp(
        `^identifier "${APP_INSTALL.BUNDLE_ID_PREFIX.replace(/\./g, "\\.")}[0-9a-f]{32}" and cdhash H"[0-9a-f]{40}"$`,
      ),
    );
    expect(s.windows).toEqual([]);
  });

  it("refuses an app whose host file changed after it was written", async () => {
    const s = await setup();
    s.host.start();
    const shim = await installedShim(s);
    writeFileSync(join(shim.bundlePath, "Contents", "Resources", APP_INSTALL.HOST_FILE), "{}\n");
    s.server.connect(shim);
    await until(() => expect(shim.quits).toBe(1));
    expect(shim.quits).toBe(1);
    expect(s.windows).toEqual([]);
  });

  it("refuses an app whose bundle on disk no longer verifies (a resource changed after signing)", async () => {
    const s = await setup();
    s.host.start();
    const shim = await installedShim(s);
    writeFileSync(join(shim.bundlePath, "Contents", "Resources", "app.icns"), "another picture");
    s.server.connect(shim);
    await until(() => expect(shim.quits).toBe(1));
    expect(shim.quits).toBe(1);
    expect(s.windows).toEqual([]);
  });

  it("refuses a second process of an app already running", async () => {
    const s = await setup();
    s.host.start();
    const shim = await installedShim(s);
    s.server.connect(shim);
    await until(() => expect(s.windows).toHaveLength(1));
    const twin = new FakeShim(shim.bundlePath, () => true, 4343);
    s.server.connect(twin);
    await until(() => expect(twin.quits).toBe(1));
    expect(twin.quits).toBe(1);
    expect(shim.quits).toBe(0);
    expect(s.windows).toHaveLength(1);
  });

  it("ends the app when its window closes, and forgets it when it is gone", async () => {
    const s = await setup();
    s.host.start();
    const shim = await installedShim(s);
    s.server.connect(shim);
    await until(() => expect(s.windows).toHaveLength(1));
    s.windows[0]?.window.close();
    expect(shim.quits).toBe(1);
    expect(s.host.running(keyOf())).toBe(false);
  });

  it("ends an app that got no window: it never stands in the Dock empty", async () => {
    const s = await setup({ windowFails: true });
    s.host.start();
    const shim = await installedShim(s);
    s.server.connect(shim);
    await until(() => expect(shim.quits).toBe(1));
  });

  it("brings the app's window forward when its tile is pressed", async () => {
    const s = await setup();
    s.host.start();
    const shim = await installedShim(s);
    s.server.connect(shim);
    await until(() => expect(s.windows).toHaveLength(1));
    shim.emit("activate", {}, true);
    await until(() => expect(s.windows[0]?.window.focused).toBe(1));
    expect(s.windows).toHaveLength(1);
    expect(s.windows[0]?.window.shown).toBe(1);
  });

  it("opens an installed app in its tile: launched when it is not running, brought forward when it is", async () => {
    const s = await setup();
    s.host.start();
    const shim = await installedShim(s);
    expect(await s.host.open(refOf("Trip Planner"))).toBe(true);
    expect(s.launched).toEqual([s.writer.record(keyOf())?.path]);
    s.server.connect(shim);
    await until(() => expect(s.windows).toHaveLength(1));
    expect(await s.host.open(refOf("Trip Planner"))).toBe(true);
    expect(s.launched).toHaveLength(1);
    expect(s.windows[0]?.window.focused).toBe(1);
    // an app not installed opens as any app does
    expect(await s.host.open(refOf("Other", OTHER_APP_ID))).toBe(false);
  });

  it("Delete all data: the door closes and trashes every app of the person whose record it holds, and nobody else's", async () => {
    // 2026-12-19
    const s = await setup();
    const door = composeInstalledApps({
      writer: s.writer,
      host: s.host,
      staysOpen: { installedAre: async () => undefined },
      setTimer: () => () => undefined,
    });
    const ref = refOf("Trip Planner");
    await door.installApp(ref);
    await door.installApp(refOf("Budget", OTHER_APP_ID));
    await until(() => expect(s.launched).toHaveLength(2));
    const record = s.writer.record(appInstallKey(ref.target));
    if (record === undefined) throw new Error("not installed");
    const shim = new FakeShim(
      join(s.r.folder, "Trip Planner.app"),
      (asked) => asked === codeRequirementOf(record),
    );
    s.server.connect(shim);
    await until(() => expect(s.windows).toHaveLength(1));

    // another person's root: this door's record is not theirs, and nothing is touched
    expect(await door.uninstallAll(join(s.r.root, "somebody-else"))).toBeNull();
    expect(s.r.trashed).toEqual([]);
    expect(shim.quits).toBe(0);

    // the person whose record it is
    expect(await door.uninstallAll(join(s.r.root, "user"))).toEqual({ trashed: 2, left: 0 });
    expect(shim.quits).toBe(1);
    expect(s.r.trashed).toHaveLength(2);
    expect(door.state(ref)).toEqual({ state: "available" });
    door.dispose();
  });

  // 2026-12-20: the door holds the record of the person VibeField started as (A). Delete all data moves every app of
  // that record to the Trash, so a window of anybody else (B, after a switch) is offered no install into it.
  it("Delete all data: A deletes after B was attached: B installed nothing into A's record, and only A's app goes", async () => {
    const s = await setup();
    const door = composeInstalledApps({
      writer: s.writer,
      host: s.host,
      staysOpen: { installedAre: async () => undefined },
      setTimer: () => () => undefined,
    });
    const a = join(s.r.root, "user");
    const b = join(s.r.root, "somebody-else");
    expect(door.forWindowOf(a)).toBe(door);
    await door.forWindowOf(a).installApp(refOf("Trip Planner"));

    // B's window: no Install row, and a press that came anyway writes nothing
    const theirs = door.forWindowOf(b);
    const budget = refOf("Budget", OTHER_APP_ID);
    expect(theirs.state(budget)).toEqual({ state: "unavailable", reason: "person" });
    expect(theirs.state(refOf("Trip Planner"))).toEqual({ state: "unavailable", reason: "person" });
    expect(await theirs.installApp(budget)).toEqual({
      ok: false,
      refusal: "unavailable",
      state: { state: "unavailable", reason: "person" },
    });
    expect(await theirs.removeApp(refOf("Trip Planner"))).toMatchObject({
      ok: false,
      refusal: "unavailable",
    });
    expect(await theirs.openInstalled(refOf("Trip Planner"))).toBe(false);
    expect(door.forWindowOf(null).state(budget)).toEqual({
      state: "unavailable",
      reason: "person",
    });
    expect(s.writer.record(keyOf(OTHER_APP_ID))).toBeUndefined();

    // A deletes: the one app A installed goes, nothing else was in A's record to take
    let retired = 0;
    const apps = deletionAppsOf(() => door, a, {
      retire: () => {
        retired += 1;
      },
      standing: appsStandingOutside,
    });
    expect(await apps.appsStay()).toBe(false);
    expect(await apps.uninstallApps()).toBe(0);
    expect(s.r.trashed).toHaveLength(1);
    expect(s.r.trashed[0]).toContain("Trip Planner");
    expect(retired).toBe(1);
    door.dispose();
  });

  it("Delete all data: B deletes while the door is A's: B's own apps stay, B is told so, and A's are untouched", async () => {
    const s = await setup();
    const door = composeInstalledApps({
      writer: s.writer,
      host: s.host,
      staysOpen: { installedAre: async () => undefined },
      setTimer: () => () => undefined,
    });
    const a = join(s.r.root, "user");
    const b = join(s.r.root, "somebody-else");
    await door.forWindowOf(a).installApp(refOf("Trip Planner"));
    const mine = s.writer.record(keyOf());
    if (mine === undefined) throw new Error("not installed");
    // B installed an app in a run of their own, which their own record names; in this run they install nothing
    const bundle = join(s.r.folder, "Budget.app");
    mkdirSync(bundle, { recursive: true });
    await writeInstalledRecord(join(b, "apps", APP_INSTALL.RECORD_FILE), [
      {
        ...mine,
        key: keyOf(OTHER_APP_ID),
        target: refOf("Budget", OTHER_APP_ID).target,
        path: bundle,
      },
    ]);
    expect(await door.forWindowOf(b).installApp(refOf("Other", OTHER_APP_ID))).toMatchObject({
      ok: false,
      refusal: "unavailable",
    });

    let retired = 0;
    const apps = deletionAppsOf(() => door, b, {
      retire: () => {
        retired += 1;
      },
      standing: appsStandingOutside,
    });
    // the sheet says B's apps stay, and the removal counts them as standing
    expect(await apps.appsStay()).toBe(true);
    expect(await apps.uninstallApps()).toBe(1);
    expect(s.r.trashed).toEqual([]);
    expect(existsSync(bundle)).toBe(true);
    expect(s.writer.record(keyOf())).toBeDefined();
    expect(retired).toBe(0);
    door.dispose();
  });

  it("main hands every app window the door as its attached person meets it, and Delete all data the one helper", () => {
    const main = readFileSync(join(import.meta.dirname, "../src/main/index.ts"), "utf8");
    expect(
      main.split("installed: () => installedApps.forWindowOf(vitalsUserRoot)").length - 1,
    ).toBe(1);
    expect(main.split("...deletionAppsOf(() => installedApps, profile, {").length - 1).toBe(1);
    expect(main).not.toContain("installed: () => installedApps }");
  });

  it("composes the door: Install opens the new app in its tile, Remove ends it and trashes it", async () => {
    const s = await setup();
    // AT-D2 (a): fieldd is told this desktop's whole installed set, after the record is read and after each act
    const told: string[][] = [];
    const door = composeInstalledApps({
      writer: s.writer,
      host: s.host,
      staysOpen: {
        installedAre: async (targets) =>
          void told.push(targets.map((target) => appInstallKey(target))),
      },
      setTimer: () => () => undefined,
    });
    const ref = refOf("Trip Planner");
    expect(door.state(ref)).toEqual({ state: "available" });
    await until(() => expect(told).toEqual([[]]));
    expect(await door.installApp(ref)).toEqual({
      ok: true,
      state: { state: "installed", name: "Trip Planner" },
    });
    await until(() => expect(s.launched).toHaveLength(1));
    const record = s.writer.record(appInstallKey(ref.target));
    if (record === undefined) throw new Error("not installed");
    const shim = new FakeShim(
      join(s.r.folder, "Trip Planner.app"),
      (asked) => asked === codeRequirementOf(record),
    );
    s.server.connect(shim);
    await until(() => expect(s.windows).toHaveLength(1));
    expect(await door.removeApp(ref)).toEqual({ ok: true, state: { state: "available" } });
    expect(shim.quits).toBe(1);
    expect(s.r.trashed).toHaveLength(1);
    await until(() => expect(told.at(-1)).toEqual([]));
    expect(told).toContainEqual([appInstallKey(ref.target)]);
    // a malformed ask is refused, never thrown
    expect(
      await door.installApp({ target: { kind: "page" } } as unknown as AppInstallRef),
    ).toMatchObject({
      ok: false,
      refusal: "failed",
    });
    door.dispose();
    expect(s.server.stopped).toBe(1);
  });

  it("tells fieldd the whole set again when a change comes during a call, and survives a call that fails", async () => {
    const s = await setup();
    const told: string[][] = [];
    let fail = true;
    const gate: { release?: () => void } = {};
    const door = composeInstalledApps({
      writer: s.writer,
      host: s.host,
      staysOpen: {
        installedAre: async (targets) => {
          if (fail) {
            fail = false;
            throw new Error("fieldd is restarting");
          }
          // the first call that goes through is held, so the install lands during it
          if (told.length === 0) {
            await new Promise<void>((resolve) => {
              gate.release = resolve;
            });
          }
          told.push(targets.map((target) => appInstallKey(target)));
        },
      },
      setTimer: () => () => undefined,
    });
    await door.installApp(refOf("Trip Planner"));
    await until(() => expect(gate.release).toBeDefined());
    await door.installApp(refOf("Kyoto Map", OTHER_APP_ID));
    gate.release?.();
    await until(() => expect(told.at(-1)).toHaveLength(2));
    door.dispose();
  });
});

// AP-7b (2026-12-04; an app and a page are two kinds, declared at publish) — Install as App is for an app alone. Every
// door answers a page in its own words and acts on nothing; an entry of the record that names a page (only a
// development build from before AP-7b could have written one) is not an entry, and its bundle is left alone.
describe("AP-7b: a page is never installed as an app", () => {
  it("every door answers a page in its own words: not offered, refused `not-an-app`, nothing written or opened", async () => {
    const s = await setup();
    const told: unknown[][] = [];
    const door = composeInstalledApps({
      writer: s.writer,
      host: s.host,
      staysOpen: { installedAre: async (targets) => void told.push([...targets]) },
      setTimer: () => () => undefined,
    });
    const page = pageRefOf("Trip Planner") as unknown as AppInstallRef;
    expect(door.state(page)).toEqual(APP_INSTALL_PAGE_STATE);
    expect(await door.installApp(page)).toEqual({
      ok: false,
      refusal: "not-an-app",
      state: APP_INSTALL_PAGE_STATE,
    });
    expect(await door.removeApp(page)).toEqual({
      ok: false,
      refusal: "not-an-app",
      state: APP_INSTALL_PAGE_STATE,
    });
    expect(await door.openInstalled(page)).toBe(false);
    await door.appChanged(page);
    await s.writer.settled();
    expect(s.signer.signed, "nothing written or signed").toEqual([]);
    expect(existsSync(s.r.folder) ? readdirSync(s.r.folder) : []).toEqual([]);
    expect(s.launched).toEqual([]);
    await until(() => expect(told.length).toBeGreaterThan(0));
    expect(told.flat(), "fieldd is never told a page").toEqual([]);
    door.dispose();
  });

  it("an entry of the record that names a page is not an entry: not installed, never repaired, its bundle left, its app refused", async () => {
    const s0 = await setup();
    await s0.writer.install(refOf("Trip Planner"));
    const place = join(s0.r.folder, "Trip Planner.app");
    // what a development build from before AP-7b wrote for a page: the entry and the bundle's host file name the page
    const hostFile = join(place, "Contents", "Resources", APP_INSTALL.HOST_FILE);
    const named = JSON.parse(readFileSync(hostFile, "utf8"));
    writeFileSync(hostFile, JSON.stringify({ ...named, app: { kind: "page", appId: PAGE_ID } }));
    const record = JSON.parse(readFileSync(s0.r.recordFile, "utf8"));
    const [entry] = record.apps;
    record.apps = [
      {
        ...entry,
        key: `page:${PAGE_ID}`,
        target: { kind: "page", appId: PAGE_ID },
        cdhash: contentHash(place),
        hostFileDigest: "0".repeat(64),
      },
    ];
    writeFileSync(s0.r.recordFile, JSON.stringify(record));
    const before = contentHash(place);
    // a main whose loader moved would repair every entry it holds
    const s = await setup({ rig: s0.r, host: { loaderDigest: "c".repeat(64) } });
    s.host.start();
    expect(s.writer.records()).toEqual([]);
    expect(s.writer.state(`page:${PAGE_ID}`)).toEqual({ state: "available" });
    await s.writer.repairAll();
    expect(contentHash(place), "never repaired").toBe(before);
    expect(existsSync(place), "left where it is").toBe(true);
    const shim = new FakeShim(place, () => true);
    s.server.connect(shim);
    await until(() => expect(shim.quits).toBe(1));
    expect(s.windows).toEqual([]);
    expect(s.menus).toEqual([]);
    // nor is it a leftover of an app: an app of the same title finds its name taken, and the page's bundle stays
    expect(await s.writer.install(refOf("Trip Planner", OTHER_APP_ID))).toMatchObject({
      ok: false,
      refusal: "name-taken",
    });
    expect(contentHash(place)).toBe(before);
  });
});
