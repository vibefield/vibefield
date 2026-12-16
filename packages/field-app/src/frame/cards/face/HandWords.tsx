import type { CSSProperties, ReactElement } from "react";

/**
 * WORDS IN THE DESK'S HAND (CF, 2026-12-16; DESIGN.md §8 "A card", a note): the note's own writing, Caveat as the desk
 * writes it, for a note's card and for its words on the inspect's slip.
 */
export interface HandWordsProps {
  readonly words: string;
  /** the box it is written in, px: it wraps at the width and stops at the height */
  readonly width: number;
  readonly height: number;
  /** the hand's size, px */
  readonly size: number;
  /** any CSS colour */
  readonly ink: string;
}

export function HandWords({ words, width, height, size, ink }: HandWordsProps): ReactElement {
  const style: CSSProperties = {
    width,
    height,
    overflow: "hidden",
    color: ink,
    fontFamily: "Caveat",
    fontSize: size,
    fontWeight: 500,
    lineHeight: 1.16,
  };
  return <div style={style}>{words}</div>;
}
