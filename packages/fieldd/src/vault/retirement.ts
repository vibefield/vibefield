import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir, rmdir, statfs, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { directory, fingerprint, readSafe, sha256 } from "./migration-io";
import { syncDirectory } from "./seal";
import { inside, type Vault } from "./storage";

const changed = () => new Error("A vault copy changed or is in use. Keep both copies for review.");
type Entry = {
  path: string;
  inode: bigint;
  kind: "file" | "directory";
  size: bigint;
  mtime: bigint;
};

/** Independent content proof. Excludes the manager lock, which changes on
 * every attachment. Hash hard-linked bytes once, recording the link graph. */
async function walk(root: string, list?: Entry[]) {
  const initial = await directory(root);
  const proof = createHash("sha256");
  const seen = new Map<bigint, string>();
  let remainingLinks = 0n;
  let bytes = 0;
  async function visit(path: string, name: string, depth: number) {
    if (depth > 128) throw changed();
    const info = await lstat(path, { bigint: true });
    if (info.dev !== initial.dev || info.ino === 0n) throw changed();
    if (info.isDirectory()) {
      await directory(path);
      proof.update(JSON.stringify(["dir", name]));
      const children = (await readdir(path)).sort();
      for (const child of children) {
        if (!depth && child === "LOCK") continue;
        if (!depth && child !== "datasets" && child !== "vault.json") throw changed();
        await visit(join(path, child), name ? `${name}/${child}` : child, depth + 1);
      }
      if (fingerprint(await lstat(path, { bigint: true })) !== fingerprint(info)) throw changed();
    } else if (info.isFile()) {
      const existing = seen.get(info.ino);
      if (existing) {
        remainingLinks--;
        proof.update(JSON.stringify(["link", name, existing]));
      } else {
        if (info.nlink > 1n) {
          remainingLinks += info.nlink - 1n;
          seen.set(info.ino, name);
        }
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
          for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
          await check();
          proof.update(
            JSON.stringify([
              "file",
              name,
              info.size.toString(),
              (info.mode & 0o222n) === 0n,
              hash.digest("hex"),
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
      });
  }
  await visit(root, "", 0);
  if (remainingLinks !== 0n) throw new Error("Hard link leaves the vault");
  return { digest: proof.digest("hex"), bytes, inode: initial.ino.toString() };
}

export async function moveEvidence(root: string) {
  return walk(root);
}

export async function retirement(
  profile: string,
  vault: Vault,
  operation: string,
  confirmation?: string,
) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(operation))
    throw changed();
  const receipt = join(profile, `vault-move-${operation}.json`);
  const body = await readSafe(receipt, 16 * 1024);
  const move = JSON.parse(body.toString("utf8"));
  const source = move.source;
  const catalog = vault.catalog();
  if (
    move.phase !== "retained" ||
    move.operation !== operation ||
    move.id !== catalog.id ||
    move.destination !== vault.root ||
    !isAbsolute(source) ||
    source !== resolve(source) ||
    dirname(source) === source ||
    [vault.root, profile].some((path) => inside(path, source) || inside(source, path))
  )
    throw changed();
  const old = await directory(source);
  if (old.ino.toString() !== move.original?.inode) throw changed();
  const marker = JSON.parse((await readSafe(join(source, "vault.json"), 4096)).toString("utf8"));
  if (marker.id !== catalog.id || marker.version !== 1 || marker.recovery !== undefined)
    throw changed();
  const token = randomUUID();
  const lock = join(source, "LOCK");
  const held = await open(lock, "wx", 0o600);
  try {
    await held.writeFile(token);
  } finally {
    await held.close();
  }
  let removed = false;
  async function guard() {
    vault.check();
    const now = await directory(source);
    if (
      now.dev !== old.dev ||
      now.ino !== old.ino ||
      (await readSafe(lock, 128)).toString() !== token
    )
      throw changed();
  }
  try {
    const list: Entry[] = [];
    const before = await walk(source, list);
    const current = await walk(vault.root);
    await guard();
    if (
      before.digest !== move.original.digest ||
      current.digest !== move.replacement?.digest ||
      current.inode !== move.replacement.inode ||
      !(await readSafe(receipt, 16 * 1024)).equals(body)
    )
      throw changed();
    const expected = sha256(body);
    if (confirmation === undefined)
      return { source, active: vault.root, uniqueBytes: before.bytes, confirmation: expected };
    if (confirmation !== expected) throw new Error("Review the old-copy removal preview first");
    const free = await statfs(source, { bigint: true });
    // Only unlink verified entries, children first. Never recursively delete
    // a directory based solely on the path in a receipt.
    for (const item of list) {
      await guard();
      await directory(dirname(item.path));
      const now = await lstat(item.path, { bigint: true });
      if (now.dev !== old.dev || now.ino !== item.inode) throw changed();
      if (item.kind === "file") {
        if (!now.isFile() || now.size !== item.size || now.mtimeNs !== item.mtime) throw changed();
        await unlink(item.path);
      } else {
        if (!now.isDirectory()) throw changed();
        await rmdir(item.path);
      }
    }
    await guard();
    await unlink(lock);
    removed = true;
    await rmdir(source);
    await syncDirectory(dirname(source));
    await unlink(receipt);
    await syncDirectory(profile);
    const after = await statfs(dirname(source), { bigint: true });
    return {
      removed: true,
      uniqueBytes: before.bytes,
      freeSpaceChange: Number(after.bavail * after.bsize - free.bavail * free.bsize),
    };
  } finally {
    if (!removed && (await readSafe(lock, 128)).toString() === token) await unlink(lock);
  }
}
