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

export function handInk(
  words: string,
  box: { readonly width: number; readonly height: number; readonly size: number },
  metrics: HandMetrics,
): readonly InkLetter[] {
  const law = { ...HAND, size: box.size, pad: 0 };
  const sheet = { w: box.width, h: box.height };
  const text = headOf(words.replace(/\r\n?/gu, "\n").replace(/\t/gu, " ").trim(), WRITTEN);
  const letters = lettersOf(text);
  if (letters === null) return within(layoutText(text, sheet, law, metrics), box.height);
  const whole = new Map<string, string>();
  const units = letters.map((letter, at) => {
    if (letter.length === 1) return letter;
    const unit = String.fromCharCode(STAND_IN + at);
    whole.set(unit, letter);
    return unit;
  });
  const said = (unit: string): string => whole.get(unit) ?? unit;
  const laid = layoutText(units.join(""), sheet, law, {
    ...metrics,
    advance: (unit) => metrics.advance(said(unit)),
    kern: (a, b) => metrics.kern?.(said(a), said(b)) ?? 0,
  });
  return within(laid, box.height).map((letter) => ({ ...letter, ch: said(letter.ch) }));
}

/** The letters of the lines whose baseline stands inside the height. */
function within(laid: HandLayout, height: number): readonly InkLetter[] {
  return laid.glyphs.filter((glyph) => (laid.lines[glyph.line]?.y ?? 0) <= height);
}
