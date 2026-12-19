import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, open, readdir, rmdir, statfs, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { copyVerified } from "./migration-copy";
import { directory, fingerprint, readSafe } from "./migration-io";

import { changed, isWriterFile, moveEvidence, payloadBytes, VaultLinks } from "./move-evidence";
import {
  activeSide,
  assertCurrent,
  bindingDigest,
  checkpoint,
  type Proof,
  type Receipt,
  receiptPath,
  type Staged,
  type Unverified,
  type Verified,
} from "./move-journal";
import { nativeVolume } from "./native";
import { assertRootPermissions, makePrivateRoot } from "./privacy";
import { said } from "./progress";
import { syncDirectory } from "./seal";
import { assertUnmanagedDestination, type Binding, lockInactive } from "./storage";

// WHAT A MOVE THAT DID NOT SWITCH LEAVES BEHIND: NOTHING (2026-12-19). A move makes one folder, and until it switches
// that folder is nobody's vault. A run that stops before the switch (the person's Cancel, a refusal, a check that
// failed) takes back what it made, and so does the next start after a run that was killed (settle.ts). What "it made"
// is, exactly: the folder at the destination that is still the folder the move created (`Staged`), and in it only
// names the move wrote. One name there that it did not write, and nothing is removed.

/** What one move made at its destination: the root, and every name it wrote under it, by its path from the root. */
export type Made = Staged & { root: string; names: Map<string, "file" | "directory"> };

/** The manager's own files at the top of a root, which no copy lists: the marker, a write of it that was cut short,
 * and the writer's anchor. */
const ownAtTop = (name: string) =>
  name === ".vault-writer" || /^vault\.json(?:\.[0-9a-f-]{36})?$/.test(name);

/** Removes what a move made, children first. Answers whether it did: false, and nothing was removed, when another
 * folder stands at its place or it holds a name the move did not write. */
export async function discard(made: Made): Promise<boolean> {
  const root = await lstat(made.root, { bigint: true }).catch(() => undefined);
  if (
    !root?.isDirectory() ||
    root.ino.toString() !== made.inode ||
    nativeVolume(made.root) !== made.volume
  )
    return false;
  const found: { path: string; kind: "file" | "directory" }[] = [];
  async function visit(dir: string, under: string): Promise<boolean> {
    for (const name of (await readdir(dir)).sort()) {
      const path = join(dir, name);
      const at = under ? `${under}/${name}` : name;
      const info = await lstat(path, { bigint: true });
      const kind = info.isDirectory() ? "directory" : info.isFile() ? "file" : undefined;
      const written = made.names.get(at) ?? (!under && ownAtTop(name) ? "file" : undefined);
      if (!kind || kind !== written || info.dev !== root!.dev) return false;
      if (kind === "directory" && !(await visit(path, at))) return false;
      found.push({ path, kind });
    }
    return true;
  }
  if (!(await visit(made.root, ""))) return false;
  for (const { path, kind } of found) await (kind === "file" ? unlink(path) : rmdir(path));
  await rmdir(made.root);
  await syncDirectory(dirname(made.root));
  return true;
}

/** The profile would not take a receipt: its drive is in trouble, so nothing more is written, and nothing is removed. */
class Unrecorded extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : "The move's receipt could not be written", {
      cause,
    });
  }
}
function recorded<T>(write: () => T): T {
  try {
    return write();
  } catch (error) {
    throw new Unrecorded(error);
  }
}

/** Only an offline, exclusively held vault may be replicated. The source is
 * retained. An incomplete destination is never selected automatically. */
