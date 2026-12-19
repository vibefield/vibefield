import {
  type AgentsProfileSetsListResult,
  ArtifactListResult,
  DocListResult,
  PluginsListResult,
  StorageDetailResult,
  type StoragePart,
  StorageUsageResult,
} from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CACHE_TILES, type CacheTile, cacheClearWords, clearCache } from "../frame/storage-clear";
import { peekHost } from "../host";
import type { SettingsSubpage } from "./SettingsDialog";
import { StorageHistoryTile, StorageSparksTile, useOlderVersions } from "./StorageVaultTiles";
import { type CacheClear, StoragePageView } from "./storage/StoragePage";
import { StoragePartPageView } from "./storage/StoragePartPage";
import { type DetailNames, NO_NAMES, tileRowsOf } from "./storage/storage-detail";
import { PART_WORDS, STORAGE_WORDS, storageModelOf } from "./storage/storage-model";
import { useVaultWizard, vaultWizardWords } from "./storage/vault-wizard";

type Detail = StorageDetailResult | "unmeasured" | null;

/** Settings → Storage, wired (DESIGN.md §8 "Settings → Storage"): `storage.usage` once on entry and on Look again,
 * never polled; the daemon compares complete readings across restarts. Manage opens a part's own page, which asks
 * `storage.detail` for that part once and the names of what it lists, and again after a clear; the vault's History and
 * Sparks tiles read and clear through their Settings pages' own doors, and Published apps and pages removes the versions
 * old enough through `artifact.version.dropOlder`, app by app. Clear cache clears every part of the cache at once, or one from its tile, through
 * fieldd's door and main's browser door, and reads again after. Move…, Back up… and Restore privately… open the vault's
 * own wizards through main: today's move, encrypted backup and private restore. Export… is drawn when the plain-folder
 * export gives the page its act. */
