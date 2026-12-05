import type { TrayCategory } from "@vibecook/ice";
import { type TrayHang, type TrayItem, trayOrder } from "@vibecook/ice/kernel";
import type { PluginRegistrySnapshot } from "@vibefield/contracts";

// THE PEGBOARD'S SEARCH, ITS MATCH (track BD, BD-3, 2026-12-05; BD-D7 (a); DESIGN.md §8 "The pegboard", "A search") —
// pure: the words of each object the board hangs, and the objects a query finds, best first. Every word typed must
// match, folded (lower case, accents off). A word scores 6 when the object's name starts with it, 5 when a word of the
// name does, 4 a word of its category's name, 3 a word of its plugin's name; from three letters on, 2 inside a word of
// the name and 1 inside the descriptions its manifest gives. Ties keep the lay's (category, order, type) order — ICE's
// own `trayOrder`, so a match and the board never disagree on it. ICE's own objects have no plugin and no description:
// they are found by their names and categories alone.

/** A word's points, by where it matched (§8 "A search"). */
export const MATCH = {
  /** the name starts with it */
  start: 6,
  /** a word of the name starts with it */
  nameWord: 5,
  /** a word of the category's name starts with it */
  category: 4,
  /** a word of the plugin's name starts with it */
  plugin: 3,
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
  /** Its category's name as the board says it (its filter's word); none under All alone. */
  readonly categoryLabel: string;
  /** Its plugin's name; "" for ICE's own objects. */
  readonly plugin: string;
  /** The descriptions its manifest gives; none for ICE's own objects. */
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
  category: readonly string[],
  plugin: readonly string[],
  about: readonly string[],
): number {
  if (whole.startsWith(word)) return MATCH.start;
  if (name.some((w) => w.startsWith(word))) return MATCH.nameWord;
  if (category.some((w) => w.startsWith(word))) return MATCH.category;
  if (plugin.some((w) => w.startsWith(word))) return MATCH.plugin;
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
    const category = wordsOf(item.categoryLabel);
    const plugin = wordsOf(item.plugin);
    const about = item.about.flatMap(wordsOf);
    let score = 0;
    for (const word of words) {
      const points = scoreWord(word, name, whole, category, plugin, about);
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

/** What a plugin's manifest gives a search of each of its objects: its plugin's name and its descriptions. */
export interface ObjectWords {
  readonly plugin: string;
  readonly about: readonly string[];
}

/**
 * The words the window holds of each plugin's objects (fieldd's records: `plugins.subscribe`), by object type: the
 * plugin's title as its name, and the descriptions — the object's own and its plugin's (BD-7: the manifest's, on the
 * record since 2026-12-05). ICE's own objects have no record.
 */
export function objectWordsOf(snapshot: PluginRegistrySnapshot | null): Map<string, ObjectWords> {
  const out = new Map<string, ObjectWords>();
  for (const record of snapshot?.plugins ?? []) {
    for (const object of record.contributions.objects) {
      const about = [object.description, record.description].filter(
        (words): words is string => words !== undefined && words !== "",
      );
      out.set(object.type, { plugin: record.title, about });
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
 * The items a search reads (§8 "A search"): every type the board hangs (core's `hungTypes`) but one the desk was
 * mounted without (P3c — a plugin off), each with its category's name as the board says it, and its plugin's words.
 */
export function boardItemsOf(
  hung: readonly HungEntry[],
  categories: readonly TrayCategory[],
  off: ReadonlySet<string>,
  words: ReadonlyMap<string, ObjectWords>,
): BoardItem[] {
  const names = new Map(categories.map((c) => [c.id, c.label]));
  return hung
    .filter((h) => !off.has(h.type))
    .map((h) => {
      const category = h.tray.category ?? "";
      const own = words.get(h.type);
      return {
        type: h.type,
        hang: h.tray.hang,
        category,
        ...(h.tray.order === undefined ? {} : { order: h.tray.order }),
        label: h.tray.label,
        categoryLabel: names.get(category) ?? category,
        plugin: own?.plugin ?? "",
        about: own?.about ?? [],
      };
    });
}
