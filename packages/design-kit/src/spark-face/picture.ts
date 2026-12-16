import { SPARK_FRAME, type Sparklings, sparkDisc, sparkFaceScale } from "./engine";
import { type FlatStarEye, flatStar } from "./flat-star";
import { sparkStageClient } from "./gpu/stage-client";
import { stageRatio } from "./gpu/stage-protocol";
import { type StillFace, stillKey } from "./stills";

// A face as a picture a host draws (DESIGN.md §2.10; TH-3, 2026-11-19): the face's still, or, where the
// faces cannot draw, the flat star as an SVG picture. Either way it is a `data:image/…` URL, so a view
// draws it without fetching anything, and it is never a blank. A view draws a host's picture inside its
// own box, so a free face is drawn edge to edge, with no room for its props (DESIGN.md §2.10's Godview
// row): its star fills the box at its own size. Since GP-5b (2026-12-03) the still is made by the
// window's faces' worker (./gpu/stage-client.ts), off the main thread, so the picture is a promise.

/** A face's picture. The same key promises the same picture. */
export interface SparkPicture {
  readonly key: string;
  /** a `data:image/png` still, or a `data:image/svg+xml` flat star */
  readonly image: string;
}

/** The flat star in the star's radii: the one drawing behind the face's SVG and its picture. */
export interface FlatStarFigure {
  /** the box, the disc's when framed and the star's when free */
  readonly box: { readonly x: number; readonly y: number; readonly side: number };
  /** the body's glow: its centre, its middle, its rim */
  readonly glow: readonly [string | undefined, string | undefined, string | undefined];
  /** the palette's backdrop, top then bottom: a framed face's disc */
  readonly deep: readonly [string | undefined, string | undefined];
  /** a framed face's own disc (`sparkDisc`), its centre y down and its radius; null when free */
  readonly disc: { readonly cx: number; readonly cy: number; readonly r: number } | null;
  readonly outline: string;
  readonly eyes: readonly [FlatStarEye, FlatStarEye];
}

/** A face's flat star (DESIGN.md §2.10), or null for a seed whose palette the engine does not hold. */
export function flatStarFigure(
  engines: Sparklings,
  face: { readonly seed: number; readonly size: number; readonly framed: boolean },
): FlatStarFigure | null {
  const dna = engines.agentDNA(face.seed);
  const palette = engines.PALETTES[dna.palette];
  if (!palette) return null;
  const body = engines.makeBody(dna.seed, dna.body);
  const shape = flatStar(body, engines.makeEyes(dna.seed, dna.eyes), sparkFaceScale(face.size));
  const [, centre, middle, rim] = palette.c;
  const [top, bottom] = palette.deep;
  // the box is the star's own disc, its centre y up; free, it is the free face's, the star at its centre
  const disc = face.framed ? sparkDisc(body) : null;
  const r = disc?.frameH ?? SPARK_FRAME.frameH;
  const cx = disc?.frameC[0] ?? 0;
  const cy = disc === null ? 0 : -disc.frameC[1];
  return {
    box: { x: cx - r, y: cy - r, side: r * 2 },
    glow: [centre, middle, rim],
    deep: [top, bottom],
    disc: disc === null ? null : { cx, cy, r },
    outline: shape.outline,
    eyes: shape.eyes,
  };
}

/** The face's picture: its still, or its flat star where the faces cannot draw. Null only for a seed
 * whose palette the engine does not hold, so the host draws no picture rather than a blank. */
export async function sparkPicture(
  engines: Sparklings,
  face: Omit<StillFace, "room">,
): Promise<SparkPicture | null> {
  const edgeToEdge: StillFace = { ...face, room: 1 };
  const still = await sparkStageClient().picture(edgeToEdge);
  if (still !== null)
    return {
      key: `still|${stillKey(edgeToEdge, stageRatio(window.devicePixelRatio))}`,
      image: await dataUrlOf(still),
    };
  const figure = flatStarFigure(engines, face);
  if (figure === null) return null;
  return {
    key: ["flat", face.seed, face.size, face.framed ? "framed" : "free"].join("|"),
    image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(flatStarSvg(figure, face))}`,
  };
}

/** A still's PNG as a `data:` URL, read where it is: no fetch, which the window's policy does not admit for an
 * object URL. */
function dataUrlOf(picture: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(picture);
  });
}

const escaped = (value: string): string =>
  value.replace(/[&<>"]/gu, (character) => `&#${character.charCodeAt(0)};`);

/** One attribute, left out when it has no value, as React leaves it out. */
const attribute = (name: string, value: string | number | undefined): string =>
  value === undefined ? "" : ` ${name}="${escaped(String(value))}"`;

const stop = (offset: string, colour: string | undefined): string =>
  `<stop${attribute("offset", offset)}${attribute("stop-color", colour)}/>`;

/** The figure as an SVG document, edge to edge in the face's own box. */
function flatStarSvg(figure: FlatStarFigure, face: { readonly size: number }): string {
  const box = [figure.box.x, figure.box.y, figure.box.side, figure.box.side].join(" ");
  const [centre, middle, rim] = figure.glow;
  const [top, bottom] = figure.deep;
  const disc = figure.disc
    ? `<circle${attribute("cx", figure.disc.cx)}${attribute("cy", figure.disc.cy)}${attribute("r", figure.disc.r)} fill="url(#disc)"/>`
    : "";
  const eyes = figure.eyes
    .map(
      (eye) =>
        `<rect${attribute("x", eye.x)}${attribute("y", eye.y)}${attribute("width", eye.width)}` +
        `${attribute("height", eye.height)}${attribute("rx", eye.width / 2)}${attribute("fill", rim)}/>`,
    )
    .join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg"${attribute("width", face.size)}${attribute("height", face.size)}` +
    `${attribute("viewBox", box)}>` +
    `<defs><radialGradient id="body">${stop("0", centre)}${stop("0.55", middle)}${stop("1", rim)}` +
    `</radialGradient><linearGradient id="disc" x1="0" y1="0" x2="0" y2="1">${stop("0", top)}` +
    `${stop("1", bottom)}</linearGradient></defs>` +
    `${disc}<path${attribute("d", figure.outline)} fill="url(#body)"/>${eyes}</svg>`
  );
}
