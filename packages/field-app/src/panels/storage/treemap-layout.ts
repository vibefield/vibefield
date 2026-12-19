// A part's treemap on Settings → Storage's pages (DESIGN.md §8 "Settings → Storage"): History's own layout, ported
// from rosetta-room 0.1.15 (`clients/room/src/components/charts/treemap-layout.ts`, `createTreemapLayout`, MIT),
// which its package does not export. Squarified (Bruls, Huizing and van Wijk), largest first, a tile too small to see
// given the smallest visible share. What a tile says inside it is the map's (`mapTileWords`), not the layout's.

export interface TreemapItem {
  readonly key: string;
  readonly value: number;
}

export interface TreemapRectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TreemapTile<T extends TreemapItem> {
  readonly item: T;
  readonly rectangle: TreemapRectangle;
  /** Its exact share of the total, before the smallest visible share is applied. */
  readonly share: number;
}

/** History's smallest visible share: a tile under it is drawn at it, so every part can be seen and picked. */
const MINIMUM_VISIBLE_SHARE = 0.009;

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

function worstAspectRatio(areas: readonly number[], rowLength: number): number {
  if (areas.length === 0 || rowLength <= 0) return Number.POSITIVE_INFINITY;
  const area = sum(areas);
  const largest = Math.max(...areas);
  const smallest = Math.min(...areas);
  if (area <= 0 || smallest <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(
    (rowLength * rowLength * largest) / (area * area),
    (area * area) / (rowLength * rowLength * smallest),
  );
}

function squarify(areas: readonly number[], width: number, height: number): TreemapRectangle[] {
  const rectangles: TreemapRectangle[] = [];
  let x = 0;
  let y = 0;
  let restWidth = width;
  let restHeight = height;
  let index = 0;
  let row: number[] = [];
  let horizontal = false;
  let rowLength = 0;
  const place = (): void => {
    const thickness = rowLength > 0 ? sum(row) / rowLength : 0;
    let offset = 0;
    for (const area of row) {
      const length = thickness > 0 ? area / thickness : 0;
      rectangles.push(
        horizontal
          ? { x: x + offset, y, width: length, height: thickness }
          : { x, y: y + offset, width: thickness, height: length },
      );
      offset += length;
    }
    if (horizontal) {
      y += thickness;
      restHeight = Math.max(0, restHeight - thickness);
    } else {
      x += thickness;
      restWidth = Math.max(0, restWidth - thickness);
    }
    row = [];
  };
  while (index < areas.length) {
    if (row.length === 0) {
      horizontal = restHeight > restWidth;
      rowLength = horizontal ? restWidth : restHeight;
    }
    const candidate = areas[index]!;
    if (
      row.length === 0 ||
      worstAspectRatio([...row, candidate], rowLength) <= worstAspectRatio(row, rowLength)
    ) {
      row.push(candidate);
      index += 1;
    } else {
      place();
    }
  }
  if (row.length > 0) place();
  return rectangles;
}

/** The tiles of `items` in a `width` × `height` box, largest first (ties keep their order); a value that is not a
 * positive number has no area and no tile. */
export function treemapLayout<T extends TreemapItem>(
  items: readonly T[],
  width: number,
  height: number,
): TreemapTile<T>[] {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return [];
  const sorted = items
    .filter((item) => Number.isFinite(item.value) && item.value > 0)
    .map((item, order) => ({ item, order }))
    .sort((left, right) => right.item.value - left.item.value || left.order - right.order)
    .map(({ item }) => item);
  const total = sum(sorted.map((item) => item.value));
  if (total <= 0) return [];
  const shares = sorted.map((item) => item.value / total);
  const visible = shares.map((share) => Math.max(share, MINIMUM_VISIBLE_SHARE));
  const scale = (width * height) / sum(visible);
  return squarify(
    visible.map((share) => share * scale),
    width,
    height,
  ).map((rectangle, index) => ({ item: sorted[index]!, rectangle, share: shares[index]! }));
}
