import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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
import * as move from "../src/vault/move";
import { listMoves } from "../src/vault/move-journal";
import * as native from "../src/vault/native";
import { moveVerified } from "../src/vault/owners";
import * as privacy from "../src/vault/privacy";
import { lines, type Progress, type Step, Stopped, speaking } from "../src/vault/progress";
import { oldCopies } from "../src/vault/retirement";
import { settleMoves } from "../src/vault/settle";
import { Vault } from "../src/vault/storage";
import { bytesIn } from "./vault-trial";

// A move that does not switch leaves nothing behind (2026-12-19): stopped, refused, or killed and settled at the next
// start. Each row ends with the vault where it was, or where the move put it, and never between. Every path is under a
// folder this file made.

const held: Vault[] = [];
const homes: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const vault of held.splice(0)) vault.close();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});
function attach(profile: string) {
  const vault = Vault.attach(profile)!;
  held.push(vault);
  return vault;
}
/** Every file of a vault but the writer's own record, which each attachment writes anew. */
function tree(root: string) {
  const { LOCK: _, ...files } = bytesIn(root);
  return files;
}
const receipts = (profile: string) =>
  readdirSync(profile).filter((name) => name.startsWith("vault-move-"));

/** A vault with two files to copy, and a drive to move it to. */
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-stop-")));
  homes.push(home);
  const profile = join(home, "profile"),
    source = join(home, "source"),
    drive = join(home, "drive"),
    destination = join(drive, "VibeField Vault");
  mkdirSync(profile);
  mkdirSync(drive);
  await initializeStorage(profile, source);
  const vault = attach(profile);
  const body = Buffer.alloc(300_000, 3);
  writeFileSync(join(vault.dataset("boards", "local").derived, "a"), body);
  writeFileSync(join(vault.dataset("sparks", "local").derived, "b"), body);
  return { home, profile, source, drive, destination, vault, was: tree(source) };
}
/** The move, told to stop as soon as it says it is in `step` (and, while it copies, has copied something). */
function stoppedAt(step: Step, vault: Vault, profile: string, destination: string) {
  const told: Progress[] = [];
  const to = lines((progress) => {
    told.push(progress);
    if (progress.step === step && (step !== "copying" || (progress.done ?? 0) > 0)) to.stop();
  });
  const move = speaking(to, () => moveVerified(vault, profile, destination, {}));
  return { move, told };
}

it.each(["reading", "copying", "checking"] as const)(
  "stopped while %s, it leaves no folder and no receipt, and the vault is where it was",
  async (step) => {
    const { profile, source, destination, vault, was } = await fixture();
    const { move, told } = stoppedAt(step, vault, profile, destination);
    await expect(move).rejects.toBeInstanceOf(Stopped);
    expect(told.at(-1)?.step).toBe(step);
    expect(existsSync(destination)).toBe(false);
    expect(receipts(profile)).toEqual([]);
    vault.check();
    expect(vault.root).toBe(source);
    expect(tree(source)).toEqual(was);
    // and the same drive takes the next move
    await moveVerified(vault, profile, destination, {});
    expect(attach(profile).root).toBe(destination);
  },
  120000,
);

it("a stop that comes once it is switching changes nothing: the move ends where it was going", async () => {
  const { profile, destination, vault } = await fixture();
  const { move } = stoppedAt("switching", vault, profile, destination);
  await move;
  expect(attach(profile).root).toBe(destination);
  expect((await oldCopies(profile)).copies).toHaveLength(1);
}, 120000);

it("a check that fails takes back the copy, and a drive that will not hold a vault is left as it was found", async () => {
  const { profile, source, drive, destination, vault } = await fixture();
  await expect(
    vault.moveOffline(destination, async () => {
      throw new Error("owner rejected");
    }),
  ).rejects.toThrow("owner rejected");
  expect(readdirSync(drive)).toEqual([]);
  expect(receipts(profile)).toEqual([]);
  // the drive makes the folder and then keeps no owner for it
  const make = privacy.makePrivateRoot;
  vi.spyOn(privacy, "makePrivateRoot").mockImplementationOnce(async (path) => {
    await make(path);
    throw new Error("Private storage requires owner-only permissions");
  });
  await expect(moveVerified(vault, profile, destination, {})).rejects.toThrow("owner-only");
  expect(readdirSync(drive)).toEqual([]);
  expect(receipts(profile)).toEqual([]);
  expect(vault.root).toBe(source);
  vault.check();
}, 120000);

