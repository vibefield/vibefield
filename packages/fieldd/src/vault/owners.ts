import { isAbsolute, join } from "node:path";
import {
  AppVersion,
  LAYOUT,
  PUBLISHED_APP_REGISTRY_FILE,
  PublishedAppRecord,
  PublishedAppSession,
  PublishedLinkPage,
} from "@vibefield/contracts";
import { setMilleNativePath } from "../workspace/host/native-path";
import { openPublicationDrive } from "../workspace/host/publication-objects";
import { LOCAL_KINDS } from "./homes";
import { marksDigest } from "./marks";
import { type AppSnapshotObserver, verifyAppData } from "./migration-app-data";
import { inspect } from "./migration-history";
import { directory, entries, exists, optionalJson, readSafe, sha256 } from "./migration-io";
import { verifyReleases } from "./migration-publish";
import { moveEvidence } from "./move-evidence";
import { readMove } from "./move-journal";
import { checkPublicationLinks } from "./publication-audit";
import { parseVaultRegistry } from "./publication-limits";
import { bindingIdentity, destinationIdentity, review } from "./review";
import type { Vault } from "./storage";
import { verifyBoards } from "./verify-boards";
import { verifyFlows } from "./verify-flows";
import { verifyPictures } from "./verify-pictures";
import { verifyPlugins } from "./verify-plugins";
import { verifySparks } from "./verify-sparks";

export type Catalog = ReturnType<Vault["catalog"]>;
export type Companions = { mille?: string; rosettad?: string };
export type HistoryProof = { digest: string; contentDigest: string };
export const registryPath = [...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE];
/** The source retains its enrollment. Only the copied receipts can be rebound. */
async function history(
  profile: string,
  data: string,
  bin?: string,
  source?: HistoryProof,
  observe?: RecoveryObserver,
) {
  const enrollment = join(profile, ...LAYOUT.INDEX_ENROLLMENT_FILE);
  const enrolled = await exists(enrollment);
  const contents = await entries(data);
  if (!contents.length && !enrolled && !source) return null;
  if (!bin || !isAbsolute(bin))
    throw new Error("History verification requires the compatible rosettad executable");
  const result = await inspect(bin, data, enrolled ? enrollment : undefined, source?.digest);
  if (
    contents.some((name) => name !== "rosetta.db.lock" && !result.entries.includes(name)) ||
    (source && result.contentDigest !== source.contentDigest)
  )
    throw new Error("Incomplete or inconsistent History snapshot");
  observe?.stores(result.stores);
  return { digest: String(result.digest), contentDigest: String(result.contentDigest) };
}

// Explicit allow-list. The publication registry also contains share keys.
// Artifact intents, network grants, profile authentication and daemon state
// are never inputs to the transfer.
export async function privateRegistry(profile: string) {
  const raw = await optionalJson(profile, registryPath);
  if (raw === undefined) return undefined;
  const { apps, links } = parseVaultRegistry(raw);
  function details(row: PublishedAppRecord | PublishedLinkPage) {
    return {
      origin: { by: row.origin.by, profiles: row.origin.profiles },
      ...(row.session ? { session: PublishedAppSession.strip().parse(row.session) } : {}),
    };
  }
  const records = apps.map((row) => {
    const app = PublishedAppRecord.strip().parse(row);
    return {
      ...app,
      ...details(app),
      versions: app.versions.map((v) => ({
        ...AppVersion.strip().parse(v),
        ...(v.staticIndexSha256 ? { indexedManifest: v["indexedManifest"] ?? null } : {}),
      })),
    };
  });
  const pages = links.map((row) => {
    const page = PublishedLinkPage.strip().parse(row);
    return { ...page, ...details(page) };
  });
  return Buffer.from(JSON.stringify({ v: 1, apps: records, links: pages, shares: [] }));
}

/** Ephemeral facts for offline recovery only. Never include these in the
 * archive or trust them until the complete owner verification succeeds. */
export type RecoveryObserver = {
  application: (subject: string, data: string) => AppSnapshotObserver;
  publication: (registry: Buffer | undefined) => void;
  mark: (digest: string, tomb: boolean) => void;
  stores: (rows: unknown[]) => void;
  enrollment: (digest: string | null) => void;
};

