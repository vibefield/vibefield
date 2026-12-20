import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { readdir, rmdir, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import {
  assertPersonRoot,
  type DeletionVault,
  readDeletionMarker,
  removeEmptiedFolder,
  removeTreeContents,
  rootAboveUserRoot,
  writeDeletionMarker,
} from "@vibefield/users";
import { nativeAlive, nativeMgmtEndpoint } from "../boot-env";
import { Authority, authorityName, bindingName, requiredName } from "./authority";
import { assertNoDaemons, assertStartAllowed } from "./maintenance";
import { read, syncParent } from "./metadata";
import { desktopUser } from "./migration";
import { isLitter } from "./migration-io";
import { acquireNativeLock, nativeVolume } from "./native";
import { DATASET_AREAS, isVaultTemporary } from "./own-names";
import { checkSubmission, review } from "./review";
import { type Binding, inside, Vault } from "./storage";

// Delete all data (2026-12-19): the vault's half, run by the offline worker for the desktop alone. One person's vault
// is removed wherever it is, and only when the folder at its place IS that vault: the profile's signed binding names
// the folder, its drive and the vault's identity, and all three are read from the disk before anything goes and again
// while it goes. A folder that is not what the binding says is left exactly as it is.
//
// Three steps, each its own run of the worker:
//  · `plan-delete` looks, and answers whether the vault is there. It changes nothing;
//  · `delete` attaches the vault as a daemon would (the whole identity check, the exclusive writer), and with it
//    held writes the marker into the person's root. That is the one commit: before it the person is whole, after it
//    the deletion is finished, however many starts that takes. It removes nothing itself;
//  · `finish-delete` removes the vault of a marked root. The marker is its whole authority, so it asks for no
//    confirmation and can be run again at any later start. A vault whose drive is not connected is left and said
//    (`away`), and is removed by the run that finds it.
// Only what the vault itself makes in its folder goes (own-names.ts, the import's own list): its datasets' own
// areas, its writer's files and its header. Anything else a person keeps in the folder stays, and so does the folder
// while it holds anything (2026-12-20).

/** The writer's own file in a vault's root (record-acl-native), there while a writer holds the vault. */
const WRITER = ".vault-writer";
const HEADER = "vault.json";

/** What stands at the place a binding names. */
type Place =
  /** the vault the binding names */
  | "vault"
  /** that same folder with nothing of the vault left in it: a removal that was stopped before its last step */
  | "emptied"
  /** no folder, on the drive the binding names: the removal's last step was done */
  | "gone"
  /** the drive is not there, or what stands at the place is not this vault */
  | "away"
  /** the drive is there and its volume could not be read now (2026-12-20): a try a moment later can tell */
  | "unread";

/** The volume of a folder that is there, or `unread`: a failed read says nothing of whether it is the binding's. */
function volumeOf(path: string): string | "unread" {
  try {
    return nativeVolume(path);
  } catch {
    return "unread";
  }
}

function personRoot(profile: string): string {
  const root = rootAboveUserRoot(profile);
  if (root === undefined) throw new Error("Expected one person's own profile");
  assertPersonRoot(root, profile);
  return root;
}

const present = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
/** A real folder, reached through no link. */
const folder = (path: string) => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
const bound = (profile: string) =>
  [bindingName, requiredName, authorityName].some((name) => present(join(profile, name)));

async function assertStopped(profile: string) {
  assertNoDaemons(profile);
  if (await nativeAlive(nativeMgmtEndpoint(profile)))
    throw new Error("Stop field-native before deleting this profile");
}

/** A vault lies in a folder made for it: never a folder that holds VibeField's own root or the person's home, never
 * the folder that holds every person's root or the one that holds every person's vault, never anything inside a
 * person's root, never a drive's own root. The identity read from the disk is what proves a folder is the vault. This
 * only refuses the places no vault can be, whatever a binding says. */
export function assertVaultPlace(vibefieldRoot: string, root: string) {
  const users = join(vibefieldRoot, ...LAYOUT.USERS_DIR);
  const under = relative(users, root).split(sep)[0] ?? "";
  if (
    dirname(root) === root ||
    inside(root, vibefieldRoot) ||
    inside(root, realpathSync.native(homedir())) ||
    inside(root, users) ||
    root === join(vibefieldRoot, "vaults") ||
    (inside(users, root) && /^[1-9][0-9]*$/.test(under))
  )
    throw new Error("The vault's place is not one a vault can have");
}

function locate(b: Binding): Place {
  const info = lstatSync(b.root, { bigint: true, throwIfNoEntry: false });
  if (info === undefined) {
    // Nothing at the place. Only the drive the binding names can say the folder is gone from it.
    try {
      const parent = dirname(b.root);
      const held = lstatSync(parent, { throwIfNoEntry: false });
      if (held?.isDirectory() && realpathSync.native(parent) === parent) {
        const volume = volumeOf(parent);
        return volume === "unread" ? "unread" : volume === b.volumeId ? "gone" : "away";
      }
    } catch {
      /* a parent that cannot be read is a drive that is not there */
    }
    return "away";
  }
  try {
    const parent = lstatSync(dirname(b.root), { bigint: true });
    if (
      !info.isDirectory() ||
      realpathSync.native(b.root) !== b.root ||
      info.ino.toString() !== b.inode ||
      info.dev !== parent.dev
    )
      return "away";
    const volume = volumeOf(b.root);
    if (volume === "unread") return "unread";
    if (volume !== b.volumeId) return "away";
    if (!present(join(b.root, HEADER))) return ownLeft(b) ? "away" : "emptied";
    const header = read(join(b.root, HEADER));
    return header?.version === 1 &&
      header.id === b.id &&
      header.instanceId === b.instanceId &&
      header.profileId === b.profileId &&
      header.volumeId === b.volumeId &&
      header.recovery === undefined
      ? "vault"
      : "away";
  } catch {
    return "away";
  }
}

/** Whether anything the vault itself makes, its header aside, is still in its folder: its writer's lock, or an area of
 * one of the datasets its binding names. A folder with none of it, at the vault's own place, is an emptied vault. */
function ownLeft(b: Binding): boolean {
  if (present(join(b.root, "LOCK"))) return true;
  return b.datasets.some(({ id }) =>
    DATASET_AREAS.some((area) => present(join(b.root, "datasets", id, area))),
  );
}

/** What the vault made in its folder, its header and its writer's file aside, from its datasets up: each dataset's own
 * areas, then each dataset's folder and `datasets` itself while nothing else is in them, then its writer's lock and the
 * temporaries a stopped write of its own left at its root. A name the vault does not make, at any of these levels,
 * stays with everything in it. So does a dataset begun and never committed: `createDataset` makes its folders before
 * the binding names it, and only what the binding names is taken (2026-12-20). */
async function removeOwn(b: Binding, still: () => void) {
  const sets = join(b.root, "datasets");
  const litter = async (dir: string) => (await readdir(dir)).filter(isLitter);
  // The remover holds to the drive of the folder it is given, so each folder handed to it is first held to the vault's
  // own: a drive mounted at `datasets` or at a dataset's folder is never entered, and the removal stops, as a walk from
  // the vault's root stopped at it (2026-12-20).
  const sameDrive = (dir: string) => {
    if (lstatSync(dir).dev !== lstatSync(b.root).dev)
      throw new Error("The vault's folder is in use");
  };
  if (folder(sets)) sameDrive(sets);
  for (const { id } of b.datasets) {
    const dir = join(sets, id);
    if (!folder(dir)) continue;
    sameDrive(dir);
    const report = await removeTreeContents(dir, {
      only: [...DATASET_AREAS, ...(await litter(dir))],
      check: still,
    });
    if (report.left > 0) throw new Error("Something in the vault would not be removed");
    await removeEmptiedFolder(dir);
  }
  if (folder(sets)) {
    sameDrive(sets);
    await removeTreeContents(sets, { only: await litter(sets), check: still });
    await removeEmptiedFolder(sets);
  }
  still();
  const temporaries = (await readdir(b.root)).filter(isVaultTemporary);
  const lock = await removeTreeContents(b.root, { only: ["LOCK", ...temporaries], check: still });
  if (lock.left > 0) throw new Error("Something in the vault would not be removed");
}

const facts = (profile: string, userId: string, vault: readonly string[] | null) => [
  profile,
  userId,
  vault,
];

/** Look, and change nothing. `away`: the vault is not where its record says, so a deletion would leave it behind.
 * `unread`: its drive is there and could not be read now, so nothing can be said of it yet. */
export async function planDeletion(profile: string) {
  const root = personRoot(profile);
  const userId = await desktopUser(profile);
  assertStartAllowed(profile);
  if (!bound(profile))
    return { vault: "none", confirmation: review("delete", facts(profile, userId, null)) };
  const binding = Authority.prepared(profile);
  assertVaultPlace(root, binding.root);
  const place = locate(binding);
  if (place === "unread") return { vault: "unread" };
  if (place !== "vault") return { vault: "away" };
  return {
    vault: "bound",
    confirmation: review(
      "delete",
      facts(profile, userId, [binding.root, binding.id, binding.instanceId]),
    ),
  };
}

/** The commit. The vault is attached, and with it held the marker is written: nothing is removed here. A person whose
 * deletion has begun already is answered the same, and nothing is written again. */
export async function beginDeletion(profile: string, confirmation: string | undefined) {
  const root = personRoot(profile);
  const begun = readDeletionMarker(profile);
  if (begun !== null) return { begun: true, vault: begun.vault };
  if (confirmation === undefined) throw new Error("Storage preview changed");
  checkSubmission(confirmation);
  const userId = await desktopUser(profile);
  assertStartAllowed(profile);
  await assertStopped(profile);
  if (!bound(profile)) {
    review("delete", facts(profile, userId, null), confirmation);
    writeDeletionMarker(profile, { version: 1, userId, vault: "none" });
    return { begun: true, vault: "none" };
  }
  const vault = Vault.attach(profile);
  if (!vault) throw new Error("No managed vault is bound to this profile");
  try {
    assertVaultPlace(root, vault.root);
    review(
      "delete",
      facts(profile, userId, [vault.root, vault.catalog().id, vault.instanceId]),
      confirmation,
    );
    vault.check();
    writeDeletionMarker(profile, { version: 1, userId, vault: "bound" });
  } finally {
    vault.close();
  }
  return { begun: true, vault: "bound" };
}

async function removeVault(b: Binding, place: "vault" | "emptied") {
  const guard = acquireNativeLock(b.root);
  let held = true;
  // The writer's own check holds the folder it locked; the inode holds it to the one the binding names.
  const still = () => {
    guard.check();
    if (lstatSync(b.root, { bigint: true }).ino.toString() !== b.inode)
      throw new Error("The vault's folder was replaced");
  };
  try {
    still();
    // Once more with the writer held: the look before it read the drive and the header, and only now can no other
    // writer change what stands here.
    if (locate(b) !== place) throw new Error("The vault's folder was replaced");
    // The header goes last of what the vault holds: while anything of it is left, the folder still says whose it is.
    await removeOwn(b, still);
    if (place === "vault") {
      still();
      await unlink(join(b.root, HEADER));
      syncParent(join(b.root, HEADER));
    }
    still();
    held = false;
    guard.close();
    for (const name of readdirSync(b.root)) {
      if (name !== WRITER && !isLitter(name)) continue; // the person's own: it stays
      const path = join(b.root, name);
      if (!lstatSync(path).isFile()) throw new Error("The vault's folder is in use");
      await unlink(path);
    }
    // The folder goes with the vault where nothing else was kept in it.
    if (readdirSync(b.root).length === 0) {
      await rmdir(b.root);
      syncParent(b.root);
    }
  } finally {
    if (held) guard.close();
  }
}

/** Remove the vault of a root whose deletion has begun. Run again, it goes on from where the last run stopped. */
export async function finishDeletion(
  profile: string,
): Promise<{ vault: DeletionVault | "away" | "unread" }> {
  const root = personRoot(profile);
  const marker = readDeletionMarker(profile);
  if (marker === null) throw new Error("No deletion has begun for this profile");
  await assertStopped(profile);
  if (marker.vault !== "bound") return { vault: marker.vault };
  const binding = Authority.prepared(profile);
  assertVaultPlace(root, binding.root);
  const place = locate(binding);
  if (place === "away" || place === "unread") return { vault: place };
  if (place !== "gone") await removeVault(binding, place);
  writeDeletionMarker(profile, { ...marker, vault: "removed" });
  return { vault: "removed" };
}
