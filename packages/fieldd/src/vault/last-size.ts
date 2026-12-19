import { randomUUID } from "node:crypto";
import { lstat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { durableRename } from "@vibefield/logging";
import { directory, readSafe } from "./migration-io";

// THE VAULT'S SIZE WHEN IT WAS LAST MEASURED (2026-12-19). Kept in the profile, so it can be said while the vault's
// drive is away: one number and its time, for one vault by its id. No path and no drive's name. Settings → Storage
// writes it at each complete measurement of the vault; nothing measures for it, and a profile that was never measured
// holds none.

const file = "vault-size.v1.json";
const maxBytes = 512;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export type VaultSize = { time: number; bytes: number };

/** Never throws: a size that could not be kept leaves the measurement that produced it whole. */
export async function rememberVaultSize(profile: string, vault: string, size: VaultSize) {
  if (!uuid.test(vault) || !count(size.time) || !count(size.bytes)) return;
  const dir = join(profile, "fieldd");
  const path = join(dir, file);
  const temp = path + "." + randomUUID() + ".tmp";
  let created = false;
  try {
    const parent = await directory(dir);
    const prior = await lstat(path).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return undefined;
      throw e;
    });
    if (prior && (!prior.isFile() || prior.nlink !== 1)) return;
    const body = JSON.stringify({ version: 1, vault, time: size.time, bytes: size.bytes });
    await writeFile(temp, body, { flag: "wx", mode: 0o600 });
    created = true;
    const now = await directory(dir);
    if (now.dev !== parent.dev || now.ino !== parent.ino) throw new Error("Profile changed");
    await durableRename(temp, path);
  } catch {
    if (created) await unlink(temp).catch(() => undefined);
  }
}

/** The last measurement of this vault, or null when there is none to say. */
export async function lastVaultSize(profile: string, vault: string): Promise<VaultSize | null> {
  try {
    const path = join(profile, "fieldd", file);
    const record = JSON.parse((await readSafe(path, maxBytes, true)).toString("utf8"));
    if (record?.version !== 1 || record.vault !== vault) return null;
    if (!count(record.time) || !count(record.bytes)) return null;
    return { time: record.time, bytes: record.bytes };
  } catch {
    return null;
  }
}
