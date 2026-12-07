/**
 * HOW THE GPU PIECES' LAB READS ITS RUNS (GP-0, 2026-12-03) — `scripts/perf-gpu-pieces-method.mjs`, the pure half of
 * `perf-gpu-pieces.mjs`: a launch's raw reads made per-second figures, the order a round launches its arms in, and
 * the paired reading (the effect B − A against the null arm A′ − A) that decides whether a row says anything.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { script } from "./godview-perf-runs";

type Arm = Record<string, number | null>;
interface Row {
  key: string;
  base: number | null;
  change: number | null;
  effect: number | null;
  nullArm: number | null;
  spread: number | null;
  clear: boolean;
}
interface Method {
  GPU_PIECES_METRICS: readonly (readonly [string, string, string, number])[];
  median(values: number[]): number | null;
  roundOrder(round: number): string[];
  launchSearch(scene: string, arm: string, bQuery?: string): string;
  sceneRows(rounds: { a?: Arm | null; b?: Arm | null; a2?: Arm | null }[]): Row[];
  sceneTable(scene: string, rows: Row[]): string;
  launchMetrics(raw: unknown): Arm;
  detailRates(raw: unknown): Record<string, number>;
}

let method: Method;
beforeAll(async () => {
  method = await script<Method>("perf-gpu-pieces-method.mjs");
});

const rowOf = (rows: Row[], key: string): Row => {
  const row = rows.find((each) => each.key === key);
  if (row === undefined) throw new Error(`no row ${key}`);
  return row;
};

describe("a scene's own counts become rates over the span (GP-9)", () => {
  const raw = {
    seconds: 5,
    before: { TaskDuration: 0, ScriptDuration: 0, LayoutDuration: 0, RecalcStyleDuration: 0 },
    after: { TaskDuration: 0, ScriptDuration: 0, LayoutDuration: 0, RecalcStyleDuration: 0 },
    cpu: { renderer: 1, gpu: 1 },
    frameIntervals: [],
    canvases: [],
  };

  it("says the desk's frames, those from its kept copy, the marks' draws and the loop's steps, each a second", () => {
    const metrics = method.launchMetrics({
      ...raw,
      counts: {
        before: { deskFrames: 100, keptFrames: 10, marksDraws: 90, loopSteps: 1_000 },
        after: { deskFrames: 250, keptFrames: 150, marksDraws: 240, loopSteps: 1_600 },
      },
    });
    expect(metrics["deskFrames"]).toBeCloseTo(30);
    expect(metrics["keptFrames"]).toBeCloseTo(28);
    expect(metrics["marksDraws"]).toBeCloseTo(30);
    expect(metrics["loopSteps"]).toBeCloseTo(120);
  });

  it("says nothing for a scene that counts nothing, and nothing for a count one side lacks (an engine with no kept copy)", () => {
    const none = method.launchMetrics(raw);
    for (const key of ["deskFrames", "keptFrames", "marksDraws", "loopSteps"])
      expect(none[key], key).toBeNull();
    const partial = method.launchMetrics({
      ...raw,
      counts: {
        before: { deskFrames: 0, keptFrames: null, marksDraws: 0, loopSteps: 0 },
        after: { deskFrames: 300, keptFrames: null, marksDraws: 300, loopSteps: 600 },
      },
    });
    expect(partial["deskFrames"]).toBeCloseTo(60);
    expect(partial["keptFrames"]).toBeNull();
  });

  it("says a scene's further counts by name, each a rate, for the run's own lines (never the table)", () => {
    const rates = method.detailRates({
      ...raw,
      counts: {
        before: {
          deskFrames: 0,
          detail: { "wake.host": 10, "marks.touches": 4, "loop.sleeps": 1 },
        },
        after: {
          deskFrames: 0,
          detail: { "wake.host": 160, "marks.touches": 4, "wake.input": 50 },
        },
      },
    });
    expect(rates).toEqual({ "wake.host": 30, "marks.touches": 0, "wake.input": 10 });
    expect(method.detailRates(raw)).toEqual({});
  });

  it("names the four among the metrics, after the frames and before the canvases", () => {
    const keys = method.GPU_PIECES_METRICS.map(([key]) => key);
    expect(keys.slice(keys.indexOf("frameP95Ms") + 1, keys.indexOf("canvases"))).toEqual([
      "deskFrames",
      "keptFrames",
      "marksDraws",
      "loopSteps",
    ]);
  });
});

describe("a launch's raw reads become figures over its span", () => {
  it("says the main thread's work a second, the frames a second, and only the canvases that are shown", () => {
    const metrics = method.launchMetrics({
      seconds: 4,
      before: {
        TaskDuration: 1,
        ScriptDuration: 0.5,
        LayoutDuration: 0.1,
        RecalcStyleDuration: 0.1,
      },
      after: {
        TaskDuration: 1.2,
        ScriptDuration: 0.58,
        LayoutDuration: 0.12,
        RecalcStyleDuration: 0.14,
      },
      cpu: { renderer: 5, gpu: 12 },
      frameIntervals: Array.from({ length: 240 }, (_, index) => (index === 239 ? 40 : 16.7)),
      canvases: [
        { width: 2000, height: 1000, shown: true },
        { width: 4000, height: 4000, shown: false },
      ],
    });
    expect(metrics["taskMs"]).toBeCloseTo(50);
    expect(metrics["scriptMs"]).toBeCloseTo(20);
    expect(metrics["layoutStyleMs"]).toBeCloseTo(15);
    expect(metrics["rendererCpu"]).toBe(5);
    expect(metrics["gpuCpu"]).toBe(12);
    expect(metrics["framesPerSecond"]).toBe(60);
    expect(metrics["frameP95Ms"]).toBeCloseTo(16.7);
    expect(metrics["canvases"]).toBe(1);
    expect(metrics["canvasMegapixels"]).toBe(2);
  });
});

describe("a launch's page query: the scene's, and the runner's --b-query in the change's arm alone (LG-2b)", () => {
  it("names the scene and its own query in every arm", () => {
    for (const arm of ["a", "b", "a2"]) {
      expect(method.launchSearch("chrome", arm)).toBe("lab=chrome");
      expect(method.launchSearch("chat?state=thread", arm)).toBe("lab=chat&state=thread");
    }
  });

  it("appends --b-query to the change's launches only, however it is spelled, so one build is read against itself", () => {
    const scene = "glass?pan=1&by=lens";
    expect(method.launchSearch(scene, "a", "&by=frame")).toBe("lab=glass&pan=1&by=lens");
    expect(method.launchSearch(scene, "a2", "&by=frame")).toBe("lab=glass&pan=1&by=lens");
    expect(method.launchSearch(scene, "b", "&by=frame")).toBe("lab=glass&pan=1&by=lens&by=frame");
    expect(method.launchSearch(scene, "b", "by=frame")).toBe("lab=glass&pan=1&by=lens&by=frame");
    expect(method.launchSearch("glass", "b", "?by=none")).toBe("lab=glass&by=none");
    expect(method.launchSearch(scene, "b", "")).toBe("lab=glass&pan=1&by=lens");
  });
});

describe("a round launches the change between two launches of its base", () => {
  it("turns the order each round, the change always in the middle", () => {
    expect(method.roundOrder(1)).toEqual(["a", "b", "a2"]);
    expect(method.roundOrder(2)).toEqual(["a2", "b", "a"]);
    expect(method.roundOrder(3)).toEqual(["a", "b", "a2"]);
  });
});

describe("a scene's rows are read paired, against the null arm", () => {
  const round = (a: number, b: number, a2: number) => ({
    a: { taskMs: a },
    b: { taskMs: b },
    a2: { taskMs: a2 },
  });

  it("calls an effect clear only when it is larger than the base differs from itself", () => {
    const rows = method.sceneRows([round(30, 20, 31), round(32, 21, 30), round(29, 20, 30)]);
    const task = rowOf(rows, "taskMs");
    expect(task.base).toBe(30);
    expect(task.change).toBe(20);
    expect(task.effect).toBe(-10);
    expect(task.spread).toBe(2);
    expect(task.clear).toBe(true);
  });

  it("calls a change the size of the weather inside the null arm", () => {
    const rows = method.sceneRows([round(30, 31, 33), round(32, 31, 29), round(29, 30, 31)]);
    const task = rowOf(rows, "taskMs");
    expect(task.effect).toBe(1);
    expect(task.spread).toBe(3);
    expect(task.clear).toBe(false);
  });

  it("pairs by round: a round whose arm gave no answer is left out of that pairing, never read as zero", () => {
    const rows = method.sceneRows([
      round(30, 20, 30),
      { a: { taskMs: 31 }, b: null, a2: { taskMs: 31 } },
    ]);
    const task = rowOf(rows, "taskMs");
    expect(task.effect).toBe(-10);
    expect(task.nullArm).toBe(0);
  });

  it("says a metric no launch reported as not read", () => {
    const rows = method.sceneRows([round(30, 20, 30)]);
    const gpu = rowOf(rows, "gpuCpu");
    expect(gpu.effect).toBeNull();
    expect(gpu.clear).toBe(false);
    expect(method.sceneTable("chat", rows)).toContain(
      "| GPU process | — % of a core | — % of a core | — | — | not read |",
    );
  });

  it("writes one table row a metric, in the metrics' own order", () => {
    const table = method.sceneTable(
      "chat",
      method.sceneRows([round(30, 20, 31), round(32, 21, 30)]),
    );
    const body = table.split("\n").slice(4);
    expect(body).toHaveLength(method.GPU_PIECES_METRICS.length);
    expect(body[0]).toContain(
      "| main thread, all tasks | 31.0 ms/s | 20.5 ms/s | -10.5 (-34%) | 2.0 | clear of the null arm |",
    );
  });
});

describe("the middle of a list", () => {
  it("is the middle value, the mean of the two middles, and nothing for none", () => {
    expect(method.median([3, 1, 2])).toBe(2);
    expect(method.median([4, 1, 2, 3])).toBe(2.5);
    expect(method.median([])).toBeNull();
    expect(method.median([Number.NaN, 5])).toBe(5);
  });
});
