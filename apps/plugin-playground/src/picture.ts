// `plugin-playground <pack> --picture` (PK-8, 2026-12-16; MK-S2, DESIGN.md §8 "In packs", "The pictures"): DRAWS a pack's
// picture files — its objects lying on the desk's mat, by day and by night — on Dawn through ICE's `createStill`, as the
// product's desk draws them:
//   - every kind the scene lays (picture-scene.ts): the pack's own, built as the host builds them (field-app's
//     `buildObjectType`), and the engine's image, note, whiteboard and mini mat, ICE's own types;
//   - VibeField's palette (`productPalette`) and its light: soft light by day, and by night the GENTLER NIGHT, the desk's own
//     numbers (field-app's `desk-light.ts`, read from the module the desk reads them from);
//   - the desk's hand lent as the desk lends it: the text raster (text-raster.ts), the baked pen (`HAND_FACES`), a blob store
//     holding the pictures its images show, the pack's own live faces (`playground/live.ts`, through `stillLive`), and the
//     services the pack lends its picture (`playground/services.ts`, by the name `PICTURE_SERVICES`).
// It writes `assets/picture/{mat,page}-{day,night}.webp` at two pixels a CSS px and prints each one's size. An AUTHORING step,
// run by hand on a Mac when an object's look changes, as `--still --bless` is: never in CI, never at the app's build. With
// `--check` it draws again and holds each file to the new drawing within a small tolerance (two hosts' GPUs differ), so a
// picture an object's look has left behind is found.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { guardedTransaction, type WidgetType } from "@vibecook/ice";
import {
  createStill,
  type GroundTheme,
  MAT_LIGHT,
  type Still,
  service,
  stillLive,
  TEXT_RASTER,
  type TextRaster,
} from "@vibecook/ice/desk";
import {
  BLOB_STORE,
  createMemoryBlobStore,
  HAND_FACES,
  LIVE,
  RGBA_TYPE,
} from "@vibecook/ice/desk/kit";
import { addStroke, DESK_OBJECTS, deskTheme, PHOTO_TYPE } from "@vibecook/ice/desk/objects";
import {
  isEngineObject,
  type ObjectContribution,
  PACK_MAT,
  PACK_PICTURE_BYTES,
  PACK_PICTURE_DIR,
  PACK_PICTURE_FILES,
  PluginManifestV1,
} from "@vibefield/contracts";
import { buildObjectType } from "@vibefield/field-app/object-types";
import { RENDERER_SOURCES } from "@vibefield/plugin-build/build";
import type { ObjectBinding } from "@vibefield/plugin-sdk";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { LIVE_RELATIVE_PATH, type LiveStills, readLiveModule } from "./live-stills";
import {
  type LaidObject,
  type LaidPicture,
  layPicture,
  PICTURE_NAMES,
  PICTURE_RELATIVE_PATH,
  type PictureName,
  readPictureModule,
  typeProblem,
  typesOf,
} from "./picture-scene";
import type { Loader } from "./run";
import {
  lendFor,
  PICTURE_SERVICES,
  readServicesModule,
  SERVICES_RELATIVE_PATH,
  type StillServices,
} from "./services-stills";
import { STILL_THEMES, type StillGpu, stillGpu } from "./still";
import { stillHandFaces, stillTextRaster } from "./text-raster";
import { messageOf, type StillTheme } from "./verdict";

/** A picture's file is lossy WebP at this quality: the mat's weave and the objects' edges hold, and a mat of five objects
 * stays well under `PACK_PICTURE_BYTES`. */
const PICTURE_QUALITY = 90;

/** A pixel MOVED, for `--check`, when a colour channel is more than this off the new drawing's. */
const PICTURE_MOVED = 24;
/** A picture is STALE, for `--check`, when more than this share of its pixels moved: a look that changed moves far more, two
 * hosts' GPUs far fewer. */
export const PICTURE_STALE_SHARE = 0.005;

/** A picture's pixels: RGBA rows, top-down, tight. */
export interface PicturePixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

/** How far a picture on disk is from a new drawing of it. */
export interface PictureDrift {
  readonly sameSize: boolean;
  /** pixels a channel of which is more than `PICTURE_MOVED` off */
  readonly moved: number;
  readonly total: number;
  readonly stale: boolean;
}

/** Hold the picture on disk to a new drawing of it (both as WebP decodes them): stale when its size differs or more than
 * `PICTURE_STALE_SHARE` of its pixels moved. */
