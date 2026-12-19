import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { METHODS } from "../src/methods";
import { PEER_FIELDD_SCOPES, TAILNET_SCOPES } from "../src/registries";
import {
  STORAGE_CACHE_CLEARS,
  STORAGE_PARTS,
  STORAGE_TILES,
  StorageCacheClearParams,
  StorageCacheClearResult,
  StorageCacheKind,
  StorageCapacityResult,
  StorageCategory,
  StorageDetailParams,
  StorageDetailResult,
  StorageUsageResult,
  storagePartOf,
  storageTileOf,
} from "../src/storage-usage";

// Settings → Storage (2026-12-19) — the shapes the daemon and the page both parse (EL9): the report with a drive's
// name, a vault's last reading and a moved vault's old copy; the fast check's cache figure; the grouping into three
// parts; one part's detail; the cache's clear. What fieldd answers is fieldd's (`storage-usage.test.ts` there).

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
// biome-ignore lint/suspicious/noExplicitAny: a fixture is any JSON, read and edited by each case
const fixture = (name: string): any =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

describe("the doors", () => {
  const row = (method: string) => {
    const def = METHODS.find((m) => m.method === method);
    return def && { scope: def.scope, idempotent: def.idempotent, locality: def.locality };
  };

  it("are the desktop's own: settings.manage, local, and only the clear is not idempotent", () => {
    for (const method of ["storage.capacity", "storage.usage", "storage.detail"])
      expect(row(method)).toEqual({
        scope: "settings.manage",
        idempotent: true,
        locality: "local",
      });
    expect(row("storage.cache.clear")).toEqual({
      scope: "settings.manage",
      idempotent: false,
      locality: "local",
    });
    for (const scopes of [TAILNET_SCOPES, PEER_FIELDD_SCOPES])
      expect(scopes).not.toContain("settings.manage");
  });
});

describe("the report", () => {
  it("names each drive, and keeps a vault's name while its drive is away", () => {
    const measured = StorageUsageResult.parse(fixture("storage-usage.valid"));
    expect(measured.volumes.map((v) => v.name)).toEqual(["Macintosh HD", "Studio SSD"]);
    const away = StorageUsageResult.parse(fixture("storage-usage.away"));
    expect(away.vault).toBeNull();
    expect(away.volumes[1]).toEqual({ holds: "vault", capacity: null, name: "Studio SSD" });
    expect(away.vaultLast?.bytes).toBe(
      away.vaultLast?.categories.reduce((sum, c) => sum + c.bytes, 0),
    );
  });

  it("requires a name on every drive, null where there is none, and refuses a path-sized one", () => {
    const report = fixture("storage-usage.unbound");
    expect(StorageUsageResult.parse(report).volumes[0]?.name).toBeNull();
    delete report.volumes[0].name;
    expect(StorageUsageResult.safeParse(report).success).toBe(false);
    for (const name of ["", "x".repeat(256)]) {
      report.volumes[0].name = name;
      expect(StorageUsageResult.safeParse(report).success).toBe(false);
    }
  });

  it("carries a moved vault's old copy as a size and a drive's name alone", () => {
    const moved = StorageUsageResult.parse(fixture("storage-usage.moved"));
    expect(moved.retained).toEqual({ bytes: 51_800_000_000, drive: "Macintosh HD" });
    const extra = fixture("storage-usage.moved");
    extra.retained.root = "/Volumes/Old/VibeField";
    expect(StorageUsageResult.safeParse(extra).success).toBe(false);
  });

  it("stays strict: an unknown kind, an unknown field and a third drive are refused", () => {
    const unknownKind = fixture("storage-usage.valid");
    unknownKind.vault.categories[0].kind = "datasets";
    expect(StorageUsageResult.safeParse(unknownKind).success).toBe(false);
    const extra = fixture("storage-usage.valid");
    extra.path = "/Users/someone";
    expect(StorageUsageResult.safeParse(extra).success).toBe(false);
    const drives = fixture("storage-usage.valid");
    drives.volumes.push(drives.volumes[0]);
    expect(StorageUsageResult.safeParse(drives).success).toBe(false);
  });
});

describe("the fast check", () => {
  it("says what the cache held at the last complete reading, or null", () => {
    const known = StorageCapacityResult.parse(fixture("storage-capacity.valid"));
    expect(known.cache).toEqual({ bytes: 10_146_000_000, measuredAt: 1_797_768_000_000 });
    expect(StorageCapacityResult.parse(fixture("storage-capacity.unmeasured")).cache).toBeNull();
  });

  it("carries the drives and the cache figure only", () => {
    expect(Object.keys(StorageCapacityResult.shape).sort()).toEqual([
      "cache",
      "measuredAt",
      "volumes",
    ]);
    const missing = fixture("storage-capacity.valid");
    delete missing.cache;
    expect(StorageCapacityResult.safeParse(missing).success).toBe(false);
    const walked = fixture("storage-capacity.valid");
    walked.profile = null;
    expect(StorageCapacityResult.safeParse(walked).success).toBe(false);
  });
});

