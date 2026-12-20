import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { peekHost } from "../host";
import { bringInHistory, bringInLater } from "./consent-act";
import { HistoryConsentBody, tickedCounts } from "./HistoryConsentView";
import { type HistoryAgentRow, rowCounts, rowsToAsk } from "./history-consent";
import { HISTORY_WORDS } from "./history-words";
import type { HistoryCensus } from "./use-history-census";

// The History pane's controller (track AO, AO-3; AO-D3, AO-L5): the census's
// rows with their switches — every switch on at first, the pane being the
// consent and nothing read before the button — and its acts. Each host frames
// it: the Setup Assistant's glass, History's consent slot, Finish setting up's
// sheet. `frame` receives the parts and lays them out.
//
// HR-V3 (2026-11-26; HR-D22): the rows choose with ticks, every tick on at first (AO-D3, carried over), and list the
// agents not brought in (HR-D8: what is brought in only grows). With nothing ticked the primary reads "Continue",
// recorded as no: there is no setup without History any more.
//
// VS (2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step", History): after this setup brought in a vault,
// the pane says what came — its title, a voice with the vault's count, the two circles over rows that say their
// counts — and its primary reads "Bring in history" only while a ticked row brings something new, else "Continue",
// which still keeps the ticks.

/** How the pane ended: an answer recorded ("answered" — yes or no — or "later",
 * Not now), or the person moved on before the census could ask anything
 * ("skipped": nothing recorded, History asks again when it can). */
export type HistoryPaneEnd = "answered" | "later" | "skipped";

export interface HistoryPaneParts {
  /** the rows and their switches, or the census's state in words */
  readonly body: ReactNode;
  /** "Bring in history"; "Continue" with nothing ticked (HR-D22), and while
   * there is nothing to choose yet */
  readonly primaryLabel: string;
  readonly primaryBusy: boolean;
  /** the census has rows to choose from */
  readonly choosing: boolean;
  /** the census has not answered yet: on the Setup Assistant's glass, a load (FG-L5) */
  readonly looking: boolean;
  readonly onPrimary: () => void;
  /** Not now — nothing is read, and the step waits under Finish setting up */
  readonly onLater: () => void;
  /** Bring in history failed: the act's sentence (`HISTORY_WORDS.couldnt`), never the daemon's words */
  readonly error: string | null;
  /** after an import, the pane's own title and voice; null when it asks as it does for anyone */
  readonly said: { readonly title: string; readonly voice: string } | null;
}

/** What the pane says after an import: the vault's count, and whether this Mac's own are all among it already. */
export function importedWords(census: Extract<HistoryCensus, { kind: "found" }>): {
  title: string;
  voice: string;
} {
  const rows = rowsToAsk(census.rows);
  const vault = census.vault;
  const voice =
    vault === null
      ? HISTORY_WORDS.importedVoiceUncounted
      : rows.length > 0 && rows.every((row) => rowCounts(row)?.added === 0)
        ? HISTORY_WORDS.importedVoiceHeld(vault)
        : HISTORY_WORDS.importedVoice(vault);
  return { title: HISTORY_WORDS.importedTitle, voice };
}

const NO_ROWS: readonly HistoryAgentRow[] = [];

export function HistoryConsentPane({
  census,
  onDone,
  frame,
  now = Date.now(),
  unavailable,
  imported: broughtIn = false,
}: {
  census: HistoryCensus;
  onDone: (end: HistoryPaneEnd) => void;
  frame: (parts: HistoryPaneParts) => ReactElement;
  now?: number | undefined;
  /** the words for a census that could not answer, where the host's differ
   * from the Setup Assistant's (History's own card: HG-2) */
  unavailable?: string | undefined;
  /** this setup brought in a vault: the pane says what came (on the Setup Assistant's glass alone) */
  imported?: boolean;
}): ReactElement {
  const client = useFielddClient();
  // a vault that came with no history has nothing to say of it: the pane asks as it does for anyone
  const imported = broughtIn && !(census.kind === "found" && census.vault === 0);
  const rows = census.kind === "found" ? rowsToAsk(census.rows) : NO_ROWS;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(rows.map((row) => row.kind)),
  );
  // Every tick starts on (AO-D3) — again whenever the census answers anew
  // (Look again), never on an ordinary render, nor when a census still
  // settling gains its total (2026-12-19): the agents asked about are the key.
  const asked = census.kind === "found" ? rows.map((row) => row.kind).join("\n") : null;
  useEffect(() => {
    if (asked !== null) setChosen(new Set(asked === "" ? [] : asked.split("\n")));
  }, [asked]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choosing = census.kind === "found" && rows.length > 0;
  const counted = imported ? tickedCounts(rows, chosen) : null;
  const primaryLabel =
    !choosing || chosen.size === 0
      ? HISTORY_WORDS.continueOn
      : counted !== null && counted.held >= counted.here
        ? HISTORY_WORDS.continueOn
        : HISTORY_WORDS.bringIn;

  const body: ReactNode = (
    <HistoryConsentBody
      census={census}
      chosen={chosen}
      now={now}
      disabled={busy}
      unavailable={unavailable}
      imported={imported}
      onToggle={(kind, on) =>
        setChosen((previous) => {
          const next = new Set(previous);
          if (on) next.add(kind);
          else next.delete(kind);
          return next;
        })
      }
    />
  );

  return frame({
    body,
    primaryLabel,
    primaryBusy: busy,
    choosing,
    looking: census.kind === "looking",
    error,
    said: imported && census.kind === "found" ? importedWords(census) : null,
    onPrimary: () => {
      if (census.kind !== "found") {
        onDone("skipped");
        return;
      }
      setBusy(true);
      setError(null);
      bringInHistory(client, {
        consented: census.consented,
        listed: rows.map((row) => row.kind),
        chosen,
        asked: rows.flatMap((row) => (row.agent === null ? [] : [row.agent])),
      }).then(
        () => onDone("answered"),
        (cause: unknown) => {
          setBusy(false);
          // DESIGN.md §9 (IS-282-1): the page says the act; what failed is the log's (bounded, as every
          // reader-failure line). Until 2026-11-24 the page said the daemon's own words ("invalid token").
          peekHost()
            ?.logger.child({ component: "history_consent" })
            .warn("renderer.history.enroll_failed", "Bring in history was refused", {
              cause: (cause instanceof Error ? cause.message : String(cause)).slice(0, 512),
            });
          setError(HISTORY_WORDS.couldnt);
        },
      );
    },
    onLater: () => {
      bringInLater(client).catch(() => undefined);
      onDone("later");
    },
  });
}
