import type { HostPassState } from "@vibecook/ice/desk";
import { bezelOf } from "@vibefield/design-kit/glass";
import type { GlassShadow } from "../../../boot/splash/glass-look";
import { colourOf } from "../../../frame/cards/press/press-colours";

// THE GLASS IN THE DESK'S FRAME, ITS PURE PARTS (LG-2b, 2026-12-06; DESIGN.md §5 "The glass in the desk's frame"). What
// the pass and the carrier decide without a device or a document, so rows can hold each: the tokens a piece is read in
// (the lens's own, off the piece), the atlas's cells, the block the shader reads, and when a piece is carried at all —
// its facts, the page's items under it among them.

/** LG-2b (2026-12-06): the pass's own numbers. */
export const DESK_GLASS = {
  /** its name on the desk (a host's over pass): its faults are said under it */
  name: "glass",
  /** its pipelines' label */
  label: "over/glass",
  /** the most pieces it draws; a ninth wears the lens */
  most: 8,
  /** the desk kept round a piece in the atlas, CSS px: the frost's reach past the farthest read */
  margin: 16,
  /** the atlas's texels per device px each way: half the pixels */
  atlasScale: 0.5,
  /** the widest shelf of the atlas before the next, texels */
  shelf: 2048,
  /** the texels between two cells */
  gap: 2,
  /** the atlas's sides are whole multiples of this */
  grain: 64,
  /** the layers of the piece's shadow the shader draws (`--vf-glass-shadow` has three) */
  shadows: 4,
  /** how long a piece stays on its lens once nothing of the page stands under it any more, ms (LG-2b's ruling of
   * 2026-12-06): fifteen frames at 60 a second — a mark's chip grazing a piece's rim under a pan leaves and comes back
   * within a few frames, and each crossing back to the frame costs a lens let go and a desk frame, so it does not flap;
   * short enough that a piece is back in the frame (the cheaper glass) a quarter second after the page clears it */
  clearMs: 250,
} as const;

/** The floats of the block's head (the view, the atlas, the count) and of each piece. */
export const DESK_GLASS_HEAD = 12;
export const DESK_GLASS_PIECE = 56;
export const DESK_GLASS_FLOATS = DESK_GLASS_HEAD + DESK_GLASS.most * DESK_GLASS_PIECE;

/** A colour, 0 … 1 a channel as the page holds it (the canvas's own encoding), not premultiplied. */
export type DeskGlassRgba = readonly [number, number, number, number];

/** What a piece is drawn in, read off the piece's own tokens (DESIGN.md §5 "The numbers"), as the lens reads them. */
export interface DeskGlassTokens {
  /** `--vf-chrome-solid`, its alpha times `--vf-glass-tint` */
  readonly tint: DeskGlassRgba;
  readonly blur: number;
  readonly thickness: number;
  readonly bezel: number;
  readonly saturate: number;
  readonly brightness: number;
  /** the guard's luminances, null for `none` */
  readonly floor: number | null;
  readonly ceiling: number | null;
  readonly highlight: number;
  readonly shade: number;
  /** `--vf-glass-shadow`, its layers in CSS's order (the first listed lies over the second) */
  readonly shadows: readonly GlassShadow[];
}

/** A carried piece in one frame: its border box on the desk's canvas (CSS px from its top left), its corner as the
 * page draws it, and its tokens. */
export interface DeskGlassPiece {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly tokens: DeskGlassTokens;
}

/** The box a piece stands in, CSS px of the desk's canvas. */
export type DeskGlassBox = Pick<DeskGlassPiece, "x" | "y" | "width" | "height">;

/** The frame the pieces are drawn in: the desk's canvas in CSS px, and its pixels' size (`OverFrame.size`). */
export interface DeskGlassView {
  readonly width: number;
  readonly height: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
}

// ———————————————————————————————————————————————————————————————— the tokens

