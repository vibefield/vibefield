// THE STILL PAGE, THE HEAD, THE DEVICE SWITCH — the pane's own pure parts (PT-1 rulings 5, 8, 9; PK-3): the start page is
// the same bytes every time and everywhere — black, the kit's globe white in its middle at its share of the page; the head's
// key moves with what it says and its band and nothing else, and a pane with no address yet says nothing; the committed
// heads are exactly what the product's `drawHead` laid, packed and unpacked without a texel lost; a device switch re-cuts
// the pane to that screen about its centre.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BAND,
  bandDensity,
  bandFor,
  CUSTOM_DEVICE,
  cutOf,
  DEVICES,
  deviceById,
  deviceChoices,
  engraveSplit,
  GLOBE,
  GLOBE_SHARE,
  GUTTER,
  headKey,
  headSize,
  headStateOf,
  PAGE_TEXELS_MAX,
  PANE_ACTS,
  PANE_HELD_ACTS,
  type PaneOn,
  packRuns,
  pageTexels,
  rungFor,
  SAMPLE_URL,
  shapeOf,
  startPage,
  stillHead,
  stillSplit,
  switchedRect,
  unpackHead,
  viewportOf,
} from "../src";
import { STILL_HEADS } from "../src/head-still.gen";

const fnv = (bytes: Uint8Array): number => {
  let h = 2166136261;
  for (const b of bytes) h = Math.imul(h ^ b, 16777619) >>> 0;
  return h;
};
/** Distinct colours, each channel quantized to 32 levels (the desk door's measure). */
const colours = (bytes: Uint8Array): number => {
  const set = new Set<number>();
  for (let i = 0; i < bytes.length; i += 4)
    set.add(
      (((bytes[i] as number) >> 3) << 10) |
        (((bytes[i + 1] as number) >> 3) << 5) |
        ((bytes[i + 2] as number) >> 3),
    );
  return set.size;
};
const luma = (bytes: Uint8Array): number => {
  let s = 0;
  for (let i = 0; i < bytes.length; i += 4)
    s +=
      0.2126 * (bytes[i] as number) +
      0.7152 * (bytes[i + 1] as number) +
      0.0722 * (bytes[i + 2] as number);
  return s / (bytes.length / 4);
};

/** A page's texel's red byte (the start page is grey: its three channels are one). */
const red = (bytes: Uint8Array, w: number, x: number, y: number): number =>
  bytes[(y * w + x) * 4] as number;

