// A PACK'S PICTURE, AS ITS SCENE SAYS IT (PK-8, 2026-12-16; MK-S2, DESIGN.md §8 "In packs", "The pictures"). A pack carries a
// picture of its objects lying on the desk's mat, by day and by night: the mat Plugins shows (`assets/picture/mat-*.webp`) and
// the wider picture its own page shows (`page-*.webp`). What lies on them is the pack's own `playground/picture.ts`,
// default-exporting `{ mat, page? }`, each a VIEW of a small desk: its zoom, and its objects by type, place, size and props, a
// board's strokes, what lies inside a container, which picture file an image shows. Authoring-time only, as `states.ts` is:
// this directory never enters a `.vfplugin`.
//
// ONE SOURCE FOR A MAT'S PLACES. A pack of several objects places each in its manifest (`picture.places`, CSS px on its mat):
// Plugins rings and names an object there, so the scene names no place of its own for one — the object is drawn exactly where
// the manifest puts it, its size the place's over the view's zoom. A pack of one object places nothing in its manifest (its
// whole mat is its object's), so its scene says where it lies, as a page's does.
//
// Everything here is pure: the scene read and laid, nothing drawn (`picture.ts` draws).

import {
  isEngineObject,
  PACK_MAT,
  type PackPicture,
  type PackPlace,
  packMatSize,
} from "@vibefield/contracts";

export const PICTURE_RELATIVE_PATH = "playground/picture.ts";

/** The two pictures a pack carries. */
export type PictureName = "mat" | "page";
export const PICTURE_NAMES: readonly PictureName[] = ["mat", "page"];

/** One object as a scene lays it. Coordinates are ICE's stage's: world units (a CSS px at zoom 1), an object's TOP-LEFT, the
 * picture's centre the world's origin — inside a container, the container's own inside. */
export interface PictureObject {
  readonly type: string;
  /** its top-left; absent on a mat whose manifest places it */
  readonly x?: number;
  readonly y?: number;
  /** its size; absent: the place's on a placed mat, else the type's own */
  readonly w?: number;
  readonly h?: number;
  readonly props?: Readonly<Record<string, unknown>>;
  /** a board's marks, as ICE stores a stroke (`addStroke`'s spec) */
  readonly strokes?: readonly Readonly<Record<string, unknown>>[];
  /** what lies inside a container (a mini mat), in its own world */
  readonly inside?: readonly PictureObject[];
  /** an image's picture: a file, relative to the pack's root — PNG, JPEG or WebP, or its base64 text (`.b64`) */
  readonly picture?: string;
}

/** One picture: how near the view stands, and what lies in it. */
export interface PictureView {
  readonly zoom: number;
  readonly objects: readonly PictureObject[];
}

/** What `playground/picture.ts` default-exports. A pack whose page shows no picture (the Essential pack has no page) has no
 * `page`. */
export interface PictureScene {
  readonly mat: PictureView;
  readonly page?: PictureView;
}

export type PictureSceneRead =
  | { readonly ok: true; readonly scene: PictureScene }
  | { readonly ok: false; readonly detail: string };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Why one object of a scene cannot be read, or null. */
function objectProblem(o: unknown, at: string): string | null {
  if (!isPlainObject(o)) return `${at} is not an object`;
  if (typeof o.type !== "string" || o.type.length === 0) return `${at} names no type`;
  for (const k of ["x", "y"] as const)
    if (o[k] !== undefined && !isFiniteNumber(o[k])) return `${at}.${k} is not a finite number`;
  for (const k of ["w", "h"] as const)
    if (o[k] !== undefined && !(isFiniteNumber(o[k]) && o[k] > 0))
      return `${at}.${k} is not a positive number`;
  if (o.props !== undefined && !isPlainObject(o.props)) return `${at}.props is not an object`;
  if (o.strokes !== undefined && !(Array.isArray(o.strokes) && o.strokes.every(isPlainObject)))
    return `${at}.strokes is not a list of strokes`;
  if (o.picture !== undefined && (typeof o.picture !== "string" || o.picture.length === 0))
    return `${at}.picture is not a file`;
  if (o.inside !== undefined) {
    if (!Array.isArray(o.inside)) return `${at}.inside is not a list`;
    for (const [i, inner] of o.inside.entries()) {
      const problem = objectProblem(inner, `${at}.inside[${i}]`);
      if (problem !== null) return problem;
      if (
        !isFiniteNumber((inner as PictureObject).x) ||
        !isFiniteNumber((inner as PictureObject).y)
      )
        return `${at}.inside[${i}] says no place (x, y) in its container`;
    }
  }
  return null;
}

function viewProblem(v: unknown, name: PictureName): string | null {
  if (!isPlainObject(v)) return `its ${name} is not a view ({ zoom, objects })`;
  if (!(isFiniteNumber(v.zoom) && v.zoom > 0)) return `its ${name}'s zoom is not a positive number`;
  if (!Array.isArray(v.objects) || v.objects.length === 0) return `its ${name} lays no object`;
  for (const [i, o] of v.objects.entries()) {
    const problem = objectProblem(o, `${name}.objects[${i}]`);
    if (problem !== null) return problem;
  }
  return null;
}

