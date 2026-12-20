import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import * as users from "@vibefield/users";
import { afterEach, expect, it, vi } from "vitest";
import { authorityName, bindingName, requiredName } from "../src/vault/authority";
import {
  assertVaultPlace,
  beginDeletion,
  finishDeletion,
  planDeletion,
} from "../src/vault/deletion";
import { assertStartAllowed, enterDaemon } from "../src/vault/maintenance";
import * as metadata from "../src/vault/metadata";
import * as native from "../src/vault/native";
import { runVault } from "../src/vault/offline";
import { Vault } from "../src/vault/storage";

// 2026-12-20: a drive mounted inside a vault cannot be made in a test, so the device the vault's removal reads of one
// folder, and of everything under it by the host's own separator, is moved by one; every other read is the disk's own
const mount = vi.hoisted(() => ({ at: null as string | null }));
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs")>();
  const lstatSync = ((path: Parameters<typeof real.lstatSync>[0], options?: object) => {
    const info = real.lstatSync(path, options as never) as import("node:fs").Stats | undefined;
    const at = mount.at;
    if (info === undefined || at === null) return info;
    if (String(path) !== at && !String(path).startsWith(`${at}${sep}`)) return info;
    const dev = typeof info.dev === "bigint" ? info.dev + 1n : info.dev + 1;
    return Object.assign(Object.create(Object.getPrototypeOf(info)), info, { dev });
  }) as typeof real.lstatSync;
  return { ...real, default: { ...real, lstatSync }, lstatSync };
});

// Delete all data (2026-12-19), the vault's half. Every path is under a temp folder this file made: a VibeField root
// with its own users.json, one person's root in it, and that person's vault on a "drive" that is a folder beside it.
// A drive that is not connected is that folder moved aside; nothing here mounts, ejects or leaves its temp folder.

