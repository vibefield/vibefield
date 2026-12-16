// BP-S5a (2026-11-27) — A BROWSER PROFILE'S BADGE in the pane's glass (BP-D20 A, the lit capsule; DESIGN.md §8 "A pane's
// browser profile"): where the head lays it — leading the centred address group at rest, outside the capsule's left end in
// hand, leading the field on a narrow head — its name cut past 28 mm, its masks in the raster's engraving rows, its place
// and light in the record, its rect on the desk, and where it comes from (a host's service, by the pane's durable key). A
// head with no badge is the head it was: the same key, the same layout. No GPU and no DOM: the head is drawn on a context
// that measures every letter at half its size (a Node canvas is the head maker's alone — imports.test.ts).

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BROWSER_PROFILES,
  type BrowserProfiles,
  DEFAULT_GRID,
  type Entity,
  kindPalette,
  lampOf,
  type ObjectContext,
} from "@vibefield/plugin-sdk/desk";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it, vi } from "vitest";
import lent from "../playground/services";
import {
  BADGE_MASK_MARGIN,
  BADGE_PALETTE,
  type BadgePlace,
  BROWSER,
  BROWSER_PANE_PALETTE,
  badgeMasks,
  badgeOf,
  badgeRect,
  bandDensity,
  bandFor,
  bandLayout,
  browserPaneKind,
  cutOf,
  deviceById,
  drawHead,
  glowReach,
  HEAD_RASTER,
  type HeadBitmap,
  type HeadContext,
  type HeadRaster,
  type HeadState,
  headKey,
  headStateOf,
  lightOf,
  MM,
  PANE_BADGES,
  PANE_SIZE,
  type PaneBadges,
  type PaneGeometry,
  type PaneInstance,
  PROMPT,
  packRuns,
  paneFinish,
  paneLook,
  paneUniformValues,
  paneValues,
  pointAt,
  resolvePane,
  SAMPLE_URL,
  type StillHead,
  seen,
  shapeOf,
  stillBadge,
  stillHead,
  stillSplit,
  unpackHead,
} from "../src";
import { createPaneLocal } from "../src/local";

const device = (id: string) => {
  const d = deviceById(id);
  if (!d) throw new Error(id);
  return d;
};
const shape = (id: string) => shapeOf(cutOf(device(id)), device(id));
const WORK = { text: "Work", color: "violet" } as const;

/** The address the layout's heads say: a secure site with no face (no favicon), printed by its host — its lock and words
 * are the address group a badge leads. */
const ADDRESS = "https://example.com/";
const HOST = "example.com";

/** A head's state at `ADDRESS`, at rest or in hand, wearing `badge` (or none). */
const stateOf = (
  id: string,
  badge?: { readonly text: string; readonly color: string },
  chrome: { readonly interactive?: boolean; readonly hint?: boolean } = {},
): HeadState =>
  headStateOf(ADDRESS, shape(id), undefined, null, undefined, false, { ...chrome, badge });

/**
 * A head's 2D context that measures each code point at half the font's size (`600 6.56px …` → 3.28 a letter), draws
 * nothing, and writes down what it was asked: the words written (where, in which font, cut or kept) and the rounded boxes
 * filled (cut away, or laid). `getImageData` answers a coverage the test lays.
 */
function fakeHead(coverage?: (x: number, y: number) => number) {
  const texts: { text: string; x: number; y: number; font: string; cut: boolean }[] = [];
  const boxes: { x: number; y: number; w: number; h: number; r: number; cut: boolean }[] = [];
  let box: { x: number; y: number; w: number; h: number; r: number } | undefined;
  const sizeOf = (font: string) => Number(/([\d.]+)px/.exec(font)?.[1] ?? 0);
  const ctx = {
    font: "10px sans-serif",
    globalCompositeOperation: "source-over",
    strokeStyle: "white",
    fillStyle: "white",
    lineCap: "round",
    lineJoin: "round",
    globalAlpha: 1,
    lineWidth: 1,
    textBaseline: "alphabetic",
    textAlign: "left",
    setTransform() {},
    clearRect() {},
    beginPath() {
      box = undefined;
    },
    moveTo() {},
    lineTo() {},
    stroke() {},
    roundRect(x: number, y: number, w: number, h: number, r: number) {
      box = { x, y, w, h, r };
    },
    fill() {
      if (box) boxes.push({ ...box, cut: ctx.globalCompositeOperation === "destination-out" });
    },
    arc() {},
    ellipse() {},
    closePath() {},
    measureText: (s: string) => ({ width: [...s].length * sizeOf(ctx.font) * 0.5 }),
    fillText(text: string, x: number, y: number) {
      texts.push({
        text,
        x,
        y,
        font: ctx.font,
        cut: ctx.globalCompositeOperation === "destination-out",
      });
    },
    save() {},
    restore() {},
    clip() {},
    drawImage() {},
    getImageData(x: number, y: number, w: number, h: number) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++)
          data[(j * w + i) * 4 + 3] = (coverage?.(x + i, y + j) ?? 0) * 255;
      return { data };
    },
  };
  return { ctx: ctx as unknown as HeadContext, texts, boxes, canvas: { width: 1, height: 1 } };
}

/** The head of `id` drawn at the still's band, wearing `badge` (or none), at rest or in hand. */
function drawn(
  id: string,
  badge?: { readonly text: string; readonly color: string },
  chrome: { readonly interactive?: boolean; readonly hint?: boolean } = {},
  st: HeadState = stateOf(id, badge, chrome),
) {
  const S = shape(id);
  const f = fakeHead();
  const out = drawHead(f.canvas, f.ctx, S, st, bandDensity(S, bandFor(2)), null);
  const host = f.texts.find((t) => t.text !== badge?.text && !t.text.endsWith("1280 × 800"));
  return { S, L: bandLayout(S), out, ...f, host };
}

