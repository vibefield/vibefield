import type { StoragePart } from "@vibefield/contracts";
import { FieldGlyph, type GlyphName } from "@vibefield/design-kit/glyphs";
import { InlineNotice, StatusDot, UiButton } from "@vibefield/design-kit/primitives";
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { bytesParts, formatBytes } from "../../format/bytes";
import { type BarBlock, StorageBar } from "./StorageBar";
import {
  checkedWords,
  driveWords,
  type Figure,
  figureBytes,
  figureWords,
  PART_WORDS,
  STORAGE_WORDS,
  type StorageModel,
  whenWords,
} from "./storage-model";
import "./storage-page.css";

// SETTINGS → STORAGE (DESIGN.md §8 "Settings → Storage", rewritten 2026-12-19): the page in the order a person asks.
// How much: the total and its one bar. What it is: three parts, each a line, a bar and Manage. What can be done: Free
// up space, the safest first, then all your data. Controller-free, so the catalog mounts this exact view over a
// fixture reading. A row whose act is not given is not drawn.

/** A clear of the cache: running, or what it left. */
export type CacheClear =
  | { readonly state: "running" }
  | {
      readonly state: "done";
      /** the whole cache was cleared, not one tile of it */
      readonly whole: boolean;
      /** what left the drives, or null where some of it could not be counted */
      readonly freed: number | null;
      /** what VibeField still needs, which stayed, and what could not be cleared now: sentences of their own */
      readonly said: readonly string[];
      /** some of it was cleared: a clear that cleared nothing is never said cleared */
      readonly anything: boolean;
      /** all of it was cleared: nothing stayed and nothing waits for later */
      readonly complete: boolean;
    };

export interface StoragePageActs {
  readonly onLookAgain: () => void;
  readonly onManage?: ((part: StoragePart) => void) | undefined;
  readonly onClearCache?: (() => void) | undefined;
  readonly onMove?: (() => void) | undefined;
  readonly onRemoveOldCopy?: (() => void) | undefined;
  readonly onExport?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
  /** today's encrypted backup and private restore, the vault's own wizards, until the export replaces them */
  readonly onBackUp?: (() => void) | undefined;
  readonly onRestorePrivately?: (() => void) | undefined;
}

function Numeral({ figure }: { figure: Figure }): ReactElement {
  const bytes = figureBytes(figure);
  if (bytes === null || (figure.kind === "measured" && figure.partial && bytes === 0))
    return (
      <div className="vf-storage-numeral" data-words="">
        <b>{figure.kind === "counting" ? STORAGE_WORDS.measuring : STORAGE_WORDS.unmeasured}</b>
      </div>
    );
  const { value, unit } = bytesParts(bytes);
  return (
    <div className="vf-storage-numeral">
      {figure.kind === "measured" && figure.partial && (
        <span className="vf-storage-numeral__lead">at least</span>
      )}
      <b>{value}</b>
      <span>{unit}</span>
    </div>
  );
}

function PartBar({
  fills,
  total,
  still,
}: {
  fills: readonly { tone: string; bytes: number }[];
  total: number;
  still: boolean;
}): ReactElement {
  return (
    <div className="vf-storage-part-bar" data-still={still ? "" : undefined} aria-hidden="true">
      {!still &&
        total > 0 &&
        fills.map((fill) => (
          <i
            key={fill.tone}
            data-tone={fill.tone}
            style={{ width: `${Math.max(0.6, (fill.bytes / total) * 100).toFixed(2)}%` }}
          />
        ))}
    </div>
  );
}

function ActRow({
  row,
  glyph,
  title,
  line,
  act,
  danger = false,
}: {
  row: string;
  glyph: GlyphName;
  title: string;
  line: ReactNode;
  act: ReactNode;
  danger?: boolean;
}): ReactElement {
  return (
    <div className="vf-storage-act" data-storage-act={row} data-danger={danger ? "" : undefined}>
      <span className="vf-storage-act__glyph" aria-hidden="true">
        <FieldGlyph name={glyph} size={18} />
      </span>
      <div className="vf-storage-act__words">
        <div className="vf-storage-act__title">{title}</div>
        <div className="vf-storage-act__line">{line}</div>
      </div>
      <div className="vf-storage-act__acts">{act}</div>
    </div>
  );
}

