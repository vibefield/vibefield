import type { StoragePart } from "@vibefield/contracts";
import { type ReactElement, useLayoutEffect, useRef, useState } from "react";
import { sizeWordsOf } from "./storage-model";
import { treemapLayout } from "./treemap-layout";

// A PART'S TREEMAP (DESIGN.md §8 "Settings → Storage", a part's page, 2026-12-19): History's layout, squarified,
// largest first, 2 between tiles, corners 6, 228 tall (176 under 480 wide). A tile names itself and its size where both
// fit, its size alone where only that fits, nothing where neither does. Under the map every tile is a chip, largest
// first: the map's legend, and the keyboard's and a screen reader's way in; the map itself is for the pointer.

export interface MapTile {
  readonly key: string;
  readonly name: string;
  readonly short: string;
  readonly bytes: number;
  /** the reading missed some of it: "at least", or "Couldn't measure" at 0 */
  readonly partial: boolean;
}

/** About how wide a line of 12 px text is: the map's fit test needs no measuring canvas. */
const textWidth = (text: string, weight: 400 | 600): number =>
  text.length * (weight === 600 ? 7.1 : 6.6);

/** What a tile of this box says inside it (DESIGN.md §8): its name whole or its short name, and its size. */
export function mapTileWords(
  tile: MapTile,
  width: number,
  height: number,
  hatched: boolean,
): { name: string | null; size: string | null } {
  const room = width - (hatched ? 22 : 20);
  const tall = height >= 44;
  const name = !tall
    ? null
    : textWidth(tile.name, 600) <= room
      ? tile.name
      : textWidth(tile.short, 600) <= room
        ? tile.short
        : null;
  const size = sizeWordsOf(tile.bytes, tile.partial);
  return { name, size: (tall || height >= 24) && textWidth(size, 400) <= room ? size : null };
}

export function StorageTreemap({
  part,
  label,
  tiles,
  picked,
  onPick,
}: {
  part: StoragePart;
  /** the chips' group name ("Vault: its parts") */
  label: string;
  tiles: readonly MapTile[];
  picked: string;
  onPick: (key: string) => void;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = box.current;
    if (node === null) return;
    const read = () => setWidth(Math.round(node.clientWidth));
    read();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const height = width < 480 ? 176 : 228;
  const laid = treemapLayout(
    tiles.map((tile) => ({ ...tile, value: tile.bytes })),
    width,
    height,
  );
  const largest = [...tiles].sort((a, b) => b.bytes - a.bytes);
  return (
    <>
      <div
        ref={box}
        className="vf-storage-map"
        data-storage-map={part}
        style={{ height }}
        aria-hidden="true"
      >
        {laid.map(({ item, rectangle }) => {
          const words = mapTileWords(item, rectangle.width, rectangle.height, part === "cache");
          return (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the chips under the map are the keyboard's way in
            <div
              key={item.key}
              className="vf-storage-map__tile"
              data-part={part}
              data-tile={item.key}
              data-picked={item.key === picked ? "" : undefined}
              title={`${item.name}, ${sizeWordsOf(item.bytes, item.partial)}`}
              style={{
                left: rectangle.x,
                top: rectangle.y,
                width: rectangle.width,
                height: rectangle.height,
              }}
              onClick={() => onPick(item.key)}
            >
              <i />
              {words.name !== null && <span className="vf-storage-map__name">{words.name}</span>}
              {words.size !== null && (
                <span
                  className="vf-storage-map__size"
                  data-solo={words.name === null ? "" : undefined}
                >
                  {words.size}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a row of pressable chips, not a fieldset of form inputs */}
      <div className="vf-storage-chips" role="group" aria-label={label}>
        {largest.map((tile) => (
          <button
            key={tile.key}
            type="button"
            className="vf-storage-chip"
            data-part={part}
            data-tile={tile.key}
            aria-pressed={tile.key === picked}
            onClick={() => onPick(tile.key)}
          >
            <i />
            <b>{tile.short}</b>
            <span>{sizeWordsOf(tile.bytes, tile.partial)}</span>
          </button>
        ))}
      </div>
    </>
  );
}
