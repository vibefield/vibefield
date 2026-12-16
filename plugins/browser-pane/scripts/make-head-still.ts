// THE COMMITTED HEADS' MAKER (PT-1 ruling 8) — run once, by hand, when what a still's head says changes:
//
//   pnpm --filter @vibefield/plugin-browser-pane exec tsx scripts/make-head-still.ts && pnpm exec biome format --write plugins/browser-pane/src/head-still.gen.ts
//
// It draws each head a Node still shows with the product's own `drawHead` (head-canvas.ts) on a Node canvas
// (`@napi-rs/canvas` — Skia, this package's devDependency and nothing it ships) and writes the runs to
// src/head-still.gen.ts. Its bytes are this machine's fonts' — Skia answers the head's system stack with the platform's
// sans (the product's Chromium answers it with the system UI font) — so, like a still's golden, the file is blessed on
// one host and never re-made over by another; say so in the commit that re-makes it.
//
// WO-5 (2026-11-27): and the COVERED pane's (the playground's `covered` state, a pane on a desktop it does not live on): its
// head, whose capsule says nothing, and its film's readout, by day and by night (`STILL_NOTICES`, the product's own
// `drawReadout`).

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import { kindPalette, type LiveInfo } from "@vibefield/plugin-sdk/desk";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { COVERED_HOME } from "../playground/services";
import { cutOf, DEFAULT_DEVICE, type Device, deviceById } from "../src/devices";
import { bandDensity, bandFor, type HeadBadge, headKey, headStateOf } from "../src/head";
import { badgeMasks, drawHead, type HeadContext, headBitmap } from "../src/head-canvas";
import { packRuns } from "../src/head-still";
import { SAMPLE_URL } from "../src/ids";
import { shapeOf } from "../src/law";
import { coveredReadout, noticeScale, type ReadoutSpec, readoutKey } from "../src/notice";
import { drawReadout, type NoticeContext, noticeBytes } from "../src/notice-canvas";
import { paneLook } from "../src/theme";

/** The still's density: zoom 1 at dpr 2 (the playground's `STILL_DPR`). */
const STILL_ZOOM_DPR = 2;

/** The heads a still draws: the default pane and a phone's with no address yet (PK-3: the playground's `default`, and every
 * state that keeps a new pane's address), the default pane on a file's address (the `film` state) — and (PT-2) the default
 * pane on a live page, its words the face's (the playground's `live` state: playground/live.ts says its address) — and
 * (BP-S5a) the default pane with no address wearing a browser profile's badge (the playground's `badge` state: its
 * playground/services.ts lends "Work", in violet), its name's masks committed with it. */
const LIVE_URL = "https://live.example/reader";
const FILM_URL = "file:///notes.html";
const HEADS: readonly {
  readonly device: Device;
  readonly url: string;
  readonly info?: LiveInfo;
  readonly badge?: HeadBadge;
  readonly what: string;
}[] = [
  { device: DEFAULT_DEVICE, url: SAMPLE_URL, what: "the default pane with no address yet" },
  { device: DEFAULT_DEVICE, url: FILM_URL, what: "the default pane on a file's address" },
  {
    device: deviceById("phone") as Device,
    url: SAMPLE_URL,
    what: "a phone's pane with no address yet",
  },
  {
    device: DEFAULT_DEVICE,
    url: LIVE_URL,
    info: { address: LIVE_URL },
    what: "the default pane on a live page",
  },
  {
    device: DEFAULT_DEVICE,
    url: SAMPLE_URL,
    badge: { text: "Work", color: "violet" },
    what: "the default pane with no address yet, wearing a badge",
  },
];

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64");

const canvas = createCanvas(1, 1);
const ctx = canvas.getContext("2d") as unknown as HeadContext;

