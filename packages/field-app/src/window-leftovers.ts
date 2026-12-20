import { type DeskBlobStore, deskBlobs } from "./field/desk/desk-blobs";
import { getRendererLogger } from "./logging";

// WHAT THE WINDOW'S OWN STORAGE KEEPS OF ONE PERSON (2026-12-19). The product window's local storage, session storage
// and private file system belong to the window, and every person on this computer uses that one window. Most of what
// is in them is the computer's own look, and stays whoever sits down. Two kinds are not:
//  · the NAMES below. Each holds something of the person who last used the window, and some are read back as asks
//    (Godview's deck offers to restore its panes in their folders; the terminal's release notes are sent again);
//  · the PICTURES the window keeps of boards and of their pages (field/desk/desk-blobs.ts). No name there says whose a
//    picture is, and every one of them can be taken again, so the whole shelf goes.
// When a person deletes all their data, a new person stands in their place. The window that first opens for that
// person forgets both kinds before anything reads them (boot/machine.ts, at the Setup Assistant's gate), ONCE: the
// person's id is then kept under a name of the computer's own, and no later start of theirs forgets again. By then
// the window's names can be another person's, who switched in meanwhile.
//
// Each name is its owner's, spelled here because the owners lie in other chunks (the History room's must never be
// imported from here). `test/window-leftovers.test.ts` holds every name to its owner, and holds this list to every
// file of the product that touches the window's storage: a new one fails there until it is said to be a person's or
// the computer's.
//
// NOT here, because it is the computer's and no person's: Godview's look, its deck's edge, its monitor's view and
// stage, the prewarm and frame-stats switches, the name this computer's shells call it, a theme from before the
// theme was main's, the note a switch between people leaves for the window it is about to become, and the list of
// people this forgetting was done for.

/** Local storage, the computer's own: the ids of the people this window has forgotten the one before for, the newest
 * last. */
export const FORGOTTEN_FOR_NAME = "vf-window-forgot-before";
/** The most ids kept. Past it the oldest goes: a person that old has long finished setup, and is never asked again. */
export const FORGOTTEN_FOR_MAX = 32;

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
type NamedStore = Store & Pick<Storage, "getItem" | "setItem">;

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

function windowStore(which: "localStorage" | "sessionStorage"): NamedStore | undefined {
  try {
    return globalThis[which];
  } catch {
    return undefined;
  }
}

const log = () => getRendererLogger().child({ component: "window.leftovers" });

/** Forget every name above, in both stores, and nothing else. Answers how many went. A store that cannot be had or
 * refuses keeps what it holds, said once in the log: what is left there is then read as it always was. */
export function forgetWindowNames(stores: {
  readonly local?: Store | undefined;
  readonly session?: Store | undefined;
}): number {
  let gone = 0;
  for (const [store, names, prefixes] of [
    [stores.local, PERSON_LOCAL_NAMES, PERSON_LOCAL_PREFIXES],
    [stores.session, PERSON_SESSION_NAMES, PERSON_SESSION_PREFIXES],
  ] as const) {
    try {
      gone += forget(store, names, prefixes);
    } catch (error) {
      log().warn(
        "renderer.window.leftovers_kept",
        "The window's storage refused, and keeps what it held of the person before",
        { error: error instanceof Error ? error.message : String(error) },
      );
    }
  }
  return gone;
}

function forgottenFor(local: NamedStore | undefined): string[] {
  try {
    const kept: unknown = JSON.parse(local?.getItem(FORGOTTEN_FOR_NAME) ?? "[]");
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** The window opens for `userId`, who stands where a person who deleted all their data stood, and has not finished
 * setup. The first time, everything the window kept of the person before goes: the names, and every picture on the
 * shelf. Then the id is remembered, and every later call for it does nothing.
 *
 * True when it forgot now. The id is remembered only once both are done, so a window stopped half way does it again;
 * and where the id cannot be remembered (a window with no storage) there is nothing kept to protect, or to forget. */
export async function forgetPersonBefore(
  userId: string,
  stores: {
    readonly local?: NamedStore | undefined;
    readonly session?: Store | undefined;
    readonly pictures?: Pick<DeskBlobStore, "forgetAll">;
  } = { local: windowStore("localStorage"), session: windowStore("sessionStorage") },
): Promise<boolean> {
  const done = forgottenFor(stores.local);
  if (done.includes(userId)) return false;
  const names = forgetWindowNames(stores);
  const pictures = await (stores.pictures ?? deskBlobs()).forgetAll();
  try {
    stores.local?.setItem(
      FORGOTTEN_FOR_NAME,
      JSON.stringify([...done, userId].slice(-FORGOTTEN_FOR_MAX)),
    );
  } catch (error) {
    log().warn(
      "renderer.window.leftovers_unremembered",
      "The window could not remember that it forgot, and will forget again at its next start",
      { error: error instanceof Error ? error.message : String(error) },
    );
  }
  log().info(
    "renderer.window.leftovers_forgotten",
    "The window forgot what it kept of the person before",
    { names, pictures },
  );
  return true;
}
