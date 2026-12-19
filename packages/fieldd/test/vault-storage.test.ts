import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MADE_APP_VIEW } from "@vibefield/contracts";
import { localCaptureReference } from "@vibefield/users";
import { afterEach, expect, it } from "vitest";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { safetyFloor } from "../src/vault/capacity";
import { checkSubmission, review } from "../src/vault/review";
import { measureTree, Vault } from "../src/vault/storage";

const fixtures: string[] = [];
function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-storage-")));
  fixtures.push(home);
  const profile = join(home, "profile");
  const root = join(home, "vault");
  mkdirSync(profile);
  return { profile, root, home };
}
afterEach(() => {
  for (const home of fixtures.splice(0)) rmSync(home, { recursive: true, force: true });
});
const datasets = [
  { kind: "test", subject: "first" },
  { kind: "test", subject: "second" },
];

it("keeps independent instances, reserves across datasets, fences old handles and persists account identity", async () => {
  const { root, profile } = fixture();
  expect(Vault.attach(profile)).toBeUndefined();
  await Vault.create(profile, root, datasets, async () => {});
  const first = Vault.attach(profile)!;
  expect(() => Vault.attach(profile)).toThrow();
  const a = first.dataset("test", "first");
  const b = first.dataset("test", "second");
  expect(a.data).not.toEqual(b.data);
  const c = first.dataset("records", "private-account", true);
  expect(c.data).not.toContain("private-account");
  const release = first.reserve(12345);
  expect(first.space().reserved).toBe(12345);
  expect(() => first.reserve(Number.MAX_SAFE_INTEGER)).toThrow();
  expect(() => first.close()).toThrow();
  release();
  release();
  expect(first.space().reserved).toBe(0);
  expect((await first.inventory()).datasets).toHaveLength(3);
  first.close();
  expect(a.check).toThrow();
  const again = Vault.attach(profile)!;
  expect(again.dataset("records", "private-account").id).toBe(c.id);
  again.close();
});

it("does not provision on read, including a lost volume or deleted dataset", async () => {
  const { root, profile } = fixture();
  await Vault.create(profile, root, datasets, async () => {});
  const held = Vault.attach(profile)!;
  const data = held.dataset("test", "first").data;
  held.close();
  renameSync(root, root + ".offline");
  expect(() => Vault.attach(profile)).toThrow();
  expect(existsSync(root)).toBe(false);
  mkdirSync(root);
  expect(() => Vault.attach(profile)).toThrow();
  rmSync(root, { recursive: true });
  renameSync(root + ".offline", root);
  rmSync(data, { recursive: true });
  expect(() => Vault.attach(profile)).toThrow();
  expect(existsSync(data)).toBe(false);
});

it("leaves failed initialization unbound and refuses overlapping paths", async () => {
  const { root, profile } = fixture();
  await expect(
    Vault.create(profile, join(profile, "nested"), datasets, async () => {}),
  ).rejects.toThrow();
  await expect(
    Vault.create(profile, root, datasets, async () => {
      throw new Error("preparation");
    }),
  ).rejects.toThrow("preparation");
  expect(Vault.attach(profile)).toBeUndefined();
  await expect(Vault.create(profile, root, datasets, async () => {})).rejects.toThrow();
});

it("counts physical hardlinks once and never traverses a directory link", async () => {
  const { root, profile } = fixture();
  mkdirSync(root);
  writeFileSync(join(root, "a"), Buffer.alloc(1048576, 9));
  const before = await measureTree(root);
  linkSync(join(root, "a"), join(root, "b"));
  const after = await measureTree(root);
  expect(after.logical).toBe(2097152);
  expect(after.unique).toBe(1048576);
  if (process.platform === "win32") expect(after.allocated).toBeNull();
  else expect(after.allocated).toBeLessThan(before.allocated! + 65536);
  symlinkSync(profile, join(root, "escape"), "junction");
  await expect(measureTree(root)).rejects.toThrow();
});

