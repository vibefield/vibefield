import { comparePacks, ESSENTIAL_PACK, isEngineObject } from "@vibefield/contracts";

// AN OBJECT'S GROUP ON THE PEGBOARD IS ITS PACK (MK-S1, 2026-12-16; DESIGN.md §8 "The pegboard", "the filters are your
// packs"). What the board offers is a list of packs, and choosing one is showing that pack's objects alone: a set of types,
// held by the same door a search holds its matches by (`tray.only`). ICE's own filter (`tray.category`) is not used, because
// the engine's four objects keep the engine's words on their tray entries ("paper", "surfaces"): its catalog takes a type by
// its name, so a copy of one is dropped, and the entries are frozen.
//
// ICE still LAYS the board by that string, so the host writes it on every type it builds, whatever the manifest says: it
// starts with a mark that sorts the Essential pack's before every word of the engine's and every other pack's after them,
// then the pack's name. So the board lies in the packs' own order (`comparePacks`), and the string ends with the pack's id,
// so what hangs is read back to its pack. Nothing shows it.

/** A pack, as a group needs it. */
export interface GroupedPack {
  readonly id: string;
  readonly title: string;
}

const SEPARATOR = "\u0000";
/** Below every letter, and above every letter. */
const FIRST = "!";
const AFTER = "~";

/** The tray category of every object of `pack` that the host builds. */
export const packGroup = (pack: GroupedPack): string =>
  [pack.id === ESSENTIAL_PACK ? FIRST : AFTER, pack.title.toLowerCase(), pack.id].join(SEPARATOR);

/** The pack of something the board hangs: an object the engine draws is the Essential pack's, any other says its pack in its
 * tray category. Undefined: a category this host did not write (a stand-in's). */
export function packOfHung(type: string, category: string | undefined): string | undefined {
  if (isEngineObject(type)) return ESSENTIAL_PACK;
  const parts = (category ?? "").split(SEPARATOR);
  return parts.length === 3 ? parts[2] : undefined;
}

/** Packs in the order a person sees them (contracts' one comparison). */
export const inPackOrder = <P extends GroupedPack>(packs: readonly P[]): P[] =>
  [...packs].sort(comparePacks);
