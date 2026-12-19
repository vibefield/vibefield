import {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { carriedName } from "../src/vault/carried";
import { legacyInventory } from "../src/vault/legacy-inventory";

const fixtures: string[] = [];
function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-inventory-")));
  fixtures.push(home);
  const profile = join(home, "profile");
  mkdirSync(profile);
  function put(name: string, body = "x") {
    const path = join(profile, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    return path;
  }
  return { home, profile, put };
}
afterEach(() => {
  for (const home of fixtures.splice(0)) rmSync(home, { recursive: true, force: true });
});

/** What a person set up, which an export carries from the profile. */
const SETUP = [
  "fieldd/settings/doc.loro",
  "native/config.ghostty",
  "agents/profiles.json",
  "agents/extensions/work.json",
  "agents/skills/work/review/SKILL.md",
  "sparks/a/session",
  "flows/daily.flow.js",
  "plugins/acme.kanban/config.json",
];

it("counts as a person's setup exactly the names an export carries from the profile", () => {
  for (const name of SETUP) expect(carriedName(`profile/${name}`, "file"), name).toBe(true);
  for (const name of [
    "agents/roots/work/session",
    "agents/sessions/run.json",
    "audit/log",
    "plugins/installed/config.json",
    "plugins/acme.kanban/work/config.json",
    "fieldd/sparks.key",
  ])
    expect(carriedName(`profile/${name}`, "file"), name).toBe(false);
});

it("inventories only the legacy user root without exposing names or changing the layout", async () => {
  const { home, profile, put } = fixture();
  const examples: Record<string, string[]> = {
    history: [
      "index/rosetta.db-wal",
      "index/rosetta.ledger/chunks",
      "index/rosetta.db.stores/profile-private-g2/store.db.search/db",
      "index/rosetta.db.stores/sparks/store.ledger",
    ],
    controls: [
      "index/enrollment.json",
      "index/marks.jsonl",
      "registries/field.published-apps.v1.json",
      "native/pairing",
      "audit/log",
      "agents/sessions/run.json",
      "agents/runs/claims/run",
      "agents/shims/launcher",
      "agents/run-ledger.json",
    ],
    publications: ["artifacts/published/app/digest/index.html"],
    previews: ["artifacts/previews/capture.png", "artifacts/made-previews/capture.png"],
    "history-exports": ["drive/import/a"],
    "captured-pages": ["artifacts/made/app/page.html"],
    boards: ["docs/.library/notes.loro"],
    "app-data": ["docs/.app-data/account/index.loro"],
    "browser-caches": [
      "browser/profiles/private/Cache/Cache_Data/page",
      "browser/profiles/private/GPUCache/index",
    ],
    "browser-profiles": [
      "browser/profiles/private/Cookies",
      "browser/profiles/private/Service Worker/CacheStorage/page",
    ],
    sparks: ["fieldd/sparks/a.json", "fieldd/spark-files/a"],
    agents: ["agents/roots/work/session", "agents/profiles/work/claude-0a1b2c3d/history"],
    setup: SETUP,
    diagnostics: ["crash/report", "vitals/captures/one", "fieldd/vitals/incidents/one"],
    other: [
      "mystery",
      "plugins/installed/acme.kanban/index.js",
      "plugins/installed/config.json",
      "plugins/catalog/config.json",
      "plugins/acme.kanban/work/config.json",
      "fieldd/sparks.key",
    ],
  };
  const paths = Object.values(examples).flat();
  for (const path of paths) put(path);
  writeFileSync(join(home, "outside"), "not in profile");
  const snapshot = () =>
    readdirSync(profile, { recursive: true, encoding: "utf8" }).map((name) => {
      const info = lstatSync(join(profile, name), { bigint: true });
      return [name, info.size, info.ctimeNs];
    });
  const before = snapshot();
  const report = await legacyInventory(profile);
  expect(report).toMatchObject({
    layout: "legacy",
    scope: "profile-only",
    partial: false,
    totals: { files: paths.length, logical: paths.length, unique: paths.length },
  });
  for (const [kind, names] of Object.entries(examples))
    expect(report.categories.find((row) => row.kind === kind)).toMatchObject({
      logical: names.length,
    });
  expect(JSON.stringify(report)).not.toContain("private");
  expect(report.volume.device).toBe(String(lstatSync(profile, { bigint: true }).dev));
  expect(snapshot()).toEqual(before);
});

it("counts cross-category hardlinks once, ignores directory links and reports partial coverage", async () => {
  const { home, profile, put } = fixture();
  const path = put("artifacts/published/a/file", "payload");
  mkdirSync(join(profile, "docs"));
  linkSync(path, join(profile, "docs", "alias"));
  const outside = join(home, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "secret"), "external content");
  symlinkSync(outside, join(profile, "escape"), "junction");
  symlinkSync(profile, join(profile, "loop"), "junction");
  const report = await legacyInventory(profile);
  expect(report).toMatchObject({
    partial: true,
    skipped: { links: 2 },
    totals: { files: 2, logical: 14, unique: 7 },
  });
  expect(report.categories.find((row) => row.kind === "boards")).toMatchObject({
    logical: 7,
    unique: 0,
  });
  expect(report.totals.allocated).toBe(
    process.platform === "win32" ? null : lstatSync(path).blocks * 512,
  );
});

it("refuses relative, absent, linked and bound profiles without opening a vault", async () => {
  const { home, profile, put } = fixture();
  const missing = join(home, "missing");
  const alias = join(home, "alias");
  symlinkSync(profile, alias, "junction");
  await expect(legacyInventory("relative")).rejects.toThrow();
  await expect(legacyInventory(missing)).rejects.toThrow();
  expect(existsSync(missing)).toBe(false);
  await expect(legacyInventory(alias)).rejects.toThrow();
  const binding = put("storage-vault.v1.json", "unreadable");
  await expect(legacyInventory(binding)).rejects.toThrow();
  await expect(legacyInventory(profile)).rejects.toThrow(/unbound/);
  expect(readdirSync(profile)).toEqual(["storage-vault.v1.json"]);
  rmSync(binding);
  const target = join(home, "target");
  mkdirSync(target);
  symlinkSync(target, binding, "junction");
  rmSync(target, { recursive: true });
  await expect(legacyInventory(profile)).rejects.toThrow(/unbound/);
});

it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "marks inaccessible entries as partial instead of reporting an empty profile",
  async () => {
    const { profile, put } = fixture();
    const directory = dirname(put("docs/.app-data/private"));
    chmodSync(directory, 0);
    try {
      const report = await legacyInventory(profile);
      expect(report).toMatchObject({ partial: true, skipped: { unreadable: 1 } });
      expect(report.categories.find((row) => row.kind === "app-data")?.partial).toBe(true);
    } finally {
      chmodSync(directory, 0o700);
    }
  },
);