/** DESIGN.md §8's numbers (mm): the name at 2.5 mm; padded 1.6 mm on the dot's side and 1.9 mm on the other; the dot 1.5 mm
 * across, 1.2 mm before the name; 1.15 mm from what it leads. */
const GAP = 1.15 * MM;
/** A letter of the badge's name as the fake measures it: half its size. */
const LETTER = 2.5 * MM * 0.5;
/** The badge's width around a name of `n` letters: its pads, its dot and the dot's gap, and the name. */
const widthOf = (n: number) => (1.6 + 1.5 + 1.2 + 1.9) * MM + n * LETTER;

describe("no badge: the head is the head it was", () => {
  it("keeps its key — every committed head's key stands — and its key moves by the badge's name alone, never its light", () => {
    const S = shape("laptop");
    const tpu = bandDensity(S, bandFor(2));
    // a new pane's head (no address yet, PK-3), as committed for the stills
    const worn = (badge?: { readonly text: string; readonly color: string }) =>
      headKey(S, headStateOf(SAMPLE_URL, S, undefined, null, undefined, false, { badge }), tpu);
    const bare = worn();
    expect(bare).toBe("1396x58|2||false||false|false|false|1280x800");
    expect(stillSplit(bare)).toBeDefined();
    expect("badge" in stateOf("laptop")).toBe(false);
    expect(worn(WORK)).toBe(`${bare}|badge:Work`);
    expect(stillSplit(worn(WORK))).toBeDefined();
    expect(worn({ text: "Work", color: "aqua" })).toBe(`${bare}|badge:Work`);
    expect(headKey(S, stateOf("laptop", WORK), tpu)).toBe(
      `${headKey(S, stateOf("laptop"), tpu)}|badge:Work`,
    );
  });

  it("lays its address where it laid it — centred clear of nothing new — and answers no badge", () => {
    const { out, host, L, S } = drawn("laptop");
    expect(out.badge).toBeUndefined();
    const mm = MM;
    const left = L.address[0] - L.address[2] + 1.7 * mm;
    const right = L.address[0] + L.address[2] - 1.7 * mm;
    const lock = 1.95 * mm;
    const tw = [...HOST].length * 2.5 * mm * 0.5;
    expect(host?.x).toBeCloseTo(Math.max(left, (left + right) / 2 - (tw + lock) / 2) + lock, 9);
    expect(S.viewport).toEqual([1280, 800]);
  });
});

describe("PK-3 — a head with no address yet (and no badge): nothing cut at rest but the hover's hint", () => {
  /** The words a head of `id` with no address yet cuts, at rest, hovered or in hand (an empty one cuts nothing). */
  const words = (id: string, chrome: { readonly interactive?: boolean; readonly hint?: boolean }) =>
    drawn(
      id,
      undefined,
      chrome,
      headStateOf(SAMPLE_URL, shape(id), undefined, null, undefined, false, chrome),
    )
      .texts.map((t) => t.text)
      .filter((t) => t !== "");

  it("at rest: no address, no prompt, no size readout — on a wide head and a phone's", () => {
    expect(words("laptop", {})).toEqual([]);
    expect(words("phone", {})).toEqual([]);
  });

  it("hovered: the hint alone, in the address's empty place — centred, on a wide head as on a phone's", () => {
    for (const id of ["laptop", "phone"]) {
      const S = shape(id);
      const L = bandLayout(S);
      const st = headStateOf(SAMPLE_URL, S, undefined, null, undefined, false, { hint: true });
      const hint = drawn(id, undefined, { hint: true }, st).texts.filter((t) => t.text !== "");
      expect(
        hint.map((t) => t.text),
        id,
      ).toEqual(["Double-click to browse"]);
      // its words' middle is the capsule's (the fake measures a letter at half the font's size)
      const size = Number(/([\d.]+)px/.exec(hint[0]?.font ?? "")?.[1] ?? 0);
      const middle = (hint[0]?.x ?? 0) + ([..."Double-click to browse"].length * size * 0.5) / 2;
      const cx = L.compact ? 0 : L.address[0];
      expect(Math.abs(middle - cx), id).toBeLessThan(1e-6);
    }
    // a wide head WITH an address keeps its hint at its left, clear of the address
    const S = shape("laptop");
    const st = headStateOf("https://example.com/", S, undefined, null, undefined, false, {
      hint: true,
    });
    const texts = drawn("laptop", undefined, { hint: true }, st).texts.map((t) => t.text);
    expect(texts).toContain("Double-click to browse");
    expect(texts).toContain("example.com");
  });

  it("in hand: the capsule carries the prompt (and a wide head its size readout)", () => {
    expect(words("laptop", { interactive: true })).toEqual([PROMPT, "1280 × 800"]);
    // (a phone's capsule cuts it with … where it has not the room)
    const phone = words("phone", { interactive: true });
    expect(phone).toHaveLength(1);
    expect(PROMPT.startsWith((phone[0] ?? "").replace(/…$/u, ""))).toBe(true);
  });
});