const homes: string[] = [];
afterEach(() => {
  mount.at = null;
  vi.restoreAllMocks();
  delete process.env["VF_VAULT_CONFIRMATION"];
  delete process.env["VF_VAULT_ACTIVE_PROFILE"];
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

async function world(where: "drive" | "beside" | "unbound" = "drive") {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-deletion-")));
  homes.push(home);
  const root = join(home, "root");
  mkdirSync(root);
  const minted = users.mintLockedUsersFile(root, { name: "Ada" }).file.users[0];
  if (minted === undefined) throw new Error("mint made nobody");
  const profile = users.userRootFor(root, minted);
  const drive = join(home, "drive");
  mkdirSync(drive);
  // What is not the person's: it must be there, untouched, after every test.
  writeFileSync(join(drive, "theirs.txt"), "theirs");
  mkdirSync(join(root, "vaults"), { mode: 0o700 });
  const vault = where === "beside" ? join(root, "vaults", "1") : join(drive, "VibeField Vault");
  if (where !== "unbound") {
    await Vault.create(profile, vault, [{ kind: "history", subject: "local" }], async () => {});
    const open = Vault.attach(profile);
    if (!open) throw new Error("no vault was bound");
    const data = open.dataset("history", "local").data;
    mkdirSync(join(data, "deep", "deeper"), { recursive: true });
    writeFileSync(join(data, "deep", "deeper", "conversation"), "the person's own");
    writeFileSync(join(data, "top"), "the person's own");
    open.close();
  }
  return { home, root, profile, drive, vault, userId: minted.userId };
}

/** Everything under a folder, as one sorted list of relative names: what "untouched" is compared by. */
function listing(dir: string, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? [`${prefix}${entry.name}/`, ...listing(join(dir, entry.name), `${prefix}${entry.name}/`)]
        : [`${prefix}${entry.name}`],
    )
    .sort();
}

async function begun(w: Awaited<ReturnType<typeof world>>) {
  const plan = await planDeletion(w.profile);
  await beginDeletion(w.profile, plan.confirmation);
  return users.readDeletionMarker(w.profile);
}

it("holds the users package's names for the vault's three files to the vault's own", () => {
  expect([...users.VAULT_BINDING_FILES]).toEqual([bindingName, requiredName, authorityName]);
});

it("looks, commits with the vault held, then removes the vault and nothing beside it", async () => {
  const w = await world();
  const plan = await planDeletion(w.profile);
  expect(plan.vault).toBe("bound");
  expect(users.readDeletionMarker(w.profile)).toBeNull();

  const before = listing(w.vault);
  expect(await beginDeletion(w.profile, plan.confirmation)).toEqual({
    begun: true,
    vault: "bound",
  });
  expect(users.readDeletionMarker(w.profile)).toEqual({
    version: 1,
    userId: w.userId,
    vault: "bound",
  });
  // the commit removes nothing
  expect(listing(w.vault)).toEqual(before);

  expect(await finishDeletion(w.profile)).toEqual({ vault: "removed" });
  expect(existsSync(w.vault)).toBe(false);
  expect(readdirSync(w.drive)).toEqual(["theirs.txt"]);
  expect(users.readDeletionMarker(w.profile)?.vault).toBe("removed");
  // again is the same answer, from the marker alone
  expect(await finishDeletion(w.profile)).toEqual({ vault: "removed" });
});

it("removes a vault that lies beside the users folder, and leaves the folder that holds every person's", async () => {
  const w = await world("beside");
  await begun(w);
  expect(await finishDeletion(w.profile)).toEqual({ vault: "removed" });
  expect(readdirSync(join(w.root, "vaults"))).toEqual([]);
  expect(existsSync(join(w.root, "users.json"))).toBe(true);
});

it("a profile that never had a vault is marked so, and there is nothing to remove", async () => {
  const w = await world("unbound");
  const plan = await planDeletion(w.profile);
  expect(plan.vault).toBe("none");
  expect(await beginDeletion(w.profile, plan.confirmation)).toEqual({ begun: true, vault: "none" });
  expect(await finishDeletion(w.profile)).toEqual({ vault: "none" });
  expect(readdirSync(w.drive)).toEqual(["theirs.txt"]);
});

it("refuses to remove anything for a profile with no marker", async () => {
  const w = await world();
  const before = listing(w.vault);
  await expect(finishDeletion(w.profile)).rejects.toThrow("No deletion has begun");
  expect(listing(w.vault)).toEqual(before);
});

it("refuses a commit without the look it was made for, and writes no marker", async () => {
  const w = await world();
  const other = await world();
  const plan = await planDeletion(w.profile);
  const theirs = await planDeletion(other.profile);
  await expect(beginDeletion(w.profile, undefined)).rejects.toThrow("preview changed");
  await expect(beginDeletion(w.profile, "0".repeat(76))).rejects.toThrow();
  await expect(beginDeletion(w.profile, theirs.confirmation)).rejects.toThrow();
  expect(users.readDeletionMarker(w.profile)).toBeNull();
  await expect(beginDeletion(w.profile, plan.confirmation)).resolves.toMatchObject({ begun: true });
});

it("refuses a profile that is not a person's root under a VibeField root", async () => {
  const w = await world();
  const loose = join(w.home, "loose");
  mkdirSync(loose);
  copyFileSync(join(w.profile, bindingName), join(loose, bindingName));
  writeFileSync(
    join(loose, users.DELETION_MARKER),
    JSON.stringify({ version: 1, userId: w.userId, vault: "bound" }),
  );
  for (const profile of [loose, w.root, join(w.root, "users"), `${w.profile}/../1`]) {
    await expect(planDeletion(profile), profile).rejects.toThrow();
    await expect(finishDeletion(profile), profile).rejects.toThrow();
  }
  // a root that is a link to the person's own. A folder's link is a junction on Windows, which needs no privilege to
  // make and which a read without following sees as a link, as a symbolic link is seen elsewhere (the type is
  // Windows' alone, 2026-12-20)
  symlinkSync(w.profile, join(w.root, "users", "9"), "junction");
  await expect(planDeletion(join(w.root, "users", "9"))).rejects.toThrow();
  expect(existsSync(join(w.vault, "vault.json"))).toBe(true);
});

it("a vault whose drive is not connected: the look says away, the commit refuses, and nothing is marked", async () => {
  const w = await world();
  const plan = await planDeletion(w.profile);
  renameSync(w.drive, join(w.home, "drive-not-connected"));
  expect(await planDeletion(w.profile)).toEqual({ vault: "away" });
  await expect(beginDeletion(w.profile, plan.confirmation)).rejects.toThrow();
  expect(users.readDeletionMarker(w.profile)).toBeNull();
  // an empty folder where the drive's mount stood is not the drive either
  mkdirSync(w.drive);
  expect(await planDeletion(w.profile)).toEqual({ vault: "away" });
  expect(users.readDeletionMarker(w.profile)).toBeNull();
});

// 2026-12-20: a failed read of the drive's volume says nothing of whether the drive is there
it("a drive that is there and cannot be read now: unread, never away, at the look and after the commit", async () => {
  const w = await world();
  const plan = await planDeletion(w.profile);
  const read = vi.spyOn(native, "nativeVolume").mockImplementation(() => {
    throw new Error("the volume's identity could not be read");
  });
  expect(await planDeletion(w.profile)).toEqual({ vault: "unread" });
  read.mockRestore();
  await beginDeletion(w.profile, plan.confirmation);
  const before = listing(w.vault);
  vi.spyOn(native, "nativeVolume").mockImplementationOnce(() => {
    throw new Error("the volume's identity could not be read");
  });
  expect(await finishDeletion(w.profile)).toEqual({ vault: "unread" });
  expect(listing(w.vault)).toEqual(before);
  expect(users.readDeletionMarker(w.profile)?.vault).toBe("bound");
  // a moment later it can tell
  expect(await finishDeletion(w.profile)).toEqual({ vault: "removed" });
});

it("a drive that goes after the commit: the vault waits, and is removed by the run that finds it again", async () => {
  const w = await world();
  await begun(w);
  const away = join(w.home, "drive-not-connected");
  renameSync(w.drive, away);
  expect(await finishDeletion(w.profile)).toEqual({ vault: "away" });
  expect(users.readDeletionMarker(w.profile)?.vault).toBe("bound");
  expect(existsSync(join(away, "VibeField Vault", "vault.json"))).toBe(true);
  renameSync(away, w.drive);
  expect(await finishDeletion(w.profile)).toEqual({ vault: "removed" });
  expect(readdirSync(w.drive)).toEqual(["theirs.txt"]);
});

it("another folder at the vault's place is left exactly as it is, even one that carries the vault's own header", async () => {
  const w = await world();
  await begun(w);
  const real = join(w.drive, "the real vault, moved");
  renameSync(w.vault, real);
  mkdirSync(join(w.vault, "datasets"), { recursive: true });
  writeFileSync(join(w.vault, "datasets", "somebody-elses"), "not the person's");
  copyFileSync(join(real, "vault.json"), join(w.vault, "vault.json"));
  const impostor = listing(w.vault);
  const moved = listing(real);
  expect(await finishDeletion(w.profile)).toEqual({ vault: "away" });
  expect(listing(w.vault)).toEqual(impostor);
  expect(listing(real)).toEqual(moved);
  expect(users.readDeletionMarker(w.profile)?.vault).toBe("bound");
});

it("a link at the vault's place is never followed", async () => {
  const w = await world();
  await begun(w);
  const real = join(w.drive, "the real vault, moved");
  renameSync(w.vault, real);
  // a junction on Windows, as above
  symlinkSync(real, w.vault, "junction");
  const moved = listing(real);
  expect(await finishDeletion(w.profile)).toEqual({ vault: "away" });
  expect(listing(real)).toEqual(moved);
});

it("a vault placed inside another person's root is refused before anything is looked at", async () => {
  const w = await world("unbound");
  const { user: other } = await users.createUser(w.root, {}, { name: "Grace" });
  const theirs = users.userRootFor(w.root, other);
  writeFileSync(join(theirs, "settings.json"), "{}");
  const inside = join(theirs, "VibeField Vault");
  await Vault.create(w.profile, inside, [{ kind: "history", subject: "local" }], async () => {});
  const before = listing(theirs);
  await expect(planDeletion(w.profile)).rejects.toThrow("not one a vault can have");
  writeFileSync(
    join(w.profile, users.DELETION_MARKER),
    JSON.stringify({ version: 1, userId: w.userId, vault: "bound" }),
  );
  await expect(finishDeletion(w.profile)).rejects.toThrow("not one a vault can have");
  expect(listing(theirs)).toEqual(before);
});

it("no vault can be the folder that holds every person's root, or the one that holds every person's vault", async () => {
  const w = await world("unbound");
  for (const place of [join(w.root, "users"), join(w.root, "vaults"), w.root, w.home])
    expect(() => assertVaultPlace(w.root, place), place).toThrow("not one a vault can have");
  // a vault's own folder inside the vaults folder, and one on a drive, are places a vault can have
  expect(() => assertVaultPlace(w.root, join(w.root, "vaults", "1"))).not.toThrow();
  expect(() => assertVaultPlace(w.root, w.vault)).not.toThrow();

  // and a binding that names the vaults folder itself is refused before anything is looked at
  rmSync(join(w.root, "vaults"), { recursive: true });
  const everyones = join(w.root, "vaults");
  await Vault.create(w.profile, everyones, [{ kind: "history", subject: "local" }], async () => {});
  const before = listing(everyones);
  await expect(planDeletion(w.profile)).rejects.toThrow("not one a vault can have");
  writeFileSync(
    join(w.profile, users.DELETION_MARKER),
    JSON.stringify({ version: 1, userId: w.userId, vault: "bound" }),
  );
  await expect(finishDeletion(w.profile)).rejects.toThrow("not one a vault can have");
  expect(listing(everyones)).toEqual(before);
});

it("holds the folder to its drive and its header once more after the writer is taken", async () => {
  const w = await world();
  await begun(w);
  const take = native.acquireNativeLock;
  vi.spyOn(native, "acquireNativeLock").mockImplementationOnce((root) => {
    const guard = take(root);
    // between the look and the lock, the header at this place became another vault's
    const file = join(w.vault, "vault.json");
    const header = metadata.read(file);
    metadata.persist(file, { ...header, instanceId: "00000000-0000-4000-8000-000000000000" });
    return guard;
  });
  const before = listing(w.vault);
  await expect(finishDeletion(w.profile)).rejects.toThrow("replaced");
  expect(listing(w.vault)).toEqual(before);
  expect(users.readDeletionMarker(w.profile)?.vault).toBe("bound");
  // the writer was given back: the next look finds another vault here, and leaves it
  expect(await finishDeletion(w.profile)).toEqual({ vault: "away" });
  expect(listing(w.vault)).toEqual(before);
});

it("a binding that was changed by hand authorizes nothing", async () => {
  const w = await world();
  await begun(w);
  const file = join(w.profile, bindingName);
  const binding = metadata.read(file);
  const elsewhere = join(w.drive, "elsewhere");
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, "file"), "x");
  writeFileSync(file, `${JSON.stringify({ ...binding, root: elsewhere })}\n`);
  const before = listing(w.drive);
  await expect(finishDeletion(w.profile)).rejects.toThrow();
  expect(listing(w.drive)).toEqual(before);
});

