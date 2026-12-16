import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blake3 } from "@noble/hashes/blake3.js";
import { LAYOUT, PUBLISHED_APP_REGISTRY_FILE } from "@vibefield/contracts";
import { LoroDoc } from "loro-crdt";
import { afterEach, expect, it } from "vitest";
import { AppDataStore } from "../src/app-data-store";
import { RecordSigner } from "../src/signed-record";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { backup, readSnapshot } from "../src/vault/backup";
import { assertNoDaemons, enterDaemon } from "../src/vault/maintenance";
import { marksDigest } from "../src/vault/marks";
import { sha256 } from "../src/vault/migration-io";
import { moveVerified, verifyOwners } from "../src/vault/owners";
import { RecoveryApps } from "../src/vault/recovery-apps";
import { reviewRecovery } from "../src/vault/recovery-review";
import { retirement } from "../src/vault/retirement";
import { createRecoveryKey, recoveryKey, seal } from "../src/vault/seal";
import { snapshot, validateSnapshot } from "../src/vault/snapshot";
import { Vault } from "../src/vault/storage";

const homes: string[] = [];
const held: Vault[] = [];
afterEach(() => {
  for (const vault of held.splice(0)) vault.close();
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-recovery-")));
  homes.push(home);
  const profile = join(home, "user"),
    root = join(home, "vault"),
    key = join(home, "user.key");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  const vault = Vault.attach(profile)!;
  held.push(vault);
  await createRecoveryKey(key);
  return {
    home,
    profile,
    root,
    key,
    vault,
    out: join(home, "backup.vfbackup"),
    dest: join(home, "recovered"),
  };
}

it("keeps first-time provisioning exclusive and catches a competing legacy writer", async () => {
  const { home } = await fixture();
  const profile = join(home, "first");
  mkdirSync(profile);
  await expect(
    initializeStorage(profile, join(home, "second"), async () => {
      expect(() => enterDaemon(profile)).toThrow("migration");
      writeFileSync(join(profile, "legacy"), "written during provisioning");
    }),
  ).rejects.toThrow("changed during initialization");
  expect(existsSync(join(profile, "storage-migration.v1.lock"))).toBe(false);
  expect(Vault.attach(profile)).toBeUndefined();
});

it("does not carry an external hard link into an archive or another drive", async () => {
  const { home, profile, vault, key, out } = await fixture();
  const secret = join(profile, "control");
  writeFileSync(secret, "private");
  const external = join(vault.dataset("publications", "local").derived, "external");
  linkSync(secret, external);
  const published = vault.dataset("publications", "local").data;
  const owners = await verifyOwners(profile, vault.root, vault.catalog(), {});
  const stray = join(published, "unexpected");
  linkSync(secret, stray);
  await expect(backup(profile, vault, out, key, {})).rejects.toThrow("publication storage");
  await expect(snapshot(profile, vault, owners)).rejects.toThrow("Hard link");
  rmSync(stray);
  await expect(moveVerified(vault, profile, join(home, "copy"), {})).rejects.toThrow("Hard link");
  expect(existsSync(out)).toBe(false);
  expect(existsSync(join(home, "copy"))).toBe(false);
});

it("guards both directions of the migration/daemon race and refuses a lost binding", async () => {
  const { profile, vault } = await fixture();
  const release = enterDaemon(profile);
  expect(() => assertNoDaemons(profile)).toThrow("Stop fieldd");
  release();
  assertNoDaemons(profile);
  writeFileSync(join(profile, "storage-migration.v1.lock"), "pending");
  expect(() => enterDaemon(profile)).toThrow("migration");
  assertNoDaemons(profile);
  vault.close();
  renameSync(join(profile, "storage-vault.v1.json"), join(profile, "lost"));
  expect(() => Vault.attach(profile)).toThrow("binding is missing");
});

it("restores local Loro updates on a clean machine while keeping credentials and public grants out", async () => {
  const { home, profile, root, vault, out, key, dest } = await fixture();
  const openStore = (dataDir: string, attached: Vault) =>
    new AppDataStore({ dataDir, storage: storageFor(attached).appData, register: () => () => {} });
  const account = "login:example@example.invalid";
  const store = openStore(profile, vault);
  await store.mount(account);
  const app = await store.open("trip");
  await app.add(
    "trips",
    "01JDQ8W3Z5K9V2M4N6P8R0T2X4",
    { city: "Osaka" },
    "alice",
    "2026-12-03T23:40:11.204Z",
  );
  await store.dispose();
  mkdirSync(join(profile, ...LAYOUT.REGISTRIES_DIR));
  const registry = join(...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
  writeFileSync(
    join(profile, registry),
    JSON.stringify({
      v: 1,
      apps: [],
      shares: [
        {
          target: { kind: "app", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" },
          key: "a".repeat(26),
          openedAt: 1,
        },
      ],
    }),
  );
  writeFileSync(join(profile, "private-token"), "do-not-transfer");
  const created = await backup(profile, vault, out, key, {});
  expect(readFileSync(out).includes("Osaka")).toBe(false);
  vault.close();
  renameSync(profile, join(home, "old-user"));
  renameSync(root, join(home, "old-vault"));
  expect(await readSnapshot(out, key)).toEqual(created);
  expect(await readSnapshot(out, key, dest)).toMatchObject({
    private: true,
    restored: true,
    snapshot: created.snapshot,
  });
  const user = join(dest, "profile");
  expect(() => enterDaemon(user)).toThrow("owner review");
  rmSync(join(user, "storage-recovery.v1.json"));
  expect(() => enterDaemon(user)).toThrow("owner review");
  expect(JSON.parse(readFileSync(join(user, registry), "utf8")).shares).toEqual([]);
  expect(existsSync(join(user, "private-token"))).toBe(false);
  const recovered = Vault.attach(user)!;
  held.push(recovered);
  const reader = openStore(user, recovered);
  await reader.mount(account);
  expect(reader.find("trip")?.list("trips")[0]?.fields).toEqual({ city: "Osaka" });
  await reader.dispose();
  await expect(readSnapshot(out, key, dest)).rejects.toThrow("fresh private");
}, 120000);

it("streams a multi-chunk payload, preserving link identity and read-only status", async () => {
  const { vault, profile, key, out, dest } = await fixture();
  const data = vault.dataset("publications", "local").data;
  const body = randomBytes(2 * 1024 * 1024 + 11);
  const sum = Buffer.from(blake3(body)).toString("hex");
  const line = (name: string) => [name, body.length, sum].join("\0") + "\n";
  const digest = Buffer.from(blake3(Buffer.from(line("index.html") + line("other")))).toString(
    "hex",
  );
  const artifactId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
  const dir = join("releases", artifactId, digest);
  mkdirSync(join(data, dir), { recursive: true });
  writeFileSync(join(data, dir, "index.html"), body);
  linkSync(join(data, dir, "index.html"), join(data, dir, "other"));
  chmodSync(join(data, dir, "index.html"), 0o400);
  mkdirSync(join(profile, ...LAYOUT.REGISTRIES_DIR));
  writeFileSync(
    join(profile, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE),
    JSON.stringify({
      v: 1,
      apps: [
        {
          artifactId,
          title: "Example",
          origin: { by: "person", profiles: [] },
          current: 1,
          next: 2,
          network: [],
          createdAt: 1,
          updatedAt: 1,
          versions: [
            { version: 1, digest, files: 2, bytes: 2 * body.length, publishedAt: 1, by: "person" },
          ],
        },
      ],
    }),
  );
  // a person looked into each of these folders in Finder
  for (const at of [".", "releases", join("releases", artifactId), dir])
    writeFileSync(join(data, at, ".DS_Store"), "litter");
  const result = await backup(profile, vault, out, key, {});
  expect(result.bytes).toBeGreaterThanOrEqual(body.length);
  expect(result.bytes).toBeLessThan(body.length + 4096);
  await readSnapshot(out, key, dest);
  const recovered = Vault.attach(join(dest, "profile"))!;
  held.push(recovered);
  const file = join(recovered.dataset("publications", "local").data, dir, "other");
  expect(readFileSync(file).equals(body)).toBe(true);
  expect(statSync(file).nlink).toBe(2);
  expect(statSync(file).mode & 0o222).toBe(0);
  recovered.close();
  writeFileSync(
    join(profile, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE),
    JSON.stringify({ v: 1, apps: [] }),
  );
  rmSync(join(data, "releases", artifactId), { recursive: true, force: true });
  vault.close();
  const changes = await reviewRecovery(out, key, dest, {}, profile);
  expect(changes).toMatchObject({
    inventory: { publications: { artifacts: 1, versions: 1 } },
    comparison: { publications: { artifactsOnlyInBackup: 1, versionsOnlyInBackup: 1 } },
  });
  expect(() => Vault.assertRunnable(join(dest, "profile"))).toThrow(/private/);
}, 120000);

it("rejects wrong keys, ciphertext tampering, truncation, and overwrites without extracting", async () => {
  const { home, vault, profile, key, out, dest } = await fixture();
  const other = join(home, "other.key");
  await createRecoveryKey(other);
  await backup(profile, vault, out, key, {});
  await expect(backup(profile, vault, out, key, {})).rejects.toThrow("exists");
  await expect(backup(profile, vault, join(vault.root, "self"), key, {})).rejects.toThrow(
    "outside",
  );
  await expect(readSnapshot(out, other, dest)).rejects.toThrow("authentication");
  const bytes = readFileSync(out);
  bytes[100] = bytes[100]! ^ 1;
  writeFileSync(out, bytes);
  await expect(readSnapshot(out, key, dest)).rejects.toThrow("authentication");
  writeFileSync(out, bytes.subarray(0, -17));
  await expect(readSnapshot(out, key, dest)).rejects.toThrow("authentication");
  expect(existsSync(dest)).toBe(false);
});

it("refuses forged member names, cross-owner links and an authenticated but incomplete stream", async () => {
  const { vault, profile, key, out, dest } = await fixture();
  const owners = await verifyOwners(profile, vault.root, vault.catalog(), {});
  const { manifest } = await snapshot(profile, vault, owners);
  const data = (kind: string) => `vault/datasets/${vault.dataset(kind, "local").id}/data`;
  const path = data("history");
  for (const suffix of [
    "../escape",
    "COM1",
    "NUL.bin",
    "/absolute",
    "escape:stream",
    "e\\scape",
    "end.",
  ]) {
    expect(() =>
      validateSnapshot({
        ...manifest,
        entries: [{ kind: "directory", name: `${path}/${suffix}` }],
      }),
    ).toThrow();
  }
  const entry = {
    kind: "file" as const,
    name: `${path}/file`,
    digest: "1".repeat(64),
    size: 2,
    readOnly: false,
  };
  expect(() =>
    validateSnapshot({
      ...manifest,
      bytes: 2,
      entries: [entry, { kind: "link", name: `${data("publications")}/file`, target: 0 }],
    }),
  ).toThrow();
  const bad = Buffer.from(JSON.stringify({ ...manifest, bytes: 2, entries: [entry] }));
  const header = Buffer.alloc(4);
  header.writeUInt32BE(bad.length);
  await seal(
    out,
    await recoveryKey(key),
    (async function* () {
      yield header;
      yield bad;
    })(),
  );
  await expect(readSnapshot(out, key, dest)).rejects.toThrow("Incomplete recovery");
  expect(existsSync(join(dest, "profile", "storage-vault.v1.json"))).toBe(false);
  expect(() => enterDaemon(join(dest, "profile"))).toThrow("owner review");
});

it("keeps the original binding on failed staged verification and refuses unknown backup owners", async () => {
  const { home, vault, profile, root, key, out } = await fixture();
  await expect(
    vault.moveOffline(join(home, "copy"), async () => {
      throw new Error("simulated verification failure");
    }),
  ).rejects.toThrow("simulated");
  vault.dataset("future", "subject", true);
  await expect(backup(profile, vault, out, key, {})).rejects.toThrow("every owner");
  vault.close();
  const reopened = Vault.attach(profile)!;
  held.push(reopened);
  expect(reopened.root).toBe(root);
  expect(existsSync(out)).toBe(false);
});

const real = process.env["VF_MIGRATION_HISTORY_FIXTURE"];
it.skipIf(!real)(
  "verifies Rosetta receipts after both a move and private recovery away from the original",
  async () => {
    const { vault, profile, root, home, key, out, dest } = await fixture();
    const rosettad = process.env["FIELDD_ROSETTAD_BIN"]!;
    const index = join(profile, "index");
    const data = vault.dataset("history", "local").data;
    mkdirSync(index);
    cpSync(join(real!, "enrollment.json"), join(index, "enrollment.json"));
    cpSync(join(real!, "rosetta.db.stores"), join(data, "rosetta.db.stores"), { recursive: true });
    const inspect = (dir: string, enroll: string, expected?: string) =>
      JSON.parse(
        execFileSync(
          rosettad,
          [
            expected ? "rebind-family" : "verify-family",
            "--db",
            join(dir, "rosetta.db"),
            "--enroll",
            join(enroll, "enrollment.json"),
            ...(expected ? ["--expect-digest", expected] : []),
            "--json",
          ],
          { encoding: "utf8" },
        ),
      );
    const source = inspect(real!, real!);
    inspect(data, index, source.digest);
    const next = join(home, "larger-drive");
    await moveVerified(vault, profile, next, { rosettad });
    const moved = Vault.attach(profile)!;
    held.push(moved);
    expect(inspect(moved.dataset("history", "local").data, index).contentDigest).toBe(
      source.contentDigest,
    );
    await backup(profile, moved, out, key, { rosettad });
    moved.close();
    for (const dir of [profile, root, next]) renameSync(dir, dir + ".offline");
    await readSnapshot(out, key, dest, { rosettad });
    const restored = Vault.attach(join(dest, "profile"))!;
    held.push(restored);
    const final = inspect(
      restored.dataset("history", "local").data,
      join(dest, "profile", "index"),
    );
    expect(final.contentDigest).toEqual(source.contentDigest);
    expect(final.stores).toHaveLength(source.stores.length);
    expect(final.receipts).toBeGreaterThan(0);
    restored.close();
    const report = await reviewRecovery(out, key, dest, { rosettad });
    expect(report).toMatchObject({
      inventory: { history: { stores: source.stores.length, enrollmentPresent: true } },
      activationAllowed: false,
    });
  },
  120000,
);

it("rekeys a verified History chain without transferring the local signing key", async () => {
  const { profile, key, vault, out, dest } = await fixture();
  const marks = join(profile, ...LAYOUT.INDEX_MARKS_FILE);
  const keyPath = join(profile, ...LAYOUT.INDEX_MARKS_KEY_FILE);
  const seed = randomBytes(32);
  mkdirSync(join(profile, "index"));
  writeFileSync(keyPath, seed.toString("hex"), { mode: 0o600 });
  const signer = new RecordSigner({ keyPath, key: seed });
  const line = { seq: 1, v: 1, at: new Date().toISOString(), kind: "head", format: 1 };
  const mac = signer.sign({ prev: "", line });
  writeFileSync(marks, JSON.stringify({ ...line, mac }) + "\n", { mode: 0o600 });
  await backup(profile, vault, out, key, {});
  await readSnapshot(out, key, dest);
  const recovered = join(dest, "profile");
  expect(await marksDigest(recovered)).toBe(await marksDigest(profile));
  expect(readFileSync(join(recovered, ...LAYOUT.INDEX_MARKS_KEY_FILE), "utf8")).not.toBe(
    seed.toString("hex"),
  );
  const tomb = {
    seq: 2,
    v: 1,
    at: line.at,
    kind: "tomb",
    agent: "claude-code",
    session: "22222222-0000-0000-0000-123456789abc",
    bulk: "ran:claude-code",
    store: "cleared",
  };
  const next = signer.sign({ prev: mac, line: tomb });
  writeFileSync(
    marks,
    JSON.stringify({ ...line, mac }) + "\n" + JSON.stringify({ ...tomb, mac: next }) + "\n",
  );
  const reference = { archive: out + ".new", key, dest: dest + ".new" };
  await backup(profile, vault, reference.archive, key, {});
  await readSnapshot(reference.archive, key, reference.dest);
  const report = await reviewRecovery(out, key, dest, {}, reference);
  expect(report).toMatchObject({
    comparison: {
      kind: "same-vault-backup",
      history: { marks: "reference-extends", additionalTombstones: 1 },
    },
    activationAllowed: false,
  });
  expect(JSON.stringify(report)).not.toContain(tomb.session);
  const reversed = await reviewRecovery(
    reference.archive,
    key,
    reference.dest,
    {},
    { archive: out, key, dest },
  );
  expect(reversed.comparison).toMatchObject({
    history: { marks: "backup-extends", additionalTombstones: null },
  });
  writeFileSync(marks, JSON.stringify({ ...line, mac: "0".repeat(64) }) + "\n");
  await expect(backup(profile, vault, out + "2", key, {})).rejects.toThrow("History marks");
});

it("requires a matching preview to remove the retained copy and never touches the active one", async () => {
  const { home, profile, vault, root } = await fixture();
  const path = vault.dataset("publications", "local").derived;
  writeFileSync(join(path, "immutable"), "retained", { mode: 0o400 });
  linkSync(join(path, "immutable"), join(path, "linked"));
  const operation = await moveVerified(vault, profile, join(home, "moved"), {});
  const moved = Vault.attach(profile)!;
  held.push(moved);
  const preview = await retirement(profile, moved, operation);
  expect(preview).toMatchObject({ source: root, active: moved.root });
  if (!("confirmation" in preview) || !preview.confirmation) throw new Error("No preview");
  await expect(retirement(profile, moved, operation, "wrong")).rejects.toThrow("preview");
  expect(existsSync(root)).toBe(true);
  expect(await retirement(profile, moved, operation, preview.confirmation)).toMatchObject({
    removed: true,
  });
  expect(existsSync(root)).toBe(false);
  expect(readFileSync(join(moved.dataset("publications", "local").derived, "linked"), "utf8")).toBe(
    "retained",
  );
  await expect(retirement(profile, moved, operation, preview.confirmation)).rejects.toThrow();
}, 120000);

it.each(["old", "new"])(
  "refuses a stale removal preview after a change to the %s copy",
  async (which) => {
    const { home, profile, vault, root } = await fixture();
    const operation = await moveVerified(vault, profile, join(home, "moved"), {});
    const moved = Vault.attach(profile)!;
    held.push(moved);
    const preview = await retirement(profile, moved, operation);
    const changed = join(which === "old" ? root : moved.root, "datasets", "changed.txt");
    writeFileSync(changed, "keep");
    await expect(retirement(profile, moved, operation, preview.confirmation)).rejects.toThrow(
      "Keep both",
    );
    expect(existsSync(root)).toBe(true);
    expect(existsSync(changed)).toBe(true);
  },
  120000,
);

const exfat = process.env["VF_VAULT_EXFAT_PARENT"];
it.runIf(process.platform === "win32" && !!exfat)(
  "uses exFAT for an encrypted transfer but refuses private keys and vault roots on it",
  async () => {
    const { profile, vault, key, home, dest } = await fixture();
    const carrier = realpathSync(mkdtempSync(join(exfat!, "vf-transfer-")));
    homes.push(carrier);
    const extra = join(home, "fresh");
    mkdirSync(extra);
    const badKey = join(carrier, "refused.key"),
      badRoot = join(carrier, "refused");
    await expect(createRecoveryKey(badKey)).rejects.toThrow(/local NTFS/);
    await expect(initializeStorage(extra, badRoot)).rejects.toThrow(/local NTFS/);
    expect(existsSync(badKey)).toBe(false);
    expect(existsSync(badRoot)).toBe(false);
    expect(Vault.attach(extra)).toBeUndefined();
    const transfer = join(carrier, "archive.vfbackup");
    const proof = await backup(profile, vault, transfer, key, {});
    await expect(backup(profile, vault, transfer, key, {})).rejects.toThrow(/already exists/);
    expect((await readSnapshot(transfer, key)).snapshot).toBe(proof.snapshot);
    expect(await readSnapshot(transfer, key, dest)).toMatchObject({ private: true });
  },
);

it("keeps independent vaults and their backups out of foreign managed roots", async () => {
  const { home, profile, vault, key, out } = await fixture();
  const foreignProfile = join(home, "second-profile");
  const foreignRoot = join(home, "second-vault");
  mkdirSync(foreignProfile);
  await initializeStorage(foreignProfile, foreignRoot);
  const foreign = Vault.attach(foreignProfile)!;
  const privateArea = foreign.dataset("publications", "local").work;
  foreign.close();
  await backup(profile, vault, out, key, {});
  for (const parent of [foreignProfile, privateArea]) {
    const nested = join(parent, "nested");
    await expect(vault.planMove(nested)).rejects.toThrow(/outside existing vaults/);
    await expect(backup(profile, vault, nested, key, {})).rejects.toThrow(
      /outside existing vaults/,
    );
    await expect(readSnapshot(out, key, nested)).rejects.toThrow(/outside existing vaults/);
    expect(existsSync(nested)).toBe(false);
  }
});

it("refuses a complete-looking link graph that joins independent datasets", async () => {
  const { home, profile, vault, root } = await fixture();
  const file = join(vault.dataset("history", "local").derived, "private");
  const alias = join(vault.dataset("publications", "local").work, "shared");
  writeFileSync(file, "test");
  linkSync(file, alias);
  const target = join(home, "moved");
  await expect(moveVerified(vault, profile, target, {})).rejects.toThrow(/crosses datasets/);
  expect(existsSync(target)).toBe(false);
  await expect(vault.moveOffline(target)).rejects.toThrow(/crosses datasets/);
  vault.check();
  expect(vault.root).toBe(root);
  expect(readFileSync(file, "utf8")).toBe("test");
});

it("flags local divergence after recovery without silently authorizing activation", async () => {
  const { home, profile, vault, key, out, dest } = await fixture();
  await backup(profile, vault, out, key, {});
  await readSnapshot(out, key, dest);
  vault.dataset("app-data", "post-snapshot", true);
  vault.close();
  const result = await reviewRecovery(out, key, dest, {}, profile);
  expect(result).toMatchObject({
    private: true,
    sourceState: "diverged",
    activationAllowed: false,
    peerDeletions: "unverified",
  });
  const recovered = join(dest, "profile");
  expect(() => Vault.assertRunnable(recovered)).toThrow(/private/);
  const alien = join(home, "different");
  mkdirSync(alien);
  await initializeStorage(alien, join(home, "other"));
  await expect(reviewRecovery(out, key, dest, {}, alien)).rejects.toThrow(/Unrelated/);
  const receipt = join(recovered, "storage-recovery.v1.json");
  writeFileSync(
    receipt,
    JSON.stringify({ ...JSON.parse(readFileSync(receipt, "utf8")), phase: "incomplete" }),
  );
  await expect(reviewRecovery(out, key, dest, {})).rejects.toThrow(/incomplete/);
});

const account = "login:example@example.invalid";
const rowId = "01JDQ8W3Z5K9V2M4N6P8R0T2X4";
async function appFixture({ profile, vault }: Awaited<ReturnType<typeof fixture>>) {
  const store = new AppDataStore({
    dataDir: profile,
    storage: storageFor(vault).appData,
    register: () => () => {},
  });
  await store.mount(account);
  const app = await store.open("trip");
  return { store, app };
}
async function addTrip(input: Awaited<ReturnType<typeof fixture>>, id = rowId) {
  const { store, app } = await appFixture(input);
  await app.add("trips", id, { city: "Osaka" }, "alice", "2026-12-03T23:40:11.204Z");
  await store.dispose();
}
async function removeTrip(input: Awaited<ReturnType<typeof fixture>>) {
  const { store, app } = await appFixture(input);
  expect(await app.remove("trips", rowId, "alice")).toBe(true);
  await store.dispose();
}
async function save(input: Awaited<ReturnType<typeof fixture>>) {
  const { profile, vault, out, key, dest } = input;
  await backup(profile, vault, out, key, {});
  await readSnapshot(out, key, dest);
  return { archive: out, key, dest };
}

it("detects Loro deletions from the stopped source and leaves the restored private data untouched", async () => {
  const input = await fixture();
  const { profile, vault, out, key, dest } = input;
  await addTrip(input);
  await save(input);
  await removeTrip(input);
  vault.close();
  const report = await reviewRecovery(out, key, dest, {}, profile);
  expect(report).toMatchObject({
    sourceState: "diverged",
    inventory: { appData: { accounts: 1, documents: 1, rows: 1 } },
    comparison: {
      appData: {
        referenceAhead: 1,
        rowsAbsentFromReference: 1,
        rowsRemovedByMerge: 1,
        rowsReintroducedByMerge: 0,
      },
    },
    activationAllowed: false,
    peerDeletions: "unverified",
  });
  expect((await reviewRecovery(out, key, dest, {})).inventory).toEqual(report.inventory);
  expect(() => Vault.assertRunnable(join(dest, "profile"))).toThrow(/private/);
  const unexpected = join(dest, "profile", "private-token");
  writeFileSync(unexpected, "not allowed");
  await expect(reviewRecovery(out, key, dest, {})).rejects.toThrow(/private/);
  expect(readFileSync(unexpected, "utf8")).toBe("not allowed");
}, 120000);

it("compares concurrent peer changes only for matching linked accounts with independent private evidence", async () => {
  const a = await fixture(),
    b = await fixture();
  await addTrip(a);
  cpSync(
    a.vault.dataset("app-data", account).data,
    b.vault.dataset("app-data", account, true).data,
    { recursive: true },
  );
  await addTrip(a, "01JDQ8W3Z5K9V2M4N6P8R0T2X5");
  await removeTrip(b);
  const local = await save(a),
    peer = await save(b);
  a.vault.close();
  b.vault.close();
  const review = (reference: typeof peer & { account?: string }) =>
    reviewRecovery(a.out, a.key, a.dest, {}, reference);
  await expect(review(local)).rejects.toThrow(/independent snapshot/);
  await expect(review(peer)).rejects.toThrow(/linked account/);
  await expect(review({ ...peer, account: "login:wrong" })).rejects.toThrow(/not present/);
  const report = await review({ ...peer, account });
  expect(report).toMatchObject({
    sourceState: "not-compared",
    comparison: {
      kind: "peer-account",
      appData: {
        matchingAccounts: 1,
        concurrent: 1,
        rowsAbsentFromReference: 2,
        rowsRemovedByMerge: 1,
        rowsReintroducedByMerge: 1,
        rowsRemovedFromBackupByMerge: 1,
        rowsRemovedFromReferenceByMerge: 0,
        rowsReintroducedIntoBackupByMerge: 0,
        rowsReintroducedIntoReferenceByMerge: 1,
      },
      history: null,
      publications: null,
    },
    activationAllowed: false,
    peerDeletions: "unverified",
  });
  const reversed = await reviewRecovery(b.out, b.key, b.dest, {}, { ...local, account });
  expect(reversed).toMatchObject({
    comparison: {
      kind: "peer-account",
      appData: {
        concurrent: 1,
        rowsMissingFromBackup: 2,
        rowsRemovedByMerge: 1,
        rowsReintroducedByMerge: 1,
        rowsRemovedFromBackupByMerge: 0,
        rowsRemovedFromReferenceByMerge: 1,
        rowsReintroducedIntoBackupByMerge: 1,
        rowsReintroducedIntoReferenceByMerge: 0,
      },
    },
    activationAllowed: false,
  });
  const text = JSON.stringify([report, reversed]);
  for (const detail of [rowId, account, "Osaka"]) expect(text).not.toContain(detail);
  expect(() => Vault.assertRunnable(join(a.dest, "profile"))).toThrow(/private/);
  expect(() => Vault.assertRunnable(join(b.dest, "profile"))).toThrow(/private/);
  await expect(review({ ...peer, account, key: local.key })).rejects.toThrow(/authentication/);
}, 120000);

it("distinguishes equal Loro frontiers and visible rows from identical snapshots", async () => {
  function evidence(deleted: string) {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-recovery-vector-")));
    homes.push(root);
    const apps = new RecoveryApps();
    const doc = new LoroDoc();
    try {
      doc.setPeerId("123");
      const map = doc.getMap("apps");
      map.set(deleted, 1);
      doc.commit();
      map.delete(deleted);
      doc.commit();
      const bytes = Buffer.from(doc.export({ mode: "snapshot" }));
      writeFileSync(join(root, "index.loro"), bytes);
      apps.collect("account", root)("index", "index", sha256(bytes), 0);
      return apps;
    } finally {
      doc.free();
    }
  }
  const backup = evidence("a".repeat(64));
  expect(await backup.compare(backup)).toMatchObject({
    equal: 1,
    matchingFrontierDifferentSnapshot: 0,
  });
  expect(await backup.compare(evidence("b".repeat(64)))).toMatchObject({
    equal: 0,
    matchingFrontierDifferentSnapshot: 1,
  });
});
