import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { profileHomes } from "../src/store-homes";
import { attachStorage, initializeStorage, watchAttachment } from "../src/vault/adapters";
import { LOCAL_KINDS } from "../src/vault/homes";
import { verifyOwners } from "../src/vault/owners";
import { inside, Vault } from "../src/vault/storage";

// Boards, sparks, flow runs and plugin data live in the vault (2026-12-16). What every one of those stores relies on:
// its folders are there before it runs, a drive that went away is never taken for an empty store, and no path of an
// unplugged vault is ever built again on the startup disk.

const made: string[] = [];
const open: Vault[] = [];
afterEach(() => {
  for (const vault of open.splice(0)) {
    try {
      vault.close();
    } catch {
      // a row that took the vault away has nothing left to close
    }
  }
  for (const home of made.splice(0)) rmSync(home, { recursive: true, force: true });
});
function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-homes-")));
  made.push(home);
  const profile = join(home, "profile");
  mkdirSync(profile);
  return { home, profile, root: join(home, "vault") };
}
function attach(profile: string) {
  const attachment = attachStorage(profile)!;
  open.push(attachment.vault);
  return attachment;
}

it("gives every store a home inside the vault, made before the store runs", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, root);
  const { vault, storage } = attach(profile);
  expect(vault.catalog().datasets.map((d) => d.kind)).toEqual([...LOCAL_KINDS]);
  const { boards, sparks, flows, plugins } = storage;
  for (const folder of [
    boards.docs,
    boards.library,
    boards.pictures,
    boards.arriving,
    sparks.records,
    sparks.files,
    sparks.cleared,
    flows.runs,
    flows.records,
  ]) {
    expect(inside(root, folder)).toBe(true);
    expect(readdirSync(folder)).toEqual([]);
  }
  expect(existsSync(boards.catalog)).toBe(false);
  plugins.mkdir(plugins.of("example.clock"));
  expect(readdirSync(plugins.of("example.clock"))).toEqual([]);
  // the profile holds the binding and nothing of the stores
  expect(readdirSync(profile).filter((name) => !name.startsWith("storage-"))).toEqual([]);
});

it("makes an empty dataset at the next attachment for a vault bound before its kind existed", async () => {
  const { profile, root } = fixture();
  await Vault.create(
    profile,
    root,
    [
      { kind: "history", subject: "local" },
      { kind: "publications", subject: "local" },
    ],
    async ([history, publications]) => {
      for (const path of [
        join(history!.work, "export"),
        join(history!.work, "history"),
        join(history!.derived, "captured"),
        join(publications!.data, "releases"),
      ])
        mkdirSync(path, { mode: 0o700 });
    },
  );
  const first = attach(profile);
  expect(first.vault.catalog().datasets.map((d) => d.kind)).toEqual([...LOCAL_KINDS]);
  writeFileSync(join(first.storage.boards.docs, "kept"), "1");
  const catalog = first.vault.catalog();
  first.vault.close();
  const again = attach(profile);
  expect(again.vault.catalog()).toEqual(catalog);
  expect(readdirSync(again.storage.boards.docs)).toEqual(["kept"]);
});

it("never builds an unplugged vault's path again, and says the drive is gone", async () => {
  const { home, profile, root } = fixture();
  await initializeStorage(profile, root);
  const { storage } = attach(profile);
  const board = join(storage.boards.docs, "board");
  renameSync(root, join(home, "unplugged"));
  expect(() => storage.boards.mkdir(board)).toThrow();
  expect(() => storage.sparks.check()).toThrow();
  expect(existsSync(root)).toBe(false);
  // the same drive back at the same path does not revive this attachment
  renameSync(join(home, "unplugged"), root);
  expect(() => storage.boards.mkdir(board)).toThrow();
  expect(existsSync(board)).toBe(false);
});

it("makes one level at a time, and accepts a folder it already has", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, root);
  const { storage } = attach(profile);
  const board = join(storage.boards.docs, "board");
  expect(() => storage.boards.mkdir(join(board, "revisions"))).toThrow();
  storage.boards.mkdir(board);
  storage.boards.mkdir(board);
  storage.boards.mkdir(join(board, "revisions"));
  expect(readdirSync(board)).toEqual(["revisions"]);
  writeFileSync(join(storage.boards.docs, "file"), "");
  expect(() => storage.boards.mkdir(join(storage.boards.docs, "file"))).toThrow();
});

it("ends the attachment when an owner's folder goes missing while fieldd is idle", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, root);
  const attachment = attach(profile);
  const lost = new Promise<void>((resolve) => {
    watchAttachment(attachment, resolve);
  });
  rmSync(attachment.storage.sparks.records, { recursive: true });
  await lost;
  expect(() => attachment.vault.check()).toThrow();
});

it("refuses a large write the drive has no room for, and leaves a small one alone", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, root);
  const { storage } = attach(profile);
  expect(() => storage.boards.room(Number.MAX_SAFE_INTEGER)).toThrowError(
    expect.objectContaining({ code: "VAULT_SPACE" }),
  );
  storage.boards.room(1024);
});

it("asks every owner before a vault is moved or backed up", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, root);
  const { vault, storage } = attach(profile);
  const catalog = vault.catalog();
  const before = await verifyOwners(profile, root, catalog, {});
  expect((await verifyOwners(profile, root, catalog, {})).digest).toBe(before.digest);
  for (const path of [
    join(storage.boards.docs, "unknown"),
    join(storage.boards.pictures, "unknown"),
    join(storage.sparks.records, "unknown"),
    join(storage.flows.runs, "unknown"),
    storage.plugins.of("unknown"),
  ]) {
    writeFileSync(path, "x");
    await expect(verifyOwners(profile, root, catalog, {})).rejects.toThrow();
    rmSync(path);
  }
  await expect(
    verifyOwners(
      profile,
      root,
      { ...catalog, datasets: catalog.datasets.filter((d) => d.kind !== "boards") },
      {},
    ),
  ).rejects.toThrow("Incomplete owner catalog");
});

it("keeps today's places in the profile for a fieldd with no vault", () => {
  const { profile } = fixture();
  const { boards, sparks, flows, plugins } = profileHomes(profile);
  expect(boards.docs).toBe(join(profile, "docs"));
  expect(boards.catalog).toBe(join(profile, "registries", "field.docs.v1.json"));
  expect(boards.library).toBe(join(profile, "docs", ".library"));
  expect(sparks.records).toBe(join(profile, "fieldd", "sparks"));
  expect(sparks.files).toBe(join(profile, "fieldd", "spark-files"));
  expect(flows.runs).toBe(join(profile, "fieldd", "flows", "runs"));
  expect(plugins.of("example.clock")).toBe(join(profile, "plugins", "example.clock", "data"));
  expect(readdirSync(profile)).toEqual([]);
  boards.mkdir(join(boards.docs, "board"));
  expect(existsSync(join(boards.docs, "board"))).toBe(true);
});
