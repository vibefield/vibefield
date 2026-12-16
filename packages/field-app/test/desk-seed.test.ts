// @vitest-environment node
// The product's first board: four active ICE objects, plus the comment pad and the example clock
// a DEV/SMOKE SWITCH (ruling 1: never a user's first board): a dev build or `?deskSeedExamples=1`.
import { defineQuery, Not, Position, PrefabId, Size, Specimen } from "@vibecook/ice";
import { createMemoryBlobStore } from "@vibecook/ice/desk/kit";
import { PHOTO_TYPE } from "@vibecook/ice/desk/objects";
import { COMMENT_PAD_TYPE } from "@vibefield/plugin-essential";
import { describe, expect, it } from "vitest";
import { deskCensus } from "../src/field/desk/desk-door";
import { PictureNotKept } from "../src/field/desk/desk-pictures";
import { SAMPLE_IMAGE } from "../src/field/desk/desk-sample-image";
import {
  SEED_CLOCK,
  SEED_EXAMPLES,
  SEED_PAD,
  SEED_TRY,
  SEED_TRY_GAP,
  SEED_TRY_MAX,
  SEED_TYPES,
  seedObjects,
  seedsExamples,
  seedTryTypes,
  tryRow,
} from "../src/field/desk/desk-seed";
import { buildRegistry, createFieldEngine, seedField } from "../src/field-engine";

const objectsQ = defineQuery([Position, Size, PrefabId, Not(Specimen)]);
const NOW = new Date(2026, 9, 4);

describe("the product's first board (DK-8)", () => {
  it("lays ICE's four active objects and no example — the pad, named by the plugin's own type, only where the run asks", () => {
    expect(SEED_PAD.type).toBe(COMMENT_PAD_TYPE);
    const product = seedObjects(NOW).map((s) => s.type);
    const examples = seedObjects(NOW, { examples: true }).map((s) => s.type);
    expect(product).not.toContain(SEED_CLOCK.type);
    expect(product).not.toContain(COMMENT_PAD_TYPE);
    expect(examples).toContain(SEED_CLOCK.type);
    expect(examples).toContain(COMMENT_PAD_TYPE);
    expect([...SEED_TYPES].sort()).toEqual(
      ["desk.board", "desk.minimat", "desk.note", "desk.photo"].sort(),
    );
  });

  it("seeds only active objects and leaves the retired calendar off the canvas", async () => {
    const ce = createFieldEngine(buildRegistry());
    await seedField(ce, ce.docs.create(), createMemoryBlobStore(), NOW, { examples: true });
    expect(deskCensus(ce)).toEqual({
      ...Object.fromEntries(SEED_TYPES.map((t) => [t, 1])),
      [COMMENT_PAD_TYPE]: 1,
    });
    expect(ce.catalog.widget("desk.calendar")).toBeUndefined();
    expect(seedObjects(NOW).some((s) => s.type === "desk.calendar")).toBe(false);
    ce.dispose();
  });

  it("lays its print only once the picture is kept, naming the picture's hash — and none when it is not kept", async () => {
    const pictures = createMemoryBlobStore();
    const prints = (ce: ReturnType<typeof createFieldEngine>): string[] => {
      const group = ce.catalog.widget(PHOTO_TYPE)?.groups.find((g) => "blob" in g.fields);
      const named: string[] = [];
      ce.world.query(objectsQ).each((batch) => {
        for (const row of batch) {
          const e = batch.entity(row);
          if (ce.world.get(e, PrefabId)?.id !== PHOTO_TYPE || group === undefined) continue;
          named.push(String((ce.world.get(e, group.component) as { blob?: unknown }).blob));
        }
      });
      return named;
    };
    const ce = createFieldEngine(buildRegistry());
    let before: string[] | undefined;
    await seedField(ce, ce.docs.create(), {
      ...pictures,
      put: async (bytes, type) => {
        before = prints(ce);
        return pictures.put(bytes, type);
      },
    });
    expect(before).toEqual([]);
    expect(prints(ce)).toEqual([SAMPLE_IMAGE.sha256]);
    expect((await pictures.get(SAMPLE_IMAGE.sha256))?.type).toBe(SAMPLE_IMAGE.type);
    ce.dispose();

    const full = createFieldEngine(buildRegistry());
    const refused = new PictureNotKept("no-room");
    await expect(
      seedField(full, full.docs.create(), { ...pictures, put: () => Promise.reject(refused) }),
    ).rejects.toBe(refused);
    expect(prints(full)).toEqual([]);
    expect(deskCensus(full)["desk.note"]).toBe(1); // the rest of the board stands
    full.dispose();
  });

  it("the example switch: a dev build, or a load that asks — never otherwise", () => {
    expect(SEED_EXAMPLES).toBe("deskSeedExamples");
    expect(seedsExamples(true, "")).toBe(true);
    expect(seedsExamples(false, "")).toBe(false);
    expect(seedsExamples(false, "?deskSeedExamples=1")).toBe(true);
    expect(seedsExamples(false, "?deskSeedExamples=0&x=1")).toBe(false);
  });
});