describe("the start page — a pane with no address yet, made from arithmetic alone (PK-3)", () => {
  it("is drawn at a texel a CSS px under the cap, opaque, the same bytes every time", () => {
    expect(pageTexels([1280, 800])).toEqual([1280, 800]);
    expect(pageTexels([402, 874])).toEqual([402, 874]);
    const big = pageTexels([4000, 2500]);
    expect(Math.max(...big)).toBe(PAGE_TEXELS_MAX);
    const a = startPage([1280, 800]);
    expect(a.length).toBe(1280 * 800 * 4);
    for (let i = 3; i < a.length; i += 4)
      if (a[i] !== 255) throw new Error(`texel ${i >> 2} is not opaque`);
    expect(fnv(startPage([1280, 800]))).toBe(fnv(a));
  });

  it("is black but for one white globe in its middle: its corners black, its equator through the centre white, grey between", () => {
    const [w, h] = [1280, 800];
    const page = startPage([w, h]);
    for (const [x, y] of [
      [0, 0],
      [w - 1, 0],
      [0, h - 1],
      [w - 1, h - 1],
      [w / 2, 40],
    ] as const)
      expect(red(page, w, x, y), `${x}, ${y}`).toBe(0);
    expect(red(page, w, w / 2, h / 2)).toBe(255);
    for (let i = 0; i < page.length; i += 4)
      if (page[i] !== page[i + 1] || page[i] !== page[i + 2])
        throw new Error(`texel ${i >> 2} is not grey`);
    // a mark on a dark page: nearly all of it black, the strokes antialiased (more than two values)
    expect(luma(page)).toBeLessThan(8);
    expect(colours(page)).toBeGreaterThan(8);
  });

  it("its globe's rim is the smaller of 17 % of the page's height and 26 % of its width across, centred, its strokes 1 of the kit's 24", () => {
    for (const [w, h] of [
      [1280, 800],
      [402, 874],
      [1440, 900],
    ] as const) {
      const page = startPage([w, h]);
      const d = Math.min(h * GLOBE_SHARE.height, w * GLOBE_SHARE.width);
      // along the equator's row, lit texels run from the rim's outer edge to the rim's outer edge: the rim and a stroke
      const row = Math.floor(h / 2);
      let first = -1;
      let last = -1;
      for (let x = 0; x < w; x++)
        if (red(page, w, x, row) > 127) {
          if (first < 0) first = x;
          last = x;
        }
      const across = last - first + 1;
      expect(
        Math.abs(across - (d * (2 * GLOBE.rim + GLOBE.stroke)) / (2 * GLOBE.rim)),
        `${w}×${h}`,
      ).toBeLessThanOrEqual(1.5);
      expect(Math.abs((first + last + 1) / 2 - w / 2), `${w}×${h} centred`).toBeLessThanOrEqual(1);
      // the rim's stroke, crossed along its normal (a radius at 45°, where nothing else lies within a stroke of the rim):
      // 1 grid unit, d / 17 texels
      const k = d / (2 * GLOBE.rim);
      let lit = 0;
      for (let t = (GLOBE.rim - GLOBE.stroke) * k; t < (GLOBE.rim + GLOBE.stroke) * k; t += 0.25) {
        const at = t / Math.SQRT2;
        if (red(page, w, Math.floor(w / 2 - at), Math.floor(h / 2 - at)) > 127) lit += 0.25;
      }
      expect(Math.abs(lit - GLOBE.stroke * k), `${w}×${h} stroke`).toBeLessThanOrEqual(1.5);
    }
  });

  it("is the kit's own globe (DESIGN.md §13's glyph `globe`, said again in the plugin, which imports the SDK alone)", () => {
    const kit = readFileSync(
      resolve(import.meta.dirname, "../../../packages/design-kit/src/glyphs/data.ts"),
      "utf8",
    );
    const line = kit.split("\n").find((l) => /^\s*globe: \{"kind"/.test(l));
    if (line === undefined) throw new Error("the kit names no globe glyph");
    const [cx, cy] = GLOBE.centre;
    const [e0, e1] = GLOBE.equator;
    const [p0, p1] = GLOBE.poles;
    const r = GLOBE.meridian;
    expect(line).toContain(`["circle",{"cx":"${cx}","cy":"${cy}","r":"${GLOBE.rim}"}]`);
    const arc = (sweep: 0 | 1) => `M${cx} ${p0}a${r} ${r} 0 0 ${sweep} 0 ${p1 - p0}`;
    expect(line).toContain(`["path",{"d":"M${e0} ${cy}h${e1 - e0}${arc(1)}${arc(0)}"}]`);
  });
});

describe("the head — keyed by what it says and its band", () => {
  const laptop = deviceById("laptop");
  if (laptop === undefined) throw new Error("laptop");
  const S = shapeOf(cutOf(laptop), laptop);

  it("what it says with no face: the address as printed, its lock, the viewport — never loading, no history, no favicon", () => {
    expect(headStateOf("https://example.com/", S)).toEqual({
      display: "example.com",
      secure: true,
      favicon: null,
      loading: false,
      canBack: false,
      canForward: false,
      viewport: [1280, 800],
    });
    expect(headStateOf("http://example.com/", S).secure).toBe(false);
  });

  it("PK-3 — a pane with NO ADDRESS YET (a new pane's address, none, about:blank) says no address and wears no lock", () => {
    const none = {
      display: "",
      secure: false,
      favicon: null,
      loading: false,
      canBack: false,
      canForward: false,
      viewport: [1280, 800],
    };
    for (const url of [SAMPLE_URL, "", "  ", "about:blank", "ABOUT:BLANK"])
      expect(headStateOf(url, S), JSON.stringify(url)).toEqual(none);
    // one head, whatever form its address takes
    const key = headKey(S, headStateOf(SAMPLE_URL, S), 2);
    expect(headKey(S, headStateOf("about:blank", S), 2)).toBe(key);
  });

  it("its key moves with the viewport, the address and the band — and with nothing else", () => {
    const st = headStateOf(SAMPLE_URL, S);
    const k = headKey(S, st, 2);
    expect(headKey(S, st, 2)).toBe(k);
    expect(headKey(S, { ...st, viewport: [1281, 800] }, 2)).not.toBe(k);
    expect(headKey(S, headStateOf("https://example.com/", S), 2)).not.toBe(k);
    expect(headKey(S, st, 4)).not.toBe(k);
  });

  it("a size as the desk STORES it — f32 (201.03 comes back 201.0299…) — keys the same head and cuts the same viewport", () => {
    for (const d of DEVICES) {
      const cut = cutOf(d);
      const stored = { w: Math.fround(cut.w), h: Math.fround(cut.h) };
      const a = shapeOf(cut, d);
      const b = shapeOf(stored, d);
      expect(headKey(b, headStateOf(SAMPLE_URL, b), 2), d.id).toBe(
        headKey(a, headStateOf(SAMPLE_URL, a), 2),
      );
      expect(viewportOf(stored, d), d.id).toEqual([d.width, d.height]);
    }
  });

  it("the band ladder: half-octaves at or past the screen's density, within its ends; the density held under the texel cap", () => {
    expect(bandFor(2)).toBe(2);
    expect(bandFor(1.6)).toBe(2);
    expect(bandFor(2.4)).toBeCloseTo(2 * Math.SQRT2, 9);
    expect(bandFor(0)).toBe(BAND.min);
    expect(bandFor(100)).toBe(BAND.max);
    expect(rungFor(2)).toBe(2);
    expect(rungFor(2.4)).toBe(3);
    // a pane so wide the band would pass 4096 texels across is held under the cap
    const wide = shapeOf({ w: 3000, h: 900 }, laptop);
    expect(bandDensity(wide, 8) * 3000).toBeLessThanOrEqual(4096 + 1e-9);
    const { width, half, height } = headSize(S, 2);
    expect([width, half * 2 + GUTTER]).toEqual([Math.round(S.half[0] * 4), height]);
    expect(engraveSplit(118)).toEqual({ h: 58, at: 60 });
  });

  it("the committed heads are a still's: the default pane and a phone's with no address yet, the default pane on a file's address, on a live page (PT-2), and with no address wearing a badge (BP-S5a), at the still's band", () => {
    const phone = deviceById("phone");
    if (phone === undefined) throw new Error("phone");
    const P = shapeOf(cutOf(phone), phone);
    /** A head's keys at rest and in hand, at the still's band. */
    const keys = (
      shape: typeof S,
      url: string,
      info?: { readonly address: string },
      badge?: { readonly text: string; readonly color: string },
    ) =>
      [false, true].map((interactive) =>
        headKey(
          shape,
          headStateOf(url, shape, info, null, undefined, false, { interactive, badge }),
          bandDensity(shape, bandFor(2)),
        ),
      );
    const unaddressed = keys(S, SAMPLE_URL);
    const film = keys(S, "file:///notes.html");
    const phoneUnaddressed = keys(P, SAMPLE_URL);
    const heads = [
      unaddressed,
      film,
      phoneUnaddressed,
      // the playground's live state: the face's words (playground/live.ts) say its address
      keys(S, "https://live.example/reader", { address: "https://live.example/reader" }),
      // the playground's badge state: playground/services.ts lends it "Work", in violet
      keys(S, SAMPLE_URL, undefined, { text: "Work", color: "violet" }),
    ];
    // WO-5 (2026-11-27): and the covered pane's (the playground's covered state), one head: never in hand
    const covered = headKey(
      S,
      headStateOf("", S, undefined, null, undefined, false, { covered: true }),
      bandDensity(S, bandFor(2)),
    );
    expect(STILL_HEADS.map((h) => h.key)).toEqual([...heads.flat(), covered]);
    expect(stillSplit(covered)).toBeDefined();
    /** A committed head's engraving: the texels cut (alpha over half) and the leftmost one's share of the width; and its
     * print's texels (a favicon's colour). */
    const cut = (key: string) => {
      const bm = stillHead(key);
      if (bm === undefined) throw new Error(`no committed head ${key}`);
      expect(stillSplit(key)).toEqual({ height: bm.height, h: bm.h, at: bm.at });
      let frost = 0;
      let leftmost = bm.width;
      let print = 0;
      for (let i = 0; i < bm.width * bm.h; i++)
        if ((bm.bytes[i * 4 + 3] as number) > 128) {
          frost++;
          leftmost = Math.min(leftmost, i % bm.width);
        }
      for (let i = bm.at * bm.width; i < bm.width * bm.height; i++)
        if ((bm.bytes[i * 4 + 3] as number) > 0) print++;
      return { frost, from: leftmost / bm.width, print };
    };
    for (const [rest] of heads) {
      const head = cut(rest as string);
      // no still's head prints a favicon (a live page's is the host's, and no other page has one)
      expect(head.print, rest).toBe(0);
    }
    // PK-3 — at rest a pane with no address has nothing cut in its head: no address, no prompt, no size readout (a wide
    // head's, a phone's alike). A file's address is cut where the address goes, centred, and the readout flush right
    expect(cut(unaddressed[0] as string).frost).toBe(0);
    expect(cut(phoneUnaddressed[0] as string).frost).toBe(0);
    const file = cut(film[0] as string);
    expect(file.frost).toBeGreaterThan(100);
    expect(file.from).toBeLessThan(0.6);
    // in hand the capsule is frosted whole, the prompt cut out of it
    expect(cut(unaddressed[1] as string).frost).toBeGreaterThan(
      cut(unaddressed[0] as string).frost,
    );
    expect(stillHead("a head nothing committed says")).toBeUndefined();
  });

  it("packs and unpacks a head without a texel lost — the runs' two halves, the gutter clear", () => {
    const width = 37;
    const height = 2 * 5 + GUTTER;
    const { h, at } = engraveSplit(height);
    const bytes = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * h; i++) {
      const a = i % 7 === 0 ? 0 : (i * 13) % 256;
      bytes.set([a, a, a, a], i * 4);
    }
    for (let i = at * width; i < width * height; i++)
      if (i % 5 === 0) bytes.set([(i * 3) % 200, (i * 7) % 200, 40, 200], i * 4);
    const still = {
      key: "k",
      width,
      height,
      h,
      at,
      engraving: Buffer.from(packRuns(bytes, 0, width * h, [3])).toString("base64"),
      print: Buffer.from(packRuns(bytes, at * width, width * height, [0, 1, 2, 3])).toString(
        "base64",
      ),
    };
    expect(Buffer.from(unpackHead(still).bytes).equals(Buffer.from(bytes))).toBe(true);
    // a run never passes 255
    const long = new Uint8Array(600 * 4);
    expect(packRuns(long, 0, 600, [3]).length).toBe(6);
  });
});

