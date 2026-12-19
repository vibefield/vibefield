import { lstatSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import {
  BROWSER_DESK_PROFILE_REF,
  BROWSER_PROFILE_ID_PATTERN,
  type BrowserProfilesListResult,
  LAYOUT,
} from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { browserSurfaceProfileName } from "./browser-security";

// BP-S7 (2026-11-27) — THE SWEEP: a deleted browser profile's FOLDER is deleted at main's next start, before any mint.
// The delete door (browser-profiles.ts `deleteBrowserProfile`) takes the profile off the list, clears its data at once
// and ends its pages; its folder waits for the next start, when no session of this process has opened it. This is the
// one place main deletes a person's browser data, so it deletes ONE kind of thing and refuses everything else: the
// digest-named folder of a REMOVED ref, directly under the user's own profiles' root.
//  1. It reads the list's `removed` (a list it can't read sweeps nothing).
//  2. It computes each removed ref's folder name with the shell's own digest (`browserSurfaceProfileName`, as Clear
//     names it, packaged or not: BP-D6, a shell never touches the other kind's folder). A name that is no digest's (40
//     of [0-9a-f]) is refused before any path is made of it, and so is the name of the desk's folder or a listed
//     profile's (a digest cannot collide; the refusal holds if one ever did).
//  3. It joins the name under `<user root>/browser/profiles` (LAYOUT.BROWSER_PROFILES_DIR), the root it derives itself.
//  4. It resolves both with realpath, and refuses unless the root is the user's own browser folder (no link out of the
//     user's root on the way) and the folder is a real folder (never a link, followed or not) standing directly under it.
//  5. Only then it deletes that one folder; whatever links lie inside it are deleted as links, never followed.
// A folder already gone is fine (said as gone, counted, and named nowhere: removals only grow, and the next start finds
// it gone again). The log names the id and the outcome, never a label (it reads none) or a path.
// BP mend (2026-11-27): a removed entry that is no id (`not-an-id`: a list handed past its parse) is said by its length
// alone. It is no id, so it may be any text, a path or a label, and the line never echoes it.
// BP mend 3 (2026-11-28): a removed id whose folder this start deleted or found gone, and whose folder by the other kind
// of shell's name (BP-D6) does not stand either, is FORGETTABLE: main takes it off `removed` (the store's `forget`), so
// deletions never run out. The sweep itself deletes nothing more: it only reads (lstat) whether the other kind's folder
// stands, under the same held root, and a refused or failed folder keeps its id removed for the next start.

/** What became of one removed profile's folder at this start. */
export type BrowserProfileSweepOutcome = "deleted" | "gone" | "refused" | "failed";

/** Why a removed profile's folder was refused, by name (the log's `why`; never a path):
 *  · `not-an-id` — the ref is no named profile's id (the desk's never is one);
 *  · `not-a-digest` — the folder's name, as computed, is no digest's: no path is made of it;
 *  · `kept` — the name is the desk's folder's or a listed profile's;
 *  · `root-moved` — the profiles' root is not the user's own browser folder (a link out of it on the way);
 *  · `link` — what stands by the folder's name is a link;
 *  · `not-a-folder` — what stands by the folder's name is no folder;
 *  · `outside-root` — the folder resolves anywhere but directly under the root. */
export type BrowserProfileSweepRefusal =
  | "not-an-id"
  | "not-a-digest"
  | "kept"
  | "root-moved"
  | "link"
  | "not-a-folder"
  | "outside-root";

export interface BrowserProfileSwept {
  readonly id: string;
  readonly outcome: BrowserProfileSweepOutcome;
  readonly why?: BrowserProfileSweepRefusal;
}

export interface BrowserProfilesSweep {
  readonly removed: number;
  readonly deleted: number;
  readonly gone: number;
  readonly refused: number;
  readonly failed: number;
  /** each removed id, in the list's order, and what became of its folder */
  readonly outcomes: readonly BrowserProfileSwept[];
  /** BP mend 3: the removed ids no folder of stands now, by either kind of shell's name: the list may forget them */
  readonly forgettable: readonly string[];
}

export interface BrowserProfilesSweepOptions {
  /** the list as main read it at this start (`BrowserProfilesStore.read`): a list it can't read sweeps nothing */
  readonly list: BrowserProfilesListResult;
  /** the attached user's root: the one profiles' root swept is its `browser/profiles`, and nothing else */
  readonly userRoot: string;
  /** this shell is packaged (BP-D6): its folders carry the packaged name, and only its own kind is swept */
  readonly packaged: boolean;
  readonly logger?: Pick<Logger, "info" | "warn">;
  /** a ref's folder name; absent, the shell's own digest (`browserSurfaceProfileName`). A test's seam. */
  readonly folderName?: (ref: string, packaged: boolean) => string;
}

/** A folder name the shell's digest makes: the first 40 hex of a sha256 (`browserSurfaceProfileName`). One path segment,
 * with no dot and no separator, so it can name nothing but a child of the root it is joined under. */
const DIGEST_NAME = /^[0-9a-f]{40}$/u;

const shellDigest = (ref: string, packaged: boolean): string =>
  browserSurfaceProfileName({ profile: { mode: "persistent", ref } }, packaged);

const errnoOf = (error: unknown): string | undefined => {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === "string" ? code : undefined;
};

/** The profiles' root as the file system names it: real, and the user's own browser folder's (`real`); not made yet
 * (`gone`: no folder of it can stand either); reached through a link out of the user's root (`moved`); or unread. */
type SweptRoot =
  | { readonly is: "real"; readonly path: string }
  | { readonly is: "gone" }
  | { readonly is: "moved" }
  | { readonly is: "unread"; readonly code: string | undefined };

function rootOf(userRoot: string, root: string): SweptRoot {
  let real: string;
  try {
    real = realpathSync.native(root);
  } catch (error) {
    return errnoOf(error) === "ENOENT" ? { is: "gone" } : { is: "unread", code: errnoOf(error) };
  }
  let own: string;
  try {
    own = join(realpathSync.native(userRoot), ...LAYOUT.BROWSER_PROFILES_DIR);
  } catch (error) {
    return { is: "unread", code: errnoOf(error) };
  }
  return real === own ? { is: "real", path: real } : { is: "moved" };
}

/** One profile's folder held as the sweep holds one (2026-12-19, Clear cache's resting profiles): the profiles' root is
 * `<user root>/browser/profiles` reached through no link out of the user's root, and the folder is a real folder (never
 * a link) standing directly under it. Its real path, or null where any of that fails or it is not there. */
export function heldProfileFolder(profilesRoot: string, folder: string): string | null {
  const root = resolve(profilesRoot);
  const userRoot = resolve(root, ...LAYOUT.BROWSER_PROFILES_DIR.map(() => ".."));
  if (join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR) !== root || dirname(resolve(folder)) !== root)
    return null;
  const held = rootOf(userRoot, root);
  if (held.is !== "real") return null;
  try {
    const stands = lstatSync(folder);
    if (stands.isSymbolicLink() || !stands.isDirectory()) return null;
    const target = realpathSync.native(folder);
    return dirname(target) === held.path && basename(target) === basename(folder) ? target : null;
  } catch {
    return null;
  }
}