const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?$/u;
const LENGTH = /^(-?(?:\d+\.?\d*|\.\d+))(px)?$/u;

/** A plain number as a token spells one (a minified sheet drops the leading 0), or null. PURE. */
function plain(value: string): number | null {
  const text = value.trim();
  return NUMBER.test(text) ? Number(text) : null;
}

/** A length in px (`0` alone needs no unit), or null. PURE. */
function px(value: string): number | null {
  const m = LENGTH.exec(value.trim());
  if (m === null || (m[2] === undefined && Number(m[1]) !== 0)) return null;
  return Number(m[1]);
}

/** A percentage as a share, or null. PURE. */
function share(value: string): number | null {
  const text = value.trim();
  if (!text.endsWith("%")) return null;
  const number = plain(text.slice(0, -1));
  return number === null ? null : number / 100;
}

/** A luminance or `none`; undefined where it is neither. PURE. */
function guard(value: string): number | null | undefined {
  const text = value.trim();
  if (text === "none") return null;
  return plain(text) ?? undefined;
}

/** A list's or a layer's parts, split at `split` outside any parentheses. PURE. */
function topLevel(text: string, split: (c: string) => boolean): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at++) {
    const c = text[at] ?? "";
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (depth === 0 && split(c)) {
      parts.push(text.slice(from, at));
      from = at + 1;
    }
  }
  parts.push(text.slice(from));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

/** `--vf-glass-shadow` as tokens.css spells it, or as a minified sheet does (`#0000001a`, `.5px`): each layer an outer
 * shadow of a colour and two to four lengths. Nothing at all, an inset, a layer with no colour, or more layers than the
 * shader draws is null: the piece wears the lens. PURE. */
export function deskGlassShadowsOf(value: string): GlassShadow[] | null {
  const text = value.trim();
  if (text === "none") return [];
  if (text === "") return null;
  const layers = topLevel(text, (c) => c === ",");
  if (layers.length > DESK_GLASS.shadows) return null;
  const shadows: GlassShadow[] = [];
  for (const layer of layers) {
    let color: DeskGlassRgba | null = null;
    const lengths: number[] = [];
    for (const word of topLevel(layer, (c) => /\s/u.test(c))) {
      const length = px(word);
      if (length !== null) {
        lengths.push(length);
        continue;
      }
      // one colour a layer
      if (color !== null) return null;
      const colour = colourOf(word);
      if (colour === null) return null;
      color = [colour.rgb[0] / 255, colour.rgb[1] / 255, colour.rgb[2] / 255, colour.alpha];
    }
    if (color === null || lengths.length < 2 || lengths.length > 4) return null;
    const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
    if (blur < 0) return null;
    shadows.push({ color, x, y, blur, spread });
  }
  return shadows;
}

/** A piece's tokens, each read through `token` (the piece's computed style: an unregistered custom property as
 * written, a `var()` resolved), or null when any cannot be read: the piece wears the lens. PURE but for `token`. */
export function deskGlassTokensOf(token: (name: string) => string): DeskGlassTokens | null {
  const solid = colourOf(token("--vf-chrome-solid").trim());
  const tint = share(token("--vf-glass-tint"));
  const blur = px(token("--vf-glass-blur"));
  const thickness = px(token("--vf-glass-thickness"));
  const bezel = px(token("--vf-glass-bezel"));
  const saturate = plain(token("--vf-glass-saturate"));
  const brightness = plain(token("--vf-glass-brightness"));
  const floor = guard(token("--vf-glass-guard-floor"));
  const ceiling = guard(token("--vf-glass-guard-ceiling"));
  const highlight = plain(token("--vf-glass-highlight"));
  const shade = plain(token("--vf-glass-shade"));
  const shadows = deskGlassShadowsOf(token("--vf-glass-shadow"));
  if (
    solid === null ||
    tint === null ||
    blur === null ||
    blur < 0 ||
    thickness === null ||
    bezel === null ||
    saturate === null ||
    brightness === null ||
    floor === undefined ||
    ceiling === undefined ||
    highlight === null ||
    shade === null ||
    shadows === null
  )
    return null;
  const [r, g, b] = solid.rgb;
  return {
    tint: [r / 255, g / 255, b / 255, solid.alpha * Math.min(Math.max(tint, 0), 1)],
    blur,
    thickness,
    bezel,
    saturate,
    brightness,
    floor,
    ceiling,
    highlight,
    shade,
    shadows,
  };
}

