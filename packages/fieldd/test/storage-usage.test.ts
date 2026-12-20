import { once } from "node:events";
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  LAYOUT,
  METHODS,
  PEER_FIELDD_SCOPES,
  SOCKETS,
  StorageCacheClearResult,
  StorageCapacityResult,
  StorageDetailResult,
  StorageUsageResult,
  TAILNET_SCOPES,
} from "@vibefield/contracts";
import { afterEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { bootstrap } from "../src/index";
import { storageHistory } from "../src/storage-history";
import {
  type DriveHost,
  driveName,
  storageCapacity,
  storageReports,
  storageUsage,
} from "../src/storage-usage";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { HISTORY_FOLDERS, initializeStorage, storageFor } from "../src/vault/adapters";
import { moveVerified } from "../src/vault/owners";
import { Vault } from "../src/vault/storage";
import { nativeEndpoint } from "./native-harness";
import { helloAs, WsRpc } from "./ws-rpc";

const roots: string[] = [];
function fixture() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-storage-settings-")));
  roots.push(root);
  const profile = join(root, "profile");
  mkdirSync(profile);
  return { profile, root };
}
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it("measures an unbound profile, omits paths, and counts browser caches separately", async () => {
  const { profile } = fixture();
  const browser = join(profile, ...LAYOUT.BROWSER_PROFILES_DIR, "private-owner");
  mkdirSync(join(browser, "Cache"), { recursive: true });
  for (const name of ["Cookies", join("Cache", "test")])
    writeFileSync(join(browser, name), "hidden");
  const read = storageUsage(profile);
  const one = read();
  expect(read()).toBe(one);
  const report = await one;
  expect(report.vault).toBeUndefined();
  expect(report.volumes.map((v) => v.holds)).toEqual(["profile"]);
  expect(report.profile?.categories.map((c) => c.kind).sort()).toEqual([
    "browser-caches",
    "browser-profiles",
  ]);
  expect(report.profile?.change).toBeNull();
  expect(JSON.stringify(report)).not.toContain("private-owner");
  expect(JSON.stringify(report)).not.toContain(profile);
});

/** Files of whole blocks, so a size on disk is the size written. */
function filler(profile: string) {
  return (name: string, blocks: number) => {
    const path = join(profile, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.alloc(blocks * 4096, 1));
    return lstatSync(path).blocks * 512;
  };
}

it("measures a person's setup apart from the agents' own folders and VibeField's own files", async () => {
  const { profile } = fixture();
  const put = filler(profile);
  const setup =
    put("sparks/research/notes.md", 3) +
    put("agents/profiles.json", 1) +
    put("agents/skills/work/review/SKILL.md", 1) +
    put("fieldd/settings/doc.loro", 2) +
    put("plugins/acme.kanban/config.json", 1);
  const agents = put("agents/profiles/work/claude-0a1b2c3d/history.jsonl", 5);
  // VibeField's records of sessions and the audit ledger are its own files, not an agent's folder and not a log
  const own = put("agents/sessions/run.json", 1) + put("audit/audit.jsonl", 2);
  const logs = put("crash/report.dmp", 1);
  const code = put("plugins/installed/acme.kanban/index.js", 4);
  const report = await storageUsage(profile)();
  const rows = Object.fromEntries(report.profile!.categories.map((c) => [c.kind, c.bytes]));
  expect(rows).toEqual({
    setup,
    agents,
    controls: own,
    diagnostics: logs,
    other: code,
  });
  // the report's own samples are not part of what it measures
  expect(existsSync(join(profile, "fieldd", "storage-samples.v2.json"))).toBe(true);
  expect((await storageUsage(profile)()).profile?.bytes).toBe(report.profile?.bytes);
});

it("with no vault too, a page an export links to History's own file is charged to History, not to the cache", async () => {
  const { profile } = fixture();
  const put = filler(profile);
  // History's own object, and the export's page: a second name for the same file
  const object = put("index/rosetta.db.stores/sparks/objects/page", 3);
  const page = join(profile, ...LAYOUT.DRIVE_IMPORT_DIR, "app", "digest", "index.html");
  mkdirSync(dirname(page), { recursive: true });
  linkSync(join(profile, "index/rosetta.db.stores/sparks/objects/page"), page);
  // a file of the export's own is still the cache's
  const own = put(join(...LAYOUT.DRIVE_IMPORT_DIR, "app", "digest", "manifest.json"), 1);
  const report = await storageUsage(profile)();
  const rows = Object.fromEntries(report.profile!.categories.map((c) => [c.kind, c.bytes]));
  expect(rows).toEqual({ history: object, "history-exports": own });
});

