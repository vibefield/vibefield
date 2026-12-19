import { createHash, randomUUID } from "node:crypto";
import { lstat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  StorageCapacityResult,
  type StorageMeasurement,
  StorageUsageResult,
} from "@vibefield/contracts";
import { durableRename } from "@vibefield/logging";
import { directory, readSafe } from "./vault/migration-io";

// Local control data. No paths, volume names, account IDs or service keys.
// Take the first complete observation per UTC day, up to 30 days old. Beside the samples the file keeps what was last
// known: the vault's newest complete reading, for while its drive is away, and what the cache held.
const day = 86_400_000;
const limit = 31;
/** Kept in the profile's `fieldd/`. A reading of the profile leaves it out. */
export const STORAGE_SAMPLES_FILE = "storage-samples.v2.json";
const maxBytes = 192 * 1024;
type Sample = { time: number; scope: string; usage: StorageMeasurement };
const scopeHash = /^[a-f0-9]{64}$/;
export type StorageLast = {
  /** `identity`: which vault was read, a one-way hash as a sample's scope is. */
  vault: { identity: string; reading: NonNullable<StorageUsageResult["vaultLast"]> } | null;
  cache: StorageCapacityResult["cache"];
};
type Series = { profile: Sample[]; vault: Sample[]; last: StorageLast };
const empty = (): Series => ({ profile: [], vault: [], last: { vault: null, cache: null } });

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
      !scopeHash.test(item.scope) ||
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

function last(input: unknown): StorageLast {
  const kept = (input ?? {}) as {
    vault?: { identity?: unknown; reading?: unknown };
    cache?: unknown;
  };
  const reading = StorageUsageResult.shape.vaultLast.safeParse(kept.vault?.reading ?? undefined);
  const identity = kept.vault?.identity;
  const cache = StorageCapacityResult.shape.cache.safeParse(kept.cache);
  return {
    vault:
      reading.success && reading.data && typeof identity === "string" && scopeHash.test(identity)
        ? { identity, reading: reading.data }
        : null,
    cache: cache.success ? cache.data : null,
  };
}

/** No profile creation, sync or log traffic. A failed history read/write
 * can never make a completed capacity or inventory scan unavailable. */
export function storageHistory(profile: string) {
  const dir = join(profile, "fieldd");
  const path = join(dir, STORAGE_SAMPLES_FILE);
  let saved: Series | undefined;
  const identity = async () => {
    const st = await directory(dir);
    return st.dev + "/" + st.ino;
  };
  /** The folder's identity when the file can be kept there, after reading what it holds once. */
  async function load() {
    let parent: string | undefined;
    try {
      parent = await identity();
      if (!saved) {
        const json = JSON.parse((await readSafe(path, maxBytes, true)).toString("utf8"));
        saved = {
          profile: samples(json.profile),
          vault: samples(json.vault),
          last: last(json.last),
        };
      }
    } catch {
      /* No usable local history. */
    }
    return parent;
  }
  async function keep(parent: string | undefined, previous: Series, next: Series) {
    saved = next;
    if (!parent) return;
    const body = JSON.stringify(next);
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
  }
  /** One change at a time, in the order asked: what a clear forgets is never written back by a reading that was
   * being kept beside it. */
  let turn: Promise<unknown> = Promise.resolve();
  function inTurn<T>(change: () => Promise<T>): Promise<T> {
    const run = turn.then(change);
    turn = run.catch(() => undefined);
    return run;
  }
  return {
    /** Compares a reading with the oldest comparable one, keeps the day's first, and takes what the reading says
     * was last known: `known` replaces only what it names. `current` is asked when the reading's turn comes: a
     * reading that is no longer current (a clear overtook its walk) is compared with nothing and keeps nothing. */
    observe(
      time: number,
      profileScope: string,
      local: StorageMeasurement | null,
      vaultScope: string,
      vault: StorageMeasurement | null,
      known: Partial<StorageLast> = {},
      current: () => boolean = () => true,
    ) {
      return inTurn(async () => {
        const parent = await load();
        if (!current()) return;
        const previous = saved ?? empty();
        await keep(parent, previous, {
          profile: observe(previous.profile, time, profileScope, local),
          vault: observe(previous.vault, time, vaultScope, vault),
          last: { ...previous.last, ...known },
        });
      });
    },
    /** What was last known, read from the file once. Never a walk. */
    async last(): Promise<StorageLast> {
      await load();
      return (saved ?? empty()).last;
    },
    /** After a clear, what the cache held is no longer known until the next complete reading. */
    forgetCache() {
      return inTurn(async () => {
        const parent = await load();
        const previous = saved ?? empty();
        await keep(parent, previous, { ...previous, last: { ...previous.last, cache: null } });
      });
    },
  };
}
export type StorageHistory = ReturnType<typeof storageHistory>;