it("measures each dataset by area with its data first, and the areas add up to the whole", async () => {
  const { root, profile } = fixture();
  await Vault.create(profile, root, datasets, async () => {});
  const vault = Vault.attach(profile)!;
  try {
    const first = vault.dataset("test", "first");
    const second = vault.dataset("test", "second");
    writeFileSync(join(first.data, "kept"), Buffer.alloc(8192, 1));
    mkdirSync(join(first.work, "export"));
    // a working name for a file the data holds, in each dataset: charged to the data, whichever is walked first
    linkSync(join(first.data, "kept"), join(first.work, "export", "linked"));
    linkSync(join(first.data, "kept"), join(second.work, "linked"));
    writeFileSync(join(first.work, "export", "own"), Buffer.alloc(4096, 2));
    writeFileSync(join(first.work, "loose"), Buffer.alloc(4096, 3));
    mkdirSync(join(first.derived, "captured"));
    writeFileSync(join(first.derived, "captured", "view"), Buffer.alloc(4096, 4));
    const { datasets: rows } = await vault.inventory();
    const [a, b] = rows;
    expect(a!.areas.data.logical).toBe(8192);
    expect(a!.areas.work.logical).toBe(8192 + 4096 + 4096);
    expect(Object.keys(a!.areas.work.within).sort()).toEqual(["export", "loose"]);
    expect(a!.areas.work.within["export"]!.logical).toBe(8192 + 4096);
    expect(a!.areas.work.within["loose"]!.logical).toBe(4096);
    expect(a!.areas.derived.within["captured"]!.logical).toBe(4096);
    expect(b!.areas.work.within["linked"]!.logical).toBe(8192);
    // by length, with a hard link counted once, on every platform: the linked names hold nothing of their own
    expect(a!.areas.data.unique).toBe(8192);
    expect(a!.areas.work.within["export"]!.unique).toBe(4096);
    expect(a!.areas.work.within["loose"]!.unique).toBe(4096);
    expect(b!.areas.work.within["linked"]!.unique).toBe(0);
    if (process.platform !== "win32") {
      const kept = lstatSync(join(first.data, "kept")).blocks * 512;
      const own = lstatSync(join(first.work, "export", "own")).blocks * 512;
      expect(a!.areas.data.allocated).toBeGreaterThanOrEqual(kept);
      // the linked names take no space of their own
      expect(a!.areas.work.within["export"]!.allocated).toBeLessThan(own + kept);
      expect(b!.areas.work.within["linked"]!.allocated).toBe(0);
    }
    // the whole is what one walk of the dataset's folder finds
    for (const [row, paths] of [
      [a!, first],
      [b!, second],
    ] as const) {
      const whole = await measureTree(join(paths.data, ".."));
      expect(row.logical).toBe(whole.logical);
    }
    const all = await measureTree(root);
    const datasetsOnly = await measureTree(join(root, "datasets"));
    expect(rows.reduce((sum, row) => sum + (row.allocated ?? 0), 0)).toBeLessThanOrEqual(
      all.allocated ?? Number.MAX_SAFE_INTEGER,
    );
    if (datasetsOnly.allocated !== null)
      expect(rows.reduce((sum, row) => sum + row.allocated!, 0)).toBeLessThanOrEqual(
        datasetsOnly.allocated,
      );
  } finally {
    vault.close();
  }
});

