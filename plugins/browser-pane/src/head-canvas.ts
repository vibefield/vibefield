// THE HEAD'S ENGRAVING, DRAWN (BROWSER.md §4; the prototype's lab/browser-band.ts `drawBand`, moved) — what is cut into
// the clear glass at the head of a pane, rasterised by Canvas 2D (the desk's text stack: design-015 §6.1 — the
// platform's shaping and fonts, laid into a texture) and laid over the head by the pass, which frosts the glass wherever
// the raster says. Drawn in the pane's own world units under one transform, at the band ladder's density (head.ts
// `bandFor`), so it is crisp at any zoom and re-made only when what it says or the band changes — never per frame.
//
// It is ENGRAVED, as a laser engraves acrylic: back ‹ and forward › (a hairline where there is nowhere to go), reload ↻
// (✕ while loading), the viewport at the right — the dev browser's size readout, which is also what a resize reads — and
// the ADDRESS FIELD: a capsule frosted whole, the address cut back out of it to clear glass, so the letters are the mat
// seen through the pane (PT-5b: and, where the page shown is a photograph of it, the REST MARK — two short bars cut at
// the capsule's leading end). One thing is PRINTED, in colour, on the capsule: a live page's favicon (PT-4: its bytes from
// the host's face, decoded here once a key); a page with none carries the GENERIC mark, a small globe ENGRAVED in the
// favicon's place. A narrow pane (a phone's) carries the capsule alone. PK-3 (2026-12-16): AT REST a pane with no address yet
// has NOTHING cut in its head — no address, no prompt, no size readout, no "Muted" — but the hover's hint, which stands in
// the address's empty place; in hand its capsule carries the prompt.
//
// THE SERVICE (PT-1 ruling 8): the plugin's DOM half lends `headRaster()` under `HEAD_RASTER` wherever the platform has
// an OffscreenCanvas (the product's renderer); the same `drawHead` makes the committed raster a Node still draws
// (scripts/make-head-still.ts), on a Node canvas.
//
// BP-S5a (2026-11-27) — A BROWSER PROFILE'S BADGE (BP-D20 A): a capsule LEADING the address, the profile's name in it and
// its light's dot before the name. It is not engraved: it is a display under the slab, which the shader draws from the
// record (where it lies, its light) and from its name's MASKS, which the raster carries in its engraving rows' colour
// channels (`badgeMasks`). Where it stands (DESIGN.md §8 "A pane's browser profile"): at rest it leads the centred address
// group, the host cut with … to make room; in hand it stands outside the capsule's left end, its name cut to the room the
// forward chevron leaves it; on a narrow (a phone's) head it leads the field — in hand that is the capsule, whose frost is
// cut away over it. Never while the capsule says something else for a moment, or the hover's hint stands in for the
// address (a narrow head's, a bare one's): those stand alone.

import { PROMPT } from "./address";
import {
  engraveSplit,
  faviconId,
  GENERIC_FAVICON,
  GUTTER,
  type HeadRaster,
  type HeadState,
  headSize,
  type PageFavicon,
} from "./head";
import { BADGE_CUT, type BadgePlace, BROWSER, bandLayout, type PaneShape } from "./law";
import type { HeadBitmap } from "./layout";
import { drawNotice, drawReadout, type NoticeContext, noticeBytes } from "./notice-canvas";

const SANS = `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif`;
const MONO = `ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace`;

/** The Canvas 2D a head is drawn with — the browser's OffscreenCanvas's, or a Node canvas's (the maker script's). */
export type HeadContext = Pick<
  OffscreenCanvasRenderingContext2D,
  | "setTransform"
  | "clearRect"
  | "beginPath"
  | "moveTo"
  | "lineTo"
  | "stroke"
  | "roundRect"
  | "fill"
  | "arc"
  | "ellipse"
  | "closePath"
  | "measureText"
  | "fillText"
  | "save"
  | "restore"
  | "clip"
  | "drawImage"
  | "getImageData"
