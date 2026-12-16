// A FACE'S WORDS, DRAWN — rasterised by Canvas 2D as the pane's notice is (the desk's text stack: the platform's shaping and
// fonts), and lent by the phone's DOM half under `WORDS_RASTER` (object.ts). The raster is the words' LIGHT over black, opaque
// sRGB rgba8, of their BLOCK alone (notice.ts `noticeBlock`), at three texels a point: the pass lays it as the phone's notice
// texture and the shader adds its light over what the screen shows there (phone.wgsl `ph_face`).
//
// PK-4 (2026-12-16; MK-S6): an unset phone's MARK is drawn here too — the system font's own glyph, sized by the screen's width
// and centred on it — and only where that font holds it: a glyph it lacks is not drawn (the screen stays dark), never the box
// a font draws for a missing character.

import {
  isMark,
  isReadout,
  type NoticeBitmap,
  type NoticeMark,
  type NoticeReadout,
  type NoticeSpec,
  noticeBlock,
  noticeLayout,
  READOUT,
  readoutLayout,
  type WordsRaster,
} from "./notice";

/** The font stack a face's words are set in: the platform's system UI font (a Node canvas names the file it registered). */
const SANS = `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif`;

/** The Canvas 2D a face's words are drawn with — an OffscreenCanvas's (the product's), or a Node canvas's (a test's). */
export type WordsContext = Pick<
  OffscreenCanvasRenderingContext2D,
  | "setTransform"
  | "fillRect"
  | "beginPath"
  | "roundRect"
  | "stroke"
  | "measureText"
  | "fillText"
  | "getImageData"
> & {
  globalCompositeOperation: string;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  lineWidth: number;
  font: string;
  textBaseline: CanvasTextBaseline;
  textAlign: CanvasTextAlign;
  /** WO-5: the readout's tracking (a context that has none sets its words untracked) */
  letterSpacing?: string;
};

/** A canvas a face's words are drawn on: resized to their block. */
export interface WordsCanvas {
  width: number;
  height: number;
}

