import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { ARTIFACT_INTENT_FILE, LAYOUT, PUBLISHED_APP_REGISTRY_FILE } from "@vibefield/contracts";
import { afterEach, expect, it, vi } from "vitest";
import { AppDataStore, appDataDocId, appDataKeyHash } from "../src/app-data-store";
import { ArtifactService } from "../src/artifact-service";
import { PublishService } from "../src/publish-service";
import { storageFor } from "../src/vault/adapters";
import { enterDaemon } from "../src/vault/maintenance";
import { migrateProfile, planMigration } from "../src/vault/migration";
import * as documents from "../src/vault/migration-app-data";
import { verifyAppData } from "../src/vault/migration-app-data";
import { verifyReleases } from "../src/vault/migration-publish";
import { Vault } from "../src/vault/storage";
import { keepVersion } from "../src/workspace/host/keep-version";
import { tempRoot } from "./app-data-fixture";
import { writeLinkFixture } from "./link-fixture";

const clean: (() => void)[] = [];
afterEach(() => {
  for (const done of clean.splice(0).reverse()) done();
});

const alice = "login:alice@example.test";
const old = "login:previous@example.test";
const local = "local:default";
const appKey = "trips";

function fixture() {
  const home = tempRoot("vf-upgrade-");
  clean.push(home.done);
  const root = realpathSync(home.dir);
  const profile = join(root, "profile");
  const destination = join(root, "target");
  mkdirSync(profile);
  writeLinkFixture(profile, alice.slice(6));
  const records = join(profile, ...LAYOUT.DOCS_DIR, ".app-data");
  const releases = join(profile, ...LAYOUT.ARTIFACT_PUBLISHED_DIR);
  const registry = join(profile, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
  const intent = join(profile, ...LAYOUT.REGISTRIES_DIR, ARTIFACT_INTENT_FILE);
  return { profile, destination, root, records, releases, registry, intent };
}

async function seedRecords(profile: string, accounts: string[]) {
  const store = new AppDataStore({ dataDir: profile, register: () => () => {} });
  try {
    for (const account of accounts) {
      await store.mount(account);
      const doc = await store.open(appKey);
      await doc.add("trips", "one", { city: "Osaka", account }, "ada", "2026-12-02T10:00:00Z");
      await doc.update("trips", "one", { days: 2 }, "ada");
    }
  } finally {
    await store.dispose();
  }
}

async function seedApp({ profile, root }: ReturnType<typeof fixture>) {
  const folder = join(root, "src");
  mkdirSync(folder);
  const artifacts = new ArtifactService({
    dataDir: profile,
    linkedLogin: () => alice.slice(6),
    maintenanceMs: false,
    probe: async () => true,
    bridge: {
      declare: async () => {},
      remove: async () => ({ removed: true }),
      states: () => [],
      observed: async () => [],
      on: () => () => {},
    },
  });
  const publish = new PublishService({
    dataDir: profile,
    files: { keep: keepVersion },
    artifacts,
    linked: () => true,
  });
  const caller = { by: "person" as const, profiles: [] };
  try {
    writeFileSync(join(folder, "index.html"), "<main>one</main>");
    writeFileSync(
      join(folder, "vibefield.app.json"),
      JSON.stringify({
        name: "Trips",
        network: ["travel.example.test"],
        fallback: "/index.html",
        uses: ["data"],
        rules: { trips: {} },
      }),
    );
    const { id } = await publish.publish({ folder, caller });
    writeFileSync(join(folder, "index.html"), "<main>two</main>");
    await publish.publish({ id, folder, caller });
    return { id, versions: publish.versions(id).versions, folder: publish.served(id)!.folder };
  } finally {
    await artifacts.dispose();
  }
}

it("preserves two account snapshots, retained releases and local policy without moving the originals", async () => {
  const f = fixture();
  const { profile, destination, records, registry, intent } = f;
  await seedRecords(profile, [local, alice]);
  const id = appDataDocId("app", alice, appDataKeyHash(appKey));
  writeFileSync(join(records, id + ".loro.torn-123"), "evidence");
  const published = await seedApp(f);
  const reg = readFileSync(registry);
  const oldIntent = readFileSync(intent);
  const captures = join(profile, ...LAYOUT.ARTIFACT_MADE_DIR);
  const exportRoot = join(profile, ...LAYOUT.DRIVE_IMPORT_DIR);
  for (const path of [captures, exportRoot]) {
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, "kept.bin"), "captured");
  }
  const large = Buffer.alloc(1_100_001, 7);
  large[500_000] = 1;
  writeFileSync(join(captures, "large.bin"), large);
  const names = readdirSync(profile).sort();
  const plan = await planMigration(profile, destination);
  expect(plan).toMatchObject({
    indexed: false,
    appAccounts: 2,
    appRows: 2,
    appDocuments: 4,
    releaseVersions: 2,
    enoughSpace: true,
  });
  expect(JSON.stringify(plan)).not.toContain("alice");
  expect(plan.profileFreeBytes).toBeGreaterThanOrEqual(plan.profileHeadroomBytes);
  expect(plan.destinationFreeBytes).toBeGreaterThanOrEqual(
    plan.requiredBytes + plan.destinationHeadroomBytes,
  );
  expect(plan.sameVolume).toBe(true);
  expect(readdirSync(profile).sort()).toEqual(names);
  expect(existsSync(destination)).toBe(false);
  expect((await migrateProfile(profile, destination)).sourceRetained).toBe(true);
  const vault = Vault.attach(profile)!;
  clean.push(() => vault.close());
  const storage = storageFor(vault);
  const store = new AppDataStore({
    dataDir: profile,
    storage: storage.appData,
    register: () => () => {},
  });
  try {
    for (const account of [local, alice]) {
      await store.mount(account);
      expect(store.find(appKey)?.get("trips", "one")?.fields).toEqual({
        city: "Osaka",
        days: 2,
        account,
      });
      expect((await verifyAppData(storage.appData(account).root, account)).rows).toBe(1);
    }
  } finally {
    await store.dispose();
  }
  expect(readFileSync(join(storage.appData(alice).root, id + ".loro.torn-123"), "utf8")).toBe(
    "evidence",
  );
  expect(existsSync(join(storage.appData(local).root, id + ".loro"))).toBe(false);
  expect(readFileSync(join(storage.appData(alice).root, id + ".loro.last-good"))).toEqual(
    readFileSync(join(records, id + ".loro.last-good")),
  );
  expect(readFileSync(join(storage.history.roots.servedRoot, "large.bin")).equals(large)).toBe(
    true,
  );
  expect(readFileSync(registry)).toEqual(reg);
  expect(readFileSync(intent)).toEqual(oldIntent);
  expect(readFileSync(join(published.folder, "index.html"), "utf8")).toBe("<main>two</main>");
  expect((await verifyReleases(profile, storage.publications.releases)).versions).toBe(2);
  for (const version of published.versions)
    expect(
      existsSync(join(storage.publications.releases, published.id, version.digest, "index.html")),
    ).toBe(true);
  for (const path of [storage.history.roots.sourceRoot, storage.history.roots.servedRoot])
    expect(readFileSync(join(path, "kept.bin"), "utf8")).toBe("captured");
  await expect(migrateProfile(profile, join(f.root, "wrong"))).rejects.toThrow("already managed");
}, 60000);