it("changes the binding only after a verified offline move and preserves hardlinks", async () => {
  const { home, profile, root } = fixture();
  await Vault.create(profile, root, datasets, async () => {});
  const vault = Vault.attach(profile)!;
  const current = vault.dataset("test", "first");
  writeFileSync(join(current.data, "body"), "hello");
  linkSync(join(current.data, "body"), join(current.data, "alias"));
  const destination = join(home, "moved");
  expect(await vault.planMove(destination)).toMatchObject({ sameVolume: true, enoughSpace: true });
  await expect(vault.planMove(join(root, "nested"))).rejects.toThrow();
  const done = vault.reserve(1);
  await expect(vault.moveOffline(destination)).rejects.toThrow();
  done();
  await vault.moveOffline(destination);
  expect(current.check).toThrow();
  expect(existsSync(join(current.data, "body"))).toBe(true);
  const reopened = Vault.attach(profile)!;
  expect(reopened.root).toBe(destination);
  const copy = reopened.dataset("test", "first");
  const { statSync } = await import("node:fs");
  expect(statSync(join(copy.data, "body")).nlink).toBe(2);
  expect(readFileSync(join(copy.data, "alias"), "utf8")).toBe("hello");
  reopened.close();
});

it("keeps a previous vault usable when relocation encounters an unsupported entry", async () => {
  const { home, profile, root } = fixture();
  await Vault.create(profile, root, datasets, async () => {});
  const old = Vault.attach(profile)!;
  symlinkSync(profile, join(old.dataset("test", "first").data, "link"), "junction");
  await expect(old.moveOffline(join(home, "failed"))).rejects.toThrow();
  old.close();
  const current = Vault.attach(profile)!;
  expect(current.root).toBe(root);
  current.close();
});

it("separates Loro records by account, reopens after a move and keeps the control profile small", async () => {
  const { AppDataStore } = await import("../src/app-data-store");
  const { initializeStorage, storageFor } = await import("../src/vault/adapters");
  const { home, root, profile } = fixture();
  await initializeStorage(profile, root);
  const current = Vault.attach(profile)!;
  const config = storageFor(current);
  const store = new AppDataStore({
    dataDir: profile,
    storage: config.appData,
    register: () => () => {},
  });
  const account = "login:alice@example.net";
  await store.mount(account);
  const app = await store.open("trip");
  await app.add(
    "trips",
    "01JDQ8W3Z5K9V2M4N6P8R0T2X4",
    { city: "Osaka" },
    "alice",
    "2026-12-03T23:40:11.204Z",
  );
  await store.mount("login:bob@example.net");
  expect(store.find("trip")).toBeUndefined();
  expect(existsSync(join(profile, "docs", ".app-data"))).toBe(false);
  await store.dispose();
  expect((await current.inventory()).datasets.filter((d) => d.kind === "app-data")).toHaveLength(2);
  expect(current.space().reserved).toBe(0);
  await current.moveOffline(join(home, "another"));
  const after = Vault.attach(profile)!;
  const restored = new AppDataStore({
    dataDir: profile,
    storage: storageFor(after).appData,
    register: () => () => {},
  });
  await restored.mount(account);
  expect(restored.find("trip")?.list("trips")[0]?.fields).toEqual({ city: "Osaka" });
  await restored.dispose();
  after.close();
}, 120000);

it("releases the writer fence when a required owner directory is missing before boot", async () => {
  const { attachStorage, initializeStorage } = await import("../src/vault/adapters");
  const { profile, root } = fixture();
  expect(attachStorage(profile)).toBeUndefined();
  await initializeStorage(profile, root);
  const first = attachStorage(profile)!;
  const scratch = first.storage.history.scratchRoot;
  first.vault.close();
  renameSync(scratch, scratch + ".missing");
  expect(() => attachStorage(profile)).toThrow();
  expect(existsSync(scratch)).toBe(false);
  renameSync(scratch + ".missing", scratch);
  attachStorage(profile)!.vault.close();
});

it.runIf(process.platform === "win32")(
  "refuses to attach a shared vault before taking its writer lock",
  async () => {
    const { profile, root } = fixture();
    await Vault.create(profile, root, datasets, async () => {});
    const exe = join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "icacls.exe");
    execFileSync(exe, [root, "/grant", "*S-1-1-0:(R)", "/L", "/Q"], { windowsHide: true });
    expect(() => Vault.attach(profile)).toThrow(/single explicit owner grant/);
    expect(existsSync(join(root, "LOCK"))).toBe(false);
  },
);

