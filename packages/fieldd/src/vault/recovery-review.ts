import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { LAYOUT } from "@vibefield/contracts";
import { nativeAlive, nativeMgmtEndpoint } from "../boot-env";
import { authorityName, bindingName, requiredName } from "./authority";
import { readSnapshot } from "./backup";
import { assertNoDaemons, assertStartAllowed } from "./maintenance";
import { directory, entries, optionalJson, readSafe, sha256 } from "./migration-io";
import { type Companions, registryPath, verifyOwners } from "./owners";
import { assertRootPermissions } from "./privacy";
import { parseVaultRegistry } from "./publication-limits";
import { RecoveryEvidence } from "./recovery-evidence";
import type { Snapshot } from "./snapshot";
import { Vault } from "./storage";

type PrivateCopy = { archive: string; key: string; dest: string };
type Reference = PrivateCopy & { account?: string };

async function controls(dest: string, profile: string, m: Snapshot) {
  assertRootPermissions(dest, await directory(dest), true);
  await directory(profile);
  assertNoDaemons(profile);
  const invalid = () => new Error("The recovery copy is incomplete or no longer private");
  const anchor = await optionalJson(profile, [requiredName]);
  if (!anchor || typeof anchor !== "object" || "principals" in anchor || "grants" in anchor)
    throw invalid();
  const receiptName = "storage-recovery.v1.json";
  const receipt = await optionalJson(profile, [receiptName]);
  if (
    !isDeepStrictEqual(receipt, {
      version: 1,
      vault: m.catalog.id,
      snapshot: m.id,
      createdAt: m.createdAt,
      phase: "verified",
    })
  )
    throw invalid();
  // A restored profile may only contain controls emitted by the private
  // restore path. A copied credential, serving intent or extra grant must
  // never be silently filtered out by the publication export projection.
  const files = new Map(
    m.entries
      .filter((e) => e.kind === "file" && e.name.startsWith("profile/"))
      .map((e) => [e.name, e]),
  );
  const expected = (parts: readonly string[]) => files.get("profile/" + parts.join("/"));
  const registry = expected(registryPath);
  const index: string[] = [];
  if (expected(LAYOUT.INDEX_ENROLLMENT_FILE)) index.push(LAYOUT.INDEX_ENROLLMENT_FILE[1]);
  if (expected(LAYOUT.INDEX_MARKS_FILE))
    index.push(LAYOUT.INDEX_MARKS_FILE[1], LAYOUT.INDEX_MARKS_KEY_FILE[1]);
  for (const [path, names] of [
    [
      profile,
      [authorityName, bindingName, requiredName, receiptName, "registries", "index", "fieldd"],
    ],
    [join(profile, "registries"), registry ? [registryPath.at(-1)!] : []],
    [join(profile, "index"), index],
  ] as const) {
    await directory(path);
    if (!isDeepStrictEqual(await entries(path), [...names].sort())) throw invalid();
  }
  if (registry?.kind === "file") {
    const bytes = await readSafe(join(profile, ...registryPath), 32 * 1024 * 1024, true);
    if (
      sha256(bytes) !== registry.digest ||
      parseVaultRegistry(JSON.parse(bytes.toString("utf8"))).shares.length
    )
      throw invalid();
  }
}

async function inspect(vault: Vault, profile: string, tools: Companions) {
  const evidence = new RecoveryEvidence();
  const catalog = vault.catalog();
  const proof = await verifyOwners(
    profile,
    vault.root,
    catalog,
    tools,
    undefined,
    evidence.observer,
  );
  vault.check();
  evidence.content = proof.history?.contentDigest ?? null;
  return { catalog, digest: proof.digest, evidence };
}

async function openRecovery(input: PrivateCopy, tools: Companions) {
  const { archive, key, dest } = input;
  let m: Snapshot | undefined;
  const report = await readSnapshot(archive, key, undefined, tools, undefined, (manifest) => {
    m = manifest;
  });
  if (!m) throw new Error("Missing authenticated backup");
  const manifest = m;
  const profile = join(dest, "profile");
  await controls(dest, profile, manifest);
  const vault = Vault.attach(profile);
  if (!vault) throw new Error("Missing private binding");
  try {
    if (
      vault.recoverySnapshot !== report.snapshot ||
      vault.root !== join(dest, "vault") ||
      !isDeepStrictEqual(vault.catalog(), manifest.catalog)
    )
      throw new Error("Recovery binding differs from archive");
    const recovered = await inspect(vault, profile, tools);
    if (recovered.digest !== manifest.owners.digest)
      throw new Error("Recovered data differs from backup");
    return {
      ...recovered,
      dest,
      report,
      vault,
      async check() {
        await controls(dest, profile, manifest);
        vault.check();
      },
    };
  } catch (error) {
    vault.close();
    throw error;
  }
}

// The optional independent backup is a comparison witness, never a grant.
// Different vaults can share account documents, but cannot establish one
// another's local History, imported source consent or publishing selections.
async function compare(
  recovered: Awaited<ReturnType<typeof openRecovery>>,
  source: string | Reference,
  tools: Companions,
) {
  const { catalog, digest, evidence } = recovered;
  if (typeof source !== "string") {
    if (source.dest === recovered.dest) throw new Error("Choose an independent snapshot");
    const peer = await openRecovery(source, tools);
    try {
      if (peer.report.snapshot === recovered.report.snapshot)
        throw new Error("Choose an independent snapshot");
      const same = peer.catalog.id === catalog.id;
      if (!same && !source.account) throw new Error("Select a linked account for peer comparison");
      if (same && source.account)
        throw new Error("Unset VF_RECOVERY_ACCOUNT for same-vault comparison");
      const changes = await evidence.compare(peer.evidence, source.account);
      await peer.check();
      return {
        kind: same ? "same-vault-backup" : "peer-account",
        referenceSnapshot: peer.report.snapshot,
        ...changes,
      };
    } finally {
      peer.vault.close();
    }
  }
  await directory(source);
  assertStartAllowed(source);
  assertNoDaemons(source);
  if (await nativeAlive(nativeMgmtEndpoint(source)))
    throw new Error("Stop field-native before comparing the source");
  const current = Vault.attach(source);
  if (!current) throw new Error("Missing current binding");
  try {
    if (current.recoverySnapshot || current.catalog().id !== catalog.id)
      throw new Error("Unrelated vault");
    const live = await inspect(current, source, tools);
    const changes = await evidence.compare(live.evidence);
    current.check();
    return {
      kind: "local-profile",
      matches: isDeepStrictEqual(live.catalog, catalog) && live.digest === digest,
      ...changes,
    };
  } finally {
    current.close();
  }
}

// Never infer that a peer is current from a timestamp or from possession
// of its encrypted backup. Neither input is re-enrolled or used for sync.
export async function reviewRecovery(
  archive: string,
  key: string,
  dest: string,
  tools: Companions,
  source?: string | Reference,
) {
  const recovered = await openRecovery({ archive, key, dest }, tools);
  try {
    const comparison = source === undefined ? null : await compare(recovered, source, tools);
    await recovered.check();
    return {
      ...recovered.report,
      sourceState:
        comparison && "matches" in comparison
          ? comparison.matches
            ? "matches-local-content"
            : "diverged"
          : "not-compared",
      inventory: recovered.evidence.inventory(),
      comparison,
      private: true,
      activationAllowed: false,
      peerDeletions: "unverified",
      pending: [
        "owner-authorization",
        "peer-deletions",
        "history-source-consent",
        "publication-review",
      ],
    };
  } finally {
    recovered.vault.close();
  }
}
