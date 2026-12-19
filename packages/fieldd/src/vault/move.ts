import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, open, readdir, statfs } from "node:fs/promises";
import { dirname, join } from "node:path";
import { copyVerified } from "./migration-copy";
import { directory, fingerprint, readSafe } from "./migration-io";

import { changed, isWriterFile, moveEvidence, payloadBytes, VaultLinks } from "./move-evidence";
import {
  activeSide,
  assertCurrent,
  bindingDigest,
  checkpoint,
  type MoveRecord,
  type Proof,
  type Receipt,
  receiptPath,
  type Verified,
} from "./move-journal";
import { nativeVolume } from "./native";
import { assertRootPermissions, makePrivateRoot } from "./privacy";
import { said } from "./progress";
import { syncDirectory } from "./seal";
import { assertUnmanagedDestination, type Binding, lockInactive } from "./storage";

/** Only an offline, exclusively held vault may be replicated. The source is
 * retained. An incomplete destination is never selected automatically. */
async function copyClosedVault(from: string, to: string, check: () => void) {
  const volume = await statfs(to, { bigint: true });
  const links = new VaultLinks();
  const sourceDev = (await lstat(from, { bigint: true })).dev;
  const target = await directory(to);
  let copied = 0n;
  const telling = said();
  telling.step("copying", await payloadBytes(from));
  async function visit(src: string, dst: string, depth: number, owner: string) {
    if (depth > 128) throw new Error("Too many directory levels");
    check();
    telling.check();
    const s = await lstat(src, { bigint: true });
    if (s.dev !== sourceDev || (!s.isFile() && !s.isDirectory()))
      throw new Error("Unsupported entry or nested mount");
    if (s.isDirectory()) {
      if (depth > 0) await mkdir(dst, { mode: 0o700 });
      const destDir = await directory(dst);
      if (destDir.dev !== target.dev) throw new Error("Destination mount changed");
      const names = (await readdir(src)).sort();
      for (const name of names) {
        if (depth === 0 && isWriterFile(name)) continue;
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
  const plan: MoveRecord = {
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
  const receipt = checkpoint(receiptPath(profile, operation), plan);
  assertUnmanagedDestination(destination);
  await makePrivateRoot(destination);
  const target = await directory(destination);
  const guard = lockInactive(destination);
  try {
    const check = () => {
      ctx.check();
      guard.check();
    };
    await copyClosedVault(source.root, destination, check);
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
    checkpoint(receipt, verified);
    check();
    said().step("switching");
    ctx.commit(ready);
    checkpoint(receipt, { ...verified, phase: "retained" });
    return operation;
  } finally {
    guard.close();
  }
}