/** `text` broken at its spaces into at most `max` lines no wider than `width` — the last cut short with an ellipsis. */
export function wrapLines(
  measure: (s: string) => number,
  text: string,
  width: number,
  max: number,
): readonly string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  let i = 0;
  for (; i < words.length && lines.length < max; i++) {
    const word = words[i] ?? "";
    const next = line === "" ? word : `${line} ${word}`;
    if (line !== "" && measure(next) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (lines.length < max) {
    if (line !== "") lines.push(line);
    return lines;
  }
  // more words than lines: the last line carries the rest, cut to an ellipsis
  let last = [lines.pop() ?? "", line, ...words.slice(i)].filter((w) => w !== "").join(" ");
  if (measure(last) > width) {
    while (last.length > 1 && measure(`${last}…`) > width) last = last.slice(0, -1);
    last = `${last.trimEnd()}…`;
  }
  return [...lines, last];
}

/** `text` cut short with an ellipsis until `measure` says it is no wider than `width`. */
const cutTo = (measure: (s: string) => number, text: string, width: number): string => {
  if (measure(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && measure(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
};

/**
 * WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop") — a COVERED phone's readout drawn into `canvas`
 * (resized to its block's texels), light over black (notice.ts `READOUT`): "‹Mac› runs this" at 64 points on one line where
 * it fits, else the name over the verb, shrunk to fit no smaller than 24 (past it the name is cut short); the caption at
 * the phone's small size under them; the block's middle at 44% of the screen. Answers as `drawWords` does: its lines are
 * the words' lines.
 */
function drawReadout(
  canvas: WordsCanvas,
  ctx: WordsContext,
  n: NoticeSpec,
  r: NoticeReadout,
  family: string,
): Omit<NoticeBitmap, "bytes"> {
  const R = readoutLayout(n.points);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const wordsAt = (px: number): void => {
    ctx.font = `${READOUT.weight} ${px}px ${family}`;
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${READOUT.tracking * px}px`;
  };
  const measure = (s: string): number => ctx.measureText(s).width;
  // one line where it fits at its size; else the name over the verb, as large as the wider of them fits
  let size: number = READOUT.size;
  wordsAt(size);
  const whole = `${r.name} ${r.verb}`;
  const one = measure(whole) <= R.width;
  if (!one) {
    const wider = Math.max(measure(r.name), measure(r.verb));
    if (wider > R.width) size = Math.max(READOUT.floor, (size * R.width) / wider);
    wordsAt(size);
  }
  const name = one ? r.name : cutTo(measure, r.name, R.width);
  const lines = one ? 1 : 2;
  const space = one ? measure(`${name} `) : 0;
  const widths = one ? [measure(whole)] : [measure(name), measure(r.verb)];
  ctx.font = `${READOUT.captionWeight} ${R.small}px ${family}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  const caption = cutTo(measure, r.caption, R.width);
  const captionWidth = measure(caption);
  // the block: its lines, the gap, the caption — its middle at the anchor, held on the screen
  const lineHeight = size * READOUT.leading;
  const tall = lines * lineHeight + R.small * READOUT.gap + R.small * 1.2;
  const pad = R.small * 0.6;
  const top = Math.max(0, R.middle - tall / 2);
  const widest = Math.max(captionWidth, ...widths);
  const hx = Math.min(n.points[0] / 2, widest / 2 + pad);
  const bottom = Math.min(n.points[1], top + tall + pad);
  const lo = Math.max(0, top - pad);
  const block: readonly [number, number, number, number] = [
    R.cx,
    (lo + bottom) / 2,
    hx,
    (bottom - lo) / 2,
  ];
  const width = Math.max(1, Math.round(2 * block[2] * n.scale));
  const height = Math.max(1, Math.round(2 * block[3] * n.scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, width, height);
  const sx = width / (2 * block[2]);
  const sy = height / (2 * block[3]);
  ctx.setTransform(sx, 0, 0, sy, -(block[0] - block[2]) * sx, -(block[1] - block[3]) * sy);
  ctx.fillStyle = n.ink;
  ctx.textBaseline = "middle";
  wordsAt(size);
  if (one) {
    // the name and its verb on one line, centred as one: the name whole, the verb lighter
    const x0 = R.cx - (widths[0] ?? 0) / 2;
    ctx.textAlign = "left";
    ctx.fillText(name, x0, top + lineHeight / 2);
    ctx.globalAlpha = READOUT.verb;
    ctx.fillText(r.verb, x0 + space, top + lineHeight / 2);
  } else {
    ctx.textAlign = "center";
    ctx.fillText(name, R.cx, top + lineHeight / 2);
    ctx.globalAlpha = READOUT.verb;
    ctx.fillText(r.verb, R.cx, top + lineHeight * 1.5);
  }
  ctx.globalAlpha = READOUT.captionAlpha;
  ctx.textAlign = "center";
  ctx.font = `${READOUT.captionWeight} ${R.small}px ${family}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  ctx.fillText(caption, R.cx, top + lines * lineHeight + R.small * READOUT.gap + R.small * 0.6);
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  return { width, height, block, lines };
}

/** The size a mark's glyph is measured at, px (its ink scales with it). */
const MARK_PROBE = 100;

/** A character no font draws (the last of the private-use planes): the box a font gives what it does not hold. */
const UNHELD = String.fromCodePoint(0x10fffd);

/** The margin round a mark's ink in its block, of the ink's width (the raster's edge stays dark at every mip). */
const MARK_MARGIN = 0.08;

/** A glyph's ink as TextMetrics gives it: left and right of its origin, above and below its baseline. */
interface Ink {
  readonly left: number;
  readonly right: number;
  readonly ascent: number;
  readonly descent: number;
}

const inkOf = (m: TextMetrics): Ink => ({
  left: m.actualBoundingBoxLeft,
  right: m.actualBoundingBoxRight,
  ascent: m.actualBoundingBoxAscent,
  descent: m.actualBoundingBoxDescent,
});

/** Does the font hold this glyph? Its ink has an area, and it is not the box the font draws for a character it lacks. */
function holdsGlyph(glyph: Ink, unheld: Ink): boolean {
  if (!(glyph.left + glyph.right > 0 && glyph.ascent + glyph.descent > 0)) return false;
  return !(
    glyph.left === unheld.left &&
    glyph.right === unheld.right &&
    glyph.ascent === unheld.ascent &&
    glyph.descent === unheld.descent
  );
}

/**
 * PK-4 (2026-12-16; MK-S6) — an UNSET phone's mark drawn into `canvas` (resized to its block's texels), light over black: its
 * one glyph in `family` at the size that makes its ink `share` of the screen's width, the ink's centre on the screen's. Its
 * block is the ink and a margin round it, and it takes no lines (no act's capsule lies under it, and a reader of the lines
 * never takes a mark for words). Undefined where the font does not hold the glyph: nothing is drawn.
 */
function drawMark(
  canvas: WordsCanvas,
  ctx: WordsContext,
  n: NoticeSpec,
  m: NoticeMark,
  family: string,
): Omit<NoticeBitmap, "bytes"> | undefined {
  const [W, H] = n.points;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  ctx.font = `${MARK_PROBE}px ${family}`;
  const probe = inkOf(ctx.measureText(m.mark));
  if (!holdsGlyph(probe, inkOf(ctx.measureText(UNHELD)))) return undefined;
  // its size, in the screen's points, and its ink measured again there (its place is read at the size it is drawn)
  const size = (MARK_PROBE * W * m.share) / (probe.left + probe.right);
  const font = `${size}px ${family}`;
  ctx.font = font;
  const ink = inkOf(ctx.measureText(m.mark));
  const w = ink.left + ink.right;
  const h = ink.ascent + ink.descent;
  const pad = w * MARK_MARGIN;
  const block: readonly [number, number, number, number] = [
    W / 2,
    H / 2,
    Math.min(W / 2, w / 2 + pad),
    Math.min(H / 2, h / 2 + pad),
  ];
  const width = Math.max(1, Math.round(2 * block[2] * n.scale));
  const height = Math.max(1, Math.round(2 * block[3] * n.scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, width, height);
  const sx = width / (2 * block[2]);
  const sy = height / (2 * block[3]);
  ctx.setTransform(sx, 0, 0, sy, -(block[0] - block[2]) * sx, -(block[1] - block[3]) * sy);
  ctx.font = font;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  ctx.fillStyle = n.ink;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  // the origin left of the ink's left edge by `left`, above its foot by `descent`: the ink's centre on the screen's
  ctx.fillText(m.mark, W / 2 - w / 2 + ink.left, H / 2 + h / 2 - ink.descent);
  return { width, height, block, lines: 0 };
}

/**
 * Draw a face's words into `canvas` (resized to their block's texels): their light over black, set in `family` (the platform's
 * system UI font unless a caller names its own). Answers its size, the block of the screen (points) it covers and its lines —
 * or undefined: a mark whose glyph the font does not hold (nothing is drawn).
 */
export function drawWords(
  canvas: WordsCanvas,
  ctx: WordsContext,
  n: NoticeSpec,
  family: string = SANS,
): Omit<NoticeBitmap, "bytes"> | undefined {
  if (isMark(n.words)) return drawMark(canvas, ctx, n, n.words, family);
  if (isReadout(n.words)) return drawReadout(canvas, ctx, n, n.words, family);
  const L = noticeLayout(n.points);
  // the lines as they will be set, measured in points BEFORE the canvas is sized (sizing it clears its state)
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const measure = (s: string): number => ctx.measureText(s).width;
  ctx.font = `600 ${L.unit}px ${family}`;
  const lines = wrapLines(measure, n.words.line, L.width, L.maxLines);
  let widest = 0;
  for (const text of lines) widest = Math.max(widest, Math.min(measure(text), L.width));
  const act = n.words.act;
  const block = noticeBlock(n.points, widest, lines.length, act !== null);
  const width = Math.max(1, Math.round(2 * block[2] * n.scale));
  const height = Math.max(1, Math.round(2 * block[3] * n.scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, width, height);
  // the screen's points from here, the block's corner at the canvas's
  const sx = width / (2 * block[2]);
  const sy = height / (2 * block[3]);
  ctx.setTransform(sx, 0, 0, sy, -(block[0] - block[2]) * sx, -(block[1] - block[3]) * sy);
  ctx.fillStyle = n.ink;
  ctx.strokeStyle = n.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `600 ${L.unit}px ${family}`;
  lines.forEach((text, i) => {
    ctx.fillText(text, L.cx, L.first + i * L.lineHeight, L.width);
  });
  if (act !== null) {
    const [cx, cy, hx, hy] = L.capsule(lines.length);
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = Math.max(L.small / 11, 1);
    ctx.beginPath();
    ctx.roundRect(cx - hx, cy - hy, 2 * hx, 2 * hy, hy);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.font = `600 ${L.small}px ${family}`;
    ctx.textBaseline = "middle";
    ctx.fillText(act, cx, cy + L.small * 0.04, 2 * hx - L.small);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  return { width, height, block, lines: lines.length };
}

/** Drawn words read back as the pass lays them: opaque sRGB rgba8 rows from the top. */
export function wordsBytes(
  ctx: Pick<WordsContext, "getImageData">,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const data = ctx.getImageData(0, 0, width, height).data;
  const bytes = new Uint8Array(width * height * 4);
  bytes.set(data);
  for (let i = 3; i < bytes.length; i += 4) bytes[i] = 255;
  return bytes;
}

/**
 * THE WORDS' RASTER the DOM half lends (`WORDS_RASTER`): one reused OffscreenCanvas (read back each time words change), the
 * platform's fonts; undefined where the platform has no OffscreenCanvas (Node — a still's faces draw the committed words,
 * face-words.ts).
 */
export function wordsRaster(): WordsRaster | undefined {
  if (typeof OffscreenCanvas === "undefined") return undefined;
  const canvas = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx === null) return undefined;
  return {
    notice(spec) {
      const drawn = drawWords(canvas, ctx, spec);
      return drawn === undefined
        ? undefined
        : { ...drawn, bytes: wordsBytes(ctx, drawn.width, drawn.height) };
    },
  };
}