/** A corner as the page computes it (`border-top-left-radius`: a length), or 0. PURE. */
export function deskGlassRadiusOf(value: string): number {
  return Math.max(px(value.trim().split(/\s+/u)[0] ?? "") ?? 0, 0);
}

// ———————————————————————————————————————————————————————————————— the atlas

/** A cell of the atlas, texels: where a piece's softened desk is kept. */
export interface DeskGlassCell {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The atlas's cells for these boxes at `dpr`, on shelves, and the least atlas that holds them (whole grains). PURE. */
export function deskGlassCells(
  boxes: readonly DeskGlassBox[],
  dpr: number,
): { readonly cells: readonly DeskGlassCell[]; readonly width: number; readonly height: number } {
  const z = dpr * DESK_GLASS.atlasScale;
  const { margin, gap, grain } = DESK_GLASS;
  const cells: DeskGlassCell[] = [];
  let x = 0;
  let y = 0;
  let shelf = 0;
  let widest = 0;
  for (const box of boxes) {
    const width = Math.max(1, Math.ceil((box.width + 2 * margin) * z));
    const height = Math.max(1, Math.ceil((box.height + 2 * margin) * z));
    if (x > 0 && x + width > DESK_GLASS.shelf) {
      x = 0;
      y += shelf + gap;
      shelf = 0;
    }
    cells.push({ x, y, width, height });
    widest = Math.max(widest, x + width);
    shelf = Math.max(shelf, height);
    x += width + gap;
  }
  const whole = (n: number): number => Math.max(grain, Math.ceil(n / grain) * grain);
  return { cells, width: whole(widest), height: whole(y + shelf) };
}

// ———————————————————————————————————————————————————————————————— the block

/** How far past a piece's box its quad reaches, CSS px: its farthest shadow (offset, spread and three of its σ) and a
 * pixel for the rim's edge. PURE. */
export function deskGlassReach(tokens: Pick<DeskGlassTokens, "shadows">): number {
  let reach = 1;
  for (const s of tokens.shadows) {
    reach = Math.max(
      reach,
      Math.max(Math.abs(s.x), Math.abs(s.y)) + Math.max(s.spread, 0) + 1.5 * s.blur + 1,
    );
  }
  return reach;
}

/** The corner a box is drawn with: held to half its shorter side, as CSS draws it. PURE. */
const cornerOf = (piece: DeskGlassBox & { readonly radius: number }): number =>
  Math.max(0, Math.min(piece.radius, piece.width / 2, piece.height / 2));

/**
 * The block the shader reads (`desk-glass-wgsl.ts`, `Glass`), for at most `DESK_GLASS.most` pieces, each in its cell of
 * an atlas `atlas.width × atlas.height` texels: the view (CSS px, and device px per CSS px each way), the atlas (its
 * size, texels per CSS px, the margin) and the count; then per piece its box (centre and half size), its cell, its shape
 * (the corner, the bezel it wears, the slab, the frost's σ), its tone (saturate, brightness, highlight, shade), its
 * guard (floor and ceiling, −1 for none; the quad's reach; the shadows' count), its tint, and each shadow's fall
 * (offset, σ = half its blur, spread; `cast` is a word WGSL keeps) and ink. Written into `out` and returned. PURE.
 */
export function packDeskGlass(
  pieces: readonly DeskGlassPiece[],
  cells: readonly DeskGlassCell[],
  view: DeskGlassView,
  atlas: { readonly width: number; readonly height: number },
  out: Float32Array<ArrayBuffer> = new Float32Array(DESK_GLASS_FLOATS),
): Float32Array<ArrayBuffer> {
  out.fill(0);
  const count = Math.min(pieces.length, cells.length, DESK_GLASS.most);
  const sx = view.width > 0 ? view.pixelWidth / view.width : 1;
  const sy = view.height > 0 ? view.pixelHeight / view.height : 1;
  out.set([view.width, view.height, sx, sy], 0);
  out.set([atlas.width, atlas.height, sx * DESK_GLASS.atlasScale, DESK_GLASS.margin], 4);
  out.set([count, 0, 0, 0], 8);
  for (let i = 0; i < count; i++) {
    const piece = pieces[i];
    const cell = cells[i];
    if (piece === undefined || cell === undefined) continue;
    const t = piece.tokens;
    const corner = cornerOf(piece);
    const shadows = t.shadows.slice(0, DESK_GLASS.shadows);
    const at = DESK_GLASS_HEAD + i * DESK_GLASS_PIECE;
    out.set(
      [
        piece.x + piece.width / 2,
        piece.y + piece.height / 2,
        piece.width / 2,
        piece.height / 2,
        cell.x,
        cell.y,
        cell.width,
        cell.height,
        corner,
        bezelOf(corner, t.bezel),
        t.thickness,
        t.blur,
        t.saturate,
        t.brightness,
        t.highlight,
        t.shade,
        t.floor ?? -1,
        t.ceiling ?? -1,
        deskGlassReach(t),
        shadows.length,
        ...t.tint,
      ],
      at,
    );
    for (const [k, s] of shadows.entries()) {
      out.set([s.x, s.y, s.blur / 2, s.spread], at + 24 + k * 4);
      out.set(s.color, at + 40 + k * 4);
    }
  }
  return out;
}

// ———————————————————————————————————————————————————————————————— when a piece is carried

/** The stamps the field sets on the scene (`.field-scene`) and the frame's box (`.field-recede`) that recede one of them
 * (styles/base.css, frame/peek.css; field.tsx stamps them): a sheet's 0.98 on the canvas (`data-sheet-open`; Plugins and
 * the Devices map over Canvas with it, `data-popup-recede`), a document loading's 0.992 and fade on it
 * (`data-doc-loading`), and the frame's pieces' 0.98 under the Peek, the New spark sheet, Plugins and the Devices map
 * (`data-peek-recede`). "true" stands; any other value is at rest. LG-2b (2026-12-06). */
export const DESK_GLASS_RECEDES = [
  "data-sheet-open",
  "data-popup-recede",
  "data-doc-loading",
  "data-peek-recede",
] as const;

/** A box that recedes the field or the frame's pieces, as the carrier reads it: its stamps, and whether a transition
 * or animation of its own is running. */
export interface DeskGlassRecedeBox {
  readonly stamp: (name: string) => string | null;
  readonly moving: boolean;
}

/** Nothing recedes or scales the field or the frame's pieces: every box's stamps at rest AND none of its own transitions
 * running — so the way out counts from the stamp (set in the task that starts it) and the way back ends only with the
 * box's last transition. PURE but for `stamp`. */
export function deskGlassRecedeAway(boxes: Iterable<DeskGlassRecedeBox>): boolean {
  for (const box of boxes) {
    if (box.moving) return false;
    if (DESK_GLASS_RECEDES.some((name) => box.stamp(name) === "true")) return false;
  }
  return true;
}

/** The facts a piece's carry is decided by (DESIGN.md §5 "When a piece wears it"). */
export interface DeskGlassFacts {
  /** Canvas is the view that shows */
  readonly canvasShown: boolean;
  /** no cover stands up, rising or falling */
  readonly coverAway: boolean;
  /** nothing recedes or scales the field or the frame's pieces, standing or on its way out or back (`deskGlassRecedeAway`) */
  readonly recedeAway: boolean;
  /** the desk mounted now, by its layer's status; null with none */
  readonly desk: "pending" | "ready" | "degraded" | "failed" | null;
  /** the pass's door; null before it is asked */
  readonly door: HostPassState | null;
  /** the window asks for reduced transparency */
  readonly reducedTransparency: boolean;
}

/** What the facts decide for every piece: carried, the lens for now, or the lens until the next mount. */
export type DeskGlassVerdict = "carry" | "lens" | "never";

/** Rule 3 (LG-2b, 2026-12-06) over its facts: a refused, struck or ended pass, or a desk that cannot draw, is the lens
 * for good; otherwise every fact must hold to carry. PURE. */
export function deskGlassVerdict(facts: DeskGlassFacts): DeskGlassVerdict {
  const { door, desk } = facts;
  if (door === "refused" || door === "struck" || door === "ended" || desk === "failed")
    return "never";
  if (!facts.canvasShown || !facts.coverAway || !facts.recedeAway || facts.reducedTransparency) {
    return "lens";
  }
  if (desk !== "ready" && desk !== "degraded") return "lens";
  return door === "ready" ? "carry" : "lens";
}

/** Something the page's layers placed over the canvas stands under the piece: its box, grown by the atlas's margin
 * (the frost's reach past the farthest read), meets a reported item's box. PURE. */
export function deskGlassUnder(
  box: DeskGlassBox,
  items: readonly DeskGlassBox[],
  grow: number = DESK_GLASS.margin,
): boolean {
  const x0 = box.x - grow;
  const y0 = box.y - grow;
  const x1 = box.x + box.width + grow;
  const y1 = box.y + box.height + grow;
  for (const item of items) {
    if (item.width <= 0 || item.height <= 0) continue;
    if (item.x < x1 && item.x + item.width > x0 && item.y < y1 && item.y + item.height > y0)
      return true;
  }
  return false;
}

/** One piece's page fact as last looked at: whether the page stood under it then, and the last time it was seen under
 * (or seen clear for the first time after). */
export interface DeskGlassClear {
  readonly under: boolean;
  readonly metAt: number;
}

/** A piece never yet under the page: clear since ever. */
export const DESK_GLASS_CLEAR: DeskGlassClear = { under: false, metAt: Number.NEGATIVE_INFINITY };

/** A look at a piece at `now`: under the page now (`deskGlassUnder`) or not. Under: the time is kept; clear after being
 * under: the clearing is dated now, so the wait counts from when it left, never from a stale sighting. PURE. */
export function deskGlassStepClear(
  was: DeskGlassClear,
  under: boolean,
  now: number,
): DeskGlassClear {
  if (under) return { under: true, metAt: now };
  if (was.under) return { under: false, metAt: now };
  return was;
}

/** Rule 3's page fact for a piece (LG-2b's ruling): nothing of the page under it, and nothing for `DESK_GLASS.clearMs`.
 * `askAt` is when it may be carried, while it waits; null when it is free now, or under the page (a report asks
 * again). PURE. */
export function deskGlassClearOf(
  clear: DeskGlassClear,
  now: number,
): { readonly free: boolean; readonly askAt: number | null } {
  if (clear.under) return { free: false, askAt: null };
  const at = clear.metAt + DESK_GLASS.clearMs;
  return now >= at ? { free: true, askAt: null } : { free: false, askAt: at };
}

/** A piece's border box lies wholly inside the desk's canvas. PURE. */
export function deskGlassInside(
  box: DeskGlassBox,
  canvas: Pick<DeskGlassView, "width" | "height">,
): boolean {
  return (
    box.width > 0 &&
    box.height > 0 &&
    box.x >= 0 &&
    box.y >= 0 &&
    box.x + box.width <= canvas.width &&
    box.y + box.height <= canvas.height
  );
}
