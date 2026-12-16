// THE POPUP'S NOTE ACROSS THE WINDOW COMING BACK FRESH (MK-E6; MK-UC's UC-C; DESIGN.md §8
// "Updates", "The window coming back fresh"). An install or an update of a pack with objects can
// bring the window back fresh: the window saves its board and its renderer is replaced
// (`plugin-host/replace-renderer.ts`). So as the act is sent, the popup keeps a note in the
// window's own session, which outlives the renderer as the board the window reopens does
// (`doc-manager.ts`, `vf-window-doc`): the pack's page it stood on, or none for the mats. The frame
// reads it once as it first mounts, within a minute of its writing, and opens the popup on it; the
// popup folding lets it go. One note serves an install and an update. Storage can throw or be
// absent (a private window, a browser harness): then there is no note, and the window comes back
// with the popup folded — honest, only plainer. Nothing here names a power, a key or a path.
// MK-S7 (2026-12-16): one page of mats, so the note names a pack's page or none; the tab it came
// from and Update all's two lists went with the tabs, and a note of their shape (v1) is none.

const CARRY_KEY = "vf-plugins-carry";

/** How long a note is good for: the board's save (at most ten seconds) and a renderer's boot. */
export const PLUGINS_CARRY_FRESH_MS = 60_000;

/** What the popup keeps across the window coming back fresh. */
export interface PluginsCarry {
  /** the pack whose page it stood on; null: the mats */
  readonly page: string | null;
}

/** Keep the note, as an install or an update is sent; a later one replaces it. */
export function keepCarry(carry: PluginsCarry, now: number = Date.now()): void {
  try {
    globalThis.sessionStorage?.setItem(CARRY_KEY, JSON.stringify({ v: 2, at: now, ...carry }));
  } catch {
    // no note: the window comes back with the popup folded
  }
}

/** Let the note go: the popup folded, so a window that never came back keeps none. */
export function dropCarry(): void {
  try {
    globalThis.sessionStorage?.removeItem(CARRY_KEY);
  } catch {
    // nothing to let go
  }
}

/** Read the note once and let it go: a later reload of the same window boots plainly. A note older
 * than `PLUGINS_CARRY_FRESH_MS`, or one this build can't read, is none. */
export function takeCarry(now: number = Date.now()): PluginsCarry | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(CARRY_KEY) ?? null;
    if (raw === null) return null;
    globalThis.sessionStorage.removeItem(CARRY_KEY);
    const parsed = JSON.parse(raw) as { v?: unknown; at?: unknown; page?: unknown };
    if (parsed.v !== 2 || typeof parsed.at !== "number") return null;
    const age = now - parsed.at;
    if (age < 0 || age > PLUGINS_CARRY_FRESH_MS) return null;
    if (parsed.page === null) return { page: null };
    return typeof parsed.page === "string" ? { page: parsed.page } : null;
  } catch {
    return null;
  }
}