it("starts its comparisons anew: samples kept under the earlier grouping are not read", async () => {
  const { profile } = fixture();
  mkdirSync(join(profile, "fieldd"));
  const day = 86400000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(day);
  await storageUsage(profile)();
  const current = join(profile, "fieldd", "storage-samples.v2.json");
  clock.mockReturnValue(2 * day);
  expect((await storageUsage(profile)()).profile?.comparedAt).toBe(day);
  renameSync(current, join(profile, "fieldd", "storage-samples.v1.json"));
  clock.mockReturnValue(3 * day);
  expect((await storageUsage(profile)()).profile?.comparedAt).toBeNull();
});

it("measures a real attached vault and its profile independently and shows shared capacity once", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, join(root, "vault"));
  const vault = Vault.attach(profile)!;
  try {
    const storage = storageFor(vault);
    for (const subject of ["private-one", "private-two"]) {
      writeFileSync(join(storage.appData(subject).root, "data"), "record");
    }
    const scans = vi.spyOn(storage, "inventory");
    const quick = storageCapacity(profile, storage);
    const initial = quick();
    expect(quick()).toBe(initial);
    expect((await initial).volumes).toMatchObject([
      { holds: "both", capacity: { total: expect.any(Number) } },
    ]);
    expect(scans).not.toHaveBeenCalled();
    const report = await storageUsage(profile, storage)();
    expect(report.profile?.bytes).toBeGreaterThan(0);
    expect(report.volumes).toMatchObject([{ holds: "both" }]);
    expect(report.volumes[0]?.capacity?.total).toBeGreaterThan(0);
    expect(report.vault?.categories.filter((c) => c.kind === "app-data")).toHaveLength(1);
    expect(JSON.stringify(report)).not.toMatch(/private-one|private-two|descriptor|datasets/);
    vault.close();
    const unavailable = await quick();
    expect(unavailable.volumes).toMatchObject([
      { holds: "profile" },
      { holds: "vault", capacity: null },
    ]);
  } finally {
    vault.close();
  }
});

it("counts a vault's working files and History's pages as cache, and a linked export once, with History", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, join(root, "vault"));
  const vault = Vault.attach(profile)!;
  try {
    const storage = storageFor(vault);
    const read = async () => {
      const report = await storageUsage(profile, storage)();
      const rows = Object.fromEntries(report.vault!.categories.map((c) => [c.kind, c.bytes]));
      expect(Object.values(rows).reduce((sum, bytes) => sum + bytes, 0)).toBe(report.vault?.bytes);
      return rows;
    };
    const before = await read();
    for (const kind of ["captured-pages", "history-exports", "temporary"])
      expect(before).toHaveProperty(kind);
    const made: string[] = [];
    const put = (path: string, blocks: number) => {
      for (let dir = dirname(path); !existsSync(dir); dir = dirname(dir)) made.push(dir);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, Buffer.alloc(blocks * 4096, 1));
      return lstatSync(path).blocks * 512;
    };
    const folders = () => made.splice(0).reduce((sum, dir) => sum + lstatSync(dir).blocks * 512, 0);
    const { sourceRoot, servedRoot } = storage.history.roots;
    // History's own object, and the export's page: a second name for the same file
    const object = join(dirname(storage.history.dbPath), "objects", "page");
    const history = put(object, 3) + folders();
    const page = join(sourceRoot, "app", "digest", "index.html");
    mkdirSync(dirname(page), { recursive: true });
    made.push(join(sourceRoot, "app"), dirname(page));
    linkSync(object, page);
    const exports = folders();
    const pages = put(join(servedRoot, "app", "digest", "index.html"), 2) + folders();
    const scratch = put(join(storage.history.scratchRoot, "import.tmp"), 1) + folders();
    const board = put(join(storage.boards.docs, "board.loro"), 1) + folders();
    const arriving = put(join(storage.boards.arriving, "picture.part"), 4) + folders();
    const after = await read();
    const grew = (kind: string) => after[kind]! - before[kind]!;
    expect(grew("history")).toBe(history);
    expect(grew("history-exports")).toBe(exports);
    expect(grew("captured-pages")).toBe(pages);
    expect(grew("temporary")).toBe(scratch + arriving);
    expect(grew("boards")).toBe(board);
  } finally {
    vault.close();
  }
});