> & {
  globalCompositeOperation: string;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
  lineWidth: number;
  font: string;
  textBaseline: CanvasTextBaseline;
  textAlign: CanvasTextAlign;
};

/** A canvas a head is drawn on: resized to fit, its 2D context. */
export interface HeadCanvas {
  width: number;
  height: number;
}

/** BP-S5a — a badge as the head laid it: its place (the pane's frame), and its name as cut, where it is written (its start u,
 * its middle v) — what its masks are drawn from (`badgeMasks`). */
export interface LaidBadge extends BadgePlace {
  readonly text: string;
  readonly at: readonly [number, number];
}

/**
 * BP-S5a — a badge's name measured and cut, at its size and weight (the context's font is left the badge's): cut with … past
 * `BADGE_CUT.max`, or past what `room` — the whole badge's, world units — leaves the name; and the badge's width. Undefined
 * when not even a letter and … has room. Cut by code point, so no surrogate pair is split.
 */
export function cutBadge(
  ctx: Pick<HeadContext, "measureText" | "font">,
  name: string,
  mm: number,
  room: number,
): { readonly text: string; readonly w: number } | undefined {
  const frame = (BADGE_CUT.padDot + BADGE_CUT.dot + BADGE_CUT.dotGap + BADGE_CUT.pad) * mm;
  const max = Math.min(BADGE_CUT.max * mm, room - frame);
  ctx.font = `600 ${BADGE_CUT.size * mm}px ${SANS}`;
  const width = (s: string): number => ctx.measureText(s).width;
  let text = name;
  if (width(text) > max) {
    const chars = [...name];
    while (chars.length > 1 && width(`${chars.join("")}…`) > max) chars.pop();
    text = `${chars.join("")}…`;
  }
  const tw = width(text);
  return tw > max ? undefined : { text, w: frame + tw };
}

/** Cut a pane's head into `canvas` (resized to fit) at `tpu` texels per world unit; `favicon` is the print's picture, or null
 * — and a head that says the GENERIC mark (`st.favicon`) has a globe engraved where the picture would be printed. BP-S5a: a
 * head that wears a badge answers where it laid it. */
