/// <reference types="@webgpu/types" />
// The reference above: this file names the WebGPU globals a kind's pass is written against, and a program that reaches
// it through the HOST does not list `@webgpu/types` in its own tsconfig. The map's own dependency answers for its names.
//
// The map pass — every map's PARTS, instanced: a quad a part (record.ts), one `shade_part` per covered fragment,
// premultiplied, through the slot's presence and its portal chain. It binds the slot's ONE view block (the kit's
// `MatPass.view` — never written, never copied), the slot's gobo silhouette and the blue noise, its maps' persistent
// records (a map keeps its slot and is written only when its record changed — a pan writes nothing), and three things
// every slot shares: THE PARTS (`MapParts` — every map's parts in sheet units, a map's range rewritten only when its
// layout, its glide or its marks move), THE PEN (the kit's: the kind's RUN STORE, `createHandRuns` — every idea's glyph
// run, its marks and its wash — the face the ideas are read in, `handAtlasGpu`, with its sampler), and the pipelines.
// Each slot keeps its own DRAW LIST — instance → (its map's paint index, its part), the maps in paint order and each
// map's parts in their own (the paper, the words, the strokes, the pencil) — so a run of maps is ONE draw, and its own
// knobs: the pen's clock, the only thing a frame writes while the pen moves.

import {
  bindGroup,
  bindLayout,
  type ComposeOptions,
  compile,
  compose,
  createHandRuns,
  createRecordStore,
  HAND_BINDINGS,
  type HandAtlas,
  type HandRun,
  type HandRuns,
  type HandRunsStats,
  handAtlasGpu,
  handSampler,
  type InkWash,
  type KindExtra,
  type KindPass,
  litByOwn,
  type MatPass,
  type PenKey,
  penNow,
  type RecordStore,
  renderPipeline,
  type SlotContext,
  sentBytes,
  storageBuffer,
  uniformBuffer,
  writeChanged,
} from "@vibefield/plugin-sdk/desk";
import {
  MAX_MAPS,
  MapKnobs,
  MapSheet,
  PART,
  PART_FLOATS,
  putPart,
  type SheetInstance,
  sheetValues,
} from "./record";

/** Premultiplied "source over" — every desk object's blend. */
const BLEND_PREMUL: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
};

const PART_BYTES = PART_FLOATS * 4;
/** Parts the store holds at first, and the most it grows to (a map of two thousand ideas takes some thirty thousand). */
const PARTS_FIRST = 1024;
const PARTS_MAX = 1 << 20;

/** A map's parts in the store: where they begin and how many they are. */
export interface PartRange {
  readonly base: number;
  readonly count: number;
}

interface Room {
  base: number;
  room: number;
  count: number;
  data: Float32Array<ArrayBuffer>;
}

/**
 * THE PARTS — one storage buffer of `MapPart`s the root pass makes and every slot's pass binds: each map's parts in a
 * range of its own, with room to grow. A write that fits its range rewrites that range alone; one that does not takes
 * new room at the end, and when the end is reached the store is packed again (and doubled when it must), which turns
 * `version` over so every pass holding a bind group over the old buffer rebinds. Part 0 is a paper alone: a map whose
 * parts are not written yet (a desk with no state for it) is still drawn as its sheet.
 */
export class MapParts {
  private buffer: GPUBuffer;
  private capacity = PARTS_FIRST;
  private tail = 1;
  private versionNow = 0;
  private readonly rooms = new Map<PenKey, Room>();
  private readonly device: GPUDevice;

  constructor(device: GPUDevice) {
    this.device = device;
    this.buffer = this.make(this.capacity);
    this.writePaper();
  }

  private make(parts: number): GPUBuffer {
    return storageBuffer(this.device, parts * PART_BYTES, "mind-map/parts");
  }
  private writePaper(): void {
    const paper = new Float32Array(PART_FLOATS);
    putPart(paper, 0, PART.paper, []);
    this.device.queue.writeBuffer(this.buffer, 0, paper);
  }

