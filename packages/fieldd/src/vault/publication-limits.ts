import {
  APP_PUBLISH,
  ARTIFACT_LIMITS,
  PUBLIC_SHARE,
  PublishedAppsRegistry,
} from "@vibefield/contracts";

// Zod 3 records a .max() issue but still visits every element. Check lengths
// before decoding profile or restored JSON. Leave missing fields, defaults,
// extensions and type errors to the normal contracts.
function fields(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

function fits(value: unknown, limit: number) {
  return !Array.isArray(value) || value.length <= limit;
}

export function intentWithinLimits(raw: unknown) {
  const row = fields(raw);
  return (
    fits(row.allow, ARTIFACT_LIMITS.ALLOW_GLOBS) &&
    fits(row.headers, ARTIFACT_LIMITS.INTENT_HEADERS) &&
    fits(row.retiringServeIds, ARTIFACT_LIMITS.RETIRING_SERVE_IDS)
  );
}

function withinLimits(raw: unknown) {
  const { apps, links, shares } = fields(raw);
  if (
    !fits(apps, ARTIFACT_LIMITS.LOCAL_OBJECTS) ||
    !fits(links, ARTIFACT_LIMITS.LOCAL_OBJECTS) ||
    !fits(shares, PUBLIC_SHARE.SHARES)
  )
    return false;
  if (Array.isArray(apps)) {
    for (const row of apps) {
      const app = fields(row);
      if (
        !fits(fields(app.origin).profiles, ARTIFACT_LIMITS.ORIGIN_PROFILES) ||
        !fits(app.network, ARTIFACT_LIMITS.PUBLISHED_NETWORK_HOSTS) ||
        !fits(app.versions, APP_PUBLISH.VERSIONS_KEPT)
      )
        return false;
    }
  }
  if (Array.isArray(links)) {
    for (const row of links) {
      const link = fields(row);
      if (!fits(fields(link.origin).profiles, ARTIFACT_LIMITS.ORIGIN_PROFILES)) return false;
    }
  }
  return true;
}

export function parseVaultRegistry(raw: unknown): PublishedAppsRegistry {
  const read = withinLimits(raw) ? PublishedAppsRegistry.safeParse(raw) : undefined;
  if (!read?.success) throw new Error("Cannot read managed publication registry");
  return read.data;
}
