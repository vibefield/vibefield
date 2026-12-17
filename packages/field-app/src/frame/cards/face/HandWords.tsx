import type { CSSProperties } from "react";
import { memo, type ReactElement, useMemo } from "react";
import { HAND_FACE, useHandMetrics } from "./hand-face";
import { BLEED, handInk, type InkLetter } from "./hand-ink";

/**
 * WORDS IN THE DESK'S HAND (CF, 2026-12-16; DESIGN.md §8 "A card", a note): the note's own writing, Caveat as the desk
 * writes it, for a note's card and for its words on the inspect's slip. The letters are the page's own text, each in its
 * place, so they are type at any scale. Until the desk's face has landed this is blank, as a note on the desk is, and never
 * another face (`hand-face.ts`).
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

/** What every picture of the hand is set in: the face, and the pen's spread round each letter in the letter's own ink. */
export const HAND_SVG = {
  overflow: "visible",
  fill: "currentColor",
  stroke: "currentColor",
  strokeLinejoin: "round",
  paintOrder: "stroke",
  fontFamily: HAND_FACE.family,
  fontWeight: HAND_FACE.weight,
} as const;

const hundredth = (value: number): number => Math.round(value * 100) / 100;
/** The pen's spread round a letter written at `size`. */
export const spreadAt = (size: number): number => hundredth(size * BLEED.width);

/** One letter where the pen leaves it. */
export function HandLetter({
  letter,
  style,
}: {
  readonly letter: InkLetter;
  readonly style?: CSSProperties;
}): ReactElement {
  return (
    <text
      transform={`translate(${hundredth(letter.x)} ${hundredth(letter.y)}) rotate(${hundredth((letter.rot * 180) / Math.PI)}) scale(${hundredth(letter.scale)})`}
      fillOpacity={hundredth(letter.press)}
      strokeOpacity={hundredth(letter.press * BLEED.press)}
      style={style}
    >
      {letter.ch}
    </text>
  );
}

export const HandWords = memo(function HandWords({
  words,
  width,
  height,
  size,
  ink,
}: HandWordsProps): ReactElement {
  const metrics = useHandMetrics();
  const letters = useMemo(
    () => (metrics === undefined ? [] : handInk(words, { width, height, size }, metrics)),
    [metrics, words, width, height, size],
  );
  return (
    <svg
      {...HAND_SVG}
      className="vf-hand-words"
      aria-hidden="true"
      focusable="false"
      width={width}
      height={height}
      style={{ color: ink }}
      strokeWidth={spreadAt(size)}
      fontSize={size}
    >
      {letters.map((letter) => (
        <HandLetter key={letter.index} letter={letter} />
      ))}
    </svg>
  );
});
