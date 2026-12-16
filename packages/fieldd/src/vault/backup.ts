import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, lstat, mkdir, open, rename, statfs, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { storageFor } from "./adapters";
import { carriedName, cleanCopy, copied, type Left, RESTORED_INTO } from "./carried";
import { makeOwnerFolders } from "./homes";
import { rekeyRestoredMarks } from "./marks";
import { directory, exists, fingerprint, sha256 } from "./migration-io";
import { type Companions, verifyOwners } from "./owners";
import { makePrivateRoot } from "./privacy";
import { Refusal } from "./refusal";
import { bindingIdentity, destinationIdentity, fileIdentity, review } from "./review";
import {
  createRecoveryKey,
  recoveryKey,
  seal,
  syncDirectory,
  unlinkOwned,
  unseal,
  writeChunk,
} from "./seal";
import { damageIn, maxManifest, type Snapshot, snapshot, validateSnapshot } from "./snapshot";
import { assertUnmanagedDestination, inside, Vault } from "./storage";
import { rekeyRestoredFlows } from "./verify-flows";
import { rekeyRestoredSparks } from "./verify-sparks";

function absolute(path: string) {
  if (!isAbsolute(path) || resolve(path) !== path || dirname(path) === path)
    throw new Error("Use absolute canonical file paths");
}
async function capacity(dir: string, bytes: number) {
  const disk = await statfs(dir, { bigint: true });
  const freeBytes = Number(disk.bavail * disk.bsize);
  const requiredBytes = bytes + 64 * 1024 * 1024;
  if (
    disk.bsize <= 0n ||
    disk.blocks <= 0n ||
    !Number.isSafeInteger(requiredBytes) ||
    !Number.isSafeInteger(freeBytes) ||
    freeBytes < 0
  )
    throw new Error("Unknown recovery capacity");
  return { freeBytes, requiredBytes, enoughSpace: freeBytes >= requiredBytes };
}
async function room(dir: string, bytes: number) {
  if (!(await capacity(dir, bytes)).enoughSpace)
    throw new Error("Insufficient available space for recovery operation");
}
function summary(m: Snapshot, left: Left) {
  return {
    snapshot: m.id,
    createdAt: m.createdAt,
    source: m.platform,
    bytes: m.bytes,
    entries: m.entries.length,
    datasets: m.catalog.datasets.map((d) => d.kind),
    left,
    unchecked: m.owners.unchecked,
  };
}

/** The deepest folder or file that still holds more than half of the largest folder carried from the profile, when that
 * is a good part of the whole backup: what the person can move away to make room. */
function largest(m: Snapshot) {
  const sizes = new Map<string, number>();
  let most = 0;
  for (const e of m.entries)
    if (e.kind === "file")
      for (let at = e.name; at.startsWith("profile/"); at = dirname(at)) {
        const size = (sizes.get(at) ?? 0) + e.size;
        sizes.set(at, size);
        most = Math.max(most, size);
      }
  // Two names that each hold more than half are one inside the other.
  let found = { path: "", bytes: 0 };
  for (const [path, bytes] of sizes)
    if (bytes * 2 > most && path.length > found.path.length) found = { path, bytes };
  return found.bytes * 4 > m.bytes
    ? { ...found, path: found.path.slice("profile/".length) }
    : undefined;
}

async function inspectBackup(
  profile: string,
  vault: Vault,
  path: string,
  identity: string,
  tools: Companions,
  fresh: boolean,
  expected?: string,
) {
  for (const item of [path, profile, identity]) absolute(item);
  await directory(profile);
  await directory(dirname(path));
  for (const item of [identity, path]) {
    if (inside(profile, item) || inside(vault.root, item))
      throw new Error("Store the recovery file and key outside both profile and vault");
    assertUnmanagedDestination(item);
  }
  if (await exists(path)) throw new Error("A backup already exists at that path");

  if (inside(path, identity) || inside(identity, path))
    throw new Error("Choose separate recovery files");
  if (fresh && (await exists(identity))) throw new Error("Choose a new recovery key path");
  const targets = [await destinationIdentity(path), await destinationIdentity(identity)];
  const catalog = vault.catalog();
  const owners = await verifyOwners(profile, vault.root, catalog, tools);
  const first = await snapshot(profile, vault, owners);
  const { manifest } = first;

  // A carrier without hard links needs room for both the verified partial
  // and the final ciphertext. Include this in the desktop estimate.
  const bytes = Math.ceil(manifest.bytes * 1.001) + maxManifest;
  const plan = await capacity(dirname(path), fresh ? bytes * 2 : bytes);
  if (fresh && !(await capacity(dirname(identity), 4096)).enoughSpace) plan.enoughSpace = false;
  const confirmation = review(
    "backup",
    [
      profile,
      bindingIdentity(vault),
      targets,
      manifest.owners,
      // What the profile carries can change while the question is open: an editor saves a note in a spark's folder.
      // The answer still holds. The vault itself is what it was.
      manifest.entries.filter((e) => !carriedName(e.name, e.kind)),
      plan.enoughSpace,
    ],
    expected,
  );
  return {
    report: {
      ...plan,
      bytes: manifest.bytes,
      entries: manifest.entries.length,
      left: manifest.left,
      unchecked: owners.unchecked,
      largest: plan.enoughSpace ? undefined : largest(manifest),
      confirmation,
    },
    first,
    catalog,
    owners,
    targets,
  };
}