export function drawHead(
  canvas: HeadCanvas,
  ctx: HeadContext,
  S: PaneShape,
  st: HeadState,
  tpu: number,
  favicon: CanvasImageSource | null,
): { readonly width: number; readonly height: number; readonly badge?: LaidBadge } {
  const L = bandLayout(S);
  const hx = S.half[0];
  const top = -S.half[1];
  const { width, half, height } = headSize(S, tpu);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, width, height);
  const mm = L.glyph / 4.2;
  // the engraving: coverage in alpha, the pane's own frame
  const sx = width / (2 * hx);
  const sy = half / (S.band - top);
  ctx.setTransform(sx, 0, 0, sy, hx * sx, -top * sy);
  ctx.strokeStyle = "white";
  ctx.fillStyle = "white";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const chevron = (c: readonly [number, number], dir: -1 | 1, on: boolean) => {
    ctx.globalAlpha = on ? 1 : 0.34;
    ctx.lineWidth = 0.42 * mm;
    ctx.beginPath();
    ctx.moveTo(c[0] - dir * 0.66 * mm, c[1] - 1.3 * mm);
    ctx.lineTo(c[0] + dir * 0.66 * mm, c[1]);
    ctx.lineTo(c[0] - dir * 0.66 * mm, c[1] + 1.3 * mm);
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  const active = st.interactive === true;
  if (active && L.back) chevron(L.back, -1, st.canBack);
  if (active && L.forward) chevron(L.forward, 1, st.canForward);

  // the address field: a capsule frosted whole
  const [cx, cy, chx, chy] =
    !active && L.compact ? [0, L.cy, S.half[0] - S.border, L.address[3]] : L.address;
  if (active) {
    ctx.beginPath();
    ctx.roundRect(cx - chx, cy - chy, chx * 2, chy * 2, chy);
    ctx.fill();
  }

  if (active && L.reload) {
    // the reload sits at the capsule's end, cut back out of its frost
    const [x, y] = L.reload;
    ctx.globalCompositeOperation = active ? "destination-out" : "source-over";
    ctx.lineWidth = 0.36 * mm;
    ctx.beginPath();
    if (st.loading) {
      const r = 1.05 * mm;
      ctx.moveTo(x - r, y - r);
      ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r);
      ctx.lineTo(x - r, y + r);
      ctx.stroke();
    } else {
      const r = 1.18 * mm;
      const a0 = -Math.PI * 0.32;
      const a1 = Math.PI * 1.36;
      ctx.arc(x, y, r, a0, a1);
      ctx.stroke();
      const ax = x + r * Math.cos(a0);
      const ay = y + r * Math.sin(a0);
      ctx.beginPath();
      ctx.moveTo(ax + 0.98 * mm, ay - 0.05 * mm);
      ctx.lineTo(ax - 0.32 * mm, ay - 0.82 * mm);
      ctx.lineTo(ax - 0.12 * mm, ay + 0.66 * mm);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }

  // the address, cut back out of the capsule to clear glass: [lock] [favicon's place] address, centred clear of the reload
  const reserve = active && L.reload ? L.glyph * 1.25 : 0;
  // PT-5b — AT REST (the page shown is a photograph of it): two short bars cut at the capsule's leading end — on every
  // pane, a phone's too (its head carries the capsule alone); never while the capsule says something else
  const rest = st.rest === true && st.saying === undefined;
  if (rest) {
    const rx = cx - chx + 2.0 * mm;
    ctx.globalCompositeOperation = active ? "destination-out" : "source-over";
    ctx.lineWidth = 0.44 * mm;
    ctx.beginPath();
    ctx.moveTo(rx, cy - 0.82 * mm);
    ctx.lineTo(rx, cy + 0.82 * mm);
    ctx.moveTo(rx + 1.0 * mm, cy - 0.82 * mm);
    ctx.lineTo(rx + 1.0 * mm, cy + 0.82 * mm);
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
  }
  const left = cx - chx + 1.7 * mm + (rest ? 2.3 * mm : 0);
  const right = cx + chx - 1.7 * mm - reserve;
  const size = (active ? 3.6 : 2.5) * mm;
  // PT-5a: for a moment the capsule SAYS something instead (a download refused) — alone: no lock, no favicon
  const saying = st.saying !== undefined;
  if (saying) favicon = null;
  // PK-3 (2026-12-16) — a BARE head: at rest, with no address to cut, and not covered (a covered pane keeps its readout):
  // nothing is cut in it but the hover's hint
  const bare = !active && st.display === "" && st.covered !== true;
  // the hover's hint stands IN THE ADDRESS'S PLACE on a narrow head (a phone's: no room beside it) and on a bare one (PK-3:
  // the place is empty) — alone; on a wide head with an address it stands at the left, clear of it
  const hintInPlace = !active && (L.compact || bare) && st.hint === true;
  // the prompt asks for typing, so only a capsule in hand carries it: at rest a head with no address cuts nothing in its
  // place, and a covered pane (WO-5), never in hand, never does
  const text = hintInPlace
    ? "Double-click to browse"
    : (st.saying ?? (st.display || (active ? PROMPT : "")));
  if (hintInPlace) favicon = null;
  // BP-S5a — THE BADGE: the room it has (in hand on a wide head, from the forward chevron's reach to the capsule's end; else
  // the field's), its name cut to it, and where the address's field starts (after it, on a narrow head)
  const lead = BADGE_CUT.gap * mm;
  const outside = active && !L.compact;
  const reach = L.forward !== null ? L.forward[0] + L.glyph * 0.62 : -S.half[0] + S.border;
  const badge =
    st.badge === undefined || saying || hintInPlace
      ? undefined
      : cutBadge(ctx, st.badge.text, mm, outside ? cx - chx - lead - reach : right - left - lead);
  const from = badge !== undefined && L.compact ? left + badge.w + lead : left;
  ctx.font = `${st.display || saying ? 600 : 500} ${size}px ${SANS}`;
  ctx.textBaseline = "middle";
  const generic = !hintInPlace && !saying && favicon === null && st.favicon === GENERIC_FAVICON;
  const icon = favicon || generic ? 2.8 * mm : 0;
  const gap = favicon || generic ? 1.15 * mm : 0;
  const lock = !hintInPlace && !saying && st.secure && st.display ? 1.95 * mm : 0;
  // at rest on a wide head the badge LEADS the centred group: the group is centred with it, the host cut to make room
  const leads = badge !== undefined && !active && !L.compact ? badge.w + lead : 0;
  const room = right - from - icon - gap - lock - leads;
  let shown = text;
  if (ctx.measureText(shown).width > room) {
    while (shown.length > 1 && ctx.measureText(`${shown}…`).width > room)
      shown = shown.slice(0, -1);
    shown = `${shown}…`;
  }
  const tw = ctx.measureText(shown).width;
  let x = Math.max(from, (from + right) / 2 - (tw + icon + gap + lock + leads) / 2);
  let laid: LaidBadge | undefined;
  if (badge !== undefined) {
    const at = outside ? cx - chx - lead - badge.w : L.compact ? left : x;
    x += leads;
    const capH = L.address[3];
    const d = BADGE_CUT.dot * mm;
    laid = {
      cap: [at + badge.w / 2, cy, badge.w / 2, capH],
      dot: [at + BADGE_CUT.padDot * mm + d / 2, d / 2],
      text: badge.text,
      at: [at + (BADGE_CUT.padDot + BADGE_CUT.dot + BADGE_CUT.dotGap) * mm, cy + 0.08 * mm],
    };
    if (active && L.compact) {
      // in hand a narrow head's badge stands IN its capsule: the frost is cut away over it, clear glass over the display
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.roundRect(at, cy - capH, badge.w, 2 * capH, capH);
      ctx.fill();
    }
  }
  ctx.globalCompositeOperation = active ? "destination-out" : "source-over";
  if (lock) {
    ctx.lineWidth = 0.24 * mm;
    ctx.beginPath();
    ctx.arc(x + 0.56 * mm, cy - 0.34 * mm, 0.43 * mm, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(x, cy - 0.3 * mm, 1.12 * mm, 0.98 * mm, 0.18 * mm);
    ctx.fill();
    x += lock;
  }
  const iconAt = x;
  if (generic) {
    // the generic mark (PT-4): a globe cut out of the capsule's frost — its rim, a meridian, the equator
    const gx = iconAt + icon / 2;
    const r = 1.12 * mm;
    ctx.lineWidth = 0.22 * mm;
    ctx.beginPath();
    ctx.arc(gx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(gx, cy, r * 0.46, r, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gx - r, cy);
    ctx.lineTo(gx + r, cy);
    ctx.stroke();
  }
  if (icon) x += icon + gap;
  ctx.globalAlpha = st.display || saying ? 1 : 0.6;
  ctx.fillText(shown, x, cy + 0.08 * mm);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  if (st.hint === true && !active && !hintInPlace) {
    ctx.font = `500 ${2.0 * mm}px ${SANS}`;
    ctx.globalAlpha = 0.8;
    ctx.fillText(
      "Double-click to browse",
      -S.half[0] + S.border,
      cy + 0.08 * mm,
      Math.max(0, S.half[0] - S.border - chx - 3 * mm),
    );
    ctx.globalAlpha = 1;
  }
  if (st.muted && L.size !== null && !bare) {
    ctx.font = `500 ${1.8 * mm}px ${SANS}`;
    ctx.textAlign = "right";
    ctx.globalAlpha = 0.7;
    ctx.fillText("Muted", L.size - 24 * mm, cy + 0.08 * mm);
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
  }

  // the viewport, flush right, engraved: the dev browser's size readout (PK-3: none on a bare head at rest; a covered
  // pane's stays, its device travels)
  if (L.size !== null && !bare) {
    ctx.font = `500 ${2.0 * mm}px ${MONO}`;
    ctx.textAlign = "right";
    ctx.fillText(`${st.viewport[0]} × ${st.viewport[1]}`, L.size - 0.4 * mm, cy + 0.08 * mm);
    ctx.textAlign = "left";
  }

  // the print: the favicon, in colour, in the lower half
  if (favicon) {
    ctx.setTransform(sx, 0, 0, sy, hx * sx, half + GUTTER - top * sy);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(iconAt, cy - icon / 2, icon, icon, 0.6 * mm);
    ctx.clip();
    ctx.drawImage(favicon, iconAt, cy - icon / 2, icon, icon);
    ctx.restore();
  }
  return laid === undefined ? { width, height } : { width, height, badge: laid };
}

/** How far past its capsule a badge's masks reach (mm): past its name's bloom by night (3σ from a letter, and a letter
 * stands a pad inside the capsule). */
export const BADGE_MASK_MARGIN = 2.6;

/** A separable Gaussian blur of a coverage field, σ per axis in texels, its edges clamped (the field's margin is clear). */
function blurred(src: Float32Array, w: number, h: number, sx: number, sy: number): Float32Array {
  const pass = (from: Float32Array, sigma: number, along: "x" | "y"): Float32Array => {
    if (!(sigma > 0.05)) return from.slice();
    const r = Math.ceil(3 * sigma);
    const k = new Float32Array(2 * r + 1);
    let sum = 0;
    for (let i = -r; i <= r; i++) {
      k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
      sum += k[i + r] as number;
    }
    for (let i = 0; i < k.length; i++) k[i] = (k[i] as number) / sum;
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let a = 0;
        for (let i = -r; i <= r; i++) {
          const at =
            along === "x"
              ? y * w + Math.min(w - 1, Math.max(0, x + i))
              : Math.min(h - 1, Math.max(0, y + i)) * w + x;
          a += (from[at] as number) * (k[i + r] as number);
        }
        out[y * w + x] = a;
      }
    return out;
  };
  return pass(pass(src, sx, "x"), sy, "y");
}

/**
 * BP-S5a — A BADGE'S MASKS, laid into a drawn head's bitmap (its canvas is still the head's, read back): the name drawn alone,
 * white, at the head's density — so as crisp as its words at every band — and read back over the capsule and its margin. The
 * engraving rows' COLOUR channels then carry it (their alpha stays the engraving): R the name's coverage, G its bloom by day
 * (σ the law's day width), B by night (its night width); none outside that margin. The bitmap answers where the badge lies.
 */
export function badgeMasks(
  canvas: HeadCanvas,
  ctx: HeadContext,
  S: PaneShape,
  bitmap: HeadBitmap,
  laid: LaidBadge,
): HeadBitmap {
  const L = bandLayout(S);
  const mm = L.glyph / 4.2;
  const hx = S.half[0];
  const top = -S.half[1];
  const { width, h } = bitmap;
  const sx = width / (2 * hx);
  const sy = h / (S.band - top);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(sx, 0, 0, sy, hx * sx, -top * sy);
  ctx.fillStyle = "white";
  ctx.font = `600 ${BADGE_CUT.size * mm}px ${SANS}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(laid.text, laid.at[0], laid.at[1]);
  const [cu, cv, chx, chy] = laid.cap;
  const m = BADGE_MASK_MARGIN * mm;
  const clamp = (v: number, hi: number) => Math.min(Math.max(v, 0), hi);
  const x0 = clamp(Math.floor((cu - chx - m + hx) * sx), width);
  const x1 = clamp(Math.ceil((cu + chx + m + hx) * sx), width);
  const y0 = clamp(Math.floor((cv - chy - m - top) * sy), h);
  const y1 = clamp(Math.ceil((cv + chy + m - top) * sy), h);
  const W = x1 - x0;
  const H = y1 - y0;
  const bytes = new Uint8Array(bitmap.bytes);
  for (let i = 0; i < width * h; i++) {
    bytes[i * 4] = 0;
    bytes[i * 4 + 1] = 0;
    bytes[i * 4 + 2] = 0;
  }
  if (W > 0 && H > 0) {
    const data = ctx.getImageData(x0, y0, W, H).data;
    const cov = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) cov[i] = (data[i * 4 + 3] as number) / 255;
    const [day = 0.5, night = 0.8] = BROWSER.badge.sigma;
    const g = blurred(cov, W, H, day * mm * sx, day * mm * sy);
    const b = blurred(cov, W, H, night * mm * sx, night * mm * sy);
    const byte = (v: number) => Math.round(Math.min(Math.max(v, 0), 1) * 255);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const o = ((y0 + y) * width + x0 + x) * 4;
        bytes[o] = byte(cov[i] as number);
        bytes[o + 1] = byte(g[i] as number);
        bytes[o + 2] = byte(b[i] as number);
      }
  }
  return { ...bitmap, bytes, badge: { cap: laid.cap, dot: laid.dot } };
}

/** A drawn head read back as the pass lays it: premultiplied RGBA rows (the engraving's alpha and the print's colour), its split. */
export function headBitmap(
  ctx: Pick<HeadContext, "getImageData">,
  width: number,
  height: number,
): HeadBitmap {
  const data = ctx.getImageData(0, 0, width, height).data;
  const bytes = new Uint8Array(width * height * 4);
  for (let i = 0; i < bytes.length; i += 4) {
    const a = data[i + 3] as number;
    bytes[i] = Math.round(((data[i] as number) * a) / 255);
    bytes[i + 1] = Math.round(((data[i + 1] as number) * a) / 255);
    bytes[i + 2] = Math.round(((data[i + 2] as number) * a) / 255);
    bytes[i + 3] = a;
  }
  return { bytes, width, height, ...engraveSplit(height) };
}

/**
 * THE HEAD RASTER the DOM half lends (`HEAD_RASTER`): one reused OffscreenCanvas (read back often), the platform's
 * fonts; undefined where the platform has no OffscreenCanvas (Node — a still draws its committed raster instead).
 */
export function headRaster(
  decode: (favicon: PageFavicon) => Promise<CanvasImageSource> = decodeFavicon,
): HeadRaster | undefined {
  if (typeof OffscreenCanvas === "undefined") return undefined;
  const canvas = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx === null) return undefined;
  /** The notices' own canvas (a notice's block — made the first time a page fails, never the heads' small one resized). */
  let notices:
    | { readonly canvas: OffscreenCanvas; readonly ctx: OffscreenCanvasRenderingContext2D }
    | null
    | undefined;
  const pictures = createFaviconPictures(decode);
  const icon = (id: string | null): CanvasImageSource | null =>
    id === null ? null : pictures.byId(id);
  /** The notices' canvas, made the first time one is drawn (null: the platform gave no context). */
  const noticeCanvas = () => {
    if (notices === undefined) {
      const c = new OffscreenCanvas(1, 1);
      const cx = c.getContext("2d", { willReadFrequently: true });
      notices = cx === null ? null : { canvas: c, ctx: cx };
    }
    return notices;
  };
  return {
    raster(S, st, tpu) {
      const drawn = drawHead(canvas, ctx as HeadContext, S, st, tpu, icon(st.favicon));
      const bitmap = headBitmap(ctx as HeadContext, drawn.width, drawn.height);
      // BP-S5a: a badge's name's masks laid into its engraving rows' colour
      return drawn.badge === undefined
        ? bitmap
        : badgeMasks(canvas, ctx as HeadContext, S, bitmap, drawn.badge);
    },
    picture: pictures.offer,
    notice(spec) {
      const on = noticeCanvas();
      if (on === null) return undefined;
      const { width, height, block } = drawNotice(on.canvas, on.ctx as NoticeContext, spec);
      return {
        bytes: noticeBytes(on.ctx as NoticeContext, width, height),
        width,
        height,
        block,
      };
    },
    // WO-5 (2026-11-27): a covered pane's readout, on the notices' own canvas
    readout(spec) {
      const on = noticeCanvas();
      if (on === null) return undefined;
      const { width, height, block } = drawReadout(on.canvas, on.ctx as NoticeContext, spec);
      return {
        bytes: noticeBytes(on.ctx as NoticeContext, width, height),
        width,
        height,
        block,
      };
    },
  };
}

/** How many pages' pictures are kept decoded (the oldest goes first). */
export const FAVICON_PICTURES_MAX = 64;
/** What a page's own favicon's id begins with (head.ts `faviconId`). */
const FAVICON_ID = faviconId("");

/**
 * A page's favicon as a picture a canvas draws (PT-4): the platform's own decoder over the bytes — PNG, ICO, JPEG, GIF,
 * WebP — and, for what that refuses (an SVG), an image element over a `blob:` of them.
 */
export async function decodeFavicon(favicon: PageFavicon): Promise<CanvasImageSource> {
  const blob = new Blob([favicon.bytes as BlobPart], { type: favicon.type });
  try {
    return await createImageBitmap(blob);
  } catch {
    if (typeof Image === "undefined") throw new Error("the favicon could not be decoded");
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.decoding = "async";
      image.src = url;
      await image.decode();
      return image;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/**
 * The pages' favicons, decoded once a key (PT-4): `offer` answers whether a favicon's picture is ready to print — starting its
 * decode the first time it is offered and calling every waiter's `ready` once it is; one that cannot be read is never ready
 * (its head keeps the generic mark). `byId` is the picture a head's `faviconId(key)` names.
 */
export function createFaviconPictures(
  decode: (favicon: PageFavicon) => Promise<CanvasImageSource>,
): {
  offer(favicon: PageFavicon, ready: () => void): boolean;
  byId(id: string): CanvasImageSource | null;
} {
  type Entry =
    | { readonly is: "decoding"; readonly waiting: Set<() => void> }
    | { readonly is: "ready"; readonly picture: CanvasImageSource }
    | { readonly is: "unreadable" };
  const entries = new Map<string, Entry>();
  return {
    offer(favicon, ready) {
      const had = entries.get(favicon.key);
      if (had?.is === "ready") return true;
      if (had?.is === "unreadable") return false;
      if (had?.is === "decoding") {
        had.waiting.add(ready);
        return false;
      }
      const waiting = new Set([ready]);
      const decoding: Entry = { is: "decoding", waiting };
      entries.set(favicon.key, decoding);
      // the oldest picture makes room (a Map keeps the order its keys were set in)
      for (const key of entries.keys()) {
        if (entries.size <= FAVICON_PICTURES_MAX) break;
        if (key !== favicon.key) entries.delete(key);
      }
      // (a decode that lands after its entry made room for newer ones is dropped: its page offers it again if it is still there)
      void decode(favicon).then(
        (picture) => {
          if (entries.get(favicon.key) !== decoding) return;
          entries.set(favicon.key, { is: "ready", picture });
          for (const tell of waiting) tell();
        },
        () => {
          if (entries.get(favicon.key) === decoding) entries.set(favicon.key, { is: "unreadable" });
        },
      );
      return false;
    },
    byId(id) {
      const entry = id.startsWith(FAVICON_ID)
        ? entries.get(id.slice(FAVICON_ID.length))
        : undefined;
      return entry?.is === "ready" ? entry.picture : null;
    },
  };
}
