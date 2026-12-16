// PT-S3 — THE PHONE'S LIVE ROWS (the brief `PT-S3-the-gates.md` §3 Part B and §4): `--phone` beside `--smoke-canvas`, run
// ALONE after the boot's, under `scripts/stage-simulator-fixture.mjs` — the STAGE: it fences CoreSimulator, makes the run's
// own devices `pts3-<runId>-1..3`, serves the host door and restores the host. This file never runs simctl, `open` or
// osascript, and never holds a UDID: it asks the door (`VF_PHONE_HOST`, its token) by a device's NUMBER, and reads the
// desk's door (`window.__vfDesk`: each face's row, the phone's kind through `local(name)`) and main's census (D1, D2).
// Every row opens and closes with the door's `/row` (the HID record), re-stages the device states it needs through the
// door's `state`, and prints one `PHONE_WORDS` line of everything the renderer saw (the stage sweeps it for any UDID).
//   L1 `none`    — SIM-NONE (no simctl: the face says so, offers no act, runs nothing), SIM-NO-UDID;
//   L2 `devices` — SIM-STAGED, SIM-NO-DEVICE, SIM-SHOW-FRESH, SIM-OFF-BOOT, SIM-P1, SIM-LIVE, SIM-USE, SIM-UNSEEN,
//                  SIM-STILL, SIM-IDLE, SIM-CAP, SIM-RELOAD, SIM-SHOW-RUNNING (RECORDED), SIM-STOPPED (its word
//                  RECORDED), SIM-ATTACH, SIM-GONE — then SIM-RATE (an OBSERVATION), SIM-SHARE and SIM-REBIND (NICE) —
//                  and SIM-NO-UDID last;
//   L3 `cost`    — SIM-COST (an OBSERVATION).
// LIVE-PROVEN is every "live" read: the condition `streaming`, presented +3 and main's helper frames +3 within the row's
// bound, still `streaming` 2 s on — `streaming` alone is not proof (a retry or a fresh boot answers it before any window).
// A face's act is a part ONLY in hand: the phone is picked up (⏎), the pointer moved by `sendInputEvent` over the held
// frame until the window's cursor is `pointer`, and pressed there — after THE PRESS GATE: its device's name `pts3-<runId>-n`,
// its type the row's, and the door's go. `create` is never pressed. Input goes by `sendInputEvent` only, never CDP's
// `Input.synthesize*`. A `no-permission` read anywhere presses Open Settings once (main records it, nothing opens), then the
// console acts STOP ("TCC dialog suspected"). Prints `PHONE_ROWS_BEGIN mode=<m>` first and `PHONE_ROWS_END n=<k>` last.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LiveFixture } from "./live-fixture";
import {
  FACE,
  layObject,
  PANE,
  type PaneHands,
  type PaneRowsDriver,
  paneHands,
} from "./smoke-browser-pane";
import { dimmed } from "./smoke-last-still";
import { judgeOpens, opensMark, SCREEN_RECORDING_SETTINGS, type ShellOpens } from "./smoke-opens";

/** The flag beside `--smoke-canvas` that runs these rows alone after the boot's (the stage script's command). */
export const PHONE_FLAG = "--phone";

/** The phone's facts as the product holds them — the plugin's manifest and law, said again here (testing never imports the
 * plugin: `plugins/simulator/vibefield.plugin.json`, `src/law.ts`, `src/face.ts`). */
export const PHONE = {
  type: "vibefield.simulator",
  /** the pack whose filter shows it on the pegboard, by its words: its plugin's title (MK-S1; it hung on "devices") */
  pack: "iOS Simulator",
  label: "iOS Simulator",
  /** its size on the desk, world units */
  size: { w: 188.71, h: 393.7 },
  /** a bound phone's face row's source */
  source: "ios-simulator",
  /** the law's display: a still's light */
  still: 0.7,
  /** the wire's asks: in hand (focused), seen near and far (the law's 12 is the wire's bucket 10); and priorities */
  fps: { focused: 60, near: 30, far: 10 },
  priority: { interactive: 80, seen: 50 },
  /** the law's `nearPx`: at or over it a phone seen is near (device px) */
  nearPx: 240,
  /** the face's lines the rows read (face.ts `FACE_LINES`) */
  lines: {
    none: "The iOS Simulator isn't on this Mac",
    noDevice: (device: string): string => `There's no ${device} on this Mac`,
  },
  /** the held bar's one tool's words (face.ts `VIEW_ONLY`) */
  viewOnly: "View only",
} as const;

/** The modes the stage runs, and each one's rows in order (`/row` names: ≤ 80 characters, no control characters). */
export type PhoneMode = "none" | "devices" | "cost";
export type RowClass = "MUST" | "NICE" | "OBSERVATION";
export const PHONE_ROWS: Readonly<
  Record<PhoneMode, readonly { readonly name: string; readonly klass: RowClass }[]>
> = {
  none: [
    { name: "SIM-NONE", klass: "MUST" },
    { name: "SIM-NO-UDID", klass: "MUST" },
  ],
  devices: [
    { name: "SIM-STAGED", klass: "MUST" },
    { name: "SIM-NO-DEVICE", klass: "MUST" },
    { name: "SIM-SHOW-FRESH", klass: "MUST" },
    { name: "SIM-OFF-BOOT", klass: "MUST" },
    { name: "SIM-P1", klass: "MUST" },
    { name: "SIM-LIVE", klass: "MUST" },
    { name: "SIM-USE", klass: "MUST" },
    { name: "SIM-UNSEEN", klass: "MUST" },
    { name: "SIM-STILL", klass: "MUST" },
    { name: "SIM-IDLE", klass: "MUST" },
    { name: "SIM-CAP", klass: "MUST" },
    { name: "SIM-RELOAD", klass: "MUST" },
    { name: "SIM-SHOW-RUNNING", klass: "MUST" },
    { name: "SIM-STOPPED", klass: "MUST" },
    { name: "SIM-ATTACH", klass: "MUST" },
    { name: "SIM-GONE", klass: "MUST" },
    { name: "SIM-RATE", klass: "OBSERVATION" },
    { name: "SIM-SHARE", klass: "NICE" },
    { name: "SIM-REBIND", klass: "NICE" },
    { name: "SIM-NO-UDID", klass: "MUST" },
  ],
  cost: [{ name: "SIM-COST", klass: "OBSERVATION" }],
};

/** The rows that run, held to `PHONE_ROWS[mode]` AS they run (the grade's R-6): each `(name, klass)` must be the table's
 * next — a row added, dropped, moved or reclassed in the runner reds the run at once, said, never first at the stage's
 * count on a console unlock — and the table must be run out before `PHONE_ROWS_END`. */
export interface RowLedger {
  /** null: the table's next row, taken; else why not (nothing taken) */
  take(name: string, klass: RowClass): string | null;
  /** null: every row of the table taken; else the rows that never ran */
  rest(): string | null;
}

export function rowLedger(mode: PhoneMode): RowLedger {
  const table = PHONE_ROWS[mode];
  let next = 0;
  return {
    take(name, klass) {
      const want = table[next];
      if (want === undefined)
        return `${name} (${klass}) runs past the ${mode} table's ${table.length} rows`;
      if (want.name !== name || want.klass !== klass)
        return `${name} (${klass}) runs where the ${mode} table's row ${next + 1} is ${want.name} (${want.klass})`;
      next += 1;
      return null;
    },
    rest() {
      if (next === table.length) return null;
      const left = table.slice(next).map((r) => r.name);
      return `${left.length} of the ${mode} table's ${table.length} rows never ran (${left.join(", ")})`;
    },
  };
}

/** The acts a press may run (the stage's `PRESS_ACTS`): never `create` — a product-named device P5 cannot delete. */
export const PRESS_ACTS = ["boot", "show", "retry", "open-settings"] as const;
export type PressAct = (typeof PRESS_ACTS)[number];

/** The bounds the rows wait (ms): show's grace, boot's simctl timeout plus the boot grace, a quit's word. */
export const PHONE_BOUNDS = {
  live: 20_000,
  boot: 120_000 + 30_000,
  face: 15_000,
  word: 10_000,
  /** a device's boot until iOS is READY (the stage's BOOT_READY_MS: its door answers Booting until `bootstatus` says so) */
  ready: 180_000,
  /** a stimulus page's `/loaded` beacon, counted by the door after its openurl (T2) */
  loaded: 10_000,
} as const;

// ─── the stage's word: the env ────────────────────────────────────────────────────────────────────────────────────────

/** What the stage hands the smoke (`commandEnv`): never a UDID — device NUMBERS and their types. */
export interface PhoneEnv {
  readonly mode: PhoneMode;
  /** `http://127.0.0.1:<port>` */
  readonly host: string;
  readonly token: string;
  /** the ONE iOS runtime the stage picked (RM4.1: never a literal) */
  readonly runtime: string;
  /** n → its CoreSimulator device type: 1..3 the run's devices, 4 the type that never gets one */
  readonly devices: ReadonlyMap<number, string>;
  /** the run's id (`VF_PHONE_RUN`, inherited): its devices are `pts3-<runId>-n` — null: unsaid, so nothing is pressed */
  readonly runId: string | null;
  /** the DRIVER's `xcode-select -p` reading (`VF_PHONE_DEVDIR_BY`, a label): `xcode-select` names a dir holding simctl
   * (an Xcode-selected host), `fallback` the CLT — SIM-P1 VOIDs on this, never on main's word; null: unsaid */
  readonly selected: "xcode-select" | "fallback" | null;
}

const RUN_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/u;
const RUNTIME = /^com\.apple\.CoreSimulator\.SimRuntime\.iOS-\d+(-\d+)*$/u;
const DEVICE_TYPE = /^com\.apple\.CoreSimulator\.SimDeviceType\.[A-Za-z0-9.-]+$/u;

/** The env as the stage set it, or the words for what is wrong (the rows then run none). */
export function phoneEnv(env: Readonly<Record<string, string | undefined>>): PhoneEnv | string {
  const mode = env["VF_PHONE_MODE"];
  if (mode !== "none" && mode !== "devices" && mode !== "cost")
    return `VF_PHONE_MODE is ${JSON.stringify(mode ?? null)}, not none, devices or cost — run under the stage script`;
  const host = env["VF_PHONE_HOST"] ?? "";
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/u.test(host))
    return "VF_PHONE_HOST is not the stage's loopback door";
  const token = env["VF_PHONE_TOKEN"] ?? "";
  if (token.length < 16) return "VF_PHONE_TOKEN is missing";
  const runtime = env["VF_PHONE_RUNTIME"] ?? "";
  if (!RUNTIME.test(runtime)) return "VF_PHONE_RUNTIME is not an iOS runtime id";
  const devices = new Map<number, string>();
  for (const part of (env["VF_PHONE_DEVICES"] ?? "").split(",")) {
    const m = /^(\d):(.+)$/u.exec(part.trim());
    if (m === null || m[1] === undefined || m[2] === undefined || !DEVICE_TYPE.test(m[2]))
      return `VF_PHONE_DEVICES holds ${JSON.stringify(part)}, not <n>:<device type>`;
    devices.set(Number(m[1]), m[2]);
  }
  const want = mode === "none" ? [1] : [1, 2, 3, 4];
  for (const n of want) if (!devices.has(n)) return `VF_PHONE_DEVICES names no device ${n}`;
  const run = env["VF_PHONE_RUN"];
  const by = env["VF_PHONE_DEVDIR_BY"];
  return {
    mode,
    host,
    token,
    runtime,
    devices,
    runId: run !== undefined && RUN_ID.test(run) ? run : null,
    selected: by === "xcode-select" || by === "fallback" ? by : null,
  };
}

/** A run's own device's name (the stage's `ownName`). */
export const ownName = (runId: string, n: number): string => `pts3-${runId}-${n}`;

const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** P5: exactly `pts3-<runId>-<n>` for that phone's n — the run id taken literally (`pts3-<id>-1x` is not `-1`). */
export function isOwnDevice(name: string | null, runId: string | null, n: number): boolean {
  return (
    runId !== null &&
    RUN_ID.test(runId) &&
    name !== null &&
    new RegExp(`^pts3-${escapeRe(runId)}-${n}$`, "u").test(name)
  );
}

// ─── THE PRESS GATE ───────────────────────────────────────────────────────────────────────────────────────────────────

/** What a press is judged by, right before it: the act asked, the act the face offers, main's facts of the device (D4). */
export interface PressAsk {
  readonly act: string;
  readonly offered: string | null;
  readonly name: string | null;
  readonly deviceType: string | null;
  /** the phone's device number and the type the row bound it to */
  readonly n: number;
  readonly type: string;
  readonly runId: string | null;
}

/** THE PRESS GATE's own half (the door's `/row` press is its other): null — press; else why NOT, and the rows STOP. */
export function judgePress(ask: PressAsk): string | null {
  if (ask.act === "create")
    return "the presser refuses create (a product-named device the run cannot delete)";
  if (!(PRESS_ACTS as readonly string[]).includes(ask.act))
    return `the presser refuses act ${ask.act}`;
  if (ask.offered !== ask.act) return `the face offers ${ask.offered ?? "no act"}, not ${ask.act}`;
  if (ask.runId === null) return "no VF_PHONE_RUN: the run's devices cannot be named";
  if (!isOwnDevice(ask.name, ask.runId, ask.n))
    return `the phone's device is ${JSON.stringify(ask.name)}, not ${ownName(ask.runId, ask.n)}`;
  if (ask.deviceType !== ask.type)
    return `the phone's device is a ${ask.deviceType ?? "device unsaid"}, not ${ask.type}`;
  return null;
}

// ─── what the rows read ───────────────────────────────────────────────────────────────────────────────────────────────

/** A bound simulator's facts on its face row (D4 included). */
export interface PhoneSimRow {
  readonly is: string | null;
  readonly act: string | null;
  readonly condition: string | null;
  readonly acting: string | null;
  readonly degraded: boolean;
  readonly name: string | null;
  readonly deviceType: string | null;
  readonly runtime: string | null;
}

/** A face's row as these rows read it: the door's own, its `state` PROJECTED to `{is, reason}` (it may carry a `retry`
 * function, which no structured clone carries). */
export interface PhoneFace {
  readonly key: string;
  readonly source: string;
  readonly demand?: { readonly mode: string };
  readonly wire: {
    readonly mode: string;
    readonly targetFps: number;
    readonly priority: number;
    readonly interactive: boolean;
    readonly targetRasterSize?: { readonly width: number; readonly height: number };
  } | null;
  readonly surface: string | null;
  readonly state: { readonly is: string | null; readonly reason: string | null };
  readonly label: string;
  readonly arrivals: number;
  readonly presented: number;
  readonly inputs: number;
  readonly texture?: { readonly width: number; readonly height: number; readonly bytes: number };
  readonly current: boolean;
  readonly alive: boolean;
  readonly rested: boolean;
  readonly still: number | null;
  readonly simulator: PhoneSimRow | null;
  readonly acts: number;
}

/** The face row's projection (run in the page): JSON-safe, its state `{is, reason}` — a `retry` function never crosses. */
export const PHONE_ROW_PROJECT = `((f) => f === undefined || f === null ? null : JSON.parse(JSON.stringify({
  ...f, state: { is: f.state?.is ?? null, reason: f.state?.reason ?? null },
})))`;

/** A phone's words as its kind lays them (run in the page, `screenOf`): `extra.simulator` off the kind's `screen(e)`
 * (`{is, device, act}`), the lines its words last took (`lines(e)`; none: no words drawn), and whether its words carry a
 * still (R14: never). Its act PROJECTED as PHONE_ROW_PROJECT projects a state's `retry`: the face's act is a FUNCTION by
 * contract (plugins/simulator/src/live.ts — offered by its presence), which no structured clone carries — `true` where
 * one stands (T3: SIM-NO-DEVICE's "An object could not be cloned"). */
export const PHONE_SCREEN_PROJECT = `((s, lines) => {
  if (s === undefined || s === null) return null;
  const said = s.info?.extra?.simulator;
  return { is: said?.is ?? null, device: said?.device ?? null,
    act: typeof said?.act === "function" ? true : (said?.act ?? null),
    lines: lines ?? null, still: s.info?.extra?.still !== undefined };
})`;

/** Main's simulator census (D1, D2), restated: counts, never a UDID. */
export interface PhoneCensus {
  readonly sessions: number;
  readonly sessionsMade: number;
  readonly captureReady: boolean;
  readonly helperPresent: boolean;
  readonly helper: {
    readonly helperStarts: number;
    readonly helperExits: number;
    readonly activeSessions: number;
    readonly framesReceived: number;
    readonly simulatorFramebufferStarts?: number;
  } | null;
  readonly vetted: string | null;
  readonly simctl?: Readonly<Record<string, number>>;
}

/** Main's live-surface custody as the rows read it: its runtimes and its simulator census. */
export interface PhoneCustody {
  readonly runtimes: number;
  readonly simulator?: PhoneCensus;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu;

/** How many UUID-shaped strings `text` holds (SIM-NO-UDID's sweep: a `PHONE_WORDS` line must hold none). */
export const uuidHits = (text: string): number => (text.match(UUID) ?? []).length;

// ─── the stimulus: the band's colour ──────────────────────────────────────────────────────────────────────────────────

/**
 * The bands the door's pages draw (`#<nonce>`): dark and saturated — every channel ≤ 160, spread ≥ 90 — so no colour of the
 * motion page's sweep (`hsl(h, 90%, 55%)`: a channel at 243, one at 37), no grey (the still page's #808080, Safari's
 * chrome) and no dimmed sweep is within the tolerance of one.
 */
export const BAND_PALETTE: readonly (readonly [number, number, number])[] = [
  [150, 30, 90],
  [30, 130, 60],
  [40, 60, 150],
  [140, 110, 20],
  [20, 120, 130],
  [120, 30, 140],
];
/** A pixel matches a band within this, a channel each. */
export const BAND_TOL = 28;
/** The fraction of a read's pixels the band must hold (it is a fifth of the page's height). */
export const BAND_FLOOR = 0.02;

const hex2 = (v: number): string => v.toString(16).padStart(2, "0");

/** The k-th nonce: a palette colour, nudged by k's round (under the tolerance) so each row's pages are their own. */
export function bandNonce(k: number): string {
  const c = BAND_PALETTE[k % BAND_PALETTE.length] ?? [150, 30, 90];
  const t = Math.floor(k / BAND_PALETTE.length) % 8;
  return `${hex2(c[0] + t)}${hex2(c[1])}${hex2(c[2])}`;
}

/** A nonce's colour. */
export function bandColour(nonce: string): [number, number, number] {
  return [
    Number.parseInt(nonce.slice(0, 2), 16),
    Number.parseInt(nonce.slice(2, 4), 16),
    Number.parseInt(nonce.slice(4, 6), 16),
  ];
}

// ─── the measure: FACE's numbers, the band and a coarse grid ──────────────────────────────────────────────────────────

/** A read of pixels: FACE's measures (distinct colours at 5 bits a channel, luma range and mean), the band's pixels and
 * their mean colour, and the luma means of a 4 × 4 grid (two reads that differ: a moving picture, never a hash). */
export interface Measure {
  readonly px: number;
  readonly colors: number;
  readonly lumaRange: number;
  readonly lumaMean: number;
  readonly band: number;
  readonly bandMean: readonly [number, number, number] | null;
  readonly grid: readonly number[];
}

/** The measure, over RGBA bytes — the PNG's in main. Its twin `PHONE_MEASURE` runs in the page (a unit holds them equal). */
export function measurePixels(
  b: ArrayLike<number>,
  w: number,
  h: number,
  band: readonly [number, number, number] | null,
  tol: number,
): Measure {
  const colors = new Set<number>();
  let lo = 255;
  let hi = 0;
  let sum = 0;
  let hits = 0;
  const hit = [0, 0, 0];
  const grid = new Array<number>(16).fill(0);
  const cells = new Array<number>(16).fill(0);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const r = b[i] ?? 0;
      const g = b[i + 1] ?? 0;
      const bl = b[i + 2] ?? 0;
      colors.add(((r >> 3) << 10) | ((g >> 3) << 5) | (bl >> 3));
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      if (l < lo) lo = l;
      if (l > hi) hi = l;
      sum += l;
      const c = Math.min(3, Math.floor((y * 4) / h)) * 4 + Math.min(3, Math.floor((x * 4) / w));
      grid[c] = (grid[c] ?? 0) + l;
      cells[c] = (cells[c] ?? 0) + 1;
      if (
        band !== null &&
        Math.abs(r - band[0]) <= tol &&
        Math.abs(g - band[1]) <= tol &&
        Math.abs(bl - band[2]) <= tol
      ) {
        hits += 1;
        hit[0] = (hit[0] ?? 0) + r;
        hit[1] = (hit[1] ?? 0) + g;
        hit[2] = (hit[2] ?? 0) + bl;
      }
    }
  const px = w * h;
  return {
    px,
    colors: colors.size,
    lumaRange: px === 0 ? 0 : Math.round(hi - lo),
    lumaMean: Math.round(sum / Math.max(1, px)),
    band: hits,
    bandMean:
      hits === 0
        ? null
        : [
            Math.round((hit[0] ?? 0) / hits),
            Math.round((hit[1] ?? 0) / hits),
            Math.round((hit[2] ?? 0) / hits),
          ],
    grid: grid.map((g, k) => Math.round(g / Math.max(1, cells[k] ?? 0))),
  };
}

