import { createHash } from "node:crypto";
import { type BigIntStats, constants } from "node:fs";
import { type FileHandle, lstat, open, readdir, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";

export async function exists(path: string) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function directory(path: string) {
  const stat = await lstat(path, { bigint: true });
  if (!stat.isDirectory() || (await realpath(path)) !== path)
    throw new Error("Unexpected directory alias in migration");
  return stat;
}

/** What a file browser leaves in a folder it shows (2026-12-16). In a folder that holds an owner's own files it is
 * nothing: never listed, carried or named. */
const LITTER = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);
export const isLitter = (name: string) => LITTER.has(name);

/** An owner's own files in a folder. A missing subtree is empty. A broken symlink, unreadable tree or a redirected
 * parent is never silently classified as missing. */
export async function entries(path: string) {
  return (await listing(path))
    .filter((entry) => !(entry.isFile() && isLitter(entry.name)))
    .map((entry) => entry.name)
    .sort();
}

/** Every name, for a folder whose content is the person's: an app they published can hold a `Thumbs.db` as a file of
 * its own, and a copy that left it out would not be that app. */
export async function names(path: string) {
  return (await listing(path)).map((entry) => entry.name).sort();
}

async function listing(path: string) {
  if (!(await exists(path))) return [];
  await directory(path);
  return readdir(path, { withFileTypes: true });
}

export function fingerprint(stat: BigIntStats) {
  return [stat.dev, stat.ino, stat.ctimeNs, stat.size, stat.mode].join(":");
}

export async function readSafe(path: string, limit: number, singleLink = false) {
  await directory(dirname(path));
  const before = await lstat(path, { bigint: true });
  if (singleLink && before.nlink !== 1n) throw new Error("Unexpected link to managed document");
  if (!before.isFile() || before.size > BigInt(limit))
    throw new Error("Unsupported or oversized migration metadata");
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    if (fingerprint(await file.stat({ bigint: true })) !== fingerprint(before))
      throw new Error("Source changed during migration");
    const result = await file.readFile();
    if (fingerprint(await file.stat({ bigint: true })) !== fingerprint(before))
      throw new Error("Source changed during migration");
    if (singleLink && fingerprint(await lstat(path, { bigint: true })) !== fingerprint(before))
      throw new Error("Document changed while reading");
    return result;
  } finally {
    await file.close();
  }
}

export async function optionalJson(root: string, names: readonly string[]) {
  const file = join(root, ...names);
  if (!(await exists(file))) return undefined;
  const bytes = await readSafe(file, 32 * 1024 * 1024);
  try {
    return JSON.parse(bytes.toString("utf8")) as unknown;
  } catch {
    throw new Error("Unreadable profile metadata. Repair before migration.");
  }
}

export const sha256 = (input: Buffer | string) => createHash("sha256").update(input).digest("hex");

/** A folder's own entry made durable, where the system has a way to ask. */
export async function syncDirectory(path: string) {
  if (process.platform === "win32") return;
  const dir = await open(path, "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}

/** All of `bytes` written, however many writes the system makes of it. */
export async function writeChunk(file: FileHandle, bytes: Uint8Array) {
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesWritten } = await file.write(bytes, offset, bytes.length - offset);
    if (!bytesWritten) throw new Error("Short write");
    offset += bytesWritten;
  }
}