it("counts a linked export once, by its length, where the space a file takes is not said (Windows)", async () => {
  // Windows says no blocks, so the vault is read by its files' lengths, and an export's page, a second name for a file
  // History's data holds, is charged to the data alone, as by blocks (2026-12-20: by the bytes each path names, it
  // was counted twice, as History and as its exports, and the vault's total with it)
  const { profile } = fixture();
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const unknown = { logical: 0, unique: 0, allocated: null };
  const page = 12288;
  const loose = 4096;
  const read = storageUsage(
    profile,
    {
      device: () => "ssd",
      inventory: async () => ({
        space: {
          total: 1_000_000_000,
          free: 250_000_000,
          low: false,
          available: 1,
          reserved: 0,
          recoveryRequired: false,
        },
        datasets: [
          {
            kind: "history",
            id: "one",
            logical: page + page + loose,
            unique: page + loose,
            allocated: null,
            areas: {
              data: { logical: page, unique: page, allocated: null },
              derived: { ...unknown, within: {} },
              work: {
                logical: page + loose,
                unique: loose,
                allocated: null,
                within: {
                  [HISTORY_FOLDERS.exports]: { logical: page, unique: 0, allocated: null },
                  [HISTORY_FOLDERS.scratch]: { logical: loose, unique: loose, allocated: null },
                },
              },
            },
          },
        ],
      }),
    },
    storageHistory(profile),
    mac({ device: async () => "data" }),
  );
  const { vault } = await read();
  expect(vault).toMatchObject({ basis: "unique", bytes: page + loose });
  const rows = Object.fromEntries(vault!.categories.map((c) => [c.kind, c.bytes]));
  expect(rows).toMatchObject({ history: page, "history-exports": 0, temporary: loose });
});

it("keeps bounded category history across restarts without recording paths or polling scans", async () => {
  const { profile } = fixture();
  mkdirSync(join(profile, "fieldd"));
  const file = join(profile, "fieldd", "storage-samples.v2.json");
  const secret = join(profile, ...LAYOUT.BROWSER_PROFILES_DIR, "my-private-identity", "Cache");
  mkdirSync(secret, { recursive: true });
  const data = join(secret, "my-personal-file");
  writeFileSync(data, Buffer.alloc(64 * 1024, 42));
  const day = 86400000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(day);
  const initial = await storageUsage(profile)();
  expect(initial.profile?.change).toBeNull();
  const bytes = initial.profile!.categories.find((row) => row.kind === "browser-caches")!.bytes;
  expect(bytes).toBeGreaterThan(0);
  const before = readFileSync(file, "utf8");
  expect(before).not.toContain(profile);
  expect(before).not.toMatch(/my-private-identity|my-personal-file/);
  unlinkSync(data);
  clock.mockReturnValue(day + 100);
  await storageCapacity(profile)();
  expect(readFileSync(file, "utf8")).toBe(before);
  const next = await storageUsage(profile)();
  expect(next.profile).toMatchObject({ comparedAt: day, change: -bytes });
  expect(next.profile!.categories).toContainEqual(
    expect.objectContaining({ kind: "browser-caches", bytes: 0, change: -bytes }),
  );
  for (let i = 2; i <= 34; i++) {
    clock.mockReturnValue(i * day);
    await storageUsage(profile)();
  }
  const saved = JSON.parse(readFileSync(file, "utf8"));
  expect(saved.profile).toHaveLength(31);
  expect(saved.profile[0].time).toBe(4 * day);
  clock.mockReturnValue(70 * day);
  expect((await storageUsage(profile)()).profile?.comparedAt).toBeNull();
});

