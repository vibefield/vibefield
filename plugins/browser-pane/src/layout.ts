// The pane pass's GPU records, declared once (the prototype's src/browser/layout.ts, moved). `Pane` is one pane as drawn
// — `resolvePane`'s pose in 3D, its local eye, its shape in world units, its glass, its page's and its head's state, the
// lamp as it falls on it. `PaneUniforms` is the pass's knobs: the shadow's law, the glass and its frost, the glow, the
// panel's off colour, the cast colour and the environment the glass mirrors (the phone's — one sky over one desk). The
// camera, the light, the gobo, the night and the portal chain arrive in the slot's view block (`MatUniforms`), which the
// pass binds and never writes.
//
// What moved since the prototype: the EYE is the pane's own (`Pane.eye` — the photo's local eye, PT-1 ruling 3), no
// longer the knobs' one desk eye; the page's mip LEVEL is the shader's, from the slot's zoom (the record is camera-free:
// the desk reuses it across a pan and a zoom within the head's rung); the selection RING is gone (ICE D4a: the desk's
// marks draw the selection — a kind draws none of its own).

import {
  defineStruct,
  type Entity,
  type LiveFace,
  type LiveTexture,
  type RGB,
  type Sight,
} from "@vibefield/plugin-sdk/desk";
import {
  type BadgePlace,
  BROWSER,
  type BrowserLaw,
  bandLayout,
  MM,
  type PaneGeometry,
} from "./law";

export const Pane = defineStruct("Pane", [
  ["centre", "vec4f"], // the top face's centre xyz (world, z = its height), presence
  ["ex", "vec4f"], // the pane's x axis (unit, 3D), the outline's half width
  ["ey", "vec4f"], // its y axis (down its page), the outline's half height
  ["n", "vec4f"], // its normal, the slab's thickness
  ["eye", "vec4f"], // the pane's own eye: its foot x, y (world), its height; unused
  ["shape", "vec4f"], // the outline's corner, the page's corner, the arris's width, its fall
  ["page", "vec4f"], // the page: centre u, v, half extents
  ["band", "vec4f"], // the head's foot (v), the clear border's width, the head's glyph size, compact (0/1)
  ["cap", "vec4f"], // the address capsule: centre u, v, half extents
  ["tint", "vec4f"], // the glass's edge colour (sRGB — what a long path through it shows), the path it is measured over (world)
  ["screen", "vec4f"], // the page's texture: texels wide, high; its last level; on (0…1: a page in hand)
  ["screen2", "vec4f"], // unused; brightness (1: the page — less: a photograph of it, PT-5b); the glow's level; loading (0…1, < 0 = not loading)
  ["ink", "vec4f"], // the head's raster: on (0/1), the engraving's share of its rows, where the print's rows start (both 0…1), unused
  ["hover", "vec4f"], // a control under the pointer (in use — PT-3): its centre u, v, radius, presence (pressed > 1)
  ["light", "vec4f"], // toward the lamp (unit), the page's shadow alpha
  ["slope", "vec4f"], // the shadow's ground offset per unit of height xy, the foot's height, unused
  ["bounds", "vec4f"], // the quad: x0 y0 x1 y1 (world)
  ["notice", "vec4f"], // a failed page's NOTICE (PT-5b — its own texture, the words' block alone): centre u, v, half extents
  ["notice2", "vec4f"], // its texture: texels wide, high; its last level; on (0/1)
  ["badge", "vec4f"], // BP-S5a — a browser profile's BADGE, a display under the head (BP-D20 A): its capsule's centre u, v, half extents
  ["badgeDot", "vec4f"], // the dot its light is lit in: its centre u, its radius; unused ×2
  ["badgeLight", "vec4f"], // its light (sRGB — the profile's, DESIGN.md §2.11), on (0/1: off, every term the badge adds is none)
] as const);

