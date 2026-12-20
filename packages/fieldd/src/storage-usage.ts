import { readdir, readlink, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  StorageCapacityResult,
  StorageCategory,
  type StorageMeasurement,
  StorageUsageResult,
  storagePartOf,
} from "@vibefield/contracts";
import { measurementScope, type StorageHistory, storageHistory } from "./storage-history";
import { HISTORY_FOLDERS } from "./vault/adapters";
import { profileInventory } from "./vault/legacy-inventory";
import { directory } from "./vault/migration-io";
import { sampleVolume, type TreeSize } from "./vault/storage";

type Bound = ReturnType<typeof import("./vault/adapters").storageFor>;
type Storage = Pick<Bound, "inventory" | "device"> &
  Partial<Pick<Bound, "measurementIdentity" | "root" | "instanceId" | "moves">>;
type Volume = StorageUsageResult["volumes"][number]["capacity"];
type Row = StorageMeasurement["categories"][number];
type Reading = { scope: string; device: string; capacity: Volume; usage: StorageMeasurement };

function capacity(total: number | null, free: number | null, low = false): Volume {
  if (
    !total ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    free === null ||
    !Number.isSafeInteger(free) ||
    free < 0 ||
    free > total
  )
    return null;
  // Warn before the smaller write reserve is reached. Keep tiny volumes usable.
  return { total, free, low: low || free <= Math.min(2 * 2 ** 30, Math.ceil(total * 0.05)) };
}

/** What a drive's name is read from. A test hands in its own. */
export type DriveHost = {
  platform: NodeJS.Platform;
  /** The device a path is on, or undefined when it cannot be read. */
  device(path: string): Promise<string | undefined>;
  /** The names in `/Volumes` that are links, each with where it leads. */
  links(): Promise<[name: string, target: string][]>;
};
const VOLUMES = "/Volumes";
const HOST: DriveHost = {
  platform: process.platform,
  device: (path) =>
    stat(path, { bigint: true }).then(
      (found) => String(found.dev),
      () => undefined,
    ),
  links: async () => {
    const found: [string, string][] = [];
    for (const name of await readdir(VOLUMES).catch(() => []))
      await readlink(join(VOLUMES, name)).then(
        (target) => found.push([name, target]),
        () => undefined, // a mounted drive is a folder, not a link
      );
    return found;
  },
};
const named = (name: string | undefined) =>
  name !== undefined && name.length >= 1 && name.length <= 255 ? name : null;

/** The name of the drive mounted at `/Volumes/<name>`, read from a path alone: nothing is opened, so a vault's root
 * says its drive's name while the drive is away. Undefined for a path anywhere else. */
function mountedName(path: string, host: DriveHost) {
  const [, volumes, name] = path.split("/");
  return host.platform === "darwin" && `/${volumes}` === VOLUMES && name ? name : undefined;
}
/** The startup disk's name: macOS lists it in `/Volumes` as a link to `/`. */
async function startupName(host: DriveHost) {
  if (host.platform !== "darwin") return undefined;
  return (await host.links()).find(([, target]) => target === "/")?.[0];
}

/**
 * A drive's display name, from where a folder is, or null. macOS only: no other platform is read.
 * Inferred from the mount point, never asked of the system: a drive mounted beside another of its name reads as
 * `<name> 1` here, and Finder shows it as `<name>`. A folder outside `/Volumes` is named for the startup disk only when
 * it is on the startup disk's own device or its data volume's.
 */
export async function driveName(path: string, host: DriveHost = HOST): Promise<string | null> {
  const mounted = mountedName(path, host);
  if (mounted !== undefined) return named(mounted);
  if (host.platform !== "darwin") return null;
  const device = await host.device(path);
  if (device === undefined) return null;
  for (const root of ["/", "/System/Volumes/Data"])
    if ((await host.device(root)) === device) return named(await startupName(host));
  return null;
}

type Names = { profile: string | null; vault: string | null };
async function driveNames(root: string, storage: { root?: string } | undefined, host: DriveHost) {
  const [profile, vault] = await Promise.all([
    driveName(root, host),
    storage?.root === undefined ? null : driveName(storage.root, host),
  ]);
  return { profile, vault };
}

/** How many clears of the cache have ended. A reading notes it as it begins. One a clear overtook saw part of the
 * drive before the clear and part after: it is handed to nobody who asks after that clear, and it keeps nothing. */
export type Clears = { ended: number };

/** One reading at a time, shared by those who ask while it runs, but never one that began before the last clear. */
function shared<T>(clears: Clears, read: (began: number) => Promise<T>) {
  let running: { began: number; reading: Promise<T> } | undefined;
  return () => {
    if (running?.began !== clears.ended) {
      const began = clears.ended;
      const reading: Promise<T> = read(began).finally(() => {
        if (running?.reading === reading) running = undefined;
      });
      running = { began, reading };
    }
    return running.reading;
  };
}

