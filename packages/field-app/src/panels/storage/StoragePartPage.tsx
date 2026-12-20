import { APP_PUBLISH, type StoragePart } from "@vibefield/contracts";
import { UiButton } from "@vibefield/design-kit/primitives";
import { type ReactElement, type ReactNode, useEffect, useRef } from "react";
import { bytesParts, formatBytes } from "../../format/bytes";
import { SettingsAsk } from "../SettingsAsk";
import type { CacheClear } from "./StoragePage";
import { StorageTreemap } from "./StorageTreemap";
import type { TileRows } from "./storage-detail";
import {
  changeWords,
  driveWords,
  figureBytes,
  figureWords,
  PART_WORDS,
  STORAGE_WORDS,
  type StorageModel,
  sizeWordsOf,
  tileWords,
} from "./storage-model";

// A PART'S OWN PAGE (DESIGN.md §8 "Settings → Storage", Manage, 2026-12-19): its total in the data numeral, a line of
// where it is, its treemap with a chip per tile, and the picked tile's panel: its name and size, its line, what is in
// it largest first with a quiet bar, and what can be done about it. The largest tile is picked when the page opens.
// Controller-free: the dialog's head names the part and offers "Back to Storage"; a tile that clears through a door of
// its own (History, Sparks) is handed in drawn, as `slots`.

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five"];

/** Published apps and pages' one quick act: their versions published more than APP_PUBLISH.OLD_VERSION_DAYS (30) days
 * ago, asked once, then removed app by app. No size is said before (nothing counts one honestly); the page measures
 * again after. */
