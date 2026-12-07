// @vitest-environment happy-dom
/**
 * Item 550 (2026-11-18); GP-6e (2026-12-04) — THE AT-WORK LAYER (DESIGN.md §8 "At work on the mat", §6 "At work on the
 * mat" and M5, §2.10 "the desk is a stage"). The marks are drawn by their pass in the desk's own frame
 * (`at-work-pass.ts`); here the pass is played as the desk draws it — each frame steps the layer's memory
 * (`stepAtWorkPlaced`) and hands the frame back (`present`) — over a door the test moves, a stand-in atlas and a
 * stand-in stage, on a clock of the test's own:
 *   THE FORMS: the DOM form until the pass's door says `ready`, the root spells the tokens and a sticker can be baked;
 *     the door's word moves the form (never a poll) and the desk is woken to draw in it; refused, struck or ended, the
 *     DOM form and why;
 *   THE DOM FORM is stepped on the desk's step, still: an acting mark asks for frames only through its arrival's fade,
 *     and none at rest; hidden, nothing is stepped or asked;
 *   SLEEP AND WAKE: the layer runs no loop: what moves outside a frame wakes the desk through the pass's door in its
 *     form and the desk's own step in the DOM form; nothing while hidden;
 *   THE FOCUS: while something else is in hand a mark dims over the hand's 560 ms pickup and returns over its 440 ms
 *     put-back (ICE's `HOLD`), both on the island curve, asking for frames only while it moves; a spark's live star on
 *     its stage, its still and the chips dim with it;
 *   THE HAND'S COVER: the object behind the hand lies under it, the held one's not, through the put-back; a spark's
 *     still, chip and live star whose centre it covers stand at none;
 *   THE TOKENS are read at the mount and after a theme's turn, never inside a frame; a root not yet spelled is read
 *     again until it is;
 *   THE STAGE: a spark's live star drawn on the desk's stage in each frame while its work moves, its still standing
 *     aside, its frames asked; let go once the ambient is over, and no frame asked after; its context lost, the still
 *     again and no new stage; made after the frame that wants it and sized on its box's resize, never measuring in a
 *     frame;
 *   THE STATUS is Chat's: the stage's face wears the status Chat's list holds, its props by the switch; a change of it
 *     alone wakes the desk and keeps the star live for the ambient; with no entry the star is its still; a smoke's
 *     lent spark stands in only where Chat reads none;
 *   REDUCED MOTION turned at rest wakes the desk at once;
 *   THE WALL: only the desk door takes up the smokes' switch and lent sparks, and only the mount reads the switch and a
 *     lent seed;
 *   THE PACK: each named texel where the shader reads it, for one object with three strokes and three seats; a star
 *     seat whose face is not dealt packs no opacity, so throws no shadow; the objects capped; the pass's one buffer
 *     written in place; the cover packed;
 *   WHAT IT PLACES (LG-2b, 2026-12-06): each frame reports the boxes its elements stand in at an opacity over the canvas
 *     — a still star's face, a chip's whole width, a live star on its stage in place of its still — and none while
 *     hidden or once disposed.
 * Red first: the switch's commit makes these hold.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { HOLD, type HostPassDoor, type HostPassState } from "@vibecook/ice/desk";
import { AGENT_CATALOG, type AtWorkState } from "@vibefield/contracts";
import type {
  DrivenFace,
  DrivenStage,
  Sparklings,
  SparkStatus,
} from "@vibefield/design-kit/spark-face";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AT_WORK_ATLAS,
  type AtWorkAtlas,
  type AtWorkPrintedStar,
} from "../src/field/desk/at-work/at-work-atlas";
import {
  type AtWorkInks,
  neutralInkOf,
  starlightInkOf,
} from "../src/field/desk/at-work/at-work-ink";
import {
  AT_WORK_FOCUS,
  AT_WORK_INK_PACE,
  AT_WORK_LAYER,
  AT_WORK_PACE,
  type AtWorkCells,
  type AtWorkLayer,
  type AtWorkLayerSeams,
  type AtWorkLentSpark,
  type AtWorkScene,
  type AtWorkStageSeams,
  atWorkCellsOf,
  atWorkDue,
  atWorkOnScreen,
  atWorkRenders,
  atWorkStageFrames,
  countAtWorkRender,
  createAtWorkLayer,
  lendAtWorkSparks,
  lentAtWorkSeed,
  packAtWork,
  stepAtWorkPlaced,
} from "../src/field/desk/at-work/at-work-layer";
import {
  AT_WORK,
  AT_WORK_EASE,
  AT_WORK_MOTION,
  AT_WORK_STAR_PROPS,
  type ScreenFrame,
  stepAtWork,
} from "../src/field/desk/at-work/at-work-model";
import type { AtWorkRow } from "../src/field/desk/at-work/at-work-rows";
import { AT_WORK_ROWS } from "../src/field/desk/at-work/at-work-shader";
import { atWorkIds, atWorkPlacementsOf } from "../src/field/desk/at-work/at-work-shape";
import type { AtWorkBoard } from "../src/field/desk/at-work/at-work-store";
import { AT_WORK_WGSL } from "../src/field/desk/at-work/at-work-wgsl";
import { createDeskGlassItems } from "../src/field/desk/glass/desk-glass-items";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

beforeEach(() => {
  // no observer here: a size the test does not set never asks for a frame of its own
  vi.stubGlobal("ResizeObserver", undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function must<T>(value: T | null): T {
  if (value === null) throw new Error("the fixture did not read");
  return value;
}

/** The root's tokens as a fixture theme spells them (the shader's and the ink's tests read tokens.css's own). */
const TOKENS: Readonly<Record<string, string>> = {
  "--vf-atwork-neutral": "rgb(177 170 157)",
  "--vf-atwork-pearl": "rgb(240 231 214)",
  "--vf-atwork-pearl-deep": "rgb(137 130 153)",
  "--vf-atwork-pearl-rose": "rgb(253 196 227)",
  "--vf-atwork-pearl-aqua": "rgb(167 237 236)",
  "--vf-atwork-print": "rgb(22 23 27)",
  "--vf-atwork-cast": "rgb(14 26 10)",
  "--vf-atwork-cast-night": "rgb(5 5 9)",
  "--vf-sticker-edge": "rgb(255 255 255)",
  "--vf-sticker-cut": "rgb(0 0 0 / 12%)",
  "--vf-mat-ground": "rgb(61 90 48)",
};
const read = (token: string): string => TOKENS[token] ?? "";
const STARLIGHT = must(starlightInkOf(read));
const INKS: AtWorkInks = {
  neutral: must(neutralInkOf(read("--vf-atwork-neutral"), STARLIGHT)),
  starlight: STARLIGHT,
};

// agents by their catalog ids, never spelled here (R23b's spirit: a mark is looked up by id)
const AGENT = AGENT_CATALOG[0]?.id ?? "agent";
const SPARK = "sp-vela0001";
const KEY = "k1";
/** A 240 × 160 object, its corner 10, square to the view. */
const FRAME: ScreenFrame = { cx: 400, cy: 300, hx: 120, hy: 80, angle: 0, r: 10 };
const VIEW = { width: 800, height: 600 } as const;

/** A printed star as the atlas would hand one. */
const PRINTED: AtWorkPrintedStar = {
  cell: 6,
  tone: { c: [0.1, 0.2, 0.3], a: [0.4, 0.5, 0.6], b: [0.7, 0.8, 0.9] },
};

function row(run: string, state: AtWorkState, since = 1, ids: Partial<AtWorkRow> = {}): AtWorkRow {
  return { run, handle: `${run} in vibe-field`, agent: AGENT, state, since, ...ids };
}

/** A board of these objects; `landed`: its runs were at work when the feed began, so they stand settled. */
function boardOf(
  objects: Readonly<Record<string, readonly AtWorkRow[]>>,
  landed = true,
  epoch = 0,
): AtWorkBoard {
  const entries = Object.entries(objects);
  return {
    docId: "doc",
    objects: new Map(
      entries.map(([key, agents]) => [key, { ref: "vf:obj/abcd1234", key, agents }] as const),
    ),
    landed: landed
      ? new Map(entries.map(([key, agents]) => [key, new Set(agents.map((a) => a.run))] as const))
      : new Map(),
    epoch,
  };
}

function sceneOf(
  board: AtWorkBoard,
  extra: { readonly frame?: ScreenFrame; readonly dimmed?: boolean } = {},
): AtWorkScene {
  return {
    board,
    placed: [...board.objects.keys()].map((key) => ({
      key,
      frame: extra.frame ?? FRAME,
      heldByYou: false,
      fade: 1,
      dimmed: extra.dimmed ?? false,
      held: false,
    })),
    zoom: 1,
  };
}

