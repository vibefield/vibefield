// THE START PAGE (PK-3, 2026-12-16; it replaces PT-1's sample landing page) — what a pane with no address yet shows
// (address.ts `hasNoAddress`): its screen dark, and in the middle ONE white globe, the kit's own glyph (DESIGN.md §13's
// `globe`). Nothing else, the same by day and by night and whatever the page's colour scheme: it is no web page, so it
// takes none. Made from arithmetic alone — no canvas, no font, no file, no PNG in the bundle — so every host (the
// product, the Node playground's Dawn still, the pegboard's and Plugins' specimen) makes the same bytes.
//
// The globe is drawn as a distance field: each texel's distance to the glyph's strokes (a circle, a line and two arcs on
// the kit's 24 grid), its coverage the stroke's over that texel — antialiased, white over black.

/** The longest side a page's still is drawn at, texels (a desktop's 1440 fits at a texel a CSS px). */
export const PAGE_TEXELS_MAX = 2048;

/** The texels a viewport's still is drawn at: a texel a CSS px, under the cap. */
export function pageTexels(viewport: readonly [number, number]): readonly [number, number] {
  const s = Math.min(1, PAGE_TEXELS_MAX / Math.max(viewport[0], viewport[1], 1));
  return [Math.max(1, Math.round(viewport[0] * s)), Math.max(1, Math.round(viewport[1] * s))];
}

/**
 * THE GLOBE on the kit's 24 grid (the design kit's glyph `globe`, said again here: a plugin imports the SDK alone, R10 —
 * test/start-page.test.ts holds the two equal): the rim, a circle r 8.5 about (12, 12); the equator `M3.5 12h17`; the two
 * meridians, `M12 3.5a13 13 0 0 1 0 17` and `M12 3.5a13 13 0 0 0 0 17` — arcs of radius 13 from pole to pole, bowed right
 * and left. Its strokes are 1 of the 24, with round ends.
 */
export const GLOBE = {
  centre: [12, 12],
  rim: 8.5,
  equator: [3.5, 20.5],
  poles: [3.5, 20.5],
  meridian: 13,
  stroke: 1,
} as const;

/** The globe's size on a page: its rim's diameter, the smaller of these shares of the page's height and width. */
export const GLOBE_SHARE = { height: 0.17, width: 0.26 } as const;

/** How far a meridian's centre lies from the polar axis (its chord, pole to pole, is 17 long). */
const MERIDIAN_OFFSET = Math.sqrt(
  GLOBE.meridian ** 2 - ((GLOBE.poles[1] - GLOBE.poles[0]) / 2) ** 2,
);

/** A point's distance to the meridian of radius 13 whose centre is (`cx`, 12) and which bows toward `bow` (±1). */
function meridianDistance(x: number, y: number, cx: number, bow: 1 | -1): number {
  const [, cy] = GLOBE.centre;
  const vx = x - cx;
  const vy = y - cy;
  const r = Math.hypot(vx, vy);
  // inside the arc's cone (the angles its two poles bound) the nearest point is on the arc; outside it, a pole
  if (vx * bow >= r * (MERIDIAN_OFFSET / GLOBE.meridian)) return Math.abs(r - GLOBE.meridian);
  return Math.min(
    Math.hypot(x - GLOBE.centre[0], y - GLOBE.poles[0]),
    Math.hypot(x - GLOBE.centre[0], y - GLOBE.poles[1]),
  );
}

/** A point's distance (grid units) to the globe's strokes' centre lines: the nearest of the rim, the equator, the meridians. */
export function globeDistance(x: number, y: number): number {
  const [cx, cy] = GLOBE.centre;
  const rim = Math.abs(Math.hypot(x - cx, y - cy) - GLOBE.rim);
  const ex = Math.min(Math.max(x, GLOBE.equator[0]), GLOBE.equator[1]);
  const equator = Math.hypot(x - ex, y - cy);
  return Math.min(
    rim,
    equator,
    meridianDistance(x, y, cx - MERIDIAN_OFFSET, 1),
    meridianDistance(x, y, cx + MERIDIAN_OFFSET, -1),
  );
}

/**
 * The start page, `texels` wide and high: sRGB rgba8, opaque, rows from the top — black, and the globe white in its middle
 * (its rim's diameter `GLOBE_SHARE` of the page), antialiased over a texel.
 */
export function startPage(texels: readonly [number, number]): Uint8Array<ArrayBuffer> {
  const [w, h] = texels;
  const bytes = new Uint8Array(w * h * 4);
  for (let i = 3; i < bytes.length; i += 4) bytes[i] = 255;
  // texels a grid unit: the rim's diameter (17 of the grid) is its share of the page
  const k = Math.min(h * GLOBE_SHARE.height, w * GLOBE_SHARE.width) / (2 * GLOBE.rim);
  const ox = w / 2 - GLOBE.centre[0] * k;
  const oy = h / 2 - GLOBE.centre[1] * k;
  // only the texels the strokes can reach: the rim's box, a stroke and a texel round it
  const reach = (GLOBE.rim + GLOBE.stroke) * k + 1;
  const x0 = Math.max(0, Math.floor(w / 2 - reach));
  const x1 = Math.min(w, Math.ceil(w / 2 + reach));
  const y0 = Math.max(0, Math.floor(h / 2 - reach));
  const y1 = Math.min(h, Math.ceil(h / 2 + reach));
  const half = GLOBE.stroke / 2;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const d = globeDistance((x + 0.5 - ox) / k, (y + 0.5 - oy) / k);
      // the stroke's edge, texels outside it (negative: inside), and the coverage over a texel
      const cov = Math.min(Math.max(0.5 - (d - half) * k, 0), 1);
      if (cov <= 0) continue;
      const v = Math.round(cov * 255);
      const i = (y * w + x) * 4;
      bytes[i] = v;
      bytes[i + 1] = v;
      bytes[i + 2] = v;
    }
  return bytes;
}
