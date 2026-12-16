import type { DeviceInfo } from "@vibefield/contracts";
import type { Pack } from "./packs-model";
import { cardDesktops } from "./plugins-install";
import { REMOVE_WORDS } from "./plugins-words";

// REMOVE THIS PACK… ON A PACK'S PAGE (MK-S1, 2026-12-16; DESIGN.md §8 "In packs", "Remove"; §9 "In packs", "Removing"):
// it asks once, in place, what goes and what stays, then Cancel, which has the focus, and Remove. A pack that came with
// VibeField keeps its files, so underneath it is turned off (`plugins.disable`, PA-31) and installing it again downloads
// nothing; the words never say so. One from the plugin list is uninstalled (`plugins.uninstall`), its settings and data
// kept (MK-E10). The Essential pack is never removed. Pure: the controller holds the question, and the tests read the same
// functions.

/** The question standing on a pack's page. */
export interface RemoveAsk {
  readonly id: string;
  /** the roster read as Remove this pack… was pressed; null until it answers, or when it can't be read */
  readonly roster: readonly DeviceInfo[] | null;
  /** its request is out: nothing takes a press, and it stands until the pack is no longer installed */
  readonly sending: boolean;
}

/** Whether Remove this pack… stands on a pack's page: an installed pack, but the one always installed. */
export function removable(pack: Pack): boolean {
  return pack.installed && !pack.always;
}

/** What the question says: it goes from all the person's desktops, or from this one alone when the roster names no other
 * desktop or the shared set does not carry the pack (one being written). While the roster can't be read, all. */
export function removeQuestion(
  pack: Pack,
  roster: readonly DeviceInfo[] | null,
  onMac: boolean,
): string {
  const desktops = cardDesktops(roster);
  const alone = !pack.synced || (desktops !== null && desktops.length <= 1);
  return REMOVE_WORDS.ask(pack.title, alone ? REMOVE_WORDS.here(onMac) : null);
}
