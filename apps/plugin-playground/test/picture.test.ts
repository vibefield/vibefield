// A PACK'S PICTURE, read and laid (PK-8, 2026-12-16; src/picture-scene.ts, src/picture.ts) — what holds without a GPU: the
// scene a pack's `playground/picture.ts` default-exports is read strictly at its outer levels; on a mat whose manifest places
// its objects, each lies exactly on its place (the ring and the name Plugins lays over it fit the drawing), named once and
// never twice; every other object says its own place; a page is the page's size; a pack's picture shows its own objects and
// the engine's; `--check` calls a picture stale by its size, or by the share of its pixels that moved; and the bin's
// arguments. The Essential pack's own scene is held here too: each object at its true size, the image at its picture's shape.
// The drawing itself is host-bound: test/picture.dawn.test.ts.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PACK_MAT, type PackPicture, PluginManifestV1, packMatSize } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/cli";
import { PICTURE_STALE_SHARE, pictureDrift, pictureFile } from "../src/picture";
import {
  type LaidPicture,
  layPicture,
  type PictureView,
  placeInView,
  readPictureModule,
  typeProblem,
  typesOf,
} from "../src/picture-scene";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..", "..");
const ESSENTIAL = join(REPO, "plugins", "essential");

const essentialManifest = () =>
  PluginManifestV1.parse(
    JSON.parse(readFileSync(join(ESSENTIAL, "vibefield.plugin.json"), "utf8")),
  );

/** Two objects placed on a two-column mat, as a manifest says them. */
const TWO: PackPicture = {
  columns: 2,
  places: [
    { object: "x.a", x: 20, y: 40, w: 100, h: 50 },
    { object: "x.b", x: 300, y: 30, w: 60, h: 120 },
  ],
};

const laid = (name: "mat" | "page", view: PictureView, picture?: PackPicture): LaidPicture => {
  const read = layPicture(name, view, picture);
  if (!read.ok) throw new Error(read.detail);
  return read.picture;
};

describe("the scene, read", () => {
  it("takes a mat and an optional page, each a zoom and its objects", () => {
    const scene = { mat: { zoom: 0.5, objects: [{ type: "desk.note", x: 0, y: 0 }] } };
    expect(readPictureModule({ default: scene })).toEqual({ ok: true, scene });
  });

  it("refuses what it cannot read, at the level that is wrong", () => {
    const detail = (mod: Record<string, unknown>): string => {
      const read = readPictureModule(mod);
      return read.ok ? "" : read.detail;
    };
    expect(detail({})).toMatch(/default-exports nothing/);
    expect(detail({ default: [] })).toMatch(/a list/);
    expect(detail({ default: { mat: { zoom: 0, objects: [{ type: "t" }] } } })).toMatch(
      /mat's zoom is not a positive number/,
    );
    expect(detail({ default: { mat: { zoom: 1, objects: [] } } })).toMatch(
      /its mat lays no object/,
    );
    expect(detail({ default: { mat: { zoom: 1, objects: [{ x: 0 }] } } })).toMatch(
      /mat\.objects\[0\] names no type/,
    );
    expect(detail({ default: { mat: { zoom: 1, objects: [{ type: "t", w: -1 }] } } })).toMatch(
      /mat\.objects\[0\]\.w is not a positive number/,
    );
    expect(
      detail({
        default: { mat: { zoom: 1, objects: [{ type: "t", inside: [{ type: "u", x: 1 }] }] } },
      }),
    ).toMatch(/inside\[0\] says no place \(x, y\) in its container/);
    expect(
      detail({ default: { mat: { zoom: 1, objects: [{ type: "t" }] }, page: { zoom: 1 } } }),
    ).toMatch(/its page lays no object/);
  });
});

describe("the scene, laid", () => {
  it("lays a placed object exactly on its place: its rect, back in the mat's px, is the manifest's", () => {
    const picture = laid(
      "mat",
      { zoom: 0.4, objects: [{ type: "x.b" }, { type: "x.a", props: { a: 1 } }] },
      TWO,
    );
    const size = packMatSize(2);
    expect(picture.size).toEqual(size);
    for (const o of picture.objects) {
      const place = TWO.places?.find((p) => p.object === o.type);
      expect({
        x: o.x * 0.4 + size.w / 2,
        y: o.y * 0.4 + size.h / 2,
        w: (o.w as number) * 0.4,
        h: (o.h as number) * 0.4,
      }).toEqual({ x: place?.x, y: place?.y, w: place?.w, h: place?.h });
    }
    expect(picture.objects[1]?.props).toEqual({ a: 1 });
  });

  it("refuses a placed object that says a place of its own, one named twice, and a place left empty", () => {
    const detail = (view: PictureView): string => {
      const read = layPicture("mat", view, TWO);
      return read.ok ? "" : read.detail;
    };
    expect(detail({ zoom: 1, objects: [{ type: "x.a", x: 0, y: 0 }, { type: "x.b" }] })).toMatch(
      /the manifest places it/,
    );
    expect(
      detail({ zoom: 1, objects: [{ type: "x.a" }, { type: "x.a" }, { type: "x.b" }] }),
    ).toMatch(/names it twice/);
    expect(detail({ zoom: 1, objects: [{ type: "x.a" }] })).toMatch(
      /places x\.b on the mat, and the scene's mat does not lay it/,
    );
    expect(
      detail({ zoom: 1, objects: [{ type: "x.a" }, { type: "x.b" }, { type: "x.c" }] }),
    ).toMatch(/says no place \(x, y\), and the manifest places no such object/);
  });

  it("lays a pack of one object where its scene says, on a one-column mat, and a page at the page's size", () => {
    const view = { zoom: 0.5, objects: [{ type: "x.one", x: -10, y: -20, w: 40, h: 30 }] };
    expect(laid("mat", view, undefined)).toMatchObject({
      size: packMatSize(1),
      objects: [{ x: -10, y: -20, w: 40, h: 30 }],
    });
    // a page lays its own places, even for a pack whose mat is placed
    const page = laid("page", { zoom: 1, objects: [{ type: "x.a", x: 1, y: 2 }] }, TWO);
    expect(page.size).toEqual(PACK_MAT.PAGE);
    expect(page.objects).toEqual([{ type: "x.a", x: 1, y: 2 }]);
  });

  it("names every type it lays, inside containers too, and draws only the pack's own and the engine's", () => {
    expect([
      ...typesOf([
        { type: "desk.minimat", inside: [{ type: "desk.note", x: 0, y: 0 }] },
        { type: "x.a" },
      ]),
    ]).toEqual(["desk.minimat", "desk.note", "x.a"]);
    const own = new Set(["x.a"]);
    expect(typeProblem("x.a", own)).toBeNull();
    expect(typeProblem("desk.photo", own)).toBeNull();
    expect(typeProblem("vibefield.browser-pane", own)).toMatch(
      /neither this pack's object nor one the engine draws/,
    );
  });
});

