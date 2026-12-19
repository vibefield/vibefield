import { createHash, randomUUID } from "node:crypto";
import { lstat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type StorageMeasurement, StorageUsageResult } from "@vibefield/contracts";
import { durableRename } from "@vibefield/logging";
import { directory, readSafe } from "./vault/migration-io";

// Local control data. No paths, volume names, account IDs or service keys.
// Take the first complete observation per UTC day, up to 30 days old.
const day = 86_400_000;
const limit = 31;
/** Kept in the profile's `fieldd/`. A reading of the profile leaves it out. */
export const STORAGE_SAMPLES_FILE = "storage-samples.v2.json";
const maxBytes = 192 * 1024;
type Sample = { time: number; scope: string; usage: StorageMeasurement };
type Series = { profile: Sample[]; vault: Sample[] };
const empty = (): Series => ({ profile: [], vault: [] });

export function measurementScope(...identity: string[]) {
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

function samples(input: unknown): Sample[] {
  if (!Array.isArray(input) || input.length > limit) return [];
  const rows: Sample[] = [];
  for (const item of input) {
    if (
      !item ||
      !Number.isSafeInteger(item.time) ||
      item.time < 0 ||
      typeof item.scope !== "string" ||
      !/^[a-f0-9]{64}$/.test(item.scope) ||
      (rows.length && item.time <= rows[rows.length - 1]!.time)
    )
      return [];
    const usage = StorageUsageResult.shape.profile.unwrap().parse(item.usage);
    if (
      usage.partial ||
      usage.categories.some((c) => c.partial) ||
      new Set(usage.categories.map((c) => c.kind)).size !== usage.categories.length ||
      usage.categories.reduce((n, c) => n + c.bytes, 0) !== usage.bytes
    )
      return [];
    rows.push({ scope: item.scope, time: item.time, usage });
  }
  return rows;
}

function observe(
  series: Sample[],
  time: number,
  scope: string,
  reading: StorageMeasurement | null,
): Sample[] {
  if (!reading || reading.partial || reading.categories.some((row) => row.partial)) return [];
  const last = series.at(-1);
  const recent =
    last && last.time < time && last.scope === scope && last.usage.basis === reading.basis
      ? series.filter(
          (s) => s.scope === scope && s.usage.basis === reading.basis && time - s.time <= 30 * day,
        )
      : [];
  const prior = recent[0];
  // Keep raw observations separate from user-facing deltas.
  if (!prior || Math.floor(recent.at(-1)!.time / day) !== Math.floor(time / day))
    recent.push({ time, scope, usage: structuredClone(reading) });
  if (prior) {
    reading.comparedAt = prior.time;
    reading.change = reading.bytes - prior.usage.bytes;
    const old = new Map(prior.usage.categories.map((c) => [c.kind, c.bytes]));
    for (const row of reading.categories) {
      row.change = row.bytes - (old.get(row.kind) ?? 0);
      old.delete(row.kind);
    }
    for (const [kind, bytes] of old) {
      if (bytes) reading.categories.push({ kind, bytes: 0, partial: false, change: -bytes });
    }
  }
  return recent.slice(-limit);
}

/** No profile creation, sync or log traffic. A failed history read/write
 * can never make a completed capacity or inventory scan unavailable. */
export function storageHistory(profile: string) {
  const dir = join(profile, "fieldd");
  const path = join(dir, STORAGE_SAMPLES_FILE);
  let saved: Series | undefined;
  return async (
    time: number,
    profileScope: string,
    local: StorageMeasurement | null,
    vaultScope: string,
    vault: StorageMeasurement | null,
  ) => {
    let parent: string | undefined;
    const identity = async () => {
      const st = await directory(dir);
      return st.dev + "/" + st.ino;
    };
    try {
      parent = await identity();
      if (!saved) {
        const json = JSON.parse((await readSafe(path, maxBytes, true)).toString("utf8"));
        saved = { profile: samples(json.profile), vault: samples(json.vault) };
      }
    } catch {
      /* No usable local history. */
    }
    const previous = saved ?? empty();
    saved = {
      profile: observe(previous.profile, time, profileScope, local),
      vault: observe(previous.vault, time, vaultScope, vault),
    };
    if (!parent) return;
    const body = JSON.stringify(saved);
    if (body === JSON.stringify(previous) || Buffer.byteLength(body) > maxBytes) return;
    const temp = path + "." + randomUUID() + ".tmp";
    let created = false;
    try {
      if ((await identity()) !== parent) return;
      const prior = await lstat(path).catch((e: NodeJS.ErrnoException) => {
        if (e.code === "ENOENT") return undefined;
        throw e;
      });
      if (prior && (!prior.isFile() || prior.nlink !== 1)) return;
      await writeFile(temp, body, { flag: "wx", mode: 0o600 });
      created = true;
      if ((await identity()) !== parent) return;
      await durableRename(temp, path);
    } catch {
      if (created && (await identity().catch(() => null)) === parent)
        await unlink(temp).catch(() => undefined);
    }
  };
}