export const PaneUniforms = defineStruct("PaneUniforms", [
  ["shade", "vec4f"], // the shadow's colour by day (sRGB — the mat's cast); unused
  ["shadow", "vec4f"], // σ at contact, σ per unit of height, the glass's own share, a wall's
  ["shadow2", "vec4f"], // the caustic's strength, its width (world), the contact's alpha, its σ
  ["glass", "vec4f"], // Fresnel head on, the glint's strength, its shininess, the canopy's height (world)
  ["glass2", "vec4f"], // the veil over a lit page, the panel's scatter, the page's level by night, by day
  ["optics", "vec4f"], // the index, world units per mm, the contact's reach (world), unused
  ["frost", "vec4f"], // albedo, the share let through, sheen, the ink's opacity
  ["frost2", "vec4f"], // the frost's grit, unused, the veil over the clear border, unused
  ["glow", "vec4f"], // the bloom's two weights, its two σ (world)
  ["glow2", "vec4f"], // the spill's strength, its σ (world), the edges' light, the frost's
  ["glow3", "vec4f"], // the halo's strength, its σ (world), the leak (the light an engraving shows behind a dark page), unused
  ["panelOff", "vec4f"], // a page's panel with nothing on it (sRGB)
  ["frostTint", "vec4f"], // sandblasted glass (sRGB)
  ["progress", "vec4f"], // the loading line (sRGB), its width (world)
  ["sky", "vec4f"], // the day's sky, mirrored
  ["leaves", "vec4f"], // the leaves against it
  ["room", "vec4f"], // the room's dim side
  ["nightSky", "vec4f"], // the Moon's sky
  ["nightLeaves", "vec4f"], // the canopy by night
  ["lamp", "vec4f"], // the lamp on a face: its fill, its cap; unused ×2
  ["env", "vec4f"], // the window round the lamp: its brightness (× the sky), its share by night; unused ×2
  ["badge", "vec4f"], // BP-S5a — a badge's lit name (sRGB, near-white), its bloom's share of its light
  ["badge2", "vec4f"], // the bloom's σ by day, by night (world), the share of the page's pool its light lays; unused
] as const);

/** The most panes one slot's pass draws (the record store grows to it). */
export const MAX_PANES = 256;

/** A glass's finish, parsed (theme.ts): the colour a long path through it shows, and that path (mm). */
export interface PaneFinish {
  readonly edge: RGB;
  readonly path: number;
}

/** The pane's colours as the knobs take them (theme.ts `paneLook`). */
export interface PaneLookValues {
  /** The colour a shadow casts on the mat by day — the desk's, read off the palette's `cast` role (ICE I46). */
  readonly cast: RGB;
  readonly panelOff: RGB;
  /** PT-5a: the ink of the words a failed page's film carries. */
  readonly notice: RGB;
  readonly frost: RGB;
  readonly progress: RGB;
  readonly sky: RGB;
  readonly leaves: RGB;
  readonly room: RGB;
  readonly nightSky: RGB;
  readonly nightLeaves: RGB;
  readonly finishes: Readonly<Record<string, PaneFinish>>;
  /** BP-S5a: a browser profile's badge — its name's light, and each profile's light by its id (DESIGN.md §2.11). */
  readonly badge: RGB;
  readonly lights: Readonly<Record<string, RGB>>;
}

/** What the page shows: a still the plugin draws (PK-3's start page) or a live page's texture (PT-2), its key and its texture's size — or nothing (the dark film). */
export interface PagePlan {
  /** Changes whenever the page's texels would: the generator's inputs. */
  readonly key: string;
  /** The texture's texels (`pageTexels` — a CSS px a texel, under the cap — for the start page). */
  readonly width: number;
  readonly height: number;
}

/**
 * A failed page's NOTICE (PT-5a ruling 3; PT-5b ruling 2 — its OWN texture in the pane's pass): the words' light over
 * black (notice-canvas.ts), of the words' BLOCK alone — the pass lays it as the pane's notice texture and the shader adds
 * its light over what the page shows there: the film, or the page's last still dimmed under it.
 */
export interface NoticePlan {
  /** What the raster depends on (notice.ts `noticeKey`) — a new key is a new raster. */
  readonly key: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
  /** The page's CSS viewport, and the block of it the texels cover (CSS px: centre x, y, half extents). */
  readonly viewport: readonly [number, number];
  readonly block: readonly [number, number, number, number];
}

/** A head raster's bitmap: its engraving (alpha) and print (premultiplied RGBA) halves, rows top-down (head.ts `engraveSplit`). */
export interface HeadBitmap {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
  /** The engraving's rows [0, h); the print's from `at`. */
  readonly h: number;
  readonly at: number;
  /**
   * BP-S5a — where the head laid a browser profile's badge (none: it wears none). The raster then carries the badge's name
   * in its engraving rows' COLOUR channels (the engraving keeps alpha): R the name's coverage, G its bloom by day, B by night
   * — none outside the badge's margin (head-canvas.ts `badgeMasks`).
   */
  readonly badge?: BadgePlace;
}