it("removes nothing when the copy holds a name the move did not write", async () => {
  const { profile, source, destination, vault } = await fixture();
  const stray = join(destination, "datasets", "somebody's");
  await expect(
    vault.moveOffline(destination, async () => {
      writeFileSync(stray, "not the move's");
      throw new Error("owner rejected");
    }),
  ).rejects.toThrow("owner rejected");
  expect(existsSync(stray)).toBe(true);
  expect(existsSync(join(destination, "vault.json"))).toBe(true);
  // the receipt stays, and says the move was cancelled with its copy kept
  expect(await listMoves(profile, vault)).toMatchObject([{ phase: "cancelled", destination }]);
  expect(vault.root).toBe(source);
  expect(await settleMoves(profile)).toEqual({ removed: 0, noted: 0, left: 1 });
  expect(existsSync(stray)).toBe(true);
  // once the name is gone, the next start finishes it
  unlinkSync(stray);
  expect(await settleMoves(profile)).toEqual({ removed: 1, noted: 0, left: 0 });
  expect(existsSync(destination)).toBe(false);
  expect(receipts(profile)).toEqual([]);
}, 120000);

/** The process dies as the receipt's `phase` is being written. `saved`: the write reached the disk first. Nothing
 * runs after a kill, so nothing here takes anything back. */
async function killedAt(phase: "verified" | "retained", saved: boolean) {
  const all = await fixture();
  const save = metadata.persist;
  vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
    if (path.includes("vault-move-") && (data as { phase?: string }).phase === phase) {
      if (saved) save(path, data, create);
      throw new Error("simulated process exit");
    }
    save(path, data, create);
  });
  await expect(moveVerified(all.vault, all.profile, all.destination, {})).rejects.toThrow(
    "simulated process exit",
  );
  vi.restoreAllMocks();
  all.vault.close();
  return all;
}

it("killed while it copied: the next start removes the part of a copy, and its receipt", async () => {
  const { profile, source, destination, was } = await killedAt("verified", false);
  // a part of a copy: one file never arrived, another was cut short
  const datasets = join(destination, "datasets");
  const ids = readdirSync(datasets).filter((name) => existsSync(join(datasets, name, "derived")));
  for (const id of ids)
    for (const entry of readdirSync(join(datasets, id, "derived"), { withFileTypes: true }))
      if (entry.isFile()) writeFileSync(join(datasets, id, "derived", entry.name), "cut short");
  rmSync(join(datasets, ids.at(-1)!), { recursive: true });
  expect(await settleMoves(profile)).toEqual({ removed: 1, noted: 0, left: 0 });
  expect(existsSync(destination)).toBe(false);
  expect(receipts(profile)).toEqual([]);
  expect(attach(profile).root).toBe(source);
  expect(tree(source)).toEqual(was);
  expect(await settleMoves(profile)).toEqual({ removed: 0, noted: 0, left: 0 });
}, 120000);

it("killed after the check and before the switch: the whole copy goes, and the vault is where it was", async () => {
  const { profile, source, destination, was } = await killedAt("verified", true);
  expect(existsSync(join(destination, "vault.json"))).toBe(true);
  expect(await settleMoves(profile)).toEqual({ removed: 1, noted: 0, left: 0 });
  expect(existsSync(destination)).toBe(false);
  expect(receipts(profile)).toEqual([]);
  expect(attach(profile).root).toBe(source);
  expect(tree(source)).toEqual(was);
}, 120000);

it("killed after the switch: the next start notes it, and the vault is the copy", async () => {
  const { profile, source, destination } = await killedAt("retained", false);
  expect(await settleMoves(profile)).toEqual({ removed: 0, noted: 1, left: 0 });
  expect(existsSync(source)).toBe(true);
  const vault = attach(profile);
  expect(vault.root).toBe(destination);
  expect((await oldCopies(profile)).copies).toMatchObject([{ source, connected: true }]);
  expect(await settleMoves(profile)).toEqual({ removed: 0, noted: 0, left: 0 });
}, 120000);