// ———————————————————————————————————————————————————————————————— the stand-ins

/** An atlas that bakes nothing but answers every cell (or none, `bake: false`). */
function stubAtlas(opts: { readonly bake?: boolean; readonly star?: AtWorkPrintedStar } = {}) {
  const { cell, cols } = AT_WORK_ATLAS;
  const data = new Uint8Array(cols * cell * cell * 2);
  const listeners = new Set<() => void>();
  const atlas: AtWorkAtlas = {
    canBake: () => opts.bake ?? true,
    mark: () => 2,
    count: () => 3,
    star: () => opts.star,
    crewSeat: () => [1.5, -2.5] as const,
    texels: () => ({ data, width: cols * cell, height: cell, revision: 1 }),
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
  const bake = (): void => {
    for (const fn of [...listeners]) fn();
  };
  return { atlas, bake };
}

/** A door the test moves, and the desk's own wakes, as the keeper links them. */
function linkOf(state: HostPassState = "ready") {
  let now: HostPassState = state;
  const listeners = new Set<(state: HostPassState, reason?: string) => void>();
  const counts = { doorWakes: 0, deskWakes: 0 };
  const door: HostPassDoor = {
    status: () => now,
    onStatus(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    wake() {
      counts.doorWakes += 1;
    },
    remove() {},
  };
  return {
    link: {
      door,
      wake: () => {
        counts.deskWakes += 1;
      },
    },
    counts,
    move(next: HostPassState, reason?: string) {
      now = next;
      for (const fn of [...listeners]) fn(next, reason);
    },
  };
}

/** A stage the test watches: what it was told to place, how often it rendered, whether it was let go. */
interface FakeStage {
  readonly stage: DrivenStage;
  readonly canvas: HTMLCanvasElement;
  readonly placed: Map<string, DrivenFace>;
  renders: number;
  released: boolean;
}

/** A stand-in kit for the stage; `measured` is told each time the engine would measure its canvas (made, sized). */
function stageKit(measured: (what: "create" | "resize") => void = () => {}): {
  readonly kit: AtWorkStageSeams;
  readonly made: FakeStage[];
} {
  const made: FakeStage[] = [];
  const kit: AtWorkStageSeams = {
    load: () => Promise.resolve({} as Sparklings),
    create: (canvas) => {
      measured("create");
      const placed = new Map<string, DrivenFace>();
      const one: FakeStage = {
        canvas,
        placed,
        renders: 0,
        released: false,
        stage: {
          place: (id, face) => {
            placed.set(id, face);
          },
          drop: (id) => {
            placed.delete(id);
          },
          render: () => {
            one.renders += 1;
          },
          resize: () => {
            measured("resize");
          },
          frames: () => one.renders,
          release: () => {
            one.released = true;
          },
          released: () => one.released,
        },
      };
      made.push(one);
      return one.stage;
    },
    canvas: () => document.createElement("canvas"),
  };
  return { kit, made };
}

/** A stage whose engine never arrives (a row that draws no spark). */
const NO_STAGE: AtWorkStageSeams = {
  load: () => new Promise<Sparklings>(() => {}),
  create: () => null,
  canvas: () => null,
};

/** The test's clock: its timers and its token reads. */
interface Clock {
  now: number;
  tokenReads: number;
  readonly timers: Map<number, { readonly fn: () => void; readonly at: number }>;
}

function harness(extra: Partial<AtWorkLayerSeams> & { readonly bake?: boolean } = {}) {
  const c: Clock = { now: 1_000, tokenReads: 0, timers: new Map() };
  let id = 0;
  const { atlas, bake } = stubAtlas({ bake: extra.bake ?? true });
  const seams: AtWorkLayerSeams = {
    now: () => c.now,
    setTimer: (fn, ms) => {
      id += 1;
      c.timers.set(id, { fn, at: c.now + ms });
      return id;
    },
    clearTimer: (timer) => {
      c.timers.delete(timer as number);
    },
    token: (name) => {
      c.tokenReads += 1;
      return TOKENS[name] ?? "";
    },
    sparkSeed: () => null,
    sparkStatus: () => null,
    atlas: () => atlas,
    stage: NO_STAGE,
    ...extra,
  };
  /** The clock `ms` on, and the timers due by then run. */
  const advance = (ms = 16): void => {
    c.now += ms;
    for (const [key, timer] of [...c.timers].sort((a, b) => a[1].at - b[1].at)) {
      if (timer.at > c.now || !c.timers.has(key)) continue;
      c.timers.delete(key);
      timer.fn();
    }
  };
  return { c, seams, advance, bake };
}

function mounted(layer: AtWorkLayer): HTMLElement {
  const host = document.createElement("div");
  layer.attach(host);
  return host;
}

/** The pass as the desk draws it: one frame of `scene` at `now`, stepped over the layer's memory and handed back.
 * What it drew, and when it asks for the next. */
function passFrame(layer: AtWorkLayer, scene: AtWorkScene, now: number) {
  const { drawn } = stepAtWorkPlaced(layer.memory, scene, now, {
    still: layer.reduced(),
    focusStill: false,
    inks: INKS,
    sparkStatus: layer.statusOf,
  });
  const staged = layer.present({ drawn, hand: scene.hand ?? null, view: VIEW, now });
  const shown = drawn.filter((d) => atWorkOnScreen(d.frame, d.marks, VIEW));
  return { drawn, staged, due: atWorkDue(layer.memory, shown, now, staged) };
}

const texelOf = (data: Float32Array, row: number, texel: number): number[] => {
  const at = (row * AT_WORK_ROWS.texels + texel) * 4;
  return Array.from(data.subarray(at, at + 4));
};

function near(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length);
  for (const [i, value] of expected.entries()) expect(actual[i]).toBeCloseTo(value, 4);
}

/** The promises in flight settle (the stage's engine arriving). */
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

// ———————————————————————————————————————————————————————————————— the forms

describe("the forms: the pass where it can draw, the DOM form where it cannot (DESIGN.md §8, GP-6e)", () => {
  it("stands in the DOM form until the door says ready; the door's word moves the form and wakes the desk to draw in it", () => {
    const { seams } = harness();
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    expect(layer.form()).toBe("dom");
    expect(layer.record().pass).toBe("unasked");
    expect(layer.record().why).toMatch(/no mark has asked/u);
    const desk = linkOf("pending");
    layer.link(desk.link);
    expect(layer.form()).toBe("dom");
    expect(layer.record().why).toMatch(/being made/u);
    layer.atlas();
    desk.move("ready");
    expect(layer.form()).toBe("pass");
    expect(layer.record().why).toBeNull();
    // ready: the pass's door is woken to draw the first frame in it
    expect(desk.counts.doorWakes).toBe(1);
    desk.move("struck", "its prepare threw (strike 3 of 3)");
    expect(layer.form()).toBe("dom");
    expect(layer.record().why).toMatch(/struck: its prepare threw/u);
    // struck: the desk is woken for the DOM form's step
    expect(desk.counts.deskWakes).toBe(1);
    layer.dispose();
  });

  it("stands in the DOM form where the window can bake no sticker, or the root spells no token yet — read again until it does", () => {
    const unbaked = createAtWorkLayer(harness({ bake: false }).seams);
    mounted(unbaked);
    unbaked.link(linkOf().link);
    unbaked.atlas();
    expect(unbaked.form()).toBe("dom");
    expect(unbaked.record().why).toMatch(/bake no sticker/u);
    unbaked.dispose();
    let spelled = false;
    const { seams, advance } = harness({
      token: (name) => (spelled ? (TOKENS[name] ?? "") : ""),
    });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const desk = linkOf();
    layer.link(desk.link);
    layer.atlas();
    expect(layer.form()).toBe("dom");
    expect(layer.record().why).toMatch(/tokens/u);
    spelled = true;
    advance(AT_WORK_LAYER.tokenRetryMs);
    expect(layer.form()).toBe("pass");
    // the tokens read moved the form: the desk is woken to draw in it
    expect(desk.counts.doorWakes).toBe(1);
    // the owner says the root changed: the tokens are read at once
    spelled = false;
    layer.setTokens();
    expect(layer.form()).toBe("dom");
    layer.dispose();
  });
});

// ———————————————————————————————————————————————————————————————— the DOM form

describe("the DOM form is stepped on the desk's step, and is still (DESIGN.md §8, §6 M5)", () => {
  it("places its frames from the scene; an acting mark asks for steps only through its arrival's fade, and none at rest", () => {
    const { c, seams } = harness();
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const board = boardOf({ [KEY]: [row("r1", "acting")] }, false);
    layer.stepDom(sceneOf(board), VIEW, c.now);
    expect(layer.shape().form).toBe("dom");
    expect(layer.shape().objects.map((o) => o.key)).toEqual([KEY]);
    // fading in: the next step asked at the pace
    expect(layer.due()).toBe(c.now + AT_WORK_PACE);
    while (c.now < 1_000 + AT_WORK_MOTION.drawMs / 2 + 40) {
      c.now += 16;
      layer.stepDom(sceneOf(board), VIEW, c.now);
    }
    // still past it: the acting ink never moves in the DOM form
    for (let i = 0; i < 30; i += 1) {
      c.now += 16;
      layer.stepDom(sceneOf(board), VIEW, c.now);
    }
    expect(layer.due()).toBe(Number.POSITIVE_INFINITY);
    expect(layer.record().wakeAt).toBeNull();
    layer.dispose();
  });

  it("is not stepped in the pass's form, nor while hidden; hidden, it asks nothing and shows nothing", () => {
    const { c, seams } = harness();
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const board = boardOf({ [KEY]: [row("r1", "open")] });
    layer.stepDom(sceneOf(board), VIEW, c.now);
    const frames = layer.record().frames;
    layer.setHidden("cover");
    layer.stepDom(sceneOf(board), VIEW, c.now + 16);
    expect(layer.record().frames).toBe(frames);
    expect(layer.due()).toBe(Number.POSITIVE_INFINITY);
    expect(layer.shape()).toEqual({ form: "dom", hidden: "cover", objects: [] });
    layer.setHidden(null);
    layer.link(linkOf().link);
    layer.atlas();
    expect(layer.form()).toBe("pass");
    layer.stepDom(sceneOf(board), VIEW, c.now + 32);
    expect(layer.record().frames).toBe(frames);
    expect(layer.due()).toBe(Number.POSITIVE_INFINITY);
    layer.dispose();
  });
});

// ———————————————————————————————————————————————————————————————— sleep and wake

describe("the layer runs no loop: what moves outside a frame wakes the desk (DESIGN.md §6 M5)", () => {
  it("wakes the pass's door in its form, the desk's own step in the DOM form, and nothing while hidden or with no desk", () => {
    const { seams, bake } = harness();
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    layer.touch();
    const desk = linkOf();
    layer.link(desk.link);
    layer.atlas();
    layer.touch();
    expect(desk.counts.doorWakes).toBe(1);
    // a bake landing is a touch
    bake();
    expect(desk.counts.doorWakes).toBe(2);
    layer.setHidden("board");
    const asleep = desk.counts.doorWakes;
    layer.touch();
    bake();
    expect(desk.counts.doorWakes).toBe(asleep);
    // lifted: the desk is woken at once
    layer.setHidden(null);
    expect(desk.counts.doorWakes).toBe(asleep + 1);
    desk.move("refused", "a GPU error in its own scope");
    const wakes = desk.counts.deskWakes;
    layer.touch();
    expect(desk.counts.deskWakes).toBe(wakes + 1);
    layer.dispose();
  });

  it("asks the next frame at the ink's pace while only the ink at work moves, and at the gesture's while anything else does (GP-8)", () => {
    const { c, seams } = harness();
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    expect(AT_WORK_PACE).toBe(12.5);
    expect(AT_WORK_INK_PACE).toBeCloseTo((7 / 8) * (1000 / 30), 9);
    // between a 120 Hz display's third vsync and its fourth, and under a 60 Hz display's second
    expect(AT_WORK_INK_PACE).toBeGreaterThan(3 * (1000 / 120) + 2);
    expect(AT_WORK_INK_PACE).toBeLessThan(4 * (1000 / 120) - 2);
    // a mark already at work when the feed began: it lands, and its ink runs
    const reading = sceneOf(boardOf({ [KEY]: [row("r1", "reading")] }));
    let last = passFrame(layer, reading, c.now);
    while (c.now < 3_000) {
      c.now += 16;
      last = passFrame(layer, reading, c.now);
    }
    expect(last.due).toBe(c.now + AT_WORK_INK_PACE);
    // a second agent arrives on it: a gesture, at its pace, until it has settled
    const joined = sceneOf(boardOf({ [KEY]: [row("r1", "reading"), row("r2", "acting")] }, false));
    c.now += 16;
    last = passFrame(layer, joined, c.now);
    expect(last.due).toBe(c.now + AT_WORK_PACE);
    while (c.now < 8_000) {
      c.now += 16;
      last = passFrame(layer, joined, c.now);
    }
    expect(last.due).toBe(c.now + AT_WORK_INK_PACE);
    layer.dispose();
  });

  it("asks the pass's next frame from the drawn marks alone: at the pace while one moves, none at rest", () => {
    const { c, seams } = harness();
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const arriving = sceneOf(boardOf({ [KEY]: [row("r1", "reading")] }, false));
    expect(passFrame(layer, arriving, c.now).due).toBe(c.now + AT_WORK_PACE);
    const still = sceneOf(boardOf({ [KEY]: [row("r1", "open")] }));
    const rest = createAtWorkLayer(harness().seams);
    expect(passFrame(rest, still, 1_000).due).toBe(Number.POSITIVE_INFINITY);
    expect(passFrame(rest, still, 5_000).due).toBe(Number.POSITIVE_INFINITY);
    // off screen: nothing asked
    const away = sceneOf(boardOf({ [KEY]: [row("r1", "reading")] }, false), {
      frame: { ...FRAME, cx: -5_000 },
    });
    const off = createAtWorkLayer(harness().seams);
    expect(passFrame(off, away, 1_000).due).toBe(Number.POSITIVE_INFINITY);
    expect(off.record().onScreen).toBe(0);
    layer.dispose();
    rest.dispose();
    off.dispose();
  });
});

// ———————————————————————————————————————————————————————————————— the focus

describe("the marks dim with the out-of-focus desk at the hand's own pace (DESIGN.md §6 Something in hand, §8 When not)", () => {
  it("dims over the pickup's 560 ms and returns over the put-back's 440, both on the island curve, asking for frames only while it moves", () => {
    // the hand's own times (ICE's `HOLD`), never the bar's travel
    expect([AT_WORK_FOCUS.inMs, AT_WORK_FOCUS.outMs]).toEqual([HOLD.inMs, HOLD.outMs]);
    expect([HOLD.inMs, HOLD.outMs]).toEqual([560, 440]);
    const { c, seams } = harness();
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const board = boardOf({ [KEY]: [row("r1", "open")] });
    let last = passFrame(layer, sceneOf(board), c.now);
    const opacity = (): number => last.drawn[0]?.marks.strokes[0]?.opacity ?? Number.NaN;
    const level = (from: number, to: number, p: number): number =>
      from + (to - from) * AT_WORK_EASE.island(p);
    expect(opacity()).toBeCloseTo(1, 4);
    // something else is taken in hand
    const t0 = c.now;
    while (c.now < t0 + AT_WORK_FOCUS.inMs / 2) {
      c.now += 20;
      last = passFrame(layer, sceneOf(board, { dimmed: true }), c.now);
    }
    const p = (c.now - t0 - 20) / AT_WORK_FOCUS.inMs;
    expect(opacity()).toBeCloseTo(level(1, AT_WORK_FOCUS.dimmed, p), 4);
    expect(last.due).toBe(c.now + AT_WORK_PACE);
    while (c.now < t0 + AT_WORK_FOCUS.inMs + 40) {
      c.now += 20;
      last = passFrame(layer, sceneOf(board, { dimmed: true }), c.now);
    }
    expect(opacity()).toBeCloseTo(AT_WORK_FOCUS.dimmed, 4);
    expect(last.due).toBe(Number.POSITIVE_INFINITY);
    // it is put back
    const t1 = c.now;
    while (c.now < t1 + AT_WORK_FOCUS.outMs / 2) {
      c.now += 20;
      last = passFrame(layer, sceneOf(board), c.now);
    }
    const q = (c.now - t1 - 20) / AT_WORK_FOCUS.outMs;
    expect(opacity()).toBeCloseTo(level(AT_WORK_FOCUS.dimmed, 1, q), 4);
    expect(last.due).toBe(c.now + AT_WORK_PACE);
    while (c.now < t1 + AT_WORK_FOCUS.outMs + 40) {
      c.now += 20;
      last = passFrame(layer, sceneOf(board), c.now);
    }
    expect(opacity()).toBeCloseTo(1, 4);
    expect(last.due).toBe(Number.POSITIVE_INFINITY);
    layer.dispose();
  });

  it("dims a spark's live star on its stage with the mark: its alpha at the dimmed level of its own by 560 + 40 ms", async () => {
    const run = "s1";
    const starId = atWorkIds.seat(KEY, run, "star");
    const { kit, made } = stageKit();
    const { c, seams, advance } = harness({
      stage: kit,
      sparkSeed: () => 7,
      sparkStatus: () => "reviewing",
    });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const still = document.createElement("div");
    layer.bind(starId, still);
    const board = boardOf({ [KEY]: [row(run, "reading", 1, { spark: SPARK })] });
    passFrame(layer, sceneOf(board), c.now);
    await settle();
    passFrame(layer, sceneOf(board), c.now);
    advance(100);
    passFrame(layer, sceneOf(board), c.now);
    const alpha = (): number => made[0]?.placed.get(starId)?.alpha ?? Number.NaN;
    const undimmed = alpha();
    expect(undimmed).toBeGreaterThan(0);
    // something else is taken in hand: the star stays live on its stage, its still aside, and dims with the mark
    const t0 = c.now;
    while (c.now < t0 + AT_WORK_FOCUS.inMs + 40) {
      advance(20);
      passFrame(layer, sceneOf(board, { dimmed: true }), c.now);
    }
    expect(made).toHaveLength(1);
    expect(still.style.opacity).toBe("0.000");
    expect(alpha()).toBeCloseTo(AT_WORK_FOCUS.dimmed * undimmed, 4);
    layer.dispose();
  });

  it("dims a spark's still and its chip with the mark at rest: each written at the dimmed level by 560 + 40 ms", () => {
    const run = "s1";
    const starId = atWorkIds.seat(KEY, run, "star");
    const chipId = atWorkIds.chip(KEY, run);
    const { c, seams } = harness({ sparkSeed: () => 7, sparkStatus: () => "asking" });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const still = document.createElement("div");
    const chip = document.createElement("div");
    layer.bind(starId, still);
    layer.bind(chipId, chip);
    // landed open, its status first read: its star is its still, and Asking you stands its chip
    const board = boardOf({ [KEY]: [row(run, "open", 1, { spark: SPARK })] });
    passFrame(layer, sceneOf(board), c.now);
    expect(layer.shape().objects[0]?.chips).toEqual([{ run, word: "needs-you" }]);
    expect(still.style.opacity).toBe("1.000");
    expect(chip.style.opacity).toBe("1.000");
    // something else is taken in hand
    const t0 = c.now;
    while (c.now < t0 + AT_WORK_FOCUS.inMs + 40) {
      c.now += 20;
      passFrame(layer, sceneOf(board, { dimmed: true }), c.now);
    }
    expect(still.style.opacity).toBe(AT_WORK_FOCUS.dimmed.toFixed(3));
    expect(chip.style.opacity).toBe(AT_WORK_FOCUS.dimmed.toFixed(3));
    layer.dispose();
  });

  it('places a chip at the opacity the model gives it: at the object\'s fade of 0.35, written "0.350"', () => {
    const rows = [row("a1", "needs-you")];
    const chipAt = (fade: number) => {
      const marks = stepAtWork(undefined, {
        rows,
        frame: FRAME,
        zoom: 1,
        now: 0,
        reducedMotion: false,
        heldByYou: false,
        inks: INKS,
        sparkStatus: () => null,
        landed: new Set(["a1"]),
        fade,
      }).marks;
      const placed = atWorkPlacementsOf(
        [{ key: KEY, frame: FRAME, marks }],
        "pass",
        () => 120,
        VIEW.width,
      );
      return placed.find((place) => place.id === atWorkIds.chip(KEY, "a1"));
    };
    expect(chipAt(1)?.opacity).toBe("1.000");
    expect(AT_WORK_FOCUS.dimmed).toBe(0.35);
    expect(chipAt(AT_WORK_FOCUS.dimmed)?.opacity).toBe("0.350");
  });
});

// ———————————————————————————————————————————————————————————————— the hand's cover

describe("the object in hand covers the marks behind it (DESIGN.md §8 When not; the pages room's second live run, 2026-11-24)", () => {
  const HELD = "k-held";
  /** a pane lifted to the middle of the view, large: its silhouette as the hand draws it */
  const HAND: ScreenFrame = { cx: 400, cy: 300, hx: 360, hy: 260, angle: 0, r: 16 };
  /** one object behind the hand (dimmed while anything is in hand) and the held one, whose own marks go grey */
  const coverScene = (board: AtWorkBoard, hand: ScreenFrame | null): AtWorkScene => ({
    ...sceneOf(board),
    placed: [
      { key: KEY, frame: FRAME, heldByYou: false, fade: 1, dimmed: hand !== null, held: false },
      {
        key: HELD,
        frame: hand ?? HAND,
        heldByYou: hand !== null,
        fade: 1,
        dimmed: false,
        held: hand !== null,
      },
    ],
    hand,
  });
  const both = (): AtWorkBoard =>
    boardOf({ [KEY]: [row("r1", "open")], [HELD]: [row("r2", "open")] });

  it("the object behind lies under the hand, the held one's not — through the put-back — and none once it has landed", () => {
    const { c, seams } = harness();
    const layer = createAtWorkLayer(seams);
    const under = (scene: AtWorkScene) =>
      passFrame(layer, scene, c.now).drawn.map((d) => [d.key, d.under === true]);
    expect(under(coverScene(both(), HAND))).toEqual([
      [KEY, true],
      [HELD, false],
    ]);
    // Done pressed: nothing is in hand (no object dimmed), but the hand carries the pane home over the one behind
    c.now += 16;
    expect(
      under({
        ...sceneOf(both()),
        placed: [
          { key: KEY, frame: FRAME, heldByYou: false, fade: 1, dimmed: false, held: false },
          { key: HELD, frame: HAND, heldByYou: false, fade: 1, dimmed: false, held: true },
        ],
        hand: HAND,
      }),
    ).toEqual([
      [KEY, true],
      [HELD, false],
    ]);
    // landed: nothing lies under a hand
    c.now += 16;
    expect(under(coverScene(both(), null))).toEqual([
      [KEY, false],
      [HELD, false],
    ]);
    layer.dispose();
  });

  it("a spark's still and its chip whose centre the hand covers stand at none; where the desk shows they dim, never go", () => {
    const run = "s1";
    const starId = atWorkIds.seat(KEY, run, "star");
    const chipId = atWorkIds.chip(KEY, run);
    const { c, seams } = harness({ sparkSeed: () => 7, sparkStatus: () => "asking" });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const still = document.createElement("div");
    const chip = document.createElement("div");
    layer.bind(starId, still);
    layer.bind(chipId, chip);
    const board = boardOf({
      [KEY]: [row(run, "open", 1, { spark: SPARK })],
      [HELD]: [row("r2", "open")],
    });
    const t0 = c.now;
    while (c.now < t0 + AT_WORK_FOCUS.inMs + 40) {
      c.now += 20;
      passFrame(layer, coverScene(board, HAND), c.now);
    }
    expect(still.style.opacity).toBe("0.000");
    expect(chip.style.opacity).toBe("0.000");
    // a small object in hand at the view's corner covers neither: they stand at the dimmed level
    const aside: ScreenFrame = { cx: 60, cy: 60, hx: 40, hy: 30, angle: 0, r: 4 };
    c.now += 20;
    passFrame(layer, coverScene(board, aside), c.now);
    expect(still.style.opacity).toBe(AT_WORK_FOCUS.dimmed.toFixed(3));
    expect(chip.style.opacity).toBe(AT_WORK_FOCUS.dimmed.toFixed(3));
    layer.dispose();
  });

  it("a spark's live star whose centre the hand covers is placed on its stage at no alpha", async () => {
    const run = "s1";
    const starId = atWorkIds.seat(KEY, run, "star");
    const { kit, made } = stageKit();
    const { c, seams, advance } = harness({
      stage: kit,
      sparkSeed: () => 7,
      sparkStatus: () => "reviewing",
    });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const board = boardOf({
      [KEY]: [row(run, "reading", 1, { spark: SPARK })],
      [HELD]: [row("r2", "open")],
    });
    passFrame(layer, coverScene(board, null), c.now);
    await settle();
    passFrame(layer, coverScene(board, null), c.now);
    advance(100);
    passFrame(layer, coverScene(board, null), c.now);
    expect(made[0]?.placed.get(starId)?.alpha ?? 0).toBeGreaterThan(0);
    const t0 = c.now;
    while (c.now < t0 + AT_WORK_FOCUS.inMs + 40) {
      advance(20);
      passFrame(layer, coverScene(board, HAND), c.now);
    }
    expect(made[0]?.placed.get(starId)?.alpha ?? Number.NaN).toBe(0);
    layer.dispose();
  });

  it("DOM form: a covered object's frame stands at none whole, its seats and chips by their centres; uncovered, at one", () => {
    const marks = stepAtWork(undefined, {
      rows: [row("a1", "needs-you")],
      frame: FRAME,
      zoom: 1,
      now: 0,
      reducedMotion: false,
      heldByYou: false,
      inks: INKS,
      sparkStatus: () => null,
      landed: new Set(["a1"]),
    }).marks;
    const placeOf = (under: boolean, hand: ScreenFrame | null) => {
      const placed = atWorkPlacementsOf(
        [{ key: KEY, frame: FRAME, marks, under }],
        "dom",
        () => 120,
        VIEW.width,
        undefined,
        hand,
      );
      return (id: string) => placed.find((place) => place.id === id)?.opacity;
    };
    const object = atWorkIds.object(KEY);
    const sticker = atWorkIds.seat(KEY, "a1", "sticker");
    const chip = atWorkIds.chip(KEY, "a1");
    const covered = placeOf(true, HAND);
    expect(covered(object)).toBe("0");
    expect(covered(sticker)).toBe("0.000");
    expect(covered(chip)).toBe("0.000");
    const free = placeOf(false, HAND);
    expect(free(object)).toBe("1");
    expect(free(sticker)).toBe("1.000");
    // behind a hand that lies far from it: its frame stays
    const far: ScreenFrame = { cx: 40, cy: 40, hx: 20, hy: 20, angle: 0, r: 0 };
    expect(placeOf(true, far)(object)).toBe("1");
    expect(placeOf(true, far)(sticker)).toBe("1.000");
  });

  it("packs the cover as the object row's strokes texel's w: 1 under the hand, else 0", () => {
    const marks = stepAtWork(undefined, {
      rows: [row("a1", "open")],
      frame: FRAME,
      zoom: 1,
      now: 0,
      reducedMotion: false,
      heldByYou: false,
      inks: INKS,
      sparkStatus: () => null,
      landed: new Set(["a1"]),
    }).marks;
    const cells = {
      mark: () => 2,
      count: () => 3,
      star: () => null,
      crewSeat: () => [0, 0] as const,
      face: () => true,
    };
    const packed = packAtWork(
      [
        { frame: FRAME, marks, under: true },
        { frame: FRAME, marks },
      ],
      cells,
    );
    expect(texelOf(packed.data, 0, AT_WORK_ROWS.object.strokes)[3]).toBe(1);
    expect(texelOf(packed.data, 1, AT_WORK_ROWS.object.strokes)[3]).toBe(0);
  });
});

// ———————————————————————————————————————————————————————————————— the seeds, the tokens

describe("a crew star drawn before its spark is read gains it on a touch, with no desk step of its own", () => {
  it("packs no star while the seed is unread, the printed star once it is, and the touch wakes the desk to draw it", () => {
    let seed: number | null = null;
    const { atlas } = stubAtlas({ star: PRINTED });
    const cells = atWorkCellsOf(atlas, () => seed);
    // a seed not read yet is a star still to come, never "no star"
    expect(cells.star(SPARK)).toBeUndefined();
    expect(cells.face(SPARK)).toBe(false);
    seed = 7;
    expect(cells.star(SPARK)).toBe(PRINTED);
    const layer = createAtWorkLayer(harness().seams);
    mounted(layer);
    const desk = linkOf();
    layer.link(desk.link);
    layer.atlas();
    // the view touches the layer once the seed is read: the pass's next frame packs it
    layer.touch();
    expect(desk.counts.doorWakes).toBe(1);
    layer.dispose();
  });
});

describe("the tokens are read outside the desk's frame, and again after a theme's turn", () => {
  it("reads them at the mount and on a timer after the turn, never inside a frame", () => {
    const { c, seams, advance } = harness();
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const atMount = c.tokenReads;
    expect(atMount).toBeGreaterThan(0);
    const board = boardOf({ [KEY]: [row("r1", "reading")] }, false);
    for (let i = 0; i < 5; i += 1) {
      passFrame(layer, sceneOf(board, { frame: { ...FRAME, cx: 400 + i } }), c.now);
      layer.stepDom(sceneOf(board), VIEW, c.now);
    }
    expect(c.tokenReads).toBe(atMount);
    // the theme turned: read after the turn has reached the root, on its own timer
    layer.setTheme("dark");
    expect(c.tokenReads).toBe(atMount);
    advance();
    expect(c.tokenReads).toBeGreaterThan(atMount);
    // the same theme again asks nothing
    const read = c.tokenReads;
    layer.setTheme("dark");
    advance();
    expect(c.tokenReads).toBe(read);
    layer.dispose();
  });
});

// ———————————————————————————————————————————————————————————————— the stage

describe("a spark's live star is drawn on the desk's stage (DESIGN.md §2.10 'the desk is a stage')", () => {
  const STAR_RUN = "s1";
  const starId = atWorkIds.seat(KEY, STAR_RUN, "star");

  it("draws it in each frame while its work moves, its still aside; lets the stage go once the ambient is over, and asks no frame after", async () => {
    const { kit, made } = stageKit();
    const { c, seams, advance } = harness({
      stage: kit,
      sparkSeed: () => 7,
      sparkStatus: () => "reviewing",
    });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const still = document.createElement("div");
    layer.bind(starId, still);
    const reading = sceneOf(boardOf({ [KEY]: [row(STAR_RUN, "reading", 1, { spark: SPARK })] }));
    passFrame(layer, reading, c.now);
    await settle();
    // the engine is here; the stage is made after the frame that wants it
    passFrame(layer, reading, c.now);
    expect(made).toHaveLength(0);
    advance(100);
    expect(made).toHaveLength(1);
    expect(layer.record().stageContexts).toBe(1);
    const frames = atWorkStageFrames();
    for (let i = 0; i < 10; i += 1) {
      advance(100);
      expect(passFrame(layer, reading, c.now).due).toBe(c.now + AT_WORK_PACE);
    }
    expect(atWorkStageFrames() - frames).toBe(10);
    expect(made[0]?.renders).toBeGreaterThanOrEqual(10);
    expect(made[0]?.placed.get(starId)).toMatchObject({ seed: 7, status: "reviewing" });
    expect(still.style.opacity).toBe("0.000");
    // its work stops: open, and nobody touches it — live for the desk's ambient, then a still
    const open = sceneOf(boardOf({ [KEY]: [row(STAR_RUN, "open", 2, { spark: SPARK })] }));
    const t0 = c.now;
    let last = passFrame(layer, open, c.now);
    while (c.now < t0 + AT_WORK_MOTION.ambientMs - 300) {
      advance(100);
      last = passFrame(layer, open, c.now);
    }
    expect(layer.record().stageContexts).toBe(1);
    while (c.now < t0 + AT_WORK_MOTION.ambientMs + 300) {
      advance(100);
      last = passFrame(layer, open, c.now);
    }
    expect(made[0]?.released).toBe(true);
    expect(layer.record().stageContexts).toBe(0);
    expect(still.style.opacity).toBe("1.000");
    expect(last.due).toBe(Number.POSITIVE_INFINITY);
    const after = atWorkStageFrames();
    for (let i = 0; i < 10; i += 1) {
      advance(100);
      passFrame(layer, open, c.now);
    }
    expect(atWorkStageFrames()).toBe(after);
    layer.dispose();
  });

  it("its context lost, the star is its still again, and no new stage is made while a star is live", async () => {
    const { kit, made } = stageKit();
    const { c, seams, advance } = harness({
      stage: kit,
      sparkSeed: () => 7,
      sparkStatus: () => "reviewing",
    });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const still = document.createElement("div");
    layer.bind(starId, still);
    const reading = sceneOf(boardOf({ [KEY]: [row(STAR_RUN, "reading", 1, { spark: SPARK })] }));
    passFrame(layer, reading, c.now);
    await settle();
    passFrame(layer, reading, c.now);
    advance(100);
    passFrame(layer, reading, c.now);
    expect(still.style.opacity).toBe("0.000");
    made[0]?.canvas.dispatchEvent(new Event("webglcontextlost"));
    expect(made[0]?.released).toBe(true);
    expect(layer.record().stageContexts).toBe(0);
    for (let i = 0; i < 5; i += 1) {
      advance(100);
      passFrame(layer, reading, c.now);
    }
    await settle();
    expect(made).toHaveLength(1);
    expect(still.style.opacity).toBe("1.000");
    layer.dispose();
  });

  it("a hidden layer lets its stage go, and is presented nothing", async () => {
    const { kit, made } = stageKit();
    const { c, seams, advance } = harness({
      stage: kit,
      sparkSeed: () => 7,
      sparkStatus: () => "reviewing",
    });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const reading = sceneOf(boardOf({ [KEY]: [row(STAR_RUN, "reading", 1, { spark: SPARK })] }));
    passFrame(layer, reading, c.now);
    await settle();
    passFrame(layer, reading, c.now);
    advance(100);
    expect(layer.record().stageContexts).toBe(1);
    layer.setHidden("cover");
    expect(made[0]?.released).toBe(true);
    expect(layer.record().stageContexts).toBe(0);
    const frames = layer.record().frames;
    expect(layer.present({ drawn: [], hand: null, view: VIEW, now: c.now })).toBe(false);
    expect(layer.record().frames).toBe(frames);
    layer.dispose();
  });

  it("measures no layout in a frame: made after the frame that wants it, sized after a frame whose view moved and on its box's resize", async () => {
    let framing = false;
    const measured: string[] = [];
    const { kit, made } = stageKit((what) => {
      measured.push(framing ? `${what} in a frame` : what);
    });
    const observers: ResizeObserverCallback[] = [];
    /** the box's own observer, told by the test */
    class Observer {
      constructor(fn: ResizeObserverCallback) {
        observers.push(fn);
      }
      observe(): void {}
      disconnect(): void {}
    }
    vi.stubGlobal("ResizeObserver", Observer);
    const { c, seams, advance } = harness({
      stage: kit,
      sparkSeed: () => 7,
      sparkStatus: () => "reviewing",
    });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    /** the desk's frame, as the pass hands it */
    const frame = (view: { width: number; height: number } = VIEW): void => {
      framing = true;
      try {
        const scene = sceneOf(boardOf({ [KEY]: [row(STAR_RUN, "reading", 1, { spark: SPARK })] }));
        const { drawn } = stepAtWorkPlaced(layer.memory, scene, c.now, {
          still: false,
          focusStill: false,
          inks: INKS,
          sparkStatus: layer.statusOf,
        });
        layer.present({ drawn, hand: null, view, now: c.now });
      } finally {
        framing = false;
      }
    };
    frame();
    await settle();
    frame();
    advance(100);
    frame();
    expect(made).toHaveLength(1);
    expect(made[0]?.renders).toBeGreaterThan(0);
    expect(measured).toEqual(["create"]);
    // the view moved in a frame: drawn at the size it has, and sized after
    frame({ width: 900, height: 700 });
    advance(100);
    expect(measured).toEqual(["create", "resize"]);
    // its box's own resize sizes it where the layout is fresh
    const box = { contentRect: { width: 900, height: 700 } } as ResizeObserverEntry;
    observers[0]?.([box], {} as ResizeObserver);
    expect(measured).toEqual(["create", "resize", "resize"]);
    expect(made).toHaveLength(1);
    layer.dispose();
  });
});

// ———————————————————————————————————————————————————————————————— the status

describe("a spark's star wears the status Chat reads (DESIGN.md §2.10, §6 'At rest')", () => {
  const STAR_RUN = "s1";
  const starId = atWorkIds.seat(KEY, STAR_RUN, "star");

  it("wears it on its stage, its props by the switch; a change of it alone, the row unchanged, wakes the desk and keeps the star live for the ambient", async () => {
    let status: SparkStatus | null = "reviewing";
    const { kit, made } = stageKit();
    const { c, seams, advance } = harness({
      stage: kit,
      sparkSeed: () => 7,
      sparkStatus: () => status,
    });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const desk = linkOf();
    layer.link(desk.link);
    layer.atlas();
    // open and landed: its work does not move, so its star is its still and the marks rest
    const open = sceneOf(boardOf({ [KEY]: [row(STAR_RUN, "open", 1, { spark: SPARK })] }));
    let last = passFrame(layer, open, c.now);
    for (let i = 0; i < 3; i += 1) {
      advance(100);
      last = passFrame(layer, open, c.now);
    }
    await settle();
    expect(made).toHaveLength(0);
    expect(last.due).toBe(Number.POSITIVE_INFINITY);
    expect(layer.shape().objects[0]?.seats[0]?.face).toBe("reviewing");
    expect(layer.shape().objects[0]?.chips).toEqual([]);
    // Chat's list publishes a new status; the row is unchanged and nothing else moves: the mount touches the layer
    status = "asking";
    const changed = c.now;
    const wakes = desk.counts.doorWakes;
    layer.touch();
    expect(desk.counts.doorWakes).toBe(wakes + 1);
    passFrame(layer, open, c.now);
    await settle();
    passFrame(layer, open, c.now);
    advance(100);
    last = passFrame(layer, open, c.now);
    expect(made).toHaveLength(1);
    expect(made[0]?.placed.get(starId)).toEqual({
      seed: 7,
      status: "asking",
      size: expect.any(Number),
      x: expect.any(Number),
      y: expect.any(Number),
      alpha: expect.any(Number),
      props: AT_WORK_STAR_PROPS,
    });
    expect(layer.shape().objects[0]?.seats[0]?.face).toBe("asking");
    expect(layer.shape().objects[0]?.chips).toEqual([{ run: STAR_RUN, word: "needs-you" }]);
    // live for the desk's ambient after the change, then its still again, and no frame asked
    while (c.now < changed + AT_WORK_MOTION.ambientMs - 300) {
      advance(100);
      last = passFrame(layer, open, c.now);
    }
    expect(layer.record().stageContexts).toBe(1);
    while (c.now < changed + AT_WORK_MOTION.ambientMs + 300) {
      advance(100);
      last = passFrame(layer, open, c.now);
    }
    expect(made[0]?.released).toBe(true);
    expect(layer.record().stageContexts).toBe(0);
    expect(last.due).toBe(Number.POSITIVE_INFINITY);
    layer.dispose();
  });

  it("with no entry in Chat's list the star is its still, whatever its work: no stage, no face, no chip", async () => {
    const { kit, made } = stageKit();
    const { c, seams, advance } = harness({ stage: kit, sparkSeed: () => 7 });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const still = document.createElement("div");
    layer.bind(starId, still);
    const reading = sceneOf(boardOf({ [KEY]: [row(STAR_RUN, "reading", 1, { spark: SPARK })] }));
    passFrame(layer, reading, c.now);
    await settle();
    for (let i = 0; i < 5; i += 1) {
      advance(100);
      passFrame(layer, reading, c.now);
    }
    await settle();
    expect(made).toHaveLength(0);
    expect(layer.record().stageContexts).toBe(0);
    expect(still.style.opacity).toBe("1.000");
    expect(layer.shape().objects[0]?.seats[0]?.face).toBeNull();
    expect(layer.shape().objects[0]?.chips).toEqual([]);
    layer.dispose();
  });

  it("a smoke's lent spark is drawn in its lent face; a spark Chat reads keeps its own", async () => {
    let chat: { readonly seed: number; readonly status: SparkStatus } | null = null;
    const { kit, made } = stageKit();
    const { c, seams, advance } = harness({
      stage: kit,
      sparkSeed: () => chat?.seed ?? null,
      sparkStatus: () => chat?.status ?? null,
    });
    lendAtWorkSparks(new Map<string, AtWorkLentSpark>([[SPARK, { seed: 9, status: "running" }]]));
    try {
      const layer = createAtWorkLayer(seams);
      mounted(layer);
      const reading = sceneOf(boardOf({ [KEY]: [row(STAR_RUN, "reading", 1, { spark: SPARK })] }));
      passFrame(layer, reading, c.now);
      await settle();
      passFrame(layer, reading, c.now);
      advance(100);
      passFrame(layer, reading, c.now);
      expect(made[0]?.placed.get(starId)).toMatchObject({ seed: 9, status: "running" });
      chat = { seed: 7, status: "reviewing" };
      advance(16);
      passFrame(layer, reading, c.now);
      expect(made[0]?.placed.get(starId)).toMatchObject({ seed: 7, status: "reviewing" });
      layer.dispose();
    } finally {
      lendAtWorkSparks(new Map());
    }
  });

  it("hands the mount a lent spark's seed for its still, and none once the smoke lends none", () => {
    lendAtWorkSparks(new Map<string, AtWorkLentSpark>([[SPARK, { seed: 9, status: "running" }]]));
    try {
      expect(lentAtWorkSeed(SPARK)).toBe(9);
      expect(lentAtWorkSeed("sp-lyra0002")).toBeNull();
    } finally {
      lendAtWorkSparks(new Map());
    }
    expect(lentAtWorkSeed(SPARK)).toBeNull();
  });
});

describe("reduced motion turned at rest is drawn at once (DESIGN.md §6 M6)", () => {
  it("wakes the desk on the flip, and steps a ring as a still under it, asking no time of its own", () => {
    const { c, seams } = harness();
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    const desk = linkOf();
    layer.link(desk.link);
    layer.atlas();
    const needs = sceneOf(boardOf({ [KEY]: [row("r1", "needs-you")] }));
    let last = passFrame(layer, needs, c.now);
    // the first ring is drawn on frames while it lasts; then the next ring's time is asked
    while (c.now < 1_000 + AT_WORK_MOTION.ringMs - 200) {
      c.now += 50;
      last = passFrame(layer, needs, c.now);
    }
    expect(last.due).toBeGreaterThan(c.now);
    expect(Number.isFinite(last.due)).toBe(true);
    const wakes = desk.counts.doorWakes;
    layer.setReducedMotion(true);
    expect(desk.counts.doorWakes).toBe(wakes + 1);
    c.now += 16;
    last = passFrame(layer, needs, c.now);
    expect(last.due).toBe(Number.POSITIVE_INFINITY);
    layer.dispose();
  });
});

describe("the view's renders are counted on the layer's door", () => {
  it("counts each render its mount says", () => {
    const before = atWorkRenders();
    countAtWorkRender();
    expect(atWorkRenders()).toBe(before + 1);
  });

  it("the layer reads no smoke door of its own: the switches are thrown by the desk door alone", () => {
    const source = readFileSync(
      join(PACKAGE_ROOT, "src/field/desk/at-work/at-work-layer.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/\blocation\b|URLSearchParams/);
  });

  it("only the desk door takes up the smokes' switch and lent sparks, and only the mount reads the switch and a lent seed: no other product file names them", () => {
    const layer = "field/desk/at-work/at-work-layer.ts";
    const mount = "field/desk/at-work/AtWorkOnTheMat.tsx";
    const doors: readonly (readonly [RegExp, ReadonlySet<string>])[] = [
      [/\b(?:declineAtWorkPass|lendAtWorkSparks)\b/, new Set([layer, "field/desk/desk-door.ts"])],
      [/\batWorkPassDeclined\b/, new Set([layer, mount])],
      [/\blentAtWorkSeed\b/, new Set([layer, mount])],
    ];
    const src = join(PACKAGE_ROOT, "src");
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(entry.name)) files.push(path);
      }
    };
    walk(src);
    for (const [names, allowed] of doors) {
      const naming = files
        .filter((path) => names.test(readFileSync(path, "utf8")))
        .map((path) => relative(src, path).split(sep).join("/"));
      expect(naming, String(names)).toContain(layer);
      expect(
        naming.filter((file) => !allowed.has(file)),
        String(names),
      ).toEqual([]);
    }
  });
});

