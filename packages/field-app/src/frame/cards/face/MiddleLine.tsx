import type { ReactElement } from "react";
import { CARD_H } from "../cards-model";

/** A line of a card's middle column (`MIDDLE`): centred, its foot its baseline. `as` is how it is set: an agent's title, a
 * terminal's or a spark's name, where it works, what runs it. */
export function MiddleLine({
  as,
  baseline,
  px,
  children,
}: {
  readonly as: "title" | "name" | "place" | "run";
  readonly baseline: number;
  readonly px?: number;
  readonly children: string;
}): ReactElement {
  return (
    <p
      className="vf-card-line"
      data-line={as}
      style={{ bottom: CARD_H - baseline, ...(px === undefined ? {} : { fontSize: px }) }}
    >
      {children}
    </p>
  );
}