  /** The buffer as a pass binds it. */
  view(): GPUBuffer {
    return this.buffer;
  }
  /** Turns over whenever the buffer is remade (a growth). */
  version(): number {
    return this.versionNow;
  }
  /** Map `key`'s parts, or the lone paper every map without parts draws. */
  rangeOf(key: PenKey): PartRange {
    const r = this.rooms.get(key);
    return r === undefined ? { base: 0, count: 1 } : { base: r.base, count: r.count };
  }
  /** Parts written, and the parts the store holds. */
  stats(): { readonly maps: number; readonly used: number; readonly capacity: number } {
    let used = 1;
    for (const r of this.rooms.values()) used += r.count;
    return { maps: this.rooms.size, used, capacity: this.capacity };
  }

  /** Map `key`'s parts written: `count` parts of `data`. False when the device holds no more (the map draws its paper alone). */
  write(key: PenKey, data: Float32Array, count: number): boolean {
    const floats = count * PART_FLOATS;
    let r = this.rooms.get(key);
    if (r !== undefined && count <= r.room) {
      r.count = count;
      if (r.data.length < floats) r.data = new Float32Array(r.room * PART_FLOATS);
      r.data.set(data.subarray(0, floats));
      this.device.queue.writeBuffer(this.buffer, r.base * PART_BYTES, r.data, 0, floats);
      return true;
    }
    const room = Math.max(8, Math.ceil(count * 1.25));
    if (room + 1 > PARTS_MAX) return false;
    const mine = new Float32Array(room * PART_FLOATS);
    mine.set(data.subarray(0, floats));
    if (r !== undefined) this.rooms.delete(key);
    if (this.tail + room > this.capacity && !this.pack(room)) {
      return false;
    }
    r = { base: this.tail, room, count, data: mine };
    this.tail += room;
    this.rooms.set(key, r);
    this.device.queue.writeBuffer(this.buffer, r.base * PART_BYTES, mine, 0, floats);
    return true;
  }

  /** Every map's range packed from the start, with `more` parts free after them: the buffer doubled until they fit. */
  private pack(more: number): boolean {
    let need = 1 + more;
    for (const r of this.rooms.values()) need += r.room;
    if (need > PARTS_MAX) return false;
    let capacity = this.capacity;
    while (capacity < need) capacity *= 2;
    if (capacity !== this.capacity) {
      this.buffer.destroy();
      this.capacity = capacity;
      this.buffer = this.make(capacity);
      this.versionNow += 1;
      this.writePaper();
    }
    this.tail = 1;
    for (const r of this.rooms.values()) {
      r.base = this.tail;
      this.tail += r.room;
      this.device.queue.writeBuffer(
        this.buffer,
        r.base * PART_BYTES,
        r.data,
        0,
        r.count * PART_FLOATS,
      );
    }
    // the ranges moved: every slot's draw list is made again
    this.moved += 1;
    return true;
  }
  /** Turns over whenever a range moved (a pack): a draw list made before it is stale. */
  moved = 0;

  /** Map `key`'s room given back (it left the desk). */
  free(key: PenKey): void {
    this.rooms.delete(key);
  }

  dispose(): void {
    this.buffer.destroy();
    this.rooms.clear();
  }
}

/** A bitmap's place in the raster atlas, texels. */
export interface RasterAt {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A raster as the host's text raster draws it: r8 coverage rows, row 0 at the top. */
export interface RasterBitmap {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly w: number;
  readonly h: number;
}

/** The raster atlas's side at first, and the most it grows to. */
const RASTER_FIRST = 1024;
const RASTER_MOST = 4096;

/**
 * THE RASTER ATLAS — one r8 texture the root pass makes and every slot's pass binds: the words of each idea on the
 * raster's road (a letter the pen's face lacks, no face lent), a bitmap each, packed on shelves with a texel between
 * them. It keeps no bitmap of its own: when a bitmap finds no room the atlas doubles, and at its most it is emptied —
 * either way `version` turns over and the writing lays every bitmap again (more coarsely, if it must).
 */
export class MapRaster {
  private texture: GPUTexture;
  private viewNow: GPUTextureView;
  private sideNow = RASTER_FIRST;
  private versionNow = 0;
  private shelves: { y: number; h: number; x: number }[] = [];
  private foot = 0;
  private readonly rooms = new Map<PenKey, RasterAt>();
  private readonly device: GPUDevice;