it("a removal stopped in the middle is finished by the next run", async () => {
  const w = await world();
  await begun(w);
  const whole = listing(w.vault).length;
  const real = users.removeTreeContents;
  let asked = 0;
  vi.spyOn(users, "removeTreeContents").mockImplementationOnce((root, options) =>
    real(root, {
      ...options,
      check: () => {
        options?.check?.();
        asked += 1;
        if (asked === 8) throw new Error("the power went");
      },
    }),
  );
  await expect(finishDeletion(w.profile)).rejects.toThrow("the power went");
  // some of it is gone, the folder still says whose it is, and the marker still asks for it
  expect(listing(w.vault).length).toBeLessThan(whole);
  expect(existsSync(join(w.vault, "vault.json"))).toBe(true);
  expect(users.readDeletionMarker(w.profile)?.vault).toBe("bound");
  expect(await finishDeletion(w.profile)).toEqual({ vault: "removed" });
  expect(readdirSync(w.drive)).toEqual(["theirs.txt"]);
});

// 2026-12-20: a vault is a plain folder, and a person may keep files of their own in it
it("removes only what the vault itself made in its folder: the person's own files stay, and the folder with them", async () => {
  const w = await world();
  writeFileSync(join(w.vault, "my notes.md"), "the person's own");
  mkdirSync(join(w.vault, "Photos"));
  writeFileSync(join(w.vault, "Photos", "trip.jpg"), "the person's own");
  writeFileSync(join(w.vault, ".DS_Store"), "");
  const [dataset] = readdirSync(join(w.vault, "datasets"));
  if (dataset === undefined) throw new Error("the vault has no dataset");
  writeFileSync(join(w.vault, "datasets", "a stray.txt"), "the person's own");
  writeFileSync(join(w.vault, "datasets", dataset, "beside.txt"), "the person's own");
  await begun(w);
  expect(await finishDeletion(w.profile)).toEqual({ vault: "removed" });
  // `listing` sorts, and the dataset's id is random: the expected names are sorted the same way
  expect(listing(w.vault)).toEqual(
    [
      "Photos/",
      "Photos/trip.jpg",
      "datasets/",
      `datasets/${dataset}/`,
      `datasets/${dataset}/beside.txt`,
      "datasets/a stray.txt",
      "my notes.md",
    ].sort(),
  );
  expect(users.readDeletionMarker(w.profile)?.vault).toBe("removed");
  expect(readdirSync(w.drive).sort()).toEqual(["VibeField Vault", "theirs.txt"]);
});