describe("the grouping", () => {
  const kinds = StorageCategory.options;

  it("puts every kind in exactly one tile of one part", () => {
    const placed = STORAGE_PARTS.flatMap((part) =>
      Object.values<readonly StorageCategory[]>(STORAGE_TILES[part]).flat(),
    );
    expect([...placed].sort()).toEqual([...kinds].sort());
    expect(new Set(placed).size).toBe(placed.length);
  });

  it("gives every row a part and a tile that exists, on either side, bound or not", () => {
    for (const side of ["profile", "vault"] as const)
      for (const bound of [true, false])
        for (const kind of kinds) {
          const at = storageTileOf(side, kind, bound);
          expect(STORAGE_PARTS).toContain(at.part);
          expect(Object.keys(STORAGE_TILES[at.part])).toContain(at.tile);
          expect(storagePartOf(side, kind, bound)).toBe(at.part);
        }
  });

  it("reads a vault's own kinds and its cache from the vault's side", () => {
    expect(storageTileOf("vault", "history", true)).toEqual({ part: "vault", tile: "history" });
    expect(storageTileOf("vault", "publications", true)).toEqual({
      part: "vault",
      tile: "published",
    });
    for (const kind of ["app-data", "plugins", "flows"] as const)
      expect(storageTileOf("vault", kind, true)).toEqual({ part: "vault", tile: "appdata" });
    expect(storageTileOf("vault", "captured-pages", true)).toEqual({
      part: "cache",
      tile: "captured",
    });
    // an export goes with the page made from it; every other working file is temporary
    expect(storageTileOf("vault", "history-exports", true)).toEqual({
      part: "cache",
      tile: "captured",
    });
    expect(storageTileOf("vault", "temporary", true)).toEqual({ part: "cache", tile: "temporary" });
    // a kind the profile keeps for itself has no tile on the vault's side
    expect(storageTileOf("vault", "other", true)).toEqual({ part: "vault", tile: "appdata" });
  });

  it("counts what a bound profile still holds of the vault's kinds with VibeField's own files", () => {
    for (const kind of [
      "history",
      "publications",
      "app-data",
      "boards",
      "sparks",
      "flows",
      "plugins",
      "captured-pages",
      "history-exports",
      "temporary",
    ] as const)
      expect(storageTileOf("profile", kind, true)).toEqual({ part: "prefs", tile: "own" });
    // what the profile keeps for itself stays where it is
    expect(storageTileOf("profile", "agents", true)).toEqual({ part: "prefs", tile: "agents" });
    expect(storageTileOf("profile", "setup", true)).toEqual({ part: "prefs", tile: "setup" });
    expect(storageTileOf("profile", "browser-caches", true)).toEqual({
      part: "cache",
      tile: "browser",
    });
    expect(storageTileOf("profile", "previews", true)).toEqual({ part: "cache", tile: "previews" });
    expect(storageTileOf("profile", "diagnostics", true)).toEqual({ part: "cache", tile: "logs" });
  });

  it("groups a profile with no vault by kind", () => {
    expect(storageTileOf("profile", "history", false)).toEqual({ part: "vault", tile: "history" });
    expect(storageTileOf("profile", "boards", false)).toEqual({ part: "vault", tile: "boards" });
    expect(storageTileOf("profile", "captured-pages", false)).toEqual({
      part: "cache",
      tile: "captured",
    });
    expect(storageTileOf("profile", "history-exports", false)).toEqual({
      part: "cache",
      tile: "captured",
    });
  });

  it("gives each cache tile one kind to clear, and the browser's none", () => {
    expect(Object.keys(STORAGE_CACHE_CLEARS).sort()).toEqual(
      Object.keys(STORAGE_TILES.cache).sort(),
    );
    const kinds = Object.values(STORAGE_CACHE_CLEARS).filter((kind) => kind !== null);
    expect([...kinds].sort()).toEqual([...StorageCacheKind.options].sort());
    expect(STORAGE_CACHE_CLEARS.browser).toBeNull();
    // a tile's clear is named for a kind the tile holds
    for (const [tile, kind] of Object.entries(STORAGE_CACHE_CLEARS)) {
      if (kind === null) continue;
      const held: readonly string[] = STORAGE_TILES.cache[tile as keyof typeof STORAGE_TILES.cache];
      expect(held, tile).toContain(kind);
    }
  });

  it("sums the fixture's cache to the fast check's figure", () => {
    const report = StorageUsageResult.parse(fixture("storage-usage.valid"));
    const cache = (side: "profile" | "vault") =>
      (report[side]?.categories ?? [])
        .filter((c) => storagePartOf(side, c.kind, true) === "cache")
        .reduce((sum, c) => sum + c.bytes, 0);
    expect(cache("profile") + cache("vault")).toBe(fixture("storage-capacity.valid").cache.bytes);
  });
});

