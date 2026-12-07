// LG-2b (2026-12-06) — THE GLASS IN THE DESK'S FRAME ON DAWN (`packages/field-app/src/field/desk/glass/desk-glass-pass.ts`;
// ICE petition I65; DESIGN.md §5 "The glass in the desk's frame"). The app's own rows cannot reach a GPU, so the over pass
// is made here on Node's WebGPU (the `webgpu` package, this CLI's devDependency), its WGSL compiled on a real device, and
// driven as ICE drives an over pass: its `prepare` records into an encoder with a `beneath` of known texels, the frame is
// laid whole into a target and its `draw` drawn over it, one submit. One piece, 100 × 60 at corners 30, read back and
// held to the kit's optics (the design kit's `glass/`), the lens's own model:
//  - the shift: over a ground whose red says its column, a pixel in the piece's left rim reads the column the kit's
//    `refractShift` says (inward), and the flat middle reads its own;
//  - the guard's two forms: a dark ground lifted toward the floor by day, a white ground dimmed toward the ceiling by
//    night, by the lens's sums;
//  - the rim's light: over a grey ground, the kit's `rimLight` laid over it at the top rim;
//  - the shadow: outside the piece, under it, the ground darkens; inside, no shadow.
// Host-bound and out of CI, as every still here: `pnpm still` runs it. Nothing is written to disk.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// the kit's optics by path, as the at-work row reaches field-app's pass (this CLI does not depend on the kit)
import {
  GLASS_LAMP,
  type LightStrengths,
  refractShift,
  rimLight,
} from "../../../packages/design-kit/src/glass/glass-optics";
import { GUARD_STRENGTH } from "../../../packages/design-kit/src/glass/lens-registry";
import type {
  DeskGlassPiece,
  DeskGlassTokens,
} from "../../../packages/field-app/src/field/desk/glass/desk-glass-model";
import { deskGlassPass } from "../../../packages/field-app/src/field/desk/glass/desk-glass-pass";
import { type StillGpu, stillGpu } from "../src/still";

/** The canvas: 256 × 128 CSS px at one device px each (a column's red is its x). */
const W = 256;
const H = 128;
/** The piece: 100 × 60 at (78, 34), its corners 30 (so the bezel is the token's 16). */
const BOX = { x: 78, y: 34, width: 100, height: 60, radius: 30 } as const;
const FORMAT: GPUTextureFormat = "rgba8unorm";

/** The tokens with everything but the part a row reads turned off: no tint, no colour, no light, no shadow. */
const BARE: DeskGlassTokens = {
  tint: [1, 1, 1, 0],
  blur: 4,
  thickness: 22,
  bezel: 16,
  saturate: 1,
  brightness: 1,
  floor: null,
  ceiling: null,
  highlight: 0,
  shade: 0,
  shadows: [],
};

let gpu: StillGpu | undefined;

beforeAll(async () => {
  gpu = await stillGpu();
}, 120_000);

afterAll(async () => {
  await gpu?.destroy();
});