// DK-10 — THE TRY BOARD: a plugin author's smoke (`vibefield-plugin try`) loads the renderer with `?deskTry=<types>`, and
// the first board lays ONE object of each named type, alone, in a row centred on the origin — so the arrival fit frames
// the author's object and the run's still is it. Nothing of the product's composition, no example, no image.
describe("the try board (DK-10)", () => {
  it("reads the types a load asks for: trimmed, de-duplicated, in order, capped", () => {
    expect(SEED_TRY).toBe("deskTry");
    expect(seedTryTypes("")).toEqual([]);
    expect(seedTryTypes("?deskSeedExamples=1")).toEqual([]);
    expect(seedTryTypes("?deskTry=acme.dice")).toEqual(["acme.dice"]);
    expect(seedTryTypes("?x=1&deskTry=a.b,%20c.d%20,a.b,,e.f")).toEqual(["a.b", "c.d", "e.f"]);
    const many = Array.from({ length: SEED_TRY_MAX + 4 }, (_, i) => `t.k${i}`).join(",");
    expect(seedTryTypes(`?deskTry=${many}`)).toHaveLength(SEED_TRY_MAX);
  });

  it("lays its row side by side, a gap apart, centred on the origin", () => {
    const row = tryRow([
      { type: "a.one", w: 100, h: 60 },
      { type: "a.two", w: 200, h: 80 },
    ]);
    expect(row.map((s) => s.type)).toEqual(["a.one", "a.two"]);
    const left = (row[0]?.cx ?? 0) - 50;
    const right = (row[1]?.cx ?? 0) + 100;
    expect(left).toBeCloseTo(-right);
    expect((row[1]?.cx ?? 0) - 100 - ((row[0]?.cx ?? 0) + 50)).toBe(SEED_TRY_GAP);
    expect(row.every((s) => s.cy === 0)).toBe(true);
  });

  it("lays the named types ALONE — one each, at its declared size — and passes by a type the desk cannot place", async () => {
    const ce = createFieldEngine(buildRegistry());
    await seedField(ce, ce.docs.create(), createMemoryBlobStore(), NOW, {
      examples: true,
      try: [COMMENT_PAD_TYPE, "desk.note", "nobody.absent-kind"],
    });
    // the try board alone: no composition, no example clock, no image
    expect(deskCensus(ce)).toEqual({ [COMMENT_PAD_TYPE]: 1, "desk.note": 1 });
    const rects: { type: string; x0: number; x1: number; w: number; h: number }[] = [];
    ce.world.query(objectsQ).each((batch) => {
      for (const row of batch) {
        const e = batch.entity(row);
        const at = ce.world.get(e, Position);
        const size = ce.world.get(e, Size);
        const type = ce.world.get(e, PrefabId)?.id;
        if (at === undefined || size === undefined || typeof type !== "string") continue;
        rects.push({ type, x0: at.x, x1: at.x + size.w, w: size.w, h: size.h });
      }
    });
    expect(rects).toHaveLength(2);
    for (const r of rects) {
      const declared = ce.catalog.widget(r.type)?.defaultSize;
      expect({ w: r.w, h: r.h }, `${r.type} at its declared size`).toEqual({
        w: declared?.w,
        h: declared?.h,
      });
    }
    const left = Math.min(...rects.map((r) => r.x0));
    const right = Math.max(...rects.map((r) => r.x1));
    expect(left).toBeCloseTo(-right); // centred on the origin, where the arrival fit frames it
    ce.dispose();
  });
});