/** Read the loaded `playground/picture.ts` module's default export as a scene. */
export function readPictureModule(mod: Record<string, unknown>): PictureSceneRead {
  const scene = mod.default;
  if (!isPlainObject(scene))
    return {
      ok: false,
      detail: `${PICTURE_RELATIVE_PATH} default-exports ${scene === undefined ? "nothing" : `a ${Array.isArray(scene) ? "list" : typeof scene}`}: export default { mat: { zoom, objects }, page?: { zoom, objects } }`,
    };
  for (const name of PICTURE_NAMES) {
    if (name === "page" && scene.page === undefined) continue;
    const problem = viewProblem(scene[name], name);
    if (problem !== null) return { ok: false, detail: `${PICTURE_RELATIVE_PATH}: ${problem}` };
  }
  return { ok: true, scene: scene as unknown as PictureScene };
}

// ---------------------------------------------------------------------------------------------------- laying it

/** An object as the still lays it: its place said whole (a type's own size is still the type's when no size is said). */
export interface LaidObject extends Omit<PictureObject, "inside" | "x" | "y"> {
  readonly x: number;
  readonly y: number;
  readonly inside?: readonly LaidObject[];
}

/** A picture ready to draw: its size, CSS px (its file is twice that), the view's zoom, and its objects. */
export interface LaidPicture {
  readonly name: PictureName;
  readonly size: { readonly w: number; readonly h: number };
  readonly zoom: number;
  readonly objects: readonly LaidObject[];
}

export type LaidRead =
  | { readonly ok: true; readonly picture: LaidPicture }
  | { readonly ok: false; readonly detail: string };

/** A picture's size, CSS px: a mat by the columns its manifest takes (one when it says none), a page the page's. */
export function pictureSize(
  name: PictureName,
  picture: PackPicture | undefined,
): { readonly w: number; readonly h: number } {
  return name === "page" ? PACK_MAT.PAGE : packMatSize(picture?.columns ?? 1);
}

/** Where a placed object lies in the view: its place (CSS px from the mat's top left) as world units about the mat's centre. */
export function placeInView(
  place: Pick<PackPlace, "x" | "y" | "w" | "h">,
  size: { readonly w: number; readonly h: number },
  zoom: number,
): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } {
  return {
    x: (place.x - size.w / 2) / zoom,
    y: (place.y - size.h / 2) / zoom,
    w: place.w / zoom,
    h: place.h / zoom,
  };
}

/** An object whose place the scene says (read: inside a container, always), and what lies inside it. */
const laidInside = ({ inside, ...o }: PictureObject): LaidObject => ({
  ...o,
  x: o.x as number,
  y: o.y as number,
  ...(inside === undefined ? {} : { inside: inside.map(laidInside) }),
});

/**
 * Lay one picture of a scene: every object's place said whole. On the mat of a pack whose manifest places its objects, each
 * placed object lies on its place and nowhere else — named once, saying no place of its own — and every place is drawn.
 * Every other object says its own top-left.
 */
export function layPicture(
  name: PictureName,
  view: PictureView,
  picture: PackPicture | undefined,
): LaidRead {
  const size = pictureSize(name, picture);
  const places = name === "mat" ? (picture?.places ?? []) : [];
  const byType = new Map(places.map((p) => [p.object, p]));
  const laid: LaidObject[] = [];
  const seen = new Set<string>();
  for (const [i, o] of view.objects.entries()) {
    const at = `${name}.objects[${i}] (${o.type})`;
    const place = byType.get(o.type);
    if (place !== undefined) {
      if (seen.has(o.type))
        return {
          ok: false,
          detail: `${at}: the manifest places ${o.type} once, and the mat names it twice`,
        };
      seen.add(o.type);
      if (o.x !== undefined || o.y !== undefined || o.w !== undefined || o.h !== undefined)
        return {
          ok: false,
          detail: `${at}: the manifest places it (picture.places), so the scene says no place of its own`,
        };
      laid.push({ ...laidInside({ ...o, x: 0, y: 0 }), ...placeInView(place, size, view.zoom) });
      continue;
    }
    if (o.x === undefined || o.y === undefined)
      return {
        ok: false,
        detail: `${at}: says no place (x, y)${name === "mat" && places.length > 0 ? ", and the manifest places no such object" : ""}`,
      };
    laid.push(laidInside(o));
  }
  for (const place of places)
    if (!seen.has(place.object))
      return {
        ok: false,
        detail: `the manifest places ${place.object} on the mat, and the scene's mat does not lay it`,
      };
  return { ok: true, picture: { name, size, zoom: view.zoom, objects: laid } };
}

/** Every type a scene lays, inside containers too. */
export function typesOf(objects: readonly PictureObject[]): Set<string> {
  const out = new Set<string>();
  const walk = (list: readonly PictureObject[]): void => {
    for (const o of list) {
      out.add(o.type);
      if (o.inside !== undefined) walk(o.inside);
    }
  };
  walk(objects);
  return out;
}

/** Why a type cannot be drawn in this pack's picture, or null: a pack's picture shows its own objects and the engine's. */
export function typeProblem(type: string, own: ReadonlySet<string>): string | null {
  if (own.has(type) || isEngineObject(type)) return null;
  return `the scene lays ${type}, which is neither this pack's object nor one the engine draws`;
}
