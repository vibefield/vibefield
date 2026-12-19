import { lstatSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { Authority } from "./authority";
import { assertOffline } from "./maintenance";
import { read } from "./metadata";
import { entries } from "./migration-io";
import { acquireNativeLock } from "./native";
import { type Companions, verifyOwners } from "./owners";
import { Refusal } from "./refusal";
import { review } from "./review";
import { type Binding, checkCatalog, inside, localDataset } from "./storage";

// A VAULT THAT IS NOW SOMEWHERE ELSE ON ITS OWN DRIVE (2026-12-19): the drive was renamed, or the vault's folder was
// renamed or moved on it. The profile names the vault by its path, so it reads as away. Locating it binds the profile
// to the folder's new path and changes nothing else: the same incarnation, the same folders, nothing copied and nothing
// written into the vault.
//
// Only the same vault is bound: the folder on the volume the profile names, with the folder's own identity, the header
// the profile signed and every dataset's folders as the profile pinned them. A copy has other identities and is
// refused, whatever it holds. And only a vault that can live at another path: History keeps its place by its full path
// (a managed move has History's own tool write the new one into the copy, from the source's checkpoint, and a folder
// that moved by itself has no source left to take one from), so a vault whose History holds anything is refused and
// stays bound where it was. Nothing is bound on a guess.

/** The vault as the profile binds it, and as it would be bound at `to`, once every check has passed. */
async function proven(profile: string, to: string, tools: Companions) {
  // What every offline operation asks first. A fieldd or a field-native of this profile that runs is never moved under.
  await assertOffline(profile);
  const binding = Authority.prepared(profile);
  if (binding.recovery !== undefined) throw new Error("Private recovery requires owner review");
  if (!isAbsolute(to) || resolve(to) !== to || inside(profile, to) || inside(to, profile))
    throw new Refusal("stranger", "Not a place a vault can be");
  // A stop that left the vault marked in use is checked where the vault was, never carried to a new place.
  if (Authority.writerState(profile) !== "clear")
    throw new Refusal("unsettled", "This vault is checked where it was", binding.root);
  // Still where the profile says: there is nothing to locate, and reconnecting opens it.
  let bound = true;
  try {
    checkCatalog(binding);
  } catch {
    bound = false;
  }
  if (bound) throw new Refusal("unmoved", "The vault is where it was");
  const candidate: Binding = { ...binding, root: to, bindingRevision: binding.bindingRevision + 1 };
  let root: ReturnType<typeof checkCatalog>;
  try {
    // The folder itself, on the volume the profile names, with the identities the profile pinned.
    root = checkCatalog(candidate);
  } catch {
    throw new Refusal("stranger", "Not this profile's vault");
  }
  const here = () => new Refusal("rooted", "This vault opens only where it was", binding.root);
  const history = localDataset(binding, "history");
  if (!history) throw new Error("Incomplete owner catalog");
  if ((await entries(join(to, "datasets", history.id, "data"))).length) throw here();
  const catalog = {
    version: 1 as const,
    id: binding.id,
    indexed: binding.indexed,
    datasets: binding.datasets.map((d) => ({ ...d })),
  };
  // Every owner's own check of what it finds at the new place, as before a move.
  const owners = await verifyOwners(profile, to, catalog, tools);
  if (owners.history !== null) throw here();
  const facts = [profile, binding, to, String(root.dev), String(root.ino), owners.digest];
  return { binding, candidate, facts };
}

/** Whether `to` is this profile's vault and can be bound there, and the token that binds the answer to what was
 * checked. Reads only. */
export async function planLocate(profile: string, to: string, tools: Companions) {
  const { facts } = await proven(profile, to, tools);
  return { same: true, confirmation: review("locate", facts) };
}

/** Bind the profile to its vault at `to`. Every check is made again, a state that changed since the plan is refused,
 * and the one write is the profile's signed binding, under the vault's own lock. */
export async function locate(profile: string, to: string, tools: Companions, confirmation: string) {
  const { binding, candidate, facts } = await proven(profile, to, tools);
  review("locate", facts, confirmation);
  const guard = acquireNativeLock(to);
  try {
    guard.check();
    // A record a clean profile's own earlier run left is superseded by the next attachment; any other is not ours.
    const lock = join(to, "LOCK");
    if (lstatSync(lock, { throwIfNoEntry: false })) {
      const prior = read(lock);
      if (
        prior?.version !== 2 ||
        prior.instanceId !== binding.instanceId ||
        prior.profileId !== binding.profileId
      )
        throw new Error("Unrecognized vault writer record");
    }
    const authority = Authority.open(profile, binding);
    authority.finish(binding);
    if (authority.creating) throw new Error("A vault dataset is awaiting provisioning");
    checkCatalog(candidate);
    guard.check();
    authority.commit(candidate);
  } finally {
    guard.close();
  }
  return { located: true };
}