it("requires an explicit account for unlinked snapshots and never binds a partial set", async () => {
  const { profile, destination } = fixture();
  await seedRecords(profile, [alice, old]);
  await expect(migrateProfile(profile, destination)).rejects.toThrow("account");
  expect(existsSync(destination)).toBe(false);
  expect(Vault.attach(profile)).toBeUndefined();
  await expect(migrateProfile(profile, destination, { accounts: [old] })).resolves.toMatchObject({
    appAccounts: 2,
    appRows: 2,
  });
});

it("refuses a missing current snapshot even if the older recovery sibling decodes", async () => {
  const { profile, destination, records } = fixture();
  await seedRecords(profile, [alice]);
  const doc = join(records, appDataDocId("app", alice, appDataKeyHash(appKey)) + ".loro");
  rmSync(doc);
  await expect(planMigration(profile, destination)).rejects.toThrow("Missing current");
  await expect(migrateProfile(profile, destination)).rejects.toThrow("Missing current");
  writeFileSync(doc + ".last-good", "bad");
  await expect(migrateProfile(profile, destination)).rejects.toThrow("snapshot");
  expect(Vault.attach(profile)).toBeUndefined();
  expect(existsSync(destination)).toBe(false);
});

it.each(["bytes", "intent", "hidden", "registry"])(
  "refuses changed release %s without altering the profile",
  async (kind) => {
    const f = fixture();
    const app = await seedApp(f);
    if (kind === "bytes") writeFileSync(join(app.folder, "index.html"), "<main>old</main>");
    if (kind === "hidden") writeFileSync(join(app.folder, ".env"), "private");
    if (kind === "intent") {
      const intent = JSON.parse(readFileSync(f.intent, "utf8"));
      intent.artifacts[0].source.path = f.root;
      writeFileSync(f.intent, JSON.stringify(intent));
    }
    if (kind === "registry") writeFileSync(f.registry, "{");
    const before = readFileSync(f.registry);
    await expect(migrateProfile(f.profile, f.destination)).rejects.toThrow();
    expect(readFileSync(f.registry)).toEqual(before);
    expect(Vault.attach(f.profile)).toBeUndefined();
    expect(existsSync(f.destination)).toBe(false);
  },
);