/** `measurePixels`, said again for the page (a bitmap never crosses to main). */
export const PHONE_MEASURE = `((b, w, h, band, tol) => {
  const colors = new Set(); let lo = 255, hi = 0, sum = 0, hits = 0; const hit = [0, 0, 0];
  const grid = new Array(16).fill(0), cells = new Array(16).fill(0);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = (y * w + x) * 4; const r = b[i], g = b[i + 1], bl = b[i + 2];
    colors.add(((r >> 3) << 10) | ((g >> 3) << 5) | (bl >> 3));
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    if (l < lo) lo = l; if (l > hi) hi = l; sum += l;
    const c = Math.min(3, Math.floor((y * 4) / h)) * 4 + Math.min(3, Math.floor((x * 4) / w));
    grid[c] += l; cells[c] += 1;
    if (band !== null && Math.abs(r - band[0]) <= tol && Math.abs(g - band[1]) <= tol && Math.abs(bl - band[2]) <= tol) {
      hits += 1; hit[0] += r; hit[1] += g; hit[2] += bl;
    }
  }
  const px = w * h;
  return { px, colors: colors.size, lumaRange: px === 0 ? 0 : Math.round(hi - lo), lumaMean: Math.round(sum / Math.max(1, px)),
    band: hits, bandMean: hits === 0 ? null : [Math.round(hit[0] / hits), Math.round(hit[1] / hits), Math.round(hit[2] / hits)],
    grid: grid.map((g, k) => Math.round(g / Math.max(1, cells[k]))) };
})`;

/** A region of the desk captured without the marks, measured in the page (desk CSS px). */
const GLASS = (
  rect: { x: number; y: number; width: number; height: number },
  band: readonly [number, number, number] | null,
): string => `(async () => {
  const measure = ${PHONE_MEASURE};
  const shot = await globalThis.__vfDesk.capture({ rect: ${JSON.stringify(rect)}, marks: false });
  if (shot === undefined) return null;
  const w = shot.width, h = shot.height;
  const c = new OffscreenCanvas(w, h); const x = c.getContext("2d"); x.drawImage(shot, 0, 0, w, h); shot.close();
  return measure(x.getImageData(0, 0, w, h).data, w, h, ${JSON.stringify(band)}, ${BAND_TOL});
})()`;

/** Two grids differ: some cell's light moved by 2 or more. */
export const gridsDiffer = (a: readonly number[], b: readonly number[]): boolean =>
  a.length !== b.length || a.some((v, i) => Math.abs(v - (b[i] ?? v)) >= 2);

/** Where a phone stands on screen (desk CSS px): its centre and half extents. */
export interface PhoneFrame {
  readonly cx: number;
  readonly cy: number;
  readonly hx: number;
  readonly hy: number;
}

/** The phone's GLASS inside its frame: in hand the open extent is its body; at rest its rect, drawn at a slight pitch — so
 * a smaller part of it (desk CSS px, whole). */
export function glassRect(
  f: PhoneFrame,
  inHand: boolean,
): { x: number; y: number; width: number; height: number } {
  const kx = inHand ? 0.78 : 0.66;
  const ky = inHand ? 0.82 : 0.72;
  return {
    x: Math.round(f.cx - kx * f.hx),
    y: Math.round(f.cy - ky * f.hy),
    width: Math.round(2 * kx * f.hx),
    height: Math.round(2 * ky * f.hy),
  };
}

/** The points the presser tries for the act's capsule in hand, in order: the middle column top to bottom over the face's
 * words region, then a column each side (desk CSS px). */
export function actScan(f: PhoneFrame): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const dx of [0, -0.15, 0.15])
    for (let k = -12; k <= 12; k += 1)
      out.push({ x: Math.round(f.cx + dx * f.hx), y: Math.round(f.cy + k * 0.025 * f.hy) });
  return out;
}

/** SIM-IDLE's window (K7, the status bar's clock): how long to wait so a window of `windowMs` opens ≥ `marginMs` after a
 * wall-clock minute and closes ≥ `marginMs` before the next — 0: it may open now. */
export function idleWait(nowMs: number, windowMs = 3_000, marginMs = 5_000): number {
  const into = ((nowMs % 60_000) + 60_000) % 60_000;
  if (into >= marginMs && into + windowMs <= 60_000 - marginMs) return 0;
  return into < marginMs ? marginMs - into : 60_000 - into + marginMs;
}

/** A phone's binding as its props hold it (a json prop: the product hands its cell's JSON), or null: none, or empty. */
export function bindingRead(
  value: unknown,
): { readonly deviceType: string; readonly runtime: string } | null {
  let v = value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (typeof v !== "object" || v === null) return null;
  const { deviceType, runtime } = v as Record<string, unknown>;
  if (typeof deviceType !== "string" || typeof runtime !== "string" || deviceType === "")
    return null;
  return { deviceType, runtime };
}

/** R15: what a phone's still is filed under — its binding, whole (`simulatorAddress`); the runtime the stage's (RM4.1). */
export const stillAddress = (deviceType: string, runtime: string): string =>
  `ios-simulator:${deviceType}/${runtime}`;

// ─── LIVE-PROVEN ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a proof read: when the face first met it (null: never within the bound), at what condition, the presents and the
 * helper's frames since its start, and the conditions every 200 ms for 2 s after. */
export interface LiveProof {
  readonly bound: number;
  readonly ms: number | null;
  readonly condition: string | null;
  readonly presented: number;
  readonly frames: number;
  readonly after: readonly (string | null)[];
}

/** LIVE-PROVEN: `streaming`, presented +3 and the helper's frames +3 within the bound, still `streaming` 2 s on. */
export function judgeLiveProven(row: string, p: LiveProof | null): string[] {
  if (p === null) return [`${row}: never read for LIVE-PROVEN`];
  const out: string[] = [];
  const said = `(${p.condition ?? "no condition"}, presented +${p.presented}, helper frames +${p.frames})`;
  if (p.ms === null || p.ms > p.bound)
    out.push(`${row}: not LIVE-PROVEN within ${p.bound} ms ${said}`);
  if (p.condition !== "streaming")
    out.push(`${row}: the face reads ${p.condition ?? "nothing"}, not streaming`);
  if (p.presented < 3)
    out.push(`${row}: ${p.presented} frames presented, not 3 — streaming is not proof ${said}`);
  if (p.frames < 3) out.push(`${row}: main's helper received ${p.frames} frames, not 3 ${said}`);
  const fell = p.after.filter((c) => c !== "streaming");
  if (p.ms !== null && (p.after.length < 10 || fell.length > 0))
    out.push(`${row}: it did not stay streaming 2 s on (${JSON.stringify(p.after)})`);
  return out;
}

// ─── the judges ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** D2's call counts, a name each. */
type Counts = Readonly<Record<string, number>>;
const count = (c: Counts | null | undefined, name: string): number => c?.[name] ?? 0;

/** SIM-NONE: with no simctl, no act and nothing run — and the capture stack and helper there, so the face is not no-simulator
 * for a missing adapter (finding 4). */
export interface NoneSeen {
  readonly is: string | null;
  readonly act: string | null;
  readonly name: string | null;
  /** the lines the face's words took (null: no words drawn) — `PHONE.lines.none`, one line */
  readonly lines: number | null;
  readonly census: PhoneCensus | null;
  readonly opens: readonly string[];
}

export function judgeNone(s: NoneSeen): string[] {
  const out: string[] = [];
  if (s.is !== "no-simulator")
    out.push(`SIM-NONE: the phone says ${s.is ?? "nothing"}, not no-simulator`);
  if (s.act !== null)
    out.push(`SIM-NONE: the face offers ${s.act} — no act may stand without a Simulator`);
  if (s.name !== null) out.push(`SIM-NONE: main names a device (${s.name}) with no Simulator`);
  if (s.lines === null || s.lines < 1)
    out.push(`SIM-NONE: the face carries no words — "${PHONE.lines.none}" is not drawn`);
  const c = s.census;
  if (c === null) out.push("SIM-NONE: main gave no simulator census");
  else {
    if (c.vetted !== null) out.push(`SIM-NONE: main vetted ${c.vetted}, not none`);
    if (!c.captureReady)
      out.push("SIM-NONE: the capture stack was never built — no-simulator may be the adapter's");
    if (!c.helperPresent)
      out.push(
        "SIM-NONE: the SCK helper is not on disk — the row would be green for the wrong reason",
      );
    if (c.simctl === undefined)
      out.push("SIM-NONE: main kept no simctl record (D2) — a smoke's census carries one");
    else {
      if (count(c.simctl, "probe") < 1) out.push("SIM-NONE: main never probed for simctl");
      for (const call of ["xcode-select", "list", "boot", "create", "show"])
        if (count(c.simctl, call) !== 0)
          out.push(`SIM-NONE: main ran ${call} ${count(c.simctl, call)} time(s) with no Simulator`);
    }
  }
  out.push(...s.opens);
  return out;
}

/** SIM-STAGED: the plugin enabled with `surface.simulator` (item 569), the phone on its chip, laid, and bound to a
 * face. */
export interface StagedSeen {
  readonly plugin: { readonly enabled: boolean; readonly granted: readonly string[] } | null;
  readonly hung: readonly string[];
  readonly before: number;
  readonly after: number;
  readonly faulted: boolean;
  readonly source: string | null;
}

export function judgeStaged(s: StagedSeen): string[] {
  const out: string[] = [];
  if (s.plugin === null) out.push("SIM-STAGED: fieldd has no vibefield.simulator plugin");
  else {
    if (!s.plugin.enabled) out.push("SIM-STAGED: the simulator plugin is not enabled");
    if (!s.plugin.granted.includes("surface.simulator"))
      out.push(
        `SIM-STAGED: surface.simulator is not granted (${JSON.stringify(s.plugin.granted)})`,
      );
  }
  if (!s.hung.includes(PHONE.type))
    out.push(`SIM-STAGED: the devices chip hangs no phone (${JSON.stringify(s.hung)})`);
  if (s.after !== s.before + 1)
    out.push(`SIM-STAGED: the take laid ${s.after - s.before} phones, not one`);
  if (s.faulted) out.push("SIM-STAGED: the phone's kind is refused or struck");
  if (s.source !== PHONE.source)
    out.push(`SIM-STAGED: the bound phone has no ${PHONE.source} face`);
  return out;
}

/** SIM-NO-DEVICE: the model named, Create it offered — and never pressed. */
export interface NoDeviceSeen {
  readonly is: string | null;
  readonly act: string | null;
  /** main's name (D4: with no device, its type's) and the device the face's words name (`extra.simulator.device`) */
  readonly name: string | null;
  readonly device: string | null;
  readonly lines: number | null;
  readonly create: { readonly before: number; readonly after: number };
}

export function judgeNoDevice(s: NoDeviceSeen): string[] {
  const out: string[] = [];
  if (s.is !== "no-device")
    out.push(`SIM-NO-DEVICE: the phone says ${s.is ?? "nothing"}, not no-device`);
  if (s.act !== "create")
    out.push(`SIM-NO-DEVICE: the face offers ${s.act ?? "no act"}, not create`);
  if (s.name === null || s.name === "") out.push("SIM-NO-DEVICE: main names no model");
  else if (s.device !== s.name)
    out.push(
      `SIM-NO-DEVICE: the words name ${JSON.stringify(s.device)}, not the model ${JSON.stringify(s.name)}`,
    );
  if (s.lines === null || s.lines < 1) out.push("SIM-NO-DEVICE: the face carries no words");
  if (s.create.after !== s.create.before)
    out.push("SIM-NO-DEVICE: main ran create — nothing pressed it");
  return out;
}

/** A face's sequence of words while an act ran (the page's 25-ms watch): `is|acting|act|condition` each change. */
export interface Watched {
  readonly is: string;
  readonly acting: string;
  readonly act: string;
  readonly condition: string;
}

export const watched = (seq: readonly string[]): Watched[] =>
  seq.map((w) => {
    const [is = "", acting = "", act = "", condition = ""] = w.split("|");
    return { is, acting, act, condition };
  });

/** An act pressed in hand: the face's acts +1, main acting it, then (where `through` says) a state on the way. */
export interface PressedSeen {
  readonly act: PressAct;
  readonly acts: { readonly before: number; readonly after: number };
  readonly seq: readonly Watched[];
  readonly proof: LiveProof | null;
  /** D2's counts of the verbs, before and after */
  readonly calls: { readonly before: Counts | null; readonly after: Counts | null };
}

export function judgePressed(
  row: string,
  s: PressedSeen,
  o: {
    readonly through?: string;
    readonly calls: Readonly<Record<string, number>>;
    /** false: the press's stimulus page went unproven — its LIVE-PROVEN leg is not judged (G4) */
    readonly live?: boolean;
  },
): string[] {
  const out: string[] = [];
  if (s.acts.after !== s.acts.before + 1)
    out.push(`${row}: the face ran ${s.acts.after - s.acts.before} acts, not the one pressed`);
  if (!s.seq.some((w) => w.acting === s.act))
    out.push(
      `${row}: main was never seen acting ${s.act} (${JSON.stringify(s.seq.map((w) => w.is))})`,
    );
  if (o.through !== undefined && !s.seq.some((w) => w.is === o.through && w.act === ""))
    out.push(`${row}: the face never read ${o.through} with no act on its way`);
  for (const [call, by] of Object.entries(o.calls)) {
    const moved = count(s.calls.after, call) - count(s.calls.before, call);
    if (moved !== by) out.push(`${row}: main ran ${call} ${moved} time(s), not ${by}`);
  }
  if (o.live !== false) out.push(...judgeLiveProven(row, s.proof));
  return out;
}

/** SIM-P1: with xcode-select naming the CLT, the product found Xcode itself. Any `DEVELOPER_DIR` in Electron's env is red
 * first — it is what makes xcode-select answer Xcode, so main's own `vetted` cannot say whether the row applies. VOID
 * only on the DRIVER's reading (`selected`, RM4.2) that xcode-select names Xcode; unsaid is red. */
export function judgeP1(s: {
  readonly selected: "xcode-select" | "fallback" | null;
  readonly vetted: string | null;
  readonly offBoot: boolean;
  readonly developerDir: string | undefined;
}): { readonly problems: string[]; readonly void: string | null } {
  const out: string[] = [];
  if (s.developerDir !== undefined)
    out.push("SIM-P1: Electron's env carried DEVELOPER_DIR — P1 was not the finder");
  if (s.selected === null)
    out.push("SIM-P1: the stage never said its xcode-select reading (VF_PHONE_DEVDIR_BY)");
  if (s.selected === "xcode-select")
    return out.length > 0
      ? { problems: out, void: null }
      : { problems: [], void: "not a CLT-selected host" };
  if (s.vetted !== "fallback")
    out.push(`SIM-P1: main vetted ${s.vetted ?? "nothing"}, not the fallback`);
  if (!s.offBoot) out.push("SIM-P1: SIM-OFF-BOOT was not green");
  return { problems: out, void: null };
}

/** SIM-LIVE: THIS device's picture on the glass — against the words face read in the same run and the door's screenshot. */
export interface LiveSeen {
  readonly proof: LiveProof | null;
  readonly off: { readonly colors: number } | null;
  readonly glass: { readonly colors: number; readonly lumaRange: number } | null;
  readonly band: Measure | null;
  readonly shot: Measure | null;
  readonly again: {
    readonly differ: boolean;
    readonly presented: number;
    readonly frames: number;
  } | null;
}

export function judgeLive(s: LiveSeen): string[] {
  const out = judgeLiveProven("SIM-LIVE", s.proof);
  if (s.off === null) out.push("SIM-LIVE: no words face read in this run — the floor is missing");
  if (s.glass === null || s.band === null)
    return [...out, "SIM-LIVE: the glass was never captured"];
  if (s.shot === null) return [...out, "SIM-LIVE: no device screenshot to judge the glass by"];
  if (s.off !== null && s.glass.colors < 3 * s.off.colors)
    out.push(
      `SIM-LIVE: ${s.glass.colors} colours on the glass, under 3 × the words face's ${s.off.colors}`,
    );
  if (s.glass.colors < 0.3 * s.shot.colors)
    out.push(
      `SIM-LIVE: ${s.glass.colors} colours on the glass, under 0.3 × the screenshot's ${s.shot.colors}`,
    );
  if (s.glass.lumaRange < 0.5 * s.shot.lumaRange)
    out.push(
      `SIM-LIVE: luma range ${s.glass.lumaRange}, under half the screenshot's ${s.shot.lumaRange}`,
    );
  if (s.band.band < BAND_FLOOR * s.band.px)
    out.push(
      `SIM-LIVE: the band's colour holds ${s.band.band} of ${s.band.px} glass pixels — not this device's page`,
    );
  if (s.again === null) out.push("SIM-LIVE: the glass was not read twice");
  else {
    if (!s.again.differ)
      out.push("SIM-LIVE: two reads 500 ms apart are the same picture — a still");
    if (s.again.presented < 1 || s.again.frames < 1)
      out.push(
        `SIM-LIVE: between the two reads presented +${s.again.presented}, helper frames +${s.again.frames}`,
      );
  }
  return out;
}

/** A stimulus page as the door served it (T2): openurl's word (`opened`, else the door's — `failed`, `unanswered`) and the
 * `/loaded` beacons the door counted for its nonce SINCE the openurl (null: not opened, or the count never read). */
export interface Stimulus {
  readonly page: "/motion" | "/still";
  readonly opened: string;
  readonly loaded: number | null;
}

/** THE STIMULUS PROVEN (T2, the orchestrator's ruling): a page stands only when its openurl read `opened` AND the door
 * counted its nonce's `/loaded` within the bound — else the row is STAGING NOT MET (these words), never a red against the
 * product: run 1101's openurl failed (exit 60) on a device not yet ready, and its rows read the PAGE's absence as the
 * desk's. Null: every page stands. */
export function stimulusStaging(pages: readonly Stimulus[]): string | null {
  for (const s of pages) {
    if (s.opened !== "opened")
      return `the ${s.page} page was not opened (openurl read ${s.opened})`;
    if (s.loaded === null) return `the ${s.page} page's /loaded was not read`;
    if (s.loaded < 1)
      return `the ${s.page} page never beaconed /loaded within ${PHONE_BOUNDS.loaded} ms`;
  }
  return null;
}

/** The device after the face's Boot pressed in hand (`bringLive`, G3), by its LAST state within the readiness bound: not
 * ready — `Booting`, or the door's `failed`/`unanswered` — is the stage's (STAGING NOT MET); any other — `Shutdown`,
 * `ShuttingDown` — is the product's: its Boot left the device down. Null: Booted. */
export function afterFaceBoot(
  state: string,
): { readonly staging: string } | { readonly problem: string } | null {
  if (state === "Booted") return null;
  if (state === "Booting" || state === "failed" || state === "unanswered")
    return {
      staging: `after the face's Boot the device reads ${state}, not Booted within ${PHONE_BOUNDS.ready} ms`,
    };
  return { problem: `the face's Boot left the device ${state}` };
}

/** A row whose stimulus page went unproven AFTER other legs were read (G4): those legs stand — their reds are the row's
 * problems — and with none, STAGING NOT MET (`staging`; null: the page stood). */
export function standOrStage(
  problems: readonly string[],
  staging: string | null,
): { readonly problems: string[]; readonly staging: string | null } {
  return staging === null || problems.length > 0
    ? { problems: [...problems], staging: null }
    : { problems: [], staging };
}

/** SIM-LIVE's device screenshot (T2), judged AFTER φP's LIVE-PROVEN (G1): a red proof is the row's problem whatever the
 * shot did. Then: no VF_SMOKE_SHOT_DIR is RED (§2: a row that needs the shot dir FAILS without it); the door's screenshot
 * not `written` is the stage's verb failing (run 1101's out:56, exit 1) — STAGING NOT MET; one written but unread is red;
 * one that shows no band (Safari covered the page) STAGING NOT MET. Null: the shot stands (judgeLive judges the proof). */
export function liveShot(s: {
  readonly proof: LiveProof | null;
  readonly dir: boolean;
  readonly state: string;
  readonly read: boolean;
  readonly covered: boolean;
}): { readonly problems: string[]; readonly staging: string | null } | null {
  const red = judgeLiveProven("SIM-LIVE", s.proof);
  const staged = (staging: string) =>
    red.length > 0 ? { problems: red, staging: null } : { problems: [], staging };
  if (!s.dir)
    return {
      problems: [...red, "SIM-LIVE: no VF_SMOKE_SHOT_DIR — the row needs the device's screenshot"],
      staging: null,
    };
  if (s.state !== "written") return staged(`the door's screenshot read ${s.state}`);
  if (!s.read)
    return { problems: [...red, "SIM-LIVE: the door's screenshot was not read"], staging: null };
  if (s.covered) return staged("the device's screenshot shows no band: Safari covered it");
  return null;
}