it("discards malformed trend history and never replaces an aliased sample file", async () => {
  const { profile, root } = fixture();
  mkdirSync(join(profile, "fieldd"));
  const file = join(profile, "fieldd", "storage-samples.v2.json");
  const alias = join(root, "other");
  writeFileSync(file, "invalid");
  linkSync(file, alias);
  const read = await storageUsage(profile)();
  expect(read.profile).toMatchObject({ change: null, partial: false });
  expect(readFileSync(file, "utf8")).toBe("invalid");
  expect(readFileSync(alias, "utf8")).toBe("invalid");
  unlinkSync(alias);
  expect((await storageUsage(profile)()).profile?.change).toBeNull();
  expect(JSON.parse(readFileSync(file, "utf8")).profile).toHaveLength(1);
});

it("keeps the vault baseline separate when bindings change on the same drive", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, join(root, "vault"));
  const vault = Vault.attach(profile)!;
  try {
    mkdirSync(join(profile, "fieldd"), { recursive: true });
    const storage = storageFor(vault);
    const time = vi.spyOn(Date, "now").mockReturnValue(1000);
    expect((await storageUsage(profile, storage)()).vault?.comparedAt).toBeNull();
    time.mockReturnValue(2000);
    expect((await storageUsage(profile, storage)()).vault?.comparedAt).toBe(1000);
    time.mockReturnValue(3000);
    const changed = await storageUsage(profile, {
      ...storage,
      measurementIdentity: () => "other-instance",
    })();
    expect(changed.vault?.change).toBeNull();
    expect(changed.profile?.comparedAt).toBe(1000);
  } finally {
    vault.close();
  }
});

it("tracks comparable totals per device and suppresses growth after a lost attachment", async () => {
  const { profile } = fixture();
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const device = String(lstatSync(profile, { bigint: true }).dev);
  let volume = "other-drive";
  let amount = 512;
  let offline = false;
  const none = { logical: 0, unique: 0, allocated: 0 };
  const areas = { data: none, derived: { ...none, within: {} }, work: { ...none, within: {} } };
  const read = storageUsage(profile, {
    device: () => volume,
    inventory: async () => {
      if (offline) throw new Error("Drive name and path must stay private");
      return {
        space: {
          total: 1_000_000_000,
          free: 250_000_000,
          low: false,
          available: 0,
          reserved: 250_000_000,
          recoveryRequired: false,
        },
        datasets: [
          {
            kind: "private-kind",
            id: "private-id",
            logical: amount,
            unique: amount,
            allocated: amount,
            areas,
          },
          {
            kind: "publications",
            id: "more-private",
            logical: 64,
            unique: 64,
            allocated: 64,
            areas,
          },
        ],
      };
    },
  });
  const first = await read();
  expect(first.volumes.map((v) => v.holds)).toEqual(["profile", "vault"]);
  expect(first.volumes[1]?.capacity?.low).toBe(true);
  expect(first.vault?.change).toBeNull();
  expect(JSON.stringify(first)).not.toMatch(/private-|other-drive/);
  amount = 2048;
  vi.mocked(Date.now).mockReturnValue(2000);
  const second = await read();
  expect(second.vault).toMatchObject({ comparedAt: 1000, change: 1536 });
  expect(second.vault?.categories[0]).toMatchObject({ kind: "other", change: 1536 });
  offline = true;
  vi.mocked(Date.now).mockReturnValue(3000);
  const gone = await read();
  expect(gone.vault).toBeNull();
  expect(gone.profile).not.toBeNull();
  expect(gone.volumes[1]?.capacity).toBeNull();
  offline = false;
  vi.mocked(Date.now).mockReturnValue(4000);
  expect((await read()).vault?.change).toBeNull();
  volume = device;
  vi.mocked(Date.now).mockReturnValue(5000);
  expect((await read()).vault?.change).toBeNull();
});

/** A Mac whose startup disk is Macintosh HD, with a person's folders on its data volume. */
const mac = (over: Partial<DriveHost> = {}): DriveHost => ({
  platform: "darwin",
  device: async (path) =>
    path === "/"
      ? "system"
      : /^\/(Users|System\/Volumes\/Data)(\/|$)/.test(path)
        ? "data"
        : undefined,
  links: async () => [["Macintosh HD", "/"]],
  ...over,
});

