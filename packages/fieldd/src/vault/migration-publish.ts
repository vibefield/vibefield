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
  PublishedAppRecord,
  PublishedAppsRegistry,
  PublishedLinkPage,
  ShareRecord,
} from "@vibefield/contracts";
import { publishedHeaders } from "../publish-service";
import { verifyLegacyRelease } from "./legacy-release";
import { entries, optionalJson, sha256 } from "./migration-io";

const damaged = () =>
  new Error(
    "Unverified publication metadata. Repair the registry, retained folders and intents before migration.",
  );

async function registry(profile: string) {
  const raw = await optionalJson(profile, [...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE]);
  const read = PublishedAppsRegistry.safeParse(raw === undefined ? { v: 1, apps: [] } : raw);
  if (!read.success) throw damaged();
  const apps = new Map<string, PublishedAppRecord>();
  const ids = new Set<string>();
  for (const row of read.data.apps) {
    const parsed = PublishedAppRecord.safeParse(row);
    if (!parsed.success) throw damaged();
    const app = parsed.data;
    // The ordinary loader tolerates some fields it cannot parse. Migration
    // must preserve every record exactly, including old grants and provenance.
    if (!isDeepStrictEqual(app, row)) throw damaged();
    if (
      ids.has(app.artifactId) ||
      !app.versions.some((v) => v.version === app.current) ||
      app.versions.some((v) => v.staticIndexSha256 !== undefined || v.version >= app.next) ||
      new Set(app.versions.map((v) => v.version)).size !== app.versions.length ||
      new Set(app.versions.map((v) => v.digest)).size !== app.versions.length
    )
      throw damaged();
    ids.add(app.artifactId);
    apps.set(app.artifactId, app);
  }
  for (const row of read.data.links) {
    const parsed = PublishedLinkPage.safeParse(row);
    if (!parsed.success || !isDeepStrictEqual(parsed.data, row) || ids.has(parsed.data.artifactId))
      throw damaged();
    ids.add(parsed.data.artifactId);
  }
  if (
    ids.size > ARTIFACT_LIMITS.LOCAL_OBJECTS ||
    read.data.shares.some((row) => !ShareRecord.safeParse(row).success)
  )
    throw damaged();
  return { apps, digest: sha256(JSON.stringify(raw ?? null)) };
}

/** Verify the legacy representation. Restored data has a private registry, no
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
