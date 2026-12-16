import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { LAYOUT } from "@vibefield/contracts";
import { nativeAlive, nativeMgmtEndpoint } from "../boot-env";
import { windowsRecordExposed } from "../windows-record-acl";
import { authorityName, bindingName, requiredName } from "./authority";
import { readSnapshot } from "./backup";
import { RESTORED_INTO } from "./carried";
import { chunks } from "./holdings";
import { RESTORED_KEYS } from "./homes";
import { assertNoDaemons, assertStartAllowed } from "./maintenance";
import { directory, entries, fingerprint, optionalJson } from "./migration-io";
import { type Companions, registryPath, verifyOwners } from "./owners";
import { assertRootPermissions } from "./privacy";
import { parseVaultRegistry } from "./publication-limits";
import { RecoveryEvidence } from "./recovery-evidence";
import type { Snapshot } from "./snapshot";
import { Vault } from "./storage";

type PrivateCopy = { archive: string; key: string; dest: string };
type Reference = PrivateCopy & { account?: string };

/** Each copy a restore made (backup.ts), by its name and the digest of what it wrote. */
type Written = ReadonlyMap<string, string>;

async function controls(dest: string, profile: string, m: Snapshot, written: Written) {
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
  // A restored profile holds what the backup names, the controls of the
  // private restore path and the keys it made, and nothing else. A copied
  // credential, serving intent or extra grant must never be silently
  // filtered out by the publication export projection.
  // Some drives hand a name back with its accents apart.
  const at = (...parts: string[]) => ["profile", ...parts].join("/").normalize("NFC");
  const folders = new Set(RESTORED_INTO);
  const files = new Map<string, string | undefined>(
    [authorityName, bindingName, requiredName, receiptName].map((name) => [at(name), undefined]),
  );
  const keys = [...RESTORED_KEYS, LAYOUT.INDEX_MARKS_KEY_FILE].map((parts) => at(...parts));
  for (const e of m.entries) {
    if (!e.name.startsWith("profile/")) continue;
    const name = e.name.normalize("NFC");
    if (e.kind === "directory") folders.add(name);
    // The marks are signed again. The owners' digest holds what they say.
    if (e.kind === "file")
      files.set(
        name,
        name === at(...LAYOUT.INDEX_MARKS_FILE) ? undefined : (written.get(e.name) ?? e.digest),
      );
  }
  async function visit(path: string, name: string) {
    if (!folders.delete(name)) throw invalid();
    for (const base of await entries(path)) {
      const file = join(path, base);
      const entry = `${name}/${base.normalize("NFC")}`;
      const info = await lstat(file, { bigint: true });
      if (info.isDirectory()) {
        await visit(file, entry);
        continue;
      }
      if (!info.isFile() || info.nlink !== 1n) throw invalid();
      if (keys.includes(entry)) {
        if (process.platform === "win32" ? windowsRecordExposed(file) : (info.mode & 0o077n) !== 0n)
          throw invalid();
        continue;
      }
      const digest = files.get(entry);
      if (!files.delete(entry)) throw invalid();
      if (digest === undefined) continue;
      const hash = createHash("sha256");
      for await (const data of chunks({ path: file, stamp: fingerprint(info) })) hash.update(data);
      if (hash.digest("hex") !== digest) throw invalid();
    }
  }
  await visit(profile, at());
  if (folders.size || files.size) throw invalid();
  const registry = await optionalJson(profile, registryPath);
  if (registry !== undefined && parseVaultRegistry(registry).shares.length) throw invalid();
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
  return { catalog, digest: proof.digest, unchecked: proof.unchecked, evidence };
}

async function openRecovery(input: PrivateCopy, tools: Companions) {
  const { archive, key, dest } = input;
  let read: { manifest: Snapshot; written: Written } | undefined;
  const report = await readSnapshot(
    archive,
    key,
    undefined,
    tools,
    undefined,
    (manifest, written) => {
      read = { manifest, written };
    },
  );
  if (!read) throw new Error("Missing authenticated backup");
  const { manifest, written } = read;
  const profile = join(dest, "profile");
  await controls(dest, profile, manifest, written);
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
        await controls(dest, profile, manifest, written);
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
      unchecked: recovered.unchecked,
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
