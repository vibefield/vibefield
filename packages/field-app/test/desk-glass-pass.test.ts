// @vitest-environment node
/**
 * LG-2b (2026-12-06) — THE GLASS IN THE DESK'S FRAME AS ICE'S OVER PASS (`desk-glass-pass.ts`; petition I65; DESIGN.md §5
 * "The glass in the desk's frame"). Node has no WebGPU, so the pass is made on a device that records what it is asked
 * (the at-work pass's rows' form); its shader compiles only on a GPU. What holds:
 *   MADE: one module, three pipelines — the two softening passes on the atlas's 8-bit format, the pieces on the frame's
 *     own, premultiplied — named `glass`, labelled `over/glass`;
 *   PREPARE answers the count and records the two softening passes (across, then down), each one instanced draw a piece
 *     over its cell, and nothing else; it reads the boxes anew at each prepare (the block says where each piece stands
 *     in that frame); none carried → 0, nothing recorded, nothing written;
 *   BENEATH: a new `beneath` makes a new bind group, the same one does not;
 *   THE ATLAS grows when the cells need more (the old textures let go) and is kept otherwise;
 *   DRAW is one instanced draw, four vertices a piece; DISPOSE leaves nothing and answers 0 after;
 *   THE SUMS: the WGSL's text names the kit's own constants — glass's index, the lamp, the guard's strength, the
 *     luminance and every number of the rim's light — at the kit's values (no Dawn reaches this package's rows: the
 *     drawn rows are `apps/plugin-playground/test/desk-glass.dawn.test.ts`, run by `pnpm still`).
 */
import type { OverFrame } from "@vibecook/ice/desk";
import { DAY_LIGHT } from "@vibecook/ice/desk/kit";
import {
  GLASS_INDEX,
  GLASS_LAMP,
  GLASS_LUMINANCE,
  GLASS_RIM,
  GUARD_STRENGTH,
} from "@vibefield/design-kit/glass";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DESK_GLASS,
  DESK_GLASS_HEAD,
  DESK_GLASS_PIECE,
  type DeskGlassPiece,
  type DeskGlassTokens,
} from "../src/field/desk/glass/desk-glass-model";
import { deskGlassPass } from "../src/field/desk/glass/desk-glass-pass";
import { DESK_GLASS_WGSL } from "../src/field/desk/glass/desk-glass-wgsl";

