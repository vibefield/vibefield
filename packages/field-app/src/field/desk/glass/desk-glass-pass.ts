import type { OverFrame, OverPass, OverPassProgram } from "@vibecook/ice/desk";
import {
  bindGroup,
  bindLayout,
  compile,
  compose,
  renderPipeline,
  uniformBuffer,
} from "@vibecook/ice/desk/engine";
import {
  DESK_GLASS,
  DESK_GLASS_FLOATS,
  type DeskGlassPiece,
  type DeskGlassView,
  deskGlassCells,
  packDeskGlass,
} from "./desk-glass-model";
import { DESK_GLASS_BINDING, DESK_GLASS_WGSL } from "./desk-glass-wgsl";

// THE GLASS IN THE DESK'S FRAME AS ICE'S OVER PASS (LG-2b, 2026-12-06; ICE petition I65; DESIGN.md §5 "The glass in the
// desk's frame"). The program `DeskLayerHandle.overPass` takes, named `glass`: drawn LAST, over the whole presented frame,
// handed that frame as a texture (`beneath`) to read.
//
// EACH FRAME (`prepare`): the pieces carried in this frame are asked of the seams — each one's border box read NOW,
// relative to the desk's canvas (a forced layout in the desk's own frame, wanted: the glass stands where the element
// stands in this frame, also while its size or its place moves), with its tokens — and with none the pass answers 0 and
// records nothing (it rests, by ICE's rule, until its door's `wake`). With some: their cells of the atlas (half the
// pixels each way, the margin round each), the block written, and TWO passes recorded into the frame's encoder that
// soften the places they stand from `beneath` into the pass's own atlas — across, then down. `draw` is ONE instanced
// draw into ICE's over pass: a quad a piece covering it and its shadow's reach, premultiplied over the frame ICE laid.
// Never a full-screen draw.
//
// WHAT IT KEEPS: its block; the atlas's two textures, grown when the cells need more (the old ones are bound by no
// unsubmitted command: each frame records its own); the bind group that reads `beneath`, kept per `beneath` object —
// ICE may hand another (a new size, an idle let-go). `due`: none — the carrier wakes the door when a piece is carried
// or let go, or its box or tokens may have moved.

/** The atlas's format: the softened desk, as the page's bytes are, 8 bits a channel. */
const ATLAS_FORMAT: GPUTextureFormat = "rgba8unorm";

/** Premultiplied over what ICE laid: the shadow as colour with alpha outside the piece, the glass opaque inside. */
const PREMULTIPLIED: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
};

/** What the pass reads beyond the frame (the carrier's; a test's stand-in). */
export interface DeskGlassPassSeams {
  /** The pieces carried in this frame, at most `DESK_GLASS.most`: each one's border box read now, CSS px of the desk's
   * canvas, with its corner and its tokens. The carrier lets go of a piece no longer wholly inside the canvas before
   * it answers. */
  readonly pieces: (frame: Pick<OverFrame, "view" | "size">) => readonly DeskGlassPiece[];
}

/** LG-2b (2026-12-06): the glass in the desk's frame, as a host's over pass for `DeskLayerHandle.overPass`. */
export function deskGlassPass(seams: DeskGlassPassSeams): OverPassProgram {
  return {
    name: DESK_GLASS.name,
    create: (device, format) => createDeskGlassPass(device, format, seams),
  };
}

/** The atlas's two textures and the groups that read them. */
interface Atlas {
  readonly width: number;
  readonly height: number;
  readonly across: GPUTexture;
  readonly down: GPUTexture;
  readonly acrossView: GPUTextureView;
  readonly downView: GPUTextureView;
  /** the down pass reads the across texture */
  readonly downGroup: GPUBindGroup;
  /** the pieces read the down texture */
  readonly pieceGroup: GPUBindGroup;
}

