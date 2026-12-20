import { lstat, readdir, rmdir, statfs, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { Authority, moveSigner } from "./authority";
import { volumeName } from "./drives";
import { directory, exists, sha256, syncDirectory } from "./migration-io";
import { checkInactive, sameProof } from "./move";
import { changed, type Entry, payloadBytes, walk } from "./move-evidence";
import { assertCurrent, checkpoint, type Receipt, readMove, type Verified } from "./move-journal";
import { nativeVolume } from "./native";
import { Stopped, said } from "./progress";
import { Refusal } from "./refusal";
import { type Binding, checkCatalog, lockInactive } from "./storage";

// THE OLD COPY OF A MOVED VAULT, AND WHEN IT MAY GO (2026-12-19). A move keeps the copy it moved from, and a person
// removes it when they choose: the same day, or after weeks of use. So the rule asks nothing of what the vault in use
// holds by then, and asks no pause of it:
//
//  (a) The move switched (its signed receipt says so), the profile's signed binding names another copy than this one
//      as the vault in use, and that vault is there now, on its own drive.
//  (b) The old root is still the one the move left, on its drive, and nobody holds it.
//  (c) The old tree is, name for name and byte for byte, what the move proved it had copied.
//
// What that gives up: a removal no longer proves the vault in use a second time. It rests on the move's own check of the
// copy before it switched, and on (a). A vault moved twice has two old copies, and each goes by this rule alone.

/** It stays, and so does its receipt: nothing here is ever removed on a guess. */
const stale = () => new Refusal("changed", changed().message);
/** A check of ours that failed, or a file of the old tree that is not there, says the copy is not as the move left it.
 * Whatever else the system refused is the system's. */
function ours(error: unknown): never {
  const { code } = (error ?? {}) as NodeJS.ErrnoException;
  const own = code === undefined || code === "ENOENT";
  throw own && !(error instanceof Refusal) && !(error instanceof Stopped) ? stale() : error;
}

/** Removal is children first, in the walk's stable order. A crash within
 * a batch may leave any exact suffix of that order. Commit the allowed
 * digests before removing a single entry. Directory mtimes and link counts
 * change naturally during removal, but all remaining paths, identities,
 * modes and file contents must match, including the marker removed last. */
function suffixes(entries: Entry[]) {
  const digests: string[] = [];
  let next = sha256("");
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    next = sha256(
      JSON.stringify([
        e.path,
        e.kind,
        e.inode.toString(),
        e.mode.toString(),
        ...(e.kind === "file" ? [e.size.toString(), e.mtime.toString(), e.content] : []),
        next,
      ]),
    );
    digests[i] = next;
  }
  return digests;
}

/** Rule (a), from the signed profile alone: no lock is taken, so it holds while the vault is open. What the vault in use
 * holds, and how its catalog has grown since, is not asked. */
function movedOn(move: Verified, binding: Binding) {
  return (
    binding.id === move.id &&
    binding.profileId === move.profileId &&
    binding.root !== move.source &&
    binding.instanceId !== move.sourceInstance &&
    binding.bindingRevision > move.sourceRevision
  );
}
const removable = (move: { phase: string; ownerDigest?: string | null }): move is Verified =>
  (move.phase === "retained" || move.phase === "retiring") && !!move.ownerDigest;

/** An old copy whose folder is not at its place while its drive is: the place's parent is there, on the volume the copy
 * was on. The person removed the folder, or a removal that was cut short had removed all of it. Its receipt is
 * forgotten, and nothing else is touched (2026-12-19). False where that cannot be said: no parent is there (the drive
 * is not connected), another volume stands at its place, or the copy is there. */
async function forgotten(receipt: Receipt): Promise<boolean> {
  const { source, sourceVolume } = receipt.record;
  const parent = dirname(source);
  if ((await exists(source)) || !(await exists(parent))) return false;
  try {
    if (nativeVolume(parent) !== sourceVolume) return false;
  } catch {
    return false;
  }
  await assertCurrent(receipt);
  await unlink(receipt.path);
  await syncDirectory(dirname(receipt.path));
  return true;
}

/** Every old copy this profile's moves left, by the signed receipts. One whose drive is not connected is listed and
 * waits (`connected`): nothing is looked for at a place that is not there. One whose folder is gone from a drive that
 * is here is not listed, and its receipt goes. */