/** One frame: `ground(x, y)` as the texels beneath, the pass drawing `tokens` over it; the target's RGBA bytes. */
async function drawn(
  ground: (x: number, y: number) => readonly [number, number, number],
  tokens: DeskGlassTokens,
): Promise<Uint8Array> {
  const device = gpu?.device;
  if (device === undefined) throw new Error("no device");
  const texels = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = ground(x, y);
      texels.set([r, g, b, 255], (y * W + x) * 4);
    }
  }
  const beneath = device.createTexture({
    label: "beneath",
    size: [W, H],
    format: FORMAT,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
  });
  device.queue.writeTexture({ texture: beneath }, texels, { bytesPerRow: W * 4 }, [W, H]);
  const target = device.createTexture({
    label: "target",
    size: [W, H],
    format: FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
  });
  const piece: DeskGlassPiece = { ...BOX, tokens };
  const program = deskGlassPass({ pieces: () => [piece] });
  device.pushErrorScope("validation");
  const pass = await program.create(device, FORMAT, {} as never);
  const encoder = device.createCommandEncoder();
  const count = pass.prepare(encoder, {
    now: 0,
    view: { camX: 0, camY: 0, zoom: 1, width: W, height: H, dpr: 1 },
    size: { w: W, h: H },
    light: {} as never,
    theme: {} as never,
    beneath: beneath.createView(),
  });
  expect(count).toBe(1);
  // the frame laid whole, as ICE lays it, then the over pass's draw over it
  encoder.copyTextureToTexture({ texture: beneath }, { texture: target }, [W, H]);
  const over = encoder.beginRenderPass({
    colorAttachments: [{ view: target.createView(), loadOp: "load", storeOp: "store" }],
  });
  pass.draw(over);
  over.end();
  const read = device.createBuffer({
    size: W * H * 4,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  encoder.copyTextureToBuffer({ texture: target }, { buffer: read, bytesPerRow: W * 4 }, [W, H]);
  device.queue.submit([encoder.finish()]);
  const error = await device.popErrorScope();
  expect(error?.message ?? null).toBeNull();
  await read.mapAsync(GPUMapMode.READ);
  const bytes = new Uint8Array(read.getMappedRange().slice(0));
  read.unmap();
  read.destroy();
  pass.dispose();
  beneath.destroy();
  target.destroy();
  return bytes;
}

/** The pixel at (x, y): [r, g, b, a]. */
const at = (bytes: Uint8Array, x: number, y: number): number[] => [
  ...bytes.subarray((y * W + x) * 4, (y * W + x) * 4 + 4),
];

describe("the glass in the desk's frame, drawn on Dawn and held to the kit's optics", () => {
  it("reads the rim inward by the kit's refractShift, and the flat middle where it stands", async () => {
    // red says the column, green the row: a linear ground the frost leaves linear
    const bytes = await drawn((x, y) => [x, y, 0], BARE);
    const row = BOX.y + BOX.height / 2;
    for (const depth of [0.5, 1.5, 3.5, 6.5, 10.5, 20.5]) {
      const x = BOX.x + depth - 0.5;
      // the column read, from its red: a pixel's own column at its centre, plus the shift (an 8-bit atlas between)
      const want = x + refractShift(depth, 16, 22);
      const [red = 0, green = 0] = at(bytes, x, row);
      expect(
        Math.abs(red - want),
        `depth ${depth}: read ${red}, the kit's ${want.toFixed(2)}`,
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(green - row), `depth ${depth}`).toBeLessThanOrEqual(1);
    }
    // the shift is real at the rim: half a pixel in, the column read is ten further in
    expect(refractShift(0.5, 16, 22)).toBeGreaterThan(10);
  });

  it("guards by day: a dark ground lifted 85% of the way to the floor, the lift added to each channel", async () => {
    const dark = 20;
    const bytes = await drawn(() => [dark, dark, dark], { ...BARE, floor: 0.38 });
    const lum = dark / 255;
    const want = (lum + GUARD_STRENGTH * (0.38 - lum)) * 255;
    const [r = 0, g = 0, b = 0] = at(bytes, BOX.x + 50, BOX.y + 30);
    for (const channel of [r, g, b]) expect(Math.abs(channel - want)).toBeLessThanOrEqual(1.5);
  });

  it("guards by night: a white ground dimmed by one less 85% of its excess over the ceiling (0.49 at 0.4)", async () => {
    const bytes = await drawn(() => [255, 255, 255], { ...BARE, ceiling: 0.4 });
    const want = (1 - GUARD_STRENGTH * (1 - 0.4)) * 255;
    expect(want / 255).toBeCloseTo(0.49, 2);
    const [r = 0] = at(bytes, BOX.x + 50, BOX.y + 30);
    expect(Math.abs(r - want)).toBeLessThanOrEqual(1.5);
  });

  it("lays the kit's rim light over the glass where the top rim faces the lamp", async () => {
    const grey = 128;
    const strengths: LightStrengths = { highlight: 1, shade: 0.12 };
    const bytes = await drawn(() => [grey, grey, grey], { ...BARE, ...strengths });
    // the top rim's middle: its outward normal is (0, -1), toward the lamp at the upper left
    expect(-GLASS_LAMP.y).toBeGreaterThan(0.5);
    const x = BOX.x + BOX.width / 2;
    for (const depth of [0.5, 2.5, 6.5, 12.5]) {
      const { lit, shaded } = rimLight(depth, 0, -1, 16, strengths);
      const alpha = lit + shaded * (1 - lit);
      const want = (grey / 255) * (1 - alpha) * 255 + lit * 255;
      const [r = 0] = at(bytes, x, BOX.y + depth - 0.5);
      expect(Math.abs(r - want), `depth ${depth}`).toBeLessThanOrEqual(2);
    }
  });

  it("casts the piece's shadow outside it and never inside it", async () => {
    const light = 230;
    const bytes = await drawn(() => [light, light, light], {
      ...BARE,
      shadows: [{ color: [0, 0, 0, 0.42], x: 0, y: 8, blur: 30, spread: 0 }],
    });
    const below = at(bytes, BOX.x + 50, BOX.y + BOX.height + 6)[0] ?? 0;
    const far = at(bytes, 4, 4)[0] ?? 0;
    const inside = at(bytes, BOX.x + 50, BOX.y + 30)[0] ?? 0;
    expect(below).toBeLessThan(light - 20);
    expect(Math.abs(far - light)).toBeLessThanOrEqual(2);
    expect(Math.abs(inside - light)).toBeLessThanOrEqual(1.5);
  });
});