describe("the device switch — re-cut to that screen about the pane's centre", () => {
  it("each device's act re-cuts to its own viewport at its density, the centre kept, in the document's hundredths", () => {
    const laptop = deviceById("laptop");
    if (laptop === undefined) throw new Error("laptop");
    const at = { x: 100, y: -40 };
    const size = cutOf(laptop);
    for (const d of DEVICES) {
      const r = switchedRect(at, size, d);
      expect(viewportOf(r, d), d.id).toEqual([d.width, d.height]);
      expect(r.x + r.w / 2).toBeCloseTo(at.x + size.w / 2, 9);
      expect(r.y + r.h / 2).toBeCloseTo(at.y + size.h / 2, 9);
      expect(Math.round(r.w * 100) / 100).toBe(r.w);
    }
  });

  it("its acts are Device, a choice, and Mute, a switch — on the bar and in hand (OM-1; navigation stays on the pane)", () => {
    for (const acts of [PANE_ACTS, PANE_HELD_ACTS]) {
      // BP-S5b (2026-11-28; BP-D16 B): Browser profile, a choice, before Device
      expect(acts.map((a) => [a.id, a.label])).toEqual([
        ["profile", "Browser profile"],
        ["device", "Device"],
        ["sound", "Mute"],
      ]);
      for (const a of acts) {
        expect(typeof a.run).toBe("function");
        // each a drawing of the set's or its own
        expect(a.glyph, a.id).toBeTruthy();
      }
      expect(typeof acts[0]?.choices).toBe("function");
      expect(typeof acts[1]?.choices).toBe("function");
      expect(typeof acts[2]?.state).toBe("function");
    }
    for (const t of PANE_HELD_ACTS) expect(t.kind).toBe("action");
  });

  it("Mute is a switch under its one name: lit, its speaker struck through, once every pane is muted — never while one can sound", () => {
    const [, , sound] = PANE_ACTS;
    const ctx = (muted: boolean[]) => ({
      world: undefined as never,
      entities: muted.map((_, i) => i as never),
      props: (e: unknown) => ({ muted: muted[e as number] }),
      local: undefined,
    });
    expect(sound?.state?.(ctx([false]))).toEqual({ pressed: false });
    expect(sound?.state?.(ctx([true, false]))).toEqual({ pressed: false });
    const on = sound?.state?.(ctx([true, true]));
    expect([on?.pressed, on?.label]).toEqual([true, undefined]);
    expect(on?.glyph).not.toEqual(sound?.glyph);
    const [, , held] = PANE_HELD_ACTS;
    const one = (muted: boolean) => ({
      world: undefined as never,
      entity: 0 as never,
      props: () => ({ muted }),
      local: undefined,
    });
    expect(held?.state?.(one(false))).toEqual({ pressed: false });
    expect(held?.state?.(one(true))?.pressed).toBe(true);
  });

  it("the Device choices: every preset with its size, the current one marked, Turn for a phone, and Custom last with its fields", () => {
    const on = (id: string, viewport: readonly [number, number], agent = ""): PaneOn => ({
      device: deviceById(id) ?? CUSTOM_DEVICE,
      viewport,
      agent,
    });
    expect(deviceChoices([])).toBeUndefined();
    const laptop = deviceChoices([on("laptop", [1280, 800])]) ?? [];
    expect(laptop.map((c) => [c.id, c.label, c.hint, c.current === true, c.group])).toEqual([
      ["laptop", "Laptop", "1280 × 800", true, "devices"],
      ["desktop", "Desktop", "1440 × 900", false, "devices"],
      ["tablet", "iPad Air 11″", "820 × 1180", false, "devices"],
      ["phone", "iPhone 17 Pro", "402 × 874", false, "devices"],
      ["custom", "Custom size", undefined, false, "custom"],
    ]);
    // each preset by its own drawing, so the four stand on the bar, and each says the size it would cut the pane to
    expect(laptop.slice(0, 4).map((c) => [c.glyph, c.tries?.size])).toEqual(
      ["laptop", "desktop", "tablet", "phone"].map((id) => {
        const cut = cutOf(deviceById(id) ?? CUSTOM_DEVICE);
        return [id, { w: cut.w, h: cut.h }];
      }),
    );
    expect(laptop.at(-1)?.fields?.map((f) => [f.id, f.kind, f.value, f.min, f.max])).toEqual([
      ["width", "number", 1280, 320, 8192],
      ["height", "number", 800, 240, 8192],
      ["agent", "text", "", undefined, undefined],
    ]);
    // a pane resized by its handles: still its device, Custom's fields hold its own viewport
    expect(deviceChoices([on("laptop", [1400, 900])])?.at(-1)?.fields?.[0]?.value).toBe(1400);
    // two panes on different devices: none is current (the bar says Mixed), and none turns
    const mixed = deviceChoices([on("laptop", [1280, 800]), on("phone", [402, 874])]) ?? [];
    expect(mixed.filter((c) => c.current === true)).toEqual([]);
    expect(mixed.map((c) => c.id)).not.toContain("landscape");
    // a phone turns, and says the other way once turned
    expect(deviceChoices([on("phone", [402, 874])])?.find((c) => c.group === "turn")).toEqual({
      id: "landscape",
      label: "Turn to landscape",
      group: "turn",
    });
    expect(deviceChoices([on("phone", [874, 402])])?.find((c) => c.group === "turn")).toEqual({
      id: "portrait",
      label: "Turn to portrait",
      group: "turn",
    });
    // a pane on Custom: Custom current, its size in the hint, its agent in its field
    const custom = deviceChoices([on("custom", [960, 640], "Test/1")])?.at(-1);
    expect([custom?.current, custom?.hint, custom?.fields?.[2]?.value]).toEqual([
      true,
      "960 × 640",
      "Test/1",
    ]);
  });
});
