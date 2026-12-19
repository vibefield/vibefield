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
import { afterEach, expect, it } from "vitest";
import { AppDataStore } from "../src/app-data-store";
import { RecordSigner } from "../src/signed-record";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { exportFolder, validateExport } from "../src/vault/export";
import { assertNoDaemons, enterDaemon } from "../src/vault/maintenance";
import { marksDigest } from "../src/vault/marks";
import { moveVerified, verifyOwners } from "../src/vault/owners";
import { retirement } from "../src/vault/retirement";
import { snapshot } from "../src/vault/snapshot";
import { Vault } from "../src/vault/storage";
import { bringIn, forge, manifestOf } from "./vault-trial";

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
    root = join(home, "vault");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  const vault = Vault.attach(profile)!;
  held.push(vault);
  return { home, profile, root, vault, out: join(home, "export"), dest: join(home, "recovered") };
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

it("does not carry an external hard link into an export or another drive", async () => {
  const { home, profile, vault, out } = await fixture();
  const secret = join(profile, "control");
  writeFileSync(secret, "private");
  const external = join(vault.dataset("publications", "local").derived, "external");
  linkSync(secret, external);
  const published = vault.dataset("publications", "local").data;
  const owners = await verifyOwners(profile, vault.root, vault.catalog(), {});
  const stray = join(published, "unexpected");
  linkSync(secret, stray);
  await expect(exportFolder(profile, vault, out, {})).rejects.toThrow("publication storage");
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

it("imports local Loro updates on a clean machine while keeping credentials and public grants out", async () => {
  const { home, profile, root, vault, out, dest } = await fixture();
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
  await exportFolder(profile, vault, out, {});
  vault.close();
  renameSync(profile, join(home, "old-user"));
  renameSync(root, join(home, "old-vault"));
  expect(await bringIn(out, dest)).toMatchObject({ imported: true, counts: { appData: 1 } });
  const user = join(dest, "profile");
  expect(JSON.parse(readFileSync(join(user, registry), "utf8")).shares).toEqual([]);
  expect(existsSync(join(user, "private-token"))).toBe(false);
  const recovered = Vault.attach(user)!;
  held.push(recovered);
  const reader = openStore(user, recovered);
  await reader.mount(account);
  expect(reader.find("trip")?.list("trips")[0]?.fields).toEqual({ city: "Osaka" });
  await reader.dispose();
  // the vault holds something now: the same folder is not imported over it
  recovered.close();
  await expect(bringIn(out, dest, {}, "again")).rejects.toMatchObject({ reason: "not-empty" });
}, 120000);

it("carries a multi-chunk payload once, and makes its second name and its read-only status again", async () => {
  const { vault, profile, out, dest } = await fixture();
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
  const result = await exportFolder(profile, vault, out, {});
  expect(result.bytes).toBeGreaterThanOrEqual(body.length);
  expect(result.bytes).toBeLessThan(body.length + 4096);
  expect(result.counts).toMatchObject({ apps: 1, versions: 1 });
  // the folder holds the payload once, under its first name: a drive that keeps no second name for a file loses none
  const exported = join(
    out,
    "vault",
    "datasets",
    vault.dataset("publications", "local").id,
    "data",
    dir,
  );
  expect(statSync(join(exported, "index.html")).nlink).toBe(1);
  expect(existsSync(join(exported, "other"))).toBe(false);
  expect(manifestOf(out).entries.filter((entry) => entry.kind === "link")).toHaveLength(1);
  await bringIn(out, dest);
  const recovered = Vault.attach(join(dest, "profile"))!;
  held.push(recovered);
  const file = join(recovered.dataset("publications", "local").data, dir, "other");
  expect(readFileSync(file).equals(body)).toBe(true);
  expect(statSync(file).nlink).toBe(2);
  expect(statSync(file).mode & 0o222).toBe(0);
  // what is published came with its record, and its publisher is left open to the first login linked here
  const publications = storageFor(recovered).publications;
  expect(publications.enrollNewPublisher(join(dest, "profile"), "someone@example.invalid")).toBe(
    true,
  );
}, 120000);

it("refuses forged member names, cross-owner links and a folder that lacks a file its manifest lists", async () => {
  const { vault, profile, out, dest } = await fixture();
  const data = (kind: string) => `vault/datasets/${vault.dataset(kind, "local").id}/data`;
  const path = data("history");
  await forge({ profile, vault, out }, () => {});
  const manifest = manifestOf(out);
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
      validateExport({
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
    validateExport({
      ...manifest,
      bytes: 2,
      entries: [entry, { kind: "link", name: `${data("publications")}/file`, target: 0 }],
    }),
  ).toThrow();
  // a manifest that checks out, for a file the folder does not hold
  rmSync(out, { recursive: true });
  await forge(
    { profile, vault, out },
    () => {},
    (m) => {
      m.entries.push(entry);
      m.bytes += 2;
    },
  );
  await expect(bringIn(out, dest)).rejects.toMatchObject({ reason: "unreadable" });
  expect(existsSync(join(dest, "vault"))).toBe(false);
});

it("keeps the original binding on failed staged verification and exports no owner it does not know", async () => {
  const { home, vault, profile, root, out } = await fixture();
  await expect(
    vault.moveOffline(join(home, "copy"), async () => {
      throw new Error("simulated verification failure");
    }),
  ).rejects.toThrow("simulated");
  vault.dataset("future", "subject", true);
  await expect(exportFolder(profile, vault, out, {})).rejects.toThrow("every owner");
  vault.close();
  const reopened = Vault.attach(profile)!;
  held.push(reopened);
  expect(reopened.root).toBe(root);
  expect(existsSync(out)).toBe(false);
});

const real = process.env["VF_MIGRATION_HISTORY_FIXTURE"];
it.skipIf(!real)(
  "verifies Rosetta receipts after both a move and an import away from the original",
  async () => {
    const { vault, profile, root, home, out, dest } = await fixture();
    const rosettad = process.env["FIELDD_ROSETTAD_BIN"]!;
    const index = join(profile, "index");
    const data = vault.dataset("history", "local").data;
    mkdirSync(index);
    cpSync(join(real!, "enrollment.json"), join(index, "enrollment.json"));
    cpSync(join(real!, "rosetta.db.stores"), join(data, "rosetta.db.stores"), { recursive: true });
    /** History's own check of a family. `enroll`: with this computer's answers in the proof. */
    const inspect = (dir: string, enroll?: string, expected?: string) =>
      JSON.parse(
        execFileSync(
          rosettad,
          [
            expected ? "rebind-family" : "verify-family",
            "--db",
            join(dir, "rosetta.db"),
            ...(enroll ? ["--enroll", join(enroll, "enrollment.json")] : []),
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
    // an export takes History's proof without this computer's answers, which stay behind
    const plain = inspect(moved.dataset("history", "local").data);
    await exportFolder(profile, moved, out, { rosettad });
    expect(existsSync(join(out, "profile", "index", "enrollment.json"))).toBe(false);
    moved.close();
    for (const dir of [profile, root, next]) renameSync(dir, dir + ".offline");
    await bringIn(out, dest, { rosettad });
    const imported = Vault.attach(join(dest, "profile"))!;
    held.push(imported);
    const final = inspect(imported.dataset("history", "local").data);
    expect(final.contentDigest).toEqual(plain.contentDigest);
    expect(final.stores).toHaveLength(source.stores.length);
    expect(final.receipts).toBeGreaterThan(0);
    expect(existsSync(join(dest, "profile", "index", "enrollment.json"))).toBe(false);
  },
  120000,
);

it("signs what was cleared from History again with the importing profile's key, which never travels", async () => {
  const { profile, vault, out, dest } = await fixture();
  const marks = join(profile, ...LAYOUT.INDEX_MARKS_FILE);
  const keyPath = join(profile, ...LAYOUT.INDEX_MARKS_KEY_FILE);
  const seed = randomBytes(32);
  mkdirSync(join(profile, "index"));
  writeFileSync(keyPath, seed.toString("hex"), { mode: 0o600 });
  const signer = new RecordSigner({ keyPath, key: seed });
  const line = { seq: 1, v: 1, at: new Date().toISOString(), kind: "head", format: 1 };
  const mac = signer.sign({ prev: "", line });
  writeFileSync(marks, JSON.stringify({ ...line, mac }) + "\n", { mode: 0o600 });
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
  await exportFolder(profile, vault, out, {});
  expect(readFileSync(join(out, "profile", ...LAYOUT.INDEX_MARKS_FILE), "utf8")).toContain(
    tomb.session,
  );
  await bringIn(out, dest);
  const recovered = join(dest, "profile");
  // the same chain, by what it says, under a key of the importing profile's own
  expect(await marksDigest(recovered)).toBe(await marksDigest(profile));
  expect(readFileSync(join(recovered, ...LAYOUT.INDEX_MARKS_KEY_FILE), "utf8")).not.toBe(
    seed.toString("hex"),
  );
  expect(existsSync(join(out, "profile", ...LAYOUT.INDEX_MARKS_KEY_FILE))).toBe(false);
  // a vault with something cleared from its History is not one that holds nothing
  await expect(bringIn(out, dest, {}, "again")).rejects.toMatchObject({ reason: "not-empty" });
  writeFileSync(marks, JSON.stringify({ ...line, mac: "0".repeat(64) }) + "\n");
  await expect(exportFolder(profile, vault, out + "2", {})).rejects.toThrow("History marks");
});

it("requires a matching preview to remove the retained copy and never touches the active one", async () => {
  const { home, profile, vault, root } = await fixture();
  const path = vault.dataset("publications", "local").derived;
  writeFileSync(join(path, "immutable"), "retained", { mode: 0o400 });
  linkSync(join(path, "immutable"), join(path, "linked"));
  const operation = await moveVerified(vault, profile, join(home, "moved"), {});
  const moved = Vault.attach(profile)!;
  held.push(moved);
  const preview = await retirement(profile, operation);
  expect(preview).toMatchObject({ source: root, active: moved.root });
  if (!("confirmation" in preview) || !preview.confirmation) throw new Error("No preview");
  await expect(retirement(profile, operation, "wrong")).rejects.toThrow("preview");
  expect(existsSync(root)).toBe(true);
  expect(await retirement(profile, operation, preview.confirmation)).toMatchObject({
    removed: true,
  });
  expect(existsSync(root)).toBe(false);
  expect(readFileSync(join(moved.dataset("publications", "local").derived, "linked"), "utf8")).toBe(
    "retained",
  );
  await expect(retirement(profile, operation, preview.confirmation)).rejects.toThrow();
}, 120000);

const exfat = process.env["VF_VAULT_EXFAT_PARENT"];
it.runIf(process.platform === "win32" && !!exfat)(
  "takes exFAT for an export's folder and refuses a vault's root on it",
  async () => {
    const { profile, vault, home, dest } = await fixture();
    const carrier = realpathSync(mkdtempSync(join(exfat!, "vf-transfer-")));
    homes.push(carrier);
    const extra = join(home, "fresh");
    mkdirSync(extra);
    const badRoot = join(carrier, "refused");
    await expect(initializeStorage(extra, badRoot)).rejects.toThrow(/local NTFS/);
    expect(existsSync(badRoot)).toBe(false);
    expect(Vault.attach(extra)).toBeUndefined();
    const transfer = join(carrier, "export");
    await exportFolder(profile, vault, transfer, {});
    await expect(exportFolder(profile, vault, transfer, {})).rejects.toMatchObject({
      reason: "taken",
    });
    expect(await bringIn(transfer, dest)).toMatchObject({ imported: true });
  },
);

it("keeps independent vaults, their exports and what is imported out of foreign managed roots", async () => {
  const { home, profile, vault, out } = await fixture();
  const foreignProfile = join(home, "second-profile");
  const foreignRoot = join(home, "second-vault");
  mkdirSync(foreignProfile);
  await initializeStorage(foreignProfile, foreignRoot);
  const foreign = Vault.attach(foreignProfile)!;
  const privateArea = foreign.dataset("publications", "local").work;
  foreign.close();
  await exportFolder(profile, vault, out, {});
  const other = join(home, "third-profile");
  mkdirSync(other);
  await initializeStorage(other, join(home, "third-vault"));
  const empty = Vault.attach(other)!;
  held.push(empty);
  const { importFolder } = await import("../src/vault/import");
  for (const parent of [foreignProfile, privateArea]) {
    const nested = join(parent, "nested");
    await expect(vault.planMove(nested)).rejects.toThrow(/outside existing vaults/);
    await expect(exportFolder(profile, vault, nested, {})).rejects.toThrow(
      /outside existing vaults/,
    );
    await expect(importFolder(other, empty, out, nested, {})).rejects.toThrow(
      /outside existing vaults/,
    );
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