type Observation = Pick<Reading, "device" | "capacity"> | null;
function volumeRows(profile: Observation, vault: Observation, bound: boolean, names: Names) {
  const volumes: StorageUsageResult["volumes"] = [];
  if (profile && vault && profile.device === vault.device) {
    volumes.push({
      holds: "both",
      capacity: vault.capacity ?? profile.capacity,
      name: names.vault ?? names.profile,
    });
  } else {
    volumes.push({ holds: "profile", capacity: profile?.capacity ?? null, name: names.profile });
    if (bound)
      volumes.push({ holds: "vault", capacity: vault?.capacity ?? null, name: names.vault });
  }

  return volumes;
}

// Keep this independent from the inventory promise. Even if a large category
// scan is in progress the desktop can check space without waiting for it.
// `history`: the one the report writes to, so the check says what the cache held at the last complete reading.
export function storageCapacity(
  root: string,
  storage?: { observeVolume: () => ReturnType<typeof sampleVolume>; root?: string },
  history: StorageHistory = storageHistory(root),
  host: DriveHost = HOST,
  clears: Clears = { ended: 0 },
) {
  async function observe(probe: () => ReturnType<typeof sampleVolume>): Promise<Observation> {
    try {
      const { device, total, free } = await probe();
      return { device, capacity: capacity(total, free) };
    } catch {
      return null;
    }
  }
  async function read() {
    const [profile, vault, names, known] = await Promise.all([
      observe(() => sampleVolume(root)),
      storage ? observe(() => storage.observeVolume()) : null,
      driveNames(root, storage, host),
      history.last(),
    ]);
    return StorageCapacityResult.parse({
      measuredAt: Date.now(),
      volumes: volumeRows(profile, vault, !!storage, names),
      cache: known.cache,
    });
  }
  return shared(clears, read);
}

function measure(
  basis: StorageMeasurement["basis"],
  input: { kind: string; bytes: number; partial?: boolean }[],
  partial = false,
): StorageMeasurement {
  const rows = new Map<StorageCategory, Row>();
  let bytes = 0;
  for (const item of input) {
    if (!Number.isSafeInteger(item.bytes) || item.bytes < 0) throw new Error("Unknown size");
    const parsed = StorageCategory.safeParse(item.kind);
    const kind = parsed.success ? parsed.data : "other";
    const row = rows.get(kind) ?? { kind, bytes: 0, partial: false, change: null };
    row.bytes += item.bytes;
    row.partial ||= !!item.partial;
    rows.set(kind, row);
    bytes += item.bytes;
    if (!Number.isSafeInteger(bytes)) throw new Error("Unknown total");
  }
  return {
    basis,
    bytes,
    partial,
    comparedAt: null,
    change: null,
    categories: [...rows.values()].sort(
      (a, b) => b.bytes - a.bytes || a.kind.localeCompare(b.kind),
    ),
  };
}

async function profileReading(root: string): Promise<Reading> {
  const start = await directory(root);
  const { volume, totals, partial, categories } = await profileInventory(root);
  const end = await directory(root);
  if (start.dev !== end.dev || start.ino !== end.ino)
    throw new Error("Profile changed during inventory");
  const basis =
    totals.allocated !== null ? "allocated" : totals.unique !== null ? "unique" : "logical";
  const usage = measure(
    basis,
    categories.map((row) => ({
      kind: row.kind,
      bytes: row[basis] ?? Number.NaN,
      partial: row.partial,
    })),
    partial,
  );
  return {
    scope: measurementScope(volume.device, String(start.ino)),
    device: volume.device,
    capacity: capacity(volume.total, volume.free),
    usage,
  };
}

async function vaultReading(storage: Storage): Promise<Reading> {
  const device = storage.device();
  const identity = storage.measurementIdentity?.();
  const { space, datasets } = await storage.inventory();
  if (device !== storage.device() || identity !== storage.measurementIdentity?.())
    throw new Error("Volume changed");
  // Where the platform does not say the space a file takes (Windows), its length, with a hard link counted once: never
  // the bytes every path names, which would charge an export's page beside the History data it links to.
  const basis =
    process.platform === "win32" || datasets.some((row) => row.allocated === null)
      ? "unique"
      : "allocated";
  const bytes = (size: TreeSize | undefined) => (size ? (size[basis] ?? size.logical) : 0);
  return {
    scope: measurementScope(device, identity ?? ""),
    device,
    capacity: capacity(space.total, space.free, space.available === 0 || space.low),
    usage: measure(
      basis,
      // A dataset's working files are cache, and so are the pages History makes again from its sessions. An export's
      // page is a link to what History's data holds already, which the inventory charged to the data.
      datasets.flatMap((row) => {
        const { derived, work } = row.areas;
        const history = row.kind === "history";
        const pages = history ? bytes(derived.within[HISTORY_FOLDERS.captured]) : 0;
        const exports = history ? bytes(work.within[HISTORY_FOLDERS.exports]) : 0;
        return [
          { kind: row.kind, bytes: bytes(row) - bytes(work) - pages },
          { kind: "captured-pages", bytes: pages },
          { kind: "history-exports", bytes: exports },
          { kind: "temporary", bytes: bytes(work) - exports },
        ];
      }),
    ),
  };
}

