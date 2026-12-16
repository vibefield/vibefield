import type { SparkPalette } from "@vibefield/design-kit/spark-face";
import { MIDDLE } from "../face/middle";
import { type Ctx2D, context, type PressSurface, surface } from "./back-print";
import { colourOf, type Rgb } from "./press-colours";
import { CARD_DESIGN } from "./press-numbers";

/**
 * A SPARK'S NIGHT (CF-D6 (a), 2026-12-16; DESIGN.md §5 "The night"): its disc's own night grown to the card, from its
 * seed. `nightInks` takes its colours from its palette; `dealNight` deals its band and its stars, the same for a seed
 * every time; `paintNight` paints both as the two prints the ground is lit from: its colour, and its shine (G the stars'
 * glossy ink, B the light of its halo). Its star and its name are the face's, never printed here.
 */

const { width: W, height: H } = CARD_DESIGN;

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export interface NightInks {
  /** the sky, from its top through 58% of the way down to its foot */
  readonly sky: readonly [Rgb, Rgb, Rgb];
  /** the band that crosses it */
  readonly band: Rgb;
  /** the halo round its star, its aura */
  readonly halo: Rgb;
  /** its stars */
  readonly star: Rgb;
}

/** How far the sky falls: its top toward `deep` from the palette's deep hue; its foot the two hues mixed, then taken
 * down; its middle between them, and where that stands. */
const SKY = { toDeep: 0.62, mixed: 0.4, down: 0.82, middle: 0.55, at: 0.58 } as const;

/** A night's colours from its palette, with the deep its sky falls toward and the white its stars are in; null where the
 * palette holds no such colour. PURE. */
export function nightInks(palette: SparkPalette, deep: Rgb, white: Rgb): NightInks | null {
  const [first, second, band, rim, halo] = [
    palette.deep[0],
    palette.deep[1],
    palette.c[2],
    palette.c[3],
    palette.c[4],
  ].map((hue) => colourOf(hue ?? "")?.rgb);
  if (!first || !second || !band || !rim || !halo) return null;
  const top = mix(first, deep, SKY.toDeep);
  const foot = mix([0, 0, 0], mix(first, second, SKY.mixed), SKY.down);
  return {
    sky: [top, mix(top, foot, SKY.middle), foot],
    band,
    halo,
    star: mix(white, rim, 0.35),
  };
}

/** One star: where it is, how far across half of it is, how strongly it is printed, whether its ink is glossy, and how
 * far its rays reach (0: none). */
export interface NightStar {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly ink: number;
  readonly glossy: boolean;
  readonly rays: number;
}

export interface NightDeal {
  /** the band's angle, radians */
  readonly angle: number;
  readonly stars: readonly NightStar[];
}

/** The band crosses the card's middle here. */
const BAND = { x: W / 2, y: H * 0.48, half: 26, reach: 140, ink: 0.13 } as const;

/** The lightest the sky is under the spark's name: the sky at the name's foot (three tenths of the way from its middle to
 * its own), with the band across it and what the halo still has at the name's head. PURE. */
export const underName = ({ sky, band, halo }: NightInks): Rgb =>
  mix(mix(mix(sky[1], sky[2], 0.3), band, BAND.ink), halo, 0.07);

