import { UiButton, UiTick } from "@vibefield/design-kit/primitives";
import type { ReactElement } from "react";
import { formatBytes } from "../../format/bytes";
import { HISTORY_SETTINGS_WORDS } from "../history-settings-model";
import { SettingsAsk } from "../SettingsAsk";
import type { SparksReading } from "../SparksSettings";
import { SPARKS_WORDS } from "../sparks-settings-model";
import { StorageRows } from "./StoragePartPage";
import type { TileRows } from "./storage-detail";
import { STORAGE_WORDS } from "./storage-model";
import {
  freesWords,
  HISTORY_TILE_WORDS,
  type HistoryTile,
  SPARKS_TILE_WORDS,
} from "./storage-vault-tiles";

// THE VAULT'S HISTORY AND SPARKS TILES (DESIGN.md §8 "Settings → Storage", the Vault's tiles, 2026-12-19). History's:
// its rows by agent, a tick on each that can be cleared, a quiet bar of its share, its size, and the sparks' row
// pointing to the Sparks tile; under them what clearing does, then the foot: what the ticked rows free and one Clear.
// Sparks': each spark's space, what clearing spark history does, its total and Settings → Sparks' own Clear spark
// history… with its question. Controller-free, so the catalog mounts these over fixture answers.

export function HistoryTileView({
  tile,
  ticked,
  onTick,
  clearing,
  refused,
  onClear,
  onOpenSparks,
}: {
  tile: HistoryTile;
  /** the ticked rows, by key; a row that can no longer be ticked is not counted */
  ticked: ReadonlySet<string>;
  onTick: (key: string, on: boolean) => void;
  /** the clears of the ticked rows run, or one of them finishes */
  clearing: boolean;
  /** a clear refused, in Settings → History's words */
  refused: string | null;
  onClear: () => void;
  /** picks the Sparks tile; absent, the sparks' row offers nothing */
  onOpenSparks?: (() => void) | undefined;
}): ReactElement {
  const said =
    refused === null ? null : (
      <p className="vf-storage-panel__refused" role="alert">
        {refused}
      </p>
    );
  if (tile.kind !== "rows")
    return (
      <>
        <p className="vf-storage-panel__quiet">
          {tile.kind === "counting"
            ? STORAGE_WORDS.counting
            : tile.kind === "unavailable"
              ? HISTORY_SETTINGS_WORDS.unavailable
              : HISTORY_SETTINGS_WORDS.none}
        </p>
        {said}
      </>
    );
  const largest = Math.max(1, ...tile.rows.map((row) => row.bytes ?? 0));
  const chosen = tile.rows.filter((row) => row.tick !== null && ticked.has(row.key));
  return (
    <>
      <ul className="vf-storage-panel__rows" data-ticks="">
        {tile.rows.map((row) => (
          <li key={row.key} className="vf-storage-panel__row" data-row={row.key}>
            <span className="vf-storage-panel__row-tick">
              {row.tick !== null && (
                <UiTick
                  checked={ticked.has(row.key)}
                  onChange={(on) => onTick(row.key, on)}
                  label={`${row.name}, ${row.line}`}
                  disabled={clearing}
                />
              )}
            </span>
            <div className="vf-storage-panel__row-words">
              <span className="vf-storage-panel__row-name">{row.name}</span>
              <span className="vf-storage-panel__row-line">{row.line}</span>
              <span className="vf-storage-panel__row-bar" aria-hidden="true">
                <i
                  style={{
                    width: `${Math.max(0.6, ((row.bytes ?? 0) / largest) * 100).toFixed(2)}%`,
                  }}
                />
              </span>
            </div>
            <span className="vf-storage-panel__row-size">
              {row.bytes === null ? "—" : formatBytes(row.bytes)}
            </span>
            <span className="vf-storage-panel__row-act">
              {row.sparks && onOpenSparks !== undefined && (
                <UiButton onClick={onOpenSparks}>{HISTORY_TILE_WORDS.sparksAct}</UiButton>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="vf-storage-panel__note">{HISTORY_TILE_WORDS.cost}</p>
      <div className="vf-storage-panel__foot">
        <span>{freesWords(chosen)}</span>
        {clearing || chosen.length > 0 ? (
          <UiButton variant="danger" running={clearing} onClick={onClear}>
            {clearing ? "Clearing…" : `${HISTORY_TILE_WORDS.clear} ${chosen.length}`}
          </UiButton>
        ) : (
          <UiButton disabled>{HISTORY_TILE_WORDS.clear}</UiButton>
        )}
      </div>
      {said}
    </>
  );
}

export function SparksTileView({
  rows,
  reading,
  asking,
  clearing,
  error,
  onAsk,
  onConfirm,
  onCancel,
}: {
  /** each spark's own space (`sparkRowsOf`) */
  rows: TileRows;
  /** Settings → Sparks' reading: its total, whether anything is kept, and its question */
  reading: SparksReading;
  asking: boolean;
  clearing: boolean;
  error: string | null;
  onAsk: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}): ReactElement {
  const page = reading.kind === "read" ? reading.page : null;
  return (
    <>
      <StorageRows rows={rows} />
      <p className="vf-storage-panel__note">{SPARKS_TILE_WORDS.cost}</p>
      <div className="vf-storage-panel__foot">
        <span>
          {reading.kind === "looking"
            ? SPARKS_WORDS.measuring
            : reading.kind === "unread"
              ? SPARKS_WORDS.unread
              : page === null || page.empty
                ? SPARKS_WORDS.empty
                : page.total}
        </span>
        {page !== null && !page.empty && !asking && !clearing && (
          <UiButton onClick={onAsk}>{SPARKS_WORDS.act}</UiButton>
        )}
      </div>
      {page !== null && (asking || clearing) && (
        <SettingsAsk
          label={SPARKS_WORDS.confirm}
          lines={page.question}
          confirm={SPARKS_WORDS.confirm}
          running={clearing}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      )}
      {error !== null && (
        <p className="vf-storage-panel__refused" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