it("killed after the switch and moved again before any start: the later move's old copy is never taken for the first move's copy", async () => {
  const { home, profile, source, destination } = await killedAt("retained", false);
  // No start of the desktop's came between (the operator's own command line): the first receipt still says verified.
  const third = join(home, "third");
  await moveVerified(attach(profile), profile, third, {});
  const now = attach(profile);
  expect(now.root).toBe(third);
  const left = tree(destination);
  // The binding names neither the first move's copy nor the vault it left: nothing of the first move's is settled.
  expect(await settleMoves(profile)).toEqual({ removed: 0, noted: 0, left: 1 });
  expect(tree(destination)).toEqual(left);
  expect((await oldCopies(profile)).copies.map((copy) => copy.source)).toEqual([destination]);
  expect(existsSync(source)).toBe(true);
  now.check();
}, 120000);

it("killed before the switch, its copy in a folder the person then deletes: the next start forgets it, by the nearest folder still there on its drive", async () => {
  const { profile, source, drive, was } = await killedAt("verified", false);
  rmSync(drive, { recursive: true });
  expect(await settleMoves(profile)).toEqual({ removed: 1, noted: 0, left: 0 });
  expect(receipts(profile)).toEqual([]);
  expect(attach(profile).root).toBe(source);
  expect(tree(source)).toEqual(was);
}, 120000);

it.skipIf(process.platform === "win32")(
  "a start's settling holds an unswitched copy locked until it is gone: a run that comes back meanwhile cannot take it",
  async () => {
    const { profile, source, destination } = await killedAt("verified", false);
    const real = move.discard;
    const taken: boolean[] = [];
    vi.spyOn(move, "discard").mockImplementation(async (made) => {
      try {
        native.acquireNativeLock(made.root).close();
        taken.push(true);
      } catch {
        taken.push(false);
      }
      return real(made);
    });
    expect(await settleMoves(profile)).toEqual({ removed: 1, noted: 0, left: 0 });
    expect(taken).toEqual([false]);
    expect(existsSync(destination)).toBe(false);
    expect(attach(profile).root).toBe(source);
  },
  120000,
);

it("leaves a copy it cannot prove: its drive away, another folder at its place, a receipt nobody signed", async () => {
  const { profile, source, drive, destination } = await killedAt("verified", false);
  const [receipt] = receipts(profile);
  // the drive is away: the copy is on it, the nearest folder above its place is the computer's own, and the receipt
  // waits
  const real = native.nativeVolume;
  vi.spyOn(native, "nativeVolume").mockImplementation((path) =>
    path === dirname(drive) ? "the computer's own drive" : real(path),
  );
  renameSync(drive, `${drive}.away`);
  expect(await settleMoves(profile)).toEqual({ removed: 0, noted: 0, left: 1 });
  vi.restoreAllMocks();
  // another folder stands where the copy was
  mkdirSync(join(drive, "VibeField Vault"), { recursive: true, mode: 0o700 });
  writeFileSync(join(destination, "vault.json"), "{}");
  expect(await settleMoves(profile)).toEqual({ removed: 0, noted: 0, left: 1 });
  expect(existsSync(join(destination, "vault.json"))).toBe(true);
  rmSync(drive, { recursive: true });
  renameSync(`${drive}.away`, drive);
  // somebody rewrote the receipt to point at the vault in use
  const path = join(profile, receipt!);
  const signed = metadata.read(path);
  writeFileSync(path, JSON.stringify({ ...signed, destination: source }));
  expect(await settleMoves(profile)).toEqual({ removed: 0, noted: 0, left: 1 });
  expect(existsSync(join(source, "vault.json"))).toBe(true);
  expect(existsSync(join(destination, "vault.json"))).toBe(true);
  writeFileSync(path, JSON.stringify(signed));
  expect(await settleMoves(profile)).toEqual({ removed: 1, noted: 0, left: 0 });
  expect(attach(profile).root).toBe(source);
}, 120000);