/** SIM-USE: LIVE-PROVEN in hand (on `/motion`), asked at native 60, View only and the device's name in the bar, nothing
 * reaching iOS (on `/still`). */
export interface UseSeen {
  readonly held: boolean;
  readonly wire: PhoneFace["wire"];
  readonly native: readonly [number, number] | null;
  readonly bar: { readonly text: string; readonly readout: string | null } | null;
  readonly name: string;
  readonly loaded: number;
  readonly inputs: { readonly before: number | null; readonly after: number | null };
  readonly acts: { readonly before: number; readonly after: number };
  readonly calls: { readonly before: Counts | null; readonly after: Counts | null };
  readonly rowInputs: number;
  readonly down: boolean;
  /** LIVE-PROVEN in hand on `/motion`, before the input half on `/still` (R-7; null: never in hand) */
  readonly proof: LiveProof | null;
}

export function judgeUse(s: UseSeen): {
  readonly problems: string[];
  readonly void: string | null;
} {
  // §4's nine states: SIM-USE witnesses `live` — a dead stream in hand is red, never VOIDed by the input half's beacon
  const out = judgeLiveProven("SIM-USE (in hand)", s.proof);
  if (s.loaded < 1)
    return out.length > 0
      ? { problems: out, void: null }
      : { problems: [], void: "the /still page never beaconed /loaded" };
  if (!s.held) out.push("SIM-USE: ⏎ never put the phone in hand");
  const w = s.wire;
  if (w === null) out.push("SIM-USE: no demand on the wire in hand");
  else {
    if (w.mode !== "live" || w.targetFps !== PHONE.fps.focused)
      out.push(
        `SIM-USE: the wire asks ${w.mode} at ${w.targetFps}, not live at ${PHONE.fps.focused}`,
      );
    if (!w.interactive || w.priority !== PHONE.priority.interactive)
      out.push(`SIM-USE: the wire's interactive ${w.interactive}, priority ${w.priority} — not 80`);
    if (s.native === null) out.push("SIM-USE: no screenshot gave the device's native size");
    else if (
      w.targetRasterSize?.width !== s.native[0] ||
      w.targetRasterSize?.height !== s.native[1]
    )
      out.push(
        `SIM-USE: the raster asked is ${JSON.stringify(w.targetRasterSize ?? null)}, not the device's ${s.native[0]} × ${s.native[1]}`,
      );
  }
  if (s.bar === null) out.push("SIM-USE: no held bar");
  else {
    if (!s.bar.text.includes(PHONE.viewOnly))
      out.push("SIM-USE: the held bar does not say View only");
    if (s.bar.readout !== s.name)
      out.push(`SIM-USE: the bar reads ${JSON.stringify(s.bar.readout)}, not ${s.name}`);
  }
  if (s.inputs.before === null || s.inputs.after === null)
    out.push("SIM-USE: the door's /input count was not read");
  else if (s.inputs.after !== s.inputs.before)
    out.push(
      `SIM-USE: iOS was told ${s.inputs.after - s.inputs.before} input(s) — the phone is view-only`,
    );
  if (s.acts.after !== s.acts.before) out.push("SIM-USE: a tap off the capsule ran an act");
  for (const call of ["boot", "shutdown", "create", "show"])
    if (count(s.calls.after, call) !== count(s.calls.before, call))
      out.push(`SIM-USE: main ran ${call} under a tap`);
  if (s.rowInputs !== 0)
    out.push(`SIM-USE: the row says ${s.rowInputs} inputs — a simulator's is 0`);
  if (!s.down) out.push("SIM-USE: Esc did not put the phone down");
  return { problems: out, void: null };
}

/** SIM-STILL: ONE still filed under the binding, laid at rest after a reload at the law's dim, and handed over to live. */
export interface StillSeen {
  /** `stats.stillsTaken` around the put-down — its `before` read only once the live service has SETTLED (T5: a take in
   * flight, begun in hand by the 30 s clock and kept after the read, counted 8 → 10 in run 1101) */
  readonly taken: { readonly before: number; readonly after: number };
  /** the put-down's moment (main's clock, before Esc) and when φP's filed still BEGAN (`pageStill`'s `takenAt`, the
   * page's wall clock; null: none filed) — the stats keep no take's start, so the still filed is the witness */
  readonly begun: { readonly putDown: number; readonly still: number | null };
  readonly address: string | null;
  readonly want: string;
  readonly extraStill: boolean;
  readonly live: Measure | null;
  readonly reloaded: boolean;
  readonly rested: { readonly still: number | null; readonly rested: boolean } | null;
  readonly seen: Measure | null;
  /** the band's live colour at the law's dim */
  readonly predicted: readonly [number, number, number] | null;
  readonly handover: LiveProof | null;
}

/** Two colours' distance: their farthest channel. */
const apart = (a: readonly number[], b: readonly number[]): number =>
  Math.max(...a.map((v, i) => Math.abs(v - (b[i] ?? v))));

/** A still's band at the law's dim, read on the glass: present, and nearer the dim than the live band — the law's dim
 * moves a band less than BAND_TOL, so an undimmed live band counts as band pixels too (R2, R17). */
function dimBand(
  row: string,
  live: Measure,
  seen: Measure,
  predicted: readonly [number, number, number] | null,
): string[] {
  if (predicted === null) return [`${row}: the live glass held no band to dim`];
  if (seen.band < BAND_FLOOR * seen.px)
    return [
      `${row}: the band at the law's dim (${JSON.stringify(predicted)}) holds ${seen.band} of ${seen.px} pixels`,
    ];
  if (
    seen.bandMean !== null &&
    live.bandMean !== null &&
    apart(seen.bandMean, predicted) >= apart(seen.bandMean, live.bandMean)
  )
    return [
      `${row}: the band reads ${JSON.stringify(seen.bandMean)}, nearer the live band ${JSON.stringify(live.bandMean)} than the law's dim ${JSON.stringify(predicted)} — a live face, not its still`,
    ];
  return [];
}

export function judgeStill(s: StillSeen): string[] {
  const out: string[] = [];
  if (s.taken.after !== s.taken.before + 1)
    out.push(`SIM-STILL: the put-down took ${s.taken.after - s.taken.before} stills, not one`);
  if (s.begun.still === null) out.push("SIM-STILL: no still filed for φP — its take unread");
  else if (s.begun.still < s.begun.putDown)
    out.push(
      `SIM-STILL: the still filed began ${s.begun.putDown - s.begun.still} ms before the put-down — an at-rest take's, not the put-down's`,
    );
  if (s.address !== s.want)
    out.push(`SIM-STILL: the still is filed under ${JSON.stringify(s.address)}, not ${s.want}`);
  if (s.extraStill) out.push("SIM-STILL: the face's words carry a still (R14)");
  if (!s.reloaded) out.push("SIM-STILL: the desk did not come back after the reload");
  if (s.rested === null || s.rested.still === null || !s.rested.rested)
    out.push(
      `SIM-STILL: after the reload off view the phone has no still at rest (${JSON.stringify(s.rested)})`,
    );
  if (s.live === null || s.seen === null)
    out.push("SIM-STILL: the glass was not read live and at rest");
  else {
    if (s.seen.colors < 0.5 * s.live.colors)
      out.push(
        `SIM-STILL: the still holds ${s.seen.colors} colours, under half the live face's ${s.live.colors}`,
      );
    out.push(...dimBand("SIM-STILL", s.live, s.seen, s.predicted));
  }
  out.push(...judgeLiveProven("SIM-STILL (the hand-over)", s.handover));
  return out;
}

/** SIM-CAP: the phone shares the cap with a pane — seen with the slot full it waits at rest on its still DIMMED; picked
 * up it is alive, its wire live, the pane put to rest (`rests` +1); HELD-NEVER: its surface unchanged in hand (R17). */
export interface CapSeen {
  readonly proof0: LiveProof | null;
  readonly cap: number | null;
  /** `stats.rests` before the pick-up and in hand */
  readonly rests: readonly [number, number];
  readonly paneAlive: boolean;
  readonly waiting: { readonly rested: boolean; readonly still: number | null } | null;
  /** φP's glass live (before the cap), and waiting under it — the band at the law's dim predicted from the live one */
  readonly live: Measure | null;
  readonly seen: Measure | null;
  readonly predicted: readonly [number, number, number] | null;
  readonly proof: LiveProof | null;
  readonly held: { readonly alive: boolean; readonly wire: string | null } | null;
  readonly paneRested: boolean;
  /** the held phone's surface after LIVE-PROVEN in hand, and a second on */
  readonly surfaces: readonly [string | null, string | null];
}

export function judgeCap(s: CapSeen): string[] {
  const out = [...judgeLiveProven("SIM-CAP (staged)", s.proof0)];
  if (s.cap !== 1) out.push(`SIM-CAP: the cap reads ${s.cap ?? "nothing"}, not 1`);
  if (!s.paneAlive) out.push("SIM-CAP: the pane was not alive in the slot");
  if (s.waiting === null || !s.waiting.rested || s.waiting.still === null)
    out.push(
      `SIM-CAP: seen with the slot full the phone is not at rest on its still (${JSON.stringify(s.waiting)})`,
    );
  if (s.live === null || s.seen === null)
    out.push("SIM-CAP: the glass was not read live and waiting");
  else out.push(...dimBand("SIM-CAP", s.live, s.seen, s.predicted));
  out.push(...judgeLiveProven("SIM-CAP (in hand)", s.proof));
  if (s.held?.alive !== true || s.held.wire !== "live")
    out.push("SIM-CAP: the held phone is not alive with its wire live");
  if (!s.paneRested || s.rests[1] < s.rests[0] + 1)
    out.push(
      `SIM-CAP: the pane was not put to rest under the held phone (rests ${s.rests[0]} → ${s.rests[1]})`,
    );
  if (s.surfaces[0] === null || s.surfaces[0] !== s.surfaces[1])
    out.push("SIM-CAP: the held phone's surface changed under the cap — it was rested");
  return out;
}

/** SIM-IDLE: over a static iOS screen the desk sleeps, and motion wakes it. */
export interface IdleSeen {
  readonly proof: LiveProof | null;
  readonly asleep: readonly boolean[];
  readonly steps: number;
  readonly presented: number;
  /** the desk asleep again after the far ask's camera move, before the wake's baseline (R18) */
  readonly rearmed: boolean;
  readonly wake: { readonly presented: number; readonly arrivals: number };
}

export function judgeIdle(s: IdleSeen): string[] {
  return [...idleWindow(s), ...idleWake(s)];
}

/** SIM-IDLE's window: LIVE-PROVEN first, asleep through it, nothing stepped or presented, asleep again before the wake. */
function idleWindow(s: IdleSeen): string[] {
  const out = judgeLiveProven("SIM-IDLE", s.proof);
  if (s.asleep.length === 0 || s.asleep.some((a) => !a))
    out.push(`SIM-IDLE: the desk was not asleep through the window (${JSON.stringify(s.asleep)})`);
  if (s.steps !== 0) out.push(`SIM-IDLE: the loop stepped ${s.steps} times over a static screen`);
  if (s.presented !== 0) out.push(`SIM-IDLE: ${s.presented} frames presented over a static screen`);
  if (!s.rearmed)
    out.push(
      "SIM-IDLE: the desk never slept again after the far ask's camera move — the wake window would read the wire's reconfiguration, not motion",
    );
  return out;
}

/** SIM-IDLE's wake: motion woke it within 2 s. */
function idleWake(s: IdleSeen): string[] {
  return s.wake.presented < 1 || s.wake.arrivals < 1
    ? [
        `SIM-IDLE: motion did not wake it within 2 s (presented +${s.wake.presented}, arrivals +${s.wake.arrivals})`,
      ]
    : [];
}

/** What SIM-IDLE's wake asks of the window (the row's hands; a unit's fakes). */
export interface WakeHands {
  /** the door's `/loaded` count for the wake page's nonce over its base (null: unread) */
  readonly loaded: () => Promise<number | null>;
  /** presents and arrivals since the wake's baseline */
  readonly woken: () => Promise<{ readonly presented: number; readonly arrivals: number }>;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}

/** SIM-IDLE's wake window (G10): its `windowMs` runs from the page's `/loaded` — polled INSIDE the loop, every 200 ms —
 * never from the openurl (a slow Safari ate run 1101's window before the page moved). Ends at the wake once loaded, at
 * `windowMs` after the load, or at `bound` with no load: `loaded` then 0 and idleVerdict stages the leg. */
export async function wakeWindow(
  h: WakeHands,
  bound: number = PHONE_BOUNDS.loaded,
  windowMs = 2_000,
): Promise<{
  readonly loaded: number | null;
  readonly wake: { readonly presented: number; readonly arrivals: number };
}> {
  const t0 = h.now();
  let loaded: number | null = null;
  let at: number | null = null;
  let wake = { presented: 0, arrivals: 0 };
  for (;;) {
    if (at === null) {
      const c = await h.loaded();
      if (c !== null) loaded = c;
      if ((loaded ?? 0) >= 1) at = h.now();
    }
    wake = await h.woken();
    if (at !== null && wake.presented >= 1 && wake.arrivals >= 1) break;
    if (at !== null ? h.now() - at >= windowMs : h.now() - t0 >= bound) break;
    await h.sleep(200);
  }
  return { loaded, wake };
}

/** SIM-IDLE before its window (G2): the `/motion` page unproven — STAGING NOT MET (the proof read nothing of it); proven,
 * a LIVE-PROVEN red over it is the row's PROBLEM before any `/still` staging; the `/still` page unproven — STAGING NOT
 * MET. Null: the window may be judged. */
export function idleBefore(
  proof: LiveProof | null,
  motion: Stimulus,
  still: Stimulus,
): { readonly problems: string[]; readonly staging: string | null } | null {
  const unmoved = stimulusStaging([motion]);
  if (unmoved !== null) return { problems: [], staging: unmoved };
  const unstill = stimulusStaging([still]);
  if (unstill === null) return null;
  const red = judgeLiveProven("SIM-IDLE", proof);
  return red.length > 0 ? { problems: red, staging: null } : { problems: [], staging: unstill };
}

/** SIM-IDLE judged over its PROVEN pages (T2): the `/motion` page that brings φP live and the static `/still` page are the
 * window's stimulus — either unproven, the row is STAGING NOT MET (run 1101: the desk "awake" over a page that never left
 * the moving one); the wake's `/motion` page unproven, its motion leg is not judged — the window's own reds stand, else
 * STAGING NOT MET. */
export function idleVerdict(
  s: IdleSeen,
  pages: { readonly motion: Stimulus; readonly still: Stimulus; readonly wake: Stimulus },
): { readonly problems: string[]; readonly staging: string | null } {
  const before = idleBefore(s.proof, pages.motion, pages.still);
  if (before !== null) return before;
  const wake = stimulusStaging([pages.wake]);
  if (wake === null) return { problems: judgeIdle(s), staging: null };
  const window = idleWindow(s);
  return window.length > 0
    ? { problems: window, staging: null }
    : { problems: [], staging: `the wake's ${wake.replace(/^the /u, "")}` };
}

/** SIM-IDLE's window by reason (T6): the wakes that grew between its two ends (`rest().wakes` at r0 and r1 — RUNNING
 * totals since the desk was made, which run 1101 printed as the window's), a reason new at r1 counted from 0. */
export function wakesIn(
  r0: Readonly<Record<string, number>>,
  r1: Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [reason, n] of Object.entries(r1)) {
    const grew = n - (r0[reason] ?? 0);
    if (grew > 0) out[reason] = grew;
  }
  return out;
}

/** SIM-RELOAD: the same main runtime re-bound — no inner, no session, no device verb. */
export interface ReloadSeen {
  readonly before: { readonly runtimes: number; readonly census: PhoneCensus | null };
  readonly after: { readonly runtimes: number; readonly census: PhoneCensus | null };
  readonly origins: readonly [number, number];
  readonly proof: LiveProof | null;
}

export function judgeReload(
  s: ReloadSeen,
  /** false: the page after the reload went unproven — its LIVE-PROVEN leg is not judged (G4) */
  o: { readonly live?: boolean } = {},
): string[] {
  const out: string[] = [];
  if (s.origins[0] === s.origins[1])
    out.push("SIM-RELOAD: performance.timeOrigin is unchanged — no reload happened");
  const a = s.before.census;
  const b = s.after.census;
  if (a === null || b === null) out.push("SIM-RELOAD: main gave no simulator census");
  else {
    if (s.after.runtimes !== s.before.runtimes)
      out.push(`SIM-RELOAD: main's runtimes ${s.before.runtimes} → ${s.after.runtimes}`);
    if (b.sessions !== a.sessions) out.push(`SIM-RELOAD: sessions ${a.sessions} → ${b.sessions}`);
    if (b.sessionsMade !== a.sessionsMade)
      out.push(
        `SIM-RELOAD: a session was MADE (${a.sessionsMade} → ${b.sessionsMade}) — a new inner (R7)`,
      );
    if ((b.helper?.activeSessions ?? -1) !== (a.helper?.activeSessions ?? -1))
      out.push("SIM-RELOAD: the helper's SCK sessions moved — a second session");
    for (const call of ["boot", "create", "show"])
      if (count(b.simctl, call) !== count(a.simctl, call))
        out.push(`SIM-RELOAD: main ran ${call} again`);
  }
  if (o.live !== false) out.push(...judgeLiveProven("SIM-RELOAD", s.proof));
  return out;
}

/** A row staged on Simulator.app NOT running (SHOW-FRESH's fresh launch, OFF→BOOT's quit-app, SIM-GONE's Show): the
 * quit's word must be `quit` or `not-running` — any other (the app outlived SIGTERM, a refusal) leaves it maybe running,
 * and the row's press would be SIM-SHOW-RUNNING's case: STAGING NOT MET, said (R7). */
export function quitStaging(quit: string): string | null {
  return quit === "quit" || quit === "not-running"
    ? null
    : `quit-app read ${quit}: Simulator.app may be running`;
}

/** SIM-STOPPED before its quit (the grade's R-1): φP LIVE-PROVEN first — §4's stimulus, the quit MID-STREAM — and a red
 * proof is RED here, never STAGING NOT MET, before any quit is spent (the cap's `alive` is its seat, not frames); then
 * the cap's staging: the phone alive in the slot, the pane rested. Null: quit. */
export function stoppedBeforeQuit(s: {
  readonly proof0: LiveProof | null;
  readonly paneRested: boolean;
  readonly phoneAlive: boolean;
}): { readonly problems: string[]; readonly staging: string | null } | null {
  const unproven = judgeLiveProven("SIM-STOPPED (before the quit)", s.proof0);
  if (unproven.length > 0) return { problems: unproven, staging: null };
  if (!s.paneRested || !s.phoneAlive)
    return {
      problems: [],
      staging: `under the cap the phone alive ${s.phoneAlive}, the pane rested ${s.paneRested}`,
    };
  return null;
}

/** SIM-STOPPED (P8 amended): φP LIVE-PROVEN before the quit and the cap's give-back — the quit, the pane's wake — judged
 * in every branch; the word `stopped` expected, with Try again's leg judged; any other word (`off` with P Shutdown: the
 * quit shut P down) is RECORDED as a finding, never green — its stopped face unwitnessed. A red proof or give-back stays
 * red over the word's record. */
export interface StoppedSeen {
  /** φP's LIVE-PROVEN before the quit (R-1): a quit of an unproven stream witnesses nothing "mid-stream" */
  readonly proof0: LiveProof | null;
  readonly quit: string;
  /** the quit's word SETTLED (`stoppedWord`, T4); null: none within the word's bound */
  readonly word: string | null;
  /** the settle's last two reads, and the word the re-read in hand found in place of `stopped` (null: none) */
  readonly reads: readonly [string | null, string | null];
  readonly moved: string | null;
  readonly stateP: string;
  readonly wakes: readonly [number, number];
  readonly paneAlive: boolean;
  readonly retry: LiveProof | null;
  /** the desk screenshot stored (§4: "A desk screenshot, stored"; §2: a row that needs the shot dir FAILS without it) */
  readonly shot: boolean;
}
export function judgeStopped(s: StoppedSeen): {
  readonly problems: string[];
  readonly recorded: boolean;
  readonly staging: string | null;
} {
  const out = judgeLiveProven("SIM-STOPPED (before the quit)", s.proof0);
  if (!s.shot) out.push("SIM-STOPPED: no VF_SMOKE_SHOT_DIR — the desk screenshot was not stored");
  if (s.quit !== "quit") out.push(`SIM-STOPPED: the quit read ${s.quit}`);
  if (s.wakes[1] < s.wakes[0] + 1 || !s.paneAlive)
    out.push(
      `SIM-STOPPED: the pane did not wake into the slot given back (wakes ${s.wakes[0]} → ${s.wakes[1]})`,
    );
  if (s.word === "stopped") {
    out.push(...judgeLiveProven("SIM-STOPPED (Try again)", s.retry));
    return { problems: out, recorded: false, staging: null };
  }
  // `off` steadily over P steadily Booted (G11): P8 = A defines off ⇔ not Booted — the product's red, not a staging
  if (s.word === "off" && s.stateP === "Booted") {
    out.push("SIM-STOPPED: the face says off over a booted device (P8 = A: off ⇔ not Booted)");
    return { problems: out, recorded: false, staging: null };
  }
  // no word settled (T4): the quit's aftermath unread — STAGING NOT MET, never a finding against the product
  if (s.word === null) {
    const moved = s.moved === null ? "" : `; in hand \`stopped\` read ${s.moved} before the press`;
    const unsettled = `the quit's word never settled within ${PHONE_BOUNDS.word} ms (its last two reads ${JSON.stringify(s.reads)}, device ${s.stateP}${moved})`;
    return out.length > 0
      ? { problems: out, recorded: false, staging: null }
      : { problems: [], recorded: false, staging: unsettled };
  }
  const finding = `the quit reads ${s.word ?? "nothing"} (device ${s.stateP}) — the stopped face unwitnessed`;
  return out.length > 0
    ? { problems: out, recorded: false, staging: null }
    : { problems: [], recorded: true, staging: finding };
}