async function copyClosedVault(from: string, to: string, check: () => void, names: Made["names"]) {
  const volume = await statfs(to, { bigint: true });
  const links = new VaultLinks();
  const sourceDev = (await lstat(from, { bigint: true })).dev;
  const target = await directory(to);
  let copied = 0n;
  const telling = said();
  telling.step("copying", await payloadBytes(from));
  async function visit(src: string, dst: string, depth: number, owner: string, at: string) {
    if (depth > 128) throw new Error("Too many directory levels");
    check();
    telling.check();
    const s = await lstat(src, { bigint: true });
    if (s.dev !== sourceDev || (!s.isFile() && !s.isDirectory()))
      throw new Error("Unsupported entry or nested mount");
    // Said before it is made: a write that was cut short is this move's too.
    if (depth > 0) names.set(at, s.isDirectory() ? "directory" : "file");
    if (s.isDirectory()) {
      if (depth > 0) await mkdir(dst, { mode: 0o700 });
      const destDir = await directory(dst);
      if (destDir.dev !== target.dev) throw new Error("Destination mount changed");
      const listed = (await readdir(src)).sort();
      for (const name of listed) {
        if (depth === 0 && isWriterFile(name)) continue;
        const parent = await directory(dst);
        if (parent.dev !== target.dev || parent.ino !== destDir.ino)
          throw new Error("Destination directory changed");
        await visit(
          join(src, name),
          join(dst, name),
          depth + 1,
          depth === 1 ? name : owner,
          at ? `${at}/${name}` : name,
        );
      }
      if (JSON.stringify(listed) !== JSON.stringify((await readdir(src)).sort()))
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
  await visit(from, to, 0, "", "");
  links.complete();
}

type Context = {
  profile: string;
  source: Binding;
  destination: string;
  check: () => void;
  prepare: (instance: string, existing: boolean) => Binding;
  commit: (binding: Binding) => void;
};
type Verify = (
  staged: string,
) => Promise<{ original: Proof; replacement: Proof; ownerDigest?: string }>;
export type MoveRequest = { receipt: Receipt } & (
  | { action: "cancel" }
  | { action: "resume"; owners: () => Promise<string> }
);

export function sameProof(expected: Proof, current: Proof) {
  return (
    expected.digest === current.digest &&
    expected.inode === current.inode &&
    expected.bytes === current.bytes
  );
}

export async function checkInactive(record: Verified, side: "source" | "destination") {
  const root = record[side];
  const info = await directory(root);
  assertUnmanagedDestination(root);
  assertRootPermissions(root, info, true);
  const marker = JSON.parse(
    (await readSafe(join(root, "vault.json"), 4096, true)).toString("utf8"),
  );
  const inode = side === "source" ? record.original.inode : record.replacement.inode;
  const volume = side === "source" ? record.sourceVolume : record.destinationVolume;
  const instance = side === "source" ? record.sourceInstance : record.destinationInstance;
  if (
    info.ino.toString() !== inode ||
    marker.id !== record.id ||
    marker.version !== 1 ||
    marker.recovery !== undefined ||
    marker.instanceId !== instance ||
    marker.profileId !== record.profileId ||
    marker.volumeId !== volume ||
    nativeVolume(root) !== volume
  )
    throw changed();
  return info;
}

async function reconcile(ctx: Context, request: MoveRequest) {
  const { receipt } = request;
  const { record } = receipt;
  if (
    receipt.path !== receiptPath(ctx.profile, record.operation) ||
    record.destination !== ctx.destination
  )
    throw changed();
  await assertCurrent(receipt);
  ctx.check();
  const active = activeSide(record, ctx.source);
  if (!active) throw changed();
  if (request.action === "cancel") {
    if (active !== "source" || !["copying", "verified", "cancelled"].includes(record.phase))
      throw new Error("A committed move cannot be cancelled");
    if (record.phase !== "cancelled") checkpoint(receipt, { ...record, phase: "cancelled" });
    return record.operation;
  }
  if (record.phase === "retained" && active === "destination") return record.operation;
  if (record.phase === "copying")
    throw new Error("Unverified copy. Cancel this move and retry with a fresh destination.");
  if (record.phase !== "verified" || !record.ownerDigest) throw changed();
  const other = active === "source" ? "destination" : "source";
  await checkInactive(record, other);
  const guard = lockInactive(record[other]);
  try {
    // No owner is allowed to rebind a receipt on resume. Establish exact
    // source and staged bytes before opening either owner, then recheck them.
    const checkTrees = async () => {
      if (
        !sameProof(record.original, await moveEvidence(record.source)) ||
        !sameProof(record.replacement, await moveEvidence(record.destination))
      )
        throw changed();
      ctx.check();
      guard.check();
    };
    await checkTrees();
    if ((await request.owners()) !== record.ownerDigest) throw changed();
    await checkTrees();
    await assertCurrent(receipt);
    ctx.check();
    guard.check();
    if (active === "source") {
      const ready = ctx.prepare(record.destinationInstance, true);
      if (bindingDigest(ready) !== record.destinationBinding) throw changed();
      ctx.commit(ready);
    }
    // The binding may have already switched, even though the journal still
    // says verified. Never rewrite the destination or roll back in that case.
    checkpoint(receipt, { ...record, phase: "retained" });
    return record.operation;
  } finally {
    guard.close();
  }
}

export async function journaledMove(ctx: Context, verify?: Verify, request?: MoveRequest) {
  if (request) return reconcile(ctx, request);
  const { profile, source, destination } = ctx;
  const operation = randomUUID();
  const plan: Unverified = {
    version: 2,
    operation,
    id: source.id,
    source: source.root,
    destination,
    sourceInstance: source.instanceId,
    profileId: source.profileId,
    sourceVolume: source.volumeId,
    destinationInstance: randomUUID(),
    sourceRevision: source.bindingRevision,
    sourceBinding: bindingDigest(source),
    phase: "copying",
  };
  ctx.check();
  let receipt = checkpoint(receiptPath(profile, operation), plan);
  /** The receipt of a move that left nothing goes with it. */
  const forget = async () => {
    await assertCurrent(receipt);
    await unlink(receipt.path);
    await syncDirectory(profile);
  };
  try {
    assertUnmanagedDestination(destination);
    await makePrivateRoot(destination);
  } catch (error) {
    // The folder was not there before (an existing one is refused by its name), so one that is there now is the empty
    // one this attempt made and then would not take: a drive that keeps no owner for a file, for one.
    if ((error as NodeJS.ErrnoException).code !== "EEXIST")
      await rmdir(destination).catch(() => {});
    await forget().catch(() => {});
    throw error;
  }
  const target = await directory(destination);
  const made: Made = {
    root: destination,
    inode: target.ino.toString(),
    volume: nativeVolume(destination),
    names: new Map(),
  };
  const staged = { ...plan, staged: { inode: made.inode, volume: made.volume } };
  receipt = recorded(() => checkpoint(receipt, staged));
  const guard = lockInactive(destination);
  let switching = false;
  try {
    const check = () => {
      ctx.check();
      guard.check();
    };
    await copyClosedVault(source.root, destination, check, made.names);
    await syncDirectory(dirname(destination));
    check();
    const binding = ctx.prepare(plan.destinationInstance, false);
    const supplied = await verify?.(destination);
    const original = supplied?.original ?? (await moveEvidence(source.root));
    const replacement = supplied?.replacement ?? (await moveEvidence(destination));
    if (
      !supplied &&
      "payloadDigest" in original &&
      "payloadDigest" in replacement &&
      original.payloadDigest !== replacement.payloadDigest
    )
      throw changed();
    await assertCurrent(receipt);
    const ready = ctx.prepare(plan.destinationInstance, true);
    check();
    if (bindingDigest(ready) !== bindingDigest(binding))
      throw new Error("Destination directory was replaced");
    if (
      ready.inode !== target.ino.toString() ||
      original.inode !== source.inode ||
      replacement.inode !== ready.inode
    )
      throw changed();
    const verified: Verified = {
      ...plan,
      phase: "verified",
      original,
      replacement,
      ownerDigest: supplied?.ownerDigest ?? null,
      destinationBinding: bindingDigest(ready),
      destinationVolume: ready.volumeId,
    };
    receipt = recorded(() => checkpoint(receipt, verified));
    check();
    switching = true;
    said().step("switching");
    ctx.commit(ready);
    checkpoint(receipt, { ...verified, phase: "retained" });
    return operation;
  } catch (error) {
    // From the switch on the copy may be the vault in use, and nothing of it is touched.
    if (!switching && !(error instanceof Unrecorded)) {
      guard.close();
      const gone = await discard(made).catch(() => false);
      if (gone) await forget().catch(() => {});
      else
        try {
          checkpoint(receipt, { ...staged, phase: "cancelled" });
        } catch {
          // the receipt stays as it was: the next start reads it
        }
    }
    throw error;
  } finally {
    guard.close();
  }
}