it("names a drive from where a folder is mounted, and the startup disk by its link", async () => {
  const unread: DriveHost = {
    platform: "darwin",
    device: async () => {
      throw new Error("a mounted drive's name is read from the path alone");
    },
    links: async () => {
      throw new Error("a mounted drive's name is read from the path alone");
    },
  };
  expect(await driveName("/Volumes/Studio SSD/VibeField/vault", unread)).toBe("Studio SSD");
  expect(await driveName("/Volumes/Studio SSD", unread)).toBe("Studio SSD");
  const home = "/Users/someone/Library/Application Support/VibeField";
  expect(await driveName(home, mac())).toBe("Macintosh HD");
  expect(await driveName("/", mac())).toBe("Macintosh HD");
  // another mounted folder is not the startup disk, and a folder that cannot be read has no name
  const elsewhere = mac({
    device: async (path) => ({ "/": "system", "/System/Volumes/Data": "data" })[path] ?? "other",
  });
  expect(await driveName("/mnt/elsewhere", elsewhere)).toBeNull();
  expect(await driveName("/Users/gone", mac({ device: async () => undefined }))).toBeNull();
  expect(await driveName(home, mac({ links: async () => [] }))).toBeNull();
  expect(await driveName(home, mac({ links: async () => [["x".repeat(256), "/"]] }))).toBeNull();
  for (const platform of ["linux", "win32"] as const) {
    expect(await driveName("/Volumes/Studio SSD/vault", mac({ platform }))).toBeNull();
    expect(await driveName(home, mac({ platform }))).toBeNull();
  }
});

it("keeps a vault's drive name and its last reading while the drive is away", async () => {
  const { profile } = fixture();
  mkdirSync(join(profile, "fieldd"));
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  const none = { logical: 0, unique: 0, allocated: 0 };
  const areas = { data: none, derived: { ...none, within: {} }, work: { ...none, within: {} } };
  let away = false;
  const storage = {
    root: "/Volumes/Studio SSD/VibeField/vault",
    instanceId: "first-instance",
    device: () => "ssd",
    inventory: async () => {
      if (away) throw new Error("Vault unavailable");
      return {
        space: {
          total: 1_000_000_000,
          free: 250_000_000,
          low: false,
          available: 1,
          reserved: 0,
          recoveryRequired: false,
        },
        datasets: [
          { kind: "history", id: "one", logical: 4096, unique: 4096, allocated: 4096, areas },
        ],
      };
    },
  };
  const host = mac({ device: async () => "data" });
  const history = storageHistory(profile);
  const read = storageUsage(profile, storage, history, host);
  const there = await read();
  expect(there.volumes).toMatchObject([
    { holds: "profile", name: await driveName(profile, host) },
    { holds: "vault", name: "Studio SSD", capacity: { total: 1_000_000_000 } },
  ]);
  expect(there.vault?.bytes).toBe(4096);
  expect(there.vaultLast).toBeNull();
  away = true;
  clock.mockReturnValue(2000);
  const gone = await read();
  expect(gone.vault).toBeNull();
  expect(gone.volumes[1]).toEqual({ holds: "vault", capacity: null, name: "Studio SSD" });
  expect(gone.vaultLast).toMatchObject({ measuredAt: 1000, bytes: 4096 });
  expect(gone.vaultLast?.categories).toContainEqual({
    kind: "history",
    bytes: 4096,
    partial: false,
    change: null,
  });
  expect(JSON.stringify(gone)).not.toMatch(/\/Volumes|first-instance/);
  // a restart reads it from the profile, and another vault bound there has no last reading of its own
  const restarted = await storageUsage(profile, storage, storageHistory(profile), host)();
  expect(restarted.vaultLast?.bytes).toBe(4096);
  const other = { ...storage, instanceId: "second-instance" };
  expect(
    (await storageUsage(profile, other, storageHistory(profile), host)()).vaultLast,
  ).toBeNull();
  const kept = readFileSync(join(profile, "fieldd", "storage-samples.v2.json"), "utf8");
  expect(kept).not.toMatch(/Studio SSD|\/Volumes|first-instance/);
});

