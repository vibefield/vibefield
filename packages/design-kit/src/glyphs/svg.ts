// The same drawing as a standalone SVG string — what an export, a test and the
// phone's template assets read, so every plane draws one geometry. It is also the
// glyphs' DOM leaf (the kit's `./glyphs/svg` entry, item 570, 2026-11-19): it
// reaches no .tsx, so a plugin with no `jsx` draws §13 through
// `@vibefield/plugin-sdk/ui-dom`.
import {
  GLYPHS,
  type GlyphDrawing,
  type GlyphName,
  type GlyphShape,
  type InstrumentGlyph,
} from "./data";

export { GLYPH_NAMES, type GlyphName } from "./data";

/** Quarter turns clockwise. Defined here, the DOM leaf, and re-exported by FieldGlyph.tsx (item 570, 2026-11-19). */
export type GlyphTurn = 0 | 90 | 180 | 270;

/** A badge a glyph may wear. `hop` is the jump's (JC-D1 (c), picked 2026-12-04; DESIGN.md §13, the hop badge). */
export type GlyphBadge = "hop";

/**
 * JC-D1 (c), 2026-12-04 (DESIGN.md §13, the hop badge): a place's own glyph worn as the jump to it. The glyph is drawn
 * at 0.78, lowered 4.2 into the box's lower left, its stroke 2 / 0.78 so it still draws the set's one 2-unit stroke;
 * on its shoulder a solid disc (r 5.5 at 18.3, 6) with an arrow knocked out of it. The disc and the arrow are ONE
 * evenodd path: the arrow is the outline of the 1.7 stroke `M15.4 6h5.8M18.7 3.5 21.2 6l-2.5 2.5` with round caps and
 * joins, so no mask draws it, and every plane draws the one geometry (§13: no masks, no filters). The place's glyph opens
 * where the disc sits, as `session`'s window opens where its dot sits: the ink is the host's and may be translucent
 * (the text inks are), so no mark of the drawing lies over another (2026-12-17, track HB).
 */
const HOP_BODIES = {
  /** `session`'s window ends its top at 12.5: its air to the disc (2.3) is the air its window keeps from its dot */
  session: {
    kind: "instrument",
    strokes: [["path", { d: "M11.5 19H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h6.5M7 9.5l3 2.5-3 2.5" }]],
    fills: [["circle", { cx: "18", cy: "18", r: "3.25" }]],
  },
  /** `message`'s bubble ends its top at 12.3 and its right side at 13: the same air to the disc (2.3), on both sides */
  message: {
    kind: "instrument",
    strokes: [["path", { d: "M20 13v1a2 2 0 0 1-2 2H9l-4.5 3.5V6a2 2 0 0 1 2-2h5.8" }]],
    fills: [],
  },
} as const satisfies Partial<Record<GlyphName, InstrumentGlyph>>;

/** A glyph as it is drawn under the hop badge: opened where the disc sits, or whole when it has no opened drawing. */
export function hopBody(name: GlyphName): GlyphDrawing {
  return name in HOP_BODIES ? HOP_BODIES[name as keyof typeof HOP_BODIES] : GLYPHS[name];
}

export const HOP_BADGE = {
  /** where the place's glyph sits under the badge */
  transform: "translate(0 4.2) scale(0.78)",
  /** its stroke there: 2 / 0.78, so it renders §13's 2 */
  stroke: 2.564,
  /** the disc, then the arrow's outline: evenodd knocks the arrow out */
  d: "M12.8 6a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0ZM15.4 5.15H19.148L18.099 4.101A0.85 0.85 0 0 1 19.301 2.899L21.801 5.399A0.85 0.85 0 0 1 21.801 6.601L19.301 9.101A0.85 0.85 0 0 1 18.099 7.899L19.148 6.85H15.4A0.85 0.85 0 0 1 15.4 5.15Z",
  /** the glyphs drawn opened under it */
  bodies: HOP_BODIES,
} as const;

export interface GlyphSvgOptions {
  readonly size?: number;
  readonly turn?: GlyphTurn;
  readonly flip?: boolean;
  /** The paint: `currentColor` by default; a template asset wants an opaque one. */
  readonly ink?: string;
  /** A badge the glyph wears (`hop`: the jump to the place it names). */
  readonly badge?: GlyphBadge;
}

const attrs = (a: Readonly<Record<string, string>>): string =>
  Object.entries(a)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join("");
const element = (s: GlyphShape): string => `<${s[0]}${attrs(s[1])}/>`;

export function glyphSvg(name: GlyphName, options: GlyphSvgOptions = {}): string {
  const { size = 24, turn = 0, flip = false, ink = "currentColor", badge } = options;
  const stroke = badge === "hop" ? HOP_BADGE.stroke : 2;
  const drawing = badge === "hop" ? hopBody(name) : GLYPHS[name];
  const transforms: string[] = [];
  if (flip) transforms.push("matrix(-1 0 0 1 24 0)");
  if (turn !== 0) transforms.push(`rotate(${turn} 12 12)`);
  let body: string;
  if (drawing.kind === "hardware") {
    body = `<path fill="${ink}" fill-rule="evenodd" d="${drawing.d}"/>`;
  } else {
    const strokes =
      drawing.strokes.length > 0
        ? `<g fill="none" stroke="${ink}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${drawing.strokes.map(element).join("")}</g>`
        : "";
    const fills =
      drawing.fills.length > 0 ? `<g fill="${ink}">${drawing.fills.map(element).join("")}</g>` : "";
    body =
      drawing.transform === undefined
        ? `${strokes}${fills}`
        : `<g transform="${drawing.transform}">${strokes}${fills}</g>`;
  }
  const turned =
    transforms.length > 0 ? `<g transform="${transforms.join(" ")}">${body}</g>` : body;
  const inner =
    badge === "hop"
      ? `<g transform="${HOP_BADGE.transform}">${turned}</g><path fill="${ink}" fill-rule="evenodd" d="${HOP_BADGE.d}"/>`
      : turned;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}">${inner}</svg>`;
}
