import type { TrayCategory } from "@vibecook/ice";
import { type TrayHang, type TrayItem, trayOrder } from "@vibecook/ice/kernel";
import type { PluginRegistrySnapshot } from "@vibefield/contracts";
import { groupNames } from "./pegboard-model";

// THE PEGBOARD'S SEARCH, ITS MATCH (track BD, BD-3, 2026-12-05; BD-D7 (a); DESIGN.md §8 "The pegboard", "A search") —
// pure: the words of each object the board hangs, and the objects a query finds, best first. Every word typed must
// match, folded (lower case, accents off). Ties keep the lay's (category, order, type) order — ICE's own `trayOrder`,
// so a match and the board never disagree on it.
// MK-S1 (2026-12-16): an object's group is its pack, and its pack is its plugin, so the category's 4 and the plugin's 3
// are one row now. THE TABLE: a word scores
//   6  the object's name starts with it
//   5  a word of the name starts with it
//   4  a word of its pack's name starts with it ("Essential pack"; a stand-in's group, ICE's label)
//   2  from three letters on, it stands inside a word of the name
//   1  from three letters on, it stands inside a word of the descriptions the manifest gives of it.
// ICE's own objects are the Essential pack's, whose rows describe them, so they are found by those words too.

/** A word's points, by where it matched (§8 "A search", as MK-S1 amends it). */
export const MATCH = {
  /** the name starts with it */
  start: 6,
  /** a word of the name starts with it */
  nameWord: 5,
  /** a word of its pack's name starts with it */
  pack: 4,
  /** from `inside` letters on, it stands inside a word of the name */
  inName: 2,
  /** from `inside` letters on, it stands inside a word of the descriptions */
  inAbout: 1,
  /** the letters a word needs before it may match inside another */
  inside: 3,
} as const;

/** A text folded: accents off (each letter decomposed and its marks dropped), then lower case. */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}

/** The words of a text, folded: its runs of letters and digits, in any script. */
export function wordsOf(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");
}

/** What a search reads of one object the board hangs, beside its place in the lay (a tray item's). */
export interface BoardItem extends TrayItem {
  /** Its name on the board (`tray.label`). */
  readonly label: string;
  /** Its pack's name, whole ("Essential pack"); "" under All alone, or for a pack no record names yet. */
  readonly pack: string;
  /** The descriptions its manifest gives of it; none for an object no record describes. */
  readonly about: readonly string[];
}

/** An object a search found, and its points. */
export interface BoardMatch {
  readonly type: string;
  readonly score: number;
}

/** The points one typed word scores on an object, 0 when it matches nowhere. */
function scoreWord(
  word: string,
  name: readonly string[],
  whole: string,
  pack: readonly string[],
  about: readonly string[],
): number {
  if (whole.startsWith(word)) return MATCH.start;
  if (name.some((w) => w.startsWith(word))) return MATCH.nameWord;
  if (pack.some((w) => w.startsWith(word))) return MATCH.pack;
  if (word.length < MATCH.inside) return 0;
  if (name.some((w) => w.includes(word))) return MATCH.inName;
  if (about.some((w) => w.includes(word))) return MATCH.inAbout;
  return 0;
}

/**
 * The objects `query` finds among `items`, best first, then in the lay's order; none for a query with no words. An
 * object is found only when every word typed matches it somewhere.
 */
export function searchBoard(query: string, items: readonly BoardItem[]): BoardMatch[] {
  const words = wordsOf(query);
  if (words.length === 0) return [];
  const found: { item: BoardItem; score: number }[] = [];
  for (const item of items) {
    const name = wordsOf(item.label);
    const whole = name.join(" ");
    const pack = wordsOf(item.pack);
    const about = item.about.flatMap(wordsOf);
    let score = 0;
    for (const word of words) {
      const points = scoreWord(word, name, whole, pack, about);
      if (points === 0) {
        score = 0;
        break;
      }
      score += points;
    }
    if (score > 0) found.push({ item, score });
  }
  found.sort((a, b) => b.score - a.score || trayOrder(a.item, b.item));
  return found.map(({ item, score }) => ({ type: item.type, score }));
}

/** The words a search shows back to a person — its words as typed, trimmed (never folded) — or "" with none. */
export function searchWords(query: string): string {
  return wordsOf(query).length === 0 ? "" : query.trim();
}

/**
 * The descriptions the window's records give of each object (fieldd's `plugins.subscribe`), by type: its own row's,
 * and its pack's where the pack adds that object alone (BD-7: the manifest's, on the record since 2026-12-05). MK-S1: a
 * pack's description speaks of every object it adds — the Essential pack's names all five — so it describes an object
 * only where the pack is that one object; read for each of the Essential pack's five, it would find every one of them
 * by any other's name.
 */
export function objectAboutOf(
  snapshot: PluginRegistrySnapshot | null,
): Map<string, readonly string[]> {
  const out = new Map<string, readonly string[]>();
  for (const record of snapshot?.plugins ?? []) {
    const objects = record.contributions.objects;
    const pack = objects.length === 1 ? record.description : undefined;
    for (const object of objects) {
      out.set(
        object.type,
        [object.description, pack].filter(
          (words): words is string => words !== undefined && words !== "",
        ),
      );
    }
  }
  return out;
}

/** A type the board hangs, with its tray entry as the engine's catalog holds it. */
export interface HungEntry {
  readonly type: string;
  readonly tray: {
    readonly label: string;
    readonly hang: TrayHang;
    readonly category?: string;
    readonly order?: number;
  };
}

/**
 * The items a search reads (§8 "A search"): every type the board hangs (core's `hungTypes`) but one it hangs nowhere
 * (`off`: a kind the desk was mounted without, P3c; an object switched off the pegboard, MK-D9), each with its pack's
 * name (`groupNames`: its record's title by its group, a stand-in's group as ICE labels it) and its descriptions.
 */
export function boardItemsOf(
  hung: readonly HungEntry[],
  categories: readonly TrayCategory[],
  off: ReadonlySet<string>,
  about: ReadonlyMap<string, readonly string[]>,
  titles: ReadonlyMap<string, string>,
): BoardItem[] {
  const labels = new Map(categories.map((c) => [c.id, c.label]));
  return hung
    .filter((h) => !off.has(h.type))
    .map((h) => {
      const category = h.tray.category ?? "";
      const pack =
        category === ""
          ? ""
          : (groupNames(category, labels.get(category) ?? category, titles)?.name ?? "");
      return {
        type: h.type,
        hang: h.tray.hang,
        category,
        ...(h.tray.order === undefined ? {} : { order: h.tray.order }),
        label: h.tray.label,
        pack,
        about: about.get(h.type) ?? [],
      };
    });
}
