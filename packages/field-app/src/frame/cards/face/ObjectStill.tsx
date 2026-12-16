import type { ReactElement } from "react";
import { CARD_H, CARD_W } from "../cards-model";
import { PIPS } from "./mark-row";
import { CardImage } from "./Picture";

/** The most a desk object's still ever takes of its card. */
const ROOM = { width: 106, height: 126 } as const;

export interface StillPlace {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** its corner's radius, px */
  readonly borderRadius: number;
}

/** Where an object's still lies: as large as its room takes it, in the middle of what the marks leave, its corner cut to
 * its own shape (`corner`, over its long side). PURE. */
export function stillPlace(
  still: { readonly width: number; readonly height: number },
  corner: number,
): StillPlace {
  const known = still.width > 0 && still.height > 0;
  const { width: w, height: h } = known ? still : { width: 1, height: 1 };
  const scale = Math.min(ROOM.width / w, ROOM.height / h);
  const width = w * scale;
  const height = h * scale;
  return {
    left: (CARD_W - width) / 2,
    top: (PIPS.foot + CARD_H - height) / 2,
    width,
    height,
    borderRadius: corner * Math.max(width, height),
  };
}

/** A DESK OBJECT (DESIGN.md §8 "A card"): its still, cut to its shape and lying on its kind's stock. */
export function ObjectStill({
  still,
  corner,
}: {
  readonly still: { readonly src: string; readonly width: number; readonly height: number };
  readonly corner: number;
}): ReactElement {
  return (
    <div className="vf-card-still" style={stillPlace(still, corner)}>
      <CardImage src={still.src} />
    </div>
  );
}