export function pictureDrift(held: PicturePixels, drawn: PicturePixels): PictureDrift {
  const total = drawn.width * drawn.height;
  if (
    held.width !== drawn.width ||
    held.height !== drawn.height ||
    held.rgba.length !== drawn.rgba.length
  )
    return { sameSize: false, moved: total, total, stale: true };
  let moved = 0;
  for (let i = 0; i < drawn.rgba.length; i += 4)
    for (let c = 0; c < 3; c += 1)
      if (Math.abs((held.rgba[i + c] as number) - (drawn.rgba[i + c] as number)) > PICTURE_MOVED) {
        moved += 1;
        break;
      }
  return { sameSize: true, moved, total, stale: moved > total * PICTURE_STALE_SHARE };
}

/** A picture's file, relative to the pack's root. */
export const pictureFile = (name: PictureName, theme: StillTheme): string =>
  `${PACK_PICTURE_DIR}/${PACK_PICTURE_FILES[name][theme]}`;

// ---------------------------------------------------------------------------------------------------- files

/** Encode a picture as the pack carries it (lossy WebP, `PICTURE_QUALITY`). */
async function encodePicture(p: PicturePixels): Promise<Buffer> {
  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(p.width, p.height);
  const g = canvas.getContext("2d");
  const image = g.createImageData(p.width, p.height);
  image.data.set(p.rgba);
  g.putImageData(image, 0, 0);
  return await canvas.encode("webp", PICTURE_QUALITY);
}

/** Decode an encoded picture (PNG, JPEG, WebP) to its RGBA rows. */
export async function decodePicture(bytes: Uint8Array): Promise<PicturePixels> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const image = await loadImage(Buffer.from(bytes));
  const g = createCanvas(image.width, image.height).getContext("2d");
  g.drawImage(image, 0, 0);
  const data = g.getImageData(0, 0, image.width, image.height).data;
  return { width: image.width, height: image.height, rgba: new Uint8Array(data) };
}

/** The bytes of an image's picture file: its own, or decoded from its base64 text (`.b64`, how the product keeps its sample
 * print). */
function pictureBytes(file: string): Uint8Array {
  const raw = readFileSync(file);
  return file.endsWith(".b64") ? Buffer.from(raw.toString("utf8"), "base64") : raw;
}

// ---------------------------------------------------------------------------------------------------- the desk's light

/** What the playground reads of the desk's light module (field-app's `desk-light.ts`). */
interface DeskLight {
  readonly deskLightRefusal: () => string | null;
  readonly deskNightTheme: (theme: GroundTheme) => GroundTheme;
}

/** The desk's light module, beside the desk's face table field-app exports: loaded through the run's loader, it chooses ICE's
 * SOFT light text as it loads (before any program composes it), and its night is the desk's own. */
function deskLightModule(): string {
  const faces = createRequire(import.meta.url).resolve("@vibefield/field-app/desk-faces");
  return join(dirname(faces), "desk-light.ts");
}

/**
 * Draw with the desk's night. ICE's still takes a theme's NAME and lights the dark one from its `MAT_LIGHT.dark`, the Moon;
 * the desk's gentler night is VibeField's (DESIGN.md §2.1), so for the one still it is the dark light, and ICE's is put back
 * whatever the still does.
 */
async function underNight<T>(night: GroundTheme["matLight"], draw: () => Promise<T>): Promise<T> {
  const moon = MAT_LIGHT.dark;
  MAT_LIGHT.dark = night;
  try {
    return await draw();
  } finally {
    MAT_LIGHT.dark = moon;
  }
}

// ---------------------------------------------------------------------------------------------------- the still

/** The engine's own objects, by type (ICE's `DESK_OBJECTS`). */
const engineType = (type: string): WidgetType | undefined =>
  DESK_OBJECTS.find((t) => t.type === type);

/** An image's picture, in the still's blob store: the props a print names it by. */
interface StoredPicture {
  readonly blob: string;
  readonly width: number;
  readonly height: number;
}

/** What a picture's draw is handed. */
interface PictureDraw {
  readonly gpu: StillGpu;
  readonly objects: readonly WidgetType[];
  readonly picture: LaidPicture;
  readonly theme: (typeof STILL_THEMES)[number];
  readonly night: GroundTheme["matLight"];
  readonly text: TextRaster;
  readonly hand: ReturnType<typeof stillHandFaces>;
  readonly live: LiveStills | undefined;
  readonly services: StillServices | undefined;
  readonly blobs: ReturnType<typeof createMemoryBlobStore>;
  readonly stored: ReadonlyMap<string, StoredPicture>;
}