async function createDeskGlassPass(
  device: GPUDevice,
  format: GPUTextureFormat,
  seams: DeskGlassPassSeams,
): Promise<OverPass> {
  const label = DESK_GLASS.label;
  const B = DESK_GLASS_BINDING;
  const layout = bindLayout(
    device,
    [
      { binding: B.block, stages: ["vertex", "fragment"], buffer: "uniform" },
      { binding: B.sampler, stages: ["fragment"], sampler: "filtering" },
      { binding: B.texture, stages: ["fragment"], texture: "float" },
    ],
    label,
  );
  const module = await compile(device, compose({ entry: { label, text: DESK_GLASS_WGSL } }));
  const pipelineLayout = device.createPipelineLayout({ label, bindGroupLayouts: [layout] });
  const strip = (name: string, vertex: string, fragment: string, target: GPUTextureFormat) =>
    renderPipeline(device, {
      label: `${label} ${name}`,
      layout: pipelineLayout,
      module,
      vertex,
      fragment,
      format: target,
      topology: "triangle-strip",
      ...(name === "piece" ? { blend: PREMULTIPLIED } : {}),
    });
  const [across, down, piece] = await Promise.all([
    strip("across", "cellVs", "across", ATLAS_FORMAT),
    strip("down", "cellVs", "down", ATLAS_FORMAT),
    strip("piece", "pieceVs", "pieceFs", format),
  ]);
  const sampler = device.createSampler({
    label: `${label} sampler`,
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  });
  const block = uniformBuffer(device, DESK_GLASS_FLOATS * 4, `${label} block`);
  const floats = new Float32Array(DESK_GLASS_FLOATS);
  let atlas: Atlas | null = null;
  let beneath: GPUTextureView | null = null;
  let beneathGroup: GPUBindGroup | null = null;
  let count = 0;
  let disposed = false;

  /** The atlas, grown to hold `width × height` texels. */
  const atlasFor = (width: number, height: number): Atlas => {
    if (atlas !== null && atlas.width >= width && atlas.height >= height) return atlas;
    const w = Math.max(width, atlas?.width ?? 0);
    const h = Math.max(height, atlas?.height ?? 0);
    atlas?.across.destroy();
    atlas?.down.destroy();
    const texture = (name: string): GPUTexture =>
      device.createTexture({
        label: `${label} ${name}`,
        size: [w, h],
        format: ATLAS_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
    const acrossTexture = texture("across");
    const downTexture = texture("down");
    const acrossView = acrossTexture.createView();
    const downView = downTexture.createView();
    atlas = {
      width: w,
      height: h,
      across: acrossTexture,
      down: downTexture,
      acrossView,
      downView,
      downGroup: bindGroup(device, layout, [block, sampler, acrossView], `${label} down`),
      pieceGroup: bindGroup(device, layout, [block, sampler, downView], `${label} piece`),
    };
    return atlas;
  };

  /** One of the two softening passes: a strip a piece over its cell. */
  const soften = (
    encoder: GPUCommandEncoder,
    name: string,
    target: GPUTextureView,
    pipeline: GPURenderPipeline,
    group: GPUBindGroup,
    pieces: number,
  ): void => {
    const pass = encoder.beginRenderPass({
      label: `${label} ${name}`,
      colorAttachments: [
        { view: target, loadOp: "clear", clearValue: [0, 0, 0, 0], storeOp: "store" },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.draw(4, pieces);
    pass.end();
  };

  return {
    prepare(encoder, frame) {
      count = 0;
      if (disposed) return 0;
      const pieces = seams.pieces(frame).slice(0, DESK_GLASS.most);
      // none carried: nothing recorded, and the pass rests until its door is woken
      if (pieces.length === 0) return 0;
      const view: DeskGlassView = {
        width: frame.view.width,
        height: frame.view.height,
        pixelWidth: frame.size.w,
        pixelHeight: frame.size.h,
      };
      const dpr = view.width > 0 ? view.pixelWidth / view.width : frame.view.dpr;
      const cells = deskGlassCells(pieces, dpr);
      const room = atlasFor(cells.width, cells.height);
      device.queue.writeBuffer(block, 0, packDeskGlass(pieces, cells.cells, view, room, floats));
      if (beneathGroup === null || frame.beneath !== beneath) {
        beneath = frame.beneath;
        beneathGroup = bindGroup(
          device,
          layout,
          [block, sampler, frame.beneath],
          `${label} across`,
        );
      }
      soften(encoder, "across", room.acrossView, across, beneathGroup, pieces.length);
      soften(encoder, "down", room.downView, down, room.downGroup, pieces.length);
      count = pieces.length;
      return count;
    },
    draw(pass) {
      if (count === 0 || atlas === null) return;
      pass.setPipeline(piece);
      pass.setBindGroup(0, atlas.pieceGroup);
      pass.draw(4, count);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      block.destroy();
      atlas?.across.destroy();
      atlas?.down.destroy();
      atlas = null;
      beneath = null;
      beneathGroup = null;
      count = 0;
    },
  };
}
