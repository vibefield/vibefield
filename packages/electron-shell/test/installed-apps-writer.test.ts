// IN-3 (2026-12-03) — the app writer (installed-apps/writer.ts) on a real folder of the test's own: what Install as App
// puts in the apps folder, its record, the honest refusals, a rename, a new icon, a moved VibeField, and Remove to the
// Trash. The signer is a stand-in whose code hash is the bundle's content (installed-apps-fakes.ts).
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  APP_INSTALL,
  type AppInstallRef,
  type AppInstallState,
  InstalledAppHostFile,
  InstalledAppsRecord,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { bundleIdOf } from "../src/main/installed-apps/bundle";
import { appsStandingOutside, recordFileOf } from "../src/main/installed-apps/record";
import { AppWriter, type AppWriterOptions } from "../src/main/installed-apps/writer";
import {
  APP_ID,
  ARTIFACT_ID,
  appRefOf,
  contentHash,
  fakeSigner,
  keyOf,
  OTHER_APP_ID,
  type Rig,
  refOf,
  rig,
} from "./installed-apps-fakes";
import { denyOnWindows } from "./windows-deny";

const FACE = { pattern: "night", palette: "prism" };

let rigs: Rig[] = [];
afterEach(() => {
  for (const r of rigs) {
    // a test that took the folder's write leave gives it back before the folder is cleaned
    if (existsSync(r.folder)) chmodSync(r.folder, 0o755);
    r.cleanup();
  }
  rigs = [];
});

function setup(extra: Partial<AppWriterOptions> = {}) {
  const r = rig();
  rigs.push(r);
  const signer = fakeSigner();
  const writer = new AppWriter({
    folder: r.folder,
    recordFile: r.recordFile,
    host: r.host,
    signer,
    trash: (path) => r.trash(path),
    about: "Made in VibeField, which runs it on this Mac.",
    now: () => 1_000,
    ...extra,
  });
  return { r, signer, writer };
}

/** What a person sees in the folder: hidden folders (the writer's own, while it writes) are not left behind. */
function listing(folder: string): string[] {
  return existsSync(folder) ? readdirSync(folder).sort() : [];
}