export interface OlderVersions {
  /** how many apps and pages keep a version old enough (`oldVersions` above none); while the detail is read again,
   * the count it last read; with no list, none */
  readonly apps: number;
  /** a list stands that the removal can act on: off while the detail is read again */
  readonly ready: boolean;
  readonly asking: boolean;
  readonly running: boolean;
  /** a removal that did not go, in the page's words */
  readonly refused: string | null;
  /** a removal still running in fieldd past the call's bound: never said failed */
  readonly pending: string | null;
  readonly onAsk: () => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

const OLDER = `Versions older than ${APP_PUBLISH.OLD_VERSION_DAYS} days`;
const appsWords = (n: number): string => (n === 1 ? "1 app" : `${n.toLocaleString("en-US")} apps`);

function OlderVersionsRow({ older }: { older: OlderVersions }): ReactElement {
  return (
    <div className="vf-storage-panel__quick" data-row="older">
      {older.apps > 0 && (
        <div className="vf-storage-panel__quick-row">
          <div className="vf-storage-panel__row-words">
            <span className="vf-storage-panel__row-name">{OLDER}</span>
            <span className="vf-storage-panel__row-line">
              In {appsWords(older.apps)}. Each keeps the version on show.
            </span>
          </div>
          <UiButton disabled={!older.ready || older.asking || older.running} onClick={older.onAsk}>
            Remove…
          </UiButton>
        </div>
      )}
      {(older.running || (older.asking && older.apps > 0)) && (
        <SettingsAsk
          label={`Remove ${OLDER.toLowerCase()}`}
          lines={[
            `Remove ${OLDER.toLowerCase()}?`,
            `From ${older.apps === 1 ? "1 app or page" : `${older.apps.toLocaleString("en-US")} apps and pages`}. Each keeps the version on show and its newest version, so its link keeps working. A version removed can't be shown again.`,
          ]}
          confirm="Remove"
          act="remove"
          running={older.running}
          onConfirm={older.onConfirm}
          onCancel={older.onCancel}
        />
      )}
      {older.refused !== null && (
        <p className="vf-storage-panel__refused" role="alert">
          {older.refused}
        </p>
      )}
      {older.pending !== null && (
        <p className="vf-storage-panel__line" role="status">
          {older.pending}
        </p>
      )}
    </div>
  );
}

/** A tile's rows, largest first, each with a quiet bar of its share of the largest. */
export function StorageRows({ rows }: { rows: TileRows }): ReactElement {
  if (rows === "counting")
    return <p className="vf-storage-panel__quiet">{STORAGE_WORDS.counting}</p>;
  if (rows === "unmeasured")
    return <p className="vf-storage-panel__quiet">{STORAGE_WORDS.notMeasured}</p>;
  const largest = Math.max(1, ...rows.map((row) => row.bytes));
  return (
    <ul className="vf-storage-panel__rows">
      {rows.map((row) =>
        row.quiet ? (
          <li key={row.key} className="vf-storage-panel__row" data-row={row.key} data-quiet="">
            <span className="vf-storage-panel__quiet">{row.line}</span>
          </li>
        ) : (
          <li key={row.key} className="vf-storage-panel__row" data-row={row.key}>
            <div className="vf-storage-panel__row-words">
              <span className="vf-storage-panel__row-name">{row.name}</span>
              {row.line !== "" && <span className="vf-storage-panel__row-line">{row.line}</span>}
              <span className="vf-storage-panel__row-bar" aria-hidden="true">
                <i style={{ width: `${Math.max(0.6, (row.bytes / largest) * 100).toFixed(2)}%` }} />
              </span>
            </div>
            <span className="vf-storage-panel__row-size">{formatBytes(row.bytes)}</span>
          </li>
        ),
      )}
    </ul>
  );
}

export function StoragePartPageView({
  part,
  model,
  picked,
  onPick,
  rows = {},
  slots = {},
  clear = null,
  looking = false,
  focusHead = false,
  onClearCache,
  older = null,
}: {
  part: StoragePart;
  model: StorageModel;
  /** the picked tile; one the part no longer has gives way to the largest */
  picked: string | null;
  onPick: (key: string) => void;
  /** each tile's rows (`tileRowsOf`) */
  rows?: Readonly<Record<string, TileRows>>;
  /** a tile drawn by its own controller under its panel's head, in place of its rows */
  slots?: Readonly<Record<string, ReactNode>>;
  clear?: CacheClear | null;
  /** a reading is under way: a clear waits for it */
  looking?: boolean;
  /** the focus goes to the page's head as it opens */
  focusHead?: boolean;
  /** the cache's: all of it, or one tile; absent, nothing on the page clears */
  onClearCache?: ((tile?: string) => void) | undefined;
  /** Published apps and pages' versions older than 30 days; absent or none, no row */
  older?: OlderVersions | null;
}): ReactElement {
  const head = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusHead) head.current?.focus();
  }, [focusHead]);
  const { figure, tiles } = model.parts[part];
  const bytes = figureBytes(figure);
  const key = tiles.some((tile) => tile.key === picked) ? picked : (tiles[0]?.key ?? null);
  const tile = tiles.find((each) => each.key === key) ?? null;
  const words = tile === null ? null : tileWords(part, tile.key);
  const cleared = clear?.state === "done" ? clear : null;
  const running = clear?.state === "running";
  const vaultDrive = driveWords(model.vaultDrive, "vault");
  const where =
    part === "prefs"
      ? `On ${model.profileDrive?.name ?? "this Mac"}. It stays here when your vault moves; your setup goes with an export.`
      : part === "vault"
        ? model.away
          ? `On ${vaultDrive}, which isn't connected: as last checked`
          : [
              model.bound && model.vaultDrive?.name ? `On ${model.vaultDrive.name}` : null,
              model.vaultChange === null ? null : changeWords(model.vaultChange),
            ]
              .filter((said) => said !== null)
              .join(" · ")
        : cleared?.anything
          ? tiles.length === 0
            ? "Cleared just now. It fills again as you work."
            : `Cleared just now${cleared.freed === null ? "" : `: ${formatBytes(cleared.freed)} back`}.`
          : "Safe to clear: nothing you made is in it.";
  const numeral = bytes === null ? null : bytesParts(bytes);
  return (
    <div className="vf-storage" data-storage-part-page={part}>
      <section
        ref={head}
        className="vf-storage-card vf-storage-whole"
        aria-label={PART_WORDS[part].name}
        tabIndex={-1}
      >
        <div className="vf-storage-whole__head" data-sub="">
          <div className="vf-storage-whole__total">
            {numeral === null ? (
              <div className="vf-storage-numeral" data-words="">
                <b>{figureWords(figure)}</b>
              </div>
            ) : (
              <div className="vf-storage-numeral">
                {figure.kind === "measured" && figure.partial && (
                  <span className="vf-storage-numeral__lead">at least</span>
                )}
                <b>{numeral.value}</b>
                <span>{numeral.unit}</span>
              </div>
            )}
            {where !== "" && <p className="vf-storage-whole__line">{where}</p>}
            {cleared !== null && cleared.said.length > 0 && (
              // a clear that cleared nothing says only that, in the attention ink
              <p
                className="vf-storage-whole__line"
                data-tone={cleared.anything ? undefined : "attention"}
                role={cleared.anything ? undefined : "status"}
              >
                {cleared.said.join(" ")}
              </p>
            )}
          </div>
          {part === "cache" && onClearCache !== undefined && tiles.length > 0 && (
            <UiButton
              variant="primary"
              disabled={running || looking}
              running={running}
              onClick={() => onClearCache()}
            >
              {running ? "Clearing…" : "Clear cache"}
            </UiButton>
          )}
        </div>
        {tiles.length === 0 ? (
          <div className="vf-storage-map-empty">
            {figure.kind === "counting"
              ? STORAGE_WORDS.counting
              : part === "cache"
                ? "Nothing in the cache right now."
                : figureWords(figure)}
          </div>
        ) : (
          <StorageTreemap
            part={part}
            label={`${PART_WORDS[part].name}: its parts`}
            tiles={tiles.map((each) => {
              const named = tileWords(part, each.key);
              return {
                key: each.key,
                name: named.name,
                short: named.short,
                bytes: each.bytes,
                partial: each.partial,
              };
            })}
            picked={key ?? ""}
            onPick={onPick}
          />
        )}
      </section>

      {tile !== null && words !== null && (
        <section className="vf-storage-card vf-storage-panel" data-storage-panel={tile.key}>
          <div className="vf-storage-panel__head">
            <h3>
              {words.name}
              {words.tag !== undefined && (
                <span className="vf-storage-panel__tag">{words.tag}</span>
              )}
            </h3>
            <span className="vf-storage-panel__size">{sizeWordsOf(tile.bytes, tile.partial)}</span>
          </div>
          <p className="vf-storage-panel__line">{words.line}</p>
          {tile.key === "published" &&
            older !== null &&
            (older.apps > 0 ||
              older.running ||
              older.refused !== null ||
              older.pending !== null) && <OlderVersionsRow older={older} />}
          {slots[tile.key] !== undefined ? (
            <div className="vf-storage-panel__page">{slots[tile.key]}</div>
          ) : rows[tile.key] === undefined ? null : (
            <StorageRows rows={rows[tile.key]!} />
          )}
          {words.note !== null && <p className="vf-storage-panel__note">{words.note}</p>}
          {part === "cache" && onClearCache !== undefined && (
            <div className="vf-storage-panel__foot">
              <span>
                {tiles.length > 1
                  ? `Clear cache, above, clears all ${NUMBER_WORDS[tiles.length] ?? tiles.length} at once.`
                  : "The last part of the cache."}
              </span>
              <UiButton disabled={running || looking} onClick={() => onClearCache(tile.key)}>
                {`Clear ${words.lower}`}
              </UiButton>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