// ———————————————————————————————————————————————————————————————— the pack

/** The pack's look-ups: a sticker's cell 4, a count's 5, a printed star at 6, worn at (1.5, −2.5); every spark's face
 * dealt. */
const CELLS: AtWorkCells = {
  mark: () => 4,
  count: () => 5,
  star: () => PRINTED,
  crewSeat: () => [1.5, -2.5],
  face: () => true,
};

describe("the pack lays each named texel where the shader reads it (the shader's row table)", () => {
  it("for one object with three strokes and three seats: a spark's star, a crew sticker and a sticker", () => {
    const rows = [
      row("a1", "open"),
      row("c1", "open", 1, { startedBy: "sp-crew0001" }),
      row("s1", "reading", 1, { spark: SPARK }),
    ];
    const frame: ScreenFrame = { cx: 410, cy: 290, hx: 130, hy: 90, angle: 0.2, r: 12 };
    const marks = stepAtWork(undefined, {
      rows,
      frame,
      zoom: 1.5,
      now: 0,
      reducedMotion: false,
      heldByYou: false,
      inks: INKS,
      sparkStatus: () => "reviewing",
      landed: new Set(rows.map((r) => r.run)),
    }).marks;
    expect(marks.strokes).toHaveLength(3);
    expect(marks.seats.map((s) => s.form)).toEqual(["star", "sticker", "sticker"]);
    expect(marks.seats.filter((s) => s.crewSpark !== null)).toHaveLength(1);
    const packed = packAtWork([{ frame, marks }], CELLS);
    const R = AT_WORK_ROWS;
    const at = (r: number, t: number): number[] => texelOf(packed.data, r, t);
    expect(packed.objects).toBe(1);
    expect(packed.firstSeat).toBe(4);
    expect(packed.height).toBe(7);
    expect(packed.instances).toBe(R.pieces + 3);
    near(at(0, R.object.frame), [frame.cx, frame.cy, frame.hx, frame.hy]);
    near(at(0, R.object.turn), [Math.cos(0.2), Math.sin(0.2), frame.r, marks.inkScale]);
    near(at(0, R.object.strokes), [3, 1, marks.clock / 1_000, 0]);
    for (const [k, s] of marks.strokes.entries()) {
      const r = 1 + k;
      near(at(r, R.stroke.motion), [s.drawn, s.gap, s.travel, s.wet]);
      near(at(r, R.stroke.ink), [...s.ink.base.encoded, s.glow]);
      near(at(r, R.stroke.deep), [...s.ink.deep.encoded, s.seam]);
      near(at(r, R.stroke.leanA), [...s.ink.leanA.encoded, s.quiet]);
      near(at(r, R.stroke.leanB), [...s.ink.leanB.encoded, s.close]);
      near(at(r, R.stroke.hand), [s.seed, s.shiver, R.form[s.form], s.opacity]);
      near(at(r, R.stroke.width), [s.hw, 0, 0, 0]);
    }
    for (const [k, s] of marks.seats.entries()) {
      const r = packed.firstSeat + k;
      const cell = s.form === "sticker" ? 4 : s.form === "count" ? 5 : 0;
      near(at(r, R.seat.place), [s.star?.x ?? s.x, s.star?.y ?? s.y, 0, R.seatForm[s.form]]);
      near(at(r, R.seat.ink), [...s.ink.base.encoded, s.seal]);
      near(at(r, R.seat.leanA), [...s.ink.leanA.encoded, s.lift]);
      near(at(r, R.seat.leanB), [...s.ink.leanB.encoded, s.sweep]);
      near(at(r, R.seat.hand), [s.seed, cell, s.star === null ? s.shiver : 0, s.quiet]);
      near(at(r, R.seat.ring), [
        s.ring?.phase ?? 0,
        s.ring?.strength ?? 0,
        s.opacity,
        s.star?.seated ?? 1,
      ]);
      if (s.crewSpark === null) {
        near(at(r, R.seat.crew), [R.noStar, 0, 0, 0]);
      } else {
        near(at(r, R.seat.crew), [PRINTED.cell, s.crew, 1.5, -2.5]);
        near(at(r, R.seat.crewInk), [...PRINTED.tone.c, 0]);
        near(at(r, R.seat.crewLeanA), [...PRINTED.tone.a, 0]);
        near(at(r, R.seat.crewLeanB), [...PRINTED.tone.b, 0]);
      }
    }
    // and the shader reads every one of them by the name it is written under
    const named: Readonly<Record<string, number>> = {
      O_FRAME: R.object.frame,
      O_TURN: R.object.turn,
      O_STROKES: R.object.strokes,
      S_MOTION: R.stroke.motion,
      S_INK: R.stroke.ink,
      S_DEEP: R.stroke.deep,
      S_LEAN_A: R.stroke.leanA,
      S_LEAN_B: R.stroke.leanB,
      S_HAND: R.stroke.hand,
      S_WIDTH: R.stroke.width,
      E_PLACE: R.seat.place,
      E_INK: R.seat.ink,
      E_LEAN_A: R.seat.leanA,
      E_LEAN_B: R.seat.leanB,
      E_HAND: R.seat.hand,
      E_RING: R.seat.ring,
      E_CREW: R.seat.crew,
      E_CREW_INK: R.seat.crewInk,
      E_CREW_A: R.seat.crewLeanA,
      E_CREW_B: R.seat.crewLeanB,
    };
    for (const [name, texel] of Object.entries(named)) {
      expect(AT_WORK_WGSL).toContain(`const ${name}: i32 = ${texel};`);
      expect(AT_WORK_WGSL).toContain(`, ${name})`);
    }
  });

  it("packs a spark's star seat whose face is not dealt (no seed read) at no opacity, so it throws no shadow under nothing", () => {
    const rows = [row("a1", "open"), row("s1", "reading", 1, { spark: SPARK })];
    const marks = stepAtWork(undefined, {
      rows,
      frame: FRAME,
      zoom: 1,
      now: 0,
      reducedMotion: false,
      heldByYou: false,
      inks: INKS,
      sparkStatus: () => null,
      landed: new Set(rows.map((r) => r.run)),
    }).marks;
    expect(marks.seats.map((s) => s.form)).toEqual(["star", "sticker"]);
    const [star, sticker] = marks.seats;
    expect(star?.opacity).toBeGreaterThan(0);
    // the shadow's level is the third channel of the seat's ring texel (`E_RING`'s `z`, the shader's `op`)
    const opacityOf = (cells: AtWorkCells, k: number): number => {
      const packed = packAtWork([{ frame: FRAME, marks }], cells);
      return texelOf(packed.data, packed.firstSeat + k, AT_WORK_ROWS.seat.ring)[2] ?? Number.NaN;
    };
    const faceless: AtWorkCells = { ...CELLS, face: () => false };
    expect(opacityOf(faceless, 0)).toBe(0);
    // a sticker beside it keeps its own
    expect(opacityOf(faceless, 1)).toBeCloseTo(sticker?.opacity ?? Number.NaN, 4);
    // its face dealt, the star seat packs its own
    expect(opacityOf(CELLS, 0)).toBeCloseTo(star?.opacity ?? Number.NaN, 4);
  });

  it("caps the objects a draw holds, and writes into the pass's one buffer in place", () => {
    const marks = stepAtWork(undefined, {
      rows: [row("r1", "open")],
      frame: FRAME,
      zoom: 1,
      now: 0,
      reducedMotion: false,
      heldByYou: false,
      inks: INKS,
      sparkStatus: () => null,
      landed: new Set(["r1"]),
    }).marks;
    const many = Array.from({ length: AT_WORK_LAYER.mostObjects + 6 }, () => ({
      frame: FRAME,
      marks,
    }));
    const packed = packAtWork(many, CELLS);
    expect(packed.objects).toBe(AT_WORK_LAYER.mostObjects);
    expect(packed.instances).toBe(
      AT_WORK_LAYER.mostObjects * AT_WORK_ROWS.pieces +
        AT_WORK_LAYER.mostObjects * marks.seats.length,
    );
    expect(packed.height).toBeLessThanOrEqual(AT_WORK_LAYER.rows);
    expect(AT_WORK_LAYER.rows).toBe(
      AT_WORK_LAYER.mostObjects * (1 + AT_WORK_ROWS.strokes + AT_WORK.seat.most),
    );
    const into = new Float32Array(AT_WORK_ROWS.texels * AT_WORK_LAYER.rows * 4).fill(9);
    const one = packAtWork([{ frame: FRAME, marks }], CELLS, into);
    expect(one.data).toBe(into);
    // the rows it holds are cleared first (a texel it does not write reads 0); past them it writes nothing
    expect(texelOf(into, 0, 9)).toEqual([0, 0, 0, 0]);
    expect(texelOf(into, one.height, 0)).toEqual([9, 9, 9, 9]);
  });
});

