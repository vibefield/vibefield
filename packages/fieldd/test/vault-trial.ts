import { lstatSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { expect } from "vitest";
import { backup, readSnapshot } from "../src/vault/backup";
import type { Holdings } from "../src/vault/holdings";
import { sha256 } from "../src/vault/migration-io";
import { planVerifiedMove, verifyOwners } from "../src/vault/owners";
import { reviewRecovery } from "../src/vault/recovery-review";
import { recoveryKey, seal } from "../src/vault/seal";
import { type Snapshot, snapshot } from "../src/vault/snapshot";
import { Vault } from "../src/vault/storage";

// What a vault with damage and strays in it goes through (2026-12-16), for the rows of each owner.

/** What an owner's check says, without the listing it read: two answers of one vault are then one another's equal. */
export async function said<T extends { held: Holdings }>(check: Promise<T>) {
  const { held, ...report } = await check;
  const { left, unchecked, unkeyed } = held;
  return { ...report, left, unchecked, unkeyed, damage: Object.fromEntries(held.damage) };
}

/** A path as an archive names it: with `/` on every platform. */
export const slashed = (path: string) => path.split(sep).join("/");

/** The drive with the vault at `root` is pulled out, and is found at `to` from then on. Windows renames no folder that
 * has a file open in it, and an attached vault holds its writer file open (vault-native.test.ts). So there the
 * attachment ends first: the stores meet a vault that answers nothing, and a path with nothing at it, as they do
 * everywhere. That an open vault notices a loss by itself is shown there by the row that removes an owner's folder
 * (vault-homes.test.ts). */
export function unplug(vault: Vault, root: string, to: string) {
  if (process.platform === "win32") vault.close();
  renameSync(root, to);
}

/** Every file under `dir` with its bytes, but a vault's writer file: it is empty, and Windows reads no file that another
 * holds locked. */
export const bytesIn = (dir: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name !== ".vault-writer")
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => [slashed(relative(dir, path)), readFileSync(path, "latin1")]),
  );

/** A move planned, then a backup, its check, a private restore and its review, all of one vault. Every step says the
 * same of what could not be checked, and the copy has the source's digest. Answers what was said, what was left out, and
 * the restored copy to look at. */
export async function trial(
  at: { home: string; profile: string; key: string; vault: Vault },
  look: (copy: { profile: string; vault: Vault }) => unknown = () => {},
) {
  const { home, profile, key, vault } = at;
  const [out, dest] = [join(home, "trial.vfbackup"), join(home, "trial")];
  const before = await verifyOwners(profile, vault.root, vault.catalog(), {});
  const moved = await planVerifiedMove(vault, profile, join(home, "elsewhere"), {});
  const made = await backup(profile, vault, out, key, {});
  try {
    const checked = await readSnapshot(out, key);
    const restored = await readSnapshot(out, key, dest);
    const reviewed = await reviewRecovery(out, key, dest, {});
    for (const { unchecked } of [moved, made, checked, restored, reviewed])
      expect(unchecked).toEqual(before.unchecked);
    for (const { left } of [checked, restored, reviewed]) expect(left).toEqual(made.left);
    const user = join(dest, "profile");
    const copy = Vault.attach(user)!;
    try {
      const after = await verifyOwners(user, copy.root, copy.catalog(), {});
      expect(after.digest).toBe(before.digest);
      expect(after.unchecked).toEqual(before.unchecked);
      expect([...after.held.values()].flat().flatMap((held) => held.left)).toEqual([]);
      await look({ profile: user, vault: copy });
    } finally {
      copy.close();
    }
  } finally {
    rmSync(out);
    if (lstatSync(dest, { throwIfNoEntry: false })) rmSync(dest, { recursive: true });
  }
  return { unchecked: before.unchecked.items, left: made.left.items, digest: before.digest };
}

/** An archive of somebody else's making, sealed with the key: what is in its files, and what its manifest says. */
export async function forge(
  { profile, vault, key, out }: { profile: string; vault: Vault; key: string; out: string },
  change: (files: Map<string, Buffer>) => void,
  tell: (manifest: Snapshot) => void = () => {},
) {
  const owners = await verifyOwners(profile, vault.root, vault.catalog(), {});
  const { manifest, encode } = await snapshot(profile, vault, owners);
  const all: Uint8Array[] = [];
  for await (const bytes of encode()) all.push(bytes);
  const plain = Buffer.concat(all);
  const files = new Map<string, Buffer>();
  let offset = 4 + plain.readUInt32BE();
  for (const e of manifest.entries) {
    if (e.kind !== "file") continue;
    files.set(e.name, plain.subarray(offset, offset + e.size));
    offset += e.size;
  }
  change(files);
  const held = [...files.values()];
  for (const e of manifest.entries)
    if (e.kind === "file") {
      const bytes = files.get(e.name)!;
      Object.assign(e, { size: bytes.length, digest: sha256(bytes) });
    }
  manifest.bytes = held.reduce((sum, bytes) => sum + bytes.length, 0);
  tell(manifest);
  const body = Buffer.from(JSON.stringify(manifest));
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  await seal(
    out,
    await recoveryKey(key),
    (async function* () {
      yield header;
      yield body;
      yield* held;
    })(),
  );
}
