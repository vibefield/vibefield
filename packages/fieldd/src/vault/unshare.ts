import { ShareRecord } from "@vibefield/contracts";
import { Authority } from "./authority";
import { assertNoDaemons } from "./maintenance";
import { optionalJson } from "./migration-io";
import { registryPath } from "./owners";
import { approvedShares } from "./public-grants";
import { parseVaultRegistry } from "./publication-limits";
import { review } from "./review";
import { localDataset } from "./storage";

// STOPPING EVERY PUBLIC LINK WITHOUT THE VAULT'S DRIVE (2026-12-19). What lets a link be served is a signed list in the
// profile (public-grants.ts), which a start reads before it serves anything. With the drive away no fieldd runs, so the
// list can be emptied here: the next start, whenever the drive is back, serves no public link, and each reads
// "This link is inactive" until its owner shares it again. Nothing of the vault is read or written, and no link's row
// or key is removed: sharing again issues a fresh key, as it does after any stop.

async function approved(profile: string) {
  // Only fieldd writes this list, and only while it runs: with none alive the profile is this command's alone.
  assertNoDaemons(profile);
  const binding = Authority.prepared(profile);
  const dataset = localDataset(binding, "publications");
  if (!dataset) throw new Error("No published content is bound to this profile");
  const authority = Authority.identified(profile, binding);
  const checkpoint = authority.grantsFor(dataset.id);
  const registry = await optionalJson(profile, registryPath);
  // A row the registry cannot read as a share is no link a start would serve.
  const rows = registry === undefined ? [] : parseVaultRegistry(registry).shares;
  const shares = rows.flatMap((row) => {
    const share = ShareRecord.safeParse(row);
    return share.success ? [share.data] : [];
  });
  const links = approvedShares(checkpoint, shares).length;
  return { authority, dataset: dataset.id, checkpoint, links, registry };
}

const facts = (profile: string, state: Awaited<ReturnType<typeof approved>>) => [
  profile,
  state.dataset,
  state.checkpoint,
  state.registry ?? null,
];

/** How many public links the next start would serve, and the token that binds a stop to exactly that state. */
export async function planUnshare(profile: string) {
  const state = await approved(profile);
  return { links: state.links, confirmation: review("unshare", facts(profile, state)) };
}

/** Withdraw them all. A state that changed since the plan is refused, and nothing is written. */
export async function unshare(profile: string, confirmation: string) {
  const state = await approved(profile);
  review("unshare", facts(profile, state), confirmation);
  state.authority.checkpointGrants(state.dataset, state.checkpoint.revision, false, []);
  return { stopped: state.links };
}