it("tells the fast check what the cache held at the last complete reading, never by a walk", async () => {
  const { profile } = fixture();
  const put = filler(profile);
  mkdirSync(join(profile, "fieldd"));
  const cache =
    put("browser/profiles/one/Cache/data", 3) +
    put("artifacts/previews/app/preview.jpg", 2) +
    put("crash/report.dmp", 1);
  put("browser/profiles/one/Cookies", 1);
  put("audit/audit.jsonl", 2);
  const clock = vi.spyOn(Date, "now").mockReturnValue(5000);
  const reports = storageReports(profile);
  expect((await reports.capacity()).cache).toBeNull();
  await reports.usage();
  clock.mockReturnValue(6000);
  expect((await reports.capacity()).cache).toEqual({ bytes: cache, measuredAt: 5000 });
  // a restart knows it from the profile; a reading that could not measure a part of the cache leaves it as it was
  expect((await storageCapacity(profile)()).cache).toEqual({ bytes: cache, measuredAt: 5000 });
  symlinkSync(profile, join(profile, "crash", "loop"), "junction");
  put("crash/second.dmp", 4);
  await reports.usage();
  expect((await reports.capacity()).cache).toEqual({ bytes: cache, measuredAt: 5000 });
  unlinkSync(join(profile, "crash", "loop"));
  clock.mockReturnValue(7000);
  const again = await reports.usage();
  expect(again.profile?.partial).toBe(false);
  expect((await reports.capacity()).cache?.measuredAt).toBe(7000);
  expect((await reports.capacity()).cache?.bytes).toBeGreaterThan(cache);
  // after a clear the figure is not known until the next complete reading
  const history = storageHistory(profile);
  await history.forgetCache();
  expect((await storageCapacity(profile, undefined, history)()).cache).toBeNull();
  expect((await storageCapacity(profile)()).cache).toBeNull();
});

it("a clear overtakes a walk already running: it is handed to nobody who asks after, and keeps nothing", async () => {
  const { profile } = fixture();
  mkdirSync(join(profile, "fieldd"));
  filler(profile)("browser/profiles/one/Cache/data", 3);
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  const none = { logical: 0, unique: 0, allocated: 0 };
  const areas = { data: none, derived: { ...none, within: {} }, work: { ...none, within: {} } };
  const held: (() => void)[] = [];
  let hold = false;
  let away = false;
  let walks = 0;
  const storage = {
    root: "/Volumes/Studio SSD/VibeField/vault",
    instanceId: "one-instance",
    device: () => "ssd",
    observeVolume: async () => ({ device: "ssd", inode: "1", total: 1_000_000_000, free: 1 }),
    inventory: async () => {
      const walk = ++walks;
      if (hold) await new Promise<void>((resolve) => held.push(resolve));
      if (away) throw new Error("Vault unavailable");
      return {
        space: {
          total: 1_000_000_000,
          free: 250_000_000,
          low: false,
          available: 1,
          reserved: 0,
          recoveryRequired: false,
        },
        // each walk finds more, so a kept reading says which walk it was; its length and its size on disk are the
        // same figure, so the row holds where a file is counted by its length (Windows) as where it is by its blocks
        datasets: [
          {
            kind: "history",
            id: "one",
            logical: 4096 * walk,
            unique: 4096 * walk,
            allocated: 4096 * walk,
            areas,
          },
        ],
      };
    },
  };
  const reports = storageReports(profile, storage);
  await reports.usage();
  expect((await reports.capacity()).cache?.measuredAt).toBe(1000);

  // a walk begins and is still in the vault when a clear ends
  hold = true;
  clock.mockReturnValue(2000);
  const overtaken = reports.usage();
  await vi.waitFor(() => expect(held).toHaveLength(1));
  await reports.cleared();
  expect((await reports.capacity()).cache, "a clear forgets what the cache held").toBeNull();
  // asked after the clear: a walk of its own, begun after it
  clock.mockReturnValue(3000);
  const asked = reports.usage();
  expect(asked).not.toBe(overtaken);
  expect(reports.usage(), "and shared by those who ask after the clear").toBe(asked);
  await vi.waitFor(() => expect(held).toHaveLength(2));
  // the overtaken walk ends first, and keeps nothing: neither what the cache held nor the vault's last reading
  held[0]?.();
  expect((await overtaken).vault?.bytes).toBe(4096 * 2);
  expect((await reports.capacity()).cache, "its figure is from before the clear").toBeNull();
  away = true;
  held[1]?.();
  const after = await asked;
  expect(after.vault).toBeNull();
  expect(
    after.vaultLast,
    "the last reading kept is the one before the overtaken walk",
  ).toMatchObject({
    measuredAt: 1000,
    bytes: 4096,
  });
});

