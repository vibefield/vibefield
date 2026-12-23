import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterEach, expect, inject, it, vi } from "vitest";
import { profileHomes } from "../src/store-homes";
import { attachStorage, initializeStorage, watchAttachment } from "../src/vault/adapters";
import { requiredName } from "../src/vault/authority";
import { LOCAL_KINDS } from "../src/vault/homes";
import * as metadata from "../src/vault/metadata";
import { verifyOwners } from "../src/vault/owners";
import { inside, Vault } from "../src/vault/storage";
import { EARLIER_ACCOUNT, earlierVault } from "./vault-entry-world";
import { unplug } from "./vault-trial";

// Boards, sparks, flow runs and plugin data live in the vault (2026-12-16). What every one of those stores relies on:
// its folders are there before it runs, a drive that went away is never taken for an empty store, and no path of an
// unplugged vault is ever built again on the startup disk.

const made: string[] = [];
const open: Vault[] = [];
afterEach(() => {
  vi.restoreAllMocks();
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

/** Every store has its home, and what the earlier build kept is where it was. */
function gainedAndKept(attachment: ReturnType<typeof attach>) {
  const { vault, storage } = attachment;
  expect(new Set(vault.catalog().datasets.map((d) => d.kind))).toEqual(
    new Set([...LOCAL_KINDS, "app-data"]),
  );
  storage.checkOwners();
  writeFileSync(join(storage.boards.docs, "new"), "1");
  expect(readFileSync(join(vault.dataset("history", "local").data, "kept"), "utf8")).toBe(
    "history",
  );
  expect(readFileSync(join(vault.dataset("app-data", EARLIER_ACCOUNT).data, "kept"), "utf8")).toBe(
    "records",
  );
}

it("makes an empty dataset at the next attachment for a vault bound before its kind existed", async () => {
  const { profile, root } = fixture();
  await earlierVault(profile, root);
  const first = attach(profile);
  gainedAndKept(first);
  const catalog = first.vault.catalog();
  first.vault.close();
  const again = attach(profile);
  expect(again.vault.catalog()).toEqual(catalog);
  expect(readdirSync(again.storage.boards.docs)).toEqual(["new"]);
});

it("gives an earlier vault its new homes while a grant of an earlier run is still unsettled", async () => {
  const { profile, root } = fixture();
  await earlierVault(profile, root);
  // what a pulled drive leaves once every writer is known stopped: a row in the ledger, and no writer record
  const before = Vault.attach(profile)!;
  const lease = before.session("history", "local").acquire("data", "write");
  lease.reserve({ peak: 64 * 1024 * 1024, priority: "background" });
  lease.abandon();
  before.detachLost();

  const first = attach(profile);
  gainedAndKept(first);
  // the grant still stands: nothing but the empty homes was let past it
  expect(first.vault.space()).toMatchObject({
    recoveryRequired: true,
    reserved: 64 * 1024 * 1024,
  });
  expect(() => first.vault.reserve(1)).toThrow(/reconciliation/);
  expect(() => first.vault.dataset("app-data", "another", true)).toThrow(/reconciliation/);
  first.vault.close();
  const again = attach(profile);
  expect(readdirSync(again.storage.boards.docs)).toEqual(["new"]);
  expect(await again.vault.reconcileCapacity()).toMatchObject({ reconciled: 1 });
});

it.each([
  ["nothing made", () => {}],
  ["its folder made", (dir: string) => mkdirSync(dir, { mode: 0o700 })],
  [
    "a file browser's litter in what was made",
    (dir: string) => {
      for (const path of [dir, join(dir, "data")]) {
        mkdirSync(path, { mode: 0o700 });
        writeFileSync(join(path, ".DS_Store"), "litter");
      }
    },
  ],
  [
    "a descriptor cut short",
    (dir: string) => {
      for (const path of [dir, ...["data", "derived", "work"].map((area) => join(dir, area))])
        mkdirSync(path, { mode: 0o700 });
      writeFileSync(join(dir, "descriptor.json"), '{"kind":"app-', { mode: 0o600 });
    },
  ],
] as const)(
  "finishes an account's half-made dataset before it makes its own (%s)",
  async (_, left) => {
    const { profile, root } = fixture();
    await earlierVault(profile, root);
    const before = Vault.attach(profile)!;
    // the run ends between the signed intent and the catalog's commit
    const mkdir = vi.spyOn(metadata, "syncParent").mockImplementation((path) => {
      if (path.endsWith("descriptor.json")) throw new Error("killed");
    });
    expect(() => before.dataset("app-data", "login:second@example.invalid", true)).toThrow(
      "killed",
    );
    mkdir.mockRestore();
    before.close();
    const { creating } = metadata.read(join(profile, requiredName));
    const dir = join(root, "datasets", creating.id);
    rmSync(dir, { recursive: true });
    left(dir);

    const first = attach(profile);
    gainedAndKept(first);
    // the very dataset that was begun, and asking for the account finds it
    expect(first.vault.catalog().datasets).toContainEqual(creating);
    expect(first.vault.dataset("app-data", "login:second@example.invalid").id).toBe(creating.id);
    expect(metadata.read(join(profile, requiredName))).not.toHaveProperty("creating");
    first.vault.close();
    attach(profile);
  },
);

it("refuses a half-made dataset that holds anything, and changes nothing", async () => {
  const { profile, root } = fixture();
  await earlierVault(profile, root);
  const before = Vault.attach(profile)!;
  const sync = vi.spyOn(metadata, "syncParent").mockImplementation((path) => {
    if (path.endsWith("descriptor.json")) throw new Error("killed");
  });
  expect(() => before.dataset("app-data", "login:second@example.invalid", true)).toThrow("killed");
  sync.mockRestore();
  before.close();
  const { creating } = metadata.read(join(profile, requiredName));
  const file = join(root, "datasets", creating.id, "data", "somebody's");
  writeFileSync(file, "x");
  expect(() => attachStorage(profile)).toThrow(/Unexpected data/);
  expect(readFileSync(file, "utf8")).toBe("x");
  expect(existsSync(join(root, "LOCK"))).toBe(false);
});

it("never builds an unplugged vault's path again, and says the drive is gone", async () => {
  const { home, profile, root } = fixture();
  await initializeStorage(profile, root);
  const { vault, storage } = attach(profile);
  const board = join(storage.boards.docs, "board");
  unplug(vault, root, join(home, "unplugged"));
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

/** Each look at the vault's own header fails once for `code`, as an open does in a process that has too many. */
const failsWith = (code: string) =>
  vi.spyOn(metadata, "read").mockImplementationOnce(() => {
    throw Object.assign(new Error(`${code}: open`), { code });
  });

it.each(["EMFILE", "ENFILE", "EAGAIN", "EINTR", "ENOMEM"])(
  "refuses one call, not the vault, when this process is short of something (%s)",
  async (code) => {
    const { profile, root } = fixture();
    await initializeStorage(profile, root);
    const { vault, storage } = attach(profile);
    failsWith(code);
    expect(() => storage.boards.check()).toThrow(code);
    storage.boards.check();
    failsWith(code);
    await expect(vault.observeVolume()).rejects.toThrow(code);
    await vault.observeVolume();
  },
);

it.skipIf(process.platform === "win32")(
  "is still attached after a moment in which the process could open no file at all",
  async () => {
    const { home, profile, root } = fixture();
    await initializeStorage(profile, root);
    const src = fileURLToPath(new URL("../src/vault", import.meta.url));
    const child = join(home, "child.cjs");
    await build({
      stdin: {
        resolveDir: src,
        contents: `
          import { closeSync, openSync } from "node:fs";
          import { attachStorage } from "./adapters";
          import { loadNativeStorage } from "./native";
          const [addon, profile] = process.argv.slice(2);
          loadNativeStorage(addon);
          const { vault, storage } = attachStorage(profile);
          const held = [];
          let refused = null;
          for (;;) {
            try { held.push(openSync("/dev/null")); } catch { break; }
          }
          // every number of files the check itself can get before it runs out
          for (let spare = 0; spare < 4; spare++) {
            try { storage.boards.check(); } catch (error) { refused ??= error.code; }
            closeSync(held.pop());
          }
          for (const file of held) closeSync(file);
          storage.boards.check();
          vault.close();
          console.log(JSON.stringify({ refused }));
        `,
      },
      outfile: child,
      bundle: true,
      platform: "node",
      format: "cjs",
      define: { "import.meta.url": "undefined" },
      logLevel: "silent",
    });
    // Nx sets FORCE_COLOR; beside a NO_COLOR of the caller's, Node says so on stderr before the child has run
    const env = { ...process.env };
    delete env["FORCE_COLOR"];
    const run = spawnSync(
      "/bin/sh",
      [
        "-c",
        'ulimit -n 96 && exec "$0" "$@"',
        process.execPath,
        child,
        inject("nativeStoragePath"),
        profile,
      ],
      { encoding: "utf8", timeout: 30_000, env },
    );
    expect(run.stderr).toBe("");
    expect(JSON.parse(run.stdout)).toEqual({ refused: "EMFILE" });
  },
);

it("goes on when the idle probe itself ran short, and asks again", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, root);
  const attachment = attach(profile);
  let lost = false;
  const stop = watchAttachment(attachment, () => {
    lost = true;
  });
  const asked = failsWith("EMFILE");
  // the second turn is past the first, which failed
  await vi.waitFor(() => expect(asked.mock.calls.length).toBeGreaterThan(1), { timeout: 5_000 });
  stop();
  expect(lost).toBe(false);
  attachment.storage.sparks.check();
});

it("ends the attachment at any other error, once for good", async () => {
  const { profile, root } = fixture();
  await initializeStorage(profile, root);
  const { storage } = attach(profile);
  failsWith("EIO");
  expect(() => storage.boards.check()).toThrow("EIO");
  expect(() => storage.sparks.check()).toThrow("EIO");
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
  // what a file browser leaves behind is nothing of anybody's
  for (const folder of [
    join(storage.boards.docs, ".."),
    storage.boards.docs,
    storage.boards.library,
    storage.boards.pictures,
    storage.sparks.records,
    storage.sparks.files,
    storage.sparks.cleared,
    storage.flows.runs,
    storage.flows.records,
    join(storage.plugins.of("example.clock"), ".."),
  ])
    for (const name of [".DS_Store", "Thumbs.db", "desktop.ini"])
      writeFileSync(join(folder, name), "litter");
  expect((await verifyOwners(profile, root, catalog, {})).digest).toBe(before.digest);
  // what is not an owner's is none of its content, and each says so of its own folders
  for (const path of [
    join(storage.boards.docs, "unknown"),
    join(storage.boards.pictures, "unknown"),
    join(storage.sparks.records, "unknown"),
    join(storage.flows.runs, "unknown"),
    storage.plugins.of("unknown"),
  ])
    writeFileSync(path, "x");
  const after = await verifyOwners(profile, root, catalog, {});
  expect(after.digest).toBe(before.digest);
  const left = [...after.held.values()].flat().flatMap((held) => held.left);
  expect(left.map(({ path }) => path).sort()).toEqual([
    "docs/unknown",
    "records/unknown",
    "runs/unknown",
    "unknown",
    "unknown",
  ]);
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
