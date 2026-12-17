import { HAND, type HandMetrics } from "@vibecook/ice/desk/kit";
import type { CardBloom, CardDrawing, CardMark, RGB } from "@vibefield/plugin-sdk/desk";
import { headOf } from "../card-fit";
import { handLine, type InkLetter } from "./hand-ink";

/**
 * A KIND'S OWN DRAWING ON ITS CARD (CF, 2026-12-16; DESIGN.md §8 "A card", an object that draws its own): the kind says
 * what is written, in the card's own units, and the host writes it. What a kind says is a plugin's word, so it is read here
 * once, when the card is made: every number a number and held to what a card can show, so much writing and no more, and
 * nothing kept that is not the drawing's. PURE.
 */

/** The most a card is ever drawn with, and how far its numbers may run, in the card's units. */
export const DRAWN = {
  marks: 320,
  letters: 1000,
  points: 6000,
  stops: 8,
  hues: 64,
  /** how far past the card a mark may run: a card is cut at its edge */
  far: 400,
  size: [1, 60],
  width: [0.1, 12],
} as const;

const record = (given: unknown): Readonly<Record<string, unknown>> =>
  typeof given === "object" && given !== null ? (given as Record<string, unknown>) : {};

/** A list's first `most`; none of what is no list. */
const listOf = (given: unknown, most: number): readonly unknown[] =>
  Array.isArray(given) ? given.slice(0, most) : [];

/** A number held between two others; null for what is no number. */
const held = (given: unknown, [low, high]: readonly [number, number]): number | null =>
  typeof given === "number" && Number.isFinite(given) ? Math.min(high, Math.max(low, given)) : null;

const placeOf = (given: unknown): number | null => held(given, [-DRAWN.far, DRAWN.far]);

const pointOf = (x: unknown, y: unknown): readonly [number, number] | null => {
  const [px, py] = [placeOf(x), placeOf(y)];
  return px === null || py === null ? null : [px, py];
};

function inkOf(given: unknown): RGB | null {
  const [r, g, b] = listOf(given, 3).map((channel) => held(channel, [0, 1]));
  return r == null || g == null || b == null ? null : [r, g, b];
}

/** Every one of them read, or null: what is half read is no mark. */
function all<T>(given: readonly unknown[], read: (one: unknown) => T | null): readonly T[] | null {
  const out = given.map(read);
  return out.length === 0 || out.includes(null) ? null : (out as T[]);
}

/** What is left of the writing a card has room for. */
interface Room {
  letters: number;
  points: number;
}

function markOf(given: unknown, room: Room): CardMark | null {
  const mark = record(given);
  if (mark["as"] === "words" && typeof mark["text"] === "string") {
    const text = headOf(
      mark["text"].slice(0, DRAWN.letters).replace(/\s+/gu, " ").trim(),
      room.letters,
    );
    const at = pointOf(mark["x"], mark["y"]);
    const size = held(mark["size"], DRAWN.size);
    const ink = all(listOf(mark["ink"], DRAWN.stops), inkOf);
    if (text === "" || at === null || size === null || ink === null) return null;
    room.letters -= text.length;
    return { as: "words", text, x: at[0], y: at[1], size, ink };
  }
  if (mark["as"] === "stroke") {
    const points = all(listOf(mark["points"], room.points), (point) => {
      const [x, y] = listOf(point, 2);
      return pointOf(x, y);
    });
    const width = held(mark["width"], DRAWN.width);
    const ink = inkOf(mark["ink"]);
    if (points === null || points.length < 2 || width === null || ink === null) return null;
    room.points -= points.length;
    return { as: "stroke", points, width, ink };
  }
  return null;
}

function bloomOf(given: unknown): CardBloom | null {
  const bloom = record(given);
  const at = pointOf(bloom["x"], bloom["y"]);
  const hues = listOf(bloom["hues"], DRAWN.hues).flatMap((one) => {
    const { angle, colour } = record(one);
    const [turn, ink] = [held(angle, [-3600, 3600]), inkOf(colour)];
    return turn === null || ink === null ? [] : [{ angle: turn, colour: ink }];
  });
  return at === null || hues.length === 0 ? null : { x: at[0], y: at[1], hues };
}

/** A kind's drawing as a card keeps it: a copy, each mark read or left out; null where none is left to write. It may throw,
 * as whatever reads a plugin's object may. */