// 2026-12-20: a stop between a write of the vault's own and its rename leaves `<name>.<uuid>` at its root
it("takes the vault's own temporaries at its root with it, and leaves the person's file and a dataset never committed", async () => {
  const w = await world();
  await begun(w);
  // what a crash left, found by the removal
  writeFileSync(join(w.vault, "vault.json.0b6f1a1e-5d38-4c1b-9a4e-3f0f8c2d7a11"), "{}");
  writeFileSync(join(w.vault, "LOCK.5a2c9e7d-1f4b-4e8a-b6d3-9c0e2a7f4b18"), "{}");
  writeFileSync(join(w.vault, "my notes.md"), "the person's own");
  // a dataset whose folders were made and whose commit never came: the binding does not name it
  const uncommitted = "6f0e3c9a-2b7d-4a1e-8c5f-1d9b3e7a2c40";
  for (const area of ["data", "derived", "work"])
    mkdirSync(join(w.vault, "datasets", uncommitted, area), { recursive: true });
  expect(await finishDeletion(w.profile)).toEqual({ vault: "removed" });
  expect(listing(w.vault)).toEqual(
    [
      "datasets/",
      `datasets/${uncommitted}/`,
      `datasets/${uncommitted}/data/`,
      `datasets/${uncommitted}/derived/`,
      `datasets/${uncommitted}/work/`,
      "my notes.md",
    ].sort(),
  );
});

