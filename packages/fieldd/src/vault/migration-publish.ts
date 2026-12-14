import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  APP_PUBLISH,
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
  readAppDataDeclaration,
  readPublishManifest,
  ShareRecord,
  VIBEFIELD_APP_MANIFEST_FILE,
} from "@vibefield/contracts";
import { publishedHeaders } from "../publish-service";
import { entries, optionalJson, readSafe, sha256 } from "./migration-io";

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

// Independently reproduce the v1 digest over the bytes that callers will serve.
// Never use the publish worker here. It stages a new release unless run dry.
async function release(root: string, app: PublishedAppRecord, version: AppVersion) {
  const lines: Buffer[] = [];
  let bytes = 0,
    hasIndex = false;
  let manifest: unknown;
  async function walk(dir: string, prefix: string, depth: number) {
    if (depth > APP_PUBLISH.DEPTH) throw damaged();
    const names = await entries(dir);
    const portable = new Set<string>();
    for (const name of names) {
      const relative = prefix + name;
      const normalized = name.normalize("NFC").toLowerCase();
      if (
        portable.has(normalized) ||
        Buffer.byteLength(relative) > APP_PUBLISH.PATH_BYTES ||
        /[\p{Cc}\\:]/u.test(name) ||
        (name.startsWith(".") && name !== ".well-known")
      )
        throw damaged();
      portable.add(normalized);
      const path = join(dir, name);
      const s = await lstat(path);
      if (s.isDirectory()) {
        await walk(path, relative + "/", depth + 1);
        continue;
      }
      if (!s.isFile() || lines.length >= APP_PUBLISH.FILES || bytes + s.size > APP_PUBLISH.BYTES)
        throw damaged();
      const content = await readSafe(path, APP_PUBLISH.FILE_BYTES);
      bytes += content.length;
      lines.push(Buffer.from(`${relative}\0${content.length}\0${bytesToHex(blake3(content))}\n`));
      if (relative === "index.html") hasIndex = true;
      if (relative === VIBEFIELD_APP_MANIFEST_FILE) {
        if (content.length > 64 * 1024) throw damaged();
        try {
          manifest = JSON.parse(content.toString("utf8"));
        } catch {
          throw damaged();
        }
      }
    }
  }
  await walk(root, "", 0);
  if (
    !hasIndex ||
    lines.length !== version.files ||
    bytes !== version.bytes ||
    bytesToHex(blake3(Buffer.concat(lines.sort(Buffer.compare)))) !== version.digest
  )
    throw new Error("A retained version does not match its recorded digest or size");
  const policy = readPublishManifest(manifest);
  const declaration = readAppDataDeclaration(manifest ?? {});
  const data =
    app.kind !== "page" &&
    ((declaration.uses?.length ?? 0) > 0 || Object.keys(declaration.collections).length > 0);
  if (Boolean(version.data) !== data) throw damaged();
  if (
    app.current === version.version &&
    (!isDeepStrictEqual(policy.network ?? [], app.network) || policy.fallback !== app.fallback)
  )
    throw damaged();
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
      await release(join(releases, key), kept.app, kept.version);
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
