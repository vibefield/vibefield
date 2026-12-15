import { APP_PUBLISH, ARTIFACT_LIMITS, PUBLIC_SHARE } from "@vibefield/contracts";
import { expect, it } from "vitest";
import { intentWithinLimits, parseVaultRegistry } from "../src/vault/publication-limits";

function oversized(limit: number) {
  const rows = new Array(limit + 1);
  Object.defineProperty(rows, 0, {
    get() {
      throw new Error("private record was read");
    },
  });
  return rows;
}

it("refuses oversized publication lists before looking at any elements", () => {
  for (const row of [
    { apps: oversized(ARTIFACT_LIMITS.LOCAL_OBJECTS) },
    { links: oversized(ARTIFACT_LIMITS.LOCAL_OBJECTS) },
    { shares: oversized(PUBLIC_SHARE.SHARES) },
    { apps: [{ versions: oversized(APP_PUBLISH.VERSIONS_KEPT) }] },
    { apps: [{ origin: { profiles: oversized(16) } }] },
    { links: [{ origin: { profiles: oversized(16) } }] },
    { apps: [{ network: oversized(64) }] },
  ]) {
    expect(() => parseVaultRegistry({ v: 1, apps: [], ...row })).toThrow(
      /^Cannot read managed publication registry$/,
    );
  }
});

it("preserves legacy defaults, extensions, exact limits and passthrough fields", () => {
  const app = {
    origin: { profiles: Array(16).fill("a") },
    network: Array(64).fill("host"),
    versions: Array(APP_PUBLISH.VERSIONS_KEPT).fill(null),
  };
  const registry = { v: 1, apps: Array(ARTIFACT_LIMITS.LOCAL_OBJECTS).fill(app), extra: true };
  expect(parseVaultRegistry(registry)).toEqual({ ...registry, shares: [], links: [] });
  const links = Array(ARTIFACT_LIMITS.LOCAL_OBJECTS).fill({
    origin: app.origin,
    network: oversized(64),
  });
  const shares = Array(PUBLIC_SHARE.SHARES).fill(null);
  expect(parseVaultRegistry({ v: 1, apps: [], links, shares }).links).toHaveLength(links.length);
  expect(() => parseVaultRegistry({ v: 1, apps: "invalid" })).toThrow();
});

it("checks legacy intent limits without decoding headers or serve IDs", () => {
  expect(intentWithinLimits({})).toBe(true);
  for (const [key, limit] of [
    ["allow", ARTIFACT_LIMITS.ALLOW_GLOBS],
    ["headers", 32],
    ["retiringServeIds", 16],
  ] as const) {
    expect(intentWithinLimits({ [key]: Array(limit) })).toBe(true);
    expect(intentWithinLimits({ [key]: oversized(limit) })).toBe(false);
  }
});