const rows: string[] = [];
let total = 0;
for (const { device, url, info, badge, what } of HEADS) {
  // the size a document holds for the device (a new pane's, a device switch's) — what a still spawns, so the keys agree
  const S = shapeOf(cutOf(device), device);
  for (const interactive of [false, true]) {
    const st = headStateOf(url, S, info, null, undefined, false, { interactive, badge });
    const tpu = bandDensity(S, bandFor(STILL_ZOOM_DPR));
    const drawn = drawHead(canvas, ctx, S, st, tpu, null);
    const { width, height } = drawn;
    const plain = headBitmap(ctx, width, height);
    // BP-S5a: a badge's name's masks in the engraving rows' colour, and where it lies
    const bm = drawn.badge === undefined ? plain : badgeMasks(canvas, ctx, S, plain, drawn.badge);
    const engraving = base64(packRuns(bm.bytes, 0, width * bm.h, [3]));
    const print = base64(packRuns(bm.bytes, bm.at * width, width * height, [0, 1, 2, 3]));
    const masks =
      bm.badge === undefined ? "" : base64(packRuns(bm.bytes, 0, width * bm.h, [0, 1, 2]));
    total += engraving.length + print.length + masks.length;
    const worn =
      bm.badge === undefined
        ? ""
        : `\n    masks:\n      ${JSON.stringify(masks)},\n    badge: ${JSON.stringify(bm.badge)},`;
    rows.push(
      `  // ${what}: ${width} × ${height} texels at ${tpu} a world unit\n  {\n    key: ${JSON.stringify(headKey(S, st, tpu))},\n    width: ${width},\n    height: ${height},\n    h: ${bm.h},\n    at: ${bm.at},\n    engraving:\n      ${JSON.stringify(engraving)},\n    print:\n      ${JSON.stringify(print)},${worn}\n  },`,
    );
    console.log(
      `${what}${interactive ? " (in hand)" : ""}: ${width} × ${height}, ${engraving.length + print.length + masks.length} base64 characters`,
    );
  }
}

// WO-5 — the covered pane's head (the default pane's cut): one head, never interactive (a covered pane is never in hand)
{
  const S = shapeOf(cutOf(DEFAULT_DEVICE), DEFAULT_DEVICE);
  const st = headStateOf("", S, undefined, null, undefined, false, { covered: true });
  const tpu = bandDensity(S, bandFor(STILL_ZOOM_DPR));
  const { width, height } = drawHead(canvas, ctx, S, st, tpu, null);
  const bm = headBitmap(ctx, width, height);
  const engraving = base64(packRuns(bm.bytes, 0, width * bm.h, [3]));
  const print = base64(packRuns(bm.bytes, bm.at * width, width * height, [0, 1, 2, 3]));
  total += engraving.length + print.length;
  rows.push(
    `  // WO-5: the default pane covered (it lives on another desktop): ${width} × ${height} texels at ${tpu} a world unit\n  {\n    key: ${JSON.stringify(headKey(S, st, tpu))},\n    width: ${width},\n    height: ${height},\n    h: ${bm.h},\n    at: ${bm.at},\n    engraving:\n      ${JSON.stringify(engraving)},\n    print:\n      ${JSON.stringify(print)},\n  },`,
  );
  console.log(`the default pane covered: ${width} × ${height}`);
}

// WO-5 — its film's readout, by day and by night (one entry a key: one ink draws both where the two inks agree)
const readouts = new Map<string, ReadoutSpec>();
for (const palette of [productPalette.light, productPalette.dark]) {
  const [r, g, b] = paneLook(kindPalette(palette)).notice;
  const S = shapeOf(cutOf(DEFAULT_DEVICE), DEFAULT_DEVICE);
  const spec: ReadoutSpec = {
    viewport: S.viewport,
    scale: noticeScale(S.viewport),
    readout: coveredReadout(COVERED_HOME),
    ink: `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`,
  };
  readouts.set(readoutKey(spec), spec);
}
const notices: string[] = [];
const noticeCanvas = createCanvas(1, 1);
const noticeCtx = noticeCanvas.getContext("2d") as unknown as NoticeContext;
for (const [key, spec] of readouts) {
  const drawn = drawReadout(noticeCanvas, noticeCtx, spec);
  const bytes = noticeBytes(noticeCtx, drawn.width, drawn.height);
  const runs = base64(packRuns(bytes, 0, drawn.width * drawn.height, [0, 1, 2]));
  total += runs.length;
  notices.push(
    `  // WO-5: the covered pane's readout, "${spec.readout.name} ${spec.readout.verb}" over "${spec.readout.caption}", in the notice ink: ${drawn.width} × ${drawn.height} texels\n  {\n    key: ${JSON.stringify(key)},\n    width: ${drawn.width},\n    height: ${drawn.height},\n    block: ${JSON.stringify(drawn.block)},\n    runs:\n      ${JSON.stringify(runs)},\n  },`,
  );
  console.log(`the covered pane's readout (${spec.ink}): ${drawn.width} × ${drawn.height}`);
}

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "head-still.gen.ts");
writeFileSync(
  out,
  `// GENERATED by scripts/make-head-still.ts — the committed heads a Node still draws (head-still.ts). Do not edit.
import type { StillHead, StillNotice } from "./head-still";

export const STILL_HEADS: readonly StillHead[] = [
${rows.join("\n")}
];

export const STILL_NOTICES: readonly StillNotice[] = [
${notices.join("\n")}
];
`,
);
console.log(`wrote ${out} — ${total} base64 characters`);
