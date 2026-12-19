import { createHash } from "node:crypto";
import { type BigIntStats, constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { directory, fingerprint } from "./migration-io";
import { said } from "./progress";

export function isWriterFile(name: string) {
  return name === "LOCK" || name === ".vault-writer";
}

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

export const changed = () =>
  new Error("A vault copy changed or is in use. Keep both copies for review.");
export type Entry = {
  path: string;
  inode: bigint;
  kind: "file" | "directory";
  size: bigint;
  mtime: bigint;
  mode: bigint;
  content: string;
};

/** Independent content proof. Excludes the manager lock, which changes on
 * every attachment. Hash hard-linked bytes once, recording the link graph. */
export async function walk(root: string, list?: Entry[]) {
  const initial = await directory(root);
  const proof = createHash("sha256");
  const links = new VaultLinks();
  let bytes = 0;
  let payloadDigest: string | undefined;
  const shared = new Map<string, string>();
  const to = said();
  async function visit(path: string, name: string, depth: number, owner: string) {
    if (depth > 128) throw changed();
    to.check();
    const info = await lstat(path, { bigint: true });
    if (info.dev !== initial.dev || info.ino === 0n) throw changed();
    let content = "";
    if (info.isDirectory()) {
      await directory(path);
      proof.update(JSON.stringify(["dir", name]));
      const children = (await readdir(path)).sort();
      // The manager assigns a new instance to the staged marker, so it comes last. Everything before it, what a person
      // left beside it included, must still match before any owner rebinding.
      if (!depth) children.sort((a, b) => Number(a === "vault.json") - Number(b === "vault.json"));
      for (const child of children) {
        if (!depth && isWriterFile(child)) continue;
        if (!depth && child === "vault.json") payloadDigest = proof.copy().digest("hex");
        await visit(
          join(path, child),
          name ? `${name}/${child}` : child,
          depth + 1,
          depth === 1 ? child : owner,
        );
      }
      if (fingerprint(await lstat(path, { bigint: true })) !== fingerprint(info)) throw changed();
    } else if (info.isFile()) {
      const existing = links.visit(info, owner, name);
      if (existing) {
        content = shared.get(existing)!;
        proof.update(JSON.stringify(["link", name, existing]));
      } else {
        const file = await open(
          path,
          constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
        );
        try {
          const check = async () => {
            if (fingerprint(await file.stat({ bigint: true })) !== fingerprint(info))
              throw changed();
          };
          await check();
          const hash = createHash("sha256");
          for await (const chunk of file.createReadStream({ autoClose: false })) {
            hash.update(chunk);
            to.add(chunk.length);
          }
          await check();
          content = hash.digest("hex");
          if (info.nlink > 1n) shared.set(name, content);
          proof.update(
            JSON.stringify([
              "file",
              name,
              info.size.toString(),
              (info.mode & 0o222n) === 0n,
              content,
            ]),
          );
          bytes += Number(info.size);
        } finally {
          await file.close();
        }
      }
    } else throw changed();
    if (depth && list)
      list.push({
        path,
        inode: info.ino,
        kind: info.isFile() ? "file" : "directory",
        size: info.size,
        mtime: info.mtimeNs,
        mode: info.mode,
        content,
      });
  }
  await visit(root, "", 0, "");
  links.complete();
  if (!payloadDigest || !Number.isSafeInteger(bytes)) throw changed();
  return { digest: proof.digest("hex"), payloadDigest, bytes, inode: initial.ino.toString() };
}

export async function moveEvidence(root: string) {
  return walk(root);
}

/** The bytes a move reads and copies of this tree: each file once, whatever the number of its names, and neither of the
 * two files of the manager's own. For the telling alone: nothing is decided by it, and what cannot be counted is not. */
export async function payloadBytes(root: string): Promise<number | undefined> {
  const seen = new Set<bigint>();
  let bytes = 0;
  async function visit(path: string, depth: number) {
    const info = await lstat(path, { bigint: true });
    if (info.isDirectory()) {
      for (const name of await readdir(path))
        if (depth || !isWriterFile(name)) await visit(join(path, name), depth + 1);
    } else if (info.isFile() && !seen.has(info.ino)) {
      if (info.nlink > 1n) seen.add(info.ino);
      bytes += Number(info.size);
    }
  }
  try {
    await visit(root, 0);
    return bytes;
  } catch {
    return undefined;
  }
}