it("reports a moved vault's old copy as a size and a drive's name, from the profile's own records", async () => {
  const { profile, root } = fixture();
  const source = join(root, "vault");
  await initializeStorage(profile, source);
  const first = Vault.attach(profile)!;
  try {
    const storage = storageFor(first);
    writeFileSync(
      join(first.dataset("publications", "local").derived, "kept"),
      Buffer.alloc(8192, 1),
    );
    expect((await storageUsage(profile, storage)()).retained).toBeNull();
    await moveVerified(first, profile, join(root, "moved"), {});
  } finally {
    first.close();
  }
  const moved = Vault.attach(profile)!;
  try {
    const storage = storageFor(moved);
    const [move] = await storage.moves(profile);
    expect(move).toMatchObject({ phase: "retained", actions: ["plan-retire"] });
    const host = mac();
    const report = await storageUsage(profile, storage, storageHistory(profile), host)();
    expect(report.retained).toEqual({
      bytes: (move as { originalBytes: number }).originalBytes,
      drive: source.startsWith("/Volumes/") ? source.split("/")[2] : "Macintosh HD",
    });
    expect(report.retained!.bytes).toBeGreaterThanOrEqual(8192);
    expect(JSON.stringify(report)).not.toContain(root);
  } finally {
    moved.close();
  }
}, 120_000);

it("does not turn skipped paths or unreadable roots into measured empty data", async () => {
  const { root, profile } = fixture();
  symlinkSync(root, join(profile, "external"), "junction");
  const report = await storageUsage(profile)();
  expect(report.profile).toMatchObject({ partial: true, change: null });
  expect((await storageUsage(join(root, "missing"))()).profile).toBeNull();
});

it("checks physical free space before the write reserve without returning local identifiers", async () => {
  const { profile } = fixture();
  let free = 2 * 2 ** 30;
  let total = 500 * 2 ** 30;
  const read = storageCapacity(profile, {
    observeVolume: async () => ({
      device: "opaque-drive",
      inode: "private-inode",
      total,
      free,
    }),
  });
  const atBoundary = await read();
  expect(atBoundary.volumes[1]?.capacity?.low).toBe(true);
  expect(JSON.stringify(atBoundary)).not.toMatch(/opaque-drive|private-inode|categories|datasets/);
  free++;
  expect((await read()).volumes[1]?.capacity?.low).toBe(false);
  total = 1000;
  free = 51;
  expect((await read()).volumes[1]?.capacity?.low).toBe(false);
  free = 50;
  expect((await read()).volumes[1]?.capacity?.low).toBe(true);
  free = -1;
  expect((await read()).volumes[1]?.capacity).toBeNull();
  const missing = await storageCapacity(join(profile, "missing"))();
  // a folder that is not there still says which drive it would be on, where the platform names drives by path
  expect(missing.volumes).toEqual([
    { holds: "profile", capacity: null, name: await driveName(join(profile, "missing")) },
  ]);
});