describe("at rest the badge LEADS the centred address group (DESIGN.md §8)", () => {
  it("the group — badge, 1.15 mm, lock, host — is centred again; the badge's rect is the capsule's height, fully round", () => {
    const { out, host, L } = drawn("laptop", WORK);
    const b = out.badge;
    if (b === undefined) throw new Error("no badge laid");
    const w = widthOf(4);
    const left = L.address[0] - L.address[2] + 1.7 * MM;
    const right = L.address[0] + L.address[2] - 1.7 * MM;
    const lock = 1.95 * MM;
    const tw = [...HOST].length * 2.5 * MM * 0.5;
    const group = w + GAP + lock + tw;
    const x = (left + right) / 2 - group / 2;
    // its capsule: the address capsule's height (2 capH = 6.2 mm), its corner its half height, on the head's line
    expect(b.cap[0]).toBeCloseTo(x + w / 2, 9);
    expect(b.cap[1]).toBe(L.cy);
    expect(b.cap[2]).toBeCloseTo(w / 2, 9);
    expect(b.cap[3]).toBe(L.address[3]);
    expect(2 * b.cap[3]).toBeCloseTo(6.2 * MM, 9);
    // its dot 1.5 mm across, 1.6 mm in; its name 1.2 mm past the dot, at 2.5 mm and 600
    expect(b.dot[0]).toBeCloseTo(x + (1.6 + 0.75) * MM, 9);
    expect(b.dot[1]).toBeCloseTo(0.75 * MM, 9);
    expect(b.at[0]).toBeCloseTo(x + (1.6 + 1.5 + 1.2) * MM, 9);
    expect(b.text).toBe("Work");
    // the lock 1.15 mm after it, the host after the lock: the address keeps its words, moved right by half the badge
    expect(host?.text).toBe(HOST);
    expect(host?.x).toBeCloseTo(x + w + GAP + lock, 9);
    // it is not engraved: its name is no word of the head's raster (its masks are drawn apart)
    expect(drawn("laptop", WORK).texts.map((t) => t.text)).not.toContain("Work");
  });

  it("cuts the address with … to make room — where it fitted whole without one", () => {
    const S = shape("laptop");
    const L = bandLayout(S);
    // a host that fills the capsule's room with a letter to spare
    const room = 2 * L.address[2] - 3.4 * MM - 1.95 * MM;
    const letters = Math.floor(room / (2.5 * MM * 0.5)) - 1;
    const long = `${"a".repeat(letters - 4)}.com`;
    const at = (badge?: typeof WORK) =>
      drawn("laptop", badge, {}, { ...stateOf("laptop", badge), display: long }).texts.find((t) =>
        t.text.startsWith("a"),
      )?.text;
    expect(at()).toBe(long);
    const cut = at(WORK);
    expect(cut?.endsWith("…")).toBe(true);
    expect((cut?.length ?? 0) < long.length).toBe(true);
  });

  it("comes after the rest mark on a still's pane (the field starts past it)", () => {
    const st = { ...stateOf("laptop", WORK), rest: true as const };
    const resting = drawn("laptop", WORK, {}, st).out.badge;
    const plain = drawn("laptop", WORK).out.badge;
    // a group centred in a field 2.3 mm narrower on its left stands 1.15 mm further right
    expect((resting?.cap[0] ?? 0) - (plain?.cap[0] ?? 0)).toBeCloseTo(1.15 * MM, 9);
  });
});

describe("a long name is cut with … past 28 mm", () => {
  it("keeps every letter it can and never passes 28 mm; a short name is kept whole, as it was named", () => {
    const long = "Client projects and the long weekend";
    const b = drawn("laptop", { text: long, color: "rose" }).out.badge;
    if (b === undefined) throw new Error("no badge laid");
    expect(b.text.endsWith("…")).toBe(true);
    const width = (s: string) => [...s].length * LETTER;
    expect(width(b.text)).toBeLessThanOrEqual(28 * MM + 1e-9);
    // one more letter would pass it
    const kept = b.text.slice(0, -1);
    expect(width(`${long.slice(0, kept.length + 1)}…`)).toBeGreaterThan(28 * MM);
    expect(long.startsWith(kept)).toBe(true);
    // its rect holds the name as cut
    expect(2 * b.cap[2]).toBeCloseTo(widthOf([...b.text].length), 9);
    // no change of case, nothing trimmed from a short name
    expect(drawn("laptop", { text: "dev BOX", color: "lime" }).out.badge?.text).toBe("dev BOX");
  });

  it("cuts by code point: a name's last letter is never half a surrogate pair", () => {
    const name = "🦊".repeat(30);
    const b = drawn("laptop", { text: name, color: "aqua" }).out.badge;
    expect(b?.text.endsWith("…")).toBe(true);
    expect(/[\ud800-\udbff](?![\udc00-\udfff])/u.test(b?.text ?? "")).toBe(false);
  });
});

describe("on a narrow (a phone's) head the badge LEADS THE FIELD", () => {
  it("at rest at the field's left, the address centred in what is left of it", () => {
    const { out, host, S, L } = drawn("phone", WORK);
    expect(L.compact).toBe(true);
    const b = out.badge;
    if (b === undefined) throw new Error("no badge laid");
    const left = -(S.half[0] - S.border) + 1.7 * MM;
    const w = widthOf(4);
    expect(b.cap[0] - b.cap[2]).toBeCloseTo(left, 9);
    expect(b.cap[2]).toBeCloseTo(w / 2, 9);
    // the address group — lock, host — starts no sooner than 1.15 mm past it
    expect((host?.x ?? 0) - 1.95 * MM).toBeGreaterThanOrEqual(left + w + GAP - 1e-9);
  });

  it("in hand IN its capsule, at its leading end, the capsule's frost cut away over it", () => {
    const { out, boxes, L } = drawn("phone", WORK, { interactive: true });
    const b = out.badge;
    if (b === undefined) throw new Error("no badge laid");
    const [cx, , chx, chy] = L.address;
    expect(b.cap[0] - b.cap[2]).toBeCloseTo(cx - chx + 1.7 * MM, 9);
    // the capsule is frosted whole, then the badge's own capsule is cut back to clear glass
    const frost = boxes.findIndex((x) => !x.cut && x.w === 2 * chx);
    const cut = boxes.findIndex((x) => x.cut && Math.abs(x.w - 2 * b.cap[2]) < 1e-9);
    expect(frost).toBeGreaterThanOrEqual(0);
    expect(cut).toBeGreaterThan(frost);
    expect(boxes[cut]?.h).toBeCloseTo(2 * chy, 9);
    // never over the back and forward chevrons
    expect(b.cap[0] - b.cap[2]).toBeGreaterThan((L.forward?.[0] ?? 0) + L.glyph * 0.5);
  });

  it("stands aside for the narrow head's hint, and wherever the capsule says something else for a moment", () => {
    // the same heads, saying their address, wear it
    expect(drawn("phone", WORK).out.badge).toBeDefined();
    expect(drawn("laptop", WORK).out.badge).toBeDefined();
    expect(drawn("phone", WORK, { hint: true }).out.badge).toBeUndefined();
    const saying = { ...stateOf("laptop", WORK), saying: "Download blocked" };
    expect(drawn("laptop", WORK, {}, saying).out.badge).toBeUndefined();
    expect(drawn("laptop", WORK, {}, saying).texts.map((t) => t.text)).toContain(
      "Download blocked",
    );
  });
});