it.each(["storage-vault.v1.json", "storage-vault.required.json"])(
  "fences stale handles and preserves a replacement %s during lazy provisioning",
  async (name) => {
    const { root, profile } = fixture();
    await Vault.create(profile, root, datasets, async () => {});
    const vault = Vault.attach(profile)!;
    const first = vault.dataset("test", "first");
    const path = join(profile, name);
    const before = readdirSync(join(root, "datasets"));
    renameSync(path, path + ".old");
    writeFileSync(path, "replacement");
    expect(first.check).toThrow(/binding changed/);
    expect(() => vault.dataset("test", "third", true)).toThrow(/binding changed/);
    await expect(vault.observeVolume()).rejects.toThrow(/binding changed/);
    expect(readdirSync(join(root, "datasets"))).toEqual(before);
    expect(readFileSync(path, "utf8")).toBe("replacement");
    vault.close();
    expect(existsSync(join(root, "LOCK"))).toBe(false);
  },
);

it.each(["data", "work", "derived"] as const)(
  "rejects swapped %s directories in the current and next attachment",
  async (part) => {
    const { profile, root, home } = fixture();
    await Vault.create(profile, root, datasets, async () => {});
    const vault = Vault.attach(profile)!;
    const first = vault.dataset("test", "first");
    const second = vault.dataset("test", "second");
    const temp = join(home, "temp");
    renameSync(first[part], temp);
    renameSync(second[part], first[part]);
    renameSync(temp, second[part]);
    expect(first.check).toThrow(/directory was replaced/);
    expect(() => vault.dataset("test", "second")).toThrow(/directory was replaced/);
    await expect(vault.moveOffline(join(home, "other"))).rejects.toThrow(/directory was replaced/);
    vault.close();
    expect(() => Vault.attach(profile)).toThrow(/directory was replaced/);
    expect(existsSync(join(root, "LOCK"))).toBe(false);
  },
);

it("keeps older v1 bindings readable and fences a directory replaced after attach", async () => {
  const { profile, root, home } = fixture();
  await Vault.create(profile, root, datasets, async () => {});
  const file = join(profile, "storage-vault.v1.json");
  const old = JSON.parse(readFileSync(file, "utf8"));
  // Model the original v1 files, before profile keys and volume bindings.
  rmSync(join(profile, "storage-vault.authority.json"));
  writeFileSync(
    join(profile, "storage-vault.required.json"),
    JSON.stringify({ version: 1, id: old.id }),
  );
  writeFileSync(join(root, "vault.json"), JSON.stringify({ version: 1, id: old.id }));
  for (const field of ["profileId", "volumeId", "instanceId", "bindingRevision", "directories"])
    delete old[field];
  writeFileSync(file, JSON.stringify(old));
  const vault = Vault.attach(profile)!;
  const d = vault.dataset("test", "first");
  renameSync(d.data, join(home, "other"));
  mkdirSync(d.data);
  expect(d.check).toThrow(/directory was replaced/);
  expect(() => vault.dataset("test", "first")).toThrow(/directory was replaced/);
  vault.close();
});

it.skipIf(process.platform === "win32")("refuses a root that is no longer private", async () => {
  const { profile, root } = fixture();
  await Vault.create(profile, root, datasets, async () => {});
  chmodSync(root, 0o755);
  expect(() => Vault.attach(profile)).toThrow(/owner-only/);
  expect(existsSync(join(root, "LOCK"))).toBe(false);
});