/** The photo kind's desk state, as far as a still asks it: its `preload`, ICE's door for a scene's still. */
interface PrintsPreload {
  preload(hash: string, width: number, height: number): Promise<void>;
}

/**
 * Hold the print kind's desk state for one still. A still ticks its kinds once before it draws, and a print decodes its
 * picture on its way: unwaited, the image lies blank. ICE names the door — the desk state's `preload` ("before a print names
 * it (a scene's still)") — but `createStill` hands a stage no kind's state, so the photo kind's `local` is wrapped for the
 * one still to hand it over, and put back after.
 */
async function holdingPrints<T>(
  objects: readonly WidgetType[],
  draw: (prints: () => PrintsPreload | undefined) => Promise<T>,
): Promise<T> {
  const kind = objects.find((t) => t.type === PHOTO_TYPE)?.object as
    | { local?: (host: unknown) => unknown }
    | undefined;
  const local = kind?.local;
  if (kind === undefined || local === undefined) return await draw(() => undefined);
  let held: PrintsPreload | undefined;
  kind.local = (host) => {
    const made = local.call(kind, host);
    held = made as PrintsPreload;
    return made;
  };
  try {
    return await draw(() => held);
  } finally {
    kind.local = local;
  }
}

/** Draw one picture in one light. */
async function drawPicture(d: PictureDraw): Promise<Still> {
  const { picture, gpu } = d;
  const draw = () =>
    holdingPrints(d.objects, (prints) =>
      createStill({
        device: gpu.device,
        format: "rgba8unorm",
        size: { width: picture.size.w, height: picture.size.h },
        dpr: PACK_MAT.DENSITY,
        objects: d.objects,
        theme: d.theme.theme,
        palette: productPalette[d.theme.theme],
        camera: {
          x: -picture.size.w / 2 / picture.zoom,
          y: -picture.size.h / 2 / picture.zoom,
          zoom: picture.zoom,
        },
        services: [
          service(TEXT_RASTER, d.text),
          service(HAND_FACES, d.hand),
          service(BLOB_STORE, d.blobs),
          // a fresh source per still: a face opened by one still is never another's
          ...(d.live === undefined ? [] : [service(LIVE, stillLive(gpu.device, d.live))]),
          ...lendFor(d.services, PICTURE_SERVICES, () => {}),
        ],
        stage: async ({ engine }) => {
          const store = engine.docs.current()?.store;
          if (store === undefined) throw new Error("the still's document is not open");
          const laid: StoredPicture[] = [];
          const lay = (o: LaidObject, parent?: unknown): void => {
            const shown = o.picture === undefined ? undefined : d.stored.get(o.picture);
            if (shown !== undefined) laid.push(shown);
            const e = engine.ops.spawnWidget(o.type, {
              x: o.x,
              y: o.y,
              ...(o.w === undefined ? {} : { w: o.w }),
              ...(o.h === undefined ? {} : { h: o.h }),
              props: { ...o.props, ...shown },
              ...(parent === undefined ? {} : { parent }),
              undoable: false,
            } as Parameters<typeof engine.ops.spawnWidget>[1]);
            const strokes = o.strokes ?? [];
            if (strokes.length > 0)
              guardedTransaction(
                store,
                engine.world,
                (tx) => {
                  for (const s of strokes) addStroke(tx, e, s as Parameters<typeof addStroke>[2]);
                },
                { undoable: false },
              );
            if (o.inside !== undefined && o.inside.length > 0) {
              // the engine compiles a container as it steps, and lays nothing into one it has not (`target-not-frame`)
              engine.step(8);
              for (const inner of o.inside) lay(inner, e);
            }
          };
          for (const o of picture.objects) lay(o);
          const held = prints();
          for (const p of laid) await held?.preload(p.blob, p.width, p.height);
        },
      }),
    );
  return d.theme.name === "night" ? await underNight(d.night, draw) : await draw();
}

// ---------------------------------------------------------------------------------------------------- the run

export interface PictureRunOptions {
  readonly pluginDir: string;
  readonly loader: Loader;
  /** hold the files to a new drawing instead of writing them */
  readonly check: boolean;
  readonly write?: (line: string) => void;
}

const kB = (bytes: number): string => `${(bytes / 1024).toFixed(1)} kB`;
const percent = (n: number, of: number): string => `${((100 * n) / Math.max(1, of)).toFixed(2)} %`;

/** One file's line in the run's report. */
const fileLine = (file: string, rest: string): string => `  ${file.padEnd(31)}${rest}\n`;