it("admits only trusted desktop requests for this local measurement", async () => {
  expect(METHODS.find((m) => m.method === "storage.capacity")).toMatchObject({
    scope: "settings.manage",
    locality: "local",
    idempotent: true,
  });
  expect(METHODS.find((m) => m.method === "storage.usage")).toMatchObject({
    scope: "settings.manage",
    locality: "local",
    idempotent: true,
  });
  for (const scopes of [TAILNET_SCOPES, PEER_FIELDD_SCOPES])
    expect(scopes).not.toContain("settings.manage");
  const { profile: dataDir } = fixture();
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  await mock.start();
  try {
    const daemon = await bootstrap({ dataDir, controlPort: 0, dataPort: 0, filesHost: false });
    const sockets: WebSocket[] = [];
    try {
      async function client(kind: string, allowed = true) {
        const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
        sockets.push(ws);
        await once(ws, "open");
        const rpc = new WsRpc(ws);
        await helloAs(
          rpc,
          daemon.tokens.mint(allowed ? ["settings.manage"] : ["index.read"], "storage-test").token,
          kind,
        );
        return rpc;
      }
      const window = await client("renderer");
      const fast = StorageCapacityResult.parse(await window.call("storage.capacity", {}));
      expect(fast.volumes[0]?.holds).toBe("profile");
      expect(Object.keys(fast).sort()).toEqual(["cache", "measuredAt", "volumes"]);
      expect((await window.callErr("storage.capacity", { path: dataDir })).data?.kind).toBe(
        "PRECONDITION_FAILED",
      );
      const report = StorageUsageResult.parse(await window.call("storage.usage", {}));
      expect(report.profile?.partial).toBe(false);
      expect(JSON.stringify(report)).not.toContain(dataDir);
      expect((await window.callErr("storage.usage", { path: dataDir })).data?.kind).toBe(
        "PRECONDITION_FAILED",
      );
      // the two doors share one store: the fast check now knows what the reading found
      expect(fast.cache).toBeNull();
      const next = StorageCapacityResult.parse(await window.call("storage.capacity", {}));
      expect(next.cache?.measuredAt).toBe(report.measuredAt);
      // one part's detail, at the door: the profile's, the vault's, and nothing else
      for (const part of ["prefs", "vault"] as const) {
        const detail = StorageDetailResult.parse(await window.call("storage.detail", { part }));
        expect(detail.part).toBe(part);
        expect(JSON.stringify(detail)).not.toContain(dataDir);
      }
      for (const params of [{}, { part: "cache" }, { part: "prefs", path: dataDir }])
        expect((await window.callErr("storage.detail", params)).data?.kind).toBe(
          "PRECONDITION_FAILED",
        );
      // the cache's clear, at the door: every kind is asked of its owner in the order asked; a finished capture
      // goes, and what left the drive is said. Nothing here is in use, so nothing stays.
      const capture = join(
        dataDir,
        ...LAYOUT.VITALS_CAPTURES_DIR,
        "trace-20260101T000000000Z.pftrace",
      );
      mkdirSync(dirname(capture), { recursive: true });
      writeFileSync(capture, Buffer.alloc(8192, 1));
      const held = lstatSync(capture).blocks * 512;
      const cleared = StorageCacheClearResult.parse(
        await window.call("storage.cache.clear", {
          kinds: ["previews", "captured-pages", "temporary", "diagnostics"],
        }),
      );
      expect(cleared.cleared).toEqual([
        { kind: "previews", state: "cleared", freed: 0 },
        { kind: "captured-pages", state: "cleared", freed: 0 },
        { kind: "temporary", state: "cleared", freed: 0 },
        { kind: "diagnostics", state: "cleared", freed: held },
      ]);
      expect(existsSync(capture)).toBe(false);
      // the shell's crash reports are the same tile's and not this door's to clear: while any is there, logs and
      // reports are said `partly`, never `cleared`
      const crashed = join(dataDir, ...LAYOUT.CRASH_DIR, "completed", "report.dmp");
      mkdirSync(dirname(crashed), { recursive: true });
      writeFileSync(crashed, Buffer.alloc(4096, 1));
      expect(
        StorageCacheClearResult.parse(
          await window.call("storage.cache.clear", { kinds: ["diagnostics"] }),
        ).cleared,
      ).toEqual([{ kind: "diagnostics", state: "partly", freed: 0 }]);
      expect(existsSync(crashed)).toBe(true);
      // what the cache held is not said again until the next complete reading
      expect(
        StorageCapacityResult.parse(await window.call("storage.capacity", {})).cache,
      ).toBeNull();
      for (const params of [
        {},
        { kinds: [] },
        { kinds: ["browser-caches"] },
        { kinds: ["diagnostics"], path: dataDir },
      ])
        expect((await window.callErr("storage.cache.clear", params)).data?.kind).toBe(
          "PRECONDITION_FAILED",
        );
      for (const who of [await client("plugin-worker"), await client("renderer", false)]) {
        expect(
          (await who.callErr("storage.cache.clear", { kinds: ["diagnostics"] })).data?.kind,
        ).toBe("FORBIDDEN_SCOPE");
        expect((await who.callErr("storage.capacity", {})).data?.kind).toBe("FORBIDDEN_SCOPE");
        expect((await who.callErr("storage.usage", {})).data?.kind).toBe("FORBIDDEN_SCOPE");
        expect((await who.callErr("storage.detail", { part: "prefs" })).data?.kind).toBe(
          "FORBIDDEN_SCOPE",
        );
      }
    } finally {
      for (const ws of sockets) ws.close();
      await daemon.stop();
    }
  } finally {
    await mock.stop();
  }
}, 60_000);