/** Numbers from a seed, 0 to 1, the same run every time (mulberry32). */
function seeded(seed: number): () => number {
  let a = Math.imul(seed + 0x9e37, 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Round its name, where the sky is quieter. */
const nearName = (x: number, y: number): boolean =>
  y > 100 && y < 122 && Math.abs(x - MIDDLE.x) < 46;

/** The night a seed deals: its band's angle, then a dust thick along the band, a scatter, and up to six with rays that
 * keep off its star and its name. The order the numbers are drawn in IS the deal. PURE. */
export function dealNight(seed: number): NightDeal {
  const next = seeded(seed * 7 + 1);
  const angle = -0.95 + next() * 0.5;
  const along = { x: Math.cos(angle), y: Math.sin(angle) };
  const stars: NightStar[] = [];
  const quiet = (x: number, y: number): number => (nearName(x, y) ? 0.25 : 1);
  for (let i = 0; i < 150; i += 1) {
    const u = (next() - 0.5) * 220;
    const v = (next() + next() + next() - 1.5) * 15;
    const x = BAND.x + u * along.x - v * along.y;
    const y = BAND.y + u * along.y + v * along.x;
    if (x < 1 || x > W - 1 || y < 1 || y > H - 1) continue;
    const r = 0.12 + next() * 0.16;
    stars.push({ x, y, r, ink: (0.18 + next() * 0.32) * quiet(x, y), glossy: false, rays: 0 });
  }
  for (let i = 0; i < 70; i += 1) {
    const x = 2 + next() * (W - 4);
    const y = 2 + next() * (H - 4);
    const r = 0.16 + next() ** 3 * 0.55;
    stars.push({ x, y, r, ink: (0.32 + next() * 0.6) * quiet(x, y), glossy: r > 0.3, rays: 0 });
  }
  for (let i = 0; i < 6; i += 1) {
    const x = 8 + next() * (W - 16);
    const y = 26 + next() * (H - 60);
    if (Math.hypot(x - MIDDLE.x, y - MIDDLE.star) < 40 || nearName(x, y)) continue;
    const r = 0.5 + next() * 0.35;
    stars.push({ x, y, r, ink: 0.95, glossy: true, rays: 2.4 + next() * 2.2 });
  }
  return { angle, stars };
}

export interface NightPrints {
  readonly color: PressSurface;
  readonly shine: PressSurface;
}

const spelled = (ink: Rgb, alpha = 1): string =>
  `rgb(${ink.map((channel) => Math.round(channel)).join(" ")} / ${(alpha * 100).toFixed(2)}%)`;

/** The shine's two channels, data the shader reads and never a colour anyone sees: glossy ink in G, light in B. */
const GLOSS = 150;
const RAY_GLOSS = 120;
const glossy = (much: number): string => spelled([0, much, 0]);
const light = (much: number): string => spelled([0, 0, 255], much);

const disc = (g: Ctx2D, x: number, y: number, r: number): void => {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
};

const rays = (g: Ctx2D, star: NightStar, width: number): void => {
  g.lineWidth = width;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(star.x - star.rays, star.y);
  g.lineTo(star.x + star.rays, star.y);
  g.moveTo(star.x, star.y - star.rays);
  g.lineTo(star.x, star.y + star.rays);
  g.stroke();
};

/** A round of light about the star's middle, `stops` from its centre out to `reach`. */
function roundStar(
  g: Ctx2D,
  reach: number,
  stops: ReadonlyArray<readonly [at: number, ink: string]>,
): void {
  const fall = g.createRadialGradient(MIDDLE.x, MIDDLE.star, 0, MIDDLE.x, MIDDLE.star, reach);
  for (const [at, ink] of stops) fall.addColorStop(at, ink);
  g.fillStyle = fall;
  g.fillRect(0, 0, W, H);
}

/** The night's two prints at `scale` px a design unit. */
export function paintNight(
  scale: number,
  seed: number,
  inks: NightInks,
  make: (w: number, h: number) => PressSurface = surface,
): NightPrints {
  const w = Math.round(W * scale);
  const h = Math.round(H * scale);
  const color = make(w, h);
  const shine = make(w, h);
  const cx = context(color);
  const sx = context(shine);
  for (const g of [cx, sx]) g.setTransform(scale, 0, 0, scale, 0, 0);
  const { angle, stars } = dealNight(seed);

  const sky = cx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, spelled(inks.sky[0]));
  sky.addColorStop(SKY.at, spelled(inks.sky[1]));
  sky.addColorStop(1, spelled(inks.sky[2]));
  cx.fillStyle = sky;
  cx.fillRect(0, 0, W, H);

  cx.save();
  cx.translate(BAND.x, BAND.y);
  cx.rotate(angle);
  const band = cx.createLinearGradient(0, -BAND.half, 0, BAND.half);
  band.addColorStop(0, spelled(inks.band, 0));
  band.addColorStop(0.5, spelled(inks.band, BAND.ink));
  band.addColorStop(1, spelled(inks.band, 0));
  cx.fillStyle = band;
  cx.fillRect(-BAND.reach, -BAND.half, BAND.reach * 2, BAND.half * 2);
  cx.restore();

  roundStar(cx, 60, [
    [0, spelled(inks.halo, 0.5)],
    [0.45, spelled(inks.halo, 0.16)],
    [1, spelled(inks.halo, 0)],
  ]);

  // the shine is added up: where a star's gloss lies in the halo's light, both are there
  sx.fillStyle = spelled([0, 0, 0]);
  sx.fillRect(0, 0, W, H);
  sx.globalCompositeOperation = "lighter";
  for (const star of stars) {
    cx.fillStyle = spelled(inks.star, star.ink);
    disc(cx, star.x, star.y, star.r);
    if (star.glossy) {
      sx.fillStyle = glossy(GLOSS * star.ink);
      disc(sx, star.x, star.y, star.r + 0.25);
    }
    if (star.rays > 0) {
      cx.strokeStyle = spelled(inks.star, 0.7);
      rays(cx, star, 0.22);
      sx.strokeStyle = glossy(RAY_GLOSS);
      rays(sx, star, 0.4);
    }
  }
  roundStar(sx, 40, [
    [0, light(0.95)],
    [0.55, light(0.5)],
    [1, light(0)],
  ]);
  return { color, shine };
}
