// A PACK'S PICTURE ON DAWN (PK-8, 2026-12-16; src/picture.ts): the bin's `--picture`, spawned as an author spawns it, drawing
// a pack's picture files on Node's WebGPU. Not part of `test` (vitest.config.ts excludes `*.dawn.test.ts`): a picture is
// Dawn's drawing on the host that draws it. `pnpm still` runs it. What it holds:
//  - the Essential pack's committed files are held by a new drawing (`--picture --check`), within the tolerance two hosts'
//    GPUs need;
//  - a fixture pack, copied away and drawn: its mat and its page, by day and by night, written as lossy WebP at two px a px,
//    each file's size said; the same drawing again is held; a look that changed is STALE and a file that is gone MISSING,
//    each exit 1;
//  - a scene that lays an object neither the pack's nor the engine's is refused (exit 1) and writes nothing.
import { execFile } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PACK_MAT } from "@vibefield/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodePicture } from "../src/picture";

const HERE = dirname(fileURLToPath(import.meta.url));
const BIN = resolve(HERE, "..", "bin", "plugin-playground.mjs");
const REPO = resolve(HERE, "..", "..", "..");
const FIXTURE = join(HERE, "fixtures", "picture-pack");

/** The bin with `--picture` over `dir`: its exit and what it said. */
async function picture(
  dir: string,
  args: readonly string[] = [],
): Promise<{ code: number; out: string }> {
  try {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [BIN, dir, "--picture", ...args],
      {
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    return { code: 0, out: stdout };
  } catch (error) {
    const e = error as { code?: number; stdout?: string; stderr?: string };
    return { code: e.code ?? -1, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}

let pack: string;
beforeAll(() => {
  pack = join(mkdtempSync(join(tmpdir(), "pk-8-picture-")), "pack");
  cpSync(FIXTURE, pack, { recursive: true });
});
afterAll(() => {
  rmSync(dirname(pack), { recursive: true, force: true });
});

describe("--picture on Dawn", () => {
  it("holds the Essential pack's committed files to a new drawing", async () => {
    const ran = await picture(join(REPO, "plugins", "essential"), ["--check"]);
    expect(ran.out).toMatch(/assets\/picture\/mat-day\.webp +held/);
    expect(ran.out).toMatch(/assets\/picture\/mat-night\.webp +held/);
    expect(ran.code).toBe(0);
  });

  it("draws a pack's mat and page by day and by night, says each file's size, and holds them", async () => {
    const drawn = await picture(pack);
    expect(drawn.code, drawn.out).toBe(0);
    for (const [name, w, h] of [
      ["mat", PACK_MAT.COLUMN, PACK_MAT.HEIGHT],
      ["page", PACK_MAT.PAGE.w, PACK_MAT.PAGE.h],
    ] as const)
      for (const theme of ["day", "night"]) {
        const file = join(pack, "assets", "picture", `${name}-${theme}.webp`);
        const px = await decodePicture(readFileSync(file));
        expect([px.width, px.height]).toEqual([w * PACK_MAT.DENSITY, h * PACK_MAT.DENSITY]);
        expect(readFileSync(file).subarray(8, 12).toString("latin1")).toBe("WEBP");
        expect(drawn.out).toMatch(
          new RegExp(`${name}-${theme}\\.webp +${w * 2} × ${h * 2} px +[0-9.]+ kB`),
        );
      }
    // night is not day: the two lights draw two pictures
    const day = await decodePicture(readFileSync(join(pack, "assets", "picture", "mat-day.webp")));
    const night = await decodePicture(
      readFileSync(join(pack, "assets", "picture", "mat-night.webp")),
    );
    expect(Buffer.compare(Buffer.from(day.rgba), Buffer.from(night.rgba))).not.toBe(0);
    const held = await picture(pack, ["--check"]);
    expect(held.code, held.out).toBe(0);
    expect(held.out.match(/ held \(/g)).toHaveLength(4);
  });

  it("finds a picture an object's look has left behind, and one that is gone", async () => {
    const scene = join(pack, "playground", "picture.ts");
    const was = readFileSync(scene, "utf8");
    // the whiteboard moved off the mat: the mat's two files are stale, the page's held
    writeFileSync(scene, was.replace("x: 20, y: -170", "x: 200, y: 40"));
    const stale = await picture(pack, ["--check"]);
    expect(stale.code).toBe(1);
    expect(stale.out).toMatch(/mat-day\.webp +STALE: [0-9.]+ % of its pixels moved/);
    expect(stale.out).toMatch(/mat-night\.webp +STALE/);
    expect(stale.out).toMatch(/page-day\.webp +held/);
    writeFileSync(scene, was);
    const away = join(dirname(pack), "page-night.webp");
    renameSync(join(pack, "assets", "picture", "page-night.webp"), away);
    const missing = await picture(pack, ["--check"]);
    expect(missing.code).toBe(1);
    expect(missing.out).toMatch(/page-night\.webp +MISSING/);
    renameSync(away, join(pack, "assets", "picture", "page-night.webp"));
  });

  it("refuses a scene that lays another pack's object, and writes nothing", async () => {
    const other = join(dirname(pack), "other");
    cpSync(FIXTURE, other, { recursive: true });
    writeFileSync(
      join(other, "playground", "picture.ts"),
      `export default { mat: { zoom: 1, objects: [{ type: "vibefield.browser-pane", x: 0, y: 0 }] } };\n`,
    );
    const ran = await picture(other);
    expect(ran.code).toBe(1);
    expect(ran.out).toMatch(/neither this pack's object nor one the engine draws/);
    expect(existsSync(join(other, "assets", "picture"))).toBe(false);
  });
});
