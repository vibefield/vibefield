import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  type AppVersion,
  ARTIFACT_INTENT_FILE,
  ARTIFACT_LIMITS,
  ArtifactId,
  LAYOUT,
  LocalArtifactIntent,
  PUBLISHED_APP_REGISTRY_FILE,
  type PublishedAppRecord,
} from "@vibefield/contracts";
import { publishedHeaders } from "../publish-service";
import { verifyLegacyRelease } from "./legacy-release";
import { entries, optionalJson, sha256 } from "./migration-io";
import { managedPublicationRecords } from "./publication-format";
import { intentWithinLimits, parseVaultRegistry } from "./publication-limits";

const damaged = () =>
  new Error(
    "Unverified publication metadata. Repair the registry, retained folders and intents before migration.",
  );

async function registry(profile: string) {
  const raw = await optionalJson(profile, [...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE]);
  // Use the same strict checks as managed startup, including duplicate
  // target and key rejection. No cutover if the daemon would refuse it.
  const apps = new Map<string, PublishedAppRecord>();
  try {
    const records = parseVaultRegistry(raw === undefined ? { v: 1, apps: [] } : raw);
    for (const app of managedPublicationRecords(records, false).apps) apps.set(app.artifactId, app);
  } catch {
    throw damaged();
  }
  return { apps, digest: sha256(JSON.stringify(raw ?? null)) };
}

/** Verify the legacy representation. An imported vault has a registry without share keys, and no
 * active intents or network grants. Indexed views use checkPublicationLinks. */
export async function verifyReleases(profile: string, releases: string) {
  const { apps, digest } = await registry(profile);
  const expected = new Map<string, { app: PublishedAppRecord; version: AppVersion }>();
  for (const app of apps.values())
    for (const version of app.versions)
      expected.set(join(app.artifactId, version.digest), { app, version });
  const versions = expected.size;
  for (const id of await entries(releases)) {
    if (!ArtifactId.safeParse(id).success) throw damaged();
    for (const name of await entries(join(releases, id))) {
      const key = join(id, name);
      const kept = expected.get(key);
      if (!kept) throw new Error("Unregistered or unfinished release requires recovery");
      await verifyLegacyRelease(join(releases, key), kept.app, kept.version);
      expected.delete(key);
    }
  }
  if (expected.size) throw new Error("Missing registered release");
  return { versions, digest };
}

/** Existing profiles must already have consistent published intents. The local
 * registry stays authoritative, including the original port and audience. */
export async function verifyLegacyIntents(profile: string) {
  const { apps } = await registry(profile);
  const raw = (await optionalJson(profile, [...LAYOUT.REGISTRIES_DIR, ARTIFACT_INTENT_FILE])) as
    | { v?: unknown; artifacts?: unknown }
    | undefined;
  if (raw === undefined && !apps.size) return null;
  if (
    raw?.v !== 2 ||
    !Array.isArray(raw.artifacts) ||
    raw.artifacts.length > ARTIFACT_LIMITS.LOCAL_OBJECTS
  )
    throw damaged();
  const seen = new Set<string>();
  for (const row of raw.artifacts) {
    if (!intentWithinLimits(row)) throw damaged();
    const parsed = LocalArtifactIntent.safeParse(row);
    if (!parsed.success) throw damaged();
    const intent = parsed.data;
    if (seen.has(intent.artifactId)) throw damaged();
    seen.add(intent.artifactId);
    if (!intent.published) {
      if (row.published !== undefined || apps.has(intent.artifactId)) throw damaged();
      continue;
    }
    const app = apps.get(intent.artifactId);
    const version = app?.versions.find((v) => v.version === app.current);
    if (
      !app ||
      !version ||
      intent.desired !== "published" ||
      intent.published.version !== app.current ||
      intent.source.kind !== "folder" ||
      intent.source.staticIndexSha256 !== undefined ||
      intent.source.path !==
        join(profile, ...LAYOUT.ARTIFACT_PUBLISHED_DIR, app.artifactId, version.digest) ||
      intent.source.spaFallback !== app.fallback ||
      !isDeepStrictEqual(intent.headers, publishedHeaders(app.network))
    )
      throw damaged();
    apps.delete(intent.artifactId);
  }
  if (apps.size) throw damaged();
  return sha256(JSON.stringify(raw));
}
