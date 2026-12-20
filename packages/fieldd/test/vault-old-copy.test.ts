import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { initializeStorage } from "../src/vault/adapters";
import * as metadata from "../src/vault/metadata";
import * as journal from "../src/vault/move-journal";
import { receiptPath } from "../src/vault/move-journal";
import * as native from "../src/vault/native";
import { runVault } from "../src/vault/offline";
import { moveVerified } from "../src/vault/owners";
import { oldCopies, retirement } from "../src/vault/retirement";
import { Vault } from "../src/vault/storage";
import { bytesIn } from "./vault-trial";

// The old copy of a moved vault, and when it may go (2026-12-19): after any amount of use, with the vault open, and
// never when the vault in use is not there. Every path is under a folder this file made.

const held: Vault[] = [];
const homes: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env["VF_VAULT_CONFIRMATION"];
  for (const vault of held.splice(0)) vault.close();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});
function attach(profile: string) {
  const vault = Vault.attach(profile)!;
  held.push(vault);
  return vault;
}
function close(vault: Vault) {
  held.splice(held.indexOf(vault), 1);
  vault.close();
}

/** A vault with something in it, moved once: the old copy is at `source`, and the vault in use is open. `drive`: the
 * folder the old copy stands in, as a drive's own folder of the system's holds it where the drive is mounted, or a
 * folder the person chose on it. */
async function moved(drive?: string) {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-old-")));
  homes.push(home);
  const profile = join(home, "profile"),
    source = drive ? join(home, drive, "VibeField Vault") : join(home, "source"),
    destination = join(home, "destination");
  mkdirSync(profile);
  if (drive) mkdirSync(join(home, drive), { recursive: true });
  await initializeStorage(profile, source);
  const first = attach(profile);
  const made = first.dataset("publications", "local").derived;
  writeFileSync(join(made, "kept"), "what the person made", { mode: 0o400 });
  linkSync(join(made, "kept"), join(made, "kept again"));
  const operation = await moveVerified(first, profile, destination, {});
  const vault = attach(profile);
  expect(vault.root).toBe(destination);
  return { home, profile, source, destination, operation, vault };
}
async function remove(profile: string, operation: string) {
  const { confirmation } = await retirement(profile, operation);
  return retirement(profile, operation, confirmation);
}

it("goes after a day of use, with the vault open, and nothing of the vault in use is touched", async () => {
  const { profile, source, destination, operation, vault } = await moved();
  // A day of use: what was there changed, something new was saved, and the catalog grew by an account's records.
  const made = vault.dataset("publications", "local").derived;
  writeFileSync(join(vault.dataset("boards", "local").data, "docs", "saved today"), "new");
  unlinkSync(join(made, "kept again"));
  vault.dataset("app-data", "login:someone@example.invalid", true);
  const before = bytesIn(destination);
  const [copy] = (await oldCopies(profile)).copies;
  expect(copy).toMatchObject({ operation, source, connected: true });
  expect(copy?.bytes).toBeGreaterThan("what the person made".length);
  // the vault stays open through it, as it is while VibeField runs
  expect(await remove(profile, operation)).toMatchObject({ removed: true });
  vault.check();
  expect(existsSync(source)).toBe(false);
  expect(existsSync(receiptPath(profile, operation))).toBe(false);
  expect(bytesIn(destination)).toEqual(before);
  expect((await oldCopies(profile)).copies).toEqual([]);
  await expect(retirement(profile, operation)).rejects.toThrow();
}, 120000);

it("stays when the old copy is no longer what the move left", async () => {
  for (const change of [
    (source: string) => writeFileSync(join(source, "datasets", "added"), "somebody's"),
    (source: string) => unlinkSync(join(source, "vault.json")),
    (source: string, kept: string) => {
      unlinkSync(kept);
      writeFileSync(kept, "what the person made", { mode: 0o400 }); // the same bytes, another file
    },
  ]) {
    const { profile, source, operation, vault } = await moved();
    const kept = join(
      source,
      "datasets",
      vault.catalog().datasets.find((d) => d.kind === "publications")!.id,
      "derived",
      "kept again",
    );
    change(source, kept);
    const was = bytesIn(source);
    await expect(retirement(profile, operation)).rejects.toMatchObject({ reason: "changed" });
    expect(bytesIn(source)).toEqual(was);
    expect(existsSync(receiptPath(profile, operation))).toBe(true);
  }
}, 240000);

it("stays, and so does its receipt, when the preview is not the one that was reviewed", async () => {
  const { profile, source, operation } = await moved();
  const { confirmation } = await retirement(profile, operation);
  const was = bytesIn(source);
  await expect(retirement(profile, operation, "0".repeat(64))).rejects.toThrow("preview");
  // changed after the preview: the confirmation is of a tree that is no longer there
  appendFileSync(join(source, "datasets", "late"), "x");
  await expect(retirement(profile, operation, confirmation)).rejects.toThrow("Keep both");
  unlinkSync(join(source, "datasets", "late"));
  expect(bytesIn(source)).toEqual(was);
}, 120000);