it("pauses work before walking the source and rejects destination substitution", async () => {
  const { profile, root, home } = fixture();
  await Vault.create(profile, root, datasets, async () => {});
  const vault = Vault.attach(profile)!;
  const d = vault.dataset("test", "first");
  const pending = vault.moveOffline(join(home, "other"), async (next) => {
    const data = join(next, "datasets", d.id, "data");
    renameSync(data, join(home, "removed"));
    mkdirSync(data);
    const proof = { digest: "", bytes: 0, inode: "" };
    return { original: proof, replacement: proof };
  });
  expect(d.check).toThrow(/move in progress/);
  expect(() => vault.dataset("test", "new", true)).toThrow(/move in progress/);
  expect(() => vault.reserve(1)).toThrow(/move in progress/);
  expect(() => vault.close()).toThrow(/move in progress/);
  await expect(pending).rejects.toThrow(/directory was replaced/);
  d.check();
  vault.close();
  const reopened = Vault.attach(profile)!;
  expect(reopened.root).toBe(root);
  reopened.close();
});

it("gives Electron the same local capture identity only while the vault is attached", async () => {
  const { root, profile } = fixture();
  await initializeStorage(profile, root);
  const vault = Vault.attach(profile)!;
  const appId = "a".repeat(64);
  const digest = "b".repeat(64);
  try {
    const history = storageFor(vault).history;
    const location = join(history.roots.servedRoot, appId, digest);
    mkdirSync(location, { recursive: true });
    writeFileSync(join(location, MADE_APP_VIEW.LOCAL_FILE), "<p>local</p>");
    const ref = await localCaptureReference(profile, appId, digest);
    expect(ref).toMatchObject({ root: history.roots.servedRoot, pid: process.pid });
    expect(ref.proof).toMatch(/^[0-9a-f]{64}$/);
    expect(await localCaptureReference(profile, appId, digest)).toEqual(ref);
  } finally {
    vault.close();
  }
  await expect(localCaptureReference(profile, appId, digest)).rejects.toThrow();
});

it("binds publishing to the first local owner across moves without transferring a login", async () => {
  const { profile, root, home } = fixture();
  await initializeStorage(profile, root);
  const a = Vault.attach(profile)!;
  const owner = storageFor(a).publications;
  expect(owner.enrollNewPublisher(profile, "a@example.com")).toBe(true);
  expect(owner.enrollNewPublisher(profile, "b@example.com")).toBe(false);
  expect(JSON.stringify(a.catalog())).not.toContain("example.com");
  expect(readFileSync(join(profile, "storage-vault.required.json"), "utf8")).not.toContain(
    "example.com",
  );
  a.dataset("app-data", "other", true);
  await a.moveOffline(join(home, "other"));
  const b = Vault.attach(profile)!;
  try {
    const reopened = storageFor(b).publications;
    expect(reopened.isPublisher("a@example.com")).toBe(true);
    expect(reopened.isPublisher("b@example.com")).toBe(false);
  } finally {
    b.close();
  }
});

it("requires review before admitting an existing release tree to another login", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, root);
  const a = Vault.attach(profile)!;
  try {
    const owner = storageFor(a).publications;
    mkdirSync(join(owner.releases, "prior"));
    expect(owner.enrollNewPublisher(profile, "b@example.com")).toBe(false);
    expect(owner.isPublisher("b@example.com")).toBe(false);
  } finally {
    a.close();
  }
});

it("keeps a practical minimum reserve on small APFS volumes without increasing large drive caps", () => {
  expect(safetyFloor(184508416n)).toBe(16n * 1024n * 1024n);
  expect(safetyFloor(2000000001n)).toBe(40000001n);
  expect(safetyFloor(5n * 1024n ** 4n)).toBe(1024n ** 3n);
});
it("expires stale or future submissions and allows slow verification after consent", () => {
  const fresh = review("move", ["a"]);
  checkSubmission(fresh);
  const stale = "000000000001" + fresh.slice(12);
  expect(() => checkSubmission(stale)).toThrow(/preview/);
  expect(() => checkSubmission("ffffffffffff" + fresh.slice(12))).toThrow(/preview/);
  expect(() => review("move", ["b"], fresh)).toThrow(/preview/);
  expect(() => review("retire", ["a"], fresh)).toThrow(/preview/);
  expect(review("move", ["a"], fresh)).toBe(fresh);
});
