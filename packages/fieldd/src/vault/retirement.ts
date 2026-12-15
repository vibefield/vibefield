import { lstat, rmdir, statfs, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { directory, sha256 } from "./migration-io";
import { checkInactive, sameProof } from "./move";
import { changed, type Entry, walk } from "./move-evidence";
import { activeSide, assertCurrent, checkpoint, currentBinding, readMove } from "./move-journal";
import { type Companions, verifyOwners } from "./owners";
import { syncDirectory } from "./seal";
import { lockInactive, type Vault } from "./storage";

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

export async function retirement(
  profile: string,
  vault: Vault,
  operation: string,
  confirmation?: string,
  tools: Companions = {},
) {
  let receipt = await readMove(profile, operation);
  const move = receipt.record;
  const catalog = vault.catalog();
  if (
    (move.phase !== "retained" && move.phase !== "retiring") ||
    !move.ownerDigest ||
    activeSide(move, await currentBinding(profile, vault)) !== "destination"
  )
    throw changed();
  const { source } = move;
  const old = await checkInactive(move, "source");
  const writer = lockInactive(source);
  let closed = false;
  function guard() {
    vault.check();
    writer.check();
  }
  try {
    const list: Entry[] = [];
    const before = await walk(source, list);
    const current = await walk(vault.root);
    const remaining = suffixes(list);
    if (
      !remaining.length ||
      !sameProof(move.replacement, current) ||
      (move.phase === "retiring"
        ? !move.remaining?.includes(remaining[0]!)
        : !sameProof(move.original, before))
    )
      throw changed();
    guard();
    // Even if neither tree changed, newer enrollment, deletion marks or
    // publication state can invalidate the consent given at the first preview.
    if (
      (await verifyOwners(profile, vault.root, catalog, tools)).digest !== move.ownerDigest ||
      (move.phase !== "retiring" &&
        (await verifyOwners(profile, source, catalog, tools)).digest !== move.ownerDigest)
    )
      throw changed();
    await assertCurrent(receipt);
    guard();
    const expected = sha256(sha256(receipt.body) + remaining[0]);
    if (confirmation === undefined)
      return {
        source,
        active: vault.root,
        uniqueBytes: before.bytes,
        confirmation: expected,
        interrupted: move.phase === "retiring",
      };
    if (confirmation !== expected) throw new Error("Review the old-copy removal preview first");
    const free = await statfs(source, { bigint: true });
    const batch = 256;
    for (let i = 0; i < list.length; i++) {
      if (i % batch === 0) {
        await assertCurrent(receipt);
        guard();
        receipt = checkpoint(receipt, {
          ...move,
          phase: "retiring",
          remaining: remaining.slice(i, i + batch + 1),
        });
      }
      const item = list[i]!;
      await directory(dirname(item.path));
      const now = await lstat(item.path, { bigint: true });
      guard();
      if (now.dev !== old.dev || now.ino !== item.inode || now.mode !== item.mode) throw changed();
      if (item.kind === "file") {
        if (!now.isFile() || now.size !== item.size || now.mtimeNs !== item.mtime) throw changed();
        await unlink(item.path);
      } else {
        if (!now.isDirectory()) throw changed();
        await rmdir(item.path);
      }
    }
    guard();
    closed = true;
    writer.close(true);
    await rmdir(source);
    await syncDirectory(dirname(source));
    await assertCurrent(receipt);
    vault.check();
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
