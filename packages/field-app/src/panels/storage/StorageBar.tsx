import type { ReactElement } from "react";
import { sizeWordsOf } from "./storage-model";

// THE TOTAL'S ONE BAR (DESIGN.md §8 "Settings → Storage", 2026-12-19): one block per part, in the rows' order, 28 tall,
// corners 4, 2 of the card between blocks. App preferences grey, the vault in its colour (§2.6), the cache grey and
// hatched, a moved vault's old copy last and hatched in the vault's colour; the vault as last known, its drive away, a
// dashed outline. The bar prints no words: a hover or a focus names a block, its accessible name says the same, and a
// press goes to its row.

export type BarTone = "prefs" | "vault" | "last" | "cache" | "old";

export interface BarBlock {
  readonly key: string;
  readonly tone: BarTone;
  readonly name: string;
  readonly bytes: number;
  /** the reading missed some of it: its size is said "at least" */
  readonly partial: boolean;
  /** one line of what it is */
  readonly line: string;
  /** where it is ("On Macintosh HD") */
  readonly where: string;
}

/** "under 1" below a whole per cent, never "0%" for a part that is there. */
function shareWords(bytes: number, total: number): string {
  const share = Math.round((bytes / total) * 100);
  return share < 1 ? "under 1" : `${share}`;
}

export function StorageBar({
  blocks,
  measuring,
  label,
  onPick,
}: {
  blocks: readonly BarBlock[];
  /** a reading is under way and none is held: a still bar, no blocks */
  measuring: boolean;
  /** the group's accessible name */
  label: string;
  onPick: (key: string) => void;
}): ReactElement {
  const total = blocks.reduce((sum, block) => sum + block.bytes, 0);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a bar of blocks to name and press, not a fieldset of form inputs
    <div className="vf-storage-bar" role="group" aria-label={label}>
      {measuring || total === 0 ? (
        <div className="vf-storage-bar__block" data-tone="still" />
      ) : (
        blocks.map((block) => {
          const share = shareWords(block.bytes, total);
          const last = block.tone === "last";
          return (
            <button
              key={block.key}
              type="button"
              className="vf-storage-bar__block"
              data-tone={block.tone}
              data-storage-block={block.key}
              style={{ flexGrow: block.bytes }}
              aria-label={`${block.name}, ${sizeWordsOf(block.bytes, block.partial)}, ${share}% of the total${last ? ", as last checked" : ""}. ${block.where}.`}
              onClick={() => onPick(block.key)}
            >
              <span className="vf-storage-bar__tip" aria-hidden="true">
                <b>{block.name}</b>
                <span className="vf-storage-bar__tip-size">
                  {sizeWordsOf(block.bytes, block.partial)} · {share}% of it
                  {last ? ", as last checked" : ""}
                </span>
                {block.line}
                <span className="vf-storage-bar__tip-where">{block.where}</span>
              </span>
            </button>
          );
        })
      )}
    </div>
  );
}