/** SIM-STOPPED's word against P (P8 = A): `stopped` — the window gone, the device still Booted; `off` — the quit shut it
 * down. Another word has no device state it must match. */
export const wordAgrees = (word: string, stateP: string): boolean =>
  word === "stopped" ? stateP === "Booted" : word === "off" ? stateP !== "Booted" : true;

/** What SIM-STOPPED's word asks of the window (the row's hands; a unit's fakes). */
export interface StoppedHands {
  /** the face's word (`simulator.is`), read afresh */
  readonly word: () => Promise<string | null>;
  /** P's state, the door's */
  readonly state: () => Promise<string>;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  /** the quit's aftermath the row reads once the word settled, before any press: the pane's wake, the desk shot */
  readonly aftermath: () => Promise<void>;
  /** Try again's leg: φP picked up and its word RE-READ right before the press — `stopped`: pressed and proven; any other:
   * nothing pressed (put down), that word said */
  readonly retry: () => Promise<{ readonly proof: LiveProof } | { readonly reread: string | null }>;
}

/** SIM-STOPPED's word SETTLED (T4; run 1101 took the first `stopped`, then pressed Try again 2 s on at a face that said
 * `off`, and the press gate STOPPED the run): two reads 1 s apart agree, and agree with P's state (`wordAgrees`), within
 * `bound`. Settled `stopped`: the aftermath read, then Try again — its word re-read in hand first; a re-read that is not
 * `stopped` presses nothing, and the word is settled AGAIN (a `stopped` once more will not hold: null). Settled `off`
 * (or another word): never pressed — judgeStopped RECORDS it. `off`, `off` over P Booted to the bound (two settles or
 * more): `off` with P Booted — judgeStopped's PROBLEM (G11). None settled: null — STAGING NOT MET. */
export async function stoppedWord(
  h: StoppedHands,
  bound: number = PHONE_BOUNDS.word,
): Promise<{
  readonly word: string | null;
  readonly reads: readonly [string | null, string | null];
  readonly stateP: string;
  readonly retry: LiveProof | null;
  readonly moved: string | null;
}> {
  const settle = async (): Promise<{
    word: string | null;
    reads: readonly [string | null, string | null];
    stateP: string;
  }> => {
    const end = h.now() + bound;
    let reads: readonly [string | null, string | null] = [null, null];
    let stateP = "unread";
    /** consecutive reads of `off`, `off` over P Booted (G11) */
    let offBooted = 0;
    while (h.now() < end) {
      const a = await h.word();
      await h.sleep(1_000);
      const b = await h.word();
      stateP = await h.state();
      reads = [a, b];
      if (a !== null && a === b && wordAgrees(a, stateP)) return { word: a, reads, stateP };
      offBooted = a === "off" && b === "off" && stateP === "Booted" ? offBooted + 1 : 0;
      await h.sleep(200);
    }
    // `off` held over a device held Booted to the bound: the face's word against P — judgeStopped's PROBLEM (G11)
    if (offBooted >= 2) return { word: "off", reads, stateP };
    return { word: null, reads, stateP };
  };
  const first = await settle();
  await h.aftermath();
  if (first.word !== "stopped") return { ...first, retry: null, moved: null };
  const pressed = await h.retry();
  if ("proof" in pressed) return { ...first, retry: pressed.proof, moved: null };
  const again = await settle();
  return {
    ...again,
    word: again.word === "stopped" ? null : again.word,
    retry: null,
    moved: pressed.reread,
  };
}

/** SIM-ATTACH: Attach binds the phone ON THIS DESKTOP, never on the board, and ⌘Z does not unbind it; a Finish taken
 * from its list sets it and ONE ⌘Z reverts it (track OM, OM-2, 2026-11-25: Simulator settings… picks the phone up and
 * its sheet rises on its glass; Finish is a choice). 2026-11-30: the row held "ONE undo step binds; ONE undoes". A
 * phone's binding stays on the desktop it lives on now, in that desktop's store, and so is no undo step (the simulator's
 * setup says so): the row holds that instead. What that ⌘Z takes back in its place, if anything, is not judged. */
export interface AttachSeen {
  /** The binding as this desktop reads it after Attach, and (`undone`) after one ⌘Z: both the one attached. */
  readonly bound: { readonly deviceType: string; readonly runtime: string } | null;
  readonly undone: { readonly deviceType: string; readonly runtime: string } | null;
  /** The binding the BOARD holds after Attach: none (its kind's empty default). */
  readonly board: { readonly deviceType: string; readonly runtime: string } | null;
  readonly finish: {
    readonly before: unknown;
    readonly after: unknown;
    readonly undone: unknown;
    /** The finish whose row was taken from the list (none: the row's id was not read). */
    readonly taken?: string;
  };
  readonly want: { readonly deviceType: string; readonly runtime: string };
}

export function judgeAttach(s: AttachSeen): string[] {
  const out: string[] = [];
  if (s.bound?.deviceType !== s.want.deviceType || s.bound.runtime !== s.want.runtime)
    out.push(`SIM-ATTACH: Attach bound ${JSON.stringify(s.bound)}, not ${JSON.stringify(s.want)}`);
  if (s.board !== null)
    out.push(
      `SIM-ATTACH: the board holds the binding ${JSON.stringify(s.board)} — it stays on this desktop, never in the document`,
    );
  if (s.undone?.deviceType !== s.want.deviceType || s.undone.runtime !== s.want.runtime)
    out.push(
      `SIM-ATTACH: one ⌘Z left the binding ${JSON.stringify(s.undone)}, not the one attached — a binding is no undo step`,
    );
  if (s.finish.after === s.finish.before)
    out.push("SIM-ATTACH: Finish did not move the phone's finish");
  else if (s.finish.taken !== undefined && s.finish.after !== s.finish.taken)
    out.push(
      `SIM-ATTACH: Finish took ${JSON.stringify(s.finish.taken)}, and the phone wears ${JSON.stringify(s.finish.after)}`,
    );
  if (s.finish.undone !== s.finish.before)
    out.push("SIM-ATTACH: one ⌘Z did not take the finish back");
  return out;
}

/** SIM-GONE: the face closes at once; main's runtime and session end after the grace; the device stays booted. */
export interface GoneSeen {
  readonly proof: LiveProof | null;
  readonly closedMs: number | null;
  readonly before: {
    readonly runtimes: number;
    readonly sessions: number;
    readonly active: number;
  };
  readonly after: { readonly runtimes: number; readonly sessions: number; readonly active: number };
  readonly state: string | null;
}

export function judgeGone(s: GoneSeen): string[] {
  const out = judgeLiveProven("SIM-GONE (before)", s.proof);
  if (s.closedMs === null || s.closedMs > 1_000)
    out.push(`SIM-GONE: the face did not close at once (${s.closedMs ?? "never"} ms)`);
  for (const k of ["runtimes", "sessions", "active"] as const)
    if (s.after[k] !== s.before[k] - 1)
      out.push(
        `SIM-GONE: main's ${k} ${s.before[k]} → ${s.after[k]} after the grace, not one fewer`,
      );
  if (s.state !== "Booted")
    out.push(`SIM-GONE: the device reads ${s.state ?? "nothing"} — a device is the person's`);
  return out;
}

/** SIM-NO-UDID: no UUID shape in any `PHONE_WORDS` line; in L2 VOID unless a bound own row was in them. */
export function judgeNoUdid(s: {
  readonly mode: PhoneMode;
  readonly lines: readonly string[];
  readonly ownRow: boolean;
}): { readonly problems: string[]; readonly void: string | null; readonly hits: number } {
  const hits = s.lines.reduce((n, line) => n + uuidHits(line), 0);
  const problems =
    hits === 0 ? [] : [`SIM-NO-UDID: ${hits} UUID-shaped string(s) in what the renderer saw`];
  if (s.mode === "devices" && !s.ownRow)
    return { problems, void: "no PHONE_WORDS line held a bound own device's row", hits };
  return { problems, void: null, hits };
}

// ─── a row's verdict ──────────────────────────────────────────────────────────────────────────────────────────────────

export type RowMark = "green" | "red" | "VOID" | "STAGING NOT MET" | "RECORDED";

/** One row as the rows print it (`SMOKE_PHONE_ROW`). */
export interface PhoneRowResult {
  readonly name: string;
  readonly klass: RowClass;
  readonly mark: RowMark;
  readonly problems: readonly string[];
  readonly why: string | null;
}

/** A row's mark: STAGING NOT MET and VOID say why (never green); RECORDED a row the brief records whatever it read — its
 * problems or an unmet staging are findings (SIM-SHOW-RUNNING: "Simulator.app showed every booted device" is one). A VOID
 * wins over RECORDED: a voided row's reads are not judged, so none prints as if it stood (SIM-RATE's numbers are VOID
 * unless its shots differ, §4; R8). */
export function rowMark(
  problems: readonly string[],
  o: {
    readonly void?: string | null;
    readonly staging?: string | null;
    readonly recorded?: boolean;
  },
): { readonly mark: RowMark; readonly why: string | null } {
  const staging = o.staging ?? null;
  const voided = o.void ?? null;
  const recorded = o.recorded === true;
  if (recorded && voided === null)
    return { mark: "RECORDED", why: staging ?? (problems.length === 0 ? null : "a finding") };
  if (!recorded && staging !== null) return { mark: "STAGING NOT MET", why: staging };
  if (voided !== null) return { mark: "VOID", why: voided };
  return { mark: problems.length === 0 ? "green" : "red", why: null };
}

/** A row's void: its body's own, else the door END's — an HID void, or a stop answered at END (RM4.5's own input, a
 * run stopped mid-row), so a row the door closed on a stop never reads green (R9). */
export function endVoid(bodyVoid: string | null | undefined, end: DoorRow): string | null {
  if (bodyVoid !== undefined && bodyVoid !== null) return bodyVoid;
  if (end.void !== null) return `HID: ${end.void}`;
  return end.stop === null ? null : `STOPPED at END: ${end.stop}`;
}

/** What the rows hand smoke:canvas as problems: a MUST row red, VOID or not staged — but SIM-P1's VOID on an Xcode-selected
 * host, and the RECORDED rows' findings; NICE and OBSERVATION rows are printed, never problems. */
export function phoneProblems(rows: readonly PhoneRowResult[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    if (r.klass !== "MUST" || r.mark === "green" || r.mark === "RECORDED") continue;
    if (r.name === "SIM-P1" && r.mark === "VOID" && r.why === "not a CLT-selected host") continue;
    if (r.mark === "red") out.push(...r.problems);
    else out.push(`${r.name}: ${r.mark} — ${r.why ?? "unsaid"}`);
  }
  return out;
}

// ─── the host door ────────────────────────────────────────────────────────────────────────────────────────────────────

/** A door answer: `/act`'s `{n, state, why?}`; `/row`'s go, a VOID end, or a stop. */
export interface DoorAct {
  readonly state: string;
  readonly why: string | null;
}
export interface DoorRow {
  readonly go: boolean;
  readonly void: string | null;
  readonly stop: string | null;
}

export interface PhoneDoor {
  act(verb: string, device?: number, extra?: { url?: string; file?: string }): Promise<DoorAct>;
  row(
    name: string,
    phase: "begin" | "end" | "press" | "input",
    press?: { act: string; device: string },
  ): Promise<DoorRow>;
  /** `/loaded` or `/input`'s count for a nonce; null: unread */
  count(path: "/loaded" | "/input", nonce: string): Promise<number | null>;
  /** a page of the door's for `openurl` (the door adds its token) */
  page(path: "/motion" | "/still", nonce: string): string;
}

