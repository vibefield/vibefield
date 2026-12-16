import { z } from "zod";

// A PACK'S PICTURE (MK-S2, 2026-12-16; DESIGN.md §8 "In packs", "The pictures"): its objects lying on the desk's mat, drawn by
// the desk's own engine from their shipping code when the pack is built, by day and by night, and carried in the pack. So a
// pack a person does not have shows itself, and opening Plugins asks nothing of the GPU.
//
// THE FILES are fixed by name, so a manifest names none of them: under `assets/picture/`, the mat as `mat-day.webp` and
// `mat-night.webp`, and the wider picture its own page shows as `page-day.webp` and `page-night.webp`. Each is drawn at two
// pixels a CSS pixel. fieldd serves what is there (`plugins.pictures`), and a pack that lacks one is shown without it.

/** The grid Plugins lays its mats in, CSS px: a column's width, the gap between two, and a mat's height by how many columns
 * it takes. Here, not in a stylesheet alone, because the tool that draws a pack's picture draws it to fit. */
export const PACK_MAT = {
  COLUMN: 302,
  GAP: 11,
  /** a mat of one column holds one object, or two small ones */
  HEIGHT: 184,
  /** a mat of two or three columns stands taller, its objects on one line with their names under them */
  WIDE_HEIGHT: 230,
  /** the picture a pack's own page shows */
  PAGE: { w: 560, h: 264 },
  /** pixels of a picture's file to a CSS px */
  DENSITY: 2,
} as const;

/** A mat's size, CSS px, by the columns it takes. */
export const packMatSize = (columns: 1 | 2 | 3): { readonly w: number; readonly h: number } => ({
  w: columns * PACK_MAT.COLUMN + (columns - 1) * PACK_MAT.GAP,
  h: columns === 1 ? PACK_MAT.HEIGHT : PACK_MAT.WIDE_HEIGHT,
});

/** Where the picture's files lie in a pack, and their names. */
export const PACK_PICTURE_DIR = "assets/picture";
export const PACK_PICTURE_FILES = {
  mat: { day: "mat-day.webp", night: "mat-night.webp" },
  page: { day: "page-day.webp", night: "page-night.webp" },
} as const;

/** The most a picture's file holds, bytes: a mat of five objects at two px a px is some 60 kB. */
export const PACK_PICTURE_BYTES = 512 * 1024;

/** One object's place on its pack's mat: its own rect, CSS px from the mat's top left. */
export const PackPlace = z
  .object({
    object: z.string().min(1).max(256),
    x: z.number().finite(),
    y: z.number().finite(),
    w: z.number().positive().finite(),
    h: z.number().positive().finite(),
  })
  .passthrough();
export type PackPlace = z.infer<typeof PackPlace>;

export const PackPicture = z
  .object({
    /** how many of the grid's three columns the mat takes */
    columns: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    /** a pack of several objects: where each lies, so each can be pressed and named. A pack of one names none: its whole mat
     * is its object's. */
    places: z.array(PackPlace).max(64).optional(),
  })
  .passthrough();
export type PackPicture = z.infer<typeof PackPicture>;

/** Why a picture's declaration cannot stand beside the objects its manifest declares; empty: it can. */
export function packPictureProblems(
  picture: PackPicture,
  objects: readonly string[],
): readonly { readonly message: string; readonly path: readonly (string | number)[] }[] {
  const out: { message: string; path: (string | number)[] }[] = [];
  const places = picture.places ?? [];
  const size = packMatSize(picture.columns);
  const seen = new Set<string>();
  for (const [index, place] of places.entries()) {
    const path = ["places", index];
    if (!objects.includes(place.object))
      out.push({
        message: `the picture places ${place.object}, which no object row declares`,
        path,
      });
    if (seen.has(place.object))
      out.push({ message: `the picture places ${place.object} twice`, path });
    seen.add(place.object);
    if (place.x < 0 || place.y < 0 || place.x + place.w > size.w || place.y + place.h > size.h)
      out.push({ message: `${place.object} lies off its ${size.w} × ${size.h} mat`, path });
  }
  if (objects.length > 1)
    for (const type of objects)
      if (!seen.has(type))
        out.push({
          message: `a pack of several objects places each: ${type} has no place`,
          path: ["places"],
        });
  return out;
}

/** One theme's two files, as the window draws them. */
const PictureUrls = z.object({ day: z.string().min(1), night: z.string().min(1) }).passthrough();

/** One pack's pictures, as fieldd serves them: URLs of main's plugin scheme, minted per file, never a path. */
export const PackPictureUrls = z
  .object({
    pluginId: z.string().min(1).max(256),
    mat: PictureUrls,
    page: PictureUrls.optional(),
  })
  .passthrough();
export type PackPictureUrls = z.infer<typeof PackPictureUrls>;

/** `plugins.pictures` — every discovered pack that carries its mat's two files, installed or not. */
export const PluginPicturesResult = z
  .object({
    generation: z.number().int().nonnegative(),
    pictures: z.array(PackPictureUrls).max(512),
  })
  .passthrough();
export type PluginPicturesResult = z.infer<typeof PluginPicturesResult>;
