import { randomBytes } from "node:crypto";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { RecordSigner, recordExposed } from "../signed-record";
import { exists, readSafe } from "./migration-io";
import { refusedByDrive } from "./refusal";

// A profile's signing keys, as an export, a move and an import meet them (2026-12-16). The stores make a key they lack
// and set a bad one aside; nothing here does, because a store is never opened for a check.

const beside = { flag: "wx", mode: 0o600, flush: true } as const;

/** The key at `parts`; nothing when the profile has none that may be used: no file, one other users can read, or one
 * that holds no key. What it signed can't be checked then. */
export async function profileSigner(
  profile: string,
  parts: readonly string[],
): Promise<RecordSigner | undefined> {
  const keyPath = join(profile, ...parts);
  try {
    if (!(await exists(keyPath)) || recordExposed(keyPath)) return undefined;
    const key = (await readSafe(keyPath, 256)).toString("utf8").trim();
    return /^[0-9a-f]{64}$/i.test(key)
      ? new RecordSigner({ key: Buffer.from(key, "hex"), keyPath })
      : undefined;
  } catch (error) {
    // A process that is short of files or memory has not learned that there is no key.
    const { code } = error as NodeJS.ErrnoException;
    if (code !== undefined && code !== "ENOENT" && !refusedByDrive(error)) throw error;
    return undefined;
  }
}

/** The key a profile signs with when records are signed again for it: the one it has, else a new one of its own. `wx`:
 * never over a file that is there, so a key that is there and may not be used stops the signing. */
export async function newProfileSigner(
  profile: string,
  parts: readonly string[],
): Promise<RecordSigner> {
  const held = await profileSigner(profile, parts);
  if (held) return held;
  const keyPath = join(profile, ...parts);
  const key = randomBytes(32);
  await writeFile(keyPath, key.toString("hex"), beside);
  return new RecordSigner({ key, keyPath });
}

/** An imported file written again, signed with that key. */
export async function rewrite(path: string, body: string | AsyncIterable<Buffer>) {
  await writeFile(`${path}.rekey`, body, beside);
  await rename(`${path}.rekey`, path);
}