beforeEach(() => {
  vi.stubGlobal("GPUShaderStage", { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 });
  vi.stubGlobal("GPUBufferUsage", { COPY_DST: 8, UNIFORM: 64, STORAGE: 128 });
  vi.stubGlobal("GPUTextureUsage", {
    COPY_SRC: 1,
    COPY_DST: 2,
    TEXTURE_BINDING: 4,
    RENDER_ATTACHMENT: 16,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const TOKENS: DeskGlassTokens = {
  tint: [1, 1, 1, 0.16],
  blur: 4,
  thickness: 22,
  bezel: 16,
  saturate: 1.5,
  brightness: 1.04,
  floor: 0.38,
  ceiling: null,
  highlight: 1,
  shade: 0.12,
  shadows: [{ color: [0, 0, 0, 0.1], x: 0, y: 8, blur: 30, spread: 0 }],
};
const piece = (x: number, y: number, width = 40, height = 40): DeskGlassPiece => ({
  x,
  y,
  width,
  height,
  radius: Math.min(width, height) / 2,
  tokens: TOKENS,
});
const VIEW = { camX: 0, camY: 0, zoom: 1, width: 1440, height: 900, dpr: 2 } as const;

/** A device that records what the pass asks of it. */
function fakeDevice() {
  const made = {
    modules: [] as string[],
    pipelines: [] as GPURenderPipelineDescriptor[],
    textures: [] as { label: string; width: number; height: number; destroyed: boolean }[],
    buffers: [] as { label: string; size: number; destroyed: boolean }[],
    writes: [] as { buffer: string; floats: Float32Array }[],
    groups: [] as { label: string; texture: unknown }[],
    samplers: 0,
  };
  const device = {
    createBindGroupLayout: (d: GPUBindGroupLayoutDescriptor) => ({ label: d.label ?? "" }),
    createPipelineLayout: (d: GPUPipelineLayoutDescriptor) => ({ label: d.label ?? "" }),
    createShaderModule({ code }: GPUShaderModuleDescriptor) {
      made.modules.push(code);
      return { code, getCompilationInfo: async () => ({ messages: [] }) };
    },
    async createRenderPipelineAsync(d: GPURenderPipelineDescriptor) {
      made.pipelines.push(d);
      return { label: d.label ?? "" };
    },
    createSampler: (d: GPUSamplerDescriptor) => {
      made.samplers += 1;
      return { label: d.label ?? "" };
    },
    createBuffer(d: GPUBufferDescriptor) {
      const b = {
        label: d.label ?? "",
        size: d.size,
        destroyed: false,
        destroy() {
          b.destroyed = true;
        },
      };
      made.buffers.push(b);
      return b;
    },
    createTexture(d: GPUTextureDescriptor) {
      const [width, height] = d.size as number[];
      const t = {
        label: d.label ?? "",
        width: width ?? 0,
        height: height ?? 0,
        destroyed: false,
        createView: () => ({ label: `${d.label ?? ""} view` }),
        destroy() {
          t.destroyed = true;
        },
      };
      made.textures.push(t);
      return t;
    },
    createBindGroup(d: GPUBindGroupDescriptor) {
      const entries = [...d.entries];
      made.groups.push({ label: d.label ?? "", texture: entries.at(-1)?.resource });
      return { label: d.label ?? "" };
    },
    queue: {
      writeBuffer(b: { label: string }, _offset: number, data: Float32Array) {
        made.writes.push({ buffer: b.label, floats: data.slice() });
      },
    },
  } as unknown as GPUDevice;
  return { device, made };
}

/** An encoder that logs the passes it is asked to begin and what each is told. */
function recordingEncoder(log: string[]): GPUCommandEncoder {
  return {
    beginRenderPass(d: GPURenderPassDescriptor) {
      const [attachment] = [...d.colorAttachments];
      log.push(
        `begin ${d.label} into ${(attachment?.view as { label?: string } | undefined)?.label}`,
      );
      return recordingPass(log);
    },
  } as unknown as GPUCommandEncoder;
}

function recordingPass(log: string[]): GPURenderPassEncoder {
  return {
    setPipeline: (p: { label: string }) => log.push(`pipeline ${p.label}`),
    setBindGroup: (i: number, g: { label: string }) => log.push(`group ${i} ${g.label}`),
    draw: (...a: number[]) => log.push(`draw ${a.join(",")}`),
    end: () => log.push("end"),
  } as unknown as GPURenderPassEncoder;
}

async function harness() {
  const { device, made } = fakeDevice();
  const fx = { pieces: [piece(96, 16)] as DeskGlassPiece[], asked: 0 };
  const program = deskGlassPass({
    pieces: () => {
      fx.asked += 1;
      return fx.pieces;
    },
  });
  const pass = await program.create(device, "bgra8unorm", {} as never);
  const beneath = { label: "over/beneath" } as unknown as GPUTextureView;
  const frame = (over: Partial<OverFrame> = {}): OverFrame => ({
    now: 1_000,
    view: VIEW,
    size: { w: VIEW.width * VIEW.dpr, h: VIEW.height * VIEW.dpr },
    light: DAY_LIGHT,
    theme: {} as OverFrame["theme"],
    beneath,
    ...over,
  });
  return { program, pass, made, fx, frame, beneath };
}

describe("the glass's over pass: made", () => {
  it("is named glass, and makes one module and three pipelines — the softening on the atlas, the pieces premultiplied on the frame's format", async () => {
    const { program, made } = await harness();
    expect(program.name).toBe("glass");
    expect(made.modules).toHaveLength(1);
    expect(made.modules[0]).toContain(DESK_GLASS_WGSL.trim());
    expect(
      made.pipelines.map((p) => [
        p.label,
        p.vertex.entryPoint,
        p.fragment?.entryPoint,
        [...(p.fragment?.targets ?? [])][0]?.format,
        p.primitive?.topology,
      ]),
    ).toEqual([
      ["over/glass across", "cellVs", "across", "rgba8unorm", "triangle-strip"],
      ["over/glass down", "cellVs", "down", "rgba8unorm", "triangle-strip"],
      ["over/glass piece", "pieceVs", "pieceFs", "bgra8unorm", "triangle-strip"],
    ]);
    const blend = [...(made.pipelines[2]?.fragment?.targets ?? [])][0]?.blend;
    expect(blend?.color).toEqual({
      srcFactor: "one",
      dstFactor: "one-minus-src-alpha",
      operation: "add",
    });
    // the softening passes write their texels whole: no blend
    expect([...(made.pipelines[0]?.fragment?.targets ?? [])][0]?.blend).toBeUndefined();
  });
});

describe("the glass's over pass: each frame", () => {
  it("answers how many pieces it draws, records the two softening passes — across, then down — and nothing else", async () => {
    const { pass, fx, frame } = await harness();
    fx.pieces = [piece(96, 16), piece(470, 828, 500, 52), piece(152, 16, 180, 40)];
    const log: string[] = [];
    expect(pass.prepare(recordingEncoder(log), frame())).toBe(3);
    expect(log).toEqual([
      "begin over/glass across into over/glass across view",
      "pipeline over/glass across",
      "group 0 over/glass across",
      "draw 4,3",
      "end",
      "begin over/glass down into over/glass down view",
      "pipeline over/glass down",
      "group 0 over/glass down",
      "draw 4,3",
      "end",
    ]);
    const drawn: string[] = [];
    pass.draw(recordingPass(drawn));
    expect(drawn).toEqual(["pipeline over/glass piece", "group 0 over/glass piece", "draw 4,3"]);
  });

  it("reads the boxes anew at each prepare: the block says where each piece stands in that frame", async () => {
    const { pass, fx, frame, made } = await harness();
    const log: string[] = [];
    pass.prepare(recordingEncoder(log), frame());
    fx.pieces = [piece(120, 30)];
    pass.prepare(recordingEncoder(log), frame());
    expect(fx.asked).toBe(2);
    const blocks = made.writes.filter((w) => w.buffer === "over/glass block").map((w) => w.floats);
    expect(blocks).toHaveLength(2);
    const box = (floats: Float32Array | undefined): number[] => [
      ...(floats?.subarray(DESK_GLASS_HEAD, DESK_GLASS_HEAD + 4) ?? []),
    ];
    expect(box(blocks[0])).toEqual([116, 36, 20, 20]);
    expect(box(blocks[1])).toEqual([140, 50, 20, 20]);
    // the view, in CSS px and device px per CSS px
    expect([...(blocks[1]?.subarray(0, 4) ?? [])]).toEqual([1440, 900, 2, 2]);
  });

  it("with none carried answers 0 and records nothing, writes nothing and draws nothing", async () => {
    const { pass, fx, frame, made } = await harness();
    fx.pieces = [];
    const log: string[] = [];
    expect(pass.prepare(recordingEncoder(log), frame())).toBe(0);
    expect(log).toEqual([]);
    expect(made.writes).toEqual([]);
    const drawn: string[] = [];
    pass.draw(recordingPass(drawn));
    expect(drawn).toEqual([]);
    // a frame that drew, then one with none: the draw goes with it
    fx.pieces = [piece(96, 16)];
    pass.prepare(recordingEncoder(log), frame());
    fx.pieces = [];
    expect(pass.prepare(recordingEncoder([]), frame())).toBe(0);
    pass.draw(recordingPass(drawn));
    expect(drawn).toEqual([]);
  });

  it("draws at most eight: a ninth carried is left out", async () => {
    const { pass, fx, frame } = await harness();
    fx.pieces = Array.from({ length: 9 }, (_, i) => piece(10 + i * 60, 10));
    expect(pass.prepare(recordingEncoder([]), frame())).toBe(DESK_GLASS.most);
  });

  it("makes a new bind group over a new beneath, and keeps the one it made over the same", async () => {
    const { pass, frame, made, beneath } = await harness();
    const across = (): unknown[] =>
      made.groups.filter((g) => g.label === "over/glass across").map((g) => g.texture);
    pass.prepare(recordingEncoder([]), frame());
    pass.prepare(recordingEncoder([]), frame());
    expect(across()).toEqual([beneath]);
    const another = { label: "over/beneath again" } as unknown as GPUTextureView;
    pass.prepare(recordingEncoder([]), frame({ beneath: another }));
    pass.prepare(recordingEncoder([]), frame({ beneath: another }));
    expect(across()).toEqual([beneath, another]);
  });

  it("grows its atlas when the cells need more, letting the old textures go, and keeps it otherwise", async () => {
    const { pass, fx, frame, made } = await harness();
    pass.prepare(recordingEncoder([]), frame());
    const first = made.textures.slice();
    expect(first.map((t) => [t.label, t.width, t.height])).toEqual([
      ["over/glass across", 128, 128],
      ["over/glass down", 128, 128],
    ]);
    fx.pieces = [piece(10, 10, 20, 20)];
    pass.prepare(recordingEncoder([]), frame());
    expect(made.textures).toHaveLength(2);
    fx.pieces = [piece(470, 828, 500, 52)];
    pass.prepare(recordingEncoder([]), frame());
    expect(made.textures.slice(2).map((t) => [t.label, t.width, t.height])).toEqual([
      ["over/glass across", 576, 128],
      ["over/glass down", 576, 128],
    ]);
    expect(first.every((t) => t.destroyed)).toBe(true);
    // the block says the atlas's own size, whatever the cells needed
    const last = made.writes.at(-1)?.floats;
    expect([...(last?.subarray(4, 8) ?? [])]).toEqual([576, 128, 1, DESK_GLASS.margin]);
    expect(last?.[DESK_GLASS_HEAD + DESK_GLASS_PIECE + 0]).toBe(0);
  });

  it("leaves nothing when disposed, and answers 0 after", async () => {
    const { pass, frame, made } = await harness();
    pass.prepare(recordingEncoder([]), frame());
    pass.dispose();
    expect(made.buffers.every((b) => b.destroyed)).toBe(true);
    expect(made.textures.every((t) => t.destroyed)).toBe(true);
    const log: string[] = [];
    expect(pass.prepare(recordingEncoder(log), frame())).toBe(0);
    pass.draw(recordingPass(log));
    expect(log).toEqual([]);
    pass.dispose();
  });
});

describe("the shader's sums are the kit's: its text names the model's own constants at the kit's values", () => {
  const constant = (name: string): string =>
    DESK_GLASS_WGSL.match(new RegExp(`^const ${name}: [^=]+= ([^;]+);$`, "mu"))?.[1] ?? "";
  const floats = (text: string): number[] =>
    (text.replace(/vec\df/gu, "").match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gu) ?? []).map(Number);

  it("glass's index, the lamp's direction, the guard's strength and the luminance", () => {
    expect(floats(constant("IOR"))).toEqual([GLASS_INDEX]);
    expect(floats(constant("LAMP"))).toEqual([GLASS_LAMP.x, GLASS_LAMP.y]);
    expect(floats(constant("GUARD"))).toEqual([GUARD_STRENGTH]);
    expect(floats(constant("LUMA"))).toEqual([...GLASS_LUMINANCE]);
  });

  it("every number of the rim's light", () => {
    const names: Record<keyof typeof GLASS_RIM, string> = {
      toward: "RIM_TOWARD",
      away: "RIM_AWAY",
      awayShare: "RIM_AWAY_SHARE",
      line: "RIM_LINE",
      lineWeight: "RIM_LINE_WEIGHT",
      glowReach: "RIM_GLOW_REACH",
      glowWeight: "RIM_GLOW_WEIGHT",
      even: "RIM_EVEN",
      shadeReach: "RIM_SHADE_REACH",
      shadeBase: "RIM_SHADE_BASE",
      shadeAway: "RIM_SHADE_AWAY",
    };
    for (const [key, name] of Object.entries(names)) {
      expect(floats(constant(name)), name).toEqual([GLASS_RIM[key as keyof typeof GLASS_RIM]]);
      // and the rim's light reads it
      expect(DESK_GLASS_WGSL.split(name).length, name).toBeGreaterThan(2);
    }
  });

  it("draws no colour fringe: the glass reads the softened desk once a pixel, and never across the whole frame", () => {
    const glassAt = DESK_GLASS_WGSL.slice(DESK_GLASS_WGSL.indexOf("fn glassAt("));
    expect(glassAt.slice(0, glassAt.indexOf("\n}\n")).match(/frosted\(/gu)).toHaveLength(1);
    // the pieces' quads are the box grown by its reach: no full-screen triangle
    expect(DESK_GLASS_WGSL).not.toMatch(/vertex_index\) i: u32\) -> @builtin\(position\)/u);
  });
});