export function readDrawing(given: unknown): CardDrawing | null {
  const drawing = record(given);
  const room: Room = { letters: DRAWN.letters, points: DRAWN.points };
  const marks = listOf(drawing["marks"], DRAWN.marks).flatMap((one) => markOf(one, room) ?? []);
  if (marks.length === 0) return null;
  const bloom = bloomOf(drawing["bloom"]);
  return bloom === null ? { marks } : { marks, bloom };
}

// ── As it is written ────────────────────────────────────────────────────────

export const cssOf = (ink: RGB): string =>
  `rgb(${ink.map((channel) => Math.round(channel * 255)).join(" ")})`;

/** The ink part of the way along words whose ink runs through several. */
function inkAt(stops: readonly RGB[], share: number): RGB {
  const at = Math.min(1, Math.max(0, share)) * (stops.length - 1);
  const from = Math.floor(at);
  const a = stops[from] as RGB;
  const b = stops[from + 1] ?? a;
  return [0, 1, 2].map(
    (c) => (a[c] as number) + ((b[c] as number) - (a[c] as number)) * (at - from),
  ) as unknown as RGB;
}

/** When the pen writes a thing, seconds from the card's being picked up, and how long it takes over it. */
export interface PenTime {
  readonly at: number;
  readonly takes: number;
}

/** One mark as it is drawn. */
export type Written =
  | {
      readonly as: "words";
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly letters: ReadonlyArray<{
        readonly letter: InkLetter;
        readonly ink: string;
        readonly pen: PenTime;
      }>;
    }
  | {
      readonly as: "stroke";
      readonly d: string;
      readonly width: number;
      readonly ink: string;
      readonly pen: PenTime;
    };

/** Picked up, the pen writes a card in this long, seconds, whatever it holds: quick at first, then settling (`ease`). */
export const PEN = { whole: 2.6, ease: 1.6, stroke: 5 } as const;

const hundredth = (value: number): number => Math.round(value * 100) / 100;

/** The drawing laid in the desk's hand, each letter and each stroke in its place and at its moment: the pen takes a letter's
 * time over a letter and `PEN.stroke` of them over a stroke. */
export function writtenOf(marks: readonly CardMark[], metrics: HandMetrics): readonly Written[] {
  const lines = marks.map((mark, at) =>
    mark.as === "words" ? handLine(mark.text, mark.size, metrics, at) : null,
  );
  const whole = lines.reduce((sum, line) => sum + (line?.letters.length ?? PEN.stroke), 0);
  const moment = (share: number): number =>
    PEN.whole * (1 - Math.max(0, 1 - share / whole) ** (1 / PEN.ease));
  let done = 0;
  return marks.map((mark, index): Written => {
    if (mark.as === "words") {
      const { letters, width } = lines[index] as NonNullable<(typeof lines)[number]>;
      return {
        as: "words",
        x: hundredth(mark.x),
        y: hundredth(mark.y),
        size: hundredth(mark.size),
        letters: letters.map((letter) => {
          const at = moment(done);
          done += 1;
          return {
            letter,
            ink: cssOf(inkAt(mark.ink, letter.x / width + 0.5)),
            pen: { at, takes: HAND.wipeMs / 1000 },
          };
        }),
      };
    }
    const at = moment(done);
    done += PEN.stroke;
    return {
      as: "stroke",
      d: `M${mark.points.map(([x, y]) => `${hundredth(x)} ${hundredth(y)}`).join("L")}`,
      width: hundredth(mark.width),
      ink: cssOf(mark.ink),
      pen: { at, takes: moment(done) - at },
    };
  });
}

/** The bloom as one sweep round its middle: each hue at its own direction, blending into the next, with no seam. */
export function sweepOf({ x, y, hues }: CardBloom): string {
  const turned = hues
    .map(({ angle, colour }) => ({ angle: ((angle % 360) + 360) % 360, colour }))
    .sort((a, b) => a.angle - b.angle);
  const first = turned[0]?.angle ?? 0;
  const stops = turned.map(
    ({ angle, colour }) => `${cssOf(colour)} ${hundredth(angle - first)}deg`,
  );
  // CSS turns from the top, the drawing from the right
  return `conic-gradient(from ${hundredth(first + 90)}deg at ${hundredth(x)}px ${hundredth(y)}px in oklab, ${stops.join(", ")}, ${cssOf(turned[0]?.colour ?? [1, 1, 1])} 360deg)`;
}