/** The sweep, at a start, for one user: each REMOVED profile's folder deleted from under the user's profiles' root alone.
 * Synchronous: it runs to its end before the user's support and custody exist, so before any mint and any session. */
export function sweepRemovedBrowserProfiles(
  options: BrowserProfilesSweepOptions,
): BrowserProfilesSweep {
  const logger = options.logger;
  if (options.list.status !== "listed") {
    logger?.warn(
      "desktop.live_surfaces.browser_profiles_sweep_skipped",
      "the browser profiles' list can't be read: no deleted profile's folder was removed at this start",
      { problem: options.list.problem },
    );
    return {
      removed: 0,
      deleted: 0,
      gone: 0,
      refused: 0,
      failed: 0,
      outcomes: [],
      forgettable: [],
    };
  }
  const list = options.list.list;
  const nameOf = options.folderName ?? shellDigest;
  const userRoot = resolve(options.userRoot);
  const root = join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR);
  // the folders never swept, by every name either kind of shell gives them: the desk's and each listed profile's
  const kept = new Set<string>();
  for (const ref of [BROWSER_DESK_PROFILE_REF, ...list.profiles.map((profile) => profile.id)]) {
    kept.add(nameOf(ref, false));
    kept.add(nameOf(ref, true));
  }
  // the root as the file system names it, held to the user's own browser folder; read once, before any folder
  const held = rootOf(userRoot, root);

  const outcomes: BrowserProfileSwept[] = [];
  const say = (one: BrowserProfileSwept, code?: string): void => {
    outcomes.push(one);
    if (one.outcome === "gone") return;
    const attrs = {
      // an entry that is no id is never echoed (BP mend): its length alone
      ...(one.why === "not-an-id" ? { length: one.id.length } : { id: one.id }),
      outcome: one.outcome,
      ...(one.why === undefined ? {} : { why: one.why }),
      ...(code === undefined ? {} : { code }),
    };
    if (one.outcome === "deleted") {
      logger?.info(
        "desktop.live_surfaces.browser_profile_swept",
        "a deleted browser profile's folder was removed at this start",
        attrs,
      );
      return;
    }
    logger?.warn(
      "desktop.live_surfaces.browser_profile_swept",
      one.outcome === "refused"
        ? "a deleted browser profile's folder was not removed: it is not where its profile's folder is kept"
        : "a deleted browser profile's folder could not be removed: the next start tries again",
      attrs,
    );
  };

  for (const ref of list.removed) {
    // 1. a removed ref is a named profile's id: never the desk's, never anything else
    if (ref === BROWSER_DESK_PROFILE_REF || !BROWSER_PROFILE_ID_PATTERN.test(ref)) {
      say({ id: ref, outcome: "refused", why: "not-an-id" });
      continue;
    }
    // 2. its folder's name, by the shell's own digest: a digest's name, and no kept folder's
    const name = nameOf(ref, options.packaged);
    if (!DIGEST_NAME.test(name)) {
      say({ id: ref, outcome: "refused", why: "not-a-digest" });
      continue;
    }
    if (kept.has(name)) {
      say({ id: ref, outcome: "refused", why: "kept" });
      continue;
    }
    // 3. joined under the user's profiles' root, and held there
    const folder = join(root, name);
    if (dirname(folder) !== root || basename(folder) !== name) {
      say({ id: ref, outcome: "refused", why: "outside-root" });
      continue;
    }
    // 4. resolved: the root the user's own, the folder a real folder directly under it
    if (held.is === "gone") {
      say({ id: ref, outcome: "gone" });
      continue;
    }
    if (held.is === "moved") {
      say({ id: ref, outcome: "refused", why: "root-moved" });
      continue;
    }
    if (held.is === "unread") {
      say({ id: ref, outcome: "failed" }, held.code);
      continue;
    }
    let target: string;
    try {
      const stands = lstatSync(folder);
      if (stands.isSymbolicLink()) {
        say({ id: ref, outcome: "refused", why: "link" });
        continue;
      }
      if (!stands.isDirectory()) {
        say({ id: ref, outcome: "refused", why: "not-a-folder" });
        continue;
      }
      target = realpathSync.native(folder);
    } catch (error) {
      if (errnoOf(error) === "ENOENT") say({ id: ref, outcome: "gone" });
      else say({ id: ref, outcome: "failed" }, errnoOf(error));
      continue;
    }
    if (dirname(target) !== held.path || basename(target) !== name) {
      say({ id: ref, outcome: "refused", why: "outside-root" });
      continue;
    }
    // 5. only then, that one folder (a link inside it is removed as a link, never followed)
    try {
      rmSync(target, { recursive: true });
      say({ id: ref, outcome: "deleted" });
    } catch (error) {
      if (errnoOf(error) === "ENOENT") say({ id: ref, outcome: "gone" });
      else say({ id: ref, outcome: "failed" }, errnoOf(error));
    }
  }

  const count = (outcome: BrowserProfileSweepOutcome): number =>
    outcomes.filter((one) => one.outcome === outcome).length;
  // BP mend 3: what stands of each swept id by the other kind's name, read under the held root (nothing deleted here)
  const otherStands = (ref: string): boolean => {
    if (held.is === "gone") return false;
    if (held.is !== "real") return true;
    const name = nameOf(ref, !options.packaged);
    if (!DIGEST_NAME.test(name)) return true;
    try {
      lstatSync(join(held.path, name));
      return true;
    } catch (error) {
      return errnoOf(error) !== "ENOENT";
    }
  };
  const forgettable = outcomes
    .filter((one) => (one.outcome === "deleted" || one.outcome === "gone") && !otherStands(one.id))
    .map((one) => one.id);
  const sweep: BrowserProfilesSweep = {
    removed: list.removed.length,
    deleted: count("deleted"),
    gone: count("gone"),
    refused: count("refused"),
    failed: count("failed"),
    outcomes,
    forgettable,
  };
  if (sweep.removed > 0) {
    logger?.info(
      "desktop.live_surfaces.browser_profiles_swept",
      "the deleted browser profiles' folders were swept at this start",
      {
        removed: sweep.removed,
        deleted: sweep.deleted,
        gone: sweep.gone,
        refused: sweep.refused,
        failed: sweep.failed,
      },
    );
  }
  return sweep;
}