describe("one part's detail", () => {
  it("asks for the profile's part or the vault's, never the cache's", () => {
    expect(StorageDetailParams.safeParse({ part: "prefs" }).success).toBe(true);
    expect(StorageDetailParams.safeParse({ part: "vault" }).success).toBe(true);
    expect(StorageDetailParams.safeParse({ part: "cache" }).success).toBe(false);
    expect(StorageDetailParams.safeParse({ part: "vault", path: "/x" }).success).toBe(false);
    expect(StorageDetailParams.safeParse({}).success).toBe(false);
  });

  it("lists agents by Agent Profile and the parts of a person's setup", () => {
    const prefs = StorageDetailResult.parse(fixture("storage-detail.prefs"));
    if (prefs.part !== "prefs") throw new Error("expected the profile's part");
    expect(prefs.agents?.[0]).toEqual({
      provider: "claude",
      profileSet: "work",
      bytes: 6_100_000_000,
    });
    expect(Object.keys(prefs.setup ?? {}).sort()).toEqual([
      "flows",
      "profiles",
      "settings",
      "skills",
      "sparkFolders",
    ]);
  });

  it("keeps not measured apart from none: every list of the vault's part may be null", () => {
    const unmeasured = StorageDetailResult.parse(fixture("storage-detail.vault-unmeasured"));
    if (unmeasured.part !== "vault") throw new Error("expected the vault's part");
    expect(unmeasured.apps).toBeNull();
    expect(unmeasured.unshownPictures).toBeNull();
    expect(unmeasured.boards).toEqual([]);
    expect(unmeasured.pictures).toBeNull();
    for (const list of [
      "apps",
      "boards",
      "pictures",
      "unshownPictures",
      "sparks",
      "appData",
      "plugins",
    ]) {
      const missing = fixture("storage-detail.vault");
      delete missing[list];
      expect(StorageDetailResult.safeParse(missing).success, list).toBe(false);
    }
  });

  it("lists a board by its own document, and the boards' pictures as one total", () => {
    const vault = StorageDetailResult.parse(fixture("storage-detail.vault"));
    if (vault.part !== "vault") throw new Error("expected the vault's part");
    expect(vault.boards?.[0]).toEqual({
      boardId: "01JF8Z4A1B2C3D4E5F6G7H8J9K",
      bytes: 5_200_000,
      pictures: null,
    });
    expect(vault.pictures).toEqual({ count: 410, bytes: 690_000_000 });
    expect(vault.unshownPictures).toBeNull();
    // how many pictures a board shows is said as a count where it is known, and never left out
    const known = fixture("storage-detail.vault");
    known.boards[0].pictures = 140;
    known.unshownPictures = { count: 31, bytes: 64_000_000 };
    expect(StorageDetailResult.safeParse(known).success).toBe(true);
    const missing = fixture("storage-detail.vault");
    delete missing.boards[0].pictures;
    expect(StorageDetailResult.safeParse(missing).success).toBe(false);
  });

  it("says how many of an app's versions are old as a count, on every row", () => {
    const vault = StorageDetailResult.parse(fixture("storage-detail.vault"));
    if (vault.part !== "vault") throw new Error("expected the vault's part");
    expect(vault.apps?.map((app) => [app.versions, app.oldVersions])).toEqual([
      [20, 12],
      [3, 0],
    ]);
    const missing = fixture("storage-detail.vault");
    delete missing.apps[0].oldVersions;
    expect(StorageDetailResult.safeParse(missing).success).toBe(false);
    const sized = fixture("storage-detail.vault");
    sized.apps[0].oldBytes = 1;
    expect(StorageDetailResult.safeParse(sized).success).toBe(false);
  });

  it("names things by id and refuses a path beside one", () => {
    const withPath = fixture("storage-detail.vault");
    withPath.boards[0].path = "/Volumes/Studio SSD/boards";
    expect(StorageDetailResult.safeParse(withPath).success).toBe(false);
    const badId = fixture("storage-detail.vault");
    badId.sparks[0].sparkId = "../records";
    expect(StorageDetailResult.safeParse(badId).success).toBe(false);
  });
});

describe("the cache's clear", () => {
  it("takes one to four of fieldd's kinds; the browser's cache is not one of them", () => {
    expect(StorageCacheKind.options).toEqual([
      "previews",
      "captured-pages",
      "temporary",
      "diagnostics",
    ]);
    expect(StorageCacheClearParams.safeParse({ kinds: ["previews"] }).success).toBe(true);
    expect(StorageCacheClearParams.safeParse({ kinds: StorageCacheKind.options }).success).toBe(
      true,
    );
    expect(StorageCacheClearParams.safeParse({ kinds: [] }).success).toBe(false);
    expect(StorageCacheClearParams.safeParse({ kinds: ["browser-caches"] }).success).toBe(false);
    expect(StorageCacheClearParams.safeParse({ kinds: ["previews"], path: "/x" }).success).toBe(
      false,
    );
  });

  it("says per kind whether all of it went, and what left the drive or null", () => {
    const answer = StorageCacheClearResult.parse(fixture("storage-cache-clear.valid"));
    expect(answer.cleared.map((c) => c.state)).toEqual([
      "cleared",
      "partly",
      "unavailable",
      "cleared",
    ]);
    expect(answer.cleared[2]?.freed).toBeNull();
    const wrong = fixture("storage-cache-clear.valid");
    wrong.cleared[0].state = "in-use";
    expect(StorageCacheClearResult.safeParse(wrong).success).toBe(false);
  });
});