it("never enters a drive mounted at a dataset's folder or at `datasets`: the removal stops, and nothing there goes", async () => {
  for (const at of ["dataset", "datasets"] as const) {
    const w = await world();
    await begun(w);
    const [dataset] = readdirSync(join(w.vault, "datasets"));
    if (dataset === undefined) throw new Error("the vault has no dataset");
    const mounted =
      at === "dataset" ? join(w.vault, "datasets", dataset) : join(w.vault, "datasets");
    const before = listing(w.vault);
    mount.at = mounted;
    await expect(finishDeletion(w.profile), at).rejects.toThrow("in use");
    expect(listing(w.vault), at).toEqual(before);
    expect(users.readDeletionMarker(w.profile)?.vault, at).toBe("bound");
    // gone again, the next run removes the vault
    mount.at = null;
    expect(await finishDeletion(w.profile), at).toEqual({ vault: "removed" });
  }
});

it("an emptied vault's folder that holds the person's own files is finished, and the files stay", async () => {
  const w = await world();
  await begun(w);
  rmSync(join(w.vault, "datasets"), { recursive: true });
  rmSync(join(w.vault, "vault.json"));
  writeFileSync(join(w.vault, "my notes.md"), "the person's own");
  expect(await finishDeletion(w.profile)).toEqual({ vault: "removed" });
  expect(readdirSync(w.vault)).toEqual(["my notes.md"]);
});

it("finishes a removal stopped before its last step, and one stopped just after it", async () => {
  const emptied = await world();
  await begun(emptied);
  rmSync(join(emptied.vault, "datasets"), { recursive: true });
  rmSync(join(emptied.vault, "vault.json"));
  writeFileSync(join(emptied.vault, ".DS_Store"), "");
  expect(await finishDeletion(emptied.profile)).toEqual({ vault: "removed" });
  expect(existsSync(emptied.vault)).toBe(false);

  const gone = await world();
  await begun(gone);
  rmSync(gone.vault, { recursive: true });
  expect(await finishDeletion(gone.profile)).toEqual({ vault: "removed" });
  expect(readdirSync(gone.drive)).toEqual(["theirs.txt"]);
});

it("a folder with no header that holds something is not an emptied vault", async () => {
  const w = await world();
  await begun(w);
  rmSync(join(w.vault, "vault.json"));
  const before = listing(w.vault);
  expect(await finishDeletion(w.profile)).toEqual({ vault: "away" });
  expect(listing(w.vault)).toEqual(before);
});

