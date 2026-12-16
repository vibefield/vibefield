import { WINDOW } from "../card-fit";
import { PIPS } from "./mark-row";

/**
 * THE PICTURE'S OUTLINE (CF, 2026-12-16; DESIGN.md §8 "A card"): a picture runs to 6.5 from every side of its card, its
 * corners 3, and its top left is cut away round the marks, 2 clear of them all the way round: the cut's inner corner has
 * the last pip's own centre. PURE.
 */

/** The paper left between a mark and the picture. */
const CLEAR = 2;

/** The outline as an SVG path, in px from the picture's own top left, for a card of `pips` marks. */
export function pictureOutline(pips: number): string {
  const { left, top, width: w, height: h, corner: r } = WINDOW;
  const round = PIPS.size / 2 + CLEAR;
  const right = PIPS.inset + pips * PIPS.size + (pips - 1) * PIPS.gap + CLEAR - left;
  const foot = PIPS.inset + PIPS.size + CLEAR - top;
  const arc = (radius: number, sweep: 0 | 1, x: number, y: number): string =>
    `A${radius} ${radius} 0 0 ${sweep} ${x} ${y}`;
  return [
    `M${right + r} 0H${w - r}`,
    arc(r, 1, w, r),
    `V${h - r}`,
    arc(r, 1, w - r, h),
    `H${r}`,
    arc(r, 1, 0, h - r),
    `V${foot + r}`,
    arc(r, 1, r, foot),
    `H${right - round}`,
    arc(round, 0, right, foot - round),
    `V${r}`,
    arc(r, 1, right + r, 0),
    "Z",
  ].join("");
}
