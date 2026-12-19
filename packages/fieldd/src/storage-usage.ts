import {
  StorageCapacityResult,
  StorageCategory,
  type StorageMeasurement,
  StorageUsageResult,
} from "@vibefield/contracts";
import { measurementScope, storageHistory } from "./storage-history";
import { profileInventory } from "./vault/legacy-inventory";
import { directory } from "./vault/migration-io";
import { sampleVolume } from "./vault/storage";

type Storage = Pick<
  ReturnType<typeof import("./vault/adapters").storageFor>,
  "inventory" | "device"
> & { measurementIdentity?: () => string };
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

type Observation = Pick<Reading, "device" | "capacity"> | null;
function volumeRows(profile: Observation, vault: Observation, bound: boolean) {
  const volumes: StorageUsageResult["volumes"] = [];
  if (profile && vault && profile.device === vault.device) {
    volumes.push({ holds: "both", capacity: vault.capacity ?? profile.capacity, name: null });
  } else {
    volumes.push({ holds: "profile", capacity: profile?.capacity ?? null, name: null });
    if (bound) volumes.push({ holds: "vault", capacity: vault?.capacity ?? null, name: null });
  }

  return volumes;
}

// Keep this independent from the inventory promise. Even if a large category
// scan is in progress the desktop can check space without waiting for it.
export function storageCapacity(
  root: string,
  storage?: { observeVolume: () => ReturnType<typeof sampleVolume> },
) {
  let running: Promise<StorageCapacityResult> | undefined;
  async function observe(probe: () => ReturnType<typeof sampleVolume>): Promise<Observation> {
    try {
      const { device, total, free } = await probe();
      return { device, capacity: capacity(total, free) };
    } catch {
      return null;
    }
  }
  async function read() {
    const [profile, vault] = await Promise.all([
      observe(() => sampleVolume(root)),
      storage ? observe(() => storage.observeVolume()) : null,
    ]);
    return StorageCapacityResult.parse({
      measuredAt: Date.now(),
      volumes: volumeRows(profile, vault, !!storage),
      cache: null,
    });
  }
  return () => {
    running ??= read().finally(() => {
      running = undefined;
    });
    return running;
  };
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
  const basis =
    process.platform === "win32" || datasets.some((row) => row.allocated === null)
      ? "logical"
      : "allocated";
  return {
    scope: measurementScope(device, identity ?? ""),
    device,
    capacity: capacity(space.total, space.free, space.available === 0 || space.low),
    usage: measure(
      basis,
      datasets.map((row) => ({ kind: row.kind, bytes: row[basis] ?? row.logical })),
    ),
  };
}

// The page starts one scan when opened. Parallel windows share one scan.
// No periodic filesystem crawl. A failed owner never suppresses the other.
export function storageUsage(root: string, storage?: Storage) {
  const compare = storageHistory(root);
  let running: Promise<StorageUsageResult> | undefined;
  async function read(): Promise<StorageUsageResult> {
    const [profile, vault] = await Promise.all([
      profileReading(root).catch(() => null),
      storage ? vaultReading(storage).catch(() => null) : null,
    ]);
    const measuredAt = Date.now();
    await compare(
      measuredAt,
      measurementScope(profile?.scope ?? "", storage ? "bound" : "legacy"),
      profile?.usage ?? null,
      vault?.scope ?? "",
      vault?.usage ?? null,
    );
    const volumes = volumeRows(profile, vault, !!storage);
    return StorageUsageResult.parse({
      measuredAt,
      profile: profile?.usage ?? null,
      ...(storage ? { vault: vault?.usage ?? null } : {}),
      volumes,
    });
  }
  return () => {
    running ??= read().finally(() => {
      running = undefined;
    });
    return running;
  };
}