describe("in hand the badge stands OUTSIDE the capsule's left end (DESIGN.md §8)", () => {
  it("1.15 mm before it, the address laid as it is without one", () => {
    const { out, host, L } = drawn("laptop", WORK, { interactive: true });
    const b = out.badge;
    if (b === undefined) throw new Error("no badge laid");
    const capLeft = L.address[0] - L.address[2];
    expect(b.cap[0] + b.cap[2]).toBeCloseTo(capLeft - GAP, 9);
    expect(b.cap[2]).toBeCloseTo(widthOf(4) / 2, 9);
    expect(host?.x).toBe(drawn("laptop", undefined, { interactive: true }).host?.x);
  });

  it("is cut to the room the forward chevron leaves it, and wears none where not a letter has room", () => {
    const long = "Client projects and the long weekend";
    const { out, L } = drawn("tablet", { text: long, color: "violet" }, { interactive: true });
    const b = out.badge;
    if (b === undefined) throw new Error("no badge laid");
    const reach = (L.forward?.[0] ?? 0) + L.glyph * 0.62;
    expect(b.cap[0] - b.cap[2]).toBeGreaterThanOrEqual(reach - 1e-9);
    expect(b.text.endsWith("…")).toBe(true);
    // at rest the same tablet keeps the name to 28 mm
    const rest = drawn("tablet", { text: long, color: "violet" }).out.badge;
    expect([...(rest?.text ?? "")].length).toBeGreaterThan([...b.text].length);
    // a pane just past a narrow one's width: its capsule's end lies a few mm from the chevrons — no badge in hand
    const narrow = shapeOf({ w: 121 * MM, h: PANE_SIZE.h }, device("laptop"));
    expect(bandLayout(narrow).compact).toBe(false);
    const f = fakeHead();
    const st = headStateOf(SAMPLE_URL, narrow, undefined, null, undefined, false, {
      interactive: true,
      badge: WORK,
    });
    expect(drawHead(f.canvas, f.ctx, narrow, st, 2, null).badge).toBeUndefined();
  });
});

