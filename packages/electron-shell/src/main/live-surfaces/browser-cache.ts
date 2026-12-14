import { randomUUID } from "node:crypto";
import type { BrowserCacheRequest, BrowserCacheResult } from "@vibefield/contracts";

// Only retain the cache methods. There is deliberately no site storage,
// authentication, cookie, filesystem deletion or navigation port.
export interface HttpCache {
  getCacheSize(): Promise<number>;
  clearCache(): Promise<void>;
}

type Plan = { sender: number; nonce: string; expires: number; sessions: HttpCache[] };
async function size(sessions: HttpCache[]): Promise<number> {
  let bytes = 0;
  for (const session of sessions) {
    const count = await session.getCacheSize();
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(bytes + count))
      throw new Error("Unknown cache size");
    bytes += count;
  }
  return bytes;
}

/** Lives for exactly one attached user's live-surface support. Observe
 * existing persistent sessions only. Never open a dormant browser profile
 * just to check its cache. The user's own list limits eligible sessions. */
export class BrowserCache {
  readonly #opened = new Map<string, HttpCache>();
  #pending: Plan | undefined;
  #busy = false;
  #disposed = false;
  constructor(
    private readonly knownPaths: () => readonly string[] | null,
    private readonly now: () => number = () => performance.now(),
  ) {}

  opened(profilePath: string, session: HttpCache) {
    if (!this.#disposed) this.#opened.set(profilePath, session);
  }
  dispose() {
    this.#disposed = true;
    this.#pending = undefined;
    this.#opened.clear();
  }
  #sessions() {
    if (this.#disposed) return null;
    const known = this.knownPaths();
    if (!known) return null;
    const available = new Set<HttpCache>();
    for (const path of known) {
      const entry = this.#opened.get(path);
      if (entry) available.add(entry);
    }
    return [...available];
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
        const sessions = this.#sessions();
        if (!sessions) return { state: "unavailable" };
        const bytes = await size(sessions);
        if (!this.#matches(sessions, current)) return { state: "stale" };
        if (!bytes) return { state: "empty" };
        const nonce = randomUUID();
        this.#pending = { sender, nonce, expires: this.now() + 120_000, sessions };
        return { state: "ready", nonce, profiles: sessions.length, bytes };
      }
      const plan = this.#pending;
      if (!plan || sender !== plan.sender || plan.nonce !== request.nonce)
        return { state: "stale" };
      this.#pending = undefined;
      if (request.action === "cancel") return { state: "cancelled" };
      if (this.now() >= plan.expires || !this.#matches(plan.sessions, current))
        return { state: "stale" };
      const before = await size(plan.sessions);
      if (this.now() >= plan.expires || !this.#matches(plan.sessions, current))
        return { state: "stale" };
      let cleared = 0;
      for (const cache of plan.sessions) {
        if (!this.#matches(plan.sessions, current)) break;
        try {
          await cache.clearCache();
          cleared++;
        } catch {
          // A later profile may still succeed. Report the actual count.
        }
      }
      const after = this.#matches(plan.sessions, current)
        ? await size(plan.sessions).catch(() => null)
        : null;
      return { state: "finished", profiles: plan.sessions.length, cleared, before, after };
    } catch {
      return { state: "unavailable" };
    } finally {
      this.#busy = false;
    }
  }

  #matches(sessions: HttpCache[], current: () => boolean) {
    if (!current()) return false;
    const next = this.#sessions();
    return (
      next !== null && sessions.length === next.length && sessions.every((s, i) => s === next[i])
    );
  }
}
