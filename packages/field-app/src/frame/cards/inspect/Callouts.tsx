import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { CSSProperties, ReactElement, Ref } from "react";
import { marksOf } from "../card-maker";
import type { Card } from "../cards-model";
import { TYPE_GLYPH } from "../type-glyphs";
import type { InspectLayout } from "./inspect-layout";
import { INSPECT_WORDS, markWords } from "./inspect-words";
import { calloutPicture, type LivePicture } from "./pictures";

/**
 * THE CALLOUTS (CF-D4 (a), 2026-12-16; DESIGN.md §8 "Picking one up"): down the left, one for each mark, the last mark's
 * the highest: its glyph and its name, its picture, and one line of what is handed over. Where the window does not hold
 * them they are a line of the marks' names under the card. To a reader, always the same list: each mark's whole
 * sentence, and nothing of what is drawn.
 */

export interface CalloutsProps {
  readonly card: Card;
  readonly layout: InspectLayout;
  /** the face whose pair is lit */
  readonly lit: string | null;
  readonly livePicture: LivePicture | undefined;
  readonly ref: Ref<HTMLUListElement>;
}

export function Callouts({ card, layout, lit, livePicture, ref }: CalloutsProps): ReactElement {
  const { tells, left, width, picture, tops } = layout;
  const marks = marksOf(card);
  const alone = tells === "names";
  const place = alone
    ? { left: layout.card.middle.x, top: layout.names }
    : { "--vf-inspect-picture": `${picture}px` };
  return (
    <ul
      ref={ref}
      className={alone ? "vf-card-inspect-names" : "vf-card-inspect-callouts"}
      aria-label={INSPECT_WORDS.marks}
      style={place as CSSProperties}
    >
      {card.faces.map((face, i) => {
        const words = markWords(card, face);
        const pip = marks[i];
        const at = alone ? {} : { left, top: tops[i], width, "--vf-inspect-k": i };
        const state =
          lit === face.id ? { "data-lit": "" } : lit !== null ? { "data-quiet": "" } : {};
        return (
          <li key={face.id} data-callout={face.id} style={at as CSSProperties} {...state}>
            <span className="sr-only">{words.said}</span>
            <div aria-hidden="true">
              <p className="vf-card-inspect-name">
                <FieldGlyph name={TYPE_GLYPH[pip?.type ?? face.type]} size={alone ? 14 : 17} />
                {face.label}
              </p>
              {tells === "pictures" && (
                <div className="vf-card-inspect-picture">
                  {calloutPicture({ card, face, width, livePicture })}
                </div>
              )}
              {!alone && <p className="vf-card-inspect-says">{words.line}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