/** What the head says, and the raster that says it: the lent service's (the product's), or none — the pass lays its committed one. */
export interface HeadPlan {
  /** What the raster depends on (head.ts `headKey`) — a new key is a new raster. */
  readonly key: string;
  /** The service's raster, or undefined: the pass draws the committed raster when it is the one this key names, else no engraving. */
  readonly bitmap?: HeadBitmap | undefined;
  /** The committed raster this key names (still.ts), when there is one and no service raster. */
  readonly still?: string | undefined;
  /** The split the shader reads: the raster's height and its halves' rows. */
  readonly split?: { readonly height: number; readonly h: number; readonly at: number } | undefined;
  /** BP-S5a — where the raster laid the badge (its bitmap's, or the committed raster's), when the head wears one. */
  readonly badge?: BadgePlace | undefined;
}

/** One pane for the pass: its geometry, its glass, its page and its head, the knobs' look. */
export interface PaneInstance {
  readonly geometry: PaneGeometry;
  readonly finish: PaneFinish;
  readonly look: PaneLookValues;
  /** The page shown (null: none — the dark film), its brightness (1: the page; less: a PHOTOGRAPH of it — PT-5b, the
   * host's last still, never passed off as the page), loading (< 0 = not). */
  readonly page: PagePlan | null;
  readonly brightness: number;
  readonly loading: number;
  /** PT-5a/PT-5b — a failed page's words, over what the page shows (the film, or its still dimmed further). */
  readonly notice?: NoticePlan | undefined;
  readonly head: HeadPlan;
  /** A control under the pointer (in use — PT-3): its centre (the pane's frame), radius, presence. */
  readonly hover?:
    | { readonly u: number; readonly v: number; readonly r: number; readonly presence: number }
    | undefined;
  /**
   * PT-2 — the pane's LIVE page: its face (stable for the pane's life: the pass reads its texture at each prepare, so a frame
   * that lands redraws without a new record) and the sight the pass tells what it drew. Absent: the start page or the film.
   */
  readonly live?:
    | { readonly e: Entity; readonly face: LiveFace; readonly sight: Sight }
    | undefined;
  /**
   * BP-S5a — the pane wears a browser profile's BADGE: its light, the profile's (the look's value for its id; null — an id this
   * build does not know — its dot unlit). Where the head laid it is the head's (`head.badge`); a head with no raster wears none.
   */
  readonly badge?: { readonly light: RGB | null } | undefined;
}

/** A live page's plan: the face's texture as it stands — its size is what the shader's level reads (a new size remakes the record). */
export function livePlan(t: Pick<LiveTexture, "width" | "height" | "epoch">): PagePlan {
  return { key: `live|${t.epoch}|${t.width}x${t.height}`, width: t.width, height: t.height };
}

/** The levels of a texture `w × h` texels: its chain down to one texel. */
export const levelsOf = (w: number, h: number): number =>
  Math.floor(Math.log2(Math.max(w, h, 1))) + 1;

/**
 * The level the glow's colour is read at: the page some 24 texels across — coarse enough to be the colour of a region,
 * fine enough that one bright button does not tint a whole edge of the pane.
 */
export const glowLevel = (width: number): number => Math.max(Math.log2(Math.max(width, 1) / 24), 0);

