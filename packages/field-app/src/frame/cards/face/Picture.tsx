import { type ReactElement, useMemo, useState } from "react";
import { WINDOW } from "../card-fit";
import { pictureOutline } from "./picture-shape";

/** An image that a card draws, or null where there is none to draw: one not yet made, or one that will not load (a still
 * main no longer keeps). Never a broken image. */
export function CardImage({ src }: { readonly src: string }): ReactElement | null {
  const [broken, setBroken] = useState<string | null>(null);
  if (src === "" || broken === src) return null;
  return <img src={src} alt="" draggable={false} onError={() => setBroken(src)} />;
}

/** A PICTURE (DESIGN.md §8 "A card"): to 6.5 from every side, cut away round its marks. Until it draws, and in place of
 * one that cannot, its own ground. */
export function Picture({
  src,
  pips,
}: {
  readonly src: string;
  readonly pips: number;
}): ReactElement {
  const clipPath = useMemo(() => `path("${pictureOutline(pips)}")`, [pips]);
  const { left, top, width, height } = WINDOW;
  return (
    <div className="vf-card-picture" style={{ left, top, width, height, clipPath }}>
      <CardImage src={src} />
    </div>
  );
}
