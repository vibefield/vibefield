import type { StorageDetailResult } from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import { requestHistoryRoomRefresh } from "../history/room-refresh";
import { useHistoryBulks } from "./HistorySettings";
import { clearRefusalWords, HISTORY_SETTINGS_WORDS, stillClearing } from "./history-settings-model";
import { useSparksHistory } from "./SparksSettings";
import type { OlderVersions } from "./storage/StoragePartPage";
import { sparkRowsOf } from "./storage/storage-detail";
import { historyTileOf } from "./storage/storage-vault-tiles";
import { HistoryTileView, SparksTileView } from "./storage/VaultTiles";

// THE VAULT'S HISTORY AND SPARKS TILES, WIRED (DESIGN.md §8 "Settings → Storage", the Vault's tiles, 2026-12-19). Each
// reads while it is the picked tile, as its Settings page reads, and clears through that page's own door: History's
// ticked rows one after another through `index.bulks.clear`, each with the proof read when it was ticked; Sparks'
// through `compose.sparks.history.clear` after its question. A clear refused says Settings → History's or Settings →
// Sparks' words; one committed and finishing keeps "Clearing…" until History says it is done. Published apps and
// pages' versions old enough go through `artifact.version.dropOlder`, app by app, after one question. Storage is
// measured again after each.

export function StorageHistoryTile({
  onOpenSparks,
  remeasure,
}: {
  /** picks the Sparks tile */
  onOpenSparks: () => void;
  /** Storage reads its figures again */
  remeasure: () => void;
}): ReactElement {
  const client = useFielddClient();
  const { bulks, labels, looking, askNow, answered, nextAsk } = useHistoryBulks(client);
  const tile = historyTileOf(looking ? "looking" : bulks, labels);
  // each ticked row with the proof History gave when it was ticked: the figures the person read
  const [ticked, setTicked] = useState<ReadonlyMap<string, string | undefined>>(new Map());
  const [clearing, setClearing] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // clears answered `clearing` (committed, finishing on their own): "Clearing…" stands until a read asked after those
  // answers says none of them clears
  const [finishing, setFinishing] = useState<{ bulks: readonly string[]; from: number } | null>(
    null,
  );
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  useEffect(() => {
    if (
      finishing === null ||
      answered < finishing.from ||
      finishing.bulks.some((bulk) => stillClearing(bulks, bulk))
    )
      return;
    setFinishing(null);
    setClearing(false);
    remeasure();
  }, [answered, bulks, finishing, remeasure]);

  const rows = tile.kind === "rows" ? tile.rows : [];
  const clear = async (): Promise<void> => {
    const chosen = rows.filter((row) => row.tick !== null && ticked.has(row.key));
    if (clearing || chosen.length === 0) return;
    setClearing(true);
    setRefused(null);
    // a vault's History gives a proof for every clear: a row ticked without one is reviewed again
    const proofNeeded = bulks?.vaultSpace !== undefined;
    const said: string[] = [];
    const committed: string[] = [];
    for (const row of chosen) {
      const clearToken = ticked.get(row.key);
      if (proofNeeded && !clearToken) {
        said.push(HISTORY_SETTINGS_WORDS.stale);
        continue;
      }
      try {
        await client.request("index.bulks.clear", {
          bulk: row.key,
          ...(clearToken === undefined ? {} : { clearToken }),
        });
      } catch (cause) {
        const words = clearRefusalWords(cause);
        if (words === null) committed.push(row.key);
        else said.push(words);
      }
    }
    if (!mounted.current) return;
    setTicked(new Map());
    setRefused(said.length === 0 ? null : [...new Set(said)].join(" "));
    if (committed.length > 0) setFinishing({ bulks: committed, from: nextAsk() });
    askNow();
    requestHistoryRoomRefresh();
    if (committed.length > 0) return;
    setClearing(false);
    remeasure();
  };

  return (
    <HistoryTileView
      tile={tile}
      ticked={new Set(ticked.keys())}
      onTick={(key, on) => {
        setRefused(null);
        setTicked((held) => {
          const next = new Map(held);
          if (on) next.set(key, rows.find((row) => row.key === key)?.tick?.clearToken);
          else next.delete(key);
          return next;
        });
      }}
      clearing={clearing}
      refused={refused}
      onClear={() => void clear()}
      onOpenSparks={onOpenSparks}
    />
  );
}

