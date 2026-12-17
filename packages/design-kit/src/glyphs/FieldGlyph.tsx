// The chrome's glyph — DESIGN.md §13. One drawing per meaning, in a 24-unit box,
// painted in `currentColor` and nothing else; the host says the size and the
// colour, the way it says them for text. Turns and the flip are the only
// variation of a drawing: a chevron is drawn pointing right, redo is undo
// flipped. A glyph may also wear the hop badge, the jump to the place it names
// (JC-D1 (c), 2026-12-04), drawn opened where the badge sits (`hopBody`).
import { type CSSProperties, createElement, type ReactElement } from "react";
import { GLYPHS, type GlyphName, type GlyphShape } from "./data";
import { type GlyphBadge, type GlyphTurn, HOP_BADGE, hopBody } from "./svg";

// A quarter turn's type is defined in svg.ts, the glyphs' DOM leaf, which reaches no .tsx (item 570,
// 2026-11-19); it is re-exported here, where it stood until then. The badge's beside it.
export type { GlyphBadge, GlyphTurn };

export interface FieldGlyphProps {
  readonly name: GlyphName;
  /** The rendered box in CSS px; the 24-unit drawing scales to it. */
  readonly size?: number;
  /** Quarter turns clockwise. */
  readonly turn?: GlyphTurn;
  /** Mirror left to right. */
  readonly flip?: boolean;
  /** A badge it wears: `hop`, the jump to the place the glyph names (DESIGN.md §13, the hop badge). */
  readonly badge?: GlyphBadge;
  /** Give a glyph that stands alone its name; inside a labelled control leave it
   * out and the glyph is decorative (`aria-hidden`). */
  readonly label?: string;
  readonly className?: string;
  readonly style?: CSSProperties;
}

const shape = (s: GlyphShape, key: number): ReactElement => createElement(s[0], { ...s[1], key });

export function FieldGlyph({
  name,
  size = 20,
  turn = 0,
  flip = false,
  badge,
  label,
  className,
  style,
}: FieldGlyphProps): ReactElement {
  const drawing = badge === "hop" ? hopBody(name) : GLYPHS[name];
  const stroke = badge === "hop" ? HOP_BADGE.stroke : 2;
  const transforms: string[] = [];
  if (flip) transforms.push("matrix(-1 0 0 1 24 0)");
  if (turn !== 0) transforms.push(`rotate(${turn} 12 12)`);
  const body =
    drawing.kind === "hardware" ? (
      <path fill="currentColor" fillRule="evenodd" d={drawing.d} />
    ) : (
      <g transform={drawing.transform}>
        {drawing.strokes.length > 0 && (
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {drawing.strokes.map(shape)}
          </g>
        )}
        {drawing.fills.length > 0 && <g fill="currentColor">{drawing.fills.map(shape)}</g>}
      </g>
    );
  return (
    <svg
      className={className === undefined ? "vf-glyph" : `vf-glyph ${className}`}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={label === undefined ? undefined : "img"}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      data-glyph={name}
      data-badge={badge}
    >
      {badge === "hop" ? (
        <>
          <g transform={HOP_BADGE.transform}>
            {transforms.length > 0 ? <g transform={transforms.join(" ")}>{body}</g> : body}
          </g>
          <path fill="currentColor" fillRule="evenodd" d={HOP_BADGE.d} />
        </>
      ) : transforms.length > 0 ? (
        <g transform={transforms.join(" ")}>{body}</g>
      ) : (
        body
      )}
    </svg>
  );
}
