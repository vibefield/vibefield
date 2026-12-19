import type { StoragePart } from "@vibefield/contracts";
import { type ReactElement, useEffect, useState } from "react";
import { HistorySettingsView } from "../panels/HistorySettings";
import { historySettingsOf } from "../panels/history-settings-model";
import { historyKeptOf } from "../panels/history-space";
import type { SettingsSubpage } from "../panels/SettingsDialog";
import { StoragePageView } from "../panels/storage/StoragePage";
import { StoragePartPageView } from "../panels/storage/StoragePartPage";
import { tileRowsOf } from "../panels/storage/storage-detail";
import { PART_WORDS, STORAGE_WORDS, storageModelOf } from "../panels/storage/storage-model";
import {
  FIXTURE_HISTORY_BULKS,
  FIXTURE_HISTORY_BULKS_NOW,
  FIXTURE_HISTORY_KEPT_STATUS,
  FIXTURE_HISTORY_LABELS,
} from "./account-fixtures";
import { SparksSettingsPreview } from "./SparksSettingsPreview";
import {
  STORAGE_DETAIL_FIXTURES,
  STORAGE_DETAIL_NAMES,
  STORAGE_READINGS,
  STORAGE_SETTINGS_FIXTURE,
} from "./storage-settings-fixture";

// SETTINGS → STORAGE, IN THE CATALOG (DESIGN.md §8 "Settings → Storage", 2026-12-19): the SHIPPING views
// (`StoragePageView`, `StoragePartPageView`) over the SHIPPING model (`storageModelOf`, `tileRowsOf`) of fixture
// readings (`storage-settings-fixture.ts`), never a copy of the page's markup or CSS. The Vault's History and Sparks
// tiles hold their own pages' plates. A catalog clears and moves nothing: every act is a no-op.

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
                  <HistorySettingsView
                    model={historySettingsOf(
                      FIXTURE_HISTORY_BULKS,
                      FIXTURE_HISTORY_LABELS,
                      FIXTURE_HISTORY_BULKS_NOW,
                    )}
                    kept={historyKeptOf(FIXTURE_HISTORY_KEPT_STATUS)}
                    asking={null}
                    busy={null}
                    refusal={null}
                    onLookAgain={nothing}
                    onBringIn={nothing}
                    onAsk={nothing}
                    onConfirm={nothing}
                    onCancel={nothing}
                    onOpenSparks={() => setPicked("sparks")}
                  />
                ),
                sparks: <SparksSettingsPreview state="kept" />,
              }
            : {}
        }
        onClearCache={part === "cache" ? nothing : undefined}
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
      onBackUp={nothing}
      onRestorePrivately={nothing}
    />
  );
}
