import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import { directory, fingerprint, names } from "./migration-io";
import { said } from "./progress";

export interface MigrationSource {
  source: string;
  include: string[];
  destination: string;
  /** Only used by the installation fingerprint, never by a copy. */
  stoppedSockets?: ReadonlyMap<string, string>;
}

const changed = () =>
  new Error("Profile contents changed during migration. Stop all writers and retry.");

export async function copyVerified(
  source: string,
  destination: string,
  expected: string,
  readOnly = false,
) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const input = await open(source, flags);
  try {
    if (fingerprint(await input.stat({ bigint: true })) !== expected) throw changed();
    const hash = createHash("sha256");
    const output = await open(destination, "wx", 0o600);
    const to = said();
    try {
      for await (const bytes of input.createReadStream({
        autoClose: false,
        highWaterMark: 256 * 1024,
      })) {
        hash.update(bytes);
        await output.writeFile(bytes);
        to.add(bytes.length);
      }
      if (readOnly) await output.chmod(0o400);
      await output.sync();
    } finally {
      await output.close();
    }
    const copy = await open(destination, flags);
    try {
      const compare = createHash("sha256");
      for await (const bytes of copy.createReadStream({
        autoClose: false,
        highWaterMark: 256 * 1024,
      }))
        compare.update(bytes);
      if (
        !compare.digest().equals(hash.digest()) ||
        fingerprint(await input.stat({ bigint: true })) !== expected
      )
        throw changed();
    } finally {
      await copy.close();
    }
  } finally {
    await input.close();
  }
}

async function flush(path: string) {
  if (process.platform === "win32") return;
  const file = await open(path, "r");
  try {
    await file.sync();
  } finally {
    await file.close();
  }
}

/** Stream from private sources directly to fresh destination directories.
 * Hashing the ordered path and stat sequence bounds memory even with many
 * History assets. Recheck after copying to catch late inserts and removals. */
export async function scanMigration(
  sources: MigrationSource[],
  sourceDev: bigint,
  blockSize: bigint,
  target?: { device: bigint; check: () => void },
) {
  let files = 0,
    bytes = 0n,
    required = 0n;
  const signature = createHash("sha256");
  const dir = async (path: string, device: bigint) => {
    if ((await directory(path)).dev !== device)
      throw new Error("Nested mounts are unsupported in migration");
  };
  const visit = async (
    path: string,
    dest: string,
    depth: number,
    sockets?: ReadonlyMap<string, string>,
  ): Promise<void> => {
    const s = await lstat(path, { bigint: true });
    const stopped = !target && s.isSocket() && sockets?.get(path) === fingerprint(s);
    if (depth > 128 || s.dev !== sourceDev || (!s.isFile() && !s.isDirectory() && !stopped))
      throw new Error("Unsupported link, mount or special file in migration");
    const expected = fingerprint(s);
    signature.update(JSON.stringify([path, expected]));
    if (stopped) return;
    if (s.isDirectory()) {
      if (target) {
        target.check();
        await mkdir(dest, { mode: 0o700 });
        await dir(dest, target.device);
      }
      for (const name of await names(path))
        await visit(join(path, name), join(dest, name), depth + 1, sockets);
      if (target) await flush(dest);
      required += blockSize;
    } else {
      files++;
      bytes += s.size;
      required += blockSize + ((s.size + blockSize - 1n) / blockSize) * blockSize;
      if (target) {
        target.check();
        await copyVerified(path, dest, expected);
      }
    }
    if (fingerprint(await lstat(path, { bigint: true })) !== expected) throw changed();
  };
  for (const set of sources) {
    if (set.include.length) await dir(set.source, sourceDev);
    if (target) await dir(set.destination, target.device);
    for (const name of set.include)
      await visit(join(set.source, name), join(set.destination, name), 0, set.stoppedSockets);
    if (target) await flush(set.destination);
  }
  return { signature: signature.digest("hex"), files, bytes, required };
}
