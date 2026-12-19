import {
  cpSync,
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
import { afterEach, expect, it, vi } from "vitest";
import { initializeStorage } from "../src/vault/adapters";
import { bindingName, requiredName } from "../src/vault/authority";
import { locate, planLocate } from "../src/vault/locate";
import { enterDaemon } from "../src/vault/maintenance";
import * as metadata from "../src/vault/metadata";
import { runVault } from "../src/vault/offline";
import * as orphan from "../src/vault/orphan";
import { Vault } from "../src/vault/storage";

// LOCATE… (2026-12-19): a vault whose folder is somewhere else on its own drive (the drive renamed, the folder renamed
// or moved) is bound again where it is, and only when it proves to be the same vault. A rename inside one temp folder
// is that case exactly: the same volume and the same folders by their own identities, under another path. A copy is
// the case it must refuse. No drive is mounted, renamed or ejected.

const homes: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A profile bound to a vault of its own, with something a person made in it. */
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-locate-")));
  homes.push(home);
  const profile = join(home, "profile");
  const root = join(home, "VibeField Vault");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  const vault = Vault.attach(profile)!;
  // beside an owner's own files, where no owner's check reads: the vault's content is the folders themselves here
  writeFileSync(join(vault.dataset("history", "local").work, "kept.json"), "{}");
  const instance = vault.instanceId;
  vault.close();
  /** The two files that say which vault is the profile's, as bytes. */
  const signed = () =>
    [bindingName, requiredName].map((name) => readFileSync(join(profile, name), "utf8")).join("|");
  return { home, profile, root, instance, signed };
}

/** Why a locate was refused: the one word, and the place it names. */
async function refusal(attempt: Promise<unknown>) {
  const error = await attempt.then(
    () => undefined,
    (cause: unknown) => cause as { reason?: string; file?: string; message?: string },
  );
  expect(error, "the locate was not refused").toBeDefined();
  return { reason: error?.reason, file: error?.file, message: error?.message };
}

it("binds the same vault at its new place: away before, open after, and nothing else changed", async () => {
  const { home, profile, root, instance, signed } = await fixture();
  const before = metadata.read(join(profile, bindingName));
  const moved = join(home, "renamed drive", "VibeField Vault");
  mkdirSync(join(home, "renamed drive"));
  renameSync(root, moved);
  expect(() => Vault.attach(profile)).toThrow();

  const plan = await planLocate(profile, moved, {});
  expect(plan.same).toBe(true);
  // a plan reads: the profile is as it was
  expect(metadata.read(join(profile, bindingName))).toEqual(before);
  expect(await locate(profile, moved, {}, plan.confirmation)).toEqual({ located: true });

  const after = metadata.read(join(profile, bindingName));
  expect(after).toEqual({ ...before, root: moved, bindingRevision: before.bindingRevision + 1 });
  const vault = Vault.attach(profile)!;
  try {
    expect(vault.root).toBe(moved);
    expect(vault.instanceId).toBe(instance);
    expect(readFileSync(join(vault.dataset("history", "local").work, "kept.json"), "utf8")).toBe(
      "{}",
    );
  } finally {
    vault.close();
  }

  // and again, from there: the folder renamed in place
  const again = join(home, "renamed drive", "My Vault");
  renameSync(moved, again);
  const next = await planLocate(profile, again, {});
  await locate(profile, again, {}, next.confirmation);
  expect(metadata.read(join(profile, bindingName)).bindingRevision).toBe(
    before.bindingRevision + 2,
  );
  Vault.attach(profile)!.close();
  expect(signed()).toContain(again);
}, 120000);

it("refuses a copy of the vault, an empty folder and a folder of the profile's own", async () => {
  const { home, profile, root, signed } = await fixture();
  const moved = join(home, "moved");
  renameSync(root, moved);
  const bound = signed();
  // a copy holds the same header and the same files under other identities: a different vault
  const copy = join(home, "copy");
  cpSync(moved, copy, { recursive: true });
  expect((await refusal(planLocate(profile, copy, {}))).reason).toBe("stranger");
  // even where the vault was
  cpSync(moved, root, { recursive: true });
  expect((await refusal(planLocate(profile, root, {}))).reason).toBe("stranger");
  const empty = join(home, "empty");
  mkdirSync(empty);
  expect((await refusal(planLocate(profile, empty, {}))).reason).toBe("stranger");
  expect((await refusal(planLocate(profile, join(home, "nowhere"), {}))).reason).toBe("stranger");
  expect((await refusal(planLocate(profile, join(moved, "datasets"), {}))).reason).toBe("stranger");
  mkdirSync(join(profile, "inside"));
  expect((await refusal(planLocate(profile, join(profile, "inside"), {}))).reason).toBe("stranger");
  expect((await refusal(planLocate(profile, "relative/vault", {}))).reason).toBe("stranger");
  expect(signed()).toBe(bound);
  // the real one is still found
  rmSync(root, { recursive: true });
  const plan = await planLocate(profile, moved, {});
  await locate(profile, moved, {}, plan.confirmation);
  Vault.attach(profile)!.close();
}, 120000);

