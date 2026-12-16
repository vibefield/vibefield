import { PEN_FACES } from "@vibecook/ice/desk/kit";
import { memo, type ReactElement, useMemo, useSyncExternalStore } from "react";
import { deskText } from "../../../field/desk/desk-assets";
import { BLEED, handInk } from "./hand-ink";

/**
 * WORDS IN THE DESK'S HAND (CF, 2026-12-16; DESIGN.md §8 "A card", a note): the note's own writing, Caveat as the desk
 * writes it, for a note's card and for its words on the inspect's slip. The letters are the page's own text, each in its
 * place, so they are type at any scale. The face is the desk's, loaded by the desk's own raster the first time anyone
 * asks; until it has landed this is blank, as a note on the desk is, and never another face.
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

/** The face a note is written in (ICE's `DEFAULT_FACE`). */
const FACE = "caveat";
const { family, weight } = PEN_FACES[FACE] ?? { family: "Caveat", weight: 500 };
/** A DOM with no font loader (a test's) has no hand, and asks for none. */
const canWrite = (): boolean => typeof FontFace === "function";

const heard = (changed: () => void): (() => void) =>
  deskText().onVersion?.(changed) ?? (() => undefined);
/** The face's metrics, or undefined until it has landed; the first reading asks for it. */
const landed = () => (canWrite() ? deskText().metrics(FACE) : undefined);

const hundredth = (value: number): number => Math.round(value * 100) / 100;

export const HandWords = memo(function HandWords({
  words,
  width,
  height,
  size,
  ink,
}: HandWordsProps): ReactElement {
  const metrics = useSyncExternalStore(heard, landed);
  const letters = useMemo(
    () => (metrics === undefined ? [] : handInk(words, { width, height, size }, metrics)),
    [metrics, words, width, height, size],
  );
  return (
    <svg
      className="vf-hand-words"
      width={width}
      height={height}
      overflow="visible"
      aria-hidden="true"
      focusable="false"
      style={{ color: ink }}
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={hundredth(size * BLEED.width)}
      strokeLinejoin="round"
      paintOrder="stroke"
      fontFamily={family}
      fontSize={size}
      fontWeight={weight}
    >
      {letters.map((letter) => (
        <text
          key={letter.index}
          transform={`translate(${hundredth(letter.x)} ${hundredth(letter.y)}) rotate(${hundredth((letter.rot * 180) / Math.PI)}) scale(${hundredth(letter.scale)})`}
          fillOpacity={hundredth(letter.press)}
          strokeOpacity={hundredth(letter.press * BLEED.press)}
        >
          {letter.ch}
        </text>
      ))}
    </svg>
  );
});
