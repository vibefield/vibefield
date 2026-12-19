import { UiTick } from "@vibefield/design-kit/primitives";
import { AgentIcon } from "@vibefield/puppeteer-view-sdk/react";
import type { ReactElement } from "react";
import { formatBytes } from "../format/bytes";
import { HistoryVenn } from "./HistoryVenn";
import {
  firstReadingSentence,
  type HistoryAgentRow,
  lastUsedWords,
  rowCounts,
  rowsToAsk,
} from "./history-consent";
import { HISTORY_WORDS } from "./history-words";
import type { HistoryCensus } from "./use-history-census";
import "./history-consent.css";

export { lastUsedWords };

// The History pane (track AO, AO-3; DESIGN.md §8 "The Setup Assistant's agent
// chapter" — History). One face for every door that asks whose history is
// read: the Setup Assistant's pane, History's own consent slot, Finish setting
// up's sheet and Settings → History. Each host gives it its chrome; this is the
// question itself — the rows, their switches, and the two sentences under them.
//
// HR-V3 (2026-11-26; HR-D22, DESIGN.md §8 "The Setup Assistant's agent chapter", the tick): a pane that only asks
// chooses with the kit's round tick, never a switch, named "Bring in ‹agent›'s history", and under the rows stand
// three sentences whenever rows are listed, the third "What you run in VibeField is kept in History either way.".
// Settings → History no longer lists these rows (HR-V4: each kind with its own act), so the rows have no switch.

export function HistoryConsentRows({
  rows,
  chosen,
  onToggle,
  now,
  disabled = false,
  counted = false,
}: {
  rows: readonly HistoryAgentRow[];
  /** the kinds whose tick (or switch) is on */
  chosen: ReadonlySet<string>;
  onToggle: (kind: string, on: boolean) => void;
  now: number;
  disabled?: boolean;
  /** after an import (VS): a row says how many are new and how many the vault holds, where the roll call counts */
  counted?: boolean;
}): ReactElement {
  return (
    <ul className="vf-history-consent-rows" aria-label="Past sessions on this Mac">
      {rows.map((row) => {
        const on = chosen.has(row.kind);
        return (
          <li key={row.kind} className="vf-history-consent-row">
            <span className="vf-history-consent-mark" aria-hidden="true">
              {row.agent !== null && <AgentIcon providerId={row.agent} />}
            </span>
            <span className="vf-history-consent-text">
              <span className="vf-history-consent-label">{row.label}</span>
              <span className="vf-history-consent-facts">
                {(counted ? countedFacts(row) : null) ??
                  `${formatBytes(row.bytes)} · last used ${lastUsedWords(row.newestModifiedMs, now)}`}{" "}
                · <span className="vf-ui-mono">{row.root}</span>
              </span>
            </span>
            <UiTick
              shape="round"
              label={HISTORY_WORDS.tick(row.label)}
              checked={on}
              disabled={disabled}
              onChange={(checked) => onToggle(row.kind, checked)}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** A row's counts after an import: "41 new · 312 already in your vault", "12 new", "All 353 already in your vault";
 * null where the roll call does not count them. */
function countedFacts(row: HistoryAgentRow): string | null {
  const counts = rowCounts(row);
  if (counts === null) return null;
  if (counts.added === 0) return HISTORY_WORDS.rowAllIn(counts.here);
  if (counts.held === 0) return HISTORY_WORDS.rowNew(counts.added);
  return `${HISTORY_WORDS.rowNew(counts.added)} · ${HISTORY_WORDS.alreadyIn(counts.held)}`;
}

/** What the ticked rows bring after an import, for the two circles: null where any of them is not counted. */
export function tickedCounts(
  rows: readonly HistoryAgentRow[],
  chosen: ReadonlySet<string>,
): { readonly here: number; readonly held: number } | null {
  let here = 0;
  let held = 0;
  for (const row of rows) {
    if (!chosen.has(row.kind)) continue;
    const counts = rowCounts(row);
    if (counts === null) return null;
    here += counts.here;
    held += counts.held;
  }
  return { here, held };
}

/** The sentences under the rows: how long, where it stays, and (HR-D22) that what you run in VibeField is kept
 * either way. `bytes` null: nothing is ticked, so no first reading's time is said. */
export function HistoryConsentSummary({ bytes }: { bytes: number | null }): ReactElement {
  return (
    <div className="vf-history-consent-summary">
      {bytes !== null && <p>{firstReadingSentence(bytes)}</p>}
      <p>{HISTORY_WORDS.privacy}</p>
      <p>{HISTORY_WORDS.kept}</p>
    </div>
  );
}

/** The pane's body for every census state: what it is doing, why it cannot
 * ask, or the rows with their ticks and the three sentences under them. Controller-free, so the catalog mounts the shipping face.
 * `unavailable`: the words for a census that could not answer, the Setup
 * Assistant's by default; inside History its later is History itself, so the
 * room's card says the first sentence alone (HG-2, DESIGN.md §9). */
export function HistoryConsentBody({
  census,
  chosen,
  onToggle,
  now,
  disabled = false,
  unavailable = HISTORY_WORDS.unavailable,
  imported = false,
}: {
  census: HistoryCensus;
  chosen: ReadonlySet<string>;
  onToggle: (kind: string, on: boolean) => void;
  now: number;
  disabled?: boolean;
  unavailable?: string | undefined;
  /** VS — this setup brought in a vault: the two circles over the rows, which say their counts, and the
   * three sentences stand aside */
  imported?: boolean;
}): ReactElement {
  if (census.kind === "looking") {
    return <p className="vf-history-consent-note">{HISTORY_WORDS.looking}</p>;
  }
  if (census.kind === "unavailable") {
    return <p className="vf-history-consent-note">{unavailable}</p>;
  }
  // HR-D8 — an agent already brought in has nothing to ask
  const rows = rowsToAsk(census.rows);
  if (imported) {
    const counts = tickedCounts(rows, chosen);
    const vault = census.vault;
    return (
      <>
        {vault !== null && vault > 0 && (
          <HistoryVenn
            vault={vault}
            here={counts === null ? 0 : counts.here}
            held={counts === null ? 0 : counts.held}
          />
        )}
        <HistoryConsentRows
          rows={rows}
          chosen={chosen}
          now={now}
          disabled={disabled}
          onToggle={onToggle}
          counted
        />
      </>
    );
  }
  const ticked = rows.filter((row) => chosen.has(row.kind));
  const bytes = ticked.length === 0 ? null : ticked.reduce((sum, row) => sum + row.bytes, 0);
  return (
    <>
      <HistoryConsentRows
        rows={rows}
        chosen={chosen}
        now={now}
        disabled={disabled}
        onToggle={onToggle}
      />
      {rows.length > 0 && <HistoryConsentSummary bytes={bytes} />}
    </>
  );
}
