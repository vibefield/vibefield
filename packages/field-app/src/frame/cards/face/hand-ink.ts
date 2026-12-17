import {
  HAND,
  type HandGlyph,
  type HandLayout,
  type HandMetrics,
  layoutText,
} from "@vibecook/ice/desk/kit";
import { headOf } from "../card-fit";

/**
 * THE NOTE'S HAND, LAID FOR A CARD (CF, 2026-12-16; DESIGN.md §8 "A card", a note): ICE's own layout of a note's words
 * (`layoutText` under `HAND`: each letter a touch turned, raised, scaled and pressed, the line wandering), at the size a
 * card writes it, with no margin of its own. Lines are written while their baseline stands inside the height, so a long
 * note runs off as it does on its paper. PURE: the face's metrics are handed in.
 */

/** The pen's spread round each letter, over the hand's size, and how strongly it is laid: ICE's own (`DEFAULT_BLEED`
 * 0.3 at 24, 45% of the letter's press). */
export const BLEED = { width: 0.3 / HAND.size, press: 0.45 } as const;

/** The most of its words a card or a slip ever writes. */
const WRITTEN = 1200;

/** A letter that is not one UTF-16 unit stands in the layout as one of these, then is read back: ICE lays a text unit
 * by unit, and half an emoji is no letter. */
const STAND_IN = 0xe000;

/** Each character a person would call one, or null where every unit of the text is one already. */
function lettersOf(text: string): readonly string[] | null {
  const letters = Array.from(new Intl.Segmenter().segment(text), (s) => s.segment);
  return letters.length === text.length ? null : letters;
}

/** One letter as the pen leaves it: ICE's glyph, its character whole. */
export type InkLetter = Pick<HandGlyph, "ch" | "index" | "x" | "y" | "rot" | "scale" | "press">;

interface HandBox {
  readonly width: number;
  readonly height: number;
  readonly size: number;
}

/** ICE's layout of a text in a box, each letter its character whole. */
function laidHand(
  text: string,
  { width, height, size }: HandBox,
  metrics: HandMetrics,
  seed?: number,
): HandLayout {
  const law = { ...HAND, size, pad: 0 };
  const sheet = { w: width, h: height };
  const letters = lettersOf(text);
  if (letters === null) return layoutText(text, sheet, law, metrics, seed);
  const whole = new Map<string, string>();
  const units = letters.map((letter, at) => {
    if (letter.length === 1) return letter;
    const unit = String.fromCharCode(STAND_IN + at);
    whole.set(unit, letter);
    return unit;
  });
  const said = (unit: string): string => whole.get(unit) ?? unit;
  const readBack = {
    ...metrics,
    advance: (unit: string) => metrics.advance(said(unit)),
    kern: (a: string, b: string) => metrics.kern?.(said(a), said(b)) ?? 0,
  };
  const laid = layoutText(units.join(""), sheet, law, readBack, seed);
  return { ...laid, glyphs: laid.glyphs.map((glyph) => ({ ...glyph, ch: said(glyph.ch) })) };
}

/** A note's words in a box: the letters of the lines whose baseline stands inside its height. */
export function handInk(words: string, box: HandBox, metrics: HandMetrics): readonly InkLetter[] {
  const text = headOf(words.replace(/\r\n?/gu, "\n").replace(/\t/gu, " ").trim(), WRITTEN);
  const laid = laidHand(text, box, metrics);
  return laid.glyphs.filter((glyph) => (laid.lines[glyph.line]?.y ?? 0) <= box.height);
}

/** Wider than any one line a card writes. */
const ENDLESS = 1e6;

/** One line of words, in a hand of its own (`seed`), its baseline at 0 and its middle at 0; and how wide it is. */
export function handLine(
  words: string,
  size: number,
  metrics: HandMetrics,
  seed: number,
): { readonly letters: readonly InkLetter[]; readonly width: number } {
  const laid = laidHand(words, { width: ENDLESS, height: ENDLESS, size }, metrics, seed);
  const { y = 0, width = 0 } = laid.lines[0] ?? {};
  const letters = laid.glyphs.map((glyph) => ({
    ...glyph,
    x: glyph.x - width / 2,
    y: glyph.y - y,
  }));
  return { letters, width };
}
