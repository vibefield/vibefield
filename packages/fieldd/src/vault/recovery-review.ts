import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { LAYOUT, PublishedAppsRegistry } from "@vibefield/contracts";
import { nativeAlive, nativeMgmtEndpoint } from "../boot-env";
import { readSnapshot } from "./backup";
import { assertNoDaemons, assertStartAllowed } from "./maintenance";
import { directory, exists, optionalJson } from "./migration-io";
import { type Companions, registryPath, verifyOwners } from "./owners";
import type { Snapshot } from "./snapshot";
import { Vault } from "./storage";

// Recheck a staged restore after restart against the authenticated backup.
// A local comparison cannot prove that a remote deletion did not occur.
// No step in this command adopts a binding, reconnects a peer or edits data.
export async function reviewRecovery(
  archive: string,
  key: string,
  dest: string,
  tools: Companions,
  source?: string,
) {
  await directory(dest);
  const profile = join(dest, "profile");
  await directory(profile);
  assertNoDaemons(profile);
  let proof: Pick<Snapshot, "catalog" | "owners"> | undefined;
  const report = await readSnapshot(archive, key, undefined, tools, undefined, (m) => {
    proof = { catalog: m.catalog, owners: m.owners };
  });
  if (!proof) throw new Error("Missing authenticated backup");
  const receipt = await optionalJson(profile, ["storage-recovery.v1.json"]);
  const registry = await optionalJson(profile, registryPath);
  if (
    !isDeepStrictEqual(receipt, {
      version: 1,
      vault: proof.catalog.id,
      snapshot: report.snapshot,
      createdAt: report.createdAt,
      phase: "verified",
    }) ||
    (await exists(join(profile, ...LAYOUT.LINK_FILE))) ||
    (registry !== undefined && PublishedAppsRegistry.parse(registry).shares.length)
  )
    throw new Error("The recovery copy is incomplete or no longer private");
  const staged = Vault.attach(profile);
  if (!staged) throw new Error("Missing private binding");
  try {
    if (
      staged.recoverySnapshot !== report.snapshot ||
      staged.root !== join(dest, "vault") ||
      !isDeepStrictEqual(staged.catalog(), proof.catalog)
    )
      throw new Error("Recovery binding differs from archive");
    const restored = await verifyOwners(profile, staged.root, staged.catalog(), tools);
    if (restored.digest !== proof.owners.digest)
      throw new Error("Recovered data differs from backup");
    let sourceState = "not-compared";
    if (source !== undefined) {
      await directory(source);
      assertStartAllowed(source);
      assertNoDaemons(source);
      if (await nativeAlive(nativeMgmtEndpoint(source)))
        throw new Error("Stop field-native before comparing the source");
      const current = Vault.attach(source);
      if (!current) throw new Error("Missing current binding");
      try {
        if (current.recoverySnapshot || current.catalog().id !== proof.catalog.id)
          throw new Error("Unrelated vault");
        const live = await verifyOwners(source, current.root, current.catalog(), tools);
        current.check();
        sourceState =
          isDeepStrictEqual(current.catalog(), proof.catalog) && live.digest === proof.owners.digest
            ? "matches-local-content"
            : "diverged";
      } finally {
        current.close();
      }
    }
    staged.check();
    return {
      ...report,
      sourceState,
      private: true,
      activationAllowed: false,
      peerDeletions: "unverified",
    };
  } finally {
    staged.close();
  }
}
