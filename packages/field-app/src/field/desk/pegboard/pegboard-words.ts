// THE PEGBOARD'S WORDS (track BD, BD-D4…D9, 2026-12-05; DESIGN.md §9 "The pegboard's words"): the field's, the
// filters' group, the board's listbox, what a search finds, said to assistive tech, and an empty search's sentence.
// “words” is what was typed in the field, trimmed, never folded. The doors to the Plugins popup — More in Plugins and
// the empty board's offer — are the popup's words (`plugins-words.ts`, PLUGINS_DOOR).

export const BOARD_WORDS = {
  /** The field at rest. */
  search: "Search",
  /** The field in use, its placeholder; and its name to assistive tech, a combobox over the board's listbox. */
  field: "Search objects",
  /** The field's ×. */
  clear: "Clear the search",
  /** The filters' group, to assistive tech. */
  filters: "Objects",
  /** The board's listbox, to assistive tech. */
  board: "Objects on the pegboard",
} as const;

/** What a search finds, said to assistive tech as its words change: "1 object matches", "3 objects match". */
export function foundWords(count: number): string {
  return count === 1 ? "1 object matches" : `${count} objects match`;
}

/** An empty search, on the board itself and to assistive tech. */
export function nothingWords(words: string): string {
  return `Nothing on your board matches “${words}”.`;
}