/** The stage's door, its token in a header — never printed. */
export function phoneDoor(env: PhoneEnv, fetcher: typeof fetch = fetch): PhoneDoor {
  const ask = async (
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    timeoutMs = 60_000,
  ): Promise<{ status: number; body: Record<string, unknown> }> => {
    try {
      const r = await fetcher(`${env.host}${path}`, {
        method,
        headers: { "x-phone-token": env.token, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const parsed: unknown = await r.json().catch(() => ({}));
      return {
        status: r.status,
        body:
          typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {},
      };
    } catch (error) {
      return {
        status: 0,
        body: { why: `the door did not answer (${error instanceof Error ? error.name : "error"})` },
      };
    }
  };
  const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
  return {
    act: async (verb, device, extra) => {
      const r = await ask(
        "POST",
        "/act",
        { verb, ...(device === undefined ? {} : { device }), ...extra },
        verb === "boot" ? 150_000 : 60_000,
      );
      return {
        state: text(r.body["state"]) ?? (r.status === 0 ? "unanswered" : "failed"),
        why: text(r.body["why"]),
      };
    },
    row: async (name, phase, press) => {
      const r = await ask("POST", "/row", { name, phase, ...press });
      if (r.body["stop"] === true || r.status !== 200)
        return {
          go: false,
          void: null,
          stop: text(r.body["why"]) ?? `the door answered ${r.status}`,
        };
      return { go: r.body["go"] === true, void: text(r.body["void"]), stop: null };
    },
    count: async (path, nonce) => {
      const r = await ask("GET", `${path}?n=${nonce}`);
      return typeof r.body["state"] === "number" ? r.body["state"] : null;
    },
    page: (path, nonce) => `${env.host}${path}?n=${nonce}`,
  };
}

// ─── the rows ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What the rows need of main beyond the window: the stage's env, the smoke's fixture (a playing pane for the cap), main's
 * custody, the opener's record (D3), a reload, the plugin's row, the focus told, a PNG's pixels and the app's memory. */
export interface PhoneRowsDriver extends PaneRowsDriver {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly fixture: LiveFixture;
  readonly custody: () => PhoneCustody | null;
  readonly shellOpens: ShellOpens | undefined;
  /** The window's renderer replaced, resolved once the desk says DESK_READY again. */
  readonly reload: () => Promise<boolean>;
  /** fieldd's `plugins.get {id}` */
  readonly plugin: (id: string) => Promise<unknown>;
  /** The shell's page told it is focused (CDP's `Emulation.setFocusEmulationEnabled`): `open -a` takes the app's focus. */
  readonly focused: () => Promise<void>;
  /** A PNG's pixels as RGBA, or null: unreadable. */
  readonly pngPixels: (
    file: string,
  ) => { readonly width: number; readonly height: number; readonly rgba: Uint8Array } | null;
  /** The app's processes: working sets summed (MB), CPU summed (%), how many. */
  readonly metrics: () => { readonly mb: number; readonly cpu: number; readonly processes: number };
  /** The door's fetch (a test's). */
  readonly fetch?: typeof fetch;
}

/** A device's state re-staged through the door: Booted or Shutdown, or the row cannot be staged (its words). `state` is
 * read once; else `boot`/`shutdown` asked — and a boot answering `Booting` (the stage holds `Booted` until iOS is READY,
 * whoever booted it: T1) is POLLED by `state` until Booted, within `bound` from the first read (R2-B). */
export async function ensureDevice(
  act: (verb: string, n: number) => Promise<DoorAct>,
  n: number,
  want: "Booted" | "Shutdown",
  clock: { readonly now: () => number; readonly sleep: (ms: number) => Promise<void> } = {
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  },
  bound: number = PHONE_BOUNDS.ready,
): Promise<string | null> {
  const t0 = clock.now();
  const now = await act("state", n);
  if (now.state === want) return null;
  let r = await act(want === "Booted" ? "boot" : "shutdown", n);
  while (want === "Booted" && r.state === "Booting" && clock.now() - t0 < bound) {
    await clock.sleep(1_000);
    r = await act("state", n);
  }
  return r.state === want ? null : `device ${n} reads ${r.state}, not ${want}`;
}

/** The rows stop: the door said stop, or the press gate refused. */
class PhoneStop extends Error {}
/** A row's stimulus not met where a helper stages it (T2: `bringLive`'s device or page) — the row's STAGING NOT MET, its
 * message the why; never a red against the product. */
class Unstaged extends Error {}
/** The door's `act` as the rows ask it: a stop answer is the run's STOP, thrown — never a state a poll waits past, nor
 * a read turned red (R14). Every act the rows ask goes through it. */
export function actOrStop(door: Pick<PhoneDoor, "act">): PhoneDoor["act"] {
  return async (verb, device, extra) => {
    const r = await door.act(verb, device, extra);
    if (r.state === "stop") throw new PhoneStop(r.why ?? "the door stopped the run");
    return r;
  };
}

/** What the press in hand asks of the window (the rows' hands; a unit's fakes). */
export interface PressHands {
  /** the face's simulator facts, read afresh each call */
  readonly sim: () => Promise<PhoneSimRow | null>;
  readonly frame: () => Promise<PhoneFrame | null>;
  /** the desk's place in the window */
  readonly offset: () => Promise<{ readonly left: number; readonly top: number }>;
  /** the window's cursor at a point, the pointer moved there */
  readonly cursorAt: (at: { x: number; y: number }) => Promise<string | null>;
  /** the door's half of the gate: its `/row press` */
  readonly door: (act: string, device: string) => Promise<DoorRow>;
  readonly press: (at: { x: number; y: number }) => Promise<void>;
}

/** The act pressed IN HAND: our press gate; the capsule found by the cursor; our gate AGAIN on a face read after the
 * scan — its probes take seconds, and the capsule found is whatever act stands NOW, so the act pressed and told the
 * door is the act judged (R-3); THEN the door's gate — the fence and the Simulator.app proof as of the press, never a
 * scan's seconds stale, and no press recorded when no capsule is found (R11) — and the press at once. */
export async function pressInHand(
  row: string,
  o: {
    readonly n: number;
    readonly act: PressAct;
    readonly type: string;
    readonly runId: string | null;
  },
  hands: PressHands,
): Promise<void> {
  const gate = async (when: string): Promise<PhoneSimRow | null> => {
    const s = await hands.sim();
    const why = judgePress({
      act: o.act,
      offered: s?.act ?? null,
      name: s?.name ?? null,
      deviceType: s?.deviceType ?? null,
      n: o.n,
      type: o.type,
      runId: o.runId,
    });
    if (why !== null) throw new PhoneStop(`${row}: the press gate${when}: ${why}`);
    return s;
  };
  await gate("");
  const frame = await hands.frame();
  if (frame === null) throw new Error(`${row}: the phone is not in hand for its act`);
  const off = await hands.offset();
  let capsule: { x: number; y: number } | null = null;
  for (const p of actScan(frame)) {
    const at = { x: off.left + p.x, y: off.top + p.y };
    if ((await hands.cursorAt(at)) === "pointer") {
      capsule = at;
      break;
    }
  }
  if (capsule === null)
    throw new Error(`${row}: no point of the held phone is the act's capsule (no pointer cursor)`);
  const s = await gate(" after the scan");
  const door = await hands.door(o.act, s?.name ?? "");
  if (door.stop !== null) throw new PhoneStop(`${row}: the door's press gate: ${door.stop}`);
  await hands.press(capsule);
}

/** A face read `no-permission` (TCC): the rule below runs, then the rows stop. */
class NoPermission extends Error {
  readonly key: string;
  constructor(key: string) {
    super("no-permission");
    this.key = key;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface RowBody {
  readonly problems: readonly string[];
  readonly seen?: unknown;
  readonly void?: string | null;
  readonly staging?: string | null;
  readonly recorded?: boolean;
}

/** The phone's rows for the stage's mode (above). Returns the problems, each in words. */
export async function phoneRows(d: PhoneRowsDriver): Promise<string[]> {
  const { win, say } = d;
  const parsed = phoneEnv(d.env);
  if (typeof parsed === "string") {
    say("PHONE_ROWS_BEGIN mode=unstaged");
    say("PHONE_ROWS_END n=0");
    return [`PT-S3 PHONE: ${parsed}`];
  }
  const env = parsed;
  const door = phoneDoor(env, d.fetch ?? fetch);
  const doorAct = actOrStop(door);
  const h: PaneHands = paneHands(d);
  const { js, until, move, press, key: keyPress, undoKey, deskAt } = h;
  const T = JSON.stringify(PHONE.type);
  const results: PhoneRowResult[] = [];
  /** The rows run, against the mode's table (R-6); `ranOut`: the mode's rows returned (not thrown) */
  const ledger = rowLedger(env.mode);
  let ranOut = false;
  const words: string[] = [];
  let ownRow = false;
  let served = 0;
  let stopped: string | null = null;
  let nonceK = 0;
  const nonce = (): string => bandNonce(nonceK++);
  const laid = new Set<string>();
  const typeOf = (n: number): string => env.devices.get(n) ?? "";
  /** The row open at the door (its `/row` begun and not ended), and whether the run's first input was said. */
  let openRow: string | null = null;
  let inputSaid = false;
  /** Said to the door ONCE, right before the run's first `sendInputEvent` (a drag, a press, a key): RM4.5 reads an HID
   * reset at THAT row's END as the run's own input, never a hand — in L2 it is SIM-STAGED's lay, not a press-gate row. */
  const ownInput = async (): Promise<void> => {
    if (inputSaid || openRow === null) return;
    inputSaid = true;
    const r = await door.row(openRow, "input");
    if (r.stop !== null) throw new PhoneStop(`${openRow}: ${r.stop}`);
  };
  say(`PHONE_ROWS_BEGIN mode=${env.mode}`);

  // ── the reads ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const census = (): PhoneCensus | null => d.custody()?.simulator ?? null;
  const calls = (): Counts | null => census()?.simctl ?? null;
  const frames = (): number => census()?.helper?.framesReceived ?? 0;
  const objectsOf = (
    type: string,
  ): Promise<
    {
      entity: number;
      key: string | null;
      props: Record<string, unknown>;
      board: Record<string, unknown>;
      rect: { x: number; y: number; w: number; h: number };
    }[]
  > => js(`globalThis.__vfDesk.objects(${JSON.stringify(type)})`);
  const entityOf = async (k: string): Promise<number | null> =>
    (await objectsOf(PHONE.type)).find((r) => r.key === k)?.entity ??
    (await objectsOf(PANE.type)).find((r) => r.key === k)?.entity ??
    null;
  let permissionMet = false;
  const faceOf = async (k: string): Promise<PhoneFace | null> => {
    const f = await js<PhoneFace | null>(
      `(() => { const project = ${PHONE_ROW_PROJECT}; return project((globalThis.__vfDesk.live()?.faces ?? []).find((x) => x.key === ${JSON.stringify(k)})); })()`,
    );
    if (f?.simulator?.is === "no-permission" && !permissionMet) throw new NoPermission(k);
    return f;
  };
  /** The face's words as its kind lays them: `extra.simulator` off the kind's screen (`{is, device, act}`), the lines its
   * words last took (none: no words drawn), and a still in its words (R14: never). */
  const screenOf = async (
    k: string,
  ): Promise<{
    is: string | null;
    device: string | null;
    act: string | boolean | null;
    lines: number | null;
    still: boolean;
  } | null> => {
    const e = await entityOf(k);
    if (e === null) return null;
    return js(
      `(() => { const project = ${PHONE_SCREEN_PROJECT}; const local = globalThis.__vfDesk.local(${T}); return project(local?.screen?.(${e}), local?.lines?.(${e})); })()`,
    );
  };
  const stats = (): Promise<{
    acts: number;
    stillsTaken: number;
    wakes: number;
    rests: number;
    cap: number;
    alive: number;
    presented: number;
  } | null> => js("globalThis.__vfDesk.live()?.stats ?? null");
  const settledCamera = async (): Promise<void> => {
    let last = "";
    for (let i = 0; i < 40; i += 1) {
      const c = JSON.stringify(await js("globalThis.__vfDesk.camera()"));
      if (c === last) return;
      last = c;
      await sleep(100);
    }
  };
  /** The view framed on these objects (the head's Zoom to fit), settled. */
  const view = async (keys: readonly string[]): Promise<void> => {
    const ids: string[] = [];
    for (const k of keys) {
      const e = await entityOf(k);
      if (e !== null) ids.push(String(e));
    }
    await js(`globalThis.__vfFieldSmoke.frame(${JSON.stringify(ids)})`);
    await settledCamera();
    await sleep(500);
  };
  /** The view panned far off every object (PT-5b's): what was seen is unseen. */
  const away = async (): Promise<void> => {
    const c = await js<{ x: number; y: number }>("globalThis.__vfDesk.camera()");
    await js(`globalThis.__vfFieldSmoke.panTo(${c.x + 30_000}, ${c.y})`);
    await settledCamera();
    await sleep(500);
  };
  /** Where an object stands at rest on screen (desk CSS px), from its rect and the camera. */
  const placeOf = async (k: string): Promise<PhoneFrame | null> => {
    const e = await entityOf(k);
    if (e === null) return null;
    return js(`(() => {
      const d = globalThis.__vfDesk; const c = d.camera();
      const o = [...d.objects(${T}), ...d.objects(${JSON.stringify(PANE.type)})].find((r) => r.entity === ${e});
      return o === undefined ? null : { cx: (o.rect.x + o.rect.w / 2 - c.x) * c.zoom, cy: (o.rect.y + o.rect.h / 2 - c.y) * c.zoom,
        hx: (o.rect.w / 2) * c.zoom, hy: (o.rect.h / 2) * c.zoom };
    })()`);
  };
  const heldFrame = (): Promise<PhoneFrame | null> =>
    js("globalThis.__vfDesk.held()?.frame ?? null");
  const glassOf = async (
    k: string,
    inHand: boolean,
    band: readonly [number, number, number] | null,
  ): Promise<Measure | null> => {
    const f = inHand ? await heldFrame() : await placeOf(k);
    return f === null ? null : js<Measure | null>(GLASS(glassRect(f, inHand), band));
  };
  const faceRead = async (
    k: string,
    inHand: boolean,
  ): Promise<{ colors: number; lumaRange: number; lumaMean: number } | null> => {
    const f = inHand ? await heldFrame() : await placeOf(k);
    return f === null ? null : js(FACE(glassRect(f, inHand)));
  };

  // ── the hands ─────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Where the rows lay their phones: right of every object on the board (world units), each `slot` 3000 apart. */
  let base: { x: number; y: number } | null = null;
  const groundAt = async (): Promise<{ x: number; y: number }> => {
    if (base === null)
      base = await js<{ x: number; y: number }>(`(() => {
        const d = globalThis.__vfDesk; let right = -Infinity, top = Infinity, foot = -Infinity;
        for (const type of Object.keys(d.census())) for (const o of d.objects(type)) {
          right = Math.max(right, o.rect.x + o.rect.w); top = Math.min(top, o.rect.y); foot = Math.max(foot, o.rect.y + o.rect.h);
        }
        const c = d.camera();
        return Number.isFinite(right) ? { x: right + 1200, y: (top + foot) / 2 } : { x: c.x + 600, y: c.y + 300 };
      })()`);
    return base;
  };
  const waitKey = async (label: string, e: number): Promise<string> => {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const k = [...(await objectsOf(PHONE.type)), ...(await objectsOf(PANE.type))].find(
        (r) => r.entity === e,
      )?.key;
      if (k !== undefined && k !== null) return k;
      await sleep(100);
    }
    throw new Error(`the door gives ${label} no durable key`);
  };
  /** A phone laid by the field's smoke door at slot `i`, bound to `type` (or only of its model) in ONE `writeProps`. */
  const placePhone = async (
    label: string,
    slot: number,
    type: string,
    bound = true,
  ): Promise<string> => {
    const at = await groundAt();
    const e = Number(
      await js<string>(
        `globalThis.__vfFieldSmoke.spawnWidget(${T}, { x: ${at.x + slot * 3_000}, y: ${at.y}, w: ${PHONE.size.w}, h: ${PHONE.size.h} })`,
      ),
    );
    const k = await waitKey(label, e);
    laid.add(k);
    const patch = bound
      ? { model: type, binding: { deviceType: type, runtime: env.runtime } }
      : { model: type };
    if (!(await js<boolean>(`globalThis.__vfDesk.writeProps(${e}, ${JSON.stringify(patch)})`)))
      throw new Error(`the door refused ${label}'s props`);
    return k;
  };
  /** A browser pane on the smoke's fixture, playing, beside slot `i`'s phone (the cap's other page): one view frames both. */
  const placePane = async (slot: number, url = d.fixture.url, gap = 600): Promise<string> => {
    const at = await groundAt();
    if (url === d.fixture.url) d.fixture.setPlaying(true);
    const e = Number(
      await js<string>(
        `globalThis.__vfFieldSmoke.spawnWidget(${JSON.stringify(PANE.type)}, { x: ${at.x + slot * 3_000 + PHONE.size.w + gap}, y: ${at.y}, w: 698.16, h: 461.94, props: { url: ${JSON.stringify(url)} } })`,
      ),
    );
    const k = await waitKey("the fixture's pane", e);
    laid.add(k);
    return k;
  };
  const remove = async (k: string): Promise<void> => {
    const e = await entityOf(k);
    if (e !== null)
      await js(`globalThis.__vfFieldSmoke.removeWidget(${JSON.stringify(String(e))})`);
    laid.delete(k);
    await sleep(300);
  };
  /** Picked up: pressed at its centre at rest (selected), then ⏎; held once `held()` names it, settled. Never over a phone
   * already in hand: the select press would land on the held one, and a release over its capsule runs its act with no
   * press gate and no fence (R6). */
  const pickUp = async (k: string): Promise<PhoneFrame> => {
    if (await js<boolean>("globalThis.__vfDesk.held() !== null"))
      throw new Error("a phone is already in hand: the select press would land on it, ungated");
    const e = await entityOf(k);
    const at = await placeOf(k);
    if (e === null || at === null) throw new Error("the phone left the board");
    const off = await deskAt();
    await ownInput();
    await press({ x: off.left + at.cx, y: off.top + at.cy });
    await sleep(300);
    await keyPress("Enter");
    await until(
      "the phone in hand",
      10_000,
      `(() => { const h = globalThis.__vfDesk.held(); return h !== null && h.entity === ${e} && h.frame?.settled === true; })()`,
    );
    const f = await heldFrame();
    if (f === null) throw new Error("the phone in hand has no frame");
    return f;
  };
  const putDown = async (): Promise<boolean> => {
    if (d.env["VF_PHONE_WINDOW_BENCHMARK"] === "1")
      await js("globalThis.__vfFieldSmoke.useWidget(null)");
    else {
      await ownInput();
      await keyPress("Escape");
    }
    try {
      await until("the phone put down", 10_000, "globalThis.__vfDesk.held() === null");
      await sleep(400);
      return true;
    } catch {
      return false;
    }
  };
  /** The face's words while an act runs, every 25 ms in the page (a short `acting` is caught). */
  const watchStart = (k: string): Promise<unknown> =>
    js(`(() => {
      const w = globalThis.__vfPhoneWatch; if (w) clearInterval(w.timer);
      const seen = []; let last = "";
      const timer = setInterval(() => {
        const f = (globalThis.__vfDesk.live()?.faces ?? []).find((x) => x.key === ${JSON.stringify(k)}); const s = f?.simulator;
        const word = s == null ? "|||" : [s.is ?? "", s.acting ?? "", s.act ?? "", s.condition ?? ""].join("|");
        if (word !== last) { seen.push(word); last = word; }
      }, 25);
      globalThis.__vfPhoneWatch = { timer, seen }; return true;
    })()`);
  const watchStop = async (): Promise<Watched[]> =>
    watched(
      await js<string[]>(
        "(() => { const w = globalThis.__vfPhoneWatch; if (!w) return []; clearInterval(w.timer); delete globalThis.__vfPhoneWatch; return w.seen; })()",
      ),
    );
  /** The window's cursor at a point, the pointer moved there (honest-pane's `cursorAt`). */
  const cursorAt = async (at: { x: number; y: number }): Promise<string | null> => {
    move(at.x - 6, at.y);
    await sleep(30);
    move(at.x, at.y);
    await sleep(70);
    return js<string | null>(
      `(() => { const el = document.elementFromPoint(${Math.round(at.x)}, ${Math.round(at.y)}); return el === null ? null : getComputedStyle(el).cursor; })()`,
    );
  };
  /** The act pressed IN HAND (`pressInHand`, above), on this window's hands. */
  const pressAct = (row: string, k: string, n: number, act: PressAct): Promise<void> =>
    pressInHand(
      row,
      { n, act, type: typeOf(n), runId: env.runId },
      {
        sim: async () => (await faceOf(k))?.simulator ?? null,
        frame: heldFrame,
        offset: deskAt,
        cursorAt,
        door: (a, device) => door.row(row, "press", { act: a, device }),
        press,
      },
    );
  /** LIVE-PROVEN, read off the face and main's helper (above). */
  const liveProven = async (k: string, bound: number = PHONE_BOUNDS.live): Promise<LiveProof> => {
    const t0 = Date.now();
    const p0 = (await faceOf(k))?.presented ?? 0;
    const c0 = frames();
    let last: PhoneFace | null = null;
    let reached: number | null = null;
    const presentedSince = (f: PhoneFace | null): number =>
      f === null ? 0 : f.presented >= p0 ? f.presented - p0 : f.presented;
    while (Date.now() - t0 < bound) {
      last = await faceOf(k);
      if (
        last?.simulator?.condition === "streaming" &&
        presentedSince(last) >= 3 &&
        frames() - c0 >= 3
      ) {
        reached = Date.now() - t0;
        break;
      }
      await sleep(100);
    }
    const after: (string | null)[] = [];
    if (reached !== null)
      for (let i = 0; i < 10; i += 1) {
        await sleep(200);
        after.push((await faceOf(k))?.simulator?.condition ?? null);
      }
    return {
      bound,
      ms: reached,
      condition: last?.simulator?.condition ?? null,
      presented: presentedSince(last),
      frames: frames() - c0,
      after,
    };
  };
  /** A device's state re-staged through the door (`ensureDevice`, above). */
  const ensure = (n: number, want: "Booted" | "Shutdown"): Promise<string | null> =>
    ensureDevice(doorAct, n, want);
  const quitApp = async (): Promise<string> => (await doorAct("quit-app")).state;
  /** The door's `/loaded` count for a nonce over `base`, polled until it grows or the bound (null: never read). */
  const loadedSince = async (
    q: string,
    base: number,
    bound: number = PHONE_BOUNDS.loaded,
  ): Promise<number | null> => {
    const t0 = Date.now();
    let seen: number | null = null;
    for (;;) {
      const c = await door.count("/loaded", q);
      if (c !== null) seen = c - base;
      if ((seen ?? 0) >= 1 || Date.now() - t0 >= bound) return seen;
      await sleep(300);
    }
  };
  /** A stimulus page opened AND its load counted (T2): `stimulusStaging` says whether it stands. The count's base is read
   * before the openurl, so a nonce served before (bringLive's after a boot; the palette's nonces come round) never
   * counts. */
  const openProven = async (
    n: number,
    path: "/motion" | "/still",
    q: string,
  ): Promise<Stimulus> => {
    const base = (await door.count("/loaded", q)) ?? 0;
    const r = await doorAct("openurl", n, { url: door.page(path, q) });
    await sleep(1_500);
    return {
      page: path,
      opened: r.state,
      loaded: r.state === "opened" ? await loadedSince(q, base) : null,
    };
  };
  /** The door's screenshot of an own device, measured in main against a band. */
  const deviceShot = async (
    n: number,
    file: string,
    band: readonly [number, number, number] | null,
  ): Promise<{
    /** the door's word (`written`), or `no-shot-dir` */
    readonly state: string;
    readonly shot: (Measure & { readonly width: number; readonly height: number }) | null;
  }> => {
    if (d.shotDir === undefined) return { state: "no-shot-dir", shot: null };
    const r = await doorAct("screenshot", n, { file });
    if (r.state !== "written") return { state: r.state, shot: null };
    const png = d.pngPixels(join(d.shotDir, file));
    return {
      state: r.state,
      shot:
        png === null
          ? null
          : {
              ...measurePixels(png.rgba, png.width, png.height, band, BAND_TOL),
              width: png.width,
              height: png.height,
            },
    };
  };
  const shootDesk = async (name: string): Promise<boolean> => {
    if (d.shotDir === undefined) return false;
    mkdirSync(d.shotDir, { recursive: true });
    writeFileSync(join(d.shotDir, name), (await win.capturePage()).toPNG());
    return true;
  };
  /** A phone brought to LIVE-PROVEN however its device stands: booted, its page moving, its window shown if closed. */
  const bringLive = async (row: string, k: string, n: number, q: string): Promise<LiveProof> => {
    // its device and its page are the row's STIMULUS: either unmet, the row is STAGING NOT MET (T2), never red
    const staged = await ensure(n, "Booted");
    if (staged !== null) throw new Unstaged(staged);
    let page = await openProven(n, "/motion", q);
    const unproven = stimulusStaging([page]);
    if (unproven !== null) throw new Unstaged(unproven);
    await view([k]);
    await until(
      "the phone's face",
      PHONE_BOUNDS.face,
      `(globalThis.__vfDesk.live()?.faces ?? []).some((f) => f.key === ${JSON.stringify(k)} && f.simulator?.is != null)`,
    );
    const act = (await faceOf(k))?.simulator?.act ?? null;
    if (act === "show" || act === "boot" || act === "retry") {
      await pickUp(k);
      await pressAct(row, k, n, act);
      if (act === "boot") {
        // the LAST state within the readiness bound (G3): not ready is the stage's, a device left down the product's
        const deadline = Date.now() + PHONE_BOUNDS.ready;
        let state = (await doorAct("state", n)).state;
        while (Date.now() < deadline && state !== "Booted") {
          await sleep(1_000);
          state = (await doorAct("state", n)).state;
        }
        const left = afterFaceBoot(state);
        if (left !== null) {
          if ("staging" in left) throw new Unstaged(left.staging);
          throw new Error(left.problem);
        }
        page = await openProven(n, "/motion", q);
        const unbooted = stimulusStaging([page]);
        // the row's runner puts the phone down after a throw (R6)
        if (unbooted !== null) throw new Unstaged(unbooted);
      }
      const proof = await liveProven(k, act === "boot" ? PHONE_BOUNDS.boot : PHONE_BOUNDS.live);
      await putDown();
      return proof;
    }
    return liveProven(k);
  };
  /** The far ask's size: the phone zoomed out under the law's `nearPx` device px on screen. */
  const zoomFar = async (k: string): Promise<void> => {
    const at = await placeOf(k);
    const dpr = await js<number>("devicePixelRatio");
    if (at === null || at.hx <= 0) return;
    const z = await js<number>("globalThis.__vfDesk.camera().zoom");
    await js(`globalThis.__vfFieldSmoke.zoomTo(${(z * (PHONE.nearPx * 0.6)) / (2 * at.hx * dpr)})`);
    await settledCamera();
    await sleep(1_500);
  };

  // ── the row runner ────────────────────────────────────────────────────────────────────────────────────────────────
  const wordsLine = async (row: string): Promise<void> => {
    try {
      const w = await js<unknown>(`(async () => {
        const d = globalThis.__vfDesk; const project = ${PHONE_ROW_PROJECT}; const local = d.local(${T});
        const phones = d.objects(${T}); const stills = [];
        for (const o of phones) if (o.key !== null) { const s = await d.pageStill(o.key); if (s !== null) stills.push(s.address); }
        return {
          faces: (d.live()?.faces ?? []).filter((f) => f.source === ${JSON.stringify(PHONE.source)}).map(project),
          props: phones.map((o) => o.props),
          screens: phones.map((o) => { const s = local?.screen?.(o.entity); return s === undefined ? null : JSON.parse(JSON.stringify({ key: s.key, state: { is: s.state?.is ?? null, reason: s.state?.reason ?? null }, info: s.info ?? null })); }),
          lines: phones.map((o) => local?.lines?.(o.entity) ?? null),
          stills, notices: d.notices(), devices: d.simulatorDevices(),
        };
      })()`);
      const line = `PHONE_WORDS ${JSON.stringify({ row, words: w })}`;
      words.push(line);
      const faces = (w as { faces?: PhoneFace[] } | null)?.faces ?? [];
      if (
        faces.some((f) =>
          [1, 2, 3].some((n) => isOwnDevice(f.simulator?.name ?? null, env.runId, n)),
        )
      )
        ownRow = true;
      say(line);
    } catch (error) {
      say(
        `PHONE_WORDS ${JSON.stringify({ row, unread: error instanceof Error ? error.message : String(error) })}`,
      );
    }
  };
  /** The no-permission rule: the face recorded, Open Settings pressed ONCE (main records it; nothing opens), then STOP. */
  const metPermission = async (row: string, k: string): Promise<void> => {
    permissionMet = true;
    const f = await faceOf(k);
    const before =
      d.shellOpens === undefined ? { opened: 0, revealed: 0 } : opensMark(d.shellOpens);
    let pressed = false;
    try {
      const n =
        [1, 2, 3, 4].find((m) => isOwnDevice(f?.simulator?.name ?? null, env.runId, m)) ?? 0;
      await pickUp(k);
      await pressAct(row, k, n, "open-settings");
      pressed = true;
      await sleep(1_500);
      await putDown();
    } catch (error) {
      say(
        `SMOKE_PHONE_NO_PERMISSION_PRESS ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const problems = pressed
      ? judgeOpens("SIM-NO-PERMISSION", d.shellOpens, before, [SCREEN_RECORDING_SETTINGS])
      : ["SIM-NO-PERMISSION: Open Settings was not pressed"];
    const r: PhoneRowResult = {
      name: "SIM-NO-PERMISSION",
      klass: "NICE",
      ...rowMark(problems, {}),
      problems,
    };
    say(
      `SMOKE_PHONE_ROW ${JSON.stringify({ ...r, seen: { word: f?.simulator?.is ?? null, act: f?.simulator?.act ?? null, in: row } })}`,
    );
  };
  const row = async (
    name: string,
    klass: RowClass,
    body: () => Promise<RowBody>,
  ): Promise<PhoneRowResult | null> => {
    if (stopped !== null) return null;
    // the table's next row, or the runner is not the table: thrown before the door's begin, so no HID pair is broken
    const off = ledger.take(name, klass);
    if (off !== null) throw new Error(`PHONE_ROWS: ${off}`);
    const begin = await door.row(name, "begin");
    if (begin.stop !== null) {
      stopped = `${name}: ${begin.stop}`;
      return null;
    }
    openRow = name;
    let out: RowBody;
    try {
      out = await body();
    } catch (error) {
      if (error instanceof NoPermission) {
        if (d.env["VF_PHONE_WINDOW_BENCHMARK"] !== "1") await metPermission(name, error.key);
        stopped = `${name}: no-permission read — TCC dialog suspected`;
        out = { problems: [], void: "no-permission met (TCC dialog suspected)" };
      } else if (error instanceof PhoneStop) {
        stopped = error.message;
        out = { problems: [], void: `STOPPED: ${error.message}` };
      } else if (error instanceof Unstaged) out = { problems: [], staging: error.message };
      else
        out = { problems: [`${name}: ${error instanceof Error ? error.message : String(error)}`] };
    }
    // a row that threw with a phone in hand puts it down before the next row's select press (R6)
    try {
      if (await js<boolean>("globalThis.__vfDesk.held() !== null")) await putDown();
    } catch {
      /* the next pickUp refuses over a phone still in hand */
    }
    await wordsLine(name);
    openRow = null;
    const end = await door.row(name, "end");
    served += 1;
    if (end.stop !== null && stopped === null) stopped = `${name}: ${end.stop}`;
    const voidWhy = endVoid(out.void, end);
    const r: PhoneRowResult = {
      name,
      klass,
      ...rowMark(out.problems, {
        void: voidWhy,
        staging: out.staging ?? null,
        recorded: out.recorded ?? false,
      }),
      problems: [...out.problems],
    };
    results.push(r);
    say(`SMOKE_PHONE_ROW ${JSON.stringify({ ...r, seen: out.seen ?? null })}`);
    return r;
  };

  // ── the rows, by mode ─────────────────────────────────────────────────────────────────────────────────────────────
  const ambient = await js<string>("globalThis.__vfDesk.ambient()");
  const capWas = await js<number | null>("globalThis.__vfDesk.liveCap()");
  const phonesBefore = (await objectsOf(PHONE.type)).length;
  const still = async (): Promise<void> => {
    await js(`globalThis.__vfDesk.ambient("still")`);
  };
  try {
    // the wind still and the focus told INSIDE the try: a throw here (the focus attaches CDP's debugger) still meets
    // the finally's restores and PHONE_ROWS_END (R-5)
    await still();
    await d.focused();
    if (env.mode === "none") await noneRows();
    else if (env.mode === "devices") await deviceRows();
    else await costRows();
    ranOut = true;
  } catch (error) {
    results.push({
      name: "PHONE",
      klass: "MUST",
      mark: "red",
      problems: [`PT-S3 PHONE: ${error instanceof Error ? error.message : String(error)}`],
      why: null,
    });
  } finally {
    // the board as it was found — each restore its own step, so one that throws never skips the rest (R10)
    const restore = async (step: () => Promise<unknown> | unknown): Promise<void> => {
      try {
        await step();
      } catch {
        /* the board as found is checked below */
      }
    };
    await restore(async () => {
      if (await js<boolean>("globalThis.__vfDesk.held() !== null")) await putDown();
    });
    await restore(() => js(`globalThis.__vfDesk.liveCap(${capWas ?? 6})`));
    await restore(() => js("globalThis.__vfDesk.liveGrace(null)"));
    for (const k of [...laid]) await restore(() => remove(k));
    await restore(() => d.fixture.setPlaying(false));
    // the wind last, whatever came before it
    await restore(() => js(`globalThis.__vfDesk.ambient(${JSON.stringify(ambient)})`));
    const phonesAfter = (await objectsOf(PHONE.type).catch(() => [])).length;
    if (phonesAfter !== phonesBefore)
      results.push({
        name: "CLEARED",
        klass: "MUST",
        mark: "red",
        problems: [
          `CLEARED: ${phonesAfter} phones on the board after the rows, not the ${phonesBefore} found`,
        ],
        why: null,
      });
    // the table run out (R-6): a stop says its own why, and a thrown runner is red already
    const rest = ranOut && stopped === null ? ledger.rest() : null;
    if (rest !== null)
      results.push({
        name: "PHONE_ROWS",
        klass: "MUST",
        mark: "red",
        problems: [`PHONE_ROWS: ${rest}`],
        why: null,
      });
    if (stopped !== null) say(`SMOKE_PHONE_STOP ${JSON.stringify({ why: stopped })}`);
    say(`PHONE_ROWS_END n=${served}`);
  }
  const problems = phoneProblems(results);
  if (
    d.env["VF_PHONE_WINDOW_BENCHMARK"] === "1" &&
    !results.some((r) => r.name === "SIM-COST" && r.mark === "RECORDED")
  ) {
    const row = results.find((r) => r.name === "SIM-COST");
    const reason = row?.why || row?.problems.join(", ") || "missing results";
    problems.push(`The simulator benchmark did not complete: ${reason}`);
  }
  if (stopped !== null) problems.push(`PT-S3 PHONE: the console acts STOPPED — ${stopped}`);
  return problems;

  // ── L1 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  async function noneRows(): Promise<void> {
    await row("SIM-NONE", "MUST", async () => {
      const mark =
        d.shellOpens === undefined ? { opened: 0, revealed: 0 } : opensMark(d.shellOpens);
      const p = await placePhone("φP", 0, typeOf(1));
      // removed in a finally: a read that throws never leaves φP on the desk for the rows after (T3)
      try {
        await view([p]);
        await until(
          "φP's face",
          PHONE_BOUNDS.face,
          `(globalThis.__vfDesk.live()?.faces ?? []).some((f) => f.key === ${JSON.stringify(p)} && f.simulator?.is != null)`,
        );
        await sleep(1_000);
        const f = await faceOf(p);
        const screen = await screenOf(p);
        const seen: NoneSeen = {
          is: f?.simulator?.is ?? null,
          act: f?.simulator?.act ?? null,
          name: f?.simulator?.name ?? null,
          lines: screen?.lines ?? null,
          census: census(),
          opens: judgeOpens("SIM-NONE", d.shellOpens, mark, []),
        };
        return { problems: judgeNone(seen), seen };
      } finally {
        await remove(p);
      }
    });
    await noUdidRow();
  }

  async function noUdidRow(): Promise<void> {
    await row("SIM-NO-UDID", "MUST", async () => {
      const j = judgeNoUdid({ mode: env.mode, lines: words, ownRow });
      return {
        problems: j.problems,
        void: j.void,
        // L1 listed nothing: the row is recorded, never counted to the exit (§4)
        recorded: env.mode === "none" && j.problems.length === 0,
        seen: { lines: words.length, hits: j.hits, ownRow },
      };
    });
  }

  // ── L2 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  async function deviceRows(): Promise<void> {
    let p = ""; // φP's durable key: bound to TP (device 1)
    let r = ""; // φR's: TR (device 3)
    let offFace: { colors: number } | null = null;
    let offBootGreen = false;
    let native: readonly [number, number] | null = null;
    let pane: string | null = null;

    const staged = await row("SIM-STAGED", "MUST", async () => {
      const raw = await d.plugin(PHONE.type).catch(() => null);
      const rec = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null;
      const plugin =
        rec === null
          ? null
          : {
              enabled: rec["enabled"] === true && rec["state"] === "enabled",
              granted: Array.isArray(rec["grantedCapabilities"])
                ? rec["grantedCapabilities"].filter((c): c is string => typeof c === "string")
                : [],
            };
      const before = (await objectsOf(PHONE.type)).length;
      // the run's first input: the lay is a drag from the chip and a key (RM4.5 is read at this row's END)
      await ownInput();
      const at = await layObject(
        h,
        {
          type: PHONE.type,
          pack: PHONE.pack,
          half: { w: PHONE.size.w / 2, h: PHONE.size.h / 2 },
          label: PHONE.label,
          beside: [],
        },
        before,
        () => undefined,
      );
      let source: string | null = null;
      if (at.object !== undefined) {
        p = await waitKey("φP", at.object);
        laid.add(p);
        const rect = (await objectsOf(PHONE.type)).find((o) => o.entity === at.object)?.rect;
        if (rect !== undefined) base = { x: rect.x, y: rect.y };
        await js(
          `globalThis.__vfDesk.writeProps(${at.object}, ${JSON.stringify({ model: typeOf(1), binding: { deviceType: typeOf(1), runtime: env.runtime } })})`,
        );
        try {
          await until(
            "φP's face",
            PHONE_BOUNDS.face,
            `(globalThis.__vfDesk.live()?.faces ?? []).some((f) => f.key === ${JSON.stringify(p)} && f.source === ${JSON.stringify(PHONE.source)})`,
          );
          source = PHONE.source;
        } catch {
          /* said by the judge */
        }
      }
      const seen: StagedSeen = {
        plugin,
        hung: at.hung,
        before,
        after: at.laid.after,
        faulted: at.laid.faulted,
        source,
      };
      return { problems: judgeStaged(seen), seen: { ...seen, laid: at.laid } };
    });
    // while SIM-STAGED is red every later row is VOID, never judged: none runs (the door's count then reds the run)
    if (staged === null || staged.mark !== "green" || p === "") return;

    await row("SIM-NO-DEVICE", "MUST", async () => {
      const create = count(calls(), "create");
      const q = await placePhone("φN", 1, typeOf(4));
      // removed in a finally: run 1101's clone throw skipped it, and φN stood on the desk through every later row (T3)
      try {
        await view([q]);
        await until(
          "φN's face",
          PHONE_BOUNDS.face,
          `(globalThis.__vfDesk.live()?.faces ?? []).some((f) => f.key === ${JSON.stringify(q)} && f.simulator?.is != null)`,
        );
        await sleep(1_000);
        const f = await faceOf(q);
        const screen = await screenOf(q);
        const seen: NoDeviceSeen = {
          is: f?.simulator?.is ?? null,
          act: f?.simulator?.act ?? null,
          name: f?.simulator?.name ?? null,
          device: screen?.device ?? null,
          lines: screen?.lines ?? null,
          create: { before: create, after: count(calls(), "create") },
        };
        return { problems: judgeNoDevice(seen), seen };
      } finally {
        await remove(q);
      }
    });

    await row("SIM-SHOW-FRESH", "MUST", async () => {
      const quit = await quitApp();
      const running = quitStaging(quit);
      if (running !== null) return { problems: [], staging: running, seen: { quit } };
      const booted = await ensure(3, "Booted");
      if (booted !== null) return { problems: [], staging: booted };
      const page = await openProven(3, "/motion", nonce());
      const unproven = stimulusStaging([page]);
      if (unproven !== null) return { problems: [], staging: unproven, seen: { quit, page } };
      r = await placePhone("φR", 2, typeOf(3));
      await view([r]);
      await until(
        "φR's face",
        PHONE_BOUNDS.face,
        `(globalThis.__vfDesk.live()?.faces ?? []).some((f) => f.key === ${JSON.stringify(r)} && f.simulator?.is != null)`,
      );
      await sleep(1_000);
      const f0 = await faceOf(r);
      if (f0?.simulator?.is !== "no-window")
        return {
          problems: [],
          staging: `φR read ${f0?.simulator?.is ?? "nothing"} before the press, not no-window`,
          seen: { quit },
        };
      await pickUp(r);
      const acts = f0.acts;
      const before = calls();
      await watchStart(r);
      await pressAct("SIM-SHOW-FRESH", r, 3, "show");
      const proof = await liveProven(r);
      const seq = await watchStop();
      const seen: PressedSeen = {
        act: "show",
        acts: { before: acts, after: (await faceOf(r))?.acts ?? acts },
        seq,
        proof,
        calls: { before, after: calls() },
      };
      await putDown();
      await away();
      return {
        problems: judgePressed("SIM-SHOW-FRESH", seen, { through: "booting", calls: { show: 1 } }),
        seen: { quit, ...seen },
      };
    });

    await row("SIM-OFF-BOOT", "MUST", async () => {
      const quit = await quitApp();
      const running = quitStaging(quit);
      if (running !== null) return { problems: [], staging: running, seen: { quit } };
      const off = await ensure(1, "Shutdown");
      if (off !== null) return { problems: [], staging: off };
      await view([p]);
      await until(
        "φP off",
        PHONE_BOUNDS.face,
        `(globalThis.__vfDesk.live()?.faces ?? []).some((f) => f.key === ${JSON.stringify(p)} && f.simulator?.is === "off")`,
      ).catch(() => undefined);
      await sleep(1_200);
      const f0 = await faceOf(p);
      const want = env.runId === null ? "(no run id)" : ownName(env.runId, 1);
      if (f0?.simulator?.is !== "off" || f0.simulator.act !== "boot")
        return {
          problems: [],
          staging: `φP read ${f0?.simulator?.is ?? "nothing"}/${f0?.simulator?.act ?? "no act"}, not off with Boot`,
        };
      const offRead = await faceRead(p, false);
      offFace = offRead;
      const named =
        f0.simulator.name === want
          ? []
          : [
              `SIM-OFF-BOOT: main names the device ${JSON.stringify(f0.simulator.name)}, not ${want}`,
            ];
      await pickUp(p);
      const before = calls();
      const t0 = Date.now();
      await watchStart(p);
      await pressAct("SIM-OFF-BOOT", p, 1, "boot");
      // the page moves once the device is up: LIVE-PROVEN asks frames of a moving screen. The device's LAST state within
      // the readiness bound (G3), then the page PROVEN (G4): either unmet, the proof is not judged — the press's legs stand
      const deadline = t0 + PHONE_BOUNDS.boot;
      const ready = t0 + PHONE_BOUNDS.ready;
      let state = (await doorAct("state", 1)).state;
      while (Date.now() < ready && state !== "Booted") {
        await sleep(1_000);
        state = (await doorAct("state", 1)).state;
      }
      const left = afterFaceBoot(state);
      const downed = left !== null && "problem" in left ? [`SIM-OFF-BOOT: ${left.problem}`] : [];
      let unmet = left !== null && "staging" in left ? left.staging : null;
      if (left === null) {
        const page = await openProven(1, "/motion", nonce());
        unmet = stimulusStaging([page]);
      }
      const proofAt = Date.now();
      const proof =
        left === null && unmet === null
          ? await liveProven(p, Math.max(1_000, deadline - proofAt))
          : null;
      const seq = await watchStop();
      const seen: PressedSeen = {
        act: "boot",
        acts: { before: f0.acts, after: (await faceOf(p))?.acts ?? f0.acts },
        seq,
        // its time from the press, within boot's bound
        proof:
          proof === null
            ? null
            : {
                ...proof,
                bound: PHONE_BOUNDS.boot,
                ms: proof.ms === null ? null : proofAt - t0 + proof.ms,
              },
        calls: { before, after: calls() },
      };
      await putDown();
      const j = standOrStage(
        [
          ...named,
          ...downed,
          ...judgePressed("SIM-OFF-BOOT", seen, {
            through: "booting",
            calls: { boot: 1, show: 1 },
            live: proof !== null,
          }),
        ],
        unmet,
      );
      offBootGreen = j.problems.length === 0 && j.staging === null;
      return { ...j, seen: { quit, state, offFace: offRead, bootMs: Date.now() - t0, ...seen } };
    });

    await row("SIM-P1", "MUST", async () => {
      const j = judgeP1({
        selected: env.selected,
        vetted: census()?.vetted ?? null,
        offBoot: offBootGreen,
        developerDir: d.env["DEVELOPER_DIR"],
      });
      return {
        problems: j.problems,
        void: j.void,
        seen: { selected: env.selected, vetted: census()?.vetted ?? null },
      };
    });

    await row("SIM-LIVE", "MUST", async () => {
      const q = nonce();
      const band = bandColour(q);
      const proof = await bringLive("SIM-LIVE", p, 1, q);
      await sleep(800);
      const taken = await deviceShot(1, `sim-live-${q}.png`, band);
      const shot = taken.shot;
      if (shot !== null) native = [shot.width, shot.height];
      // φP's proof judged FIRST (G1); the door's screenshot not written, or Safari over the band: STAGING NOT MET (T2)
      const unshot = liveShot({
        proof,
        dir: d.shotDir !== undefined,
        state: taken.state,
        read: shot !== null,
        covered: shot !== null && shot.band < BAND_FLOOR * shot.px,
      });
      if (unshot !== null || shot === null)
        return {
          ...(unshot ?? {
            problems: ["SIM-LIVE: the door's screenshot was not read"],
            staging: null,
          }),
          seen: { proof, shot: shot ?? taken.state },
        };
      const glass = await faceRead(p, false);
      const a = await glassOf(p, false, band);
      const f1 = await faceOf(p);
      const c1 = frames();
      await sleep(500);
      const b = await glassOf(p, false, band);
      const f2 = await faceOf(p);
      const seen: LiveSeen = {
        proof,
        off: offFace,
        glass,
        band: a,
        shot,
        again:
          a === null || b === null
            ? null
            : {
                differ: gridsDiffer(a.grid, b.grid),
                presented: (f2?.presented ?? 0) - (f1?.presented ?? 0),
                frames: frames() - c1,
              },
      };
      // SIM-DEGRADED (NICE): the flag, as recorded — it does not say why (Accessibility, window-not-found, viewport-not-found)
      say(
        `SMOKE_PHONE_ROW ${JSON.stringify({ name: "SIM-DEGRADED", klass: "NICE", mark: "RECORDED", problems: [], why: null, seen: { degraded: f2?.simulator?.degraded ?? null } })}`,
      );
      return {
        problems: judgeLive(seen),
        seen: {
          ...seen,
          texture: f2?.texture ?? null,
          current: f2?.current ?? null,
          degraded: f2?.simulator?.degraded ?? null,
        },
      };
    });

    await row("SIM-USE", "MUST", async () => {
      const q = nonce();
      const staged0 = await ensure(1, "Booted");
      if (staged0 !== null) return { problems: [], staging: staged0 };
      // §4's nine states name SIM-USE a witness of `live`: LIVE-PROVEN in hand on /motion FIRST — /still is a static
      // page, where presents and the helper's frames may never come — then the input half on /still (R-7)
      const motion = await openProven(1, "/motion", nonce());
      const unmoved = stimulusStaging([motion]);
      if (unmoved !== null) return { problems: [], staging: unmoved, seen: { motion } };
      await view([p]);
      const name = env.runId === null ? "" : ownName(env.runId, 1);
      let held = false;
      try {
        await pickUp(p);
        held = true;
      } catch {
        /* said by the judge */
      }
      const proof = held ? await liveProven(p) : null;
      const stillPage = await openProven(1, "/still", q);
      const loaded = stillPage.loaded ?? 0;
      if (native === null) {
        const shot = (await deviceShot(1, `sim-use-${q}.png`, null)).shot;
        if (shot !== null) native = [shot.width, shot.height];
      }
      await sleep(1_200);
      const f = await faceOf(p);
      const bar = await js<{ text: string; readout: string | null } | null>(`(() => {
        const row = document.querySelector('[data-selection-bar] [data-face-row="hand"]'); if (row === null) return null;
        return { text: [row.textContent ?? "", ...[...row.querySelectorAll("[aria-label]")].map((el) => el.getAttribute("aria-label") ?? "")].join(" "),
          readout: row.querySelector("[data-readout]")?.textContent ?? null };
      })()`);
      const inputs0 = await door.count("/input", q);
      const acts0 = f?.acts ?? 0;
      const calls0 = calls();
      // a tap off the capsule (live: no act stands) and a key: neither reaches iOS
      const frame = await heldFrame();
      const off = await deskAt();
      if (frame !== null)
        await press({ x: off.left + frame.cx, y: off.top + frame.cy - 0.3 * frame.hy });
      await keyPress("a");
      await sleep(1_000);
      const seen: UseSeen = {
        held,
        wire: f?.wire ?? null,
        native,
        bar,
        name,
        loaded,
        inputs: { before: inputs0, after: await door.count("/input", q) },
        acts: { before: acts0, after: (await faceOf(p))?.acts ?? acts0 },
        calls: { before: calls0, after: calls() },
        rowInputs: f?.inputs ?? 0,
        down: await putDown(),
        proof,
      };
      const j = judgeUse(seen);
      return { problems: j.problems, void: j.void, seen };
    });

    await row("SIM-UNSEEN", "MUST", async () => {
      const q = nonce();
      const staged0 = await ensure(1, "Booted");
      if (staged0 !== null) return { problems: [], staging: staged0 };
      const page = await openProven(1, "/motion", q);
      const unproven = stimulusStaging([page]);
      if (unproven !== null) return { problems: [], staging: unproven, seen: { page } };
      await view([p]);
      await sleep(800);
      const a0 = (await faceOf(p))?.arrivals ?? 0;
      await sleep(1_200);
      const inView = ((await faceOf(p))?.arrivals ?? 0) - a0;
      if (inView <= 0)
        return { problems: [], staging: "no arrivals over 1.2 s in view", seen: { inView } };
      await away();
      await sleep(1_000);
      const o0 = await faceOf(p);
      await sleep(1_200);
      const o1 = await faceOf(p);
      await view([p]);
      const back = await liveProven(p);
      const out: string[] = [];
      if (o1?.demand?.mode !== "paused")
        out.push(`SIM-UNSEEN: off view the face asks ${o1?.demand?.mode ?? "nothing"}, not paused`);
      if (o1?.wire?.mode !== "paused")
        out.push(`SIM-UNSEEN: off view the wire says ${o1?.wire?.mode ?? "nothing"}, not paused`);
      const offArrivals = (o1?.arrivals ?? 0) - (o0?.arrivals ?? 0);
      if (offArrivals !== 0) out.push(`SIM-UNSEEN: ${offArrivals} frames arrived off view`);
      if (o1?.simulator?.is !== "at-rest")
        out.push(
          `SIM-UNSEEN: off view the phone says ${o1?.simulator?.is ?? "nothing"}, not at rest`,
        );
      out.push(...judgeLiveProven("SIM-UNSEEN (back)", back));
      return {
        problems: out,
        seen: {
          inView,
          off: {
            ask: o1?.demand?.mode ?? null,
            wire: o1?.wire?.mode ?? null,
            arrivals: offArrivals,
            is: o1?.simulator?.is ?? null,
          },
          back,
        },
      };
    });

    await row("SIM-STILL", "MUST", async () => {
      const q = nonce();
      const band = bandColour(q);
      const staged0 = await ensure(1, "Booted");
      if (staged0 !== null) return { problems: [], staging: staged0 };
      // the band's page PROVEN before the still is judged by it (T2: run 1101's "no band to dim" read a page never opened)
      const page = await openProven(1, "/motion", q);
      const unproven = stimulusStaging([page]);
      if (unproven !== null) return { problems: [], staging: unproven, seen: { page } };
      await view([p]);
      await pickUp(p);
      const proof = await liveProven(p);
      if (proof.ms === null) return { problems: judgeLiveProven("SIM-STILL (in hand)", proof) };
      const live = await glassOf(p, true, band);
      // settled BEFORE the count: a take in flight (the 30 s clock's, begun in hand) lands in `before`, never in the
      // put-down's window (T5; run 1101 read 8 → 10)
      await js("globalThis.__vfDesk.liveSettled()");
      const taken0 = (await stats())?.stillsTaken ?? 0;
      const putDownAt = Date.now();
      await putDown();
      await js("globalThis.__vfDesk.liveSettled()");
      await sleep(800);
      const taken1 = (await stats())?.stillsTaken ?? 0;
      const filed = await js<{ address: string; takenAt: number } | null>(
        `globalThis.__vfDesk.pageStill(${JSON.stringify(p)}).then((s) => s === null ? null : { address: s.address, takenAt: s.takenAt })`,
      );
      const address = filed?.address ?? null;
      const extraStill = (await screenOf(p))?.still ?? false;
      // reopened off view: the reload frames the content on arrival (use-workspace-session), so away AFTER it (R3)
      const reloaded = await d.reload();
      await still();
      await d.focused();
      await away();
      await sleep(1_500);
      const back = await faceOf(p);
      if (back !== null && (back.alive || back.presented > 0))
        return {
          problems: [],
          staging: `after the reload φP was seen live (presented ${back.presented}) before it went off view`,
        };
      const rested =
        back === null
          ? null
          : { still: back.still, rested: back.rested || back.simulator?.is === "at-rest" };
      // the still SEEN: the cap at 1 held by a playing pane, the phone brought into view waits at rest on its still
      pane ??= await placePane(0);
      await view([pane]);
      await until(
        "the fixture's pane alive",
        PHONE_BOUNDS.face,
        `(globalThis.__vfDesk.live()?.faces ?? []).some((f) => f.key === ${JSON.stringify(pane)} && f.alive && f.presented > 0)`,
      );
      const capNow = await js<number | null>("globalThis.__vfDesk.liveCap()");
      await js("globalThis.__vfDesk.liveCap(1)");
      await view([pane, p]);
      await sleep(1_000);
      // the still SEEN only while the phone rests on it — at rest, a still, not alive (R2)
      const atSeen = await faceOf(p);
      const resting =
        atSeen !== null &&
        atSeen.still !== null &&
        !atSeen.alive &&
        (atSeen.rested || atSeen.simulator?.is === "at-rest");
      if (!resting) {
        await js(`globalThis.__vfDesk.liveCap(${capNow ?? 6})`);
        return {
          problems: [],
          staging: `seen under the cap φP is not at rest on its still (${JSON.stringify({ rested: atSeen?.rested, still: atSeen?.still, alive: atSeen?.alive })})`,
        };
      }
      // the band's live colour at the law's dim: the PAGE's light (the band the page draws) at `display.still`, the
      // glass's own beyond it kept (dimmed()'s `page`)
      const lit = live === null ? null : live.bandMean;
      const dim = lit === null ? null : dimmed(lit, band, PHONE.still);
      const predicted: [number, number, number] | null =
        dim === null ? null : [Math.round(dim[0]), Math.round(dim[1]), Math.round(dim[2])];
      const seenStill = await glassOf(p, false, predicted);
      await js(`globalThis.__vfDesk.liveCap(${capNow ?? 6})`);
      await away();
      await view([p]);
      const handover = await liveProven(p);
      const seen: StillSeen = {
        taken: { before: taken0, after: taken1 },
        begun: { putDown: putDownAt, still: filed?.takenAt ?? null },
        address,
        want: stillAddress(typeOf(1), env.runtime),
        extraStill,
        live,
        reloaded,
        rested,
        seen: seenStill,
        predicted,
        handover,
      };
      return {
        problems: [...judgeLiveProven("SIM-STILL (in hand)", proof), ...judgeStill(seen)],
        seen,
      };
    });

    await row("SIM-IDLE", "MUST", async () => {
      const staged0 = await ensure(1, "Booted");
      if (staged0 !== null) return { problems: [], staging: staged0 };
      // the window's pages PROVEN (T2): run 1101's /still never opened (out:86), and the desk read "awake" over the
      // moving page it never left
      const motion = await openProven(1, "/motion", nonce());
      const unmoved = stimulusStaging([motion]);
      if (unmoved !== null) return { problems: [], staging: unmoved, seen: { motion } };
      await view([p]);
      const proof = await liveProven(p);
      const stillPage = await openProven(1, "/still", nonce());
      // a red proof over the proven /motion page is the row's problem before the /still page's staging (G2)
      const unstill = idleBefore(proof, motion, stillPage);
      if (unstill !== null) return { ...unstill, seen: { proof, stillPage } };
      await still();
      await sleep(2_000);
      try {
        await until("the desk asleep", 15_000, "globalThis.__vfDesk.rest().asleep === true");
      } catch {
        /* said by the judge */
      }
      await sleep(idleWait(Date.now()));
      const r0 = await js<{ steps: number; wakes: Record<string, number> }>(
        "globalThis.__vfDesk.rest()",
      );
      const p0 = (await stats())?.presented ?? 0;
      const asleep: boolean[] = [];
      for (let i = 0; i < 6; i += 1) {
        asleep.push(await js<boolean>("globalThis.__vfDesk.rest().asleep"));
        await sleep(500);
      }
      const r1 = await js<{ steps: number; wakes: Record<string, number> }>(
        "globalThis.__vfDesk.rest()",
      );
      const p1 = (await stats())?.presented ?? 0;
      const near = (await faceOf(p))?.wire ?? null;
      // the far ask: the phone under the law's nearPx device px on screen (R9, recorded; the exit is the unit's, DLS:240)
      await zoomFar(p);
      const far = (await faceOf(p))?.wire ?? null;
      await view([p]);
      // the move re-asks the wire (far → near): a reconfiguration frame inside the wake window would count as motion,
      // so the baseline waits ≥ 3 s and for the desk asleep again (R18)
      await sleep(3_000);
      const rearmed = await until(
        "the desk asleep again",
        15_000,
        "globalThis.__vfDesk.rest().asleep === true",
      ).then(
        () => true,
        () => false,
      );
      // motion wakes it: presents and arrivals within 2 s of the page asked to move
      const f0 = await faceOf(p);
      const s0 = (await stats())?.presented ?? 0;
      // the wake's page: its 2 s window runs from its /loaded, counted inside the loop (G10)
      const wq = nonce();
      const wBase = (await door.count("/loaded", wq)) ?? 0;
      const wOpened = (await doorAct("openurl", 1, { url: door.page("/motion", wq) })).state;
      const woken = async (): Promise<{ presented: number; arrivals: number }> => ({
        presented: ((await stats())?.presented ?? 0) - s0,
        arrivals: ((await faceOf(p))?.arrivals ?? 0) - (f0?.arrivals ?? 0),
      });
      const window =
        wOpened === "opened"
          ? await wakeWindow({
              loaded: async () => {
                const c = await door.count("/loaded", wq);
                return c === null ? null : c - wBase;
              },
              woken,
              now: () => Date.now(),
              sleep,
            })
          : { loaded: null, wake: await woken() };
      const seen: IdleSeen = {
        proof,
        asleep,
        steps: r1.steps - r0.steps,
        presented: p1 - p0,
        rearmed,
        wake: window.wake,
      };
      const wake: Stimulus = { page: "/motion", opened: wOpened, loaded: window.loaded };
      const j = idleVerdict(seen, { motion, still: stillPage, wake });
      return {
        problems: j.problems,
        staging: j.staging,
        seen: {
          ...seen,
          wakePage: wake,
          // the window's wakes by reason (§4), never rest()'s running totals (T6)
          wakes: wakesIn(r0.wakes, r1.wakes),
          wire: { near: near?.targetFps ?? null, far: far?.targetFps ?? null },
        },
      };
    });

    await row("SIM-CAP", "MUST", async () => {
      const q = nonce();
      const band = bandColour(q);
      const proof0 = await bringLive("SIM-CAP", p, 1, q);
      // its glass live, the band the page draws: the still's dim is judged against it
      const live = await glassOf(p, false, band);
      pane ??= await placePane(0);
      await away();
      await view([pane]);
      await until(
        "the fixture's pane alive",
        PHONE_BOUNDS.face,
        `(globalThis.__vfDesk.live()?.faces ?? []).some((f) => f.key === ${JSON.stringify(pane)} && f.alive)`,
      );
      const capNow = await js<number | null>("globalThis.__vfDesk.liveCap()");
      await js("globalThis.__vfDesk.liveCap(1)");
      await view([pane, p]);
      await sleep(1_500);
      const s0 = await stats();
      const waiting = await faceOf(p);
      const lit = live === null ? null : live.bandMean;
      const dim = lit === null ? null : dimmed(lit, band, PHONE.still);
      const predicted: [number, number, number] | null =
        dim === null ? null : [Math.round(dim[0]), Math.round(dim[1]), Math.round(dim[2])];
      const seenGlass = await glassOf(p, false, predicted);
      const paneBefore = await faceOf(pane);
      await pickUp(p);
      // HELD-NEVER: the surface read once the wake has landed (LIVE-PROVEN in hand), and again a second on
      const proof = await liveProven(p);
      const surface0 = (await faceOf(p))?.surface ?? null;
      await sleep(1_000);
      const inHand = await faceOf(p);
      const paneHeld = await faceOf(pane);
      const s1 = await stats();
      await putDown();
      await js(`globalThis.__vfDesk.liveCap(${capNow ?? 6})`);
      const seen: CapSeen = {
        proof0,
        cap: s0?.cap ?? null,
        rests: [s0?.rests ?? 0, s1?.rests ?? 0],
        paneAlive: paneBefore?.alive === true,
        waiting: waiting === null ? null : { rested: waiting.rested, still: waiting.still },
        live,
        seen: seenGlass,
        predicted,
        proof,
        held: inHand === null ? null : { alive: inHand.alive, wire: inHand.wire?.mode ?? null },
        paneRested: paneHeld?.rested === true,
        surfaces: [surface0, inHand?.surface ?? null],
      };
      return { problems: judgeCap(seen), seen: { ...seen, s0, s1 } };
    });

    await row("SIM-RELOAD", "MUST", async () => {
      const proof0 = await bringLive("SIM-RELOAD", p, 1, nonce());
      const before = { runtimes: d.custody()?.runtimes ?? 0, census: census() };
      const o0 = await js<number>("performance.timeOrigin");
      await d.reload();
      await still();
      await d.focused();
      await sleep(1_500);
      // the page after the reload PROVEN (G4): unmet, the proof is not judged — the reload's own legs stand
      const page = await openProven(1, "/motion", nonce());
      const unmet = stimulusStaging([page]);
      await view([p]);
      const proof = unmet === null ? await liveProven(p) : null;
      const o1 = await js<number>("performance.timeOrigin");
      const seen: ReloadSeen = {
        before,
        after: { runtimes: d.custody()?.runtimes ?? 0, census: census() },
        origins: [o0, o1],
        proof,
      };
      return {
        ...standOrStage(
          [
            ...judgeLiveProven("SIM-RELOAD (before)", proof0),
            ...judgeReload(seen, { live: unmet === null }),
          ],
          unmet,
        ),
        seen: { ...seen, page },
      };
    });

    await row("SIM-SHOW-RUNNING", "MUST", async () => {
      // P7 row 1, risk 1: Show it while Simulator.app ALREADY runs — written, may be red, RECORDED and ruled after.
      // Its stimulus quits first, so the run's Simulator.app shows P ONLY: a quit that did not happen is STAGING NOT
      // MET, said with its word — never "Simulator.app showed every booted device", a finding on risk 1 (R-2)
      const quit = await quitApp();
      const running = quitStaging(quit);
      if (running !== null) return { problems: [], staging: running, seen: { quit } };
      const q = await placePhone("φQ", 3, typeOf(2));
      try {
        const b2 = await ensure(2, "Booted");
        const b1 = await ensure(1, "Booted");
        if (b2 !== null || b1 !== null)
          return { problems: [], staging: b2 ?? b1, recorded: true, seen: { quit } };
        const page = await openProven(2, "/motion", nonce());
        const unproven = stimulusStaging([page]);
        if (unproven !== null)
          return { problems: [], staging: unproven, recorded: true, seen: { quit, page } };
        const shown = await doorAct("show-app", 1);
        if (shown.state !== "shown")
          return {
            problems: [],
            staging: `show-app P read ${shown.state}`,
            recorded: true,
            seen: { quit },
          };
        await sleep(3_000);
        await view([q]);
        await until(
          "φQ's face",
          PHONE_BOUNDS.face,
          `(globalThis.__vfDesk.live()?.faces ?? []).some((f) => f.key === ${JSON.stringify(q)} && f.simulator?.is != null)`,
        ).catch(() => undefined);
        await sleep(1_000);
        const f0 = await faceOf(q);
        if (f0?.simulator?.is !== "no-window")
          return {
            problems: [],
            staging: `Simulator.app showed every booted device (φQ read ${f0?.simulator?.is ?? "nothing"})`,
            recorded: true,
            seen: { quit },
          };
        await pickUp(q);
        await pressAct("SIM-SHOW-RUNNING", q, 2, "show");
        const word: (string | null)[] = [];
        for (let i = 0; i < 30; i += 1) {
          word.push((await faceOf(q))?.simulator?.is ?? null);
          await sleep(500);
        }
        const proof = await liveProven(q, 5_000);
        const shot = await shootDesk("pt-s3-show-running.png");
        await putDown();
        // a row that needs the shot dir FAILS without it (§2): red, never recorded away
        if (!shot)
          return {
            problems: [
              "SIM-SHOW-RUNNING: no VF_SMOKE_SHOT_DIR — the desk screenshot was not stored",
            ],
            seen: { quit, word, proof },
          };
        const problems = judgeLiveProven("SIM-SHOW-RUNNING", proof);
        return { problems, recorded: true, seen: { quit, word, proof } };
      } finally {
        // φQ's attachment reaped at once (the grace is read when armed): never inside SIM-GONE's count window (R5)
        await js("globalThis.__vfDesk.liveGrace(1000)");
        await remove(q);
        await sleep(1_500);
        await js("globalThis.__vfDesk.liveGrace(null)");
      }
    });

    await row("SIM-STOPPED", "MUST", async () => {
      // K1(c), the QUIT: `stopped` expected; `off` (the quit shut P down) RECORDED, the stopped face unwitnessed
      const staged0 = await ensure(1, "Booted");
      if (staged0 !== null) return { problems: [], staging: staged0 };
      pane ??= await placePane(0);
      await away();
      const proof0 = await bringLive("SIM-STOPPED", p, 1, nonce());
      const capNow = await js<number | null>("globalThis.__vfDesk.liveCap()");
      await js("globalThis.__vfDesk.liveCap(1)");
      await view([pane, p]);
      await sleep(1_500);
      const paneRested = (await faceOf(pane))?.rested === true;
      const phoneAlive = (await faceOf(p))?.alive === true;
      // φP LIVE-PROVEN, judged before any quit is spent: red, never recorded away; then the cap's staging (R-1)
      const unmet = stoppedBeforeQuit({ proof0, paneRested, phoneAlive });
      if (unmet !== null) {
        await js(`globalThis.__vfDesk.liveCap(${capNow ?? 6})`);
        return { ...unmet, seen: { proof0, paneRested, phoneAlive } };
      }
      const wakes0 = (await stats())?.wakes ?? 0;
      const quit = await quitApp();
      let wakes1 = wakes0;
      let paneAlive = false;
      let shot = false;
      const paneK = pane; // narrowed here, not in a closure
      // the word SETTLED against P's state before anything is judged or pressed; `off` is recorded, never pressed (T4)
      const said = await stoppedWord({
        word: async () => (await faceOf(p))?.simulator?.is ?? null,
        state: async () => (await doorAct("state", 1)).state,
        now: () => Date.now(),
        sleep,
        aftermath: async () => {
          await sleep(1_500);
          wakes1 = (await stats())?.wakes ?? 0;
          paneAlive = (await faceOf(paneK))?.alive === true;
          shot = await shootDesk("pt-s3-stopped.png");
        },
        retry: async () => {
          await pickUp(p);
          // the word re-read in hand, right before the press: a face gone `off` since the settle is never pressed
          const reread = (await faceOf(p))?.simulator?.is ?? null;
          if (reread !== "stopped") {
            await putDown();
            return { reread };
          }
          const before = calls();
          await pressAct("SIM-STOPPED", p, 1, "retry");
          const proof = await liveProven(p);
          await putDown();
          say(`SMOKE_PHONE_RETRY ${JSON.stringify({ before, after: calls() })}`);
          return { proof };
        },
      });
      await js(`globalThis.__vfDesk.liveCap(${capNow ?? 6})`);
      const stoppedSeen: StoppedSeen = {
        proof0,
        quit,
        word: said.word,
        reads: said.reads,
        moved: said.moved,
        stateP: said.stateP,
        wakes: [wakes0, wakes1],
        paneAlive,
        retry: said.retry,
        shot,
      };
      const j = judgeStopped(stoppedSeen);
      const finding = j.recorded ? j.staging : null;
      if (finding !== null)
        say(`SMOKE_PHONE_FINDING ${JSON.stringify({ row: "SIM-STOPPED", finding })}`);
      return {
        problems: j.problems,
        recorded: j.recorded,
        staging: j.staging,
        seen: { ...stoppedSeen, finding },
      };
    });

    await row("SIM-ATTACH", "MUST", async () => {
      const staged0 = await ensure(3, "Booted");
      if (staged0 !== null) return { problems: [], staging: staged0 };
      // φA's attachment to R, released at ⌘Z, reaped at once: never warm on R's session in SIM-GONE (R5)
      await js("globalThis.__vfDesk.liveGrace(1000)");
      const a = await placePhone("φA", 4, typeOf(3), false);
      try {
        await view([a]);
        const e = await entityOf(a);
        const at = await placeOf(a);
        if (e === null || at === null) throw new Error("φA left the board");
        const off = await deskAt();
        await ownInput();
        await press({ x: off.left + at.cx, y: off.top + at.cy });
        const act = (id: string): string =>
          `[data-selection-bar] .vf-bar-row [data-act="act:${id}"]`;
        await until(
          "the bar's Simulator settings",
          5_000,
          `document.querySelector(${JSON.stringify(act("simulator-settings"))}) !== null && document.querySelector("[data-selection-bar]")?.getAttribute("data-shown") === "true"`,
        );
        const props = async (): Promise<Record<string, unknown>> =>
          (await objectsOf(PHONE.type)).find((o) => o.key === a)?.props ?? {};
        const gate = await door.row("SIM-ATTACH", "press", {
          act: "attach",
          device: env.runId === null ? "" : ownName(env.runId, 3),
        });
        if (gate.stop !== null)
          throw new PhoneStop(`SIM-ATTACH: the door's attach gate: ${gate.stop}`);
        await h.pressSelector(act("simulator-settings"));
        // track OM, OM-2 (2026-11-25): the act picks the phone up, and its settings rise as a sheet on its glass
        const sheet = "dialog.vf-sim-setup[open][data-held]";
        const pill = (name: string): string => `${sheet} [data-pill="${name}"]`;
        const rowOf = (name: string, value: string): string =>
          `${sheet} [data-list="${name}"] [role="menuitemradio"][data-value=${JSON.stringify(value)}]`;
        const pillValue = (name: string): Promise<string | null> =>
          js<string | null>(
            `document.querySelector(${JSON.stringify(pill(name))})?.getAttribute("data-value") ?? null`,
          );
        // in hand and settled: the sheet travels with the phone, so its pills are pressed once it stands still
        await until(
          "the phone in hand",
          10_000,
          `(() => { const h = globalThis.__vfDesk.held(); return h !== null && h.entity === ${e} && h.frame?.settled === true; })()`,
        );
        await until(
          "the held sheet's installed simulator configurations",
          10_000,
          `document.querySelector(${JSON.stringify(pill("runtime"))})?.disabled === false`,
        );
        /** A press on the sheet as a person makes it: what is pressed first brought into the sheet's own view (the sheet
         * scrolls where the phone's screen is short), never by scrolling anything else. */
        const pressSheet = async (selector: string): Promise<void> => {
          await js(`(() => {
            const el = document.querySelector(${JSON.stringify(selector)});
            const box = el?.closest("dialog");
            if (!el || !box) return;
            const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
            if (r.top < b.top) box.scrollTop -= b.top - r.top;
            else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
          })()`);
          await sleep(100);
          await h.pressSelector(selector);
        };
        /** A value chosen as a person chooses it: its pill pressed, its list open in the sheet, its row pressed. */
        const choose = async (name: string, value: string): Promise<boolean> => {
          if ((await pillValue(name)) === value) return true;
          await pressSheet(pill(name));
          try {
            await until(
              `the sheet's ${name} list`,
              5_000,
              `document.querySelector(${JSON.stringify(`${sheet} [data-list="${name}"]`)})?.hidden === false`,
            );
          } catch {
            return false;
          }
          if (
            !(await js<boolean>(
              `document.querySelector(${JSON.stringify(rowOf(name, value))}) !== null`,
            ))
          )
            return false;
          await pressSheet(rowOf(name, value));
          return (await pillValue(name)) === value;
        };
        const selected =
          (await choose("runtime", env.runtime)) && (await choose("model", typeOf(3)));
        if (!selected) throw new PhoneStop("The fixture model and iOS version are unavailable");
        await pressSheet(`${sheet} button[type="submit"]`);
        await sleep(1_000);
        const bound = bindingRead((await props())["binding"]);
        const onBoard = bindingRead(
          (await objectsOf(PHONE.type)).find((o) => o.key === a)?.board["binding"],
        );
        // the sheet closed and the phone stays in hand: Esc puts it down (a second Esc where the first only took the focus
        // back to the desk), and the selection bar stands over it again
        if (!(await putDown()) && !(await putDown()))
          throw new Error("SIM-ATTACH: the phone stayed in hand after its sheet closed");
        await undoKey();
        await sleep(800);
        const undone = bindingRead((await props())["binding"]);
        // FINISH, a choice (track OM, OM-2): the bar's swatch pill, a row of another finish, one undo step
        const finishPill =
          '[data-selection-bar] [data-face-row="selection"] [data-act="act:finish"]';
        const finishList = '[data-selection-bar][data-open] .vf-bar-list[data-choices="finish"]';
        const finishShown = `document.querySelector(${JSON.stringify(finishPill)}) !== null && document.querySelector("[data-selection-bar]")?.getAttribute("data-shown") === "true"`;
        if (!(await js<boolean>(finishShown))) {
          const again = await placeOf(a);
          if (again === null) throw new Error("φA left the board");
          await press({ x: off.left + again.cx, y: off.top + again.cy });
        }
        await until("the bar's Finish", 5_000, finishShown);
        const finish0 = (await props())["finish"];
        await h.pressSelector(finishPill);
        /** A row of the list settled where it stands (the rows fade and rise in, nearest first). */
        const settled = (selector: string): string =>
          `(() => { const r = document.querySelector(${JSON.stringify(selector)}); return r !== null && getComputedStyle(r).opacity === "1"; })()`;
        await until("the finish list", 5_000, settled(`${finishList} [role="menuitemradio"]`));
        const otherFinish = await js<string | null>(
          `document.querySelector(${JSON.stringify(`${finishList} [role="menuitemradio"]:not([aria-checked="true"])`)})?.getAttribute("data-row") ?? null`,
        );
        if (otherFinish === null)
          throw new PhoneStop("SIM-ATTACH: the fixture model has one finish");
        const finishRow = `${finishList} [data-row=${JSON.stringify(otherFinish)}]`;
        await until("the finish row", 5_000, settled(finishRow));
        await h.pressSelector(finishRow);
        await until(
          "the finish list folded",
          5_000,
          `document.querySelector("[data-selection-bar]")?.hasAttribute("data-open") === false`,
        );
        await sleep(800);
        const finish1 = (await props())["finish"];
        await undoKey();
        await sleep(800);
        const seen: AttachSeen = {
          bound,
          undone,
          board: onBoard,
          finish: {
            before: finish0,
            after: finish1,
            undone: (await props())["finish"],
            taken: otherFinish.replace(/^choice:/u, ""),
          },
          want: { deviceType: typeOf(3), runtime: env.runtime },
        };
        await keyPress("Escape");
        return { problems: judgeAttach(seen), seen };
      } finally {
        await remove(a);
        await sleep(1_500);
        await js("globalThis.__vfDesk.liveGrace(null)");
      }
    });

    await row("SIM-GONE", "MUST", async () => {
      if (r === "") return { problems: [], staging: "φR was never laid (SIM-SHOW-FRESH)" };
      // Show on a FRESH launch: SIM-STOPPED's Try again left Simulator.app up, and Show over a running app is
      // SIM-SHOW-RUNNING's may-be-red case, outside this row's Proves (R5)
      const running = quitStaging(await quitApp());
      if (running !== null) return { problems: [], staging: running };
      await js("globalThis.__vfDesk.liveGrace(1000)");
      const proof = await bringLive("SIM-GONE", r, 3, nonce());
      const now = (): { runtimes: number; sessions: number; active: number } => ({
        runtimes: d.custody()?.runtimes ?? 0,
        sessions: census()?.sessions ?? 0,
        active: census()?.helper?.activeSessions ?? 0,
      });
      // `before` read only once main's counts hold still (an earlier row's attachment reaping mid-window would move
      // them by more than the one this row removes)
      let before = now();
      for (let i = 0; i < 8; i += 1) {
        await sleep(1_000);
        const again = now();
        const same =
          again.runtimes === before.runtimes &&
          again.sessions === before.sessions &&
          again.active === before.active;
        before = again;
        if (same) break;
      }
      const t0 = Date.now();
      await remove(r);
      let closedMs: number | null = null;
      while (Date.now() - t0 < 3_000) {
        if ((await faceOf(r)) === null) {
          closedMs = Date.now() - t0;
          break;
        }
        await sleep(50);
      }
      let after = now();
      const deadline = Date.now() + 8_000;
      while (
        Date.now() < deadline &&
        (after.runtimes >= before.runtimes ||
          after.sessions >= before.sessions ||
          after.active >= before.active)
      ) {
        await sleep(250);
        after = now();
      }
      await js("globalThis.__vfDesk.liveGrace(null)");
      const seen: GoneSeen = {
        proof,
        closedMs,
        before,
        after,
        state: (await doorAct("state", 3)).state,
      };
      return { problems: judgeGone(seen), seen };
    });

    await row("SIM-RATE", "OBSERVATION", async () => {
      // P12: arrivals a second with /motion — numbers that stand only on a timing host (PM-WINDOW): never here
      await bringLive("SIM-RATE", p, 1, nonce());
      const a = (await deviceShot(1, `sim-rate-a-${nonce()}.png`, null)).shot;
      await sleep(250);
      const b = (await deviceShot(1, `sim-rate-b-${nonce()}.png`, null)).shot;
      const moving = a !== null && b !== null && gridsDiffer(a.grid, b.grid);
      const rate = async (): Promise<number> => {
        const a0 = (await faceOf(p))?.arrivals ?? 0;
        await sleep(3_000);
        return Math.round((((await faceOf(p))?.arrivals ?? 0) - a0) / 3);
      };
      const near = await rate();
      await zoomFar(p);
      const far = await rate();
      await view([p]);
      await pickUp(p);
      const inHand = await rate();
      await putDown();
      return {
        problems: [],
        recorded: true,
        void: moving ? null : "two device screenshots 250 ms apart do not differ",
        seen: {
          perSecond: { inHand, near, far },
          asked: { inHand: PHONE.fps.focused, near: PHONE.fps.near, far: PHONE.fps.far },
          host: "not a timing host",
        },
      };
    });

    await row("SIM-SHARE", "NICE", async () => {
      await bringLive("SIM-SHARE", p, 1, nonce());
      const before = {
        sessions: census()?.sessions ?? 0,
        active: census()?.helper?.activeSessions ?? 0,
      };
      const p2 = await placePhone("φP2", 5, typeOf(1));
      try {
        await view([p, p2]);
        await liveProven(p2);
        const faces = await js<number>(
          `(globalThis.__vfDesk.live()?.faces ?? []).filter((f) => (f.key === ${JSON.stringify(p)} || f.key === ${JSON.stringify(p2)}) && f.alive).length`,
        );
        const after = {
          sessions: census()?.sessions ?? 0,
          active: census()?.helper?.activeSessions ?? 0,
        };
        const out: string[] = [];
        if (after.sessions !== before.sessions || after.active !== before.active)
          out.push(
            `SIM-SHARE: two phones on one device moved main's sessions ${JSON.stringify(before)} → ${JSON.stringify(after)}`,
          );
        if (faces !== 2) out.push(`SIM-SHARE: ${faces} of the two faces alive under the cap`);
        return { problems: out, seen: { before, after, faces } };
      } finally {
        await remove(p2);
      }
    });

    await row("SIM-REBIND", "NICE", async () => {
      await bringLive("SIM-REBIND", p, 1, nonce());
      const off = await ensure(2, "Shutdown");
      if (off !== null) return { problems: [], staging: off };
      await js("globalThis.__vfDesk.liveGrace(1000)");
      const before = census()?.sessions ?? 0;
      const e = await entityOf(p);
      await js(
        `globalThis.__vfDesk.writeProps(${e}, ${JSON.stringify({ model: typeOf(2), binding: { deviceType: typeOf(2), runtime: env.runtime } })})`,
      );
      const stills: (number | null)[] = [];
      for (let i = 0; i < 10; i += 1) {
        stills.push((await faceOf(p))?.still ?? null);
        await sleep(200);
      }
      await sleep(3_000);
      const after = census()?.sessions ?? 0;
      await js(
        `globalThis.__vfDesk.writeProps(${e}, ${JSON.stringify({ model: typeOf(1), binding: { deviceType: typeOf(1), runtime: env.runtime } })})`,
      );
      await js("globalThis.__vfDesk.liveGrace(null)");
      const out: string[] = [];
      if (stills.some((s) => s !== null))
        out.push("SIM-REBIND: rebound to Q the phone showed a still (R15: never P's)");
      if (after !== before - 1)
        out.push(`SIM-REBIND: P's session was not released after the grace (${before} → ${after})`);
      return { problems: out, seen: { stills, sessions: [before, after] } };
    });

    await noUdidRow();
  }

  // ── L3 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  async function costRows(): Promise<void> {
    await row("SIM-COST", "OBSERVATION", async () => {
      // P13: RECORDED, never a gate; the stage samples the helper, Simulator.app and the device by pid beside it
      const benchmark = d.env["VF_PHONE_WINDOW_BENCHMARK"] === "1";
      const p = await placePhone("φP", 0, typeOf(1));
      const booted = await ensure(1, "Booted");
      if (booted !== null) {
        if (benchmark) throw new Error(booted);
        return { problems: [], staging: booted, recorded: true };
      }
      const shown = await doorAct("show-app", 1);
      await sleep(3_000);
      const band = nonce();
      let page = await openProven(1, "/motion", band);
      // A fresh Safari sometimes finishes launching after simctl openurl times out.
      if (benchmark) {
        for (let retry = 0; retry < 2 && (page.opened === "failed" || page.loaded === 0); retry++) {
          await sleep(2000);
          page = await openProven(1, "/motion", band);
        }
      }
      const unproven = stimulusStaging([page]);
      if (benchmark && unproven !== null) throw new Error(unproven);
      if (unproven !== null)
        return {
          problems: [],
          staging: unproven,
          recorded: true,
          seen: { shown: shown.state, page },
        };
      if (benchmark) {
        const { simulatorBenchmark } = await import("./simulator-browser-benchmark");
        const bench = simulatorBenchmark(d, h, p, typeOf(1), env.runtime, frames);
        await view([p]);
        const live = await liveProven(p);
        const problems = judgeLiveProven("SIM-COST phone alone", live);
        if (problems.length) return { problems, seen: live };
        const framebufferStarts = census()?.helper?.simulatorFramebufferStarts ?? 0;
        if (d.env["VF_SIMULATOR_FRAMEBUFFER"] !== "0" && framebufferStarts === 0)
          throw new Error("Native helper did not confirm a direct simulator framebuffer session");
        const device = (await faceOf(p))?.simulator?.name ?? null;
        if (!env.runId || !isOwnDevice(device, env.runId, 1))
          throw new Error("The phone is not showing the staged device");
        const color = bandColour(band);
        let first: Measure | null = null;
        let coverage = 0;
        let moving = false;
        const proofDeadline = Date.now() + 8_000;
        while (Date.now() < proofDeadline) {
          const shot = await glassOf(p, false, color);
          if (shot && shot.px > 0 && shot.band >= BAND_FLOOR * shot.px) {
            first ??= shot;
            coverage = shot.band / shot.px;
            if (gridsDiffer(first.grid, shot.grid)) {
              moving = true;
              break;
            }
          }
          await sleep(310);
        }
        await shootDesk("simulator-motion-proof.png");
        say(
          `PHONE_BENCH_STIMULUS ${JSON.stringify({ loaded: page.loaded, firstCoverage: first ? first.band / first.px : null, coverage, moving })}`,
        );
        if (!moving)
          throw new Error(
            "The loaded test page's identifying band and motion were not both visible on the canvas",
          );
        const use = async (key: string | null) => {
          const entity = key === null ? null : await entityOf(key);
          if (key !== null && entity === null) throw new Error("Benchmark object disappeared");
          if (!(await js(`globalThis.__vfFieldSmoke.useWidget(${entity})`))) {
            throw new Error("The desk refused its Open or Done operation");
          }
          await until(
            "the benchmark pose to settle",
            10_000,
            entity === null
              ? "globalThis.__vfDesk.held() === null"
              : `globalThis.__vfDesk.held()?.entity === ${entity} && globalThis.__vfDesk.held()?.frame?.settled === true`,
          );
        };
        await js("globalThis.__vfDesk.liveGrace(1000)");
        const phoneEntity = await entityOf(p);
        if (phoneEntity === null) throw new Error("Missing phone for the matched controls");
        const bind = async (deviceType: string, runtime: string) => {
          const props = JSON.stringify({ binding: { deviceType, runtime } });
          if (!(await js(`globalThis.__vfDesk.writeProps(${phoneEntity}, ${props})`))) {
            throw new Error("Failed to change the benchmark phone's binding");
          }
        };
        const releasePhone = async () => {
          await bind("", "");
          await until(
            "the unbound phone to release its face",
            15_000,
            `!globalThis.__vfDesk.live().faces.some(f => f.key === ${JSON.stringify(p)})`,
          );
          const deadline = Date.now() + 15_000;
          while ((census()?.helper?.activeSessions ?? 0) !== 0) {
            if (Date.now() >= deadline)
              throw new Error("SCK continued running for an unbound phone");
            await sleep(150);
          }
        };
        const verifySettledPhone = async (mixed = false) => {
          const stillBand = nonce();
          const page = await openProven(1, "/still", stillBand);
          const issue = stimulusStaging([page]);
          if (issue) throw new Error(issue);
          const until = Date.now() + 8000;
          while (Date.now() < until) {
            const shot = await glassOf(p, false, bandColour(stillBand));
            if (shot && shot.px > 0 && shot.band / shot.px >= BAND_FLOOR) {
              bench.recordStillCoverage(shot.band / shot.px, mixed);
              return;
            }
            await sleep(200);
          }
          throw new Error("The final static page did not reach the phone texture");
        };
        const rebindPhone = async () => {
          await bind(typeOf(1), env.runtime);
          const resume = judgeLiveProven("SIM-COST phone rebound", await liveProven(p));
          if (resume.length) throw new Error(resume.join(", "));
        };
        try {
          await bench.measure("phone-alone-rest", null, null);
          await use(p);
          await bench.measure("phone-alone-held", null, "phone");
          await use(null);
          const pane = await placePane(0, bench.pageUrl, 48);
          await view([p, pane]);
          await bench.attachBrowser(pane);
          const comparePreviews = async (afterPickup: boolean) => {
            if (d.env["VF_PHONE_COMPARE_PREVIEW_PACING"] !== "1") return;
            const order = afterPickup ? [false, true, true, false] : [true, false, false, true];
            try {
              for (const [index, immediate] of order.entries()) {
                await js(`globalThis.__vfImmediatePreviews = ${immediate}; true`);
                await bench.measure(
                  `preview-${afterPickup ? "returned" : "initial"}-${index + 1}-${immediate ? "immediate" : "batched"}`,
                  pane,
                  null,
                );
              }
            } finally {
              await js("delete globalThis.__vfImmediatePreviews");
            }
          };
          await comparePreviews(false);
          await bench.measure("both-rest", pane, null);
          await use(p);
          await bench.measure("phone-held-with-browser", pane, "phone");
          await use(null);
          await view([p, pane]);
          await use(pane);
          await bench.measure("browser-held-with-phone", pane, "browser");
          await use(null);
          await view([p, pane]);
          await comparePreviews(true);
          await bench.measure("both-rest-again", pane, null);
          if (d.env["VF_PHONE_COMPARE_PREVIEW_PACING"] === "1") {
            await verifySettledPhone(true);
            const motion = await openProven(1, "/motion", nonce());
            const issue = stimulusStaging([motion]);
            if (issue) throw new Error(issue);
          }
          // Leave the view in place for a phone-only control at the mixed layout's exact zoom.
          await releasePhone();
          await bench.measure("browser-only-matched-rest", pane, null, false);
          await use(pane);
          await bench.measure("browser-only-held", pane, "browser", false);
          await use(null);
          await view([p, pane]);
          await rebindPhone();
          await remove(pane);
          await bench.waitForBrowserClose();
          await bench.measure("phone-alone-matched-rest", null, null);
          await verifySettledPhone();
          bench.complete();
          return {
            problems: [],
            recorded: true,
            seen: {
              live,
              bandCoverage: coverage,
              report: "shots/simulator-browser.json",
            },
          };
        } finally {
          bench.detachBrowser();
          await js("globalThis.__vfDesk.liveGrace(null)");
        }
      }
      const pane = await placePane(0);
      await view([pane, p]);
      const atRest = await liveProven(p);
      /** An 8 s window: the app's processes, the face's presents and arrivals, the desk's perf, rest and budget — R12: no
       * stream texture charged to it (no `live <key>` row of the phone's). */
      const sample = async (): Promise<unknown> => {
        const m0 = d.metrics();
        const f0 = await faceOf(p);
        await sleep(8_000);
        const f1 = await faceOf(p);
        const budget = await js<unknown>("globalThis.__vfDesk.budget()");
        return {
          metrics: [m0, d.metrics()],
          presented: (f1?.presented ?? 0) - (f0?.presented ?? 0),
          arrivals: (f1?.arrivals ?? 0) - (f0?.arrivals ?? 0),
          perf: await js("globalThis.__vfDesk.perf()"),
          rest: await js("globalThis.__vfDesk.rest()"),
          budget,
          streamCharged: JSON.stringify(budget).includes(`live ${p}`),
        };
      };
      const rest = await sample();
      await pickUp(p);
      const inHand = await liveProven(p);
      const held = await sample();
      await putDown();
      return {
        problems: [],
        recorded: true,
        seen: { shown: shown.state, atRest, inHand, rest, held },
      };
    });
  }
}
