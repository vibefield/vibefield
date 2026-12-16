import { SPARK_REST, SparkFace } from "@vibefield/design-kit/spark-face";
import type { CSSProperties, ReactElement } from "react";
import { useReducedMotion } from "../../../field/desk/bar/bar-motion";
import { nameOnCard } from "../card-fit";
import type { SparkSession } from "../cards-model";
import { HELD_SCALE } from "../inspect/held-fit";
import { MiddleLine } from "./MiddleLine";
import { MIDDLE } from "./middle";

/** The star's box, its points 25.4 from its middle: the free face's, whose radius is the box over 2.52. */
const STAR = 64;

/** A SPARK (DESIGN.md §8 "A card"): its star, free of its disc and at rest whatever the spark is doing, and its name, on
 * its own night. In the hand the star is a still. Held, it is alive, drawn at the held card's size over the hand's still,
 * which stands until it is; under reduced motion it is a still there too. */
export function SparkCard({
  session,
  held,
}: {
  readonly session: SparkSession;
  readonly held: boolean;
}): ReactElement {
  const still = useReducedMotion();
  const name = nameOnCard(session.name);
  const { seed } = session;
  return (
    <>
      <i
        className="vf-card-star"
        style={
          {
            left: MIDDLE.x - STAR / 2,
            top: MIDDLE.star - STAR / 2,
            width: STAR,
            height: STAR,
            "--card-held-scale": HELD_SCALE,
          } as CSSProperties
        }
      >
        {held && (
          <SparkFace
            className="vf-card-star-held"
            seed={seed}
            status={SPARK_REST}
            size={STAR * HELD_SCALE}
            framed={false}
            live={!still}
          />
        )}
        <SparkFace
          className="vf-card-star-still"
          seed={seed}
          status={SPARK_REST}
          size={STAR}
          framed={false}
        />
      </i>
      <MiddleLine as="name" baseline={MIDDLE.name} px={name.px}>
        {name.text}
      </MiddleLine>
    </>
  );
}