export async function verifyOwners(
  profile: string,
  root: string,
  catalog: Catalog,
  tools: Companions,
  prior?: HistoryProof | null,
  observe?: RecoveryObserver,
) {
  const reports = [];
  let proof: HistoryProof | null = null;
  if (LOCAL_KINDS.some((kind) => catalog.datasets.filter((d) => d.kind === kind).length !== 1))
    throw new Error("Incomplete owner catalog");
  for (const d of catalog.datasets) {
    if (d.format !== 1) throw new Error("Unsupported dataset revision");
    const data = join(root, "datasets", d.id, "data");
    switch (d.kind) {
      case "history": {
        proof = await history(profile, data, tools.rosettad, prior ?? undefined, observe);
        reports.push({ id: d.id, kind: d.kind, content: proof?.contentDigest ?? null });
        break;
      }
      case "app-data":
        reports.push({
          id: d.id,
          kind: d.kind,
          ...(await verifyAppData(data, undefined, observe?.application(d.subject, data))),
        });
        break;
      case "publications": {
        const releases = join(data, "releases");
        const expected = catalog.indexed ? ["mille", "placements", "releases"] : ["releases"];
        if (JSON.stringify(await entries(data)) !== JSON.stringify(expected))
          throw new Error("Unrecognized or missing publication storage");
        for (const dir of expected) await directory(join(data, dir));
        const registry = await privateRegistry(profile);
        observe?.publication(registry);
        let versions = 0;
        if (catalog.indexed) {
          if (!tools.mille || !isAbsolute(tools.mille))
            throw new Error("An indexed vault requires the verified Mille addon");
          setMilleNativePath(tools.mille);
          const drive = await openPublicationDrive(
            join(data, "mille"),
            `vf-publish-${d.id}`,
            "existing",
          );
          try {
            const audit = await checkPublicationLinks(profile, releases, drive);
            if (audit.unregistered.length) throw new Error("Unregistered releases require review");
            versions = audit.registered;
          } finally {
            await drive.dispose();
          }
        } else {
          versions = (await verifyReleases(profile, releases)).versions;
        }
        reports.push({ id: d.id, kind: d.kind, versions, registry: sha256(registry ?? "") });
        break;
      }
      case "boards":
        reports.push({
          id: d.id,
          kind: d.kind,
          ...(await verifyBoards(data)),
          pictures: await verifyPictures(join(data, "pictures")),
        });
        break;
      case "sparks":
        reports.push({ id: d.id, kind: d.kind, ...(await verifySparks(profile, data)) });
        break;
      case "flows":
        reports.push({ id: d.id, kind: d.kind, ...(await verifyFlows(profile, data)) });
        break;
      case "plugins":
        reports.push({ id: d.id, kind: d.kind, ...(await verifyPlugins(data)) });
        break;
      default:
        throw new Error("This version cannot verify every owner in the vault");
    }
  }
  const enrollment = join(profile, ...LAYOUT.INDEX_ENROLLMENT_FILE);
  const enrollmentDigest = (await exists(enrollment))
    ? sha256(await readSafe(enrollment, 16 * 1024 * 1024))
    : null;
  observe?.enrollment(enrollmentDigest);
  const evidence = [enrollmentDigest, await marksDigest(profile, observe?.mark)];
  return { digest: sha256(JSON.stringify([reports, evidence])), history: proof };
}

async function reviewMove(
  vault: Vault,
  profile: string,
  to: string,
  tools: Companions,
  expected?: string,
) {
  const catalog = vault.catalog();
  const before = await verifyOwners(profile, vault.root, catalog, tools);
  const original = await moveEvidence(vault.root);
  const dest = await destinationIdentity(to);
  const plan = await vault.planMove(to);
  const confirmation = review(
    "move",
    [
      profile,
      bindingIdentity(vault),
      before.digest,
      original.digest,
      dest,
      // The live writer file includes a PID that differs on each run.
      plan.sameVolume,
      plan.enoughSpace,
    ],
    expected,
  );
  return { report: { ...plan, confirmation }, before, original, catalog, dest };
}

export async function planVerifiedMove(
  vault: Vault,
  profile: string,
  to: string,
  tools: Companions,
) {
  return (await reviewMove(vault, profile, to, tools)).report;
}

export async function moveVerified(
  vault: Vault,
  profile: string,
  to: string,
  tools: Companions,
  expected?: string,
) {
  const { before, original, catalog, dest } = await reviewMove(vault, profile, to, tools, expected);
  return vault.moveOffline(to, async (next) => {
    if ((await moveEvidence(next)).payloadDigest !== original.payloadDigest)
      throw new Error("Staged tree differs from source");
    const after = await verifyOwners(profile, next, catalog, tools, before.history);
    const current = await verifyOwners(profile, vault.root, catalog, tools);
    if (
      JSON.stringify(dest) !== JSON.stringify(await destinationIdentity(to)) ||
      after.digest !== before.digest ||
      current.digest !== before.digest ||
      (await moveEvidence(vault.root)).digest !== original.digest
    )
      throw new Error("Owner verification failed before relocation");
    return { original, replacement: await moveEvidence(next), ownerDigest: before.digest };
  });
}

export async function recoverMove(
  profile: string,
  vault: Vault,
  operation: string,
  action: "resume" | "cancel",
  tools: Companions = {},
) {
  const receipt = await readMove(profile, operation);
  const { source, destination } = receipt.record;
  const catalog = vault.catalog();
  const owners = async () => {
    const before = await verifyOwners(profile, source, catalog, tools);
    const after = await verifyOwners(profile, destination, catalog, tools);
    if (before.digest !== after.digest)
      throw new Error("Owner verification failed during move recovery");
    return before.digest;
  };
  await vault.moveOffline(
    destination,
    undefined,
    action === "cancel" ? { action, receipt } : { action, receipt, owners },
  );
  return action === "cancel"
    ? { operation, cancelled: true, untouched: destination }
    : { operation, moved: true, previousRetained: source };
}
