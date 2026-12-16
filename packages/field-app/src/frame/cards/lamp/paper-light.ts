import type { Rgb } from "../press/press-colours";
import type { CardBrightness } from "./ground";
import { lampMost } from "./turn";

/**
 * HOW A PAPER TAKES THE LAMP, AND WHAT THAT LEAVES ITS INK (CF, 2026-12-16; DESIGN.md §5 "The lamp, live", "The floors").
 * A card's lamp stands under its face, so its ink is never bleached; what moves under the ink is the paper, and these are
 * its two ends. Where the light comes back a paper goes toward a lighter paper of its own colour, never to white, so kraft
 * stays kraft (`glowOf`). Where its ink is the lighter of the two, that is held to what the ink still reads on, and a
 * paper its own brightness would take past that is held back with it (`heldTo`). Whatever the turn, the ground stands
 * between the two, so what holds at both ends holds at every turn. PURE.
 */

export const PAPER_LIGHT = {
  /** how far toward white a paper goes where all the light comes back */
  tint: 0.5,
  /** what its ink reads at at the worst turn: §2.4's 3:1, and a little over for the paper's own mottle and grain */
  least: 3.2,
} as const;

/** How strongly a face sets its stock's ink (card.css): its first mark's disc; the rest's, and the glyph on them; and its
 * quiet words. */
export const INK_AT = { disc: 0.92, ring: 0.1, glyph: 0.86, quiet: 0.74 } as const;

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

const over = (top: Rgb, strength: number, below: Rgb): Rgb => [
  below[0] + (top[0] - below[0]) * strength,
  below[1] + (top[1] - below[1]) * strength,
  below[2] + (top[2] - below[2]) * strength,
];

/** §2.4's luminance of a colour a card shows at `shown` times itself. */
function luminance(colour: Rgb, shown: number): number {
  const [r, g, b] = colour.map((channel) => {
    const c = Math.min(1, (channel / 255) * shown);
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** §2.4's ratio of two colours on a card shown at `shown`. */
export function ratioOf(a: Rgb, b: Rgb, shown: number): number {
  const [x, y] = [luminance(a, shown), luminance(b, shown)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** What a face sets on a ground in `ink`, each by what it reads at: its first mark, the glyphs of the rest, its quiet
 * words. */
export const INK_USES = {
  disc: (ground: Rgb, ink: Rgb, shown: number): number =>
    ratioOf(ground, over(ink, INK_AT.disc, ground), shown),
  glyph: (ground: Rgb, ink: Rgb, shown: number): number => {
    const ring = over(ink, INK_AT.ring, ground);
    return ratioOf(ring, over(ink, INK_AT.glyph, ring), shown);
  },
  quiet: (ground: Rgb, ink: Rgb, shown: number): number =>
    ratioOf(ground, over(ink, INK_AT.quiet, ground), shown),
} as const;

/** True where each use of the ink that holds 3:1 on the paper held flat (a card shown at `dim`) still reads on `ground`,
 * the card shown at `shown`: at `least`, or as well as it read flat where that is less. */
function reads(ground: Rgb, paper: Rgb, ink: Rgb, shown: number, dim: number): boolean {
  return Object.values(INK_USES).every((use) => {
    const flat = use(paper, ink, dim);
    return flat < 3 || use(ground, ink, shown) >= Math.min(flat, PAPER_LIGHT.least);
  });
}

const lighter = (ink: Rgb, paper: Rgb): boolean => luminance(ink, 1) > luminance(paper, 1);

/** The most of itself, of `from` to 1, at which `holds` is true: it holds at less of itself where it holds at more. */
function mostOf(from: number, holds: (much: number) => boolean): number {
  if (holds(1)) return 1;
  let [low, high] = [from, 1];
  for (let halved = 0; halved < 12; halved += 1) {
    const middle = (low + high) / 2;
    if (holds(middle)) low = middle;
    else high = middle;
  }
  return low;
}

/** The lightest a paper goes where all the light comes back. Ink darker than its paper only reads the better for it; the
 * lighter ink of a dark paper holds it at what it reads on, in the dimmest light a card is shown in and the brightest. */
export function glowOf(paper: Rgb, ink: Rgb, { dim, floor }: CardBrightness, night: boolean): Rgb {
  const most = over(WHITE, PAPER_LIGHT.tint, paper);
  if (!lighter(ink, paper)) return most;
  const ends = [dim * floor, dim * lampMost(night)];
  const toward = (much: number): Rgb => over(most, much, paper);
  return toward(
    mostOf(0, (much) => ends.every((shown) => reads(toward(much), paper, ink, shown, dim))),
  );
}

/** How much of itself a paper keeps on a card shown at `shown`: all of it, but where its ink is the lighter and the light
 * alone would take the paper past what the ink reads on. */
export function heldTo(paper: Rgb, ink: Rgb, shown: number, dim: number): number {
  if (!lighter(ink, paper)) return 1;
  return mostOf(0.5, (much) => reads(over(paper, much, BLACK), paper, ink, shown, dim));
}
