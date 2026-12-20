import {
  type BrowserCacheRequest,
  BrowserCacheResult,
  STORAGE_CACHE_CLEARS,
  StorageCacheClearResult,
  type StorageCacheKind,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";

// CLEAR CACHE, ONE PRESS (DESIGN.md §8 "Settings → Storage" and "The status line", 2026-12-19): fieldd's services
// clear the four kinds they own (`storage.cache.clear`) and main clears every browser profile's cache (its preview,
// then its clear with the preview's nonce, from the same focused window); nothing VibeField still needs goes, and
// what stayed is said. Settings → Storage's press and the low drive's notice both clear through this one function. It names no path:
// each owner clears its own folders.

/** The cache's tiles, as the contract's table names them; each asks for the one kind `STORAGE_CACHE_CLEARS` gives it,
 * the browser's (null) through main's door. */
export type CacheTile = keyof typeof STORAGE_CACHE_CLEARS;
export const CACHE_TILES = Object.keys(STORAGE_CACHE_CLEARS) as readonly CacheTile[];
/** a tile fieldd clears */
type OwnedTile = {
  [T in CacheTile]: (typeof STORAGE_CACHE_CLEARS)[T] extends StorageCacheKind ? T : never;
}[CacheTile];
const owns = (tile: CacheTile): tile is OwnedTile => STORAGE_CACHE_CLEARS[tile] !== null;

export interface CacheClearOutcome {
  /** what left the drives, or null where some of it could not be counted */
  readonly freed: number | null;
  /** cleared but for what VibeField still needs (a browser open now, the pictures and folders kept on purpose) */
  readonly inUse: readonly CacheTile[];
  /** not cleared now: its drive is away, its owner is not running, or it did not answer */
  readonly notNow: readonly CacheTile[];
  /** some tile was cleared, whole or but for what stayed: a clear that cleared nothing is never said cleared */
  readonly anything: boolean;
}

type BrowserDoor = (request: BrowserCacheRequest) => Promise<BrowserCacheResult>;

async function clearBrowser(
  door: BrowserDoor | undefined,
): Promise<{ freed: number | null; state: "cleared" | "partly" | "not-now" }> {
  if (door === undefined) return { freed: null, state: "not-now" };
  try {
    const plan = BrowserCacheResult.parse(await door({ action: "preview" }));
    if (plan.state === "empty") return { freed: 0, state: "cleared" };
    if (plan.state !== "ready") return { freed: null, state: "not-now" };
    const done = BrowserCacheResult.parse(await door({ action: "clear", nonce: plan.nonce }));
    if (done.state !== "finished" || done.cleared === 0) return { freed: null, state: "not-now" };
    return {
      freed: done.after === null ? null : Math.max(0, done.before - done.after),
      state: done.cleared < done.profiles || done.open > 0 ? "partly" : "cleared",
    };
  } catch {
    return { freed: null, state: "not-now" };
  }
}

/** Clear the cache, all of it or the tiles named, and say what it freed and what stayed. */
export async function clearCache(
  client: Pick<FielddClient, "request">,
  browser: BrowserDoor | undefined,
  tiles: readonly CacheTile[] = CACHE_TILES,
): Promise<CacheClearOutcome> {
  const owned = tiles.filter(owns);
  const fieldd =
    owned.length === 0
      ? Promise.resolve(null)
      : client
          .request(
            "storage.cache.clear",
            { kinds: owned.map((tile) => STORAGE_CACHE_CLEARS[tile]) },
            { timeoutMs: 120_000 },
          )
          .then((raw) => StorageCacheClearResult.parse(raw))
          .catch(() => null);
  const [kinds, web] = await Promise.all([
    fieldd,
    tiles.some((tile) => !owns(tile)) ? clearBrowser(browser) : Promise.resolve(null),
  ]);
  let freed: number | null = 0;
  const inUse: CacheTile[] = [];
  const notNow: CacheTile[] = [];
  const add = (bytes: number | null) => {
    freed = freed === null || bytes === null ? null : freed + bytes;
  };
  // a tile not cleared now freed nothing, so it adds 0; only a cleared tile whose freeing could not be counted makes
  // the figure unknown (2026-12-19)
  if (web !== null) {
    if (web.state === "not-now") notNow.push("browser");
    else add(web.freed);
    if (web.state === "partly") inUse.push("browser");
  }
  for (const tile of owned) {
    const answer = kinds?.cleared.find((row) => row.kind === STORAGE_CACHE_CLEARS[tile]);
    if (answer === undefined || answer.state === "unavailable") {
      notNow.push(tile);
      continue;
    }
    add(answer.freed);
    if (answer.state === "partly") inUse.push(tile);
  }
  return { freed, inUse, notNow, anything: notNow.length < tiles.length };
}

const NAMES: { readonly [T in CacheTile]: string } = {
  browser: "the browser cache",
  previews: "previews",
  captured: "pages from History",
  temporary: "temporary files",
  logs: "logs and reports",
};
const IN_USE: { readonly [T in CacheTile]: string } = {
  ...NAMES,
  browser: "the graphics cache of browsers open now",
};

function list(words: readonly string[]): string {
  return words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** What a clear leaves to say beside what it freed: what VibeField still needs, which stayed, and what could not be
 * cleared now. Most of what stays is kept on purpose, not in use (2026-12-19). */
export function cacheClearWords(outcome: CacheClearOutcome): string[] {
  const said: string[] = [];
  if (outcome.inUse.length > 0)
    said.push(
      `VibeField still needs some of it, so it stayed: ${list(outcome.inUse.map((t) => IN_USE[t]))}.`,
    );
  if (outcome.notNow.length > 0)
    said.push(`Couldn't clear ${list(outcome.notNow.map((t) => NAMES[t]))} now.`);
  return said;
}