it("stays while the vault in use is not there: the copy within reach is never the one removed", async () => {
  const { profile, source, destination, operation, vault } = await moved();
  close(vault);
  const was = bytesIn(source);
  // the drive of the vault in use is away
  renameSync(destination, `${destination}.away`);
  await expect(retirement(profile, operation)).rejects.toThrow();
  // another folder stands at its place
  mkdirSync(destination, { mode: 0o700 });
  await expect(retirement(profile, operation)).rejects.toThrow();
  rmSync(destination, { recursive: true });
  expect(bytesIn(source)).toEqual(was);
  renameSync(`${destination}.away`, destination);
  expect(await remove(profile, operation)).toMatchObject({ removed: true });
}, 120000);

it("waits while its own drive is away, and is never looked for at a place that is not there", async () => {
  const { home, profile, source, operation } = await moved("Old");
  const mount = dirname(source);
  const away = async () => {
    expect((await oldCopies(profile)).copies).toMatchObject([
      { operation, connected: false, drive: null },
    ]);
    await expect(retirement(profile, operation)).rejects.toMatchObject({ reason: "away" });
    expect(existsSync(receiptPath(profile, operation))).toBe(true);
  };
  // The drive is not connected: nothing is mounted at its place, so the place itself is not there, and the nearest
  // folder above it that is there is the computer's own.
  const real = native.nativeVolume;
  vi.spyOn(native, "nativeVolume").mockImplementation((path) =>
    path === home ? "the computer's own drive" : real(path),
  );
  renameSync(mount, join(home, "elsewhere"));
  await away();
  vi.restoreAllMocks();
  renameSync(join(home, "elsewhere"), mount);
  // Another drive stands at its place: the folder there is another volume's, and the copy is not in it.
  vi.spyOn(native, "nativeVolume").mockImplementation((path) =>
    path === mount ? "another drive" : real(path),
  );
  renameSync(source, join(home, "on the drive that is away"));
  await away();
  vi.restoreAllMocks();
  renameSync(join(home, "on the drive that is away"), source);
  expect((await oldCopies(profile)).copies).toMatchObject([{ operation, connected: true }]);
  expect(await remove(profile, operation)).toMatchObject({ removed: true });
}, 120000);

it("is forgotten once its folder is gone from a drive that is here, and only then", async () => {
  // The person put it in the Trash.
  const first = await moved("Old");
  rmSync(first.source, { recursive: true });
  expect((await oldCopies(first.profile)).copies).toEqual([]);
  expect(existsSync(receiptPath(first.profile, first.operation))).toBe(false);
  // Listed before it went, and Remove pressed after: there is nothing left to remove, and nothing is freed now.
  const second = await moved("Old");
  expect((await oldCopies(second.profile)).copies).toHaveLength(1);
  rmSync(second.source, { recursive: true });
  expect(await retirement(second.profile, second.operation)).toEqual({
    removed: true,
    uniqueBytes: 0,
    freeSpaceChange: 0,
  });
  expect(existsSync(receiptPath(second.profile, second.operation))).toBe(false);
  // A removal cut short after the copy's last entry and before its receipt went: the process ends at the check that
  // comes before the receipt's removal, once the copy's folder is gone. (Removing the folder from beside the removal
  // while it runs cannot model it on Windows, where the removal's own writer lock keeps the folder from going.)
  const third = await moved("Old");
  const { confirmation } = await retirement(third.profile, third.operation);
  const real = journal.assertCurrent;
  vi.spyOn(journal, "assertCurrent").mockImplementation(async (receipt) => {
    if (!existsSync(third.source)) throw new Error("simulated process exit");
    return real(receipt);
  });
  await expect(retirement(third.profile, third.operation, confirmation)).rejects.toThrow();
  vi.restoreAllMocks();
  expect(existsSync(third.source)).toBe(false);
  expect(existsSync(receiptPath(third.profile, third.operation))).toBe(true);
  expect((await oldCopies(third.profile)).copies).toEqual([]);
  expect(existsSync(receiptPath(third.profile, third.operation))).toBe(false);
}, 240000);

it("is forgotten once the folder the person chose for it goes with it, from a drive that is here or this computer", async () => {
  // Moved into a folder chosen on the drive, then moved again: the old copy is in that folder, and the person deletes
  // the folder. The nearest folder above it that is there is on the copy's own drive.
  const first = await moved("Old/Chosen");
  rmSync(dirname(first.source), { recursive: true });
  expect((await oldCopies(first.profile)).copies).toEqual([]);
  expect(existsSync(receiptPath(first.profile, first.operation))).toBe(false);
  // Listed before it went, and Remove pressed after
  const second = await moved("Old/Chosen");
  expect((await oldCopies(second.profile)).copies).toHaveLength(1);
  rmSync(join(second.home, "Old"), { recursive: true });
  expect(await retirement(second.profile, second.operation)).toEqual({
    removed: true,
    uniqueBytes: 0,
    freeSpaceChange: 0,
  });
  expect(existsSync(receiptPath(second.profile, second.operation))).toBe(false);
}, 240000);