export async function planBackup(
  profile: string,
  vault: Vault,
  path: string,
  identity: string,
  tools: Companions,
) {
  const release = vault.pin();
  try {
    return (await inspectBackup(profile, vault, path, identity, tools, true)).report;
  } finally {
    release();
  }
}

/** How many times an archive is begun while files of the profile's keep changing under it. */
const TRIES = 4;

export async function backup(
  profile: string,
  vault: Vault,
  path: string,
  identity: string,
  tools: Companions,
  expected?: string,
) {
  const release = vault.pin();
  let made: { dev: bigint; ino: bigint } | undefined;
  try {
    const { report, first, catalog, owners, targets } = await inspectBackup(
      profile,
      vault,
      path,
      identity,
      tools,
      expected !== undefined,
      expected,
    );
    if (!report.enoughSpace) throw new Error("Insufficient available space for recovery operation");
    async function checkTargets() {
      if (
        JSON.stringify(targets) !==
        JSON.stringify([await destinationIdentity(path), await destinationIdentity(identity)])
      )
        throw new Error("Recovery destination changed");
    }
    await checkTargets();
    if (expected !== undefined) {
      await createRecoveryKey(identity);
      made = await lstat(identity, { bigint: true });
    }
    const keyStamp = JSON.stringify(await fileIdentity(identity));
    const key = await recoveryKey(identity);
    await checkTargets();
    const temp = join(dirname(path), `.partial-${randomUUID()}`);
    /** The archive, begun again without every file of the profile's that changed while it was being written: an agent's
     * server can go on writing a log in its spark's folder. The vault's own files never may. */
    async function write() {
      const unsteady = new Set<string>();
      let next = first;
      for (let tries = 1; ; tries++) {
        const { manifest, encode, changed } = next;
        try {
          return { manifest, sealed: await seal(temp, key, encode()) };
        } catch (error) {
          const [name] = changed;
          if (name === undefined) throw error;
          if (tries === TRIES)
            throw new Refusal(
              "writing",
              "A carried file kept changing",
              name.slice("profile/".length),
            );
          for (const each of changed) unsteady.add(each);
          next = await snapshot(profile, vault, owners, unsteady);
        }
      }
    }
    const { manifest, sealed } = await write();
    try {
      const verified = await readSnapshot(temp, identity);
      if (verified.snapshot !== manifest.id) throw new Error("Backup identity changed");
      if ((await verifyOwners(profile, vault.root, catalog, tools)).digest !== owners.digest)
        throw new Error("Vault changed before backup completed");
      vault.check();
      await checkTargets();
      if (
        fingerprint(sealed) !== fingerprint(await lstat(temp, { bigint: true })) ||
        keyStamp !== JSON.stringify(await fileIdentity(identity))
      )
        throw new Error("Recovery inputs changed");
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
      }
      await syncDirectory(dirname(path));
      // Authenticate the public name as well as the partial, including
      // volumes where link() was supported but its source was replaced.
      if (
        (await readSnapshot(path, identity)).snapshot !== manifest.id ||
        keyStamp !== JSON.stringify(await fileIdentity(identity))
      )
        throw new Error("Carrier copy failed verification");
      await checkTargets();
      vault.check();
      return verified;
    } finally {
      await checkTargets();
      await unlinkOwned(temp, sealed);
    }
  } catch (error) {
    // The key was made for an archive that was not: it opens nothing.
    if (made && !(await exists(path).catch(() => true)))
      await unlinkOwned(identity, made).catch(() => {});
    throw error;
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
async function restoreCapacity(dest: string, m: Snapshot) {
  absolute(dest);
  if (m.platform !== process.platform)
    throw new Error("This owner set requires same-platform restore");
  await directory(dirname(dest));
  assertUnmanagedDestination(dest);
  if (await exists(dest)) throw new Error("Restore requires a fresh private destination");
  const unit = Math.max(8192, (await statfs(dirname(dest))).bsize);
  return capacity(
    dirname(dest),
    m.bytes + (m.entries.length + 16 * m.catalog.datasets.length) * unit,
  );
}

async function prepare(dest: string, m: Snapshot) {
  if (!(await restoreCapacity(dest, m)).enoughSpace)
    throw new Error("Insufficient available space for recovery operation");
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
  for (const name of RESTORED_INTO.slice(1)) await add(join(dest, name));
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
    makeOwnerFolders(dataset.kind, { data: join(d, "data"), work: join(d, "work") }, "work");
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
  preview?: { destination: string; confirmation?: string },
  authenticated?: (manifest: Snapshot, written: ReadonlyMap<string, string>) => void,
) {
  absolute(path);
  absolute(identity);
  if (dest !== undefined) absolute(dest);
  const inputs = () => Promise.all([fileIdentity(path), fileIdentity(identity)]);
  const original = preview ? await inputs() : undefined;
  const stream = unseal(path, await recoveryKey(identity));
  const reader = new Reader(stream);
  try {
    const length = (await reader.take(4)).readUInt32BE();
    if (length > maxManifest || length < 2) throw new Error("Invalid manifest size");
    const m: Snapshot = JSON.parse((await reader.take(length)).toString("utf8"));
    validateSnapshot(m);
    async function checkPreview() {
      if (!preview) return;
      if (
        (dest && (!preview.confirmation || preview.destination !== dest)) ||
        JSON.stringify(original) !== JSON.stringify(await inputs())
      )
        throw new Error("Recovery inputs changed");
      const plan = await restoreCapacity(preview.destination, m);
      const confirmation = review(
        "restore",
        [
          original,
          m,
          await destinationIdentity(preview.destination),
          plan.requiredBytes,
          plan.enoughSpace,
        ],
        preview.confirmation,
      );
      return { ...plan, confirmation };
    }
    if (dest && preview) await checkPreview();
    const state = dest ? await prepare(dest, m) : undefined;
    // The copies carried.ts makes are made again from what the archive holds, and only that is written. A grant in an
    // archive somebody else built with the key never reaches the disk. Asking for the same bytes instead would refuse
    // it too, and with it every honest backup older than a change to a rule, or to how Loro writes a document.
    // `written`: the digest of each copy as it was made here.
    const written = new Map<string, string>();
    const left = { total: m.left.total, items: [...m.left.items] };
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
        const held: Buffer[] = [];
        try {
          for (let rest = e.size; rest > 0; ) {
            const data = await reader.take(Math.min(rest, 256 * 1024));
            hash.update(data);
            if (copied(e.name)) held.push(data);
            else if (file) await writeChunk(file, data);
            rest -= data.length;
          }
          if (hash.digest("hex") !== e.digest) throw new Error("Recovered file digest mismatch");
          if (copied(e.name)) {
            const body = cleanCopy(e.name, Buffer.concat(held), left);
            written.set(e.name, sha256(body));
            if (file) await writeChunk(file, body);
          }
          // Mille checks read-only status as well as the content digest. A skill's script and
          // a repository's own are programs. Never transfer source ownership or wider permissions.
          const mode = (e.readOnly ? 0o400 : 0o600) | (e.executable ? 0o100 : 0);
          if (mode !== 0o600) await file?.chmod(mode);
          await file?.sync();
        } finally {
          await file?.close();
        }
      }
    }
    await reader.complete();
    if (!state || !dest) {
      authenticated?.(m, written);
      return { ...summary(m, left), ...(await checkPreview()) };
    }
    const { profile, root, dirs, pending, receipt } = state;
    await rekeyRestoredMarks(profile);
    // The signing keys never travel. Each signed owner gets a new one here, before its digest is compared.
    for (const { kind, id } of m.catalog.datasets) {
      const data = join(root, "datasets", id, "data");
      const { unkeyed } = m.owners;
      if (kind === "sparks") await rekeyRestoredSparks(profile, data, damageIn(m, id), unkeyed);
      if (kind === "flows") await rekeyRestoredFlows(profile, data, damageIn(m, id), unkeyed);
    }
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
    // What its own check found, whatever the archive said of itself.
    return {
      ...summary(m, left),
      unchecked: restored.unchecked,
      restored: true,
      private: true,
    };
  } finally {
    await stream.return(undefined);
  }
}
