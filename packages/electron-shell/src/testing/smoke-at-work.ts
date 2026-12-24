// Item 550 (2026-11-18); GP-6e (2026-12-04) — AT WORK ON THE MAT, IN THE PRODUCT (smoke:canvas; DESIGN.md §8 "At work
// on the mat", §6 "At work on the mat" and M5, §2.10 "the desk is a stage"). The marks are drawn by their pass in the
// desk's own frame (ICE's host pass); a spark's live star on its own stage over the desk. No agent feeds a smoke's
// applier, so the rows hand the window's at-work store a fixture through the page's smoke-only door
// (`?atWorkFixture=1`: `__vfDesk.atWorkFixture(objects, sparks)`, the board this mount shows, as the applier publishes
// a feed's) on one of the seeded objects, its spark lent a face seed and a status as Chat's list would hold them (a
// smoke's window reads no spark of its own), and read the layer back through the desk door (`__vfDesk.atWork()`) and
// the desk's rest (`__vfDesk.rest()`). While a fixture stands the store takes no write of the applier's own (a feed's
// snapshot, its end, a reconnect): each is held back and counted (`atWork().held`), and the count is printed, never
// judged, so no row is judged on a board the applier replaced:
//   DRAW  — the desk is asked for the marks' pass at the first mark, never before it; the first mark is never a blank
//           (within two frames of its row it is shown, in the DOM form while the pass is being made); the pass is ready
//           within its bound; then a row's change is drawn in the desk's own frame within two frames: the pass's
//           draws grow, the pass's form, its object on screen. By night an acting row's light lies on the bare mat
//           past its stroke's widest wobble: the window's own capture there is brighter than with the board cleared;
//   REST  — the M5 row, with the wind stilled: an open mark settled and the desk's kept copy let go (ICE 0.26.0, I63-d:
//           a wake of the desk's own timer, once, 5 s after the last frame that used it, drawing nothing), then 3 s
//           looked at every 50 ms — the desk asleep at every look, its steps, the steps its timer started, its submits,
//           the pass's draws and the layer's frames grown by 0; then a reading row is drawn in the desk's frames at the INK's pace (GP-8): once its turn
//           has settled its draws grow, and the pass's draws and the desk's submits stay at about 30 a second (one a
//           29.17 ms at most, and a slack; the desk's steps are the engine's own and are printed, not judged). Every
//           delta is printed, and a red names its counter;
//   RING  — a needs-you row over 5 s: the pass draws its rings, the desk's own timer woke it for them at least twice
//           (a ring every 2.4 s) and it fell asleep between them;
//   COVER — a cover up for 2 s over a reading row: the pass draws nothing, the verdict "cover";
//   STAGE — a spark's own reading row, its status lent: its live star is drawn on the desk's stage while it reads; then
//           open, and nobody touches it: from the desk's 8 s ambient and a slack on, no stage frame over 1 s, and the
//           stage let go;
//   PRESS — that star, a still now, is a button on the desk (SA-8, 2026-12-24): with its object chosen first, the page
//           finds the button at the star's middle, one real click reaches it, and the desk's own facts are what they
//           were: where the object lies, that it is chosen, the bar's counters. No chat opens, since a smoke's window
//           holds no spark: the click is heard on the button itself;
//   DOM   — the page loaded again with `?atWorkPass=0` (no desk asked for the pass): one `.vf-atwork-frame` a marked
//           object, each stroke a computed width above 0 in a colour that is not transparent, the pass never asked
//           and nothing drawn by it; then the page loaded back with its own doors.
// And in the GPU-less modes (`atWorkGpuLessRows`, smoke:canvas:no-gpu and smoke:canvas:no-webgpu): the layer hidden
// with the desk ("desk"), drawing nothing, the pass never asked or its door ended at once, no stage, and no
// `.vf-atwork` element visible beside the card. `--at-work` beside `--smoke-canvas` runs these rows alone after the boot.

import { mkdirSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { join } from "node:path";
import { AGENT_CATALOG } from "@vibefield/contracts";
import type { BrowserWindow } from "electron";

/** `--at-work` beside `--smoke-canvas`: the at-work rows alone, after the boot's. */
export const AT_WORK_FLAG = "--at-work";

/** Item 550 (2026-11-18): the rows' numbers (DESIGN.md §6 "At work on the mat", §8). */
export const AT_WORK_SMOKE = {
  /** the page's smoke-only doors (field-app's `AT_WORK_FIXTURE`, `AT_WORK_PASS_SWITCH`), restated: the shell imports
   * no field-app module */
  fixtureDoor: "atWorkFixture",
  passDoor: "atWorkPass",
  /** a mark is shown, and once the pass is ready a row's change drawn, within this many frames of its row */
  drawFrames: 2,
  /** the pass's pipeline is made at the first mark: ready within this bound, read every `lookMs` */
  readyMs: 5_000,
  /** M5: the mark's settle, then the window, read every `lookMs` */
  settleMs: 2_000,
  /** ICE lets the desk's kept copy go 5 s after its last use (`LAYER_IDLE_MS`), on a timer: waited for, this long at most */
  keptMs: 10_000,
  restMs: 3_000,
  lookMs: 50,
  /** a reading row's window after REST, taken once its turn has settled: the ink at work is drawn at its own pace
   * (GP-8; field-app's `AT_WORK_INK_PACE`, seven eighths of a thirtieth of a second), the pass's draws and the desk's
   * submits at most one a pace and the slack */
  inkSettleMs: 700,
  movingMs: 1_000,
  paceMs: (7 / 8) * (1_000 / 30),
  paceSlack: 6,
  /** RING: the window, and the desk's own timer wakes and sleeps it holds (a ring every 2.4 s) */
  ringMs: 5_000,
  ringTimers: 2,
  /** COVER: how long the cover stands */
  coverMs: 2_000,
  /** STAGE: the desk's ambient after the last touch (field-app's `DESK_WIND_IDLE_MS`), its slack, the quiet window */
  ambientMs: 8_000,
  slackMs: 1_500,
  quietMs: 1_000,
  /** PRESS: how long the desk has to answer the pointer before it is read */
  pressMs: 300,
  /** DRAW's light: how far past the object's edge the pixel stands, in ink px (the stroke's 17 gap, its 4.5 half-width
   * and its 8 of wobble, then 6), and how much brighter it is (the three channels summed, of 255 each) */
  glowOutInk: 17 + 4.5 + 8 + 6,
  glowLeast: 6,
  /** the marks' scale, `clamp(zoom, 0.7, 2.2)` screen px an ink px (DESIGN.md §8 "Zoom") */
  inkScale: { least: 0.7, most: 2.2 },
  /** a fixture's runs and its spark (a spark's id is `sp-` and six or more), the seed its face is dealt, and the status
   * lent it as Chat's list would hold it (the kit's `reviewing`, whose word is Reading), restated: the shell imports no
   * field-app module */
  spark: "sp-atworksmoke",
  sparkSeed: 7,
  sparkStatus: "reviewing",
} as const;

/** The page's at-work doors on smoke:canvas's own load (the fixture), and on the DOM row's (the fixture, no desk asked
 * for the pass). */
export const AT_WORK_DOORS = { [AT_WORK_SMOKE.fixtureDoor]: "1" } as const;
export const AT_WORK_DOM_DOORS = {
  [AT_WORK_SMOKE.fixtureDoor]: "1",
  [AT_WORK_SMOKE.passDoor]: "0",
} as const;

/** The layer's record as the desk door reads it (field-app's `AtWorkLayerRecord`, the fields the rows judge). */
export interface AtWorkRecordSeen {
  /** "pass" or "dom" */
  readonly form: string;
  readonly why: string | null;
  /** the pass's door's word: "unasked" before the first mark asks it, then "pending", "ready", "refused", "struck",
   * "ended" */
  readonly pass: string;
  readonly hidden: string | null;
  readonly objects: number;
  readonly onScreen: number;
  readonly stageContexts: number;
  /** frames presented to the layer (the pass's and the DOM form's steps) */
  readonly frames: number;
}

/** `__vfDesk.atWork()`: the layer's record, and the window-wide counts (the pass's draws in presented frames). */
export interface AtWorkSeen {
  readonly record: AtWorkRecordSeen | null;
  readonly draws: number;
  readonly stageFrames: number;
  readonly renders: number;
  readonly stageContexts: number;
  /** the applier's writes the fixture held back from the store: said, never judged */
  readonly held: number;
}

/** DRAW, the first mark: the pass asked by it and never before; within two frames of its row the mark shown (the DOM
 * form while the pass is being made: never a blank). */
export function judgeFirstMark(before: AtWorkSeen, shown: AtWorkSeen): string[] {
  const problems: string[] = [];
  if (before.record !== null && before.record.pass !== "unasked")
    problems.push(
      `the desk was asked for the marks' pass before its first mark (${before.record.pass})`,
    );
  const record = shown.record;
  if (record === null) return [...problems, "the layer kept no record"];
  if (record.pass === "unasked") problems.push("the first mark did not ask the desk for the pass");
  if (record.objects !== 1)
    problems.push(
      `${record.objects} marked objects ${AT_WORK_SMOKE.drawFrames} frames after the row, not 1 (a blank)`,
    );
  return problems;
}

/** DRAW, the pass made: ready within its bound, in its form. */
export function judgeReady(ready: AtWorkSeen | null, waitedMs: number): string[] {
  const record = ready?.record ?? null;
  if (record === null) return ["the layer kept no record"];
  if (record.pass !== "ready" || record.form !== "pass")
    return [
      `the pass was ${record.pass} and the mark in the ${record.form} form (${record.why}) after ${waitedMs} ms`,
    ];
  return [];
}

/** DRAW, a row's change: drawn in the desk's own frame within two frames — the pass's draws grown, its form, its
 * object on screen. */
export function judgeDraw(before: AtWorkSeen, after: AtWorkSeen): string[] {
  const problems: string[] = [];
  if (after.draws <= before.draws)
    problems.push(`the row was not drawn within ${AT_WORK_SMOKE.drawFrames} frames of it`);
  const record = after.record;
  if (record === null) return [...problems, "the layer kept no record"];
  if (record.form !== "pass")
    problems.push(`the mark stood in the ${record.form} form (${record.why})`);
  if (record.onScreen !== 1) problems.push(`${record.onScreen} marked objects on screen, not 1`);
  return problems;
}

/** DRAW's light: the pixel past the stroke's widest wobble is brighter with the mark than with the board cleared. */
export function judgeGlow(lit: number | null, bare: number | null): string[] {
  if (lit === null || bare === null) return ["the light's pixel could not be captured"];
  return lit - bare >= AT_WORK_SMOKE.glowLeast
    ? []
    : [
        `the ink's light did not reach the bare mat: ${lit.toFixed(1)} with the mark, ${bare.toFixed(1)} without (the three channels summed; at least ${AT_WORK_SMOKE.glowLeast} brighter)`,
      ];
}

/** One look of the M5 row: the desk at rest (its steps, the steps its own timer started, its sleeps, its submits), and
 * the marks' counters (the pass's draws, the frames presented to the layer). */
export interface RestLook {
  readonly asleep: boolean;
  readonly steps: number;
  readonly timed: number;
  readonly sleeps: number;
  readonly submits: number;
  readonly draws: number;
  readonly frames: number;
}

/** The counters' growth from the first look to the last, by name. */
export function restDeltas(looks: readonly RestLook[]): Readonly<Record<string, number>> {
  const first = looks[0];
  const last = looks.at(-1);
  if (first === undefined || last === undefined) return {};
  return {
    steps: last.steps - first.steps,
    timed: last.timed - first.timed,
    sleeps: last.sleeps - first.sleeps,
    submits: last.submits - first.submits,
    draws: last.draws - first.draws,
    frames: last.frames - first.frames,
  };
}

/** REST (M5): the desk asleep at every look; its steps, the steps its timer started, its submits, the pass's draws and
 * the layer's frames grown by none (its sleeps are said, not judged). A red names its counter. */
export function judgeRest(looks: readonly RestLook[]): string[] {
  if (looks.length < 2) return ["REST took fewer than two looks"];
  const problems: string[] = [];
  const awake = looks.filter((look) => !look.asleep).length;
  if (awake > 0) problems.push(`the desk was awake at ${awake} of ${looks.length} looks`);
  for (const [name, grew] of Object.entries(restDeltas(looks)))
    if (name !== "sleeps" && grew !== 0)
      problems.push(`${name} grew by ${grew} at rest with a mark on the board`);
  return problems;
}

/** REST, then: a reading row is drawn in the desk's frames at the ink's pace (GP-8: about 30 a second) — its draws grow,
 * and neither the pass's draws nor the desk's submits pass one a pace (and the slack). What is PRESENTED is what costs,
 * so that is what is held (GP-6f, 2026-12-04). The desk's steps are said, never judged: they are the engine's own (ICE's loop steps on
 * every display frame until three quiet steps in a row, and a pass due again within a pace never lets it count three:
 * 120 steps for 60 draws a second on a 120 Hz display). */
export function judgeMoving(a: RestLook, b: RestLook, ms: number): string[] {
  const problems: string[] = [];
  if (b.draws <= a.draws) problems.push("a reading row drew nothing");
  const most = Math.ceil(ms / AT_WORK_SMOKE.paceMs) + AT_WORK_SMOKE.paceSlack;
  if (b.draws - a.draws > most)
    problems.push(
      `the pass drew ${b.draws - a.draws} time(s) in ${ms} ms for a reading row, past its pace (${most})`,
    );
  if (b.submits - a.submits > most)
    problems.push(
      `the desk presented ${b.submits - a.submits} frame(s) in ${ms} ms for a reading row, past the pass's pace (${most})`,
    );
  return problems;
}

/** RING: the pass draws the rings, the desk's own timer waking it for them and the desk asleep between. */
export function judgeRing(a: RestLook, b: RestLook): string[] {
  const problems: string[] = [];
  if (b.draws <= a.draws) problems.push("the needs-you ring drew nothing");
  if (b.timed - a.timed < AT_WORK_SMOKE.ringTimers)
    problems.push(
      `the desk's timer woke it ${b.timed - a.timed} time(s) in ${AT_WORK_SMOKE.ringMs} ms, under ${AT_WORK_SMOKE.ringTimers}`,
    );
  if (b.sleeps - a.sleeps < AT_WORK_SMOKE.ringTimers)
    problems.push(
      `the desk fell asleep ${b.sleeps - a.sleeps} time(s) between the rings in ${AT_WORK_SMOKE.ringMs} ms, under ${AT_WORK_SMOKE.ringTimers}`,
    );
  return problems;
}

/** COVER: nothing drawn under a cover, the verdict "cover". */
export function judgeCover(a: AtWorkSeen, b: AtWorkSeen): string[] {
  const problems: string[] = [];
  if (b.draws !== a.draws)
    problems.push(`the pass drew ${b.draws - a.draws} time(s) under the cover`);
  if (b.record?.hidden !== "cover")
    problems.push(`under the cover the layer's verdict was ${JSON.stringify(b.record?.hidden)}`);
  return problems;
}

/** STAGE: the star drawn on its stage while its work moves; past the ambient and its slack, no frame and no stage. */
export function judgeStage(
  reading: { readonly a: AtWorkSeen; readonly b: AtWorkSeen },
  quiet: { readonly a: AtWorkSeen; readonly b: AtWorkSeen },
): string[] {
  const problems: string[] = [];
  if (reading.b.stageFrames <= reading.a.stageFrames)
    problems.push("the spark's live star was drawn on no stage while it read");
  if (reading.b.stageContexts !== 1)
    problems.push(`${reading.b.stageContexts} stage contexts while it read, not 1`);
  if (quiet.b.stageFrames !== quiet.a.stageFrames)
    problems.push(
      `${quiet.b.stageFrames - quiet.a.stageFrames} stage frames over ${AT_WORK_SMOKE.quietMs} ms past the ambient`,
    );
  if (quiet.b.stageContexts !== 0)
    problems.push(`${quiet.b.stageContexts} stage contexts past the ambient, not 0`);
  return problems;
}

/** PRESS: the star's button as the page has it, and the desk's own facts beside it. */
export interface PressSeen {
  /** the button's middle in the window, CSS px, or null with no button on the star */
  readonly at: { readonly x: number; readonly y: number } | null;
  /** what the page finds there: "star" for the button, else the start of the element's own HTML */
  readonly found: string;
  /** the clicks the button heard since the row began to count */
  readonly presses: number;
  /** the marked object's box on the board, world units */
  readonly rect: Readonly<Record<string, number>> | null;
  /** how many objects are chosen */
  readonly chosen: number;
  /** the selection bar's counters (`__vfDesk.bar()`) */
  readonly bar: Readonly<Record<string, number>>;
}

/** PRESS: the button is what lies at the star's middle, one click is its own, and the desk took none of it: the object
 * lies where it lay and is still the one chosen, and the bar over it never moved. */
export function judgePress(before: PressSeen, after: PressSeen): string[] {
  if (before.at === null) return ["no button stands on the spark's star"];
  const problems: string[] = [];
  if (before.chosen !== 1) problems.push(`${before.chosen} objects chosen before the press, not 1`);
  if (before.found !== "star")
    problems.push(`at the star's middle the page finds ${before.found}, not its button`);
  if (after.presses !== 1) problems.push(`one click reached the star ${after.presses} time(s)`);
  for (const fact of ["rect", "chosen", "bar"] as const) {
    const [was, is] = [JSON.stringify(before[fact]), JSON.stringify(after[fact])];
    if (is !== was) problems.push(`the press moved the desk's ${fact}: ${was} became ${is}`);
  }
  return problems;
}

/** The DOM form as the page shows it: its frames, and each stroke's computed width and colour. */
export interface DomSeen {
  readonly frames: number;
  readonly strokes: readonly { readonly width: number; readonly colour: string }[];
}

/** A computed colour's alpha (its fourth number; three numbers are opaque), 0 for one that names none. */
export function alphaOf(colour: string): number {
  const numbers = colour.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (numbers.length >= 4) return numbers[3] ?? 0;
  return numbers.length === 3 ? 1 : 0;
}

/** DOM: one frame a marked object, each stroke wide and coloured, the pass never asked and nothing drawn by it. */
export function judgeDom(dom: DomSeen, a: AtWorkSeen, b: AtWorkSeen, marked: number): string[] {
  const problems: string[] = [];
  if (dom.frames !== marked)
    problems.push(`${dom.frames} DOM frames for ${marked} marked object(s)`);
  if (dom.strokes.length === 0) problems.push("the DOM form drew no stroke");
  for (const [i, stroke] of dom.strokes.entries()) {
    if (!(stroke.width > 0)) problems.push(`stroke ${i} is ${stroke.width} px wide`);
    if (alphaOf(stroke.colour) <= 0) problems.push(`stroke ${i} has no colour (${stroke.colour})`);
  }
  if (b.record?.form !== "dom") problems.push(`the layer stood in the ${b.record?.form} form`);
  if (b.record?.pass !== "unasked")
    problems.push(`the desk was asked for the pass with it declined (${b.record?.pass})`);
  if (b.draws !== a.draws)
    problems.push(`the pass drew ${b.draws - a.draws} time(s) with it declined`);
  return problems;
}

/** The GPU-less modes: hidden with the desk, drawing nothing, no stage, nothing of it visible. The pass is not asked,
 * or it is asked of a desk that has no device and its door answers `ended` at once (ICE's own answer for a desk that
 * failed: GP-6f, 2026-12-04, read in both GPU-less smokes); any other state means a pass stood where nothing draws. */
export function judgeGpuLess(took: boolean | null, seen: AtWorkSeen, visible: number): string[] {
  const problems: string[] = [];
  if (took !== true) problems.push(`the fixture was not taken (${JSON.stringify(took)})`);
  if (seen.record?.hidden !== "desk")
    problems.push(`the layer's verdict was ${JSON.stringify(seen.record?.hidden)}, not "desk"`);
  if (seen.draws !== 0)
    problems.push(`the layer drew ${seen.draws} time(s) on a desk that does not draw`);
  if (seen.record !== null && seen.record.pass !== "unasked" && seen.record.pass !== "ended")
    problems.push(`the marks' pass stood ${seen.record.pass} on a desk that does not draw`);
  if (seen.stageContexts !== 0) problems.push(`${seen.stageContexts} stage context(s)`);
  if (visible > 0) problems.push(`${visible} visible .vf-atwork element(s) beside the card`);
  return problems;
}

// ———————————————————————————————————————————————————————————————— the page's reads

const READ = "globalThis.__vfDesk.atWork()";

const LOOK = `(() => {
  const d = globalThis.__vfDesk;
  const r = d.rest();
  const a = d.atWork();
  return {
    asleep: r.asleep,
    steps: r.steps,
    timed: r.timed,
    sleeps: r.sleeps,
    submits: d.submits()?.total ?? -1,
    draws: a.draws,
    frames: a.record?.frames ?? -1,
  };
})()`;

/** A box on the page, CSS px. */
interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** A seeded object the rows mark, wholly on screen: its type, durable key, its box on the page (CSS px), the zoom. */
interface ObjectSeen {
  readonly type: string;
  readonly key: string;
  readonly zoom: number;
  readonly box: Rect;
  readonly desk: Rect;
}

/** The object the rows mark: a still kind first (a photo's face turns nothing), else the first wholly on screen. */
const PICK_OBJECT = `(() => {
  const d = globalThis.__vfDesk;
  const el = document.querySelector("[data-desk]");
  if (d === undefined || el === null) return null;
  const r = el.getBoundingClientRect();
  const cam = d.camera();
  for (const type of ["desk.photo", ...Object.keys(d.census())]) {
    for (const o of d.objects(type)) {
      if (o.key === null) continue;
      const x = (o.rect.x - cam.x) * cam.zoom;
      const y = (o.rect.y - cam.y) * cam.zoom;
      const w = o.rect.w * cam.zoom;
      const h = o.rect.h * cam.zoom;
      if (x < 0 || y < 0 || x + w > r.width || y + h > r.height) continue;
      return {
        type,
        key: o.key,
        zoom: cam.zoom,
        box: { left: r.left + x, top: r.top + y, width: w, height: h },
        desk: { left: r.left, top: r.top, width: r.width, height: r.height },
      };
    }
  }
  return null;
})()`;

/** Any object's durable key, on screen or not (the GPU-less modes: nothing is placed there anyway). */
const ANY_KEY = `(() => {
  const d = globalThis.__vfDesk;
  if (d === undefined) return null;
  for (const type of Object.keys(d.census()))
    for (const o of d.objects(type)) if (o.key !== null) return o.key;
  return null;
})()`;

/** Whether the desk picks nothing at a page point, and the desk is what lies there (bare mat). */
const BARE_AT = (x: number, y: number): string => `(() => {
  const d = globalThis.__vfDesk;
  const el = document.querySelector("[data-desk]");
  if (d === undefined || el === null) return false;
  const r = el.getBoundingClientRect();
  if (${x} < r.left + 2 || ${y} < r.top + 2 || ${x} > r.right - 2 || ${y} > r.bottom - 2) return false;
  const under = document.elementFromPoint(${x}, ${y});
  return d.pick({ x: ${x} - r.left, y: ${y} - r.top }) === null && under !== null && el.contains(under);
})()`;

const READ_DOM = `(() => {
  const frames = document.querySelectorAll(".vf-atwork .vf-atwork-frame").length;
  const strokes = [...document.querySelectorAll(".vf-atwork .vf-atwork-stroke")].map((el) => {
    const s = getComputedStyle(el);
    return { width: Number.parseFloat(s.borderTopWidth), colour: s.borderTopColor };
  });
  return { frames, strokes };
})()`;

/** The star's button (field-app's `AtWorkView`, `SparkStarButton`). */
const STAR = ".vf-atwork-star .vf-spark-star";

/** The clicks on the star counted from here on, on the star itself. */
const COUNT_PRESSES = `(() => {
  const star = document.querySelector("${STAR}");
  star?.addEventListener("click", () => {
    star.dataset.presses = String(Number(star.dataset.presses ?? 0) + 1);
  });
})()`;

/** The star and the desk under it, `key` of `type` the object it stands by. */
const READ_PRESS = (type: string, key: string): string => `(() => {
  const d = globalThis.__vfDesk;
  const star = document.querySelector("${STAR}");
  const object = d.objects(${JSON.stringify(type)}).find((o) => o.key === ${JSON.stringify(key)});
  const box = star?.getBoundingClientRect();
  const at = box === undefined ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  const found = at === null ? null : document.elementFromPoint(at.x, at.y);
  return {
    at,
    found: found === null ? "nothing" : found === star ? "star" : found.outerHTML.slice(0, 80),
    presses: Number(star?.dataset.presses ?? 0),
    rect: object?.rect ?? null,
    chosen: d.anchor()?.count ?? 0,
    bar: d.bar(),
  };
})()`;

const VISIBLE_LAYERS = `[...document.querySelectorAll(".vf-atwork")].filter((el) => {
  const s = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  return s.visibility === "visible" && s.display !== "none" && r.width > 0 && r.height > 0;
}).length`;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The page's next `n` frames, waited for. */
const FRAMES = (n: number): string => `new Promise((resolve) => {
  let left = ${n};
  const f = () => (--left <= 0 ? resolve(true) : requestAnimationFrame(f));
  requestAnimationFrame(f);
})`;

/** A fixture row as the presence feed spells one: an agent by its catalog id, read from the catalog (never spelled). */
function rowOf(
  run: string,
  state: "open" | "reading" | "acting" | "needs-you",
  since: number,
  ids: Readonly<Record<string, string>> = {},
): Readonly<Record<string, unknown>> {
  return {
    run,
    handle: `${run} in the smoke`,
    agent: AGENT_CATALOG[0]?.id ?? "agent",
    state,
    since,
    ...ids,
  };
}

export interface AtWorkRowsDriver {
  readonly win: BrowserWindow;
  /** the page loaded again with these doors, its desk drawn and revealed */
  readonly reload: (search: Readonly<Record<string, string>>) => Promise<void>;
  /** the doors smoke:canvas loads its page with, to load it back after the DOM row */
  readonly doors: Readonly<Record<string, string>>;
  readonly shotDir: string | undefined;
  readonly say: (line: string) => void;
}

/** The at-work rows on a drawing desk (above). Returns the problems, each in words. */
export async function atWorkRows(d: AtWorkRowsDriver): Promise<string[]> {
  const { win, say } = d;
  const js = <T>(expression: string): Promise<T> =>
    win.webContents.executeJavaScript(expression, true) as Promise<T>;
  const read = (): Promise<AtWorkSeen> => js<AtWorkSeen>(READ);
  const look = (): Promise<RestLook> => js<RestLook>(LOOK);
  const problems: string[] = [];
  const row = (name: string, found: readonly string[]): void => {
    problems.push(...found.map((p) => `AT WORK ${name}: ${p}`));
  };
  const objectOf = async (): Promise<ObjectSeen> => {
    const seen = await js<ObjectSeen | null>(PICK_OBJECT);
    if (seen === null) throw new Error("no seeded object lies wholly on screen to mark");
    return seen;
  };
  let target = await objectOf();
  /** the fixture: these rows on the object, the spark's seed and status lent; null clears it */
  const fixture = async (
    rows: readonly Readonly<Record<string, unknown>>[] | null,
  ): Promise<boolean | null> => {
    const objects = rows === null ? null : [{ key: target.key, agents: rows }];
    const sparks = {
      [AT_WORK_SMOKE.spark]: { seed: AT_WORK_SMOKE.sparkSeed, status: AT_WORK_SMOKE.sparkStatus },
    };
    return js<boolean | null>(
      `globalThis.__vfDesk.atWorkFixture?.(${JSON.stringify(objects)}, ${JSON.stringify(sparks)}) ?? null`,
    );
  };
  const mark = async (rows: readonly Readonly<Record<string, unknown>>[]): Promise<void> => {
    const took = await fixture(rows);
    if (took !== true)
      throw new Error(`the at-work fixture was not taken (${JSON.stringify(took)})`);
  };
  /** the run's next `since`: a new one each row, so a state's start is always new */
  let since = Date.now();
  const next = (): number => {
    since += 1;
    return since;
  };
  const theme0 = await js<string>("globalThis.__vfDesk.theme()");
  const ambient0 = await js<string>("globalThis.__vfDesk.ambient()");
  const theme = async (name: string): Promise<void> => {
    await js(`globalThis.vibefield.theme.set(${JSON.stringify(name)})`);
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      if ((await js<string>("globalThis.__vfDesk.theme()")) === name) break;
      await sleep(60);
    }
    await sleep(600);
  };
  const asleep = async (boundMs: number): Promise<boolean> => {
    const deadline = Date.now() + boundMs;
    while (Date.now() < deadline) {
      if (await js<boolean>("globalThis.__vfDesk.rest().asleep === true")) return true;
      await sleep(AT_WORK_SMOKE.lookMs);
    }
    return false;
  };
  /** the desk holds no kept copy: nothing is left for its timer to let go (read in the page: `Infinity` is no JSON) */
  const keptLetGo = async (boundMs: number): Promise<boolean> => {
    const deadline = Date.now() + boundMs;
    while (Date.now() < deadline) {
      if (await js<boolean>("globalThis.__vfDesk.rest().due.kept === Infinity")) return true;
      await sleep(AT_WORK_SMOKE.lookMs);
    }
    return false;
  };
  /** the page's capture at a point, its three channels summed, averaged over the pixels there */
  const captured = async (x: number, y: number): Promise<number | null> => {
    const image = await win.webContents.capturePage({
      x: Math.round(x) - 1,
      y: Math.round(y) - 1,
      width: 3,
      height: 3,
    });
    const pixels = image.toBitmap();
    const count = Math.floor(pixels.length / 4);
    if (count === 0) return null;
    let sum = 0;
    for (let i = 0; i < count; i += 1)
      sum += (pixels[i * 4] ?? 0) + (pixels[i * 4 + 1] ?? 0) + (pixels[i * 4 + 2] ?? 0);
    return sum / count;
  };
  /** the real pointer moved to a point of the page, and one click there; each gives the desk its moment to answer */
  const pointAt = async (x: number, y: number): Promise<void> => {
    win.webContents.sendInputEvent({ type: "mouseMove", x: Math.round(x), y: Math.round(y) });
    await sleep(AT_WORK_SMOKE.pressMs);
  };
  const clickAt = async (x: number, y: number): Promise<void> => {
    const at = { x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 } as const;
    win.webContents.sendInputEvent({ type: "mouseDown", ...at });
    await sleep(AT_WORK_SMOKE.lookMs);
    win.webContents.sendInputEvent({ type: "mouseUp", ...at });
    await sleep(AT_WORK_SMOKE.pressMs);
  };
  const shoot = async (name: string): Promise<void> => {
    if (d.shotDir === undefined) return;
    mkdirSync(d.shotDir, { recursive: true });
    writeFileSync(join(d.shotDir, name), (await win.capturePage()).toPNG());
  };
  const run = "run-at-work-1";
  const own = "run-at-work-spark";
  /** the DOM row loaded the page again with the pass declined: it is loaded back on its own doors after */
  let declined = false;

  try {
    // ── DRAW: the first mark asks for the pass and is never a blank; a row's change drawn in the desk's frame ────────
    const before = await read();
    await mark([rowOf(run, "reading", next())]);
    await js(FRAMES(AT_WORK_SMOKE.drawFrames));
    const shown = await read();
    row("DRAW", judgeFirstMark(before, shown));
    const askedAt = Date.now();
    let ready: AtWorkSeen | null = null;
    while (Date.now() - askedAt < AT_WORK_SMOKE.readyMs) {
      ready = await read();
      if (ready.record?.pass !== "pending") break;
      await sleep(AT_WORK_SMOKE.lookMs);
    }
    const readyMs = Date.now() - askedAt;
    row("DRAW", judgeReady(ready, readyMs));
    const changed = await read();
    await mark([rowOf(run, "acting", next())]);
    await js(FRAMES(AT_WORK_SMOKE.drawFrames));
    const after = await read();
    row("DRAW", judgeDraw(changed, after));
    say(
      `SMOKE_CANVAS_AT_WORK_DRAW ${JSON.stringify({ object: target.type, before, shown, readyMs, changed, after })}`,
    );
    // its light by night: past the stroke's widest wobble the bare mat is lit, and not without the layer
    await theme("dark");
    await mark([rowOf(run, "acting", next())]);
    await sleep(600);
    // the picture while the mark stands (it was taken after the board was cleared, and showed a bare desk)
    await shoot("item-550-at-work-night.png");
    const zs = Math.min(
      Math.max(target.zoom, AT_WORK_SMOKE.inkScale.least),
      AT_WORK_SMOKE.inkScale.most,
    );
    const out = AT_WORK_SMOKE.glowOutInk * zs;
    const { box } = target;
    const candidates = [
      { x: box.left - out, y: box.top + box.height / 2 },
      { x: box.left + box.width / 2, y: box.top + box.height + out },
      { x: box.left + box.width / 2, y: box.top - out },
    ];
    let point: { x: number; y: number } | null = null;
    for (const at of candidates)
      if (await js<boolean>(BARE_AT(at.x, at.y))) {
        point = at;
        break;
      }
    if (point === null) {
      row("DRAW", ["no bare mat beside the marked object to read its light on"]);
    } else {
      const lit = await captured(point.x, point.y);
      // the board cleared: the mark leaves, and the desk draws its frame without it
      await fixture(null);
      const leftAt = Date.now();
      while (Date.now() - leftAt < AT_WORK_SMOKE.readyMs) {
        if (((await read()).record?.objects ?? 0) === 0) break;
        await sleep(AT_WORK_SMOKE.lookMs);
      }
      await js(FRAMES(AT_WORK_SMOKE.drawFrames));
      const bare = await captured(point.x, point.y);
      row("DRAW", judgeGlow(lit, bare));
      say(`SMOKE_CANVAS_AT_WORK_LIGHT ${JSON.stringify({ point, lit, bare })}`);
    }
    await theme(theme0);

    // ── REST (M5): the wind stilled, an open mark settled — nothing moves, nothing draws ─────────────────────────────
    // (the store cleared first, so the open row lands as a feed's first does: already at work, never arriving)
    await js(`globalThis.__vfDesk.ambient("still")`);
    await fixture(null);
    await mark([rowOf(run, "open", next())]);
    await sleep(AT_WORK_SMOKE.settleMs);
    if (!(await keptLetGo(AT_WORK_SMOKE.keptMs)))
      row("REST", ["the desk never let its kept copy go after the open mark"]);
    if (!(await asleep(10_000))) row("REST", ["the desk never fell asleep after the open mark"]);
    const looks: RestLook[] = [];
    const t0 = Date.now();
    while (Date.now() - t0 < AT_WORK_SMOKE.restMs) {
      looks.push(await look());
      await sleep(AT_WORK_SMOKE.lookMs);
    }
    looks.push(await look());
    row("REST", judgeRest(looks));
    // a reading row: once its turn has settled, drawn in the desk's frames at the ink's pace
    await mark([rowOf(run, "reading", next())]);
    await sleep(AT_WORK_SMOKE.inkSettleMs);
    const a = await look();
    const movedAt = Date.now();
    await sleep(AT_WORK_SMOKE.movingMs);
    const b = await look();
    row("REST", judgeMoving(a, b, Date.now() - movedAt));
    const rest = {
      looks: looks.length,
      deltas: restDeltas(looks),
      moving: restDeltas([a, b]),
      load: loadavg().map((v) => Number(v.toFixed(1))),
    };
    say(`SMOKE_CANVAS_AT_WORK_REST ${JSON.stringify(rest)}`);

    // ── RING: needs you, on the desk's own timer ─────────────────────────────────────────────────────────────────────
    await mark([rowOf(run, "needs-you", next())]);
    await sleep(300);
    const r0 = await look();
    await sleep(AT_WORK_SMOKE.ringMs);
    const r1 = await look();
    row("RING", judgeRing(r0, r1));
    say(`SMOKE_CANVAS_AT_WORK_RING ${JSON.stringify({ deltas: restDeltas([r0, r1]) })}`);

    // ── COVER: nothing drawn under a cover ───────────────────────────────────────────────────────────────────────────
    await mark([rowOf(run, "reading", next())]);
    await sleep(300);
    await js(`globalThis.vibefield.view.set("godview")`);
    await js("globalThis.__vfDesk.whenParked(10000)");
    const c0 = await read();
    await sleep(AT_WORK_SMOKE.coverMs);
    const c1 = await read();
    row("COVER", judgeCover(c0, c1));
    await js(`globalThis.vibefield.view.set("canvas")`);
    await sleep(600);

    // ── STAGE: a spark's live star on the desk's stage, let go after the ambient ─────────────────────────────────────
    await mark([rowOf(own, "reading", next(), { spark: AT_WORK_SMOKE.spark })]);
    await sleep(300);
    const s0 = await read();
    await sleep(1_000);
    const s1 = await read();
    await mark([rowOf(own, "open", next(), { spark: AT_WORK_SMOKE.spark })]);
    const touched = Date.now();
    await sleep(AT_WORK_SMOKE.ambientMs + AT_WORK_SMOKE.slackMs - (Date.now() - touched));
    const q0 = await read();
    await sleep(AT_WORK_SMOKE.quietMs);
    const q1 = await read();
    row("STAGE", judgeStage({ a: s0, b: s1 }, { a: q0, b: q1 }));
    say(`SMOKE_CANVAS_AT_WORK_STAGE ${JSON.stringify({ reading: [s0, s1], quiet: [q0, q1] })}`);

    // ── PRESS: the star, a still now, is a button, and a click on it is none of the desk's ───────────────────────────
    // (the object is chosen first: a press the desk took for its own would let go of it, or move it)
    const middle = [box.left + box.width / 2, box.top + box.height / 2] as const;
    await pointAt(...middle);
    await clickAt(...middle);
    await js(COUNT_PRESSES);
    const pressSeen = (): Promise<PressSeen> => js<PressSeen>(READ_PRESS(target.type, target.key));
    const star = (await pressSeen()).at;
    // read again with the pointer on the star and the desk at rest, so nothing but the click lies between the two
    if (star !== null) await pointAt(star.x, star.y);
    await asleep(AT_WORK_SMOKE.readyMs);
    const p0 = await pressSeen();
    if (star !== null) await clickAt(star.x, star.y);
    const p1 = await pressSeen();
    row("PRESS", judgePress(p0, p1));
    say(`SMOKE_CANVAS_AT_WORK_PRESS ${JSON.stringify({ before: p0, after: p1 })}`);
    // the applier's writes the fixture held back over these rows: said, never judged
    say(`SMOKE_CANVAS_AT_WORK_HELD ${JSON.stringify({ held: (await read()).held - before.held })}`);
    await fixture(null);
    await js(`globalThis.__vfDesk.ambient(${JSON.stringify(ambient0)})`);

    // ── DOM: the pass declined, over a drawing desk ──────────────────────────────────────────────────────────────────
    declined = true;
    await d.reload(AT_WORK_DOM_DOORS);
    target = await objectOf();
    await mark([rowOf(run, "reading", next())]);
    await sleep(600);
    const g0 = await read();
    await sleep(1_000);
    const g1 = await read();
    const dom = await js<DomSeen>(READ_DOM);
    row("DOM", judgeDom(dom, g0, g1, 1));
    say(`SMOKE_CANVAS_AT_WORK_DOM ${JSON.stringify({ dom, record: g1.record })}`);
    await shoot("item-550-at-work-dom.png");
  } finally {
    await fixture(null).catch(() => null);
    await js(`globalThis.__vfDesk.ambient(${JSON.stringify(ambient0)})`).catch(() => null);
    await theme(theme0).catch(() => undefined);
    // the page back on its own doors, for the rows after these
    if (declined) await d.reload(d.doors);
  }
  return problems;
}

