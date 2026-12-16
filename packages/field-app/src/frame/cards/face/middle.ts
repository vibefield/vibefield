/**
 * THE MIDDLE OF A CARD THAT WEARS ONE MARK (CF, 2026-12-16; DESIGN.md §8 "A card"): an agent's mark, a plain terminal's
 * window, a spark's star, and the words under them, in the card's own units. The face draws them there; the press lays
 * the film and a spark's halo by the same numbers.
 */
export const MIDDLE = {
  x: 60,
  /** the middle of an agent's mark and of a terminal's window, and their widths */
  mark: 56,
  agent: 50,
  terminal: 58,
  /** the middle of a spark's star */
  star: 57,
  /** the baselines under it: what it is called, where it works, what runs it */
  name: 115,
  place: 127.6,
  run: 139,
} as const;
