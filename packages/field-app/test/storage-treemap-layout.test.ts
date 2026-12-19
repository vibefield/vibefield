import { describe, expect, it } from "vitest";
import { treemapLayout } from "../src/panels/storage/treemap-layout";

// Settings → Storage's treemap (DESIGN.md §8): History's squarified layout, ported. Largest first, the whole box
// filled, area by share, nothing overlapping, a part too small to see still given a tile.

const area = (r: { width: number; height: number }): number => r.width * r.height;

describe("treemapLayout — History's layout, ported for Storage's pages", () => {
  it("lays tiles largest first, ties in their order, and omits what has no size", () => {
    const tiles = treemapLayout(
      [
        { key: "logs", value: 0.8 },
        { key: "none", value: 0 },
        { key: "browser", value: 3.6 },
        { key: "nan", value: Number.NaN },
        { key: "previews", value: 2.4 },
        { key: "a", value: 1.2 },
        { key: "b", value: 1.2 },
      ],
      600,
      228,
    );
    expect(tiles.map((tile) => tile.item.key)).toEqual(["browser", "previews", "a", "b", "logs"]);
  });

  it("fills the box, sizes each tile by its share and overlaps nothing", () => {
    const items = [
      { key: "history", value: 52 },
      { key: "published", value: 19.8 },
      { key: "boards", value: 3.1 },
      { key: "appdata", value: 2.2 },
      { key: "sparks", value: 1 },
    ];
    const tiles = treemapLayout(items, 640, 228);
    const total = 640 * 228;
    expect(tiles.reduce((sum, tile) => sum + area(tile.rectangle), 0)).toBeCloseTo(total, 3);
    for (const tile of tiles) {
      expect(area(tile.rectangle) / total).toBeCloseTo(tile.share, 3);
      expect(tile.rectangle.x).toBeGreaterThanOrEqual(-1e-6);
      expect(tile.rectangle.y).toBeGreaterThanOrEqual(-1e-6);
      expect(tile.rectangle.x + tile.rectangle.width).toBeLessThanOrEqual(640 + 1e-6);
      expect(tile.rectangle.y + tile.rectangle.height).toBeLessThanOrEqual(228 + 1e-6);
    }
    for (const [i, a] of tiles.entries()) {
      for (const b of tiles.slice(i + 1)) {
        const apart =
          a.rectangle.x + a.rectangle.width <= b.rectangle.x + 1e-6 ||
          b.rectangle.x + b.rectangle.width <= a.rectangle.x + 1e-6 ||
          a.rectangle.y + a.rectangle.height <= b.rectangle.y + 1e-6 ||
          b.rectangle.y + b.rectangle.height <= a.rectangle.y + 1e-6;
        expect(apart, `${a.item.key} and ${b.item.key}`).toBe(true);
      }
    }
  });

  it("keeps the largest tile near square, as the squarified layout does", () => {
    const [first] = treemapLayout(
      [
        { key: "a", value: 6 },
        { key: "b", value: 6 },
        { key: "c", value: 4 },
        { key: "d", value: 3 },
        { key: "e", value: 2 },
        { key: "f", value: 2 },
        { key: "g", value: 1 },
      ],
      600,
      400,
    );
    const { width, height } = first!.rectangle;
    expect(Math.max(width / height, height / width)).toBeLessThan(3);
  });

  it("gives a part too small to see the smallest visible share, and keeps its exact share", () => {
    const tiles = treemapLayout(
      [
        { key: "large", value: 10_000 },
        { key: "tiny", value: 1 },
      ],
      500,
      200,
    );
    const tiny = tiles.find((tile) => tile.item.key === "tiny")!;
    expect(tiny.share).toBeCloseTo(1 / 10_001, 8);
    expect(area(tiny.rectangle) / (500 * 200)).toBeGreaterThan(0.008);
  });

  it("lays nothing in an empty box or for an empty part", () => {
    expect(treemapLayout([{ key: "a", value: 1 }], 0, 200)).toEqual([]);
    expect(treemapLayout([{ key: "a", value: 0 }], 600, 200)).toEqual([]);
    expect(treemapLayout([], 600, 200)).toEqual([]);
  });
});