/**
 * Draw a pack's pictures, or hold them to a new drawing (`check`). Answers the exit code: 0 every file written (or held),
 * 1 the pack's scene or a file is wrong (a refusal: the line says which), 2 the harness itself failed (no GPU on this host).
 */
export async function runPictures(options: PictureRunOptions): Promise<number> {
  const out = options.write ?? ((line: string) => process.stdout.write(line));
  const root = resolve(options.pluginDir);
  const refuse = (detail: string): number => {
    out(`refused: ${detail}\n`);
    return 1;
  };

  const manifestPath = join(root, "vibefield.plugin.json");
  if (!existsSync(manifestPath)) return refuse(`no vibefield.plugin.json in ${root}`);
  const parsed = PluginManifestV1.safeParse(JSON.parse(readFileSync(manifestPath, "utf8")));
  if (!parsed.success)
    return refuse(
      `${manifestPath}: ${parsed.error.issues[0]?.message ?? "failed PluginManifestV1"}`,
    );
  const manifest = parsed.data;
  const rows: readonly ObjectContribution[] = manifest.contributes?.objects ?? [];

  // --- the scene, laid ---------------------------------------------------------------------------
  const scenePath = join(root, PICTURE_RELATIVE_PATH);
  if (!existsSync(scenePath))
    return refuse(
      `no ${PICTURE_RELATIVE_PATH} in ${root}: it says what lies on the pack's mat, and on its page`,
    );
  let read: ReturnType<typeof readPictureModule>;
  try {
    read = readPictureModule(await options.loader.load(scenePath));
  } catch (error) {
    return refuse(`${scenePath}: ${messageOf(error)}`);
  }
  if (!read.ok) return refuse(read.detail);
  const pictures: LaidPicture[] = [];
  for (const name of PICTURE_NAMES) {
    const view = read.scene[name];
    if (view === undefined) continue;
    const laid = layPicture(name, view, manifest.picture);
    if (!laid.ok) return refuse(`${PICTURE_RELATIVE_PATH}: ${laid.detail}`);
    pictures.push(laid.picture);
  }

  // --- the kinds it lays: the pack's own, built as the host builds them, and the engine's --------------
  const own = new Set(rows.map((r) => r.type));
  const named = new Set(pictures.flatMap((p) => [...typesOf(p.objects)]));
  for (const type of named) {
    const problem = typeProblem(type, own);
    if (problem !== null) return refuse(`${PICTURE_RELATIVE_PATH}: ${problem}`);
  }
  let namespace: Record<string, unknown> = {};
  const builds = [...named].filter((t) => !isEngineObject(t));
  if (builds.length > 0) {
    const source = RENDERER_SOURCES.map((s) => join(root, s)).find((p) => existsSync(p));
    if (source === undefined)
      return refuse(`the scene lays ${builds.join(", ")}, and ${root} has no renderer source`);
    try {
      namespace = await options.loader.load(source);
    } catch (error) {
      return refuse(`${source}: ${messageOf(error)}`);
    }
  }
  const objects: WidgetType[] = [];
  for (const type of named) {
    if (isEngineObject(type)) {
      const t = engineType(type);
      if (t === undefined) return refuse(`the engine draws no ${type} in this build of ICE`);
      objects.push(t);
      continue;
    }
    const row = rows.find((r) => r.type === type) as ObjectContribution;
    try {
      // the product's own build (§12.8); a picture draws the kind, so its behavior riders are not attached
      objects.push(
        buildObjectType({ ...row, behaviors: [] }, namespace[row.binding.kind] as ObjectBinding),
      );
    } catch (error) {
      return refuse(`${type} could not be built as the host builds it: ${messageOf(error)}`);
    }
  }

  // --- the faces its portals show, the services it lends, the pictures its images show ---------------------------------------
  let live: LiveStills | undefined;
  const livePath = join(root, LIVE_RELATIVE_PATH);
  if (existsSync(livePath)) {
    let faces: ReturnType<typeof readLiveModule>;
    try {
      faces = readLiveModule(await options.loader.load(livePath));
    } catch (error) {
      return refuse(`${livePath}: ${messageOf(error)}`);
    }
    if (!faces.ok) return refuse(faces.detail);
    live = faces.live;
  }
  let services: StillServices | undefined;
  const servicesPath = join(root, SERVICES_RELATIVE_PATH);
  if (existsSync(servicesPath)) {
    let lends: ReturnType<typeof readServicesModule>;
    try {
      lends = readServicesModule(await options.loader.load(servicesPath));
    } catch (error) {
      return refuse(`${servicesPath}: ${messageOf(error)}`);
    }
    if (!lends.ok) return refuse(lends.detail);
    services = lends.services;
  }
  const blobs = createMemoryBlobStore();
  const stored = new Map<string, StoredPicture>();
  const walk = (list: readonly LaidObject[]): LaidObject[] =>
    list.flatMap((o) => [o, ...walk(o.inside ?? [])]);
  for (const o of pictures.flatMap((p) => walk(p.objects))) {
    if (o.picture === undefined || stored.has(o.picture)) continue;
    const file = resolve(root, o.picture);
    if (!existsSync(file))
      return refuse(`${o.type} shows ${o.picture}, which is not there (${file})`);
    try {
      const p = await decodePicture(pictureBytes(file));
      stored.set(o.picture, {
        blob: await blobs.put(new Uint8Array(p.rgba), RGBA_TYPE),
        width: p.width,
        height: p.height,
      });
    } catch (error) {
      return refuse(`${o.picture} is no picture this host decodes: ${messageOf(error)}`);
    }
  }

  // --- the desk's light and hand, and Dawn's device ----------------------------------------------------
  let light: DeskLight;
  try {
    light = (await options.loader.load(deskLightModule())) as unknown as DeskLight;
  } catch (error) {
    out(`harness error: the desk's light did not load: ${messageOf(error)}\n`);
    return 2;
  }
  const refusal = light.deskLightRefusal();
  if (refusal !== null) {
    out(
      `harness error: ICE refused the desk's soft light, so a picture would not be the desk's: ${refusal}\n`,
    );
    return 2;
  }
  // the desk's own night over ICE's dark theme, as the desk's look takes it (`deskLook`)
  const night = light.deskNightTheme(deskTheme("dark")).matLight;
  let gpu: StillGpu;
  try {
    gpu = await stillGpu();
  } catch (error) {
    out(
      `harness error: --picture draws on Dawn, and it gave no WebGPU device on this host: ${messageOf(error)}\n`,
    );
    return 2;
  }
  try {
    let text: TextRaster;
    let hand: ReturnType<typeof stillHandFaces>;
    try {
      text = await stillTextRaster();
      hand = stillHandFaces();
    } catch (error) {
      out(`harness error: the desk's hand did not load on this host: ${messageOf(error)}\n`);
      return 2;
    }
    out(
      `${manifest.id} — ${options.check ? "drawn again and held to its files" : "drawn"} on ${gpu.host}\n`,
    );
    let exit = 0;
    for (const picture of pictures)
      for (const theme of STILL_THEMES) {
        const file = pictureFile(picture.name, theme.name);
        const path = join(root, file);
        let drawn: PicturePixels;
        let encoded: Buffer;
        try {
          const still = await drawPicture({
            gpu,
            objects,
            picture,
            theme,
            night,
            text,
            hand,
            live,
            services,
            blobs,
            stored,
          });
          drawn = { width: still.width, height: still.height, rgba: still.rgba };
          encoded = await encodePicture(drawn);
          still.dispose();
        } catch (error) {
          out(fileLine(file, `NOT DRAWN: ${messageOf(error)}`));
          exit = 1;
          continue;
        }
        const size = `${drawn.width} × ${drawn.height} px`;
        if (options.check) {
          if (!existsSync(path)) {
            out(
              fileLine(file, `MISSING — draw it: plugin-playground ${options.pluginDir} --picture`),
            );
            exit = 1;
            continue;
          }
          const drift = pictureDrift(
            await decodePicture(readFileSync(path)),
            await decodePicture(encoded),
          );
          if (drift.stale) {
            out(
              fileLine(
                file,
                drift.sameSize
                  ? `STALE: ${percent(drift.moved, drift.total)} of its pixels moved — draw it again: plugin-playground ${options.pluginDir} --picture`
                  : `STALE: its size is not ${size} — draw it again: plugin-playground ${options.pluginDir} --picture`,
              ),
            );
            exit = 1;
          } else
            out(fileLine(file, `held (${percent(drift.moved, drift.total)} of its pixels moved)`));
          continue;
        }
        if (encoded.length > PACK_PICTURE_BYTES) {
          out(
            fileLine(file, `NOT WRITTEN: ${kB(encoded.length)} is over ${kB(PACK_PICTURE_BYTES)}`),
          );
          exit = 1;
          continue;
        }
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, encoded);
        out(fileLine(file, `${size}  ${kB(statSync(path).size)}`));
      }
    return exit;
  } finally {
    await gpu.destroy();
  }
}