it("a marked profile never starts again and takes no other operation", async () => {
  const w = await world();
  await begun(w);
  let code: unknown;
  try {
    assertStartAllowed(w.profile);
  } catch (error) {
    code = (error as NodeJS.ErrnoException).code;
  }
  expect(code).toBe("VAULT_MAINTENANCE");
  expect(() => enterDaemon(w.profile)).toThrow("being deleted");
  await expect(runVault(["status", w.profile])).resolves.toBeDefined();
  await expect(runVault(["reconcile-capacity", w.profile])).rejects.toThrow("being deleted");
  await expect(planDeletion(w.profile)).rejects.toThrow("being deleted");
  // every operation that names the profile, the ones dispatched before the offline checks included
  const elsewhere = join(w.home, "elsewhere");
  for (const args of [
    ["plan-migration", w.profile, elsewhere],
    ["migrate", w.profile, elsewhere],
    ["init", w.profile, elsewhere],
    ["resume-install", w.profile],
    ["plan-move", w.profile, elsewhere],
    ["list-moves", w.profile],
  ])
    await expect(runVault(args), args[0]).rejects.toThrow("being deleted");
  await expect(runVault(["plan-migration", w.profile, elsewhere], true)).rejects.toThrow(
    "being deleted",
  );
  await expect(
    runVault(["prepare", w.profile, join(w.root, "vaults", "1")], true),
  ).rejects.toThrow();
  // the desktop's own operations: the pause screen's and the ones that move, export and import a vault
  process.env["VF_VAULT_ACTIVE_PROFILE"] = w.profile;
  for (const args of [
    ["away", w.profile],
    ["plan-unshare", w.profile],
    ["drives", w.profile],
    ["old-copies", w.profile],
    ["export", w.profile, elsewhere],
    ["import-check", w.profile, elsewhere],
  ])
    await expect(runVault(args, true), args[0]).rejects.toThrow("being deleted");
  expect(existsSync(elsewhere)).toBe(false);
});

it("refuses while a daemon of this profile lives", async () => {
  const w = await world();
  const plan = await planDeletion(w.profile);
  const release = enterDaemon(w.profile);
  try {
    await expect(beginDeletion(w.profile, plan.confirmation)).rejects.toThrow("Stop fieldd");
    expect(users.readDeletionMarker(w.profile)).toBeNull();
  } finally {
    release();
  }
});

it("the desktop's worker: a commit needs its confirmation, a finish its own profile, and the operator's tool has neither", async () => {
  const w = await world();
  const desktop = (args: string[]) => runVault(args, true);
  const plan = (await desktop(["plan-delete", w.profile])) as { confirmation: string };
  await expect(desktop(["delete", w.profile])).rejects.toThrow("preview changed");
  await expect(desktop(["finish-delete", w.profile])).rejects.toThrow("Unverified");
  await expect(desktop(["delete", w.profile, w.vault])).rejects.toThrow("Unsupported");
  await expect(desktop(["delete", "users/1"])).rejects.toThrow("Unsupported");

  process.env["VF_VAULT_CONFIRMATION"] = plan.confirmation;
  await expect(desktop(["delete", w.profile])).resolves.toEqual({ begun: true, vault: "bound" });
  expect(process.env["VF_VAULT_CONFIRMATION"]).toBeUndefined();

  process.env["VF_VAULT_ACTIVE_PROFILE"] = join(w.root, "users", "2");
  await expect(desktop(["finish-delete", w.profile])).rejects.toThrow("Unverified");
  process.env["VF_VAULT_ACTIVE_PROFILE"] = w.profile;
  process.env["VF_VAULT_CONFIRMATION"] = plan.confirmation;
  await expect(desktop(["finish-delete", w.profile])).rejects.toThrow("Unverified");
  delete process.env["VF_VAULT_CONFIRMATION"];
  await expect(desktop(["finish-delete", w.profile])).resolves.toEqual({ vault: "removed" });

  // The operator's tool knows none of the three: each is refused as any unknown operation is, and nothing is marked.
  const cli = await world();
  const before = listing(cli.vault);
  for (const action of ["plan-delete", "delete", "finish-delete"])
    await expect(runVault([action, cli.profile]), action).rejects.toThrow();
  expect(users.readDeletionMarker(cli.profile)).toBeNull();
  expect(listing(cli.vault)).toEqual(before);
});