describe("the Essential pack's scene", () => {
  it("lays its five objects on their places, each at its true size, the image at its picture's shape", async () => {
    const manifest = essentialManifest();
    const scene = readPictureModule(await import(join(ESSENTIAL, "playground", "picture.ts")));
    if (!scene.ok) throw new Error(scene.detail);
    expect(scene.scene.page).toBeUndefined(); // the pack's objects have no Details, so it has no page
    const mat = laid("mat", scene.scene.mat, manifest.picture);
    const rows = manifest.contributes?.objects ?? [];
    expect(mat.objects.map((o) => o.type)).toEqual(rows.map((r) => r.type));
    for (const o of mat.objects) {
      const row = rows.find((r) => r.type === o.type);
      if (o.type === "desk.photo") {
        // the product's sample print is 640 × 480: the image lies at its picture's shape, its width the row's
        expect((o.w as number) / (o.h as number)).toBeCloseTo(640 / 480, 3);
        expect(o.w).toBeCloseTo(row?.size.w as number, 0);
        continue;
      }
      // a place is rounded to half a px on the mat: within a world unit of the object's true size
      expect(Math.abs((o.w as number) - (row?.size.w as number))).toBeLessThan(1);
      expect(Math.abs((o.h as number) - (row?.size.h as number))).toBeLessThan(1);
    }
    expect(placeInView({ x: 0, y: 0, w: 1, h: 1 }, packMatSize(3), 0.345).x).toBeCloseTo(
      -packMatSize(3).w / 2 / 0.345,
      6,
    );
  });
});

describe("--check's judge", () => {
  const flat = (w: number, h: number, v: number) => ({
    width: w,
    height: h,
    rgba: new Uint8Array(w * h * 4).fill(v),
  });

  it("holds a picture whose pixels stayed, or moved within the tolerance", () => {
    const a = flat(100, 100, 120);
    expect(pictureDrift(a, flat(100, 100, 120))).toEqual({
      sameSize: true,
      moved: 0,
      total: 10_000,
      stale: false,
    });
    // every pixel a little off (two hosts' GPUs): none moved
    expect(pictureDrift(a, flat(100, 100, 130)).stale).toBe(false);
    // a few pixels far off, under the share
    const b = flat(100, 100, 120);
    for (let i = 0; i < 10_000 * PICTURE_STALE_SHARE * 4; i += 4) b.rgba[i] = 255;
    expect(pictureDrift(a, b)).toMatchObject({ moved: 50, stale: false });
  });

  it("calls it stale past the share, or at another size", () => {
    const a = flat(100, 100, 120);
    const b = flat(100, 100, 120);
    for (let i = 0; i < 4 * 51; i += 4) b.rgba[i + 2] = 0;
    expect(pictureDrift(a, b)).toMatchObject({ moved: 51, stale: true });
    expect(pictureDrift(a, flat(100, 101, 120))).toMatchObject({ sameSize: false, stale: true });
  });

  it("names the files as the pack carries them", () => {
    expect(pictureFile("mat", "day")).toBe("assets/picture/mat-day.webp");
    expect(pictureFile("page", "night")).toBe("assets/picture/page-night.webp");
  });
});

describe("--picture's arguments", () => {
  it("draws, or checks, a pack's picture alone", () => {
    expect(parseArgs(["p", "--picture"])).toMatchObject({
      pluginDir: "p",
      picture: true,
      check: false,
    });
    expect(parseArgs(["p", "--picture", "--check"])).toMatchObject({ picture: true, check: true });
    expect(parseArgs(["p", "--check"]).error).toMatch(/add --picture/);
    expect(parseArgs(["p", "--picture", "--still"]).error).toMatch(/alone/);
    expect(parseArgs(["p", "--picture", "--state", "t"]).error).toMatch(/alone/);
  });
});
