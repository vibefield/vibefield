import { join } from "node:path";
import { measurementScope } from "../storage-history";
import { readSafe } from "./migration-io";

// THE VAULT'S SIZE WHEN IT WAS LAST MEASURED (2026-12-19), for while its drive is away. Settings → Storage keeps its
// newest complete reading of the vault in the profile, in its samples file, under `last.vault`: which vault it was of,
// as a one-way hash, and the reading. This only reads it: nothing here measures or writes, and a profile that was
// never measured has none.

const file = "storage-samples.v2.json";
const maxBytes = 192 * 1024;
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export type VaultSize = { time: number; bytes: number };

/** The last complete reading of the vault whose incarnation is `instance`, or null when there is none to say:
 * no file, a file of another shape, or a reading of another vault. */
export async function lastVaultSize(profile: string, instance: string): Promise<VaultSize | null> {
  try {
    const path = join(profile, "fieldd", file);
    const kept = JSON.parse((await readSafe(path, maxBytes, true)).toString("utf8"))?.last?.vault;
    if (typeof instance !== "string" || !instance || kept?.identity !== measurementScope(instance))
      return null;
    const { measuredAt, bytes } = kept.reading ?? {};
    return count(measuredAt) && count(bytes) ? { time: measuredAt, bytes } : null;
  } catch {
    return null;
  }
}
