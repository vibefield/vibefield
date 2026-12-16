// A spark's face engine (DESIGN.md §2.10) — James's Agent Sparks (Sparklings v2), vendored byte
// for byte as ./vendor/sparks.js. It is an IIFE that sets one global, so the kit never imports it
// statically (docs/UI_SYSTEM.md: every module in the kit stays pure at import): the first face to
// mount loads it, and every face after reads the same engine. This module is its typed door; only
// what the face uses is typed.

/** One of the engine's palettes: the face's own colours, carried as the engine's data. */
export interface SparkPalette {
  readonly name: string;
  /** flat body, glow centre, glow mid, glow rim, aura, frost tint, prop ink, blush */
  readonly c: readonly string[];
  /** the glow backdrop, top then bottom: a framed face's disc */
  readonly deep: readonly string[];
}

/** One point of a star, in the star's radii: its angle, its length, its half-width, its bend. */
export type SparkPoint = readonly [angle: number, length: number, halfWidth: number, bend: number];

export interface SparkBody {
  readonly n: number;
  readonly core: number;
  readonly k: number;
  readonly tip: number;
  readonly pts: readonly SparkPoint[];
}

export interface SparkEyes {
  readonly gap: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A face's DNA: `agentDNA(seed)` — its points, its eyes, and one of the first twelve palettes. */
export interface SparkDna {
  readonly seed: number;
  readonly palette: number;
  readonly body: Readonly<Record<string, number>>;
  readonly eyes: Readonly<Record<string, number>>;
}

export type SparkRgb = readonly [number, number, number];

export interface SparkBuddyOptions {
  readonly seed: number;
  readonly palette: number;
  readonly body: Readonly<Record<string, number>>;
  readonly eyes: Readonly<Record<string, number>>;
  /** 2, the glow */
  readonly style: number;
  readonly watch: boolean;
  /** false: the mouthless set (James, 2026-10-29) */
  readonly mouth: boolean;
  readonly emotion: string;
  readonly rest: string;
  /** 1 on its disc, 0 free */
  readonly frame: number;
  readonly frameC: readonly [number, number];
  readonly frameH: number;
  readonly cut: SparkRgb;
  /** 1 where absent: how much of its motion it plays (a framed still plays none) */
  readonly motionScale?: number;
  /** true where absent: whether a framed face wears its ring and its badge */
  readonly signals?: boolean;
}

export interface SparkBuddy {
  x: number;
  y: number;
  R: number;
  faceScale: number;
  rest: string;
  cut: SparkRgb | null;
  clip: readonly [number, number, number, number] | null;
  hidden: boolean;
  readonly frameC: readonly [number, number];
  readonly frameH: number;
  feel(status: string): SparkBuddy;
}

export interface SparkEngine {
  add(buddy: SparkBuddy): SparkBuddy;
  remove(buddy: SparkBuddy): void;
  clear(): void;
  resize(): void;
  render(seconds: number, options?: { readonly frozen?: boolean }): void;
}

export interface Sparklings {
  readonly Engine: new (
    canvas: HTMLCanvasElement,
    options?: { readonly max?: number; readonly preserve?: boolean },
  ) => SparkEngine;
  readonly Buddy: new (options: SparkBuddyOptions) => SparkBuddy;
  readonly PALETTES: readonly SparkPalette[];
  readonly STATUSES: readonly { readonly id: string; readonly name: string }[];
  /** the motions by name — reduced motion sets them aside (below) */
  readonly MOTION: Record<string, (...args: number[]) => object>;
  agentDNA(seed: number): SparkDna;
  makeBody(seed: number, traits?: Readonly<Record<string, number>>): SparkBody;
  makeEyes(seed: number, traits?: Readonly<Record<string, number>>): SparkEyes;
}

/** A free face's box, in the star's radii each way from its centre. It was every framed face's disc too, the star 6%
 * below its centre, until a disc was the star's own (`sparkDisc`, SF-D1); a free face's rows still carry it, unread. */
export const SPARK_FRAME = Object.freeze({ frameC: [0, 0.06] as const, frameH: 1.26 });

/** The disc a framed face sits on, in the star's radii and y up: its centre from the star's, and its radius. */
export interface SparkDisc {
  readonly frameC: readonly [number, number];
  readonly frameH: number;
}

/** What the disc leaves round the star's resting points for its rim light, in the star's radii. */
const DISC_MARGIN = 0.08;
const DISC_STEPS = 240;

/**
 * A star's own disc (SF-D1, 2026-12-16; DESIGN.md §2.10): the smallest circle that holds its resting points, each a
 * circle at its tip, and the margin. The centre walks toward the farthest point by steps that shrink, which settles on
 * the smallest circle's centre; the phone's `SparkDisc` walks the same steps, held to the rows golden.
 */
export function sparkDisc(body: SparkBody): SparkDisc {
  const tips = body.pts.map(([angle, length, halfWidth, bend]) => {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const across = bend * length * length;
    return { x: dx * length - dy * across, y: dy * length + dx * across, r: halfWidth * body.tip };
  });
  let x = 0;
  let y = 0;
  let step = 0.1;
  let radius = 0;
  for (let i = 0; i <= DISC_STEPS; i += 1) {
    let far = { dx: 0, dy: 0, distance: 0 };
    radius = 0;
    for (const tip of tips) {
      const dx = tip.x - x;
      const dy = tip.y - y;
      const distance = Math.hypot(dx, dy);
      if (distance + tip.r > radius) {
        radius = distance + tip.r;
        far = { dx, dy, distance };
      }
    }
    if (i === DISC_STEPS || far.distance === 0) break;
    x += (far.dx / far.distance) * step;
    y += (far.dy / far.distance) * step;
    step *= 0.95;
  }
  return { frameC: [x, y], frameH: radius + DISC_MARGIN };
}

/** How a still is drawn (SF-D1; DESIGN.md §2.10). Framed, it stands still: no motion, at the moment its waving arm is
 * up and straight (the shader swings it by sin(9t) and bends it by cos(9t)). Free, it is the engine's face at 0. */
export function sparkStillPose(framed: boolean): {
  readonly motionScale: number;
  readonly time: number;
} {
  return framed ? { motionScale: 0, time: Math.PI / 18 } : { motionScale: 1, time: 0 };
}

/** At 32 px and below a face's eyes are drawn 1.25× larger, and up to 48 px 1.12×, so they read. */
export function sparkFaceScale(size: number): number {
  return size <= 32 ? 1.25 : size <= 48 ? 1.12 : 1;
}

let loading: Promise<Sparklings> | undefined;

/** The engine, loaded once. A load that fails is tried again by the next face that mounts. */
export function loadSparklings(): Promise<Sparklings> {
  loading ??= import("./vendor/sparks.js").then(
    () => {
      const engine = (window as unknown as { Sparklings?: Sparklings }).Sparklings;
      if (!engine) throw new Error("the spark engine loaded but set no window.Sparklings");
      holdReducedMotion(engine);
      return engine;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

// Reduced motion keeps the faces, their blinks and their status changes, and drops the hops and the
// shakes (M6) — the engine's own switch, as its page sets it: while the preference holds, every
// motion is still; when it lifts, each is the engine's again.
function holdReducedMotion(engine: Sparklings): void {
  const query =
    typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  if (!query) return;
  const reduce = motionSwitch(engine);
  const apply = (): void => reduce(query.matches);
  apply();
  query.addEventListener("change", apply);
}

/** The engine's motions as it deals them, and the switch that sets every one aside (reduced motion: each is still)
 * or gives each back. The page's engine turns it by the preference (above); the faces' worker, which has no
 * preference to read, by the page's word (GP-5b, 2026-12-03). */
export function motionSwitch(engine: Pick<Sparklings, "MOTION">): (reduced: boolean) => void {
  const motions = { ...engine.MOTION };
  const still = (): object => ({});
  return (reduced) => {
    for (const [name, motion] of Object.entries(motions))
      engine.MOTION[name] = reduced ? still : motion;
  };
}

/** A buddy's options for a face: the glow, mouthless, its DNA, at rest in its status. */
export function sparkBuddyOptions(
  engine: Pick<Sparklings, "agentDNA" | "makeBody">,
  face: { readonly seed: number; readonly status: string; readonly framed: boolean },
  cut: SparkRgb,
): SparkBuddyOptions {
  const dna = engine.agentDNA(face.seed);
  const { frameC, frameH } = face.framed
    ? sparkDisc(engine.makeBody(dna.seed, dna.body))
    : SPARK_FRAME;
  return {
    seed: dna.seed,
    palette: dna.palette,
    body: dna.body,
    eyes: dna.eyes,
    style: 2,
    watch: false,
    mouth: false,
    emotion: face.status,
    rest: face.status,
    frame: face.framed ? 1 : 0,
    frameC,
    frameH,
    cut,
  };
}

/** Places a buddy on a face's box: framed, the disc it was made with fills the box; free, the star is centred. */
export function placeSparkBuddy(
  buddy: SparkBuddy,
  centreX: number,
  centreY: number,
  size: number,
  framed: boolean,
): void {
  const R = size / 2 / (framed ? buddy.frameH : SPARK_FRAME.frameH);
  buddy.R = R;
  buddy.x = centreX - (framed ? buddy.frameC[0] * R : 0);
  buddy.y = centreY + (framed ? buddy.frameC[1] * R : 0);
  buddy.faceScale = sparkFaceScale(size);
}
