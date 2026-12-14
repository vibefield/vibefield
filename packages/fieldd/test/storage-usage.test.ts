import { once } from "node:events";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LAYOUT,
  METHODS,
  PEER_FIELDD_SCOPES,
  SOCKETS,
  StorageCapacityResult,
  StorageUsageResult,
  TAILNET_SCOPES,
} from "@vibefield/contracts";
import { afterEach, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { bootstrap } from "../src/index";
import { storageCapacity, storageUsage } from "../src/storage-usage";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { Vault } from "../src/vault/storage";
import { nativeEndpoint } from "./native-harness";
import { helloAs, WsRpc } from "./ws-rpc";

const roots: string[] = [];
function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vf-storage-settings-")));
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

it("tracks comparable totals per device and suppresses growth after a lost attachment", async () => {
  const { profile } = fixture();
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const device = String(lstatSync(profile, { bigint: true }).dev);
  let volume = "other-drive";
  let amount = 512;
  let offline = false;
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
        },
        datasets: [
          { kind: "private-kind", id: "private-id", logical: amount, allocated: amount },
          { kind: "publications", id: "more-private", logical: 64, allocated: 64 },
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
  expect(missing.volumes).toEqual([{ holds: "profile", capacity: null }]);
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
      expect(Object.keys(fast).sort()).toEqual(["measuredAt", "volumes"]);
      expect((await window.callErr("storage.capacity", { path: dataDir })).data?.kind).toBe(
        "PRECONDITION_FAILED",
      );
      const report = StorageUsageResult.parse(await window.call("storage.usage", {}));
      expect(report.profile?.partial).toBe(false);
      expect(JSON.stringify(report)).not.toContain(dataDir);
      expect((await window.callErr("storage.usage", { path: dataDir })).data?.kind).toBe(
        "PRECONDITION_FAILED",
      );
      for (const who of [await client("plugin-worker"), await client("renderer", false)]) {
        expect((await who.callErr("storage.capacity", {})).data?.kind).toBe("FORBIDDEN_SCOPE");
        expect((await who.callErr("storage.usage", {})).data?.kind).toBe("FORBIDDEN_SCOPE");
      }
    } finally {
      for (const ws of sockets) ws.close();
      await daemon.stop();
    }
  } finally {
    await mock.stop();
  }
}, 60_000);