describe("its masks ride the raster's engraving rows' colour (the engraving keeps alpha)", () => {
  it("R the name's coverage, G its bloom by day, B a wider one by night — none past its margin; its place answered", () => {
    const S = shape("laptop");
    const tpu = bandDensity(S, bandFor(2));
    const st = stateOf("laptop", WORK);
    const f = fakeHead();
    const out = drawHead(f.canvas, f.ctx, S, st, tpu, null);
    const laid = out.badge;
    if (laid === undefined) throw new Error("no badge laid");
    const width = out.width;
    const h = (out.height - 2) / 2;
    const sx = width / (2 * S.half[0]);
    const sy = h / (S.band + S.half[1]);
    // the name's letters at the texels its words are written at: a block 3 texels high on the line
    const tx = (u: number) => Math.round((u + S.half[0]) * sx);
    const ty = (v: number) => Math.round((v + S.half[1]) * sy);
    const x0 = tx(laid.at[0]);
    const x1 = tx(laid.at[0] + 4 * LETTER);
    const yc = ty(laid.cap[1]);
    const lit = (x: number, y: number) => (x >= x0 && x < x1 && Math.abs(y - yc) <= 1 ? 1 : 0);
    const g = fakeHead(lit);
    const engraving = new Uint8Array(width * out.height * 4);
    for (let i = 0; i < width * h; i++) engraving.fill(200, i * 4, i * 4 + 4);
    const bitmap: HeadBitmap = { bytes: engraving, width, height: out.height, h, at: h + 2 };
    const masked = badgeMasks(g.canvas, g.ctx, S, bitmap, laid);
    const px = (x: number, y: number) => {
      const o = (y * width + x) * 4;
      return [...masked.bytes.slice(o, o + 4)];
    };
    expect(masked.badge).toEqual({ cap: laid.cap, dot: laid.dot });
    // the name: its coverage whole, blurred a little by day and more by night; the engraving's alpha untouched
    const [r, gg, b, a] = px(Math.round((x0 + x1) / 2), yc);
    expect(r).toBe(255);
    expect(a).toBe(200);
    expect(gg).toBeGreaterThan(b ?? 0);
    // just off the name, the night's bloom is wider than the day's
    const off = yc + Math.round(0.9 * MM * sy);
    const [r2, g2, b2] = px(Math.round((x0 + x1) / 2), off);
    expect(r2).toBe(0);
    expect(b2).toBeGreaterThan(g2 ?? 0);
    // past the capsule and its margin: no mask at all, though the engraving's colour said 200 there before
    const far = tx(laid.cap[0] + laid.cap[2] + (BADGE_MASK_MARGIN + 0.5) * MM);
    expect(px(far, yc)).toEqual([0, 0, 0, 200]);
    // the print's rows are the print's
    expect(masked.bytes.slice(bitmap.at * width * 4)).toEqual(
      bitmap.bytes.slice(bitmap.at * width * 4),
    );
  });

  it("a committed head carries them: its masks unpacked over the engraving's colour, its place with it", () => {
    const width = 4;
    const h = 2;
    const bytes = new Uint8Array(width * (2 * h + 2) * 4);
    for (let i = 0; i < width * h; i++) bytes.set([i * 10, i * 20, i * 30, 255], i * 4);
    const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
    const place: BadgePlace = { cap: [1, 2, 3, 4], dot: [5, 6] };
    const still: StillHead = {
      key: "k",
      width,
      height: 2 * h + 2,
      h,
      at: h + 2,
      engraving: b64(packRuns(bytes, 0, width * h, [3])),
      print: b64(packRuns(bytes, (h + 2) * width, width * (2 * h + 2), [0, 1, 2, 3])),
      masks: b64(packRuns(bytes, 0, width * h, [0, 1, 2])),
      badge: place,
    };
    const head = unpackHead(still);
    expect(head.badge).toEqual(place);
    expect([...head.bytes.slice(0, width * h * 4)]).toEqual([...bytes.slice(0, width * h * 4)]);
    // without them, the engraving's colour is its alpha, as every committed head's is
    const { masks: _m, badge: _b, ...bare } = still;
    expect(unpackHead(bare).badge).toBeUndefined();
    expect([...unpackHead(bare).bytes.slice(4, 8)]).toEqual([255, 255, 255, 255]);
  });

  it("the still's badge head is committed with them: its name lit where its place says, nothing of it far off", () => {
    const S = shape("laptop");
    const tpu = bandDensity(S, bandFor(2));
    // the playground's badge state: a new pane (no address yet, PK-3), its badge lent
    const key = headKey(
      S,
      headStateOf(SAMPLE_URL, S, undefined, null, undefined, false, { badge: WORK }),
      tpu,
    );
    const head = stillHead(key);
    if (head === undefined) throw new Error(`nothing committed says ${key}`);
    const place = stillBadge(key);
    expect(head.badge).toEqual(place);
    if (place === undefined) throw new Error("no place committed");
    // the capsule on the head's line, 6.2 mm tall; its dot inside its leading end
    expect(place.cap[1]).toBe(bandLayout(S).cy);
    expect(2 * place.cap[3]).toBeCloseTo(6.2 * MM, 9);
    expect(place.dot[0] - place.dot[1]).toBeCloseTo(place.cap[0] - place.cap[2] + 1.6 * MM, 9);
    // the name's coverage: inside the capsule past the dot, and only there; the day's bloom wider than the name, the night's
    // wider still; nothing past the capsule's margin
    const sx = head.width / (2 * S.half[0]);
    const sy = head.h / (S.band + S.half[1]);
    const margin = BADGE_MASK_MARGIN * MM;
    let name = 0;
    let stray = 0;
    let far = 0;
    const reach = [0, 0, 0];
    for (let y = 0; y < head.h; y++)
      for (let x = 0; x < head.width; x++) {
        const o = (y * head.width + x) * 4;
        const u = x / sx - S.half[0];
        const v = y / sy - S.half[1];
        const du = Math.abs(u - place.cap[0]) - place.cap[2];
        const dv = Math.abs(v - place.cap[1]) - place.cap[3];
        for (const c of [0, 1, 2])
          if ((head.bytes[o + c] as number) > 0) reach[c] = (reach[c] as number) + 1;
        if ((head.bytes[o] as number) > 128) {
          if (du <= 0 && dv <= 0 && u > place.dot[0] + place.dot[1]) name++;
          else stray++;
        }
        if (du > margin + 1 || dv > margin + 1)
          if (
            (head.bytes[o] as number) +
              (head.bytes[o + 1] as number) +
              (head.bytes[o + 2] as number) >
            0
          )
            far++;
      }
    expect(name).toBeGreaterThan(20);
    expect(stray).toBe(0);
    expect(far).toBe(0);
    const [r = 0, g = 0, b = 0] = reach;
    expect(g).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
  });
});

describe("the playground lends the badge to its `badge` state alone (playground/services.ts)", () => {
  it('lends the badge state\'s pane "Work" in violet under PANE_BADGES, and every other state nothing', () => {
    const [entry, ...more] = lent("badge");
    expect(more).toEqual([]);
    if (entry === undefined) throw new Error("the badge state is lent nothing");
    expect(entry.key.name).toBe(PANE_BADGES.name);
    expect((entry.value as PaneBadges).badge("any pane's key")).toEqual(WORK);
    for (const state of ["default", "smoke", "bronze", "blank", "live"])
      expect(lent(state)).toEqual([]);
  });
});