export async function oldCopies(profile: string) {
  const binding = Authority.prepared(profile);
  const sign = moveSigner(profile);
  const copies: {
    operation: string;
    source: string;
    drive: string | null;
    bytes: number;
    connected: boolean;
  }[] = [];
  for (const file of (await readdir(profile)).sort()) {
    const operation = /^vault-move-([a-f0-9-]+)\.json$/.exec(file)?.[1];
    if (!operation) continue;
    const receipt = await readMove(profile, operation, sign).catch(() => undefined);
    const move = receipt?.record;
    if (!receipt || !move || !removable(move) || !movedOn(move, binding)) continue;
    const { source } = move;
    const connected = await exists(source).catch(() => false);
    if (!connected && (await forgotten(receipt).catch(() => false))) continue;
    // A removal that was cut short left less than the move copied.
    const left = connected && move.phase === "retiring" ? await payloadBytes(source) : undefined;
    copies.push({
      operation,
      source,
      drive: connected ? await volumeName(source) : null,
      bytes: left ?? move.original.bytes,
      connected,
    });
  }
  return { copies, vault: { drive: await volumeName(binding.root) } };
}

/** `confirmed`: the preview's confirmation, or a check of it that throws. Without one this is the preview. */
export async function retirement(
  profile: string,
  operation: string,
  confirmed?: string | ((expected: string) => void),
) {
  let receipt = await readMove(profile, operation);
  const { record } = receipt;
  if (!removable(record)) throw stale();
  const move: Verified = record;
  /** The vault in use is another copy, and it is there: what is removed is never the last copy within reach. */
  function active() {
    const binding = Authority.prepared(profile);
    if (!movedOn(move, binding)) throw stale();
    checkCatalog(binding);
    return binding.root;
  }
  const root = active();
  const { source } = move;
  if (!(await exists(source))) {
    // Gone from a drive that is here: nothing is left to remove, and nothing is freed now.
    if (await forgotten(receipt))
      return { removed: true as const, uniqueBytes: 0, freeSpaceChange: 0 };
    throw new Refusal("away", "The old copy's drive is not connected");
  }
  const old = await checkInactive(move, "source").catch(ours);
  const writer = lockInactive(source);
  let closed = false;
  try {
    const list: Entry[] = [];
    said().step("reading", move.original.bytes);
    const before = await walk(source, list).catch(ours);
    const remaining = suffixes(list);
    if (
      !remaining.length ||
      (move.phase === "retiring"
        ? !move.remaining?.includes(remaining[0]!)
        : !sameProof(move.original, before))
    )
      throw stale();
    await assertCurrent(receipt);
    active();
    writer.check();
    const expected = sha256(sha256(receipt.body) + remaining[0]);
    if (confirmed === undefined)
      return {
        source,
        active: root,
        uniqueBytes: before.bytes,
        confirmation: expected,
        interrupted: move.phase === "retiring",
      };
    if (typeof confirmed === "function") confirmed(expected);
    else if (confirmed !== expected) throw new Error("Review the old-copy removal preview first");
    const free = await statfs(source, { bigint: true });
    const batch = 256;
    for (let i = 0; i < list.length; i++) {
      if (i % batch === 0) {
        await assertCurrent(receipt);
        active();
        writer.check();
        receipt = checkpoint(receipt, {
          ...move,
          phase: "retiring",
          remaining: remaining.slice(i, i + batch + 1),
        });
      }
      const item = list[i]!;
      await directory(dirname(item.path));
      const now = await lstat(item.path, { bigint: true });
      writer.check();
      if (now.dev !== old.dev || now.ino !== item.inode || now.mode !== item.mode) throw stale();
      if (item.kind === "file") {
        if (!now.isFile() || now.size !== item.size || now.mtimeNs !== item.mtime) throw stale();
        await unlink(item.path);
      } else {
        if (!now.isDirectory()) throw stale();
        await rmdir(item.path);
      }
    }
    writer.check();
    closed = true;
    writer.close(true);
    await rmdir(source);
    await syncDirectory(dirname(source));
    await assertCurrent(receipt);
    await unlink(receipt.path);
    await syncDirectory(profile);
    const after = await statfs(dirname(source), { bigint: true });
    return {
      removed: true,
      uniqueBytes: before.bytes,
      freeSpaceChange: Number(after.bavail * after.bsize - free.bavail * free.bsize),
    };
  } finally {
    if (!closed) writer.close();
  }
}
