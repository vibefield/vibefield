// @vitest-environment node

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  type SparkBody,
  type SparkBuddy,
  type Sparklings,
  sparkBuddyOptions,
  sparkDisc,
  sparkStillPose,
} from "../../design-kit/src/spark-face/engine";
import { SPARK_STATUSES } from "../../design-kit/src/spark-face/statuses";

// SF-D1 (2026-12-16; DESIGN.md §2.10) — a framed face's disc is its star's own, and it is ground, never a mask. The
// disc was one size for every seed and cut the star to it, so it took a point, an arm or a hat off most faces that
// moved and many that did not. Held here: the disc holds the star's resting points with its margin, and no smaller
// circle would; a framed still of any status stands whole on it; and the three shaders that draw a face (the Mac's
// WGSL, the phone's Metal, and the copy of the engine the goldens are drawn with) lay the star over its disc.

const KIT = join(dirname(fileURLToPath(import.meta.url)), "../../design-kit");
const read = (file: string): string => readFileSync(join(KIT, file), "utf8");
const ENGINE = read("src/spark-face/vendor/sparks.js");

const engine = ((): Sparklings => {
  const context = vm.createContext({ window: {} as { Sparklings?: Sparklings } });
  vm.runInContext(ENGINE, context);
  const loaded = (context.window as { Sparklings?: Sparklings }).Sparklings;
  if (!loaded) throw new Error("sparks.js set no window.Sparklings");
  return loaded;
})();

/** 200 seeds, spread over every seed the New spark sheet deals (1 to 999,998). */
const SEEDS = Array.from({ length: 200 }, (_, index) => 1 + ((index * 499_979) % 999_998));
/** The disc's room for the star's rim light (engine.ts's DISC_MARGIN). */
const MARGIN = 0.08;
/** One px at 40, Chat's row, in discs: what an eye sees cut. */
const PIXEL = 1 / 20;

interface Tip {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}
const bodyOf = (seed: number): SparkBody => engine.makeBody(seed, engine.agentDNA(seed).body);
const tipsOf = (body: SparkBody): Tip[] =>
  body.pts.map(([angle, length, halfWidth, bend]) => {
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const across = bend * length * length;
    return { x: dx * length - dy * across, y: dy * length + dx * across, r: halfWidth * body.tip };
  });
const reachFrom = (tips: readonly Tip[], x: number, y: number): number =>
  Math.max(...tips.map((tip) => Math.hypot(tip.x - x, tip.y - y) + tip.r));

describe("SF-D1 — a star's own disc", () => {
  it("holds every resting point with its margin, and no circle beside it would be smaller", () => {
    for (const seed of SEEDS) {
      const tips = tipsOf(bodyOf(seed));
      const { frameC, frameH } = sparkDisc(bodyOf(seed));
      const radius = reachFrom(tips, frameC[0], frameC[1]);
      expect(frameH, `seed ${seed}`).toBeCloseTo(radius + MARGIN, 9);
      for (const step of [0.001, 0.01, 0.1])
        for (let turn = 0; turn < 16; turn += 1) {
          const angle = (turn / 16) * 2 * Math.PI;
          const beside = reachFrom(
            tips,
            frameC[0] + Math.cos(angle) * step,
            frameC[1] + Math.sin(angle) * step,
          );
          expect(beside, `seed ${seed}, ${step} at ${turn}/16`).toBeGreaterThan(radius - 1e-4);
        }
    }
  });

  it("is a framed face's alone: a free one's box is 1.26 of its star, as it was", () => {
    const face = { seed: 4211, status: "ready", framed: true };
    const framed = sparkBuddyOptions(engine, face, [1, 1, 1]);
    const free = sparkBuddyOptions(engine, { ...face, framed: false }, [1, 1, 1]);
    const disc = sparkDisc(bodyOf(4211));
    expect([framed.frameC, framed.frameH]).toEqual([disc.frameC, disc.frameH]);
    expect([free.frameC, free.frameH]).toEqual([[0, 0.06], 1.26]);
  });
});

