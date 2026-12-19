import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ShareRecord, ShareTarget } from "@vibefield/contracts";
import { afterEach, expect, it, vi } from "vitest";
import { initializeStorage } from "../src/vault/adapters";
import { requiredName } from "../src/vault/authority";
import { enterDaemon } from "../src/vault/maintenance";
import { runVault } from "../src/vault/offline";
import { registryPath } from "../src/vault/owners";
import { PublicGrants } from "../src/vault/public-grants";
import { Vault } from "../src/vault/storage";
import { planUnshare, unshare } from "../src/vault/unshare";

// STOP SHARING LINKS WITHOUT THE DRIVE (2026-12-19). What a start serves is read from the profile's signed list before
// anything is served, so emptying that list while no fieldd runs stops every public link at the next start, however
// long the drive stays away. The list, the vault and the lock in these rows are real; no fieldd and no network is.

const homes: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** An app by a ULID of its own, as a share's row names one. */
const app = (n: number): ShareTarget => ({
  kind: "app",
  artifactId: `01ARZ3NDEKTSV4RRFFQ69G5FA${"0123456789"[n]}`,
});

/** A profile whose last run shared `count` links and stopped cleanly: the approvals sealed in the profile, the rows
 * in its registry. */
async function shared(count: number) {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-unshare-")));
  homes.push(home);
  const profile = join(home, "profile");
  const root = join(home, "vault");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  const vault = Vault.attach(profile)!;
  let records: ShareRecord[] = [];
  try {
    const grants = new PublicGrants(
      vault.grantControl(vault.dataset("publications", "local").id),
      records,
    );
    for (let n = 0; n < count; n++) {
      const made = grants.mint(app(n), `entropy-${n}`, 1_000 + n);
      const next = [...records, made];
      grants.stage(records, next)();
      records = next;
      expect(grants.allows(made)).toBe(true);
    }
    grants.finish();
  } finally {
    vault.close();
  }
  mkdirSync(join(profile, ...registryPath.slice(0, -1)), { recursive: true });
  writeFileSync(
    join(profile, ...registryPath),
    JSON.stringify({ v: 1, apps: [], links: [], shares: records }),
  );
  /** What the next start would serve of the registry's rows, read as a start reads it. */
  const served = (rows: readonly ShareRecord[] = records) => {
    const next = Vault.attach(profile)!;
    try {
      const grants = new PublicGrants(
        next.grantControl(next.dataset("publications", "local").id),
        rows,
      );
      const open = rows.filter((row) => grants.allows(row)).length;
      grants.finish();
      return open;
    } finally {
      next.close();
    }
  };
  return { home, profile, root, records, served };
}

it("stops every link while the drive is away, and they stay stopped when it is back", async () => {
  const { home, profile, root, served } = await shared(3);
  expect(served()).toBe(3);
  const aside = join(home, "unplugged");
  renameSync(root, aside);
  expect(() => Vault.attach(profile)).toThrow();

  const plan = await planUnshare(profile);
  expect(plan).toMatchObject({ links: 3, inactive: 0 });
  const signed = readFileSync(join(profile, requiredName));
  expect(await unshare(profile, plan.confirmation)).toEqual({ stopped: 3 });
  expect(readFileSync(join(profile, requiredName))).not.toEqual(signed);
  // nothing is left to stop, and nothing of the vault was needed or made
  // the three rows are still in the registry, and no start would serve them: stopped already
  expect(await planUnshare(profile)).toMatchObject({ links: 0, inactive: 3 });

  renameSync(aside, root);
  expect(served()).toBe(0);
  // and a clean run after it does not bring them back
  expect(served()).toBe(0);
}, 120000);

it("refuses a stop made for another state of the list or the registry, and writes nothing", async () => {
  const { profile, records, served } = await shared(2);
  const plan = await planUnshare(profile);
  // a link stopped by hand since the question: the count the person agreed to is no longer true
  writeFileSync(
    join(profile, ...registryPath),
    JSON.stringify({ v: 1, apps: [], links: [], shares: records.slice(1) }),
  );
  const signed = readFileSync(join(profile, requiredName));
  await expect(unshare(profile, plan.confirmation)).rejects.toThrow("changed");
  await expect(unshare(profile, "0".repeat(76))).rejects.toThrow("changed");
  expect(readFileSync(join(profile, requiredName))).toEqual(signed);
  // a run since then moved the list on: the old answer is refused too
  const fresh = await planUnshare(profile);
  expect(fresh.links).toBe(1);
  expect(served(records.slice(1))).toBe(1);
  await expect(unshare(profile, fresh.confirmation)).rejects.toThrow("changed");
  expect(served(records.slice(1))).toBe(1);
}, 120000);

