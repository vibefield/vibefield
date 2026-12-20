import { lstat, readdir, rmdir, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Authority, moveSigner } from "./authority";
import { volumeAbove } from "./drives";
import { exists, syncDirectory } from "./migration-io";
import { discard, type Made } from "./move";
import { isWriterFile } from "./move-evidence";
import {
  assertCurrent,
  checkpoint,
  type MoveRecord,
  type Receipt,
  readMove,
  type Staged,
} from "./move-journal";
import { type Binding, lockInactive } from "./storage";

// WHAT A MOVE THAT WAS KILLED LEFT, SETTLED AT THE NEXT START (2026-12-19). A run that stops by itself takes back what
// it made (move.ts). One that was killed could not: a power cut, a pulled cable. Its signed receipt says how far it
// got, and the profile's signed binding says which copy is the vault. So, before the next start:
//
//  - The binding names the copy the move made: the move switched, and only its last note is missing. It is written.
//  - The binding still names the vault it was: the copy is nobody's. It is removed, when the receipt proves the folder
//    standing there is the one the move made and every name in it is a name of the vault's own tree. Its receipt goes
//    with it.
//  - Anything else stays as it is, and is counted: a folder with a name the vault does not have, a drive that is away,
//    a receipt nobody signed.
//
// The vault in use is never opened, locked or written here, so this runs before a start and beside a running daemon.

type Unfinished = Exclude<MoveRecord, { phase: "retained" | "retiring" }>;

/** Every name of a vault's tree, as a move would write it. Nothing is opened. */
async function namesOf(root: string) {
  const names: Made["names"] = new Map();
  const { dev } = await lstat(root, { bigint: true });
  async function visit(dir: string, under: string) {
    for (const name of await readdir(dir)) {
      if (!under && isWriterFile(name)) continue;
      const info = await lstat(join(dir, name), { bigint: true });
      if (info.dev !== dev || (!info.isDirectory() && !info.isFile()))
        throw new Error("Unexpected vault entry");
      const at = under ? `${under}/${name}` : name;
      names.set(at, info.isDirectory() ? "directory" : "file");
      if (info.isDirectory()) await visit(join(dir, name), at);
    }
  }
  await visit(root, "");
  return names;
}

/** Whether nothing of an unswitched copy is left at its place. False: something is, and stays. */
async function removed(move: Unfinished, binding: Binding): Promise<boolean> {
  const { destination } = move;
  const staged: Staged | undefined =
    "replacement" in move
      ? { inode: move.replacement.inode, volume: move.destinationVolume }
      : move.staged;
  if (!(await exists(destination)))
    // Gone only from its own volume, by the nearest folder above its place that is there: a drive that is away has
    // the copy with it, and the receipt waits for the drive (2026-12-19). One never noted waits for its parent.
    return staged === undefined
      ? await exists(dirname(destination))
      : (await volumeAbove(destination)) === staged.volume;
  // Killed between making the folder and noting it: an empty folder, or not this move's to say.
  if (!staged) {
    await rmdir(destination);
    return true;
  }
  const made: Made = { root: destination, ...staged, names: await namesOf(binding.root) };
  // Nobody else may be at work in it: a move that is running holds this for as long as it runs, and the settling holds
  // it until the copy is gone, as an import's settling does (import.ts, 2026-12-19). Windows keeps a held writer's
  // record from being removed: there it is given back first.
  const guard = lockInactive(destination);
  if (process.platform === "win32") guard.close();
  try {
    return await discard(made);
  } finally {
    guard.close();
  }
}

/** Settles every unfinished move of this profile. Answers how many copies it removed, how many switches it noted, and
 * how many receipts it left for a person to look at. It never throws: a start does not wait on a leftover. */
export async function settleMoves(profile: string) {
  const settled = { removed: 0, noted: 0, left: 0 };
  let binding: Binding;
  let files: string[];
  let sign: ReturnType<typeof moveSigner>;
  try {
    binding = Authority.prepared(profile);
    sign = moveSigner(profile);
    files = (await readdir(profile)).sort();
  } catch {
    return settled;
  }
  for (const file of files) {
    const operation = /^vault-move-([a-f0-9-]+)\.json$/.exec(file)?.[1];
    if (!operation) continue;
    let receipt: Receipt;
    try {
      receipt = await readMove(profile, operation, sign);
    } catch {
      settled.left++;
      continue;
    }
    const move = receipt.record;
    if (move.phase === "retained" || move.phase === "retiring") continue;
    try {
      if (move.id !== binding.id || move.profileId !== binding.profileId) throw new Error();
      if (binding.root === move.destination) {
        // Only a verified copy is ever switched to, and the copy the binding names must be that one.
        if (move.phase !== "verified" || binding.instanceId !== move.destinationInstance)
          throw new Error();
        checkpoint(receipt, { ...move, phase: "retained" });
        settled.noted++;
      } else if (binding.root !== move.source || binding.instanceId !== move.sourceInstance) {
        // Neither the copy nor the vault it left is the one in use: another move came since, and the folder at this
        // move's destination may be that move's old copy. It stays.
        settled.left++;
      } else if (await removed(move, binding)) {
        await assertCurrent(receipt);
        await unlink(receipt.path);
        await syncDirectory(profile);
        settled.removed++;
      } else settled.left++;
    } catch {
      settled.left++;
    }
  }
  return settled;
}
