import { lstat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { rootAboveUserRoot } from "@vibefield/users";
import { setMilleNativePath } from "../workspace/host/native-path";
import { openPublicationDrive } from "../workspace/host/publication-objects";
import { Authority, authorityName, bindingName } from "./authority";
import { settleImports } from "./import";
import { assertOffline, assertStartAllowed, provisioningMarker } from "./maintenance";
import { read } from "./metadata";
import { desktopUser, migrateProfile } from "./migration";
import { directory, exists } from "./migration-io";
import type { Companions } from "./owners";
import { assertRootPermissions, makePrivateRoot } from "./privacy";
import { recoveryStop } from "./refusal";
import { settleMoves } from "./settle";
import { assertUnmanagedDestination, inside, Vault } from "./storage";

async function checkTools(tools: Companions) {
  const { mille, rosettad } = tools;
  if (
    !mille ||
    !rosettad ||
    !isAbsolute(mille) ||
    !isAbsolute(rosettad) ||
    !(await lstat(mille)).isFile() ||
    !(await lstat(rosettad)).isFile()
  )
    throw new Error("Automatic storage preparation requires the matching desktop tools");
  return { mille, rosettad };
}

/** What became of the record a sudden stop leaves, which keeps the vault closed: none was there (`clear`), the check
 * passed and it is gone (`recovered`), or why it stands: this computer has not restarted since (`restart`), the check
 * could not confirm that nothing of VibeField still runs on the profile or holds the vault (`running`), the vault is
 * not where the profile says (`drive`), or the profile cannot prove the stop was this computer's, or the vault is not
 * as the stop left it (`unproven`). */
export type WriterCheck = "clear" | "recovered" | "restart" | "running" | "drive" | "unproven";

/** The desktop's own recovery after a sudden stop (2026-12-19). Only at a start after this computer restarted, and
 * then exactly the operator's `recover-writer`: what that command is refused for first, and its one check. Before a
 * restart, and where the signed record cannot prove one, nothing is tried and nothing changes. There is no way to
 * pass a check that refuses. */
export async function recoverAfterRestart(profile: string): Promise<WriterCheck> {
  const state = Authority.writerState(profile);
  if (state === "clear") return "clear";
  if (state === "same-boot") return "restart";
  if (state === "unproven") return "unproven";
  try {
    await assertOffline(profile);
    await Authority.recoverWriter(profile);
    return "recovered";
  } catch (error) {
    return recoveryStop(error) ?? "unproven";
  }
}

/** The supervisor may call again while a verified daemon is running. Read
 * its profile evidence without acquiring a writer or replacing a binding.
 * The daemon still owns attachment, including its refusal while the drive is away.
 * A daemon that runs made its record in this boot, so nothing is recovered
 * under it. */
async function existing(profile: string) {
  const key = join(profile, authorityName);
  if (await exists(key)) {
    // Only the verified installer may remove its own interrupted guard.
    // Missing keys or a staging copy alone are never enough to resume.
    if ((await exists(join(profile, provisioningMarker))) || read(key).install !== undefined)
      await Authority.resumeInstall(profile);
  }
  assertStartAllowed(profile);
  const file = join(profile, bindingName);
  if (!(await exists(file))) return undefined;
  // Older unsigned v1 catalogs can also have an interrupted upgrade
  // with an authority key already written. Only the regular attachment
  // path checks the saved old catalog and the exact next volume header.
  if (read(file).instanceId === undefined) {
    const upgraded = Vault.attach(profile);
    if (!upgraded) throw new Error("Missing storage binding");
    upgraded.close();
  }
  const binding = Authority.prepared(profile);
  return { binding, writer: await recoverAfterRestart(profile) };
}

async function destinationParent(root: string, destination: string) {
  const parent = dirname(destination);
  if (parent === join(root, "vaults")) {
    assertUnmanagedDestination(parent);
    // The only auto-created parent is the machine's private sibling of
    // users/. A disconnected external mount must never be recreated.
    if (!(await exists(parent))) {
      try {
        await makePrivateRoot(parent);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    assertRootPermissions(parent, await directory(parent), true);
  } else {
    if (inside(root, destination) || inside(destination, root) || !(await exists(parent)))
      throw new Error("Choose an available, separate vault destination");
    await directory(parent);
  }
}

/** The machine's own folder of vaults, made when a vault comes to this computer's drive after it was first placed
 * elsewhere. Any other destination's parent is the person's, and has to be there. */
export async function ownVaultsFolder(profile: string, destination: string) {
  const root = rootAboveUserRoot(profile);
  if (root && dirname(destination) === join(root, "vaults"))
    await destinationParent(root, destination);
}

/** Called by the verified desktop worker before it launches either writer.
 * Preparing an empty owner set and migrating real data share one admission,
 * copy, verification and commit path. Originals remain in the profile. */
export async function prepareDesktopVault(profile: string, destination: string, tools: Companions) {
  const root = rootAboveUserRoot(profile);
  if (
    !root ||
    !isAbsolute(profile) ||
    resolve(profile) !== profile ||
    !isAbsolute(destination) ||
    resolve(destination) !== destination ||
    basename(destination) !== basename(profile)
  )
    throw new Error("Expected separate canonical storage paths for this user");
  await directory(profile);
  const userId = await desktopUser(profile);
  const bound = await existing(profile);
  if (bound) {
    const { binding, writer } = bound;
    // An import that was killed is settled first: one that switched is finished before anything starts on its vault,
    // and the profile's binding is read again after it. Then a move that was killed (settle.ts).
    const { unplaced, ...imports } = await settleImports(profile);
    const moves = await settleMoves(profile);
    const settled =
      imports.finished + imports.removed + imports.left + moves.removed + moves.noted + moves.left;
    return {
      prepared: true,
      created: false,
      indexed: binding.indexed,
      files: 0,
      bytes: 0,
      writer,
      ...(settled > 0
        ? { moves: { ...moves, imports: { ...imports, unplaced: unplaced.length } } }
        : {}),
      // The setup files a finished import could not place, by name, apart from the counts: main adds them to that
      // import's result, which the window reads, and logs only how many (2026-12-19).
      ...(unplaced.length
        ? { unplaced: { total: unplaced.length, items: unplaced.slice(0, 50) } }
        : {}),
    };
  }
  const { mille, rosettad } = await checkTools(tools);
  await destinationParent(root, destination);
  const { indexed, files, bytes } = await migrateProfile(profile, destination, {
    rosettadBin: rosettad,
    desktop: {
      userId,
      async createDrive(path, device) {
        setMilleNativePath(mille);
        const drive = await openPublicationDrive(path, device, "create");
        await drive.dispose();
      },
    },
  });
  const writer: WriterCheck = "clear";
  return { prepared: true, created: true, indexed, files, bytes, writer };
}