describe("the record: where the badge lies, its light, and its flag", () => {
  const look = paneLook(kindPalette(productPalette.light));
  const S = shape("laptop");
  const G = resolvePane(
    { cx: 0, cy: 0, w: PANE_SIZE.w, h: PANE_SIZE.h },
    { lift: 0, hover: 0, fade: 1 },
    S,
  );
  const place: BadgePlace = { cap: [-40, -215.4, 15, 8.1], dot: [-50, 1.97] };
  const base = {
    geometry: G,
    finish: paneFinish(look, "low-iron"),
    look,
    page: null,
    brightness: 1,
    loading: -1,
  } as const;
  const inked = { key: "h", still: "h", split: { height: 118, h: 58, at: 60 }, badge: place };

  it("carries the capsule, the dot and the profile's light, on — and none at all where the head has no raster", () => {
    const violet = lightOf(look, "violet");
    const v = paneValues({ ...base, head: inked, badge: { light: violet } });
    expect(v.badge).toEqual([...place.cap]);
    expect(v.badgeDot).toEqual([place.dot[0], place.dot[1], 0, 0]);
    expect(v.badgeLight).toEqual([...(violet ?? []), 1]);
    // the head has no raster (nothing lent, nothing committed): no badge — its name's masks are the raster's
    const bare = paneValues({
      ...base,
      head: { key: "h", badge: place },
      badge: { light: violet },
    });
    expect([bare.badge, bare.badgeDot, bare.badgeLight]).toEqual([
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ]);
    // a pane that wears none: off, whatever its head laid
    expect(paneValues({ ...base, head: inked }).badgeLight).toEqual([0, 0, 0, 0]);
    // a light this build does not know: the badge, its dot unlit
    expect(paneValues({ ...base, head: inked, badge: { light: null } }).badgeLight).toEqual([
      0, 0, 0, 1,
    ]);
  });

  it("the pass's knobs: the name's near-white and its bloom's share; the bloom's widths by day and by night; the pool's share", () => {
    const k = paneUniformValues(look);
    expect(k.badge.slice(0, 3)).toEqual([...look.badge]);
    expect(k.badge[3]).toBe(0.3);
    expect(k.badge2[0]).toBeCloseTo(0.5 * MM, 9);
    expect(k.badge2[1]).toBeCloseTo(0.8 * MM, 9);
    expect(k.badge2[2]).toBe(0.2);
    expect(BROWSER.badge).toEqual({ bloom: 0.3, sigma: [0.5, 0.8], pool: 0.2 });
  });

  it("its light is one of DESIGN.md §2.11's four, by its id — and a host's dress may leave the badge out", () => {
    const hex = (c: readonly number[]) =>
      `#${c
        .map((x) =>
          Math.round(x * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`;
    expect(Object.fromEntries(Object.entries(look.lights).map(([id, c]) => [id, hex(c)]))).toEqual({
      violet: "#cec0ff",
      aqua: "#74e0d9",
      rose: "#ffb1c8",
      lime: "#c1d58a",
    });
    expect(hex(look.badge)).toBe("#f2f5f7");
    expect(lightOf(look, "orchid")).toBeNull();
    expect(lightOf(look, "toString")).toBeNull();
    const { badge: _b, ...dressed } = BROWSER_PANE_PALETTE;
    const host = { ...kindPalette(productPalette.light), browserPanes: dressed };
    expect(paneLook(host).lights).toEqual(look.lights);
    expect(paneLook(host).badge).toEqual(look.badge);
  });

  // BP mend 3 (2026-11-28; DESIGN.md §2.11, docs/UI_SYSTEM.md: a visual constant is DESIGN.md's, projected into tokens.css)
  // — the pane's own copy of the four lights, its name's near-white and the film's black are HELD TO tokens.css: a retune
  // there that leaves the glass on the old colours is red here (the palette above checks hex literals of its own).
  it("its four lights, its name's light and the film's black are tokens.css's, value for value", () => {
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../../packages/design-kit/src/tokens.css"),
      "utf8",
    );
    const token = (name: string): string | undefined =>
      new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`, "u").exec(css)?.[1]?.toLowerCase();
    for (const [id, ref] of Object.entries(BADGE_PALETTE.lights))
      expect(ref.css, id).toBe(token(`vf-profile-${id}`));
    expect(BADGE_PALETTE.name.css).toBe(token("vf-profile-badge-name"));
    expect(BROWSER_PANE_PALETTE.panelOff.css).toBe(token("vf-profile-badge"));
  });

  it("its rect on the desk is the capsule as the pane's own eye sees it — bigger when the pane is lifted", () => {
    const r = badgeRect(G, place);
    const k = G.eye.h / (G.eye.h - G.centre[2]);
    const [cx, cy] = seen(G.eye, pointAt(G, place.cap[0], place.cap[1]));
    expect(r).toEqual({
      cx,
      cy,
      w: 2 * place.cap[2] * k,
      h: 2 * place.cap[3] * k,
      r: place.cap[3] * k,
    });
    expect(r.w).toBeGreaterThan(2 * place.cap[2]);
    const lifted = resolvePane(
      { cx: 0, cy: 0, w: PANE_SIZE.w, h: PANE_SIZE.h },
      { lift: 1, hover: 0, fade: 1 },
      S,
    );
    expect(badgeRect(lifted, place).w).toBeGreaterThan(r.w);
  });
});

describe("where it comes from: the host's service, by the pane's durable key", () => {
  type Host = Parameters<typeof createPaneLocal>[0];
  const hostOf = (
    badges: PaneBadges | undefined,
    keys = true,
    extra: Partial<NonNullable<Host>> = {},
  ) =>
    ({
      pass: () => undefined,
      use: <T>(key: { name: string }) =>
        key.name === PANE_BADGES.name ? (badges as T | undefined) : undefined,
      ...(keys ? { keyOf: (e: Entity) => `peer-${e}` } : {}),
      ...extra,
    }) as Host;

  it("none lent — today, before the host wears them — no badge; lent, the pane's own by its key", () => {
    expect(createPaneLocal(hostOf(undefined)).badge(1 as Entity)).toBeUndefined();
    const asked: string[] = [];
    const local = createPaneLocal(
      hostOf({
        badge(key) {
          asked.push(key);
          return key === "peer-2" ? { text: "  Work ", color: "violet" } : undefined;
        },
      }),
    );
    expect(local.badge(1 as Entity)).toBeUndefined();
    expect(local.badge(2 as Entity)).toEqual({ text: "Work", color: "violet" });
    expect(asked).toEqual(["peer-1", "peer-2"]);
    // an entity with no durable key (a tray's ghost): none, and nothing asked
    expect(
      createPaneLocal(hostOf({ badge: () => WORK }, false)).badge(3 as Entity),
    ).toBeUndefined();
  });

  it("reads the host's answer tolerantly: no name, a blank one, a control character, past 64, or a throw is none", () => {
    for (const said of [
      null,
      "Work",
      { text: "", color: "violet" },
      { text: "   ", color: "violet" },
      { text: "Wo\u0007rk", color: "violet" },
      { text: "x".repeat(65), color: "violet" },
      { text: "Work" },
      { text: 4, color: "violet" },
    ])
      expect(badgeOf(said), JSON.stringify(said)).toBeUndefined();
    expect(badgeOf({ text: "x".repeat(64), color: "lime" })?.text).toHaveLength(64);
    const local = createPaneLocal(
      hostOf({
        badge() {
          throw new Error("the host's list is unreadable");
        },
      }),
    );
    expect(local.badge(1 as Entity)).toBeUndefined();
  });

  it("when the host says a badge moved, the panes it answered for are remade — never one forgotten — and dispose stops it", () => {
    let told: (() => void) | undefined;
    const unwatch = vi.fn();
    const remake = vi.fn();
    const wake = vi.fn();
    const local = createPaneLocal(
      hostOf(
        {
          badge: () => WORK,
          changed(listener) {
            told = listener;
            return unwatch;
          },
        },
        true,
        { remake, wake },
      ),
    );
    local.badge(1 as Entity);
    local.badge(2 as Entity);
    local.badge(2 as Entity);
    local.forget?.(1 as Entity);
    told?.();
    expect(remake.mock.calls).toEqual([[2]]);
    expect(wake).toHaveBeenCalledTimes(1);
    local.dispose?.();
    expect(unwatch).toHaveBeenCalledTimes(1);
  });

  // WO mend C4's rule (2026-11-30), for the badge: the desk draws a removed pane through the fade of its delete, its
  // record running each frame of it, and the document keys a removed object no longer. Asked by a key it does not
  // have, the badge read as none: the pane would fade with its badge gone.
  it("a pane the document keys no longer wears the badge it last wore, until it is forgotten; never keyed, none", () => {
    const keyed = new Set<number>([1, 2]);
    const asked: string[] = [];
    const local = createPaneLocal(
      hostOf(
        {
          badge(key) {
            asked.push(key);
            return key === "peer-2" ? WORK : undefined;
          },
        },
        false,
        { keyOf: (e: Entity) => (keyed.has(e as number) ? `peer-${e}` : undefined) },
      ),
    );
    expect(local.badge(2 as Entity)).toEqual(WORK);
    expect(local.badge(1 as Entity)).toBeUndefined();
    // removed: no key answers, and nothing is asked of the host by a key the pane no longer has
    keyed.clear();
    expect(local.badge(2 as Entity)).toEqual(WORK);
    // one that wore none wears none (its last answer, not a guess)
    expect(local.badge(1 as Entity)).toBeUndefined();
    expect(asked).toEqual(["peer-2", "peer-1"]);
    // forgotten (the fade ended), nothing is remembered: the same entity unkeyed is a pane with no key
    local.forget?.(2 as Entity);
    expect(local.badge(2 as Entity)).toBeUndefined();
    // and keyed again (an undo's object) it is asked afresh
    keyed.add(2);
    expect(local.badge(2 as Entity)).toEqual(WORK);
    expect(asked).toEqual(["peer-2", "peer-1", "peer-2"]);
  });
});

describe("the kind wears it: its head says the badge, its record the light — a run's pane never", () => {
  const k = browserPaneKind();
  const lamp = lampOf(DEFAULT_GRID.mat.plane);
  const ctxOf = (
    props: Record<string, unknown>,
    local: unknown,
    theme: "light" | "dark" = "light",
  ): ObjectContext =>
    ({
      entity: 1 as Entity,
      rect: { cx: 100, cy: 80, w: PANE_SIZE.w, h: PANE_SIZE.h },
      props,
      flux: { lift: 0, hover: 0, ring: 0, fade: 1 },
      look: paneLook(kindPalette(productPalette[theme])),
      theme: { name: theme },
      lamp,
      view: { camX: 0, camY: 0, zoom: 1, width: 1200, height: 800, dpr: 2 },
      grid: DEFAULT_GRID,
      dt: 0,
      local,
    }) as unknown as ObjectContext;
  const place: BadgePlace = { cap: [-40, -215.4, 15, 8.1], dot: [-50, 1.97] };
  const raster: HeadRaster = {
    raster: (_S, st) => ({
      bytes: new Uint8Array(8 * 6 * 4),
      width: 8,
      height: 6,
      h: 2,
      at: 4,
      ...(st.badge === undefined ? {} : { badge: place }),
    }),
  };
  const localOf = (badges: PaneBadges | undefined) =>
    createPaneLocal({
      pass: () => undefined,
      use: <T>(key: { name: string }) =>
        (key.name === HEAD_RASTER.name
          ? raster
          : key.name === PANE_BADGES.name
            ? badges
            : undefined) as T | undefined,
      keyOf: (e: Entity) => `peer-${e}`,
    });

  it("on a new pane (no address yet): the head keyed with its name, the raster's place, the profile's light", () => {
    const local = localOf({ badge: () => WORK });
    const ctx = ctxOf({}, local);
    const r = k.record(k.resolve(ctx) as PaneGeometry, ctx) as PaneInstance;
    expect(r.head.key.endsWith("|badge:Work")).toBe(true);
    expect(r.head.badge).toEqual(place);
    expect(r.badge?.light).toEqual(lightOf(ctx.look as never, "violet"));
    expect(local.said(1 as Entity)?.badge).toEqual(WORK);
    // none lent: the pane as it was
    const bare = k.record(
      k.resolve(ctxOf({}, localOf(undefined))) as PaneGeometry,
      ctxOf({}, localOf(undefined)),
    ) as PaneInstance;
    expect(bare.badge).toBeUndefined();
    expect(bare.head.key.includes("badge")).toBe(false);
  });

  it("a run's pane wears none, whatever the host says (its pages never use your profiles)", () => {
    const local = localOf({ badge: () => WORK });
    const ctx = ctxOf({ agentRun: "run-1", runAddress: "https://example.com/" }, local);
    const r = k.record(k.resolve(ctx) as PaneGeometry, ctx) as PaneInstance;
    expect(r.badge).toBeUndefined();
    expect(r.head.key.includes("badge")).toBe(false);
  });

  // BP mend 3 (2026-11-28): a refused switch is said on the capsule of a pane that shows no page as well (a new pane's)
  it("a refused switch's words are on the head of a pane that shows no page (the bar's cell says its refusal)", async () => {
    const profiles: BrowserProfiles = {
      list: () => [{ id: "desk", name: "Default", light: null }],
      own: () => "desk",
      choose: async () => ({ is: "refused", said: "Couldn’t save that. Try again." }),
      create: async () => ({ is: "refused", said: "Couldn’t save that. Try again." }),
    };
    const local = createPaneLocal({
      pass: () => undefined,
      use: <T>(key: { name: string }) =>
        (key.name === HEAD_RASTER.name
          ? raster
          : key.name === BROWSER_PROFILES.name
            ? profiles
            : undefined) as T | undefined,
      keyOf: (e: Entity) => `peer-${e}`,
    });
    local.chooseProfile?.([1 as Entity], { id: "p-work00000000000000" });
    await new Promise((done) => setTimeout(done, 0));
    const ctx = ctxOf({}, local);
    const r = k.record(k.resolve(ctx) as PaneGeometry, ctx) as PaneInstance;
    expect(r.head.key.includes("say:Couldn’t save that. Try again.")).toBe(true);
  });

  // BP mend 3 (2026-11-28) — the badge's tap target and its list's anchor come from the SAME build as its drawing: the G the
  // desk keeps for its picks carries the place the record just laid, as the desk runs them (resolve, then record). It
  // read the last head's in resolve, so a redirect that moved the address left the tap where the badge had been.
  it("the G the desk keeps carries the badge the record just laid — a moved address, a capsule saying something", async () => {
    const at = (x: number): BadgePlace => ({ cap: [x, -215.4, 15, 8.1], dot: [x - 10, 1.97] });
    const moving: HeadRaster = {
      raster: (_S, st) => ({
        bytes: new Uint8Array(8 * 6 * 4),
        width: 8,
        height: 6,
        h: 2,
        at: 4,
        ...(st.badge === undefined || st.saying !== undefined
          ? {}
          : { badge: at(-20 - st.display.length) }),
      }),
    };
    const profiles: BrowserProfiles = {
      list: () => [{ id: "desk", name: "Default", light: null }],
      own: () => "desk",
      choose: async () => ({ is: "refused", said: "Couldn’t save that. Try again." }),
      create: async () => ({ is: "refused", said: "Couldn’t save that. Try again." }),
    };
    const local = createPaneLocal({
      pass: () => undefined,
      use: <T>(key: { name: string }) =>
        (key.name === HEAD_RASTER.name
          ? moving
          : key.name === PANE_BADGES.name
            ? { badge: () => WORK }
            : key.name === BROWSER_PROFILES.name
              ? profiles
              : undefined) as T | undefined,
      keyOf: (e: Entity) => `peer-${e}`,
    });
    const build = (props: Record<string, unknown>) => {
      const ctx = ctxOf(props, local);
      const G = k.resolve(ctx) as PaneGeometry;
      k.record(G, ctx);
      return G;
    };
    const first = build({ url: "about:blank" });
    expect(first.badge).toEqual(local.badgePlace(1 as Entity));
    const moved = build({ url: "https://a-much-longer-address.example.com/" });
    expect(moved.badge).toEqual(local.badgePlace(1 as Entity));
    expect(moved.badge).not.toEqual(first.badge);
    // a capsule saying something lays no badge: nothing of the old one stays tappable over the words
    local.chooseProfile?.([1 as Entity], { id: "p-work00000000000000" });
    await new Promise((done) => setTimeout(done, 0));
    expect(build({ url: "about:blank" }).badge).toBeUndefined();
  });

  it("by night its light lays a pool on the mat, so a pane that shows no page's quad grows by the glow's reach, as a lit page's does", () => {
    const night = (badges: PaneBadges | undefined) => {
      // an address the host does not open: the film, no page to light (PK-3: a pane with no address shows the start page)
      const ctx = ctxOf({ url: "file:///notes.html" }, localOf(badges), "dark");
      return k.resolve(ctx) as PaneGeometry;
    };
    const plain = night(undefined).bounds;
    const worn = night({ badge: () => WORK }).bounds;
    expect(worn.x0).toBeCloseTo(plain.x0 - glowReach(), 6);
    expect(worn.y1).toBeCloseTo(plain.y1 + glowReach(), 6);
  });
});
