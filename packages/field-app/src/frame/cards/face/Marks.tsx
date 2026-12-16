import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { ReactElement } from "react";
import { TYPE_GLYPH } from "../type-glyphs";
import { type MarkRow, PIPS, pipAt } from "./mark-row";

/** THE MARKS (CF-D2 (a), 2026-12-16; DESIGN.md §8 "A card"): a card's title, each kind it can be dealt as by its type's
 * glyph on a pip, in a row along its top, the first solid. Each says which face it stands for (`data-pip`): the inspect
 * draws its lines from them. */
export function Marks({ marks }: { readonly marks: MarkRow }): ReactElement {
  return (
    <>
      {marks.map((mark, index) => {
        const { x, y } = pipAt(index, marks.length);
        return (
          <i
            key={mark.face}
            className="vf-card-pip"
            data-pip={mark.face}
            style={{
              left: x - PIPS.size / 2,
              top: y - PIPS.size / 2,
              width: PIPS.size,
              height: PIPS.size,
            }}
          >
            <FieldGlyph name={TYPE_GLYPH[mark.type]} size={PIPS.glyph} />
          </i>
        );
      })}
    </>
  );
}