export function StorageSparksTile({
  detail,
  remeasure,
}: {
  /** the vault's detail: each spark's own space; null while it is asked */
  detail: StorageDetailResult | "unmeasured" | null;
  /** Storage reads its figures again */
  remeasure: () => void;
}): ReactElement {
  const sparks = useSparksHistory(remeasure);
  const named = useMemo(() => {
    const kept = new Map(
      (sparks.read?.history.sparks ?? []).map((row) => [row.id, row.conversations] as const),
    );
    return new Map(
      (sparks.read?.sparks ?? []).map(
        (spark) =>
          [spark.id, { name: spark.name, conversations: kept.get(spark.id) ?? null }] as const,
      ),
    );
  }, [sparks.read]);
  return (
    <SparksTileView
      rows={sparkRowsOf(detail, named)}
      reading={sparks.reading}
      asking={sparks.asking}
      clearing={sparks.clearing}
      error={sparks.error}
      onAsk={sparks.ask}
      onConfirm={sparks.confirm}
      onCancel={sparks.cancel}
    />
  );
}

const appsWords = (n: number): string => (n === 1 ? "1 app" : `${n.toLocaleString("en-US")} apps`);

/** A removal's answer waits for the collection that frees its files, up to five minutes on a slow drive; the call's
 * bound is twice that. Past it the removal is still running in fieldd, never failed (2026-12-19). */
export const DROP_OLDER_TIMEOUT_MS = 10 * 60_000;

/** The client's own verdict on a call past its bound. */
const timedOut = (cause: unknown): boolean => {
  const error = cause as { kind?: unknown; details?: { state?: unknown } } | null;
  return error?.kind === "UNAVAILABLE" && error.details?.state === "timeout";
};

/** Published apps and pages' versions old enough to remove: how many apps keep one, from the vault's detail
 * (`oldVersions`), and their removal after the question, one `artifact.version.dropOlder` per app, one after another;
 * then Storage is measured again, so the change is read, never guessed before. An app no longer published (NOT_FOUND)
 * has nothing to remove; any other refusal names how many apps kept theirs. */
export function useOlderVersions(
  detail: StorageDetailResult | "unmeasured" | null,
  remeasure: () => void,
): OlderVersions {
  const client = useFielddClient();
  const [asking, setAsking] = useState(false);
  const [running, setRunning] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  // the apps the list names with versions old enough; null: no list stands (being read again, or not measured)
  const list =
    detail !== null && detail !== "unmeasured" && detail.part === "vault" ? detail.apps : null;
  const old = list === null ? null : list.filter((app) => app.oldVersions > 0);
  // the count last read is kept only while the detail is being read again
  const last = useRef(0);
  if (old !== null) last.current = old.length;
  else if (detail !== null) last.current = 0;
  const apps = old?.length ?? last.current;
  const ready = old !== null;
  // the question closes when nothing is left for it to remove
  useEffect(() => {
    if (!running && (!ready || apps === 0)) setAsking(false);
  }, [running, ready, apps]);
  const remove = async (): Promise<void> => {
    if (running) return;
    if (old === null || old.length === 0) {
      setAsking(false);
      return;
    }
    setRunning(true);
    setRefused(null);
    setPending(null);
    let kept = 0;
    let still = 0;
    for (const app of old) {
      try {
        await client.request(
          "artifact.version.dropOlder",
          { artifactId: app.artifactId },
          { timeoutMs: DROP_OLDER_TIMEOUT_MS },
        );
      } catch (cause) {
        if (timedOut(cause)) still += 1;
        else if ((cause as { kind?: unknown } | null)?.kind !== "NOT_FOUND") kept += 1;
      }
    }
    if (!mounted.current) return;
    setRunning(false);
    setAsking(false);
    setRefused(kept === 0 ? null : `Couldn't remove the old versions of ${appsWords(kept)} now.`);
    setPending(
      still === 0
        ? null
        : `Still removing the old versions of ${appsWords(still)}. Look again in a moment.`,
    );
    remeasure();
  };
  return {
    apps,
    ready,
    asking,
    running,
    refused,
    pending,
    onAsk: () => {
      setRefused(null);
      setPending(null);
      setAsking(true);
    },
    onConfirm: () => void remove(),
    onCancel: () => setAsking(false),
  };
}