// ———————————————————————————————————————————————————————————————— what it places over the canvas

describe("what the layer places over the canvas is reported, frame by frame (LG-2b, 2026-12-06)", () => {
  const run = "s1";
  const starId = atWorkIds.seat(KEY, run, "star");
  const chipId = atWorkIds.chip(KEY, run);
  const board = boardOf({ [KEY]: [row(run, "open", 1, { spark: SPARK })] });

  it("reports a still star's face and a chip's whole width where they stand, and none while hidden or disposed", () => {
    // a chip's size as its observer says it: its content 60 wide, its border box 76 by 22
    const sized: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: ResizeObserverCallback) {
          sized.push(callback);
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    const items = createDeskGlassItems();
    const { c, seams } = harness({ sparkSeed: () => 7, sparkStatus: () => "asking", items });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    layer.bind(starId, document.createElement("div"));
    layer.bind(chipId, document.createElement("div"));
    sized.at(-1)?.(
      [
        {
          contentRect: { width: 60 },
          borderBoxSize: [{ inlineSize: 76, blockSize: 22 }],
        } as unknown as ResizeObserverEntry,
      ],
      {} as ResizeObserver,
    );
    const { drawn } = passFrame(layer, sceneOf(board), c.now);
    const marks = drawn[0]?.marks;
    const star = marks?.seats[0]?.star;
    const chip = marks?.chips[0];
    if (star === null || star === undefined || chip === undefined)
      throw new Error("no star or chip");
    // the chip stands 7 past its seat's rim (it has room to the right), centred on its height
    const chipX = chip.x + chip.r + AT_WORK.chip.beside;
    expect(items.boxes()).toEqual([
      { x: star.x - star.size / 2, y: star.y - star.size / 2, width: star.size, height: star.size },
      { x: chipX, y: chip.y - AT_WORK.chip.above, width: 76, height: 22 },
    ]);
    layer.setHidden("cover");
    expect(items.boxes()).toEqual([]);
    layer.setHidden(null);
    passFrame(layer, sceneOf(board), c.now);
    expect(items.boxes()).toHaveLength(2);
    layer.dispose();
    expect(items.boxes()).toEqual([]);
  });

  it("reports a live star on its stage in place of its still, which stands aside", async () => {
    const { kit, made } = stageKit();
    const items = createDeskGlassItems();
    const { c, seams, advance } = harness({
      stage: kit,
      sparkSeed: () => 7,
      sparkStatus: () => "reviewing",
      items,
    });
    const layer = createAtWorkLayer(seams);
    mounted(layer);
    layer.bind(starId, document.createElement("div"));
    const reading = sceneOf(boardOf({ [KEY]: [row(run, "reading", 1, { spark: SPARK })] }));
    passFrame(layer, reading, c.now);
    await settle();
    passFrame(layer, reading, c.now);
    advance(100);
    expect(made).toHaveLength(1);
    const { drawn } = passFrame(layer, reading, c.now);
    const face = made[0]?.placed.get(starId);
    if (face === undefined) throw new Error("no live star");
    expect(drawn[0]?.marks.chips).toEqual([]);
    expect(items.boxes()).toEqual([
      { x: face.x - face.size / 2, y: face.y - face.size / 2, width: face.size, height: face.size },
    ]);
    layer.dispose();
  });

  it("gives the DOM form's frame its turned box grown by its marks' reach and a sticker its paper; none at no opacity", () => {
    const TURNED: ScreenFrame = { ...FRAME, angle: Math.PI / 6 };
    const marks = stepAtWork(undefined, {
      rows: [row("a1", "reading")],
      frame: TURNED,
      zoom: 1,
      now: 0,
      reducedMotion: true,
      heldByYou: false,
      inks: INKS,
      sparkStatus: () => null,
      landed: new Set(["a1"]),
      fade: 1,
    }).marks;
    const placed = atWorkPlacementsOf(
      [{ key: KEY, frame: TURNED, marks }],
      "dom",
      () => 0,
      VIEW.width,
    );
    const object = placed.find((place) => place.id === atWorkIds.object(KEY));
    const grow = marks.reach * marks.inkScale;
    const [c, n] = [Math.cos(TURNED.angle), Math.sin(TURNED.angle)];
    const hx = (TURNED.hx + grow) * c + (TURNED.hy + grow) * n;
    const hy = (TURNED.hx + grow) * n + (TURNED.hy + grow) * c;
    near(
      [object?.box?.x ?? 0, object?.box?.y ?? 0, object?.box?.width ?? 0, object?.box?.height ?? 0],
      [TURNED.cx - hx, TURNED.cy - hy, 2 * hx, 2 * hy],
    );
    const seat = marks.seats[0];
    const sticker = placed.find((place) => place.id === atWorkIds.seat(KEY, "a1", "sticker"));
    if (seat === undefined || sticker?.box === null || sticker === undefined)
      throw new Error("no sticker");
    const half = AT_WORK.seat.sticker * marks.inkScale;
    near(
      [sticker.box.x, sticker.box.y, sticker.box.width],
      [seat.x - half, seat.y - half, 2 * half],
    );
    // the pass form places no frame and no sticker; an element at no opacity stands in no box
    expect(
      atWorkPlacementsOf([{ key: KEY, frame: TURNED, marks }], "pass", () => 0, VIEW.width).map(
        (place) => place.id,
      ),
    ).not.toContain(atWorkIds.object(KEY));
    const gone = atWorkPlacementsOf(
      [
        {
          key: KEY,
          frame: TURNED,
          marks: { ...marks, seats: marks.seats.map((x) => ({ ...x, opacity: 0 })) },
        },
      ],
      "dom",
      () => 0,
      VIEW.width,
    );
    expect(gone.find((place) => place.id === sticker.id)?.box).toBeNull();
  });
});
