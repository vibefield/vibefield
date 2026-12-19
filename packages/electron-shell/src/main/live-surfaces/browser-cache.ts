import { randomUUID } from "node:crypto";
import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { BrowserCacheRequest, BrowserCacheResult } from "@vibefield/contracts";
import { heldProfileFolder } from "./browser-profiles-sweep";

// Settings → Storage's browser cache (DESIGN.md §8 "Settings → Storage", 2026-12-19): one clear for every browser
// profile of the attached user. A profile a session was made for in this process (`ProfileSessions`: a pane's window,
// or Clear browsing data, whoever was attached then) is cleared through that session (its HTTP and code caches; its
// graphics cache is in use and stays). A profile no session of this process was made for has its cache folders
// removed, once the folder is held as the sweep holds one: Chromium's HTTP, code and graphics caches, never its
// cookies, sign-ins or site data. There is deliberately no site storage, authentication, cookie or navigation port,
// and no path is taken from a renderer.

/** The cache methods of an open session, and nothing else of it. */
export interface HttpCache {
  getCacheSize(): Promise<number>;
  clearCache(): Promise<void>;
  clearCodeCaches(options: { urls?: string[] }): Promise<void>;
}

/** A profile's cache folders while no session holds it: measured and removed by main, by the profile's own path. */
export interface RestingCaches {
  size(profilePath: string): Promise<number>;
  remove(profilePath: string): Promise<void>;
}

/** Chromium's caches in a profile's folder: what it makes again as it browses. */
export const PROFILE_CACHE_FOLDERS = ["Cache", "Code Cache", "GPUCache"] as const;

async function treeBytes(path: string): Promise<number> {
  const stat = await lstat(path).catch(() => null);
  if (stat === null || stat.isSymbolicLink()) return 0;
  if (!stat.isDirectory()) return stat.size;
  let bytes = 0;
  for (const name of await readdir(path)) bytes += await treeBytes(join(path, name));
  return bytes;
}

/** The production port: the folders on disk, under the profile path main itself resolved, each profile's folder held
 * first as the sweep holds one (`heldProfileFolder`): directly under the user's own profiles' root, no link on the way.
 * A folder that is not held measures nothing and is never removed (its removal is refused, so it is not counted). */
export function restingCachesUnder(profilesRoot: string): RestingCaches {
  return {
    async size(profilePath) {
      const held = heldProfileFolder(profilesRoot, profilePath);
      if (held === null) return 0;
      let bytes = 0;
      for (const folder of PROFILE_CACHE_FOLDERS) bytes += await treeBytes(join(held, folder));
      return bytes;
    },
    async remove(profilePath) {
      const held = heldProfileFolder(profilesRoot, profilePath);
      if (held === null) throw new Error("not a profile folder of this user");
      for (const folder of PROFILE_CACHE_FOLDERS)
        await rm(join(held, folder), { recursive: true, force: true });
    },
  };
}

/** Every persistent profile a session was made for in this process, by its path, with that session. Electron keeps a
 * session `session.fromPath` made for the life of the process, whoever is attached, so a profile here is never
 * resting: its cache is cleared through the session. Fed by every place that makes one (a pane's window, Clear
 * browsing data), and outliving a switch of person. */
export class ProfileSessions {
  readonly #made = new Map<string, HttpCache>();
  made(profilePath: string, session: HttpCache): void {
    this.#made.set(profilePath, session);
  }
  get(profilePath: string): HttpCache | undefined {
    return this.#made.get(profilePath);
  }
}

/** This process's one record. */
export const PROFILE_SESSIONS = new ProfileSessions();

type Profiles = { open: HttpCache[]; resting: string[] };
type Plan = { sender: number; nonce: string; expires: number } & Profiles;

function counted(total: number, count: number): number {
  if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(total + count))
    throw new Error("Unknown cache size");
  return total + count;
}

/** Lives for exactly one attached user's live-surface support. The user's own list of browser profiles limits what
 * is cleared; a profile is never opened just to measure or clear its cache. */
export class BrowserCache {
  #pending: Plan | undefined;
  #busy = false;
  #disposed = false;
  constructor(
    private readonly knownPaths: () => readonly string[] | null,
    private readonly resting: RestingCaches,
    private readonly sessions: ProfileSessions = PROFILE_SESSIONS,
    private readonly now: () => number = () => performance.now(),
  ) {}

  dispose() {
    this.#disposed = true;
    this.#pending = undefined;
  }
  #profiles(): Profiles | null {
    if (this.#disposed) return null;
    const known = this.knownPaths();
    if (!known) return null;
    const open = new Set<HttpCache>();
    const resting = new Set<string>();
    for (const path of known) {
      const entry = this.sessions.get(path);
      if (entry) open.add(entry);
      else resting.add(path);
    }
    return { open: [...open], resting: [...resting] };
  }
  async #size({ open, resting }: Profiles): Promise<number> {
    let bytes = 0;
    for (const session of open) bytes = counted(bytes, await session.getCacheSize());
    for (const path of resting) bytes = counted(bytes, await this.resting.size(path));
    return bytes;
  }

  async request(
    sender: number,
    request: BrowserCacheRequest,
    current: () => boolean,
  ): Promise<BrowserCacheResult> {
    if (this.#busy) return { state: "busy" };
    this.#busy = true;
    try {
      if (this.#disposed || !current()) return { state: "stale" };
      if (request.action === "preview") {
        this.#pending = undefined;
        const profiles = this.#profiles();
        if (!profiles) return { state: "unavailable" };
        const bytes = await this.#size(profiles);
        if (!this.#matches(profiles, current)) return { state: "stale" };
        if (!bytes) return { state: "empty" };
        const nonce = randomUUID();
        this.#pending = { sender, nonce, expires: this.now() + 120_000, ...profiles };
        const count = profiles.open.length + profiles.resting.length;
        return { state: "ready", nonce, profiles: count, bytes };
      }
      const plan = this.#pending;
      if (!plan || sender !== plan.sender || plan.nonce !== request.nonce)
        return { state: "stale" };
      this.#pending = undefined;
      if (request.action === "cancel") return { state: "cancelled" };
      if (this.now() >= plan.expires || !this.#matches(plan, current)) return { state: "stale" };
      const before = await this.#size(plan);
      if (this.now() >= plan.expires || !this.#matches(plan, current)) return { state: "stale" };
      let cleared = 0;
      for (const cache of plan.open) {
        if (!this.#matches(plan, current)) break;
        try {
          await cache.clearCache();
          await cache.clearCodeCaches({});
          cleared++;
        } catch {
          // A later profile may still succeed. Report the actual count.
        }
      }
      for (const path of plan.resting) {
        // A session opened since the preview holds these folders now: they stay, and the plan no longer matches.
        if (!this.#matches(plan, current)) break;
        try {
          await this.resting.remove(path);
          cleared++;
        } catch {
          // As above.
        }
      }
      const after = this.#matches(plan, current) ? await this.#size(plan).catch(() => null) : null;
      return {
        state: "finished",
        profiles: plan.open.length + plan.resting.length,
        cleared,
        open: plan.open.length,
        before,
        after,
      };
    } catch {
      return { state: "unavailable" };
    } finally {
      this.#busy = false;
    }
  }

  #matches(plan: Profiles, current: () => boolean) {
    if (!current()) return false;
    const next = this.#profiles();
    return (
      next !== null &&
      plan.open.length === next.open.length &&
      plan.open.every((session, i) => session === next.open[i]) &&
      plan.resting.length === next.resting.length &&
      plan.resting.every((path, i) => path === next.resting[i])
    );
  }
}
