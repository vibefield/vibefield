import type { BigIntStats } from "node:fs";
import { link, lstat, mkdir, open, readdir, statfs } from "node:fs/promises";
import { join } from "node:path";
import { copyVerified } from "./migration-copy";
import { directory, fingerprint } from "./migration-io";

/** Copy and retirement must agree on the complete hard-link graph. Both
 * walkers already reject nested devices. No edge may cross a dataset, even
 * if the link count for the whole vault would otherwise balance. */
export class VaultLinks {
  private readonly seen = new Map<bigint, { path: string; owner: string; remaining: bigint }>();
  visit(info: BigIntStats, owner: string, path: string): string | undefined {
    const existing = this.seen.get(info.ino);
    if (existing) {
      if (!owner || existing.owner !== owner || existing.remaining <= 0n)
        throw new Error("Hard link crosses datasets");
      existing.remaining--;
      return existing.path;
    }
    if (info.nlink > 1n) {
      if (!info.ino || !owner) throw new Error("Invalid hard-linked vault entry");
      this.seen.set(info.ino, { path, owner, remaining: info.nlink - 1n });
    }
    return undefined;
  }
  complete() {
    for (const file of this.seen.values()) {
      if (file.remaining !== 0n) throw new Error("Hard link leaves the vault");
    }
  }
}

/** Only an offline, exclusively held vault may be replicated. The source is
 * retained. An incomplete destination is never selected automatically. */
export async function copyClosedVault(from: string, to: string, check: () => void) {
  const volume = await statfs(to, { bigint: true });
  const links = new VaultLinks();
  const sourceDev = (await lstat(from, { bigint: true })).dev;
  const target = await directory(to);
  let copied = 0n;
  async function visit(src: string, dst: string, depth: number, owner: string) {
    if (depth > 128) throw new Error("Too many directory levels");
    check();
    const s = await lstat(src, { bigint: true });
    if (s.dev !== sourceDev || (!s.isFile() && !s.isDirectory()))
      throw new Error("Unsupported entry or nested mount");
    if (s.isDirectory()) {
      if (depth > 0) await mkdir(dst, { mode: 0o700 });
      const destDir = await directory(dst);
      if (destDir.dev !== target.dev) throw new Error("Destination mount changed");
      const names = (await readdir(src)).sort();
      for (const name of names) {
        if (depth === 0 && name === "LOCK") continue;
        const parent = await directory(dst);
        if (parent.dev !== target.dev || parent.ino !== destDir.ino)
          throw new Error("Destination directory changed");
        await visit(join(src, name), join(dst, name), depth + 1, depth === 1 ? name : owner);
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
    const existing = links.visit(s, owner, dst);
    if (existing) {
      await link(existing, dst);
      return;
    }
    copied += s.size;
    if (copied > volume.bavail * volume.bsize) throw new Error("Insufficient space on destination");
    await copyVerified(src, dst, fingerprint(s), (s.mode & 0o222n) === 0n);
  }
  await visit(from, to, 0, "");
  links.complete();
}
