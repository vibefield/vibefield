import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { initializeStorage } from "../src/vault/adapters";
import * as metadata from "../src/vault/metadata";
import { type Entry, walk } from "../src/vault/move-evidence";
import { listMoves, readMove, receiptPath } from "../src/vault/move-journal";
import { moveVerified, recoverMove, registryPath } from "../src/vault/owners";
import { retirement } from "../src/vault/retirement";
import { Vault } from "../src/vault/storage";

const held: Vault[] = [];
const homes: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const vault of held.splice(0)) vault.close();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

function attach(profile: string) {
  const v = Vault.attach(profile)!;
  held.push(v);
  return v;
}

async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-move-")));
  homes.push(home);
  const profile = join(home, "profile"),
    source = join(home, "source"),
    destination = join(home, "destination");
  mkdirSync(profile);
  await initializeStorage(profile, source);
  const vault = attach(profile);
  const path = vault.dataset("publications", "local").derived;
  writeFileSync(join(path, "first"), "user contents");
  linkSync(join(path, "first"), join(path, "second"));
  return { home, profile, source, destination, vault };
}

// Only the selected receipt write fails. Binding commits and verification run
// normally. Reopen the persisted state through the standard attachment path.
function interrupt(phase: "verified" | "retained" | "retiring") {
  const save = metadata.persist;
  return vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
    if (path.includes("vault-move-") && (data as { phase?: string }).phase === phase) {
      if (phase !== "retained") save(path, data, create);
      throw new Error("simulated process exit");
    }
    save(path, data, create);
  });
}

async function interruptedMove(phase: "verified" | "retained") {
  const { profile, source, destination, vault } = await fixture();
  const fault = interrupt(phase);
  await expect(moveVerified(vault, profile, destination, {})).rejects.toThrow(
    "simulated process exit",
  );
  fault.mockRestore();
  vault.close();
  const current = attach(profile);
  const moves = await listMoves(profile, current);
  expect(moves).toMatchObject([
    { phase: "verified", active: phase === "verified" ? "source" : "destination" },
  ]);
  const operation = moves[0]!.operation;
  return { profile, source, destination, current, operation };
}

it("never adopts a copy that a kill left unverified, and an operator's cancellation of it is repeatable and keeps every byte", async () => {
  const { source, destination, profile, vault } = await fixture();
  // The process dies before the copy's check is on record: nothing runs after a kill, so the copy stays as it is.
  const save = metadata.persist;
  vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
    if (path.includes("vault-move-") && (data as { phase?: string }).phase === "verified")
      throw new Error("simulated process exit");
    save(path, data, create);
  });
  await expect(moveVerified(vault, profile, destination, {})).rejects.toThrow(
    "simulated process exit",
  );
  vi.restoreAllMocks();
  vault.close();
  const current = attach(profile);
  const moves = await listMoves(profile, current);
  expect(moves).toMatchObject([{ phase: "copying", actions: ["cancel-move"] }]);
  const op = moves[0]!.operation;
  await expect(recoverMove(profile, current, op, "resume")).rejects.toThrow("fresh destination");
  const extra = join(destination, "do-not-delete");
  writeFileSync(extra, "unknown");
  for (let i = 0; i < 2; i++) await recoverMove(profile, current, op, "cancel");
  expect(readFileSync(extra, "utf8")).toBe("unknown");
  expect(current.root).toBe(source);
  await expect(recoverMove(profile, current, op, "resume")).rejects.toThrow();
  await expect(retirement(profile, op)).rejects.toThrow();
}, 120000);

it.each(["verified", "retained"] as const)(
  "recovers across a crash at the %s checkpoint using only the binding as authority",
  async (phase) => {
    const { profile, source, destination, current, operation } = await interruptedMove(phase);
    expect(current.root).toBe(phase === "verified" ? source : destination);
    await expect(retirement(profile, operation)).rejects.toThrow();
    const inactive = phase === "verified" ? destination : source;
    renameSync(inactive, `${inactive}.absent`);
    await expect(recoverMove(profile, current, operation, "resume")).rejects.toThrow();
    expect((await readMove(profile, operation)).record.phase).toBe("verified");
    renameSync(`${inactive}.absent`, inactive);
    const extra = join(inactive, "datasets", "keep");
    writeFileSync(extra, "newer");
    await expect(recoverMove(profile, current, operation, "resume")).rejects.toThrow("Keep both");
    expect(readFileSync(extra, "utf8")).toBe("newer");
    unlinkSync(extra);
    await recoverMove(profile, current, operation, "resume");
    current.close();
    const active = attach(profile);
    expect(active.root).toBe(destination);
    expect((await readMove(profile, operation)).record.phase).toBe("retained");
    await recoverMove(profile, active, operation, "resume");
    await expect(recoverMove(profile, active, operation, "cancel")).rejects.toThrow();
    expect((await retirement(profile, operation)).source).toBe(source);
    active.close();
    renameSync(destination, `${destination}.missing`);
    expect(() => Vault.attach(profile)).toThrow();
    expect(existsSync(join(source, "vault.json"))).toBe(true);
  },
  120000,
);

it("rejects new owner evidence and modified recovery records", async () => {
  const { profile, current, operation, source, destination } = await interruptedMove("verified");
  const registry = join(profile, ...registryPath);
  mkdirSync(dirname(registry), { recursive: true });
  writeFileSync(registry, JSON.stringify({ v: 1, apps: [] }));
  await expect(recoverMove(profile, current, operation, "resume")).rejects.toThrow("Keep both");
  const path = receiptPath(profile, operation);
  const receipt = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...receipt, phase: "copying" }));
  await expect(recoverMove(profile, current, operation, "cancel")).rejects.toThrow();
  expect(await listMoves(profile, current)).toMatchObject([{ phase: "review", actions: [] }]);
  expect(current.root).toBe(source);
  expect(existsSync(join(destination, "vault.json"))).toBe(true);
}, 120000);

it("requires a new preview for a partial old-copy removal, rejecting anything except a verified remainder", async () => {
  const { profile, source, destination, vault } = await fixture();
  const operation = await moveVerified(vault, profile, destination, {});
  const active = attach(profile);
  const preview = await retirement(profile, operation);
  const fault = interrupt("retiring");
  await expect(retirement(profile, operation, preview.confirmation)).rejects.toThrow(
    "simulated process exit",
  );
  fault.mockRestore();
  active.close();
  // Simulate exit between two unlinks, including one edge of a hard link.
  const entries: Entry[] = [];
  await walk(source, entries);
  for (const entry of entries) {
    if (entry.kind === "file") unlinkSync(entry.path);
    else rmdirSync(entry.path);
    if (entry.path.endsWith("first")) break;
  }
  const resumed = attach(profile);
  const unknown = join(source, "datasets", "added");
  writeFileSync(unknown, "never remove");
  await expect(retirement(profile, operation)).rejects.toThrow("Keep both");
  expect(readFileSync(unknown, "utf8")).toBe("never remove");
  unlinkSync(unknown);
  await expect(retirement(profile, operation, preview.confirmation)).rejects.toThrow("preview");
  const again = await retirement(profile, operation);
  expect(again.interrupted).toBe(true);
  expect(again.confirmation).not.toBe(preview.confirmation);
  await retirement(profile, operation, again.confirmation);
  expect(existsSync(source)).toBe(false);
  expect(
    readFileSync(join(resumed.dataset("publications", "local").derived, "first"), "utf8"),
  ).toBe("user contents");
}, 120000);
