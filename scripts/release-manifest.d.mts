// Types for release-manifest.mjs (WP12 L3a): the tests import it from TypeScript.
export type Plane = "shell" | "fieldd" | "field-native";
export type PlaneHashes = Record<
  Plane,
  { digest: string; files: number; members?: string[]; vault?: number }
>;
export declare const PLANES: readonly Plane[];
export declare class ReleaseManifestError extends Error {}
export declare function planeOf(resourcesRelative: string | null): Plane;
export declare function resourcesDirOf(app: string): string;
/** TD-4: `log` hears how each field-native member was read (`bin/<name>: by its cdhash`, or by its bytes and why).
 * `requireCdhash` (strict mode, a signed macOS release): a member read by its bytes, or an empty field-native plane,
 * throws a ReleaseManifestError naming each member and why. */
export declare function hashPlanes(
  app: string,
  log?: (line: string) => void,
  options?: { requireCdhash?: boolean },
): PlaneHashes;
export declare function mergeManifest(input: {
  version: string;
  tag: string;
  channel: string;
  commit: string;
  builds: Record<string, PlaneHashes>;
  previous: { tag: string; builds?: Record<string, Partial<PlaneHashes>> } | null;
  /** AU-6 — the release's notes (release-notes.mjs's output); their `since.tag` must be `previous`'s tag */
  notes?: unknown;
}): {
  schemaVersion: 1;
  version: string;
  tag: string;
  channel: string;
  commit: string;
  builds: Record<string, PlaneHashes>;
  touched: Plane[];
  previous: string | null;
  notes?: unknown;
};