it("counts only what a start would serve, and says which links are stopped already", async () => {
  const { profile, records } = await shared(2);
  // a run that never sealed its approvals (a sudden stop): the next start serves none of them. There is none to
  // stop, and the two rows are links that are stopped already, never "no links".
  const vault = Vault.attach(profile)!;
  new PublicGrants(vault.grantControl(vault.dataset("publications", "local").id), records);
  vault.close();
  expect(await planUnshare(profile)).toMatchObject({ links: 0, inactive: 2 });
  // no registry at all: nothing shared, nothing stopped
  const bare = await shared(1);
  rmSync(join(bare.profile, ...registryPath));
  expect(await planUnshare(bare.profile)).toMatchObject({ links: 0, inactive: 0 });
  // one of two stopped by hand in an earlier run: one to stop, one stopped already
  const mixed = await shared(2);
  const next = Vault.attach(mixed.profile)!;
  const grants = new PublicGrants(
    next.grantControl(next.dataset("publications", "local").id),
    mixed.records,
  );
  grants.withdraw(mixed.records[0]!);
  grants.stage(mixed.records, mixed.records)();
  grants.finish();
  next.close();
  expect(await planUnshare(mixed.profile)).toMatchObject({ links: 1, inactive: 1 });
}, 120000);

it("stops the links when the registry cannot be read: the count is unknown, the stop is not", async () => {
  for (const damaged of ["not json", JSON.stringify({ v: 2, shares: "all" })]) {
    const { profile, records, served } = await shared(2);
    writeFileSync(join(profile, ...registryPath), damaged);
    const plan = await planUnshare(profile);
    // approvals stand, and nothing says how many of them are links
    expect(plan).toMatchObject({ links: null, inactive: null });
    expect(await unshare(profile, plan.confirmation)).toEqual({ stopped: null });
    // put right again, the registry's rows are links no start serves
    writeFileSync(
      join(profile, ...registryPath),
      JSON.stringify({ v: 1, apps: [], links: [], shares: records }),
    );
    expect(served()).toBe(0);
    expect(await planUnshare(profile)).toMatchObject({ links: 0, inactive: 2 });
  }
  // with no approval standing, an unreadable registry leaves nothing to stop and nothing to count
  const sealed = await shared(1);
  const vault = Vault.attach(sealed.profile)!;
  new PublicGrants(vault.grantControl(vault.dataset("publications", "local").id), sealed.records);
  vault.close();
  writeFileSync(join(sealed.profile, ...registryPath), "not json");
  expect(await planUnshare(sealed.profile)).toMatchObject({ links: 0, inactive: null });
}, 120000);

it("leaves the list to a fieldd that runs", async () => {
  const { profile } = await shared(1);
  const release = enterDaemon(profile);
  try {
    await expect(planUnshare(profile)).rejects.toThrow("Stop fieldd");
  } finally {
    release();
  }
  expect((await planUnshare(profile)).links).toBe(1);
}, 120000);

it("is the desktop worker's, behind a fresh confirmation", async () => {
  const { profile, served } = await shared(1);
  const plan = (await runVault(["plan-unshare", profile], true)) as Awaited<
    ReturnType<typeof planUnshare>
  >;
  expect(plan.links).toBe(1);
  await expect(runVault(["unshare", profile], true)).rejects.toThrow("preview changed");
  vi.stubEnv("VF_VAULT_CONFIRMATION", "f".repeat(76));
  await expect(runVault(["unshare", profile], true)).rejects.toThrow();
  expect(served()).toBe(1);
  const again = (await runVault(["plan-unshare", profile], true)) as typeof plan;
  vi.stubEnv("VF_VAULT_CONFIRMATION", again.confirmation);
  expect(await runVault(["unshare", profile], true)).toEqual({ stopped: 1 });
  expect(served()).toBe(0);
  await expect(runVault(["unshare", profile, profile], true)).rejects.toThrow("Unsupported");
}, 120000);
