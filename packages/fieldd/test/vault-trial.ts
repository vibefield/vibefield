import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { expect } from "vitest";
import { initializeStorage } from "../src/vault/adapters";
import { type Exported, exportFolder, MANIFEST } from "../src/vault/export";
import type { Holdings } from "../src/vault/holdings";
import { importFolder, inspectExport } from "../src/vault/import";
import { sha256 } from "../src/vault/migration-io";
import { type Companions, planVerifiedMove, verifyOwners } from "../src/vault/owners";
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

/** The manifest an export's folder holds, which is what anybody who has the folder can read. */
export const manifestOf = (folder: string): Exported =>
  JSON.parse(readFileSync(join(folder, MANIFEST), "utf8"));

/** Every byte an export's folder holds, names included: what anybody who has the folder can read. */
export function everything(folder: string): Buffer {
  const parts: Buffer[] = [];
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    parts.push(Buffer.from(`${slashed(relative(folder, path))}\n`));
    if (entry.isFile()) parts.push(readFileSync(path));
  }
  return Buffer.concat(parts);
}

/** The export in `folder` imported by a person who has just started: `dest/profile` is their profile, whose vault holds
 * nothing, and `dest/vault` becomes their vault. A second call for the same `dest` is that person importing again,
 * to a place of another name (`to`). */
export async function bringIn(folder: string, dest: string, tools: Companions = {}, to = "vault") {
  const profile = join(dest, "profile");
  if (!existsSync(profile)) {
    mkdirSync(profile, { recursive: true });
    await initializeStorage(profile, join(dest, "empty"));
  }
  const vault = Vault.attach(profile);
  if (!vault) throw new Error("no vault to import into");
  try {
    return await importFolder(profile, vault, folder, join(dest, to), tools);
  } finally {
    try {
      vault.close();
    } catch {
      // its attachment ended with the import's commit
    }
  }
}

/** A move planned, then an export, a look at it and its import by a person who has just started, all of one vault.
 * Every step says the same of what could not be checked, and the imported vault has the source's digest. Answers what
 * was said, what was left out, and the imported vault to look at. */
export async function trial(
  at: { home: string; profile: string; vault: Vault },
  look: (copy: { profile: string; vault: Vault }) => unknown = () => {},
) {
  const { home, profile, vault } = at;
  const [out, dest] = [join(home, "trial-export"), join(home, "trial")];
  const before = await verifyOwners(profile, vault.root, vault.catalog(), {});
  const moved = await planVerifiedMove(vault, profile, join(home, "elsewhere"), {});
  const made = await exportFolder(profile, vault, out, {});
  try {
    const checked = await inspectExport(profile, out);
    expect(checked.bytes).toBe(made.bytes);
    const imported = await bringIn(out, dest);
    for (const { unchecked } of [moved, made, imported])
      expect(unchecked).toEqual(before.unchecked);
    expect(imported.left).toEqual(made.left);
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
    rmSync(out, { recursive: true });
    if (lstatSync(dest, { throwIfNoEntry: false })) rmSync(dest, { recursive: true });
  }
  return { unchecked: before.unchecked.items, left: made.left.items, digest: before.digest };
}

/** An export of somebody else's making: what is in its files, and what its manifest says. `change` may alter a file's
 * bytes, add one or take one away; every file's line in the manifest is then made to match, as somebody who wants the
 * folder taken would make it. */
export async function forge(
  { profile, vault, out }: { profile: string; vault: Vault; out: string },
  change: (files: Map<string, Buffer>) => void,
  tell: (manifest: Exported) => void = () => {},
) {
  await exportFolder(profile, vault, out, {});
  const manifest = manifestOf(out);
  const files = new Map<string, Buffer>();
  for (const e of manifest.entries)
    if (e.kind === "file") files.set(e.name, readFileSync(join(out, e.name)));
  const had = new Set(files.keys());
  change(files);
  for (const [name, bytes] of files) {
    mkdirSync(dirname(join(out, name)), { recursive: true });
    writeFileSync(join(out, name), bytes);
  }
  for (const name of had) if (!files.has(name)) rmSync(join(out, name));
  for (const e of manifest.entries)
    if (e.kind === "file") {
      const bytes = files.get(e.name);
      if (bytes) Object.assign(e, { size: bytes.length, digest: sha256(bytes) });
    }
  manifest.bytes = manifest.entries.reduce((sum, e) => sum + (e.kind === "file" ? e.size : 0), 0);
  tell(manifest);
  writeFileSync(join(out, MANIFEST), `${JSON.stringify(manifest)}\n`);
}