describe("SF-D1 — a framed still stands whole on its disc", () => {
  /** A written face's points as the shader lays them (sparks.js `bodyD`), each tip on the sprite, in star radii. */
  function drawnTips(rows: Float32Array, time: number): Tip[] {
    const row = (index: number): number[] => Array.from(rows.subarray(index * 4, index * 4 + 4));
    const at = (index: number, column: number): number => row(index)[column] ?? Number.NaN;
    const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
    const [offX, offY, rot, scale] = row(3) as [number, number, number, number];
    const [sx, sy] = [at(4, 0) * scale, at(4, 1) * scale];
    const [perk, stretch, sharp, curl] = row(6) as [number, number, number, number];
    const [, , droop, soft] = row(7) as [number, number, number, number];
    const [, waving, wave] = row(28) as [number, number, number];
    return Array.from({ length: at(5, 0) }, (_, index) => {
      const [angle, length, halfWidth, bend] = row(20 + index) as [number, number, number, number];
      let a = angle + (perk - droop * 0.5) * 0.3 * Math.sin(Math.PI / 2 - angle);
      let across = bend + curl * 0.7;
      if (index === waving) {
        a += wave * (0.1 + 0.26 * Math.sin(time * 9));
        across += wave * 0.55 * Math.cos(time * 9);
      }
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      across -= droop * dx * 0.45;
      const long = length * stretch;
      const half = halfWidth * mix(1, 0.74, sharp) * mix(1, 1.1, soft);
      const x = (dx * long - dy * across * long * long) * sx;
      const y = (dy * long + dx * across * long * long) * sy;
      return {
        x: Math.cos(rot) * x - Math.sin(rot) * y + offX,
        y: Math.sin(rot) * x + Math.cos(rot) * y + offY,
        r: half * mix(at(5, 3), 0.22, sharp) * Math.max(sx, sy),
      };
    });
  }

  it("in every status, to within a pixel at 40 px", () => {
    const { motionScale, time } = sparkStillPose(true);
    const rows = new Float32Array(128);
    for (const { id: status } of SPARK_STATUSES)
      for (const seed of SEEDS) {
        const options = sparkBuddyOptions(engine, { seed, status, framed: true }, [1, 1, 1]);
        const buddy = new engine.Buddy({ ...options, motionScale }) as SparkBuddy & {
          write(rows: Float32Array, offset: number): void;
        };
        buddy.write(rows, 0);
        const reach = reachFrom(drawnTips(rows, time), options.frameC[0], options.frameC[1]);
        expect(reach / options.frameH, `${status}, seed ${seed}`).toBeLessThan(1 + PIXEL);
      }
  });
});

describe("SF-D1 — every shader lays the star over its disc, its light held on it", () => {
  const order = (text: string, lines: readonly string[], said: string): void => {
    let from = 0;
    for (const line of lines) {
      const found = text.indexOf(line, from);
      expect(found, `${said}: ${line}`).toBeGreaterThanOrEqual(from);
      from = found + line.length;
    }
  };

  it("the Mac's WGSL", () => {
    const wgsl = read("src/spark-face/gpu/face-shader.ts");
    order(
      wgsl,
      [
        "let fm = select(1., cov(fd), frameT > 0);",
        "* (1. - inside) * win * fm, col);",
        "* (1. - inside) * fm, col);",
        "* max(fm, inside), col);",
        "let star = col;",
        "let content = vec4f(bgc, 1.) * fm;",
        "let ring = ",
        "col = over(star, col);",
        "let bdg = ",
      ],
      "face-shader.ts",
    );
    expect(wgsl).not.toContain("over(col, vec4f(bgc, 1.)) * fm");
  });

  it("the phone's Metal", () => {
    const metal = readFileSync(
      join(
        KIT,
        "../../apps/ios/VibeFieldKit/Sources/FieldDesign/Resources/Shaders/SparkStar.metal",
      ),
      "utf8",
    );
    order(
      metal,
      [
        "float fm = frameT > 0 ? cov(fd) : 1.;",
        "* (1. - inside) * win * fm, col);",
        "* (1. - inside) * fm, col);",
        "* gmax(fm, inside), col);",
        "float4 star = col;",
        "float4 content = float4(bgc, 1.) * fm;",
        "int ring = ",
        "col = over(star, col);",
        "int bdg = ",
      ],
      "SparkStar.metal",
    );
    expect(metal).not.toContain("over(col, float4(bgc, 1.)) * fm");
  });

  it("the copy of the engine the goldens are drawn with, each edit found once in the vendored file", async () => {
    const { discBehind } = (await import(join(KIT, "scripts/spark-disc-behind.mjs"))) as {
      discBehind(source: string): string;
    };
    const copy = discBehind(ENGINE);
    order(
      copy,
      [
        "float fm = frameT > 0 ? cov(fd) : 1.;",
        "* max(fm, inside), col);",
        "vec4 star = col;",
        "vec4 content = vec4(bgc, 1.) * fm;",
        "int ring = ",
        "col = over(star, col);",
        "int bdg = ",
      ],
      "the copy",
    );
    // the engine's own file keeps its own order, and a source the edits do not fit is refused
    expect(ENGINE).toContain("vec4 content = over(col, vec4(bgc, 1.)) * fm;");
    expect(() => discBehind(copy)).toThrow(/not once/u);
  });
});
