import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, mkdir, open, rename, statfs, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { storageFor } from "./adapters";
import { rekeyRestoredMarks } from "./marks";
import { directory, exists } from "./migration-io";
import { type Companions, verifyOwners } from "./owners";
import { makePrivateRoot } from "./privacy";
import { recoveryKey, seal, syncDirectory, unseal, writeChunk } from "./seal";
import { maxManifest, type Snapshot, snapshot, validateSnapshot } from "./snapshot";
import { assertUnmanagedDestination, inside, Vault } from "./storage";

function absolute(path: string) {
  if (!isAbsolute(path) || resolve(path) !== path || dirname(path) === path)
    throw new Error("Use absolute canonical file paths");
}
async function room(dir: string, bytes: number) {
  const disk = await statfs(dir, { bigint: true });
  if (disk.bavail * disk.bsize < BigInt(bytes) + 64n * 1024n * 1024n)
    throw new Error("Insufficient available space for recovery operation");
}
function summary(m: Snapshot) {
  return {
    snapshot: m.id,
    createdAt: m.createdAt,
    source: m.platform,
    bytes: m.bytes,
    entries: m.entries.length,
    datasets: m.catalog.datasets.map((d) => d.kind),
  };
}

export async function backup(
  profile: string,
  vault: Vault,
  path: string,
  identity: string,
  tools: Companions,
) {
  const release = vault.pin();
  try {
    for (const item of [path, profile, identity]) absolute(item);
    await directory(profile);
    await directory(dirname(path));
    for (const item of [identity, path]) {
      if (inside(profile, item) || inside(vault.root, item))
        throw new Error("Store the recovery file and key outside both profile and vault");
      assertUnmanagedDestination(item);
    }
    if (await exists(path)) throw new Error("A backup already exists at that path");
    const key = await recoveryKey(identity);
    const catalog = vault.catalog();
    const owners = await verifyOwners(profile, vault.root, catalog, tools);
    const { manifest, encode } = await snapshot(profile, vault, owners);
    await room(dirname(path), Math.ceil(manifest.bytes * 1.001) + maxManifest);
    const temp = join(dirname(path), `.partial-${randomUUID()}`);
    await seal(temp, key, encode());
    try {
      const verified = await readSnapshot(temp, identity);
      if (verified.snapshot !== manifest.id) throw new Error("Backup identity changed");
      if ((await verifyOwners(profile, vault.root, catalog, tools)).digest !== owners.digest)
        throw new Error("Vault changed before backup completed");
      vault.check();
      try {
        // An atomic create without replacing an existing verified archive.
        await link(temp, path);
      } catch (error) {
        // Windows reports EISDIR for CreateHardLink on exFAT even when
        // the source is a verified ordinary file. COPYFILE_EXCL still
        // refuses every occupied destination, including directories.
        const code = (error as NodeJS.ErrnoException).code;
        if (
          !(process.platform === "win32" && code === "EISDIR") &&
          !["EPERM", "ENOTSUP", "EOPNOTSUPP"].includes(code ?? "")
        )
          throw error;
        // Some transport volumes cannot create hard links. Verify the exact
        // final copy too and never overwrite an earlier backup.
        await room(dirname(path), Math.ceil(manifest.bytes * 1.001) + maxManifest);
        await copyFile(temp, path, constants.COPYFILE_EXCL);
        // Windows FlushFileBuffers needs a writable handle.
        const handle = await open(path, "r+");
        try {
          await handle.sync();
        } finally {
          await handle.close();
        }
        if ((await readSnapshot(path, identity)).snapshot !== manifest.id)
          throw new Error("Carrier copy failed verification");
      }
      await syncDirectory(dirname(path));
      return verified;
    } finally {
      await unlink(temp);
    }
  } finally {
    release();
  }
}

class Reader {
  private remaining: Uint8Array = new Uint8Array();
  constructor(private readonly chunks: AsyncGenerator<Uint8Array>) {}
  async take(n: number) {
    const result = Buffer.allocUnsafe(n);
    let offset = 0;
    while (offset < n) {
      if (!this.remaining.length) {
        const chunk = await this.chunks.next();
        if (chunk.done) throw new Error("Incomplete recovery stream");
        this.remaining = chunk.value;
      }
      const length = Math.min(this.remaining.length, n - offset);
      result.set(this.remaining.subarray(0, length), offset);
      this.remaining = this.remaining.subarray(length);
      offset += length;
    }
    return result;
  }
  async complete() {
    if (this.remaining.length || !(await this.chunks.next()).done)
      throw new Error("Unexpected trailing data");
  }
}

const record = async (path: string, body: unknown) =>
  writeFile(path, JSON.stringify(body) + "\n", { mode: 0o600, flag: "wx", flush: true });
