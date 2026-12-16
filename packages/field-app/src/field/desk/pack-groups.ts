import { comparePacks, ESSENTIAL_PACK } from "@vibefield/contracts";

// AN OBJECT'S GROUP ON THE PEGBOARD IS ITS PACK (MK-S1, 2026-12-16; DESIGN.md §8 "The pegboard", "the filters are your
// packs"). ICE groups what hangs by one string on each type's tray entry, `category`, lays the groups in that string's own
// order, and labels a group by capitalising it. So the host writes the string as it builds a type, whatever the manifest
// says, and gives it both jobs: it starts with the pack's place among packs, so the board's order is `comparePacks`', and it
// ends with the pack's id, so a group is read back to its pack. Nothing shows it: a filter's word is the pack's name.

/** A pack, as a group needs it. */
export interface GroupedPack {
  readonly id: string;
  readonly title: string;
}

const SEPARATOR = "\u0000";

/** The tray category of every object of `pack`. */
export const packGroup = (pack: GroupedPack): string =>
  [pack.id === ESSENTIAL_PACK ? "0" : "1", pack.title.toLowerCase(), pack.id].join(SEPARATOR);

/** The pack a tray category was written for, or undefined: a category this host did not write (a stand-in's). */
export function packOfGroup(category: string): string | undefined {
  const parts = category.split(SEPARATOR);
  return parts.length === 3 ? parts[2] : undefined;
}

/** Packs in the order a person sees them (contracts' one comparison). */
export const inPackOrder = <P extends GroupedPack>(packs: readonly P[]): P[] =>
  [...packs].sort(comparePacks);
