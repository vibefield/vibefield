import type { CardBloom, CardDrawing } from "@vibefield/plugin-sdk/desk";
import { type CSSProperties, memo, type ReactElement, useMemo } from "react";
import { useReducedMotion } from "../../../field/desk/bar/bar-motion";
import { CARD_H, CARD_W } from "../cards-model";
import { type PenTime, sweepOf, type Written, writtenOf } from "./card-drawing";
import { HAND_SVG, HandLetter, spreadAt } from "./HandWords";
import { useHandMetrics } from "./hand-face";

/**
 * AN OBJECT THAT DRAWS ITS OWN CARD (CF, 2026-12-16; DESIGN.md §8 "A card"): its kind's marks written on its stock in the
 * desk's hand, and its colours blooming on the paper under them. At rest it is a still. Held, the pen writes it again, once:
 * each letter and each stroke is given its moment when the card is picked up and the stylesheet plays them, so no frame is
 * drawn here; under reduced motion it stands written.
 */
export const Drawing = memo(function Drawing({
  drawing,
  held,
}: {
  readonly drawing: CardDrawing;
  readonly held: boolean;
}): ReactElement {
  const metrics = useHandMetrics();
  const written = useMemo(
    () => (metrics === undefined ? [] : writtenOf(drawing.marks, metrics)),
    [metrics, drawing],
  );
  const reduced = useReducedMotion();
  return (
    <svg
      {...HAND_SVG}
      className="vf-card-drawing"
      aria-hidden="true"
      focusable="false"
      viewBox={`0 0 ${CARD_W} ${CARD_H}`}
      {...(held && !reduced ? { "data-writing": "" } : {})}
    >
      {written.map((mark, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a drawing's marks never change; their order is who they are
        <Mark key={index} mark={mark} />
      ))}
    </svg>
  );
});

function Mark({ mark }: { readonly mark: Written }): ReactElement {
  if (mark.as === "stroke") {
    return (
      <path
        d={mark.d}
        pathLength={1}
        fill="none"
        strokeWidth={mark.width}
        strokeLinecap="round"
        style={penned(mark.ink, mark.pen)}
      />
    );
  }
  return (
    <g
      transform={`translate(${mark.x} ${mark.y})`}
      fontSize={mark.size}
      strokeWidth={spreadAt(mark.size)}
    >
      {mark.letters.map(({ letter, ink, pen }) => (
        <HandLetter key={letter.index} letter={letter} style={penned(ink, pen)} />
      ))}
    </g>
  );
}

/** A mark's ink, and the moment the pen writes it, as the stylesheet reads them. */
const penned = (ink: string, { at, takes }: PenTime): CSSProperties =>
  ({
    color: ink,
    "--pen-at": `${at.toFixed(3)}s`,
    "--pen-for": `${takes.toFixed(3)}s`,
  }) as CSSProperties;

/** The object's colours, blooming round their middle on the paper: printed on the stock, under everything written. */
export function Bloom({ bloom }: { readonly bloom: CardBloom }): ReactElement {
  return (
    <i
      className="vf-card-drawn-bloom"
      aria-hidden="true"
      style={
        {
          backgroundImage: sweepOf(bloom),
          "--bloom-x": `${bloom.x}px`,
          "--bloom-y": `${bloom.y}px`,
        } as CSSProperties
      }
    />
  );
}
