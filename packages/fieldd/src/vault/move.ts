import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, lstat, mkdir, open, readdir, statfs } from "node:fs/promises";
import { join } from "node:path";

async function digest(path: string, sync: boolean) {
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile()) throw new Error("Unexpected file in vault");
    const hash = createHash("sha256");
    for await (const bytes of file.createReadStream({ autoClose: false })) hash.update(bytes);
    if (sync) await file.sync();
    const after = await file.stat({ bigint: true });
    if (before.ctimeNs !== after.ctimeNs || before.size !== after.size)
      throw new Error("Vault changed during verification");
    return hash.digest("hex");
  } finally {
    await file.close();
  }
}

/** Only an offline, exclusively held vault may be replicated. The source is
 * retained. An incomplete destination is never selected automatically. */
export async function copyClosedVault(from: string, to: string, check: () => void) {
  const volume = await statfs(to, { bigint: true });
  const links = new Map<string, string>();
  const sourceDev = (await lstat(from, { bigint: true })).dev;
  const destDev = (await lstat(to, { bigint: true })).dev;
  let copied = 0n;
  async function visit(src: string, dst: string, depth: number) {
    if (depth > 128) throw new Error("Too many directory levels");
    const s = await lstat(src, { bigint: true });
    if (s.dev !== sourceDev || (!s.isFile() && !s.isDirectory()))
      throw new Error("Unsupported entry or nested mount");
    if (s.isDirectory()) {
      if (depth > 0) await mkdir(dst, { mode: 0o700 });
      if ((await lstat(dst, { bigint: true })).dev !== destDev)
        throw new Error("Destination mount changed");
      const names = (await readdir(src)).sort();
      for (const name of names) {
        if (depth === 0 && name === "LOCK") continue;
        await visit(join(src, name), join(dst, name), depth + 1);
      }
      if (JSON.stringify(names) !== JSON.stringify((await readdir(src)).sort()))
        throw new Error("Source changed during move");
      if (process.platform !== "win32") {
        const dir = await open(dst, "r");
        try {
          await dir.sync();
        } finally {
          await dir.close();
        }
      }
      return;
    }
    check();
    const key = s.dev + ":" + s.ino;
    const existing = links.get(key);
    if (existing) {
      await link(existing, dst);
      return;
    }
    copied += s.size;
    if (copied > volume.bavail * volume.bsize) throw new Error("Insufficient space on destination");
    const before = await digest(src, false);
    await copyFile(src, dst, constants.COPYFILE_EXCL);
    if (
      before !== (await digest(dst, true)) ||
      (await lstat(src, { bigint: true })).ctimeNs !== s.ctimeNs
    )
      throw new Error("Copy verification failed");
    if (s.nlink > 1n && s.ino !== 0n) links.set(key, dst);
  }
  await visit(from, to, 0);
}
