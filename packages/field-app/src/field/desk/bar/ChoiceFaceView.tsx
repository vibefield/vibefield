import type { CSSProperties, ReactElement } from "react";
import type { ChoiceFace } from "./bar-choice";
import { KindGlyph } from "./KindGlyph";

/**
 * What a choice shows of itself (OM-D6, 2026-12-16; DESIGN.md §8 "An act that is a choice"), one drawing for the track, the button and
 * the menu's row: its paint in its act's shape — a dot, a highlighter's stripe, a vinyl's sheet — with the hand's 1px inner ring, or the
 * shape hollow where nothing is said; or its own glyph. The paint is the kind's own word (CSS), worn as `--vf-bar-swatch`; one of several
 * colours (a gradient: a wheel of inks, a clock's face) is drawn larger, so it reads.
 */
export function ChoiceFaceView({
  face,
  label,
}: {
  readonly face: ChoiceFace;
  readonly label: string;
}): ReactElement {
  if (face.by === "glyph") return <KindGlyph glyph={face.glyph} label={label} />;
  return (
    <span
      className="vf-bar-paint"
      data-shape={face.shape}
      aria-hidden="true"
      {...(face.paint?.includes("gradient(") === true ? { "data-rich": "" } : {})}
      {...(face.paint === undefined
        ? { "data-hollow": "" }
        : { style: { "--vf-bar-swatch": face.paint } as CSSProperties })}
    />
  );
}
