import { AgentCatalogResult } from "@vibefield/contracts/agent-catalog";
import {
  IndexDiscoveriesResult,
  IndexDiscovery,
  IndexRollCallCounts,
} from "@vibefield/contracts/agent-index";
import type { FielddClient } from "@vibefield/fieldd-client";
import { useCallback, useEffect, useRef, useState } from "react";
import { type HistoryAgentRow, historyAgentRows } from "./history-consent";

// The census behind the History pane (track AO, AO-3): which agents have
// history on this Mac (`index.discoveries` — sizes, never content), labelled by
// the agent catalog. The index answers only once its daemon is up, so a first
// run asks again while it starts, for a bounded while, and then says so in a
// person's words (the record's §4 states: "Looking for past sessions…", then
// "History isn't available right now.").

export type HistoryCensus =
  /** the census has not answered yet */
  | { readonly kind: "looking" }
  /** History could not start in time; the pane says so and moves on */
  | { readonly kind: "unavailable" }
  | {
      readonly kind: "found";
      readonly rows: readonly HistoryAgentRow[];
      /** every kind the record already consents to, listed or not — Bring in
       * history sends the COMPLETE set, so none is revoked by omission */
      readonly consented: readonly string[];
      /** the conversations the store holds (after an import, what came in the vault); null where not counted */
      readonly vault: number | null;
    };

/** `index.discoveries`' answer, its counts read as tolerantly as fieldd reads rosetta's (2026-12-19): each through
 * the contracts' own mirror of the roll call's counts, so a count this build cannot read is that one count `null`
 * ("not counted"), and a total it cannot read is no total. The rows, their sizes and the other counts stand, and
 * History's step is never "not available" for one count. The rest is the contract's to judge. */
const RollCallRead = IndexDiscoveriesResult.extend({
  discoveries: IndexDiscovery.extend(IndexRollCallCounts.shape).array(),
  vault: IndexDiscoveriesResult.shape.vault.catch(undefined),
});

/** One reading of the census: the rows worth asking about and every kind the record consents to. Throws while
 * the index does not answer. */
export async function readHistoryCensus(
  client: FielddClient,
): Promise<Extract<HistoryCensus, { kind: "found" }>> {
  const [catalog, found] = await Promise.all([
    client.request("agent.catalog", {}).then((answer) => AgentCatalogResult.parse(answer)),
    client.request("index.discoveries", {}).then((answer) => RollCallRead.parse(answer)),
  ]);
  // The rows that offer history (a declined row never leaves fieldd), in
  // the catalog's order: `index.enroll` refuses any other kind.
  const labels = new Map(
    catalog.catalog
      .filter((row) => row.offers.history === true)
      .map((row) => [row.id, row.label] as const),
  );
  return {
    kind: "found",
    rows: historyAgentRows(found.discoveries, labels),
    consented: found.discoveries.filter((row) => row.consented).map((row) => row.kind),
    vault: found.vault?.conversations ?? null,
  };
}

const ASK_EVERY_MS = 1_000;
const GIVE_UP_MS = 15_000;

export function useHistoryCensus(client: FielddClient): {
  census: HistoryCensus;
  /** Look again: the census asked afresh (an agent installed since) */
  lookAgain: () => void;
} {
  const [census, setCensus] = useState<HistoryCensus>({ kind: "looking" });
  const stop = useRef<(() => void) | null>(null);
  const start = useCallback((): void => {
    stop.current?.();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    const ask = async (): Promise<void> => {
      try {
        const found = await readHistoryCensus(client);
        if (stopped) return;
        setCensus(found);
      } catch {
        if (stopped) return;
        if (Date.now() - startedAt >= GIVE_UP_MS) {
          setCensus({ kind: "unavailable" });
          return;
        }
        timer = setTimeout(() => void ask(), ASK_EVERY_MS);
      }
    };
    stop.current = () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    };
    setCensus({ kind: "looking" });
    void ask();
  }, [client]);
  useEffect(() => {
    start();
    return () => stop.current?.();
  }, [start]);
  return { census, lookAgain: start };
}