export function paneValues(p: PaneInstance) {
  const G = p.geometry;
  const S = G.shape;
  const L = bandLayout(S);
  const h = p.hover;
  const page = p.page;
  const split = p.head.split;
  const inked = split !== undefined && (p.head.bitmap !== undefined || p.head.still !== undefined);
  // BP-S5a: a badge is drawn from the head's raster (its name's masks are there) — a head with none wears none
  const b = inked && p.badge !== undefined ? p.head.badge : undefined;
  const light = p.badge?.light ?? [0, 0, 0];
  return {
    centre: [G.centre[0], G.centre[1], G.centre[2], G.alpha],
    ex: [G.ex[0], G.ex[1], G.ex[2], S.half[0]],
    ey: [G.ey[0], G.ey[1], G.ey[2], S.half[1]],
    n: [G.n[0], G.n[1], G.n[2], S.thick],
    eye: [G.eye.ex, G.eye.ey, G.eye.h, 0],
    shape: [S.corner, S.pageCorner, S.rim[0], S.rim[1]],
    page: [S.page[0], S.page[1], S.page[2], S.page[3]],
    band: [S.band, S.border, L.glyph, L.compact ? 1 : 0],
    cap: [L.address[0], L.address[1], L.address[2], L.address[3]],
    tint: [p.finish.edge[0], p.finish.edge[1], p.finish.edge[2], p.finish.path * MM],
    screen:
      page === null
        ? [1, 1, 0, 0]
        : [page.width, page.height, levelsOf(page.width, page.height) - 1, 1],
    screen2: [0, p.brightness, glowLevel(page?.width ?? 1), p.loading],
    ink: inked ? [1, split.h / split.height, split.at / split.height, 0] : [0, 0, 0, 0],
    hover: h ? [h.u, h.v, h.r, h.presence] : [0, 0, 1, 0],
    light: [G.light[0], G.light[1], G.light[2], G.shadowAlpha],
    slope: [G.slope[0], G.slope[1], G.bottom, 0],
    bounds: [G.bounds.x0, G.bounds.y0, G.bounds.x1, G.bounds.y1],
    ...noticeValues(p),
    badge: b === undefined ? [0, 0, 0, 0] : [b.cap[0], b.cap[1], b.cap[2], b.cap[3]],
    badgeDot: b === undefined ? [0, 0, 0, 0] : [b.dot[0], b.dot[1], 0, 0],
    badgeLight: b === undefined ? [0, 0, 0, 0] : [light[0], light[1], light[2], 1],
  };
}

/** Where a notice lies in the pane's frame (the page's CSS px → its place on the face), and its texture's shape. */
function noticeValues(p: PaneInstance): { notice: number[]; notice2: number[] } {
  const n = p.notice;
  if (n === undefined) return { notice: [0, 0, 1, 1], notice2: [1, 1, 0, 0] };
  const [pu, pv, phx, phy] = p.geometry.shape.page;
  const [W, H] = n.viewport;
  const [cx, cy, hx, hy] = n.block;
  return {
    notice: [
      pu + (cx / W - 0.5) * 2 * phx,
      pv + (cy / H - 0.5) * 2 * phy,
      (hx / W) * 2 * phx,
      (hy / H) * 2 * phy,
    ],
    notice2: [n.width, n.height, levelsOf(n.width, n.height) - 1, 1],
  };
}

export function paneUniformValues(look: PaneLookValues, law: BrowserLaw = BROWSER) {
  const v = (c: RGB, w = 0) => [c[0], c[1], c[2], w];
  const sh = law.shadow;
  const g = law.glass;
  const gl = law.glow;
  const fr = law.frost;
  return {
    shade: v(look.cast),
    shadow: [sh.sigma0, sh.perUnit, sh.glass, sh.edge],
    shadow2: [sh.caustic, sh.causticWidth * MM, sh.contact.alpha, sh.contact.sigma],
    glass: [g.f0, g.glint, g.shininess, g.canopy],
    glass2: [g.veil, law.display.scatter, law.display.night, law.display.day],
    optics: [g.ior, MM, sh.contact.reach, 0],
    frost: [fr.albedo, fr.transmit, fr.sheen, fr.ink],
    frost2: [fr.grit, 0, g.clear, 0],
    glow: [gl.bloom[0] ?? 0, gl.bloom[1] ?? 0, (gl.sigma[0] ?? 1) * MM, (gl.sigma[1] ?? 1) * MM],
    glow2: [gl.spill, gl.spillSigma * MM, gl.edge, gl.frost],
    glow3: [gl.halo, gl.haloSigma * MM, gl.leak, 0],
    panelOff: v(look.panelOff),
    frostTint: v(look.frost),
    progress: v(look.progress, 0.55 * MM),
    sky: v(look.sky),
    leaves: v(look.leaves),
    room: v(look.room),
    nightSky: v(look.nightSky),
    nightLeaves: v(look.nightLeaves),
    lamp: [law.lamp.ambient, law.lamp.cap, 0, 0],
    env: [g.window, g.windowNight, 0, 0],
    badge: v(look.badge, law.badge.bloom),
    badge2: [(law.badge.sigma[0] ?? 0.5) * MM, (law.badge.sigma[1] ?? 0.8) * MM, law.badge.pool, 0],
  };
}