export function StoragePageView({
  model,
  now,
  looking,
  clear = null,
  freedNow = [],
  focusManage = null,
  vaultNotice = null,
  ...acts
}: StoragePageActs & {
  model: StorageModel;
  now: number;
  /** a reading is under way (Look again is not offered, and Clear cache waits) */
  looking: boolean;
  clear?: CacheClear | null;
  /** this reading is the first taken after a clear: the drives that were low when it began */
  freedNow?: readonly ("profile" | "vault")[];
  /** the part whose Manage takes the focus as the page is drawn: the one Back to Storage came from */
  focusManage?: StoragePart | null;
  /** what the vault's own wizard is doing, or why it stopped */
  vaultNotice?: { readonly text: string; readonly attention: boolean } | null;
}): ReactElement {
  const rows = useRef(new Map<string, HTMLElement>());
  const manage = useRef(new Map<StoragePart, HTMLButtonElement>());
  useEffect(() => {
    if (focusManage !== null) manage.current.get(focusManage)?.focus();
  }, [focusManage]);
  const [marked, setMarked] = useState<string | null>(null);
  useEffect(() => {
    if (marked === null) return;
    const timer = setTimeout(() => setMarked(null), 1400);
    return () => clearTimeout(timer);
  }, [marked]);
  const pick = (key: string): void => {
    const row = key === "old" && rows.current.has("old") ? "old" : key === "old" ? "vault" : key;
    // with reduced motion the row is reached without the smooth scroll
    const still =
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    rows.current
      .get(row)
      ?.scrollIntoView?.({ block: "center", behavior: still ? "auto" : "smooth" });
    setMarked(row);
  };
  const keep = (key: string) => (node: HTMLElement | null) => {
    if (node === null) rows.current.delete(key);
    else rows.current.set(key, node);
  };

  const { parts, old, away } = model;
  const counting = model.state === "counting";
  const clearing = clear?.state === "running";
  const total = figureBytes(model.total);
  const vaultBytes = figureBytes(parts.vault.figure);
  const cacheBytes = figureBytes(parts.cache.figure);
  const profileDrive = driveWords(model.profileDrive, "profile");
  const vaultDrive = driveWords(model.vaultDrive, "vault");
  const onThisMac = !model.bound || model.together;
  const where = {
    prefs: model.profileDrive?.name ? `On ${model.profileDrive.name}` : "On this Mac",
    vault: away
      ? `On ${vaultDrive}, which isn’t connected: as last checked`
      : model.vaultDrive?.name
        ? `On ${model.vaultDrive.name}`
        : onThisMac
          ? "On this Mac"
          : `On ${vaultDrive}`,
    cache: away ? `On this Mac; ${vaultDrive}’s part waits for it` : "Safe to clear",
    // until removing it is offered, nothing on the page frees it
    old: acts.onRemoveOldCopy === undefined ? "Nothing uses it" : "Free up space removes it",
  };
  const blocks: BarBlock[] = [];
  const block = (
    key: string,
    tone: BarBlock["tone"],
    name: string,
    figure: Figure,
    line: string,
    at: string,
  ) => {
    const bytes = figureBytes(figure);
    if (bytes !== null && bytes > 0)
      blocks.push({
        key,
        tone,
        name,
        bytes,
        partial: figure.kind === "measured" && figure.partial,
        line,
        where: at,
      });
  };
  block(
    "prefs",
    "prefs",
    PART_WORDS.prefs.name,
    parts.prefs.figure,
    PART_WORDS.prefs.line,
    where.prefs,
  );
  block(
    "vault",
    parts.vault.figure.kind === "last" ? "last" : "vault",
    PART_WORDS.vault.name,
    parts.vault.figure,
    PART_WORDS.vault.line,
    where.vault,
  );
  block(
    "cache",
    "cache",
    PART_WORDS.cache.name,
    parts.cache.figure,
    PART_WORDS.cache.line,
    where.cache,
  );
  if (old !== null)
    block(
      "old",
      "old",
      "Your vault’s old copy",
      { kind: "measured", bytes: old.bytes, partial: false },
      acts.onRemoveOldCopy === undefined
        ? `Left on ${old.drive ?? profileDrive} when your vault moved.`
        : `Left on ${old.drive ?? profileDrive} when your vault moved. Nothing uses it.`,
      where.old,
    );

  const drives = [
    { side: "profile" as const, drive: model.profileDrive, name: profileDrive },
    ...(onThisMac ? [] : [{ side: "vault" as const, drive: model.vaultDrive, name: vaultDrive }]),
  ];
  const low = drives.flatMap(({ drive, name }) =>
    drive?.room?.low ? [{ name, free: drive.room.free }] : [],
  );
  const cleared = clear?.state === "done" && clear.whole ? clear : null;
  // after a clear, a drive that was low and is no longer, from the first reading taken after it; one still low keeps
  // its amber line
  const freed = drives.flatMap(({ side, drive, name }) =>
    freedNow.includes(side) && drive?.room !== null && drive?.room !== undefined && !drive.room.low
      ? [{ name, free: drive.room.free }]
      : [],
  );

  const partRow = (
    part: StoragePart,
    value: ReactNode,
    line: string,
    fills: { tone: string; bytes: number }[],
  ) => {
    const figure = parts[part].figure;
    return (
      <div
        key={part}
        ref={keep(part)}
        className="vf-storage-part"
        data-storage-part={part}
        data-marked={marked === part ? "" : undefined}
        data-dim={part === "vault" && away ? "" : undefined}
      >
        <div className="vf-storage-part__name">{PART_WORDS[part].name}</div>
        <div
          className="vf-storage-part__size"
          data-counting={figure.kind === "counting" ? "" : undefined}
        >
          {value}
        </div>
        <div className="vf-storage-part__line">{line}</div>
        <PartBar fills={fills} total={total ?? 0} still={counting} />
        {acts.onManage !== undefined && (
          <div className="vf-storage-part__act">
            <UiButton
              ref={(node: HTMLButtonElement | null) => {
                if (node === null) manage.current.delete(part);
                else manage.current.set(part, node);
              }}
              aria-label={`${STORAGE_WORDS.manage} ${PART_WORDS[part].name}`}
              disabled={
                counting ||
                model.state === "unavailable" ||
                (part === "vault" && away && parts.vault.tiles.length === 0)
              }
              onClick={() => acts.onManage?.(part)}
            >
              {STORAGE_WORDS.manage}
            </UiButton>
          </div>
        )}
      </div>
    );
  };
  const vaultLine = !model.bound
    ? PART_WORDS.vault.line
    : away
      ? `${PART_WORDS.vault.line} On ${vaultDrive}, which isn’t connected.`
      : model.vaultDrive?.name
        ? `${PART_WORDS.vault.line} On ${model.vaultDrive.name}.`
        : PART_WORDS.vault.line;
  const vaultValue = (
    <>
      {figureWords(parts.vault.figure)}
      {parts.vault.figure.kind === "last" && <small>{STORAGE_WORDS.lastKnown}</small>}
      {old !== null && <small>{STORAGE_WORDS.oldCopy(old.bytes)}</small>}
    </>
  );

  const clearRow =
    acts.onClearCache === undefined ? null : (
      <ActRow
        row="cache"
        glyph="wipe"
        title="Clear cache"
        line={
          cleared !== null && !cleared.anything ? (
            // nothing was cleared: it is never said cleared
            <b data-tone="attention">{cleared.said.join(" ")}</b>
          ) : cleared !== null ? (
            <>
              <b data-tone="healthy">
                {cleared.freed === null
                  ? "Cleared just now."
                  : `Cleared just now: ${formatBytes(cleared.freed)} back.`}
              </b>{" "}
              {[...cleared.said, "The cache fills again as you work."].join(" ")}
            </>
          ) : cacheBytes === null ? (
            // a cache that could not be measured can still be cleared; it says no figure
            "Nothing you made is touched: VibeField makes again what it needs."
          ) : cacheBytes === 0 ? (
            "Nothing to clear right now. The cache fills again as you work."
          ) : (
            <>
              <b>Frees {figureWords(parts.cache.figure)}.</b> Nothing you made is touched: VibeField
              makes again what it needs.
            </>
          )
        }
        act={
          cleared?.anything && cleared.complete ? (
            <span className="vf-storage-act__done">
              <FieldGlyph name="check" size={14} />
              Cleared
            </span>
          ) : (
            // the button stays while anything was not cleared; it waits while a reading runs
            <UiButton
              variant={low.length > 0 && cacheBytes !== 0 ? "primary" : "quiet"}
              disabled={clearing || looking || counting || cacheBytes === 0}
              running={clearing}
              onClick={acts.onClearCache}
            >
              {clearing ? "Clearing…" : "Clear cache"}
            </UiButton>
          )
        }
      />
    );
  const vaultFree = model.vaultDrive?.room?.free;
  const moveKey = old !== null && acts.onRemoveOldCopy !== undefined ? "old" : "move";
  const moveRow =
    old !== null && acts.onRemoveOldCopy !== undefined ? (
      <ActRow
        row="old"
        glyph="duplicate"
        title="Remove your vault’s old copy"
        line={
          <>
            <b>
              Frees {formatBytes(old.bytes)} on {old.drive ?? profileDrive}.
            </b>{" "}
            Your vault moved to {vaultDrive}; nothing uses this copy.
          </>
        }
        act={<UiButton onClick={acts.onRemoveOldCopy}>Remove…</UiButton>}
      />
    ) : acts.onMove === undefined ? null : !model.bound ? (
      // a profile with no vault: today's act, which places one and frees nothing
      <ActRow
        row="move"
        glyph="arrow"
        title="Choose a vault location"
        line="Review the required space and confirm before copying. Your original files stay in place."
        act={<UiButton onClick={acts.onMove}>Choose location…</UiButton>}
      />
    ) : onThisMac ? (
      <ActRow
        row="move"
        glyph="arrow"
        title="Move your vault to another drive"
        line={
          <>
            {/* a move keeps the old copy, so it frees nothing until removing that copy is offered */}
            {acts.onRemoveOldCopy !== undefined && vaultBytes !== null && (
              <>
                <b>Frees {formatBytes(vaultBytes)} on this Mac.</b>{" "}
              </>
            )}
            {vaultBytes !== null &&
            vaultBytes >= Math.max(figureBytes(parts.prefs.figure) ?? 0, cacheBytes ?? 0)
              ? "Your vault is the largest part. "
              : ""}
            On an external drive, your data opens while that drive is connected.
          </>
        }
        act={<UiButton onClick={acts.onMove}>Move…</UiButton>}
      />
    ) : (
      <ActRow
        row="move"
        glyph="arrow"
        title="Move your vault"
        line={
          away
            ? STORAGE_WORDS.notConnected(vaultDrive)
            : `Your vault is on ${vaultDrive}${vaultFree === undefined ? "" : `, with ${formatBytes(vaultFree)} free`}. Move it to another drive, or back to this Mac.`
        }
        act={
          <UiButton disabled={away} onClick={acts.onMove}>
            Move…
          </UiButton>
        }
      />
    );
  const exportBytes = model.exportBytes;
  const exportRow =
    acts.onExport === undefined ? null : (
      <ActRow
        row="export"
        glyph="outward"
        title="Export all your data"
        line={
          away
            ? STORAGE_WORDS.notConnected(vaultDrive)
            : `A copy of your vault’s folder, with your setup${exportBytes === null ? "" : `, about ${formatBytes(exportBytes)}`}, to keep or to open on another computer.`
        }
        act={
          <UiButton disabled={away} onClick={acts.onExport}>
            Export…
          </UiButton>
        }
      />
    );
  const backUpRow =
    acts.onBackUp === undefined ? null : (
      <ActRow
        row="backup"
        glyph="lock"
        title="Encrypted backup"
        line={
          away
            ? STORAGE_WORDS.notConnected(vaultDrive)
            : "One file of your vault and your settings, without sign-ins or saved keys. You’ll need its separate recovery key to restore."
        }
        act={
          <UiButton disabled={away} onClick={acts.onBackUp}>
            Back up…
          </UiButton>
        }
      />
    );
  const restoreRow =
    acts.onRestorePrivately === undefined ? null : (
      <ActRow
        row="restore"
        glyph="folder"
        title="Restore a private copy"
        line="Verify a backup and unpack it into a new, offline folder. Your active data stays in place."
        act={<UiButton onClick={acts.onRestorePrivately}>Restore privately…</UiButton>}
      />
    );
  const deleteRow =
    acts.onDelete === undefined ? null : (
      <ActRow
        row="delete"
        glyph="trash"
        danger
        title="Delete all data"
        line={
          total === null
            ? "Everything VibeField keeps for you."
            : `Removes everything above, ${formatBytes(total)}${old !== null ? ", the old copy included" : ""}. VibeField starts again from its welcome.`
        }
        act={
          <UiButton variant="danger" disabled={away} onClick={acts.onDelete}>
            Delete…
          </UiButton>
        }
      />
    );

  return (
    <div className="vf-storage" data-storage-state={model.state}>
      {away && (
        <div className="vf-storage-away" role="status">
          <StatusDot tone="attention" />
          <p>
            <b>{STORAGE_WORDS.awayTitle(vaultDrive)}</b>{" "}
            {STORAGE_WORDS.awayLine(
              parts.vault.figure.kind === "last" ? whenWords(parts.vault.figure.at, now) : null,
            )}
          </p>
        </div>
      )}

      <section className="vf-storage-card vf-storage-whole" aria-label={STORAGE_WORDS.uses}>
        <div className="vf-storage-whole__head">
          <span className="vf-storage-whole__label">{STORAGE_WORDS.uses}</span>
          {looking ? (
            <span className="vf-storage-whole__checked" role="status">
              {STORAGE_WORDS.measuring}
            </span>
          ) : (
            <>
              {model.measuredAt !== null && (
                <span className="vf-storage-whole__checked">
                  {checkedWords(model.measuredAt, now, away ? "This Mac checked" : "Checked")}
                </span>
              )}
              <UiButton onClick={acts.onLookAgain}>{STORAGE_WORDS.lookAgain}</UiButton>
            </>
          )}
        </div>
        <Numeral figure={model.total} />
        {parts.vault.figure.kind === "last" && (
          <p className="vf-storage-whole__line">{STORAGE_WORDS.withLast}</p>
        )}
        {low.map((drive) => (
          <p key={drive.name} className="vf-storage-low" role="status">
            <StatusDot tone="attention" />
            <span>
              <b>{STORAGE_WORDS.lowLine(drive.name, drive.free)}</b> {STORAGE_WORDS.lowBelow}
            </span>
          </p>
        ))}
        {freed.map((drive) => (
          <p key={drive.name} className="vf-storage-low" data-tone="healthy" role="status">
            <FieldGlyph name="check" size={15} />
            <b>{STORAGE_WORDS.freeNow(drive.name, drive.free)}</b>
          </p>
        ))}
        {model.state === "unavailable" && (
          <InlineNotice tone="attention" role="status">
            {STORAGE_WORDS.unavailable}
          </InlineNotice>
        )}
        <StorageBar
          blocks={blocks}
          measuring={counting}
          label={`All of it in one bar: App preferences, Vault and Cache, in the order of the rows below${old !== null ? ", then the vault’s old copy" : ""}.`}
          onPick={pick}
        />
      </section>

      <section className="vf-storage-card vf-storage-parts">
        {partRow("prefs", figureWords(parts.prefs.figure), PART_WORDS.prefs.line, [
          { tone: "prefs", bytes: figureBytes(parts.prefs.figure) ?? 0 },
        ])}
        {partRow("vault", vaultValue, vaultLine, [
          { tone: parts.vault.figure.kind === "last" ? "last" : "vault", bytes: vaultBytes ?? 0 },
          ...(old === null ? [] : [{ tone: "old", bytes: old.bytes }]),
        ])}
        {partRow("cache", figureWords(parts.cache.figure), PART_WORDS.cache.line, [
          { tone: "cache", bytes: cacheBytes ?? 0 },
        ])}
      </section>

      {[clearRow, moveRow, exportRow, backUpRow, restoreRow, deleteRow].some(
        (row) => row !== null,
      ) && (
        <section className="vf-storage-card vf-storage-free">
          {(clearRow !== null || moveRow !== null) && (
            <>
              <div className="vf-storage-free__head">
                <h3>{STORAGE_WORDS.freeUp}</h3>
                <p>{STORAGE_WORDS.safest}</p>
              </div>
              {clearRow}
              {moveRow !== null && (
                <div ref={keep(moveKey)} data-marked={marked === moveKey ? "" : undefined}>
                  {moveRow}
                </div>
              )}
            </>
          )}
          {vaultNotice !== null && (
            <InlineNotice tone={vaultNotice.attention ? "attention" : "neutral"} role="status">
              {vaultNotice.text}
            </InlineNotice>
          )}
          {[exportRow, backUpRow, restoreRow, deleteRow].some((row) => row !== null) && (
            <>
              <div className="vf-storage-free__head" data-sub="">
                <h3>{STORAGE_WORDS.allData}</h3>
                {exportRow !== null && <p>{STORAGE_WORDS.exportFirst}</p>}
              </div>
              {exportRow}
              {backUpRow}
              {restoreRow}
              {deleteRow}
            </>
          )}
        </section>
      )}
    </div>
  );
}