export interface AtWorkGpuLessDriver {
  readonly win: BrowserWindow;
  readonly say: (line: string) => void;
}

/** The GPU-less modes (above): a fixture handed to a desk that does not draw is hidden with it. */
export async function atWorkGpuLessRows(d: AtWorkGpuLessDriver): Promise<string[]> {
  const { win, say } = d;
  const js = <T>(expression: string): Promise<T> =>
    win.webContents.executeJavaScript(expression, true) as Promise<T>;
  // a key the board holds when it has one; the layer places nothing on a desk that does not draw, whatever the key
  const key = (await js<string | null>(ANY_KEY)) ?? "at-work-gpu-less";
  const objects = [{ key, agents: [rowOf("run-at-work-gpu-less", "reading", Date.now())] }];
  const took = await js<boolean | null>(
    `globalThis.__vfDesk?.atWorkFixture?.(${JSON.stringify(objects)}) ?? null`,
  );
  await sleep(1_000);
  const seen = await js<AtWorkSeen | null>("globalThis.__vfDesk?.atWork() ?? null");
  const visible = await js<number>(VISIBLE_LAYERS);
  await js("globalThis.__vfDesk?.atWorkFixture?.(null)").catch(() => null);
  say(`SMOKE_CANVAS_AT_WORK_GPU_LESS ${JSON.stringify({ took, seen, visible })}`);
  if (seen === null) return ["AT WORK GPU-LESS: the page has no desk door to read the layer by"];
  return judgeGpuLess(took, seen, visible).map((p) => `AT WORK GPU-LESS: ${p}`);
}