export function StorageSettings({
  onSubpage,
  profiles = null,
}: {
  /** hands a part's page's head to the dialog: its name, its line and the way back */
  onSubpage: (subpage: SettingsSubpage | null) => void;
  /** the Agent Profiles feed the panel already reads, for the names of an agent's folders */
  profiles?: AgentsProfileSetsListResult | null;
}): ReactElement {
  const client = useFielddClient();
  const [usage, setUsage] = useState<StorageUsageResult | null>(null);
  const [looking, setLooking] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const requested = useRef(0);
  const refresh = useCallback(() => {
    const sequence = ++requested.current;
    setLooking(true);
    void client
      .request("storage.usage", {}, { timeoutMs: 180_000 })
      .then((raw) => StorageUsageResult.parse(raw))
      .catch(() => null)
      .then((result) => {
        if (sequence !== requested.current) return;
        setUsage(result);
        setLooking(false);
        setNow(Date.now());
      });
  }, [client]);
  useEffect(() => {
    refresh();
    return () => {
      requested.current += 1;
    };
  }, [refresh]);
  // "Checked 2 min ago" keeps its word true while the page stays open
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const model = useMemo(() => storageModelOf(usage, looking), [usage, looking]);

  // A part's own page: the dialog's head names it, and Back to Storage returns
  const [part, setPart] = useState<StoragePart | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    if (part === null) {
      onSubpage(null);
      return;
    }
    onSubpage({
      title: PART_WORDS[part].name,
      description: PART_WORDS[part].line,
      backLabel: STORAGE_WORDS.back,
      onBack: () => setPart(null),
    });
  }, [part, onSubpage]);
  useEffect(() => () => onSubpage(null), [onSubpage]);

  const [details, setDetails] = useState<Partial<Record<StoragePart, Detail>>>({});
  const [names, setNames] = useState<DetailNames>(NO_NAMES);
  // a clear on a part's page asks its detail again, as it reads the figures again
  const [round, setRound] = useState(0);
  const remeasure = useCallback(() => {
    refresh();
    setRound((held) => held + 1);
  }, [refresh]);
  useEffect(() => {
    if (part !== "prefs" && part !== "vault") return;
    void round;
    let live = true;
    setDetails((held) => ({ ...held, [part]: null }));
    void client
      .request("storage.detail", { part }, { timeoutMs: 180_000 })
      .then((raw) => StorageDetailResult.parse(raw))
      .catch((): Detail => "unmeasured")
      .then((detail) => {
        if (live) setDetails((held) => ({ ...held, [part]: detail }));
      });
    if (part === "vault") {
      const named = <T,>(ask: Promise<T>, pick: (answer: T) => [string, string][]) =>
        ask.then((answer) => new Map(pick(answer))).catch(() => new Map<string, string>());
      void Promise.all([
        named(
          client.request("artifact.list", {}).then((raw) => ArtifactListResult.parse(raw)),
          (list) => list.artifacts.map((app) => [app.artifactId, app.title]),
        ),
        named(
          client.request("doc.list", {}).then((raw) => DocListResult.parse(raw)),
          (list) => list.docs.map((doc) => [doc.docId, doc.name]),
        ),
        named(
          client.request("plugins.list", {}).then((raw) => PluginsListResult.parse(raw)),
          (list) => list.plugins.map((plugin) => [plugin.id, plugin.title]),
        ),
      ]).then(([apps, boards, plugins]) => {
        if (live) setNames((held) => ({ ...held, apps, boards, plugins }));
      });
    }
    return () => {
      live = false;
    };
  }, [client, part, round]);
  const profileNames = useMemo(
    () => new Map((profiles?.sets ?? []).map((set) => [set.id, set.label] as [string, string])),
    [profiles],
  );

  // Clear cache: one press, nothing asked, and the page measured again after
  const [clear, setClear] = useState<CacheClear | null>(null);
  const clearing = useRef(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const onClearCache = useCallback(
    (tile?: string) => {
      if (clearing.current) return;
      clearing.current = true;
      setClear({ state: "running" });
      const tiles = tile === undefined ? CACHE_TILES : [tile as CacheTile];
      void clearCache(client, peekHost()?.browserCache, tiles).then((outcome) => {
        clearing.current = false;
        if (!mounted.current) return;
        setClear({
          state: "done",
          whole: tile === undefined,
          freed: outcome.freed,
          said: cacheClearWords(outcome),
        });
        refresh();
      });
    },
    [client, refresh],
  );

  const older = useOlderVersions(details.vault ?? null, remeasure);

  const host = peekHost()?.vaultMaintenance;
  const wizard = useVaultWizard(host, refresh);
  const wizardOffered = host !== undefined && wizard.result?.state !== "unavailable";
  const bound = usage?.vault !== undefined;
  const busy = wizard.result?.state === "running";

  if (part !== null)
    return (
      <StoragePartPageView
        part={part}
        model={model}
        picked={picked}
        onPick={setPicked}
        rows={tileRowsOf(part, details[part] ?? null, { ...names, profiles: profileNames })}
        clear={part === "cache" ? clear : null}
        onClearCache={part === "cache" ? onClearCache : undefined}
        older={part === "vault" ? older : null}
        slots={
          part === "vault"
            ? {
                history: (
                  <StorageHistoryTile
                    onOpenSparks={() => setPicked("sparks")}
                    remeasure={remeasure}
                  />
                ),
                sparks: <StorageSparksTile detail={details.vault ?? null} remeasure={remeasure} />,
              }
            : {}
        }
      />
    );
  return (
    <StoragePageView
      model={model}
      now={now}
      looking={looking}
      vaultNotice={vaultWizardWords(wizard.result)}
      clear={clear}
      onClearCache={() => onClearCache()}
      onLookAgain={refresh}
      onManage={(next) => {
        setPicked(null);
        setPart(next);
      }}
      onMove={
        wizardOffered && usage !== null
          ? () => {
              if (!busy) wizard.start(bound ? "move" : "place");
            }
          : undefined
      }
      onBackUp={
        wizardOffered && bound
          ? () => {
              if (!busy) wizard.start("backup");
            }
          : undefined
      }
      onRestorePrivately={
        wizardOffered
          ? () => {
              if (!busy) wizard.start("restore");
            }
          : undefined
      }
    />
  );
}
