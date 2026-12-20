import type { StoragePart } from "@vibefield/contracts";
import { type ReactElement, useEffect, useState } from "react";
import type { SettingsSubpage } from "../panels/SettingsDialog";
import { sparksPageOf } from "../panels/sparks-settings-model";
import { StoragePageView } from "../panels/storage/StoragePage";
import { StoragePartPageView } from "../panels/storage/StoragePartPage";
import { sparkRowsOf, tileRowsOf } from "../panels/storage/storage-detail";
import { PART_WORDS, STORAGE_WORDS, storageModelOf } from "../panels/storage/storage-model";
import { historyTileOf } from "../panels/storage/storage-vault-tiles";
import { HistoryTileView, SparksTileView } from "../panels/storage/VaultTiles";
import {
  FIXTURE_HISTORY_BULKS,
  FIXTURE_HISTORY_LABELS,
  FIXTURE_SPARK_SUMMARIES,
  FIXTURE_SPARKS_HISTORY,
  FIXTURE_SPARKS_HISTORY_NOW,
} from "./account-fixtures";
import {
  STORAGE_DETAIL_FIXTURES,
  STORAGE_DETAIL_NAMES,
  STORAGE_READINGS,
  STORAGE_SETTINGS_FIXTURE,
  STORAGE_SPARK_NAMES,
} from "./storage-settings-fixture";

// SETTINGS → STORAGE, IN THE CATALOG (DESIGN.md §8 "Settings → Storage", 2026-12-19): the SHIPPING views
// (`StoragePageView`, `StoragePartPageView`) over the SHIPPING model (`storageModelOf`, `tileRowsOf`) of fixture
// readings (`storage-settings-fixture.ts`), never a copy of the page's markup or CSS. The Vault's History and Sparks
// tiles are their shipping views over Settings → History's and Settings → Sparks' fixture answers. A catalog clears and
// moves nothing: a tick ticks and a question asks, and every act is a no-op.

export const STORAGE_SETTINGS_STATES = [
  "every day",
  "space low",
  "after a move",
  "drive away",
  "measuring",
  "app preferences",
  "vault",
  "cache",
] as const;
export type StorageSettingsState = (typeof STORAGE_SETTINGS_STATES)[number];

const PART_OF: Partial<Record<StorageSettingsState, StoragePart>> = {
  "app preferences": "prefs",
  vault: "vault",
  cache: "cache",
};
const nothing = () => undefined;

export function StorageSettingsPreview({
  state,
  onSubpage,
}: {
  state: StorageSettingsState;
  onSubpage: (subpage: SettingsSubpage | null) => void;
}): ReactElement {
  const part = PART_OF[state] ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [askingOlder, setAskingOlder] = useState(false);
  const vault = STORAGE_DETAIL_FIXTURES.vault;
  useEffect(() => {
    onSubpage(
      part === null
        ? null
        : {
            title: PART_WORDS[part].name,
            description: PART_WORDS[part].line,
            backLabel: STORAGE_WORDS.back,
            onBack: nothing,
          },
    );
    return () => onSubpage(null);
  }, [part, onSubpage]);
  if (part !== null)
    return (
      <StoragePartPageView
        part={part}
        model={storageModelOf(STORAGE_SETTINGS_FIXTURE, false)}
        picked={picked}
        onPick={setPicked}
        rows={tileRowsOf(
          part,
          part === "cache" ? null : STORAGE_DETAIL_FIXTURES[part],
          STORAGE_DETAIL_NAMES,
        )}
        slots={
          part === "vault"
            ? {
                history: (
                  <HistoryTileView
                    tile={historyTileOf(FIXTURE_HISTORY_BULKS, FIXTURE_HISTORY_LABELS)}
                    ticked={ticked}
                    onTick={(key, on) =>
                      setTicked((held) => {
                        const next = new Set(held);
                        if (on) next.add(key);
                        else next.delete(key);
                        return next;
                      })
                    }
                    clearing={false}
                    refused={null}
                    onClear={() => setTicked(new Set())}
                    onOpenSparks={() => setPicked("sparks")}
                  />
                ),
                sparks: (
                  <SparksTileView
                    rows={sparkRowsOf(vault, STORAGE_SPARK_NAMES)}
                    reading={{
                      kind: "read",
                      page: sparksPageOf(
                        FIXTURE_SPARKS_HISTORY,
                        FIXTURE_SPARK_SUMMARIES,
                        FIXTURE_SPARKS_HISTORY_NOW,
                      ),
                    }}
                    asking={asking}
                    clearing={false}
                    error={null}
                    onAsk={() => setAsking(true)}
                    onConfirm={() => setAsking(false)}
                    onCancel={() => setAsking(false)}
                  />
                ),
              }
            : {}
        }
        onClearCache={part === "cache" ? nothing : undefined}
        older={
          part === "vault"
            ? {
                apps:
                  vault.part === "vault"
                    ? (vault.apps ?? []).filter((app) => app.oldVersions > 0).length
                    : 0,
                ready: true,
                asking: askingOlder,
                running: false,
                refused: null,
                pending: null,
                onAsk: () => setAskingOlder(true),
                onConfirm: () => setAskingOlder(false),
                onCancel: () => setAskingOlder(false),
              }
            : null
        }
      />
    );
  const reading = STORAGE_READINGS[state as keyof typeof STORAGE_READINGS];
  return (
    <StoragePageView
      model={storageModelOf(reading.usage, reading.looking)}
      now={(reading.usage?.measuredAt ?? STORAGE_SETTINGS_FIXTURE.measuredAt) + 2 * 60_000}
      looking={reading.looking}
      onLookAgain={nothing}
      onManage={nothing}
      onClearCache={nothing}
      onMove={nothing}
      onExport={nothing}
      onRemoveOldCopy={nothing}
      onDelete={nothing}
    />
  );
}