it("stays while somebody holds it", async () => {
  const { profile, source, operation } = await moved();
  // a writer's record that was never resolved
  writeFileSync(join(source, "LOCK"), "{}");
  await expect(retirement(profile, operation)).rejects.toThrow("unresolved writer");
  unlinkSync(join(source, "LOCK"));
  expect(await remove(profile, operation)).toMatchObject({ removed: true });
}, 120000);

it("a vault moved twice has two old copies, and each goes alone, in either order", async () => {
  for (const order of [
    [0, 1],
    [1, 0],
  ]) {
    const { home, profile, source, destination, operation, vault } = await moved();
    close(vault);
    const again = attach(profile);
    const third = join(home, "third");
    const second = await moveVerified(again, profile, third, {});
    const now = attach(profile);
    expect(now.root).toBe(third);
    const { copies } = await oldCopies(profile);
    expect(copies.map((copy) => copy.source).sort()).toEqual([destination, source].sort());
    const all = [
      { operation, at: source },
      { operation: second, at: destination },
    ];
    for (const i of order) {
      expect(await remove(profile, all[i]!.operation)).toMatchObject({ removed: true });
      expect(existsSync(all[i]!.at)).toBe(false);
      now.check();
    }
    expect((await oldCopies(profile)).copies).toEqual([]);
    expect(readFileSync(join(now.dataset("publications", "local").derived, "kept"), "utf8")).toBe(
      "what the person made",
    );
  }
}, 240000);

it("takes no receipt it did not sign, and none of a move that never switched", async () => {
  const { profile, source, operation } = await moved();
  const path = receiptPath(profile, operation);
  const signed = readFileSync(path, "utf8");
  const receipt = JSON.parse(signed);
  // somebody points the receipt at another tree
  writeFileSync(path, JSON.stringify({ ...receipt, source: join(source, "..", "profile") }));
  expect((await oldCopies(profile)).copies).toEqual([]);
  await expect(retirement(profile, operation)).rejects.toThrow();
  writeFileSync(path, JSON.stringify({ ...receipt, phase: "verified" }));
  await expect(retirement(profile, operation)).rejects.toThrow();
  writeFileSync(path, signed);
  expect((await oldCopies(profile)).copies).toMatchObject([{ operation }]);
  expect(existsSync(join(profile, "storage-vault.v1.json"))).toBe(true);
}, 120000);

it("a removal that is cut short leaves a remainder that only a new preview removes", async () => {
  const { profile, source, operation, vault } = await moved();
  const { confirmation } = await retirement(profile, operation);
  const save = metadata.persist;
  let batches = 0;
  vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
    save(path, data, create);
    // the process ends right after the first batch's remainder was written
    if (path.includes("vault-move-") && (data as { phase?: string }).phase === "retiring")
      if (++batches === 1) throw new Error("simulated process exit");
  });
  await expect(retirement(profile, operation, confirmation)).rejects.toThrow("simulated");
  vi.restoreAllMocks();
  expect(existsSync(source)).toBe(true);
  vault.check();
  expect((await oldCopies(profile)).copies).toMatchObject([{ operation, connected: true }]);
  await expect(retirement(profile, operation, confirmation)).rejects.toThrow("preview");
  const again = await retirement(profile, operation);
  expect(again.interrupted).toBe(true);
  expect(await retirement(profile, operation, again.confirmation)).toMatchObject({
    removed: true,
  });
  expect(existsSync(source)).toBe(false);
}, 120000);

it("the desktop's worker lists it, previews it and removes it beside an open vault, by a fresh confirmation alone", async () => {
  const { profile, source, operation, vault } = await moved();
  const worker = (args: string[], confirmation?: string) => {
    if (confirmation) process.env["VF_VAULT_CONFIRMATION"] = confirmation;
    else delete process.env["VF_VAULT_CONFIRMATION"];
    return runVault(args, true) as Promise<Record<string, unknown>>;
  };
  expect(await worker(["old-copies", profile])).toMatchObject({
    copies: [{ operation, source, connected: true }],
  });
  const plan = await worker(["plan-retire", profile, operation]);
  expect(plan).toMatchObject({ source, active: vault.root, interrupted: false });
  const confirmation = plan["confirmation"] as string;
  expect(confirmation).toMatch(/^[0-9a-f]{76}$/);
  // no confirmation, one of another shape, one of another time, and a name that is no receipt's
  await expect(worker(["retire", profile, operation])).rejects.toThrow("preview changed");
  await expect(worker(["retire", profile, operation], "f".repeat(64))).rejects.toThrow();
  const stale = (Date.now() - 16 * 60_000).toString(16).padStart(12, "0") + confirmation.slice(12);
  await expect(worker(["retire", profile, operation], stale)).rejects.toThrow("preview changed");
  const other = confirmation.slice(0, 75) + (confirmation.endsWith("0") ? "1" : "0");
  await expect(worker(["retire", profile, operation], other)).rejects.toThrow("changed");
  await expect(worker(["retire", profile, "../profile"], confirmation)).rejects.toThrow(
    "Unsupported",
  );
  expect(existsSync(source)).toBe(true);
  expect(await worker(["retire", profile, operation], confirmation)).toMatchObject({
    removed: true,
  });
  expect(existsSync(source)).toBe(false);
  vault.check();
}, 120000);