/** What the cache holds by one reading, or undefined when a part of it was not measured. */
function cacheOf(
  profile: StorageMeasurement | null,
  vault: StorageMeasurement | null,
  bound: boolean,
) {
  if (!profile || (bound && !vault)) return undefined;
  let bytes = 0;
  for (const [side, usage] of [
    ["profile", profile],
    ["vault", vault],
  ] as const)
    for (const row of usage?.categories ?? []) {
      if (storagePartOf(side, row.kind, bound) !== "cache") continue;
      if (row.partial) return undefined;
      bytes += row.bytes;
    }
  return bytes;
}

/** A moved vault's old copy, from the profile's move records: the ones whose copy can still be removed. The record
 * says what the copy held when the move was verified. Nothing of the old place is opened: its drive's name is read
 * from its path, and a place outside `/Volumes` is taken to be on the startup disk. */
async function retainedCopy(
  profile: string,
  storage: Storage,
  host: DriveHost,
): Promise<NonNullable<StorageUsageResult["retained"]> | null> {
  try {
    let bytes = 0;
    const drives = new Set<string | null>();
    for (const move of (await storage.moves?.(profile)) ?? []) {
      if (!("source" in move) || move.originalBytes === undefined) continue;
      if (!move.actions.includes("plan-retire")) continue;
      bytes += move.originalBytes;
      drives.add(named(mountedName(move.source, host) ?? (await startupName(host))));
    }
    const [drive] = drives;
    return drives.size ? { bytes, drive: drives.size === 1 && drive ? drive : null } : null;
  } catch {
    return null;
  }
}

// The page starts one scan when opened. Parallel windows share one scan.
// No periodic filesystem crawl. A failed owner never suppresses the other.
export function storageUsage(
  root: string,
  storage?: Storage,
  history: StorageHistory = storageHistory(root),
  host: DriveHost = HOST,
  clears: Clears = { ended: 0 },
) {
  async function read(began: number): Promise<StorageUsageResult> {
    const [profile, vault, names, retained] = await Promise.all([
      profileReading(root).catch(() => null),
      storage ? vaultReading(storage).catch(() => null) : null,
      driveNames(root, storage, host),
      storage ? retainedCopy(root, storage, host) : null,
    ]);
    const measuredAt = Date.now();
    // Which vault a kept reading is of. Its incarnation is known while its drive is away.
    const identity = measurementScope(storage?.instanceId ?? "");
    const cache = cacheOf(profile?.usage ?? null, vault?.usage ?? null, !!storage);
    const reading = vault && {
      measuredAt,
      bytes: vault.usage.bytes,
      categories: vault.usage.categories.map((row) => ({ ...row, change: null })),
    };
    await history.observe(
      measuredAt,
      measurementScope(profile?.scope ?? "", storage ? "bound" : "legacy"),
      profile?.usage ?? null,
      vault?.scope ?? "",
      vault?.usage ?? null,
      {
        ...(reading ? { vault: { identity, reading } } : {}),
        ...(cache === undefined ? {} : { cache: { bytes: cache, measuredAt } }),
      },
      () => clears.ended === began,
    );
    const kept = storage && !vault ? (await history.last()).vault : null;
    return StorageUsageResult.parse({
      measuredAt,
      profile: profile?.usage ?? null,
      ...(storage
        ? {
            vault: vault?.usage ?? null,
            vaultLast: kept?.identity === identity ? kept.reading : null,
            retained,
          }
        : {}),
      volumes: volumeRows(profile, vault, !!storage, names),
    });
  }
  return shared(clears, read);
}

/** The report's doors over one samples store, so the fast check says what the last complete reading found. */
export function storageReports(root: string, storage?: Storage & Pick<Bound, "observeVolume">) {
  const history = storageHistory(root);
  const clears: Clears = { ended: 0 };
  return {
    capacity: storageCapacity(root, storage, history, HOST, clears),
    usage: storageUsage(root, storage, history, HOST, clears),
    /** A clear of the cache has ended. What the cache held is not known until a reading that begins from here on
     * ends: a walk already running is overtaken, and whoever asks next gets a walk of their own. */
    cleared: () => {
      clears.ended++;
      return history.forgetCache();
    },
  };
}