it("has nothing to locate while the vault is where the profile says", async () => {
  const { home, profile, root, signed } = await fixture();
  const bound = signed();
  const other = join(home, "other");
  mkdirSync(other);
  expect((await refusal(planLocate(profile, other, {}))).reason).toBe("unmoved");
  expect((await refusal(planLocate(profile, root, {}))).reason).toBe("unmoved");
  expect(signed()).toBe(bound);
}, 120000);

it("leaves a vault whose History holds anything bound where it was, and says where", async () => {
  const { home, profile, root, signed } = await fixture();
  const vault = Vault.attach(profile)!;
  const history = vault.dataset("history", "local").data;
  vault.close();
  // what a first run of History leaves, with no conversation in it yet
  writeFileSync(join(history, "rosetta.db"), "");
  const bound = signed();
  const moved = join(home, "moved");
  renameSync(root, moved);
  expect(await refusal(planLocate(profile, moved, {}))).toMatchObject({
    reason: "rooted",
    file: root,
  });
  expect(await refusal(locate(profile, moved, {}, "0".repeat(76)))).toMatchObject({
    reason: "rooted",
  });
  expect(signed()).toBe(bound);
  // put back where it was, it opens as it always did
  renameSync(moved, root);
  Vault.attach(profile)!.close();
}, 120000);

it("leaves a vault a sudden stop left marked in use to be checked where it was", async () => {
  const { home, profile, root } = await fixture();
  vi.spyOn(orphan, "writerBootProof").mockReturnValue({
    host: "1".repeat(64),
    session: "2".repeat(64),
  });
  const vault = Vault.attach(profile)!;
  const lock = metadata.read(join(root, "LOCK"));
  vault.markExternalWriter();
  const anchor = metadata.read(join(profile, requiredName));
  vault.confirmWritersStopped();
  vault.close();
  metadata.persist(join(profile, requiredName), anchor);
  metadata.persist(join(root, "LOCK"), lock, true);
  const signed = readFileSync(join(profile, requiredName));
  const moved = join(home, "moved");
  renameSync(root, moved);
  expect(await refusal(planLocate(profile, moved, {}))).toMatchObject({
    reason: "unsettled",
    file: root,
  });
  expect(readFileSync(join(profile, requiredName))).toEqual(signed);
}, 120000);

it("binds nothing while a fieldd of the profile runs", async () => {
  const { home, profile, root, signed } = await fixture();
  const moved = join(home, "moved");
  renameSync(root, moved);
  const bound = signed();
  const release = enterDaemon(profile);
  try {
    expect((await refusal(planLocate(profile, moved, {}))).message).toContain("Stop fieldd");
  } finally {
    release();
  }
  expect(signed()).toBe(bound);
}, 120000);

it("refuses an answer made for another folder or another state, and a vault with a stranger's record", async () => {
  const { home, profile, root, signed } = await fixture();
  // a clean run's own record, left behind by a drive that went: the next attachment supersedes it
  const vault = Vault.attach(profile)!;
  const own = metadata.read(join(root, "LOCK"));
  vault.close();
  metadata.persist(join(root, "LOCK"), own, true);
  const moved = join(home, "moved");
  renameSync(root, moved);
  const bound = signed();
  const plan = await planLocate(profile, moved, {});
  const elsewhere = join(home, "moved again");
  renameSync(moved, elsewhere);
  // the token names the folder it was made for
  expect((await refusal(locate(profile, elsewhere, {}, plan.confirmation))).message).toContain(
    "changed",
  );
  expect((await refusal(locate(profile, moved, {}, plan.confirmation))).reason).toBe("stranger");
  expect((await refusal(locate(profile, elsewhere, {}, "f".repeat(76)))).message).toContain(
    "changed",
  );
  expect(signed()).toBe(bound);
  // a record that is not this vault's own run's is nobody's to supersede
  const fresh = await planLocate(profile, elsewhere, {});
  metadata.persist(join(elsewhere, "LOCK"), { ...own, instanceId: own.profileId });
  expect((await refusal(locate(profile, elsewhere, {}, fresh.confirmation))).message).toContain(
    "writer record",
  );
  expect(signed()).toBe(bound);
  metadata.persist(join(elsewhere, "LOCK"), own);
  await locate(profile, elsewhere, {}, fresh.confirmation);
  Vault.attach(profile)!.close();
}, 120000);

it("is the desktop worker's, behind a fresh confirmation", async () => {
  const { home, profile, root } = await fixture();
  const moved = join(home, "moved");
  renameSync(root, moved);
  const plan = (await runVault(["plan-locate", profile, moved], true)) as Awaited<
    ReturnType<typeof planLocate>
  >;
  await expect(runVault(["locate", profile, moved], true)).rejects.toThrow("preview changed");
  await expect(runVault(["plan-locate", profile, "moved"], true)).rejects.toThrow("Unsupported");
  await expect(runVault(["plan-locate", profile], true)).rejects.toThrow("Unsupported");
  vi.stubEnv("VF_VAULT_CONFIRMATION", plan.confirmation);
  expect(await runVault(["locate", profile, moved], true)).toEqual({ located: true });
  Vault.attach(profile)!.close();
  // the operator's tool has no such command
  await expect(runVault(["plan-locate", profile, moved])).rejects.toThrow();
}, 120000);
