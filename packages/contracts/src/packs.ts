// THE PACKS (MK-S1, 2026-12-16; DESIGN.md §8 "Plugins — the frame's second popup", "In packs"). A pack is what a person
// installs and removes, whole, and it is ONE PLUGIN: one folder, one manifest, one version, and every object it adds. So a
// pack needs no record of its own: its name is its plugin's `title`, its id its plugin's id, and the pack an object belongs
// to is the plugin that declares it. This file holds the one pack the host knows by name, and what that costs the manifest's
// laws. No dependency: the manifest's own laws read it.

/**
 * THE ESSENTIAL PACK: the image, the note, the comment pad, the whiteboard and the mini mat. The one pack that is ALWAYS
 * installed: a first desk is made from it, so no switch, no removal and no other desktop's choice takes it away
 * (`isAlwaysInstalled`).
 */
export const ESSENTIAL_PACK = "vibefield.essential";

/**
 * The objects the ENGINE draws. Their kinds are ICE's own (its paper, its board, its mat, its print), registered with every
 * desk, so a board that holds one always draws it. What VibeField says and does about them (a name, a line for a person, a
 * sticker, an agent's tools) is the Essential pack's, as a plugin's is its own. Such an object's row declares no props: its
 * durable half is the engine's, and a second copy of it would only drift.
 */
export const ENGINE_OBJECTS = ["desk.photo", "desk.note", "desk.board", "desk.minimat"] as const;
export type EngineObject = (typeof ENGINE_OBJECTS)[number];

export const isEngineObject = (type: string): type is EngineObject =>
  (ENGINE_OBJECTS as readonly string[]).includes(type);

/**
 * What the Essential pack owns under names older than itself. An object's type is stored in every board that holds one, so
 * it never changes: the engine's four keep the engine's names, and the comment pad the id of the plugin it once was.
 */
export const ESSENTIAL_OBJECTS = [...ENGINE_OBJECTS, "vibefield.comment-pad"] as const;

/** Plugins whose objects moved into a pack. An old choice about one (off, removed, a grant) is about nothing now, so a
 * reader of the records file or of the shared set passes it by. */
export const PLUGINS_NOW_IN_A_PACK: Readonly<Record<string, string>> = {
  "vibefield.comment-pad": ESSENTIAL_PACK,
};

/** A pack no one turns off or removes. */
export const isAlwaysInstalled = (pluginId: string): boolean => pluginId === ESSENTIAL_PACK;

/** May this plugin declare an object of this older name? (The ordinary law is `isOwnedName`: its own id, or one segment
 * under it.) */
export const keepsOlderName = (pluginId: string, type: string): boolean =>
  pluginId === ESSENTIAL_PACK && (ESSENTIAL_OBJECTS as readonly string[]).includes(type);

/**
 * A pack's word where the group stands beside "All" and little room (the pegboard's filters): its name without a closing
 * "pack", which the place already says. "Essential pack" → "Essential".
 */
export const packShortName = (title: string): string => title.replace(/\s+pack$/i, "");

/**
 * THE ORDER OF PACKS, everywhere a person sees them side by side: the Essential pack first, the rest by name, as a reader's
 * alphabet has it. One comparison, so the pegboard and Plugins never disagree.
 */
export function comparePacks(
  a: { readonly id: string; readonly title: string },
  b: { readonly id: string; readonly title: string },
): number {
  if (a.id === b.id) return 0;
  if (a.id === ESSENTIAL_PACK) return -1;
  if (b.id === ESSENTIAL_PACK) return 1;
  return a.title.localeCompare(b.title, "en", { sensitivity: "base" }) || (a.id < b.id ? -1 : 1);
}
