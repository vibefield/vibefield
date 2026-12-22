import type { AgentContextPart } from "@vibefield/contracts";

// HOW A CONTEXT WINDOW STANDS IN ONE BAR (DESIGN.md §8 "Context"), in hundredths of the whole window's width.

/** The thinnest a part is drawn, so that every one with a figure can be seen and pressed. */
const LEAST = 1.1;

export interface Piece {
  readonly part: AgentContextPart;
  readonly left: number;
  readonly width: number;
}

/** A window's parts end to end, as they came. One with no figure has a row in the list and no piece here. */
export function piecesOf(parts: readonly AgentContextPart[], windowTokens: number): Piece[] {
  let left = 0;
  return parts.flatMap((part) => {
    if (!part.tokens) return [];
    const width = Math.min(Math.max(LEAST, (part.tokens / windowTokens) * 100), 100 - left);
    const piece = { part, left, width };
    left += width;
    return [piece];
  });
}

/** What is in a part, in the part's own colour: a step paler for each row, and the rest at the last. */
const SHADES = [1, 0.76, 0.56, 0.42, 0.32, 0.25];
const LAST_SHADE = 0.2;
export const shadeOf = (row: number): number => SHADES[row] ?? LAST_SHADE;

export interface Shade {
  /** which of the part's rows it is; none where it stands for the whole part */
  readonly row?: number;
  readonly tokens: number;
  readonly shade: number;
}

/** What a part's piece is made of: a shade for each row with a figure, or one for all of it where none has. */
export function shadesOf({ rows }: AgentContextPart): Shade[] {
  const shades = rows.flatMap(({ tokens }, row) =>
    tokens ? [{ row, tokens, shade: shadeOf(row) }] : [],
  );
  return shades.length > 0 ? shades : [{ tokens: 1, shade: 1 }];
}

/** Whether a part is empty: some agents count what one holds and name none of it, which is not nothing. */
export const holdsNothing = ({ rows, count, tokens }: AgentContextPart): boolean =>
  rows.length === 0 && !count && !tokens;
