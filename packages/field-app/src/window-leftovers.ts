import { getRendererLogger } from "./logging";

// WHAT THE WINDOW'S OWN STORAGE KEEPS OF ONE PERSON (2026-12-19). The product window's local storage and session
// storage belong to the window, and every person on this computer uses that one window. Most of what is in them is
// the computer's own look, and stays whoever sits down. The names below are not that: each holds something of the
// person who last used the window, and some are read back as asks (Godview's deck offers to restore its panes in their
// folders; the terminal's release notes are sent again). When a person deletes all their data, a new person stands in
// their place, and the window that first opens for that person forgets every one of these names before anything reads
// them (boot/machine.ts, at the Setup Assistant's gate).
//
// Each name is its owner's, spelled here because the owners lie in other chunks (the History room's must never be
// imported from here). `test/window-leftovers.test.ts` holds every name to its owner, and holds this list to every
// file of the product that touches the window's storage: a new one fails there until it is said to be a person's or
// the computer's.
//
// NOT here, because it is the computer's and no person's: Godview's look, its deck's edge, its monitor's view and
// stage, the prewarm and frame-stats switches, the name this computer's shells call it, a theme from before the
// theme was main's, and the note a switch between people leaves for the window it is about to become.
//
// NOT here, because no name tells whose it is: the pictures the window keeps of boards and of their pages (the
// origin's private file system, field/desk/desk-blobs.ts). The window that showed the deleted person knows their
// boards, and forgets those itself before it is replaced (`DocManager.forgetPictures`).

/** Local storage, kept across launches: these exact names. */
export const PERSON_LOCAL_NAMES = [
  /** the last board any window opened (doc-manager.ts) */
  "vf-last-doc",
  /** Godview's deck: its panes, their sessions and their folders (godview/deck-restore.ts) */
  "vf-godview-deck-v1",
  /** the panes this computer placed for runs, by board (surfaces/live/desk-live.ts) */
  "vf-run-panes",
] as const;

/** Local storage: every name that begins so. */
export const PERSON_LOCAL_PREFIXES = [
  /** terminal sessions still to be released, sent again at the next connection (terminal/release-outbox.ts) */
  "vf-terminal-release-v1:",
  /** a board's homes not yet written into it (field/desk/homes/homes.ts) */
  "vibefield.desk.homes.pending.",
  /** History's room: what was searched for and each project's tint. Its site-icon switch and its fold are under the
   * same prefix and go with them, back to their defaults: the names inside are the room's own. */
  "vf.history.",
] as const;

/** Session storage, which outlives the document main replaces: these exact names. */
export const PERSON_SESSION_NAMES = [
  /** this window's board (doc-manager.ts) */
  "vf-window-doc",
  /** Godview's filters: a desk, a profile, a plan, a project, an agent (godview/filter-state.ts) */
  "vf-godview-filters-v1",
  /** where the deck was left: up or filling the window (godview/deck-state.ts) */
  "vf-godview-deck-state-v1",
  /** the plugins popup's note to the window it comes back as (frame/plugins/plugins-carry.ts) */
  "vf-plugins-carry",
] as const;

/** Session storage: every name that begins so. */
export const PERSON_SESSION_PREFIXES = [
  /** the pages main made for runs' panes, by board (surfaces/live/desk-live.ts) */
  "vf-made-pane\u0000",
] as const;

type Store = Pick<Storage, "length" | "key" | "removeItem">;

function forget(store: Store | undefined, names: readonly string[], prefixes: readonly string[]) {
  if (store === undefined) return 0;
  const going: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const name = store.key(index);
    if (name === null) continue;
    if (names.includes(name) || prefixes.some((prefix) => name.startsWith(prefix)))
      going.push(name);
  }
  for (const name of going) store.removeItem(name);
  return going.length;
}

function windowStore(which: "localStorage" | "sessionStorage"): Store | undefined {
  try {
    return globalThis[which];
  } catch {
    return undefined;
  }
}

/** Forget every name above, in both stores, and nothing else. Answers how many went. A store that cannot be had or
 * refuses keeps what it holds, said once in the log: what is left there is then read as it always was. */
export function forgetWindowLeftovers(
  stores: { readonly local?: Store | undefined; readonly session?: Store | undefined } = {
    local: windowStore("localStorage"),
    session: windowStore("sessionStorage"),
  },
): number {
  let gone = 0;
  for (const [store, names, prefixes] of [
    [stores.local, PERSON_LOCAL_NAMES, PERSON_LOCAL_PREFIXES],
    [stores.session, PERSON_SESSION_NAMES, PERSON_SESSION_PREFIXES],
  ] as const) {
    try {
      gone += forget(store, names, prefixes);
    } catch (error) {
      getRendererLogger()
        .child({ component: "window.leftovers" })
        .warn(
          "renderer.window.leftovers_kept",
          "The window's storage refused, and keeps what it held of the person before",
          { error: error instanceof Error ? error.message : String(error) },
        );
    }
  }
  return gone;
}