it("excludes running writers, stale discovery, binding loss, links and overlapping destinations", async () => {
  const { profile, destination } = fixture();
  const release = enterDaemon(profile);
  try {
    await expect(migrateProfile(profile, destination)).rejects.toThrow("fieldd");
  } finally {
    release();
  }
  const marker = join(profile, "storage-migration.v1.lock");
  writeFileSync(marker, "another");
  expect(() => enterDaemon(profile)).toThrow();
  await expect(migrateProfile(profile, destination)).rejects.toThrow();
  expect(readFileSync(marker, "utf8")).toBe("another");
  rmSync(marker);
  const discovery = join(profile, ...LAYOUT.PRODUCT_JSON);
  mkdirSync(join(profile, ...LAYOUT.FIELDD_RUN_DIR), { recursive: true });
  writeFileSync(discovery, "{}");
  await expect(migrateProfile(profile, destination)).rejects.toThrow("Stop");
  rmSync(discovery);
  await expect(migrateProfile(profile, join(profile, "vault"))).rejects.toThrow("separate");
  const made = join(profile, ...LAYOUT.ARTIFACT_MADE_DIR);
  mkdirSync(made, { recursive: true });
  symlinkSync(profile, join(made, "outside"), "junction");
  await expect(migrateProfile(profile, destination)).rejects.toThrow("link");
  expect(existsSync(destination)).toBe(false);
  writeFileSync(join(profile, "storage-vault.required.json"), "{}");
  await expect(migrateProfile(profile, destination)).rejects.toThrow("already managed");
});

it("keeps the source authoritative after a staged verification failure", async () => {
  const { profile, destination, records } = fixture();
  await seedRecords(profile, [alice]);
  const app = join(records, `${appDataDocId("app", alice, appDataKeyHash(appKey))}.loro`);
  const before = readFileSync(app);
  const audit = vi
    .spyOn(documents, "verifyAppData")
    .mockRejectedValueOnce(new Error("injected audit failure"));
  try {
    await expect(migrateProfile(profile, destination)).rejects.toThrow("injected audit failure");
    expect(existsSync(destination)).toBe(true);
    expect(Vault.attach(profile)).toBeUndefined();
    expect(readFileSync(app)).toEqual(before);
    expect(existsSync(join(profile, "storage-migration.v1.lock"))).toBe(false);
  } finally {
    audit.mockRestore();
  }
});

it("does not accept an unverified History family", async () => {
  const { profile, destination } = fixture();
  mkdirSync(join(profile, ...LAYOUT.INDEX_DIR));
  writeFileSync(join(profile, ...LAYOUT.INDEX_DB), "broken");
  await expect(
    migrateProfile(profile, destination, { rosettadBin: join(profile, "missing") }),
  ).rejects.toThrow("Rosetta");
  expect(existsSync(destination)).toBe(false);
});

it.skipIf(!process.env["VF_MIGRATION_HISTORY_FIXTURE"])(
  "rebinds per-store ingestion receipts and verifies actual closed Rosetta data",
  async () => {
    const { profile, destination } = fixture();
    const index = join(profile, ...LAYOUT.INDEX_DIR);
    // A copied receipt is still bound to the fixture's original root.
    // Rebind only our private test copy before treating it as a real profile.
    const fixtureDir = process.env["VF_MIGRATION_HISTORY_FIXTURE"]!;
    const bin = process.env["FIELDD_ROSETTAD_BIN"]!;
    const args = (dir: string) => [
      "--db",
      join(dir, "rosetta.db"),
      "--enroll",
      join(dir, "enrollment.json"),
      "--json",
    ];
    const proof = JSON.parse(
      execFileSync(bin, ["verify-family", ...args(fixtureDir)], { encoding: "utf8" }),
    );
    cpSync(fixtureDir, index, { recursive: true });
    execFileSync(bin, ["rebind-family", ...args(index), "--expect-digest", proof.digest]);
    const before = readFileSync(
      join(index, "rosetta.db.stores", "profile-1", "store.db.ingestion.json"),
    );
    const result = await migrateProfile(profile, destination);
    expect(result.historyStores).toBeGreaterThanOrEqual(2);
    expect(
      readFileSync(join(index, "rosetta.db.stores", "profile-1", "store.db.ingestion.json")),
    ).toEqual(before);
    const vault = Vault.attach(profile)!;
    clean.push(() => vault.close());
    const stores = join(vault.dataset("history", "local").data, "rosetta.db.stores");
    for (const name of ["profile-1", "sparks"])
      expect(existsSync(join(stores, name, "store.db"))).toBe(true);
  },
  120000,
);
