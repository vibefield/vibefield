import {
  type CSSProperties,
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { loadSparklings, type Sparklings, type SparkRgb } from "./engine";
import { type LiveFaceHandle, useSparkStageClient } from "./gpu/stage-client";
import { flatStarFigure } from "./picture";
import type { SparkMood } from "./statuses";
import { FREE_FACE_ROOM } from "./stills";
import { surfaceBehind, useThemeTurns } from "./surface";
import "./spark-face.css";

// A spark's face (DESIGN.md §2.10; the compose plane, version 2) — the ONE drawing of a spark, for
// every surface that shows one: Chat's list, a thread, @'s menu, the New spark sheet. It wears one
// face from James's star set, dealt once and kept by its seed (S-1); its colour is its palette's and
// stays inside the face (S-2). The face expresses and the word certifies (S-3): this draws the face,
// and the composition sets the status's word beside it, or hands it here as the accessible name.
//
// GP-5b (2026-12-03): a live face draws on a canvas of its own, half again its box and centred on it, which the
// window's one worker draws with WebGPU (./gpu/stage-client.ts); its own observer says when it is on screen. A face
// that is not moving is a still, made by the same worker and shown as a picture. Where the faces cannot draw on
// WebGPU, a face is the flat star — never a blank.

/** "flat": the faces inside draw as the flat star — the face's one adapter, for the catalog's flat
 * specimen and the tests. The product never sets it. */
export type SparkFaceRendering = "auto" | "flat";

const RenderingContext = createContext<SparkFaceRendering>("auto");

export function SparkFaceRenderer({
  renderer,
  children,
}: {
  renderer: SparkFaceRendering;
  children: ReactNode;
}): ReactElement {
  return <RenderingContext.Provider value={renderer}>{children}</RenderingContext.Provider>;
}

let loaded: Sparklings | undefined;

/** The page's engine, loaded only once it is wanted: a flat star's, or a spark's own colours where no face draws them
 * (its card's night). Null while it loads, "failed" when it cannot. */
export function useSparklings(wanted: boolean): Sparklings | "failed" | null {
  const [engines, setEngines] = useState<Sparklings | "failed" | null>(() => loaded ?? null);
  useEffect(() => {
    if (!wanted || engines !== null) return;
    let mounted = true;
    loadSparklings().then(
      (found) => {
        loaded = found;
        if (mounted) setEngines(found);
      },
      () => {
        if (mounted) setEngines("failed");
      },
    );
    return () => {
      mounted = false;
    };
  }, [wanted, engines]);
  return engines;
}

const sameRgb = (a: SparkRgb | null, b: SparkRgb): boolean =>
  a !== null && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/**
 * The ground behind a face: read from what HOLDS its box, never from the box (GP-5c, 2026-12-04). While its face is on
 * its way the box wears the inset fill (spark-face.css), so read from the box a waiting face's ground was its own
 * placeholder, and a drawn face's the surface behind it: two grounds for one face, each asking for a still of its
 * own. With stills drawn at once that settled in a render; with stills that arrive, the two took turns for ever.
 */
const groundBehind = (box: HTMLElement | null): SparkRgb =>
  surfaceBehind(box?.parentElement ?? null);

export interface SparkFaceProps {
  /** its seed (`SparkFace.seed` on the spark's record) */
  seed: number;
  /** its status, or its rest (`SPARK_REST`) */
  status: SparkMood;
  /** its box in px (DESIGN.md §2.10's table of surfaces) */
  size: number;
  /** on its disc — the default — or free */
  framed?: boolean | undefined;
  /** moves (blinks, gaze, its status's motion) on a canvas of its own; else it is a still */
  live?: boolean | undefined;
  /** the accessible name where no words sit beside it; without it the face is decorative */
  label?: string | undefined;
  /** whether its STILL wears its props; absent, the engine's own way (free with them, on its disc without). A live
   * face is the engine's own way, which this does not reach. The desk's at-work star, always a still here, sets it by
   * its switch (item 550, 2026-11-18; DESIGN.md §2.10) */
  props?: boolean | undefined;
  className?: string | undefined;
}

export function SparkFace({
  seed,
  status,
  size,
  framed = true,
  live = false,
  label,
  props,
  className,
}: SparkFaceProps): ReactElement {
  const box = useRef<HTMLSpanElement>(null);
  const rendering = useContext(RenderingContext);
  const client = useSparkStageClient();
  const stage = useSyncExternalStore(client.subscribe, client.state, client.state);
  useThemeTurns();

  // the ground behind the face, read where it sits after every render: a selected row, a turned theme
  const [cut, setCut] = useState<SparkRgb | null>(null);
  useLayoutEffect(() => {
    const ground = groundBehind(box.current);
    setCut((held) => (sameRgb(held, ground) ? held : ground));
  });

  // live: its own canvas, handed to the window's worker. Past 64 live faces, or for a canvas that cannot be handed
  // over, it is a still, until it is live again on another canvas (a new seed, frame or generation, or live again
  // after a rest). A new seed or frame, or a new generation after a lost device, is a fresh canvas: a canvas handed
  // over is never handed again.
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<LiveFaceHandle | null>(null);
  /** the ground the worker has for it: said again only when its render reads another */
  const said = useRef<SparkRgb | null>(null);
  const attempt = `${stage.generation}:${seed}:${framed ? "framed" : "free"}`;
  const [refusedAt, setRefusedAt] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  /** its first frame is on its canvas */
  const [drew, setDrew] = useState(false);
  const lives = live && rendering === "auto" && stage.phase !== "flat" && refusedAt !== attempt;
  useLayoutEffect(() => {
    if (!live) setRefusedAt(null);
  }, [live]);
  // a new status or size moves the face it has; read by the mount, which they do not remount
  const statusNow = useRef(status);
  const sizeNow = useRef(size);
  useLayoutEffect(() => {
    statusNow.current = status;
    handle.current?.feel(status);
  }, [status]);
  useLayoutEffect(() => {
    sizeNow.current = size;
    handle.current?.size(size);
  }, [size]);
  // `attempt` (a new generation, seed or frame) is a fresh canvas, its key, to hand over
  useLayoutEffect(() => {
    const drawn = canvas.current;
    if (!lives || !drawn || !box.current) return;
    const ground = groundBehind(box.current);
    const face = client.mountFace(
      drawn,
      { seed, status: statusNow.current, size: sizeNow.current, framed, cut: ground },
      () => setDrew(true),
    );
    if (!face) {
      setRefusedAt(attempt);
      return;
    }
    said.current = ground;
    handle.current = face;
    setMoving(true);
    // on screen or not is the face's own to say, its canvas cut and covered as the page's elements are
    const seen =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver((entries) => {
            const now = entries.at(-1);
            if (now?.isIntersecting) face.show();
            else face.hide();
          })
        : null;
    if (seen) seen.observe(drawn);
    else face.show();
    return () => {
      seen?.disconnect();
      face.leave();
      handle.current = null;
      setMoving(false);
      setDrew(false);
    };
  }, [lives, client, attempt, seed, framed]);
  useLayoutEffect(() => {
    if (cut === null || !handle.current || sameRgb(said.current, cut)) return;
    said.current = cut;
    handle.current.ground(cut);
  }, [cut]);

  // a still: made by the worker and kept, shown at once where it is kept; null where none can be made (the flat star).
  // While the next one is made (a new status, a new ground) the picture shown stands: the same face a moment behind,
  // never its disc in between. So it does while a face at rest starts to move, until its canvas is drawn (SA-2,
  // 2026-12-25: a star the pointer reaches). Another face's picture never stands in for it (GP-5c, 2026-12-04).
  const whose = `${seed}:${size}:${framed ? "framed" : "free"}`;
  const [made, setMade] = useState<{ whose: string; url: string | null } | null>(null);
  const picture = made?.whose === whose ? made.url : undefined;
  const stills = rendering === "auto" && !lives && stage.phase !== "flat";
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new generation asks again for a still not yet made
  useLayoutEffect(() => {
    if (!stills || cut === null) return;
    const face = { seed, status, size, framed, cut, props };
    const kept = client.kept(face);
    if (kept !== undefined) {
      setMade({ whose, url: kept });
      return;
    }
    let current = true;
    client.still(face).then((url) => {
      if (current) setMade({ whose, url });
    });
    return () => {
      current = false;
    };
  }, [stills, client, stage.generation, seed, status, size, framed, cut, props, whose]);

  const flat = rendering === "flat" || stage.phase === "flat" || (stills && picture === null);
  const engines = useSparklings(flat);
  const flatDrawn = flat && typeof engines === "object" && engines !== null;
  const drawn = flatDrawn
    ? "flat"
    : picture && (stills || (lives && !drew))
      ? "still"
      : lives && moving && stage.phase === "ready"
        ? "stage"
        : "waiting";

  return (
    <span
      ref={box}
      className={className ? `vf-spark-face ${className}` : "vf-spark-face"}
      data-framed={framed ? "true" : "false"}
      data-drawn={drawn}
      style={
        {
          "--vf-spark-face-size": `${size}px`,
          "--vf-spark-face-room": FREE_FACE_ROOM,
        } as CSSProperties
      }
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {lives ? <canvas key={attempt} ref={canvas} className="vf-spark-face-live" /> : null}
      {drawn === "still" && picture ? (
        <img className="vf-spark-face-picture" src={picture} alt="" draggable={false} />
      ) : null}
      {drawn === "flat" && typeof engines === "object" && engines !== null ? (
        <FlatStarView engines={engines} seed={seed} size={size} framed={framed} />
      ) : null}
    </span>
  );
}

function FlatStarView({
  engines,
  seed,
  size,
  framed,
}: {
  engines: Sparklings;
  seed: number;
  size: number;
  framed: boolean;
}): ReactElement | null {
  // an id an SVG url() takes as it is
  const id = `vf-spark-${useId().replace(/[^\w-]/gu, "")}`;
  // one drawing for the face here and for its picture (`picture.ts`)
  const figure = flatStarFigure(engines, { seed, size, framed });
  if (!figure) return null;
  const [glowCentre, glowMid, glowRim] = figure.glow;
  const [discTop, discBottom] = figure.deep;
  const { x, y, side } = figure.box;
  return (
    <svg
      className="vf-spark-face-flat"
      viewBox={`${x} ${y} ${side} ${side}`}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={`${id}-body`}>
          <stop offset="0" stopColor={glowCentre} />
          <stop offset="0.55" stopColor={glowMid} />
          <stop offset="1" stopColor={glowRim} />
        </radialGradient>
        <linearGradient id={`${id}-disc`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={discTop} />
          <stop offset="1" stopColor={discBottom} />
        </linearGradient>
      </defs>
      {figure.disc ? (
        <circle
          className="vf-spark-face-disc"
          cx={figure.disc.cx}
          cy={figure.disc.cy}
          r={figure.disc.r}
          fill={`url(#${id}-disc)`}
        />
      ) : null}
      <path className="vf-spark-face-star" d={figure.outline} fill={`url(#${id}-body)`} />
      {figure.eyes.map((eye) => (
        <rect
          key={eye.x}
          className="vf-spark-face-eye"
          x={eye.x}
          y={eye.y}
          width={eye.width}
          height={eye.height}
          rx={eye.width / 2}
          fill={glowRim}
        />
      ))}
    </svg>
  );
}