  constructor(device: GPUDevice) {
    this.device = device;
    this.texture = this.make(this.sideNow);
    this.viewNow = this.texture.createView({ dimension: "2d" });
  }
  private make(side: number): GPUTexture {
    return this.device.createTexture({
      label: "mind-map/raster",
      size: [side, side],
      format: "r8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
  }
  /** The atlas as a pass binds it. */
  view(): GPUTextureView {
    return this.viewNow;
  }
  /** Turns over whenever the atlas is remade or emptied: every bitmap in it is gone. */
  version(): number {
    return this.versionNow;
  }
  /** Is the atlas at its most (a bitmap that finds no room now must be laid more coarsely)? */
  full(): boolean {
    return this.sideNow >= RASTER_MOST;
  }
  private empty(): void {
    this.shelves = [];
    this.foot = 0;
    this.rooms.clear();
    this.versionNow += 1;
  }

  /** Lay `bitmap` for `key`: where it lies, or undefined — no room: the atlas was doubled or emptied, and all is laid again. */
  place(key: PenKey, bitmap: RasterBitmap): RasterAt | undefined {
    const w = Math.min(bitmap.w, this.sideNow - 1);
    const h = Math.min(bitmap.h, this.sideNow - 1);
    if (w <= 0 || h <= 0) return undefined;
    let at: RasterAt | undefined;
    const had = this.rooms.get(key);
    if (had !== undefined && had.w === w && had.h === h) at = had;
    if (at === undefined)
      for (const s of this.shelves)
        if (s.h >= h + 1 && s.h <= (h + 1) * 1.5 && s.x + w + 1 <= this.sideNow) {
          at = { x: s.x, y: s.y, w, h };
          s.x += w + 1;
          break;
        }
    if (at === undefined && this.foot + h + 1 <= this.sideNow) {
      this.shelves.push({ y: this.foot, h: h + 1, x: w + 1 });
      at = { x: 0, y: this.foot, w, h };
      this.foot += h + 1;
    }
    if (at === undefined) {
      if (this.sideNow < RASTER_MOST) {
        this.texture.destroy();
        this.sideNow *= 2;
        this.texture = this.make(this.sideNow);
        this.viewNow = this.texture.createView({ dimension: "2d" });
      }
      this.empty();
      return undefined;
    }
    this.rooms.set(key, at);
    this.device.queue.writeTexture(
      { texture: this.texture, origin: [at.x, at.y] },
      bitmap.bytes,
      { offset: 0, bytesPerRow: bitmap.w, rowsPerImage: bitmap.h },
      [w, h, 1],
    );
    return at;
  }
  /** `key`'s bitmap is no longer read (its room is found again when the atlas is next emptied). */
  free(key: PenKey): void {
    this.rooms.delete(key);
  }
  dispose(): void {
    this.texture.destroy();
  }
}

/**
 * THE MAP'S ROOM — what the writing writes through, every slot's the same: a map's parts, an idea's run written into
 * the kind's run store (its base for the idea's part, −1 when the device holds no more), its room given back, its
 * selection's wash rewritten alone, the face the ideas are read in bound, the pen's time told to every slot's knobs.
 */
export interface MapRoom {
  parts(key: PenKey, data: Float32Array, count: number): boolean;
  freeParts(key: PenKey): void;
  write(key: PenKey, run: HandRun): number;
  free(key: PenKey): void;
  wash(key: PenKey, wash: InkWash): boolean;
  face(atlas: HandAtlas): void;
  at(ms: number): void;
  stats(): HandRunsStats;
  /** The raster's road: a bitmap laid in the raster atlas (undefined: no room — all is laid again), let go, and the atlas's turn. */
  raster(key: PenKey, bitmap: RasterBitmap): RasterAt | undefined;
  freeRaster(key: PenKey): void;
  rasterVersion(): number;
  rasterFull(): boolean;
}

interface SheetShared {
  readonly layout: GPUBindGroupLayout;
  readonly pipeline: GPURenderPipeline;
  /** The same, for a slot lit from elsewhere (a mini mat's inside): `LIT_ELSEWHERE` is a pipeline constant. */
  readonly litPipeline: GPURenderPipeline;
  readonly goboSampler: GPUSampler;
  readonly noiseSampler: GPUSampler;
  readonly parts: MapParts;
  readonly raster: MapRaster;
  readonly rasterSampler: GPUSampler;
  readonly runs: HandRuns;
  /** The face every idea is read in (one a pass) — a texel of nothing until one lands (no idea reads it before). */
  face: { readonly atlas: HandAtlas | undefined; readonly view: GPUTextureView };
  readonly blank: GPUTexture;
  readonly handSampler: GPUSampler;
  faceVersion: number;
  /** The pen's time, ms on the desk's clock (the writing's `at`): every slot's knobs carry it as `penNow`. */
  penMs: number;
}

function roomOf(device: GPUDevice, shared: SheetShared): MapRoom {
  const { runs, parts, raster } = shared;
  return {
    raster: (key, bitmap) => raster.place(key, bitmap),
    freeRaster: (key) => raster.free(key),
    rasterVersion: () => raster.version(),
    rasterFull: () => raster.full(),
    parts: (key, data, count) => parts.write(key, data, count),
    freeParts: (key) => parts.free(key),
    write: (key, run) => runs.write(key, run),
    free: (key) => {
      runs.free(key);
    },
    wash: (key, wash) => runs.wash(key, wash),
    face: (atlas) => {
      if (shared.face.atlas === atlas) return;
      shared.face = { atlas, view: handAtlasGpu(device, atlas).view };
      shared.faceVersion += 1;
    },
    at: (ms) => {
      shared.penMs = ms;
    },
    stats: () => runs.stats(),
  };
}

export class SheetPass implements KindPass<SheetInstance> {
  readonly name = "mind-map/sheets";
  /** The maps' persistent records (a slot per map while it is drawn, written when it changed). */
  private readonly store: RecordStore<SheetInstance>;
  private droppedNow = 0;
  private group!: GPUBindGroup;
  private boundAssets = -1;
  private boundStore = -1;
  private boundParts = -1;
  private boundRuns = -1;
  private boundFace = -1;
  private boundDraws = -1;
  private boundRaster = -1;
  private count = 0;
  /** The draw list: two u32s an instance — its map's paint index, its part — and where each map's instances begin. */
  private draws: GPUBuffer;
  private drawsRoom = 256;
  private drawsVersion = 0;
  private list = new Uint32Array(512);
  private starts: number[] = [0];
  /** What the list was made from: each map's key, base and count, and the parts' pack it was read at. */
  private made: number[] = [];
  private madeAt = -1;
  /** The slot's knobs (the pen's clock), written only when they change: a map at rest costs a frame nothing. */
  private readonly knobBuf: GPUBuffer;
  private readonly knobs = MapKnobs.alloc(1);
  private readonly knobsSent = sentBytes(MapKnobs.size);
  private readonly roomNow: MapRoom;
  private litElsewhere = false;
  private readonly device: GPUDevice;
  private readonly shared: SheetShared;
  private readonly mat: MatPass;
  /** The root's pass owns the shared resources; a spawned slot's never disposes them. */
  private readonly root: boolean;

  private constructor(device: GPUDevice, shared: SheetShared, mat: MatPass, root: boolean) {
    this.device = device;
    this.shared = shared;
    this.mat = mat;
    this.root = root;
    this.knobBuf = uniformBuffer(device, MapKnobs.size, "mind-map/knobs");
    this.draws = storageBuffer(device, this.drawsRoom * 8, "mind-map/draws");
    this.roomNow = roomOf(device, shared);
    this.store = createRecordStore<SheetInstance, keyof typeof MapSheet.slots>({
      device,
      def: MapSheet,
      capacity: 4,
      max: MAX_MAPS,
      label: "mind-map/sheets",
      pack: (r, _aux, into, slot) => {
        into.set(sheetValues(r), slot);
        return 0;
      },
    });
    this.rebind();
  }

  /** The root's pass, on the root's mat. */
  static async create(
    device: GPUDevice,
    format: GPUTextureFormat,
    src: ComposeOptions,
    mat: MatPass,
  ): Promise<SheetPass> {
    const layout = bindLayout(
      device,
      [
        { binding: 0, stages: ["vertex", "fragment"], buffer: "uniform" },
        { binding: 1, stages: ["vertex", "fragment"], buffer: "read-only-storage" },
        { binding: 2, stages: ["fragment"], texture: "float" },
        { binding: 3, stages: ["fragment"], sampler: "filtering" },
        { binding: 4, stages: ["fragment"], texture: "float" },
        { binding: 5, stages: ["fragment"], sampler: "filtering" },
        { binding: 6, stages: ["vertex"], buffer: "read-only-storage" },
        { binding: 7, stages: ["vertex"], buffer: "read-only-storage" },
        { binding: 8, stages: ["vertex", "fragment"], buffer: "read-only-storage" },
        { binding: 9, ...HAND_BINDINGS.runs }, // THE PEN: the kind's run store
        { binding: 10, ...HAND_BINDINGS.atlas }, // …the face's atlas, every level
        { binding: 11, ...HAND_BINDINGS.sampler }, // …its sampler
        { binding: 12, stages: ["fragment"], buffer: "uniform" }, // the slot's knobs: the pen's clock
        { binding: 13, stages: ["fragment"], texture: "float" }, // the raster's road: the raster atlas
        { binding: 14, stages: ["fragment"], sampler: "filtering" },
      ],
      "mind-map/sheets",
    );
    const module = await compile(device, compose(src));
    const pl = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const [pipeline, litPipeline] = await Promise.all([
      renderPipeline(device, {
        label: "mind-map/sheets",
        layout: pl,
        module,
        format,
        blend: BLEND_PREMUL,
      }),
      renderPipeline(device, {
        label: "mind-map/sheets, lit from elsewhere",
        layout: pl,
        module,
        format,
        blend: BLEND_PREMUL,
        constants: { LIT_ELSEWHERE: 1 },
      }),
    ]);
    const linear = (label: string, repeat: boolean): GPUSampler =>
      device.createSampler({
        label,
        magFilter: "linear",
        minFilter: "linear",
        addressModeU: repeat ? "repeat" : "clamp-to-edge",
        addressModeV: repeat ? "repeat" : "clamp-to-edge",
      });
    // the pen's face until one lands: a texel of nothing (no idea reads it — an idea takes a run only once its face has)
    const blank = device.createTexture({
      label: "mind-map/hand face (none yet)",
      size: [1, 1],
      format: "rg8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    const shared: SheetShared = {
      layout,
      pipeline,
      litPipeline,
      goboSampler: linear("mind-map/gobo", false),
      noiseSampler: linear("mind-map/noise", true),
      parts: new MapParts(device),
      raster: new MapRaster(device),
      rasterSampler: linear("mind-map/raster", false),
      runs: createHandRuns(device, { label: "mind-map/hand runs" }),
      face: { atlas: undefined, view: blank.createView({ dimension: "2d" }) },
      blank,
      handSampler: handSampler(device),
      faceVersion: 0,
      penMs: 0,
    };
    return new SheetPass(device, shared, mat, true);
  }

  /** A slot's own records, draw list and knobs on the shared pipelines, parts and pen, reading `mat`'s silhouette. */
  spawn(mat: MatPass): SheetPass {
    return new SheetPass(this.device, this.shared, mat, false);
  }

  /** The map's room every slot's pass binds — where the writing writes its parts and its runs (through `KindHost.pass()`). */
  room(): MapRoom {
    return this.roomNow;
  }

  private rebind(): void {
    const s = this.shared;
    if (
      this.boundAssets === this.mat.assetVersion &&
      this.boundStore === this.store.version &&
      this.boundParts === s.parts.version() &&
      this.boundRuns === s.runs.version &&
      this.boundFace === s.faceVersion &&
      this.boundDraws === this.drawsVersion &&
      this.boundRaster === s.raster.version()
    )
      return;
    this.group = bindGroup(
      this.device,
      s.layout,
      [
        this.mat.view,
        this.store.records,
        this.mat.silhouette,
        s.goboSampler,
        this.mat.noiseTexture.createView(),
        s.noiseSampler,
        this.store.order,
        this.draws,
        s.parts.view(),
        s.runs.view,
        s.face.view,
        s.handSampler,
        this.knobBuf,
        s.raster.view(),
        s.rasterSampler,
      ],
      "mind-map/sheets",
    );
    this.boundAssets = this.mat.assetVersion;
    this.boundStore = this.store.version;
    this.boundParts = s.parts.version();
    this.boundRuns = s.runs.version;
    this.boundFace = s.faceVersion;
    this.boundDraws = this.drawsVersion;
    this.boundRaster = s.raster.version();
  }

  /** The draw list for this frame's maps, made again only when a map's range, the maps or their order moved. */
  private listFor(records: readonly SheetInstance[], keys: readonly number[] | undefined): void {
    const parts = this.shared.parts;
    const sig: number[] = [];
    let total = 0;
    const ranges = records.map((r, i) => {
      const range = parts.rangeOf(r.key);
      sig.push(keys?.[i] ?? i, range.base, range.count);
      total += range.count;
      return range;
    });
    let same = this.madeAt === parts.moved && sig.length === this.made.length;
    if (same)
      for (let i = 0; i < sig.length; i += 1)
        if (sig[i] !== this.made[i]) {
          same = false;
          break;
        }
    if (same) return;
    this.made = sig;
    this.madeAt = parts.moved;
    if (this.list.length < total * 2)
      this.list = new Uint32Array(Math.max(total * 2, this.list.length * 2));
    this.starts = [0];
    let n = 0;
    ranges.forEach((range, i) => {
      for (let k = 0; k < range.count; k += 1) {
        this.list[n * 2] = i;
        this.list[n * 2 + 1] = range.base + k;
        n += 1;
      }
      this.starts.push(n);
    });
    if (total > this.drawsRoom) {
      while (this.drawsRoom < total) this.drawsRoom *= 2;
      this.draws.destroy();
      this.draws = storageBuffer(this.device, this.drawsRoom * 8, "mind-map/draws");
      this.drawsVersion += 1;
    }
    if (total > 0) this.device.queue.writeBuffer(this.draws, 0, this.list, 0, total * 2);
  }

  /** This frame's maps in paint order, through the persistent store (keyed by `extra.keys`; none = packed afresh). */
  prepare(
    _encoder: GPUCommandEncoder,
    s: SlotContext,
    records: readonly SheetInstance[],
    extra?: KindExtra,
  ): number {
    const list = records.length > MAX_MAPS ? records.slice(0, MAX_MAPS) : records;
    const keys =
      extra?.keys !== undefined && extra.keys.length > MAX_MAPS
        ? extra.keys.slice(0, MAX_MAPS)
        : extra?.keys;
    this.droppedNow = records.length - list.length;
    this.count = this.store.prepare(list, keys);
    this.listFor(list.slice(0, this.count), keys);
    this.rebind(); // after: the store's buffers may have grown, the parts or the runs may have, a face may have landed
    this.litElsewhere = !litByOwn(s.view, s.lit);
    // the pen's time: the writing holds it at the last moment written once nothing moves, so at rest the knobs stand
    const [ps, pms] = penNow(this.shared.penMs);
    this.knobs.set({ pen: [ps, pms, 0, 0] });
    writeChanged(this.device.queue, this.knobBuf, this.knobs, this.knobsSent);
    return this.count;
  }

  dropped(): number {
    return this.droppedNow;
  }

  /** The store's counters (a rig's witness): records written, bytes, draw-list writes, slots in use. */
  records() {
    return this.store.stats();
  }

  /** The run store's counters and the parts' (a rig's witness). */
  penRuns(): HandRunsStats {
    return this.shared.runs.stats();
  }
  partsNow(): ReturnType<MapParts["stats"]> {
    return this.shared.parts.stats();
  }

  drawRange(pass: GPURenderPassEncoder, first: number, end: number): void {
    const hi = Math.min(end, this.count);
    if (first >= hi) return;
    const from = this.starts[first] ?? 0;
    const to = this.starts[hi] ?? from;
    if (to <= from) return;
    pass.setPipeline(this.litElsewhere ? this.shared.litPipeline : this.shared.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(6, to - from, 0, from);
  }

  dispose(): void {
    this.store.dispose();
    this.knobBuf.destroy();
    this.draws.destroy();
    if (this.root) {
      this.shared.parts.dispose();
      this.shared.raster.dispose();
      this.shared.runs.dispose();
      this.shared.blank.destroy();
    }
  }
}