describe("Install as App: the app writer", () => {
  it("writes a whole app into the folder, signs it, and records it", async () => {
    const { r, signer, writer } = setup();
    const ref = refOf("Trip Planner");
    const result = await writer.install(ref);
    expect(result).toEqual({ ok: true, state: { state: "installed", name: "Trip Planner" } });
    expect(listing(r.folder)).toEqual(["Trip Planner.app"]);
    const app = join(r.folder, "Trip Planner.app");
    expect(readdirSync(join(app, "Contents")).sort()).toEqual([
      "Info.plist",
      "MacOS",
      "PkgInfo",
      "Resources",
    ]);
    expect(readFileSync(join(app, "Contents", "MacOS", APP_INSTALL.EXECUTABLE), "utf8")).toBe(
      "loader v1",
    );
    const plist = readFileSync(join(app, "Contents", "Info.plist"), "utf8");
    expect(plist).toContain(`<string>${bundleIdOf(keyOf(), false)}</string>`);
    expect(plist).toContain(
      `<key>ElectronAppShimHostPath</key><string>${r.host.bundlePath}</string>`,
    );
    expect(plist).not.toContain("CFBundleIconFile");
    const hostFile = InstalledAppHostFile.parse(
      JSON.parse(readFileSync(join(app, "Contents", "Resources", APP_INSTALL.HOST_FILE), "utf8")),
    );
    expect(hostFile.app).toEqual(ref.target);
    // signed where it was written, before it was moved in
    expect(signer.signed).toHaveLength(1);
    expect(signer.signed[0]).toMatch(/^\.Trip Planner\.[0-9a-f]{8}\.app$/);

    const record = InstalledAppsRecord.parse(JSON.parse(readFileSync(r.recordFile, "utf8")));
    expect(record.apps).toHaveLength(1);
    expect(record.apps[0]).toMatchObject({
      key: keyOf(),
      target: ref.target,
      name: "Trip Planner",
      path: realpathSync(app),
      cdhash: contentHash(app),
      loaderDigest: r.host.loaderDigest,
      hostPath: r.host.bundlePath,
      writtenAt: 1_000,
    });
    expect(writer.state(keyOf())).toEqual({ state: "installed", name: "Trip Planner" });
  });

  it("says installing while the act waits and runs, then installed", async () => {
    const { writer } = setup();
    const ref = refOf("Trip Planner");
    const seen: AppInstallState[] = [];
    writer.onChanged((key, state) => {
      if (key === keyOf()) seen.push(state);
    });
    const pending = writer.install(ref);
    expect(writer.state(keyOf())).toEqual({ state: "installing" });
    await pending;
    expect(seen[0]).toEqual({ state: "installing" });
    expect(seen.at(-1)).toEqual({ state: "installed", name: "Trip Planner" });
  });

  it("answers an app already installed with its state, writing nothing again", async () => {
    const { signer, writer } = setup();
    const ref = refOf("Trip Planner");
    await writer.install(ref);
    const again = await writer.install(ref);
    expect(again).toEqual({ ok: true, state: { state: "installed", name: "Trip Planner" } });
    expect(signer.signed).toHaveLength(1);
  });

  it("refuses a name held by something VibeField did not write, and leaves it be", async () => {
    const { r, writer } = setup();
    const theirs = join(r.folder, "Trip Planner.app");
    mkdirSync(join(theirs, "Contents"), { recursive: true });
    writeFileSync(join(theirs, "Contents", "Info.plist"), "theirs");
    const result = await writer.install(refOf("Trip Planner"));
    expect(result).toEqual({ ok: false, refusal: "name-taken", state: { state: "available" } });
    expect(listing(r.folder)).toEqual(["Trip Planner.app"]);
    expect(readFileSync(join(theirs, "Contents", "Info.plist"), "utf8")).toBe("theirs");
    expect(existsSync(r.recordFile)).toBe(false);
  });

  it("numbers a second app of its own with the same title", async () => {
    const { r, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    const second = await writer.install(refOf("Trip Planner", OTHER_APP_ID));
    expect(second).toEqual({ ok: true, state: { state: "installed", name: "Trip Planner 2" } });
    expect(listing(r.folder)).toEqual(["Trip Planner 2.app", "Trip Planner.app"]);
  });

  it("refuses when the folder cannot be written, and leaves nothing", async () => {
    const { r, writer } = setup();
    mkdirSync(r.folder, { recursive: true });
    const restore =
      process.platform === "win32"
        ? await denyOnWindows(r.folder, "AD")
        : () => chmodSync(r.folder, 0o755);
    if (process.platform !== "win32") chmodSync(r.folder, 0o555);
    const result = await writer.install(refOf("Trip Planner")).finally(restore);
    expect(result).toEqual({
      ok: false,
      refusal: "folder-not-writable",
      state: { state: "available" },
    });
    expect(listing(r.folder)).toEqual([]);
  });

  it("refuses when this VibeField has no loader to copy", async () => {
    const { r, writer } = setup();
    const result = await new AppWriter({
      folder: r.folder,
      recordFile: r.recordFile,
      host: { ...r.host, loaderPath: join(r.root, "nowhere", "app_shim_loader") },
      signer: fakeSigner(),
      trash: (path) => r.trash(path),
      about: "a",
    }).install(refOf("Trip Planner"));
    expect(result).toEqual({ ok: false, refusal: "loader-missing", state: { state: "available" } });
    expect(writer.state(keyOf())).toEqual({ state: "available" });
  });

  it("refuses when signing fails, and leaves no half-written app", async () => {
    const { r, signer, writer } = setup();
    signer.fail = true;
    const result = await writer.install(refOf("Trip Planner"));
    expect(result).toEqual({ ok: false, refusal: "signing-failed", state: { state: "available" } });
    expect(listing(r.folder)).toEqual([]);
    expect(existsSync(r.recordFile)).toBe(false);
  });

  it("writes the app's Mac icon when there is one, and names it in the Info.plist", async () => {
    const icon = new Uint8Array([105, 99, 110, 115, 1, 2, 3]);
    const { r, writer } = setup({
      icons: { dealNow: async () => FACE, macIcon: async () => icon },
    });
    await writer.install(refOf("Trip Planner"));
    const app = join(r.folder, "Trip Planner.app");
    expect([...readFileSync(join(app, "Contents", "Resources", "app.icns"))]).toEqual([...icon]);
    expect(readFileSync(join(app, "Contents", "Info.plist"), "utf8")).toContain(
      "<key>CFBundleIconFile</key><string>app</string>",
    );
  });

  it("writes an app without an icon when its icon cannot be had", async () => {
    const { r, writer } = setup({
      icons: {
        dealNow: async () => FACE,
        macIcon: async () => {
          throw new Error("no picture");
        },
      },
    });
    expect((await writer.install(refOf("Trip Planner"))).ok).toBe(true);
    expect(
      existsSync(join(r.folder, "Trip Planner.app", "Contents", "Resources", "app.icns")),
    ).toBe(false);
  });

  it("follows the app's new title: the app is written again under its new name", async () => {
    const { r, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    await writer.sync(refOf("Kyoto Trip"));
    expect(listing(r.folder)).toEqual(["Kyoto Trip.app"]);
    expect(writer.state(keyOf())).toEqual({ state: "installed", name: "Kyoto Trip" });
    const record = InstalledAppsRecord.parse(JSON.parse(readFileSync(r.recordFile, "utf8")));
    expect(record.apps[0]).toMatchObject({
      name: "Kyoto Trip",
      title: "Kyoto Trip",
      path: realpathSync(join(r.folder, "Kyoto Trip.app")),
      cdhash: contentHash(join(r.folder, "Kyoto Trip.app")),
    });
    // the same id: macOS knows it as the same app
    expect(
      readFileSync(join(r.folder, "Kyoto Trip.app", "Contents", "Info.plist"), "utf8"),
    ).toContain(bundleIdOf(keyOf(), false));
  });

  it("writes nothing again when only the title's spacing moved", async () => {
    const { signer, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    await writer.sync(refOf("Trip  Planner"));
    expect(signer.signed).toHaveLength(1);
  });

  it("re-icons an app whose icon moved", async () => {
    let icon = new Uint8Array([1]);
    const { r, signer, writer } = setup({
      icons: { dealNow: async () => FACE, macIcon: async () => icon },
    });
    await writer.install(refOf("Trip Planner"));
    icon = new Uint8Array([2]);
    await writer.sync(refOf("Trip Planner"));
    expect(signer.signed).toHaveLength(2);
    expect([
      ...readFileSync(join(r.folder, "Trip Planner.app", "Contents", "Resources", "app.icns")),
    ]).toEqual([2]);
  });

  it("writes an app again for a VibeField that moved, keeping its name", async () => {
    const first = setup();
    await first.writer.install(refOf("Trip Planner"));
    const moved = new AppWriter({
      folder: first.r.folder,
      recordFile: first.r.recordFile,
      host: { ...first.r.host, bundlePath: "/Applications/Elsewhere/VibeField.app" },
      signer: first.signer,
      trash: (path) => first.r.trash(path),
      about: "a",
    });
    await moved.load();
    const record = moved.record(keyOf());
    expect(record !== undefined && moved.needsRepair(record)).toBe(true);
    await moved.repairAll();
    expect(listing(first.r.folder)).toEqual(["Trip Planner.app"]);
    expect(
      readFileSync(join(first.r.folder, "Trip Planner.app", "Contents", "Info.plist"), "utf8"),
    ).toContain("<string>/Applications/Elsewhere/VibeField.app</string>");
    const after = moved.record(keyOf());
    expect(after !== undefined && moved.needsRepair(after)).toBe(false);
  });

  it("writes an app again after an update changed the loader, but not one the caller says is running", async () => {
    const { r, signer, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    writeFileSync(r.host.loaderPath, "loader v2");
    const updated = new AppWriter({
      folder: r.folder,
      recordFile: r.recordFile,
      host: { ...r.host, loaderDigest: "f".repeat(64) },
      signer,
      trash: (path) => r.trash(path),
      about: "a",
    });
    await updated.load();
    await updated.repairAll(() => true);
    expect(signer.signed).toHaveLength(1);
    await updated.repairAll();
    expect(signer.signed).toHaveLength(2);
    expect(
      readFileSync(
        join(r.folder, "Trip Planner.app", "Contents", "MacOS", APP_INSTALL.EXECUTABLE),
        "utf8",
      ),
    ).toBe("loader v2");
  });

  it("removes an app to the Trash and forgets it", async () => {
    const { r, writer } = setup();
    const ref = refOf("Trip Planner");
    await writer.install(ref);
    const where = realpathSync(join(r.folder, "Trip Planner.app"));
    const result = await writer.remove(keyOf(), "person");
    expect(result).toEqual({ ok: true, state: { state: "available" } });
    expect(r.trashed).toEqual([where]);
    expect(listing(r.folder)).toEqual([]);
    expect(InstalledAppsRecord.parse(JSON.parse(readFileSync(r.recordFile, "utf8"))).apps).toEqual(
      [],
    );
  });

  it("never trashes an app that changed after VibeField wrote it; it forgets it and leaves it", async () => {
    const { r, writer } = setup();
    const ref = refOf("Trip Planner");
    await writer.install(ref);
    writeFileSync(
      join(r.folder, "Trip Planner.app", "Contents", "Resources", "extra"),
      "someone's",
    );
    const result = await writer.remove(keyOf(), "person");
    expect(result.ok).toBe(true);
    expect(r.trashed).toEqual([]);
    expect(listing(r.folder)).toEqual(["Trip Planner.app"]);
    expect(writer.state(keyOf())).toEqual({ state: "available" });
  });

  it("Delete all data: every app the record names goes to the Trash by Remove's own rules, and it says what stands", async () => {
    // 2026-12-19: the person whose record this is deleted everything VibeField keeps for them
    const { r, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    await writer.install(refOf("Budget", OTHER_APP_ID));
    await writer.install(appRefOf("Changed Since"));
    // one changed on disk after VibeField signed it: never trashed
    writeFileSync(join(r.folder, "Changed Since.app", "Contents", "Resources", "extra"), "theirs");
    // and beside them, something VibeField never wrote, under a name of its own
    mkdirSync(join(r.folder, "Somebody Else.app", "Contents"), { recursive: true });
    const trip = realpathSync(join(r.folder, "Trip Planner.app"));
    const budget = realpathSync(join(r.folder, "Budget.app"));

    expect(await writer.removeAll()).toEqual({ trashed: 2, left: 1 });
    expect([...r.trashed].sort()).toEqual([budget, trip].sort());
    // what stands: the one that changed, and what was never VibeField's
    expect(listing(r.folder)).toEqual(["Changed Since.app", "Somebody Else.app"]);
    expect(writer.records()).toEqual([]);
    expect(InstalledAppsRecord.parse(JSON.parse(readFileSync(r.recordFile, "utf8"))).apps).toEqual(
      [],
    );
    // again is nothing
    expect(await writer.removeAll()).toEqual({ trashed: 0, left: 0 });
    expect(r.trashed).toHaveLength(2);
  });

  it("Delete all data: an app the Trash will not take stays, in the folder and in the record, and is counted", async () => {
    const { r, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    await writer.install(refOf("Budget", OTHER_APP_ID));
    const trash = r.trash;
    r.trash = async (path) => {
      if (path.endsWith("Budget.app")) throw new Error("the Trash refused");
      await trash(path);
    };
    expect(await writer.removeAll()).toEqual({ trashed: 1, left: 1 });
    expect(listing(r.folder)).toEqual(["Budget.app"]);
    expect(writer.records().map((record) => record.name)).toEqual(["Budget"]);
  });

  it("Delete all data: an app already gone from its place is forgotten, and nothing stands for it", async () => {
    const { r, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    await r.trash(join(r.folder, "Trip Planner.app"));
    expect(await writer.removeAll()).toEqual({ trashed: 0, left: 0 });
    expect(r.trashed).toHaveLength(1);
    expect(writer.records()).toEqual([]);
  });

  it("answers Remove for an app with no installed copy", async () => {
    const { writer } = setup();
    expect(await writer.remove(keyOf(), "person")).toEqual({
      ok: false,
      refusal: "not-installed",
      state: { state: "available" },
    });
  });

  it("forgets at its start an app the person moved or deleted", async () => {
    const { r, signer, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    await r.trash(join(r.folder, "Trip Planner.app"));
    const next = new AppWriter({
      folder: r.folder,
      recordFile: r.recordFile,
      host: r.host,
      signer,
      trash: (path) => r.trash(path),
      about: "a",
    });
    await next.load();
    expect(next.state(keyOf())).toEqual({ state: "available" });
    expect(InstalledAppsRecord.parse(JSON.parse(readFileSync(r.recordFile, "utf8"))).apps).toEqual(
      [],
    );
  });

  it("reads a record it cannot parse as none, and keeps the entries it can", async () => {
    const { r, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    const record = JSON.parse(readFileSync(r.recordFile, "utf8"));
    record.apps.push({ key: "native:x:y", junk: true });
    writeFileSync(r.recordFile, JSON.stringify(record));
    const next = new AppWriter({
      folder: r.folder,
      recordFile: r.recordFile,
      host: r.host,
      signer: fakeSigner(),
      trash: (path) => r.trash(path),
      about: "a",
    });
    await next.load();
    expect(next.records().map((app) => app.name)).toEqual(["Trip Planner"]);

    writeFileSync(r.recordFile, "{not json");
    const blind = new AppWriter({
      folder: r.folder,
      recordFile: r.recordFile,
      host: r.host,
      signer: fakeSigner(),
      trash: (path) => r.trash(path),
      about: "a",
    });
    await blind.load();
    expect(blind.records()).toEqual([]);
    // an app it no longer knows is not its own: another thing's Install finds its name taken
    expect(await blind.install(refOf("Trip Planner", OTHER_APP_ID))).toMatchObject({
      ok: false,
      refusal: "name-taken",
    });
    // and the same thing's Install writes it again in its place, the leftover to the Trash (ruling 2, R5)
    expect(await blind.install(refOf("Trip Planner"))).toEqual({
      ok: true,
      state: { state: "installed", name: "Trip Planner" },
    });
    expect(listing(r.folder)).toEqual(["Trip Planner.app"]);
    expect(r.trashed).toHaveLength(1);
  });

  it("finds its record by the app's real path, and nothing for a path it did not write", async () => {
    const { r, writer } = setup();
    await writer.install(refOf("Trip Planner"));
    expect((await writer.recordAt(join(r.folder, "Trip Planner.app")))?.name).toBe("Trip Planner");
    expect(await writer.recordAt(join(r.folder, "Other.app"))).toBeUndefined();
  });

  it("installs a second app of the same title under an id of its own", async () => {
    const { r, writer } = setup();
    const first = refOf("Trip Planner");
    const app = appRefOf("Trip Planner");
    await writer.install(first);
    expect(await writer.install(app)).toEqual({
      ok: true,
      state: { state: "installed", name: "Trip Planner 2" },
    });
    const hostFile = InstalledAppHostFile.parse(
      JSON.parse(
        readFileSync(
          join(r.folder, "Trip Planner 2.app", "Contents", "Resources", APP_INSTALL.HOST_FILE),
          "utf8",
        ),
      ),
    );
    expect(hostFile.app).toEqual(app.target);
    expect(bundleIdOf(keyOf(), false)).not.toBe(bundleIdOf(`app:${ARTIFACT_ID}`, false));
  });

  it("refuses an install past the bound, and writes nothing", async () => {
    const { r } = setup();
    // a record that already holds APPS_MAX apps, each a bundle of its own in the folder
    const apps = [];
    // Crockford's base 32, an artifact id's alphabet: each n a ULID of its own
    const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const ulid = (n: number): string => {
      const tail = [3, 2, 1, 0].map((d) => CROCKFORD[Math.floor(n / 32 ** d) % 32]).join("");
      return `01JDQ7Z3X8K4M2N6P9R5T1${tail}`;
    };
    for (let n = 0; n < APP_INSTALL.APPS_MAX; n += 1) {
      const id = ulid(n);
      const path = join(r.folder, `App ${n}.app`);
      mkdirSync(join(path, "Contents", "Resources"), { recursive: true });
      writeFileSync(join(path, "Contents", "Resources", APP_INSTALL.HOST_FILE), "{}\n");
      apps.push({
        key: `app:${id}`,
        target: { kind: "app", artifactId: id },
        title: `App ${n}`,
        name: `App ${n}`,
        path: realpathSync(path),
        bundleId: bundleIdOf(`app:${id}`, false),
        cdhash: "0".repeat(40),
        hostFileDigest: "0".repeat(64),
        loaderDigest: r.host.loaderDigest,
        hostPath: r.host.bundlePath,
        server: r.host.server,
        writtenAt: 1,
      });
    }
    mkdirSync(join(r.recordFile, ".."), { recursive: true });
    writeFileSync(r.recordFile, JSON.stringify({ v: 1, apps }));
    const full = new AppWriter({
      folder: r.folder,
      recordFile: r.recordFile,
      host: r.host,
      signer: fakeSigner(),
      trash: (path) => r.trash(path),
      about: "a",
    });
    await full.load();
    expect(full.records()).toHaveLength(APP_INSTALL.APPS_MAX);
    expect(await full.install(refOf("One More", "f".repeat(64)))).toEqual({
      ok: false,
      refusal: "full",
      state: { state: "available" },
    });
    expect(existsSync(join(r.folder, "One More.app"))).toBe(false);
  });

  it("deals an app that carries no face when it is installed, by its kind and its id alone", async () => {
    const dealt: unknown[] = [];
    const drawn: unknown[] = [];
    const { writer } = setup({
      icons: {
        dealNow: async (target) => {
          dealt.push(target);
          return FACE;
        },
        macIcon: async (face) => {
          drawn.push(face);
          return new Uint8Array([7]);
        },
      },
    });
    await writer.install({
      ...refOf("Trip Planner"),
      target: { kind: "app", artifactId: APP_ID, device: "x" },
    });
    // the deal is asked by the kind and the id alone, and for an app alone (AP-7b: a page is never dealt)
    expect(dealt).toEqual([{ kind: "app", artifactId: APP_ID }]);
    expect(drawn).toEqual([FACE]);
  });

  it("draws an app's tile from the face its row carries, dealing nothing", async () => {
    const dealt: unknown[] = [];
    const drawn: unknown[] = [];
    const { writer } = setup({
      icons: {
        dealNow: async (target) => {
          dealt.push(target);
          return null;
        },
        macIcon: async (face) => {
          drawn.push(face);
          return new Uint8Array([8]);
        },
      },
    });
    const carried = { pattern: "warp", palette: "saturn-blue", glyph: "map" };
    await writer.install({ ...appRefOf("Kyoto Map"), icon: carried } as AppInstallRef);
    expect(dealt).toEqual([]);
    expect(drawn).toEqual([carried]);
  });
});

describe("Delete all data: what a person's record names outside their root", () => {
  // 2026-12-19: a count for what is said to the person. Nothing is removed by it.
  it("counts the apps that stand in Applications, and none that lie inside the root or are gone", async () => {
    const { r, writer } = setup();
    const userRoot = join(r.root, "user");
    expect(recordFileOf(userRoot)).toBe(r.recordFile);
    expect(await appsStandingOutside(userRoot)).toBe(0);
    await writer.install(refOf("Trip Planner"));
    await writer.install(refOf("Budget", OTHER_APP_ID));
    expect(await appsStandingOutside(userRoot)).toBe(2);
    // one the person moved away since: it is not there to stay
    await r.trash(join(r.folder, "Budget.app"));
    expect(await appsStandingOutside(userRoot)).toBe(1);
    // a development build's apps lie inside the root, and go with it
    expect(await appsStandingOutside(r.root)).toBe(0);
    const inside = new AppWriter({
      folder: join(userRoot, "apps", APP_INSTALL.FOLDER),
      recordFile: join(r.root, "dev", "apps", APP_INSTALL.RECORD_FILE),
      host: r.host,
      signer: fakeSigner(),
      trash: (path) => r.trash(path),
      about: "Made in VibeField, which runs it on this Mac.",
    });
    await inside.install(appRefOf("Inside"));
    expect(await appsStandingOutside(join(r.root, "dev"))).toBe(1);
    const own = new AppWriter({
      folder: join(r.root, "dev2", "apps", APP_INSTALL.FOLDER),
      recordFile: recordFileOf(join(r.root, "dev2")),
      host: r.host,
      signer: fakeSigner(),
      trash: (path) => r.trash(path),
      about: "Made in VibeField, which runs it on this Mac.",
    });
    await own.install(appRefOf("Own"));
    expect(await appsStandingOutside(join(r.root, "dev2"))).toBe(0);
    // the same root reached through a link: the record holds real paths, and the root is read as real too
    symlinkSync(join(r.root, "dev2"), join(r.root, "dev2-link"), "junction");
    expect(await appsStandingOutside(join(r.root, "dev2-link"))).toBe(0);
  });

  it("a record that cannot be read names nothing", async () => {
    const { r } = setup();
    mkdirSync(join(r.root, "user", "apps"), { recursive: true });
    writeFileSync(r.recordFile, "not a record");
    expect(await appsStandingOutside(join(r.root, "user"))).toBe(0);
  });
});