const create = async (path: string) => mkdir(path, { mode: 0o700 });
async function prepare(dest: string, m: Snapshot) {
  if (m.platform !== process.platform)
    throw new Error("This owner set requires same-platform restore");
  await directory(dirname(dest));
  assertUnmanagedDestination(dest);
  if (await exists(dest)) throw new Error("Restore requires a fresh private destination");
  await room(dirname(dest), m.bytes + m.entries.length * 8192);
  await makePrivateRoot(dest);
  const profile = join(dest, "profile"),
    root = join(dest, "vault");
  await create(profile);
  const pending = join(profile, "storage-recovery.v1.json");
  const receipt = {
    version: 1,
    vault: m.catalog.id,
    snapshot: m.id,
    createdAt: m.createdAt,
    phase: "incomplete",
  };
  await record(pending, receipt);
  await syncDirectory(profile);
  const dirs = [dest, profile];
  async function add(path: string) {
    await create(path);
    dirs.push(path);
  }
  await add(join(profile, "registries"));
  await add(join(profile, "index"));
  await makePrivateRoot(root);
  dirs.push(root);
  await record(join(root, "vault.json"), { version: 1, id: m.catalog.id, recovery: m.id });
  await add(join(root, "datasets"));
  for (const dataset of m.catalog.datasets) {
    const d = join(root, "datasets", dataset.id);
    await add(d);
    await record(join(d, "descriptor.json"), dataset);
    for (const part of ["data", "derived", "work"]) await add(join(d, part));
    if (dataset.kind === "history") {
      await add(join(d, "derived", "captured"));
      await add(join(d, "work", "history"));
      await add(join(d, "work", "export"));
    }
  }
  return { profile, root, dirs, pending, receipt };
}

/** Verification streams each file into its hash without materializing the
 * archive. Restore adds a private sink, then runs each owner's validation
 * before installing a binding. No restore operation launches the daemon. */
export async function readSnapshot(
  path: string,
  identity: string,
  dest?: string,
  tools: Companions = {},
) {
  absolute(path);
  absolute(identity);
  if (dest !== undefined) absolute(dest);
  const stream = unseal(path, await recoveryKey(identity));
  const reader = new Reader(stream);
  try {
    const length = (await reader.take(4)).readUInt32BE();
    if (length > maxManifest || length < 2) throw new Error("Invalid manifest size");
    const m: Snapshot = JSON.parse((await reader.take(length)).toString("utf8"));
    validateSnapshot(m);
    const state = dest ? await prepare(dest, m) : undefined;
    for (const e of m.entries) {
      const target = dest ? join(dest, e.name) : undefined;
      if (target) await directory(dirname(target));
      if (e.kind === "directory") {
        if (target && state) {
          await create(target);
          state.dirs.push(target);
        }
      } else if (e.kind === "link") {
        const item = m.entries[e.target];
        if (!item) throw new Error("Missing link target");
        if (target && dest) await link(join(dest, item.name), target);
      } else {
        const hash = createHash("sha256");
        const file = target ? await open(target, "wx", 0o600) : undefined;
        try {
          for (let left = e.size; left > 0; ) {
            const data = await reader.take(Math.min(left, 256 * 1024));
            hash.update(data);
            if (file) await writeChunk(file, data);
            left -= data.length;
          }
          if (hash.digest("hex") !== e.digest) throw new Error("Recovered file digest mismatch");
          // Mille checks read-only status as well as the content digest. Never
          // transfer source ownership, executable bits or wider permissions.
          if (e.readOnly) await file?.chmod(0o400);
          await file?.sync();
        } finally {
          await file?.close();
        }
      }
    }
    await reader.complete();
    if (!state || !dest) return summary(m);
    const { profile, root, dirs, pending, receipt } = state;
    await rekeyRestoredMarks(profile);
    const restored = await verifyOwners(profile, root, m.catalog, tools, m.owners.history);
    if (restored.digest !== m.owners.digest)
      throw new Error("Recovered data failed owner verification");
    for (const dir of dirs.reverse()) await syncDirectory(dir);
    await record(pending + ".new", { ...receipt, phase: "verified" });
    await rename(pending + ".new", pending);
    await syncDirectory(profile);
    Vault.installPrivate(profile, root, m.catalog);
    const held = Vault.attach(profile);
    if (!held) throw new Error("Could not reopen recovered vault");
    try {
      storageFor(held);
    } finally {
      held.close();
    }
    await syncDirectory(dest);
    await syncDirectory(dirname(dest));
    return { ...summary(m), restored: true, private: true };
  } finally {
    await stream.return(undefined);
  }
}
