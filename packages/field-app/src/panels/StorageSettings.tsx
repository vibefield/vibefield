import {
  type AgentsProfileSetsListResult,
  ArtifactListResult,
  DeleteAllResult,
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
import { DeleteAllDataSheet, type DeleteAllSizes } from "./DeleteAllDataSheet";
import type { SettingsSubpage } from "./SettingsDialog";
import { StorageHistoryTile, StorageSparksTile, useOlderVersions } from "./StorageVaultTiles";
import { type CacheClear, StoragePageView } from "./storage/StoragePage";
import { StoragePartPageView } from "./storage/StoragePartPage";
import { type DetailNames, NO_NAMES, tileRowsOf } from "./storage/storage-detail";
import {
  type Figure,
  PART_WORDS,
  STORAGE_WORDS,
  type StorageModel,
  storageModelOf,
} from "./storage/storage-model";
import { placeWords, useVaultPlace } from "./storage/vault-wizard";
import { useVaultSheetProps } from "./vault-sheets/VaultSheets";

type Detail = StorageDetailResult | "unmeasured" | null;

/** A part's size for Delete all data's sheet: the page's reading of it where it counted it whole, else null, which
 * the sheet says as "Not measured" (2026-12-19). */
const wholeBytes = (figure: Figure): number | null =>
  figure.kind === "measured" && !figure.partial ? figure.bytes : null;

/** What Delete all data's sheet is opened on: the reading the row was pressed on. */
interface DeleteOpening {
  readonly sizes: DeleteAllSizes;
  readonly exportBytes: number | null;
  readonly oldCopy: boolean;
}
const deleteOpeningOf = (model: StorageModel): DeleteOpening => ({
  sizes: {
    prefs: wholeBytes(model.parts.prefs.figure),
    vault: wholeBytes(model.parts.vault.figure),
    cache: wholeBytes(model.parts.cache.figure),
  },
  exportBytes: model.exportBytes,
  oldCopy: model.old !== null,
});

/** Settings → Storage, wired (DESIGN.md §8 "Settings → Storage"): `storage.usage` once on entry and on Look again,
 * never polled; the daemon compares complete readings across restarts. Manage opens a part's own page, which asks
 * `storage.detail` for that part once and the names of what it lists, and again after a clear; the vault's History and
 * Sparks tiles read and clear through their Settings pages' own doors, and Published apps and pages removes the versions
 * old enough through `artifact.version.dropOlder`, app by app. Clear cache clears every part of the cache at once, or
 * one from its tile, through fieldd's door and main's browser door, and reads again after. Move… and Export… open the
 * vault's sheets, and Remove… asks main to remove a moved vault's old copy (`useVaultSheetProps`); a profile with no
 * vault places its first one through main's own wizard (`useVaultPlace`). Delete… opens Delete all data's sheet on
 * main's own door, where that door offers the act, with the sizes this reading measured; its Export first… opens the
 * Export sheet in its place. */
export function StorageSettings({
  onSubpage,
  profiles = null,
  linked = false,
}: {
  /** hands a part's page's head to the dialog: its name, its line and the way back */
  onSubpage: (subpage: SettingsSubpage | null) => void;
  /** the Agent Profiles feed the panel already reads, for the names of an agent's folders */
  profiles?: AgentsProfileSetsListResult | null;
  /** this Mac is linked to the person's devices, as the panel's link feed says: Delete all data's sheet says it stays
   * listed there */
  linked?: boolean;
}): ReactElement {
  const client = useFielddClient();
  const [usage, setUsage] = useState<StorageUsageResult | null>(null);
  const [looking, setLooking] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  // Each reading is numbered when it is asked for; `reading` is the number of the one that stands. A reading asked for
  // while another runs would join that scan, which began before whatever was just cleared: `measureAfter` waits for
  // the reading in flight to end and then asks again (2026-12-19).
  const requested = useRef(0);
  const inFlight = useRef(false);
  const askAgain = useRef(false);
  const [reading, setReading] = useState(0);
  const refresh = useCallback(() => {
    const sequence = ++requested.current;
    inFlight.current = true;
    askAgain.current = false;
    setLooking(true);
    void client
      .request("storage.usage", {}, { timeoutMs: 180_000 })
      .then((raw) => StorageUsageResult.parse(raw))
      .catch(() => null)
      .then((result) => {
        if (sequence !== requested.current) return;
        inFlight.current = false;
        setUsage(result);
        setReading(sequence);
        setNow(Date.now());
        if (askAgain.current) refreshRef.current();
        else setLooking(false);
      });
  }, [client]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  /** A reading begun after now: at once, or once the one in flight ends. Its number is above the one returned. */
  const measureAfter = useCallback((): number => {
    if (inFlight.current) {
      askAgain.current = true;
      return requested.current;
    }
    const before = requested.current;
    refresh();
    return before;
  }, [refresh]);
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
  // Back to Storage returns the focus to the Manage it came from
  const [cameFrom, setCameFrom] = useState<StoragePart | null>(null);
  useEffect(() => {
    if (part === null) {
      onSubpage(null);
      return;
    }
    onSubpage({
      title: PART_WORDS[part].name,
      description: PART_WORDS[part].line,
      backLabel: STORAGE_WORDS.back,
      onBack: () => {
        setCameFrom(part);
        setPart(null);
      },
    });
  }, [part, onSubpage]);
  useEffect(() => () => onSubpage(null), [onSubpage]);

  const [details, setDetails] = useState<Partial<Record<StoragePart, Detail>>>({});
  const [names, setNames] = useState<DetailNames>(NO_NAMES);
  // a clear on a part's page asks its detail again, as it reads the figures again
  const [round, setRound] = useState(0);
  const remeasure = useCallback(() => {
    measureAfter();
    setRound((held) => held + 1);
  }, [measureAfter]);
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

  // Clear cache: one press, nothing asked, and the page measured again after. What it said stands until the first
  // reading taken after it (`after`: readings numbered above it began after the clear); that reading then names the
  // drives that were low when it began and no longer are.
  const [clear, setClear] = useState<CacheClear | null>(null);
  const [mark, setMark] = useState<{
    readonly after: number;
    readonly low: readonly ("profile" | "vault")[];
  } | null>(null);
  const [freedNow, setFreedNow] = useState<{
    readonly reading: number;
    readonly low: readonly ("profile" | "vault")[];
  } | null>(null);
  useEffect(() => {
    if (mark === null || reading <= mark.after) return;
    setClear((held) => (held?.state === "done" ? null : held));
    setFreedNow(mark.low.length === 0 ? null : { reading, low: mark.low });
    setMark(null);
  }, [mark, reading]);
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
      if (clearing.current || inFlight.current) return;
      clearing.current = true;
      setClear({ state: "running" });
      setMark(null);
      const low: ("profile" | "vault")[] = [];
      if (model.profileDrive?.room?.low) low.push("profile");
      if (!model.together && model.vaultDrive?.room?.low) low.push("vault");
      const tiles = tile === undefined ? CACHE_TILES : [tile as CacheTile];
      void clearCache(client, peekHost()?.browserCache, tiles).then((outcome) => {
        clearing.current = false;
        if (!mounted.current) return;
        setClear({
          state: "done",
          whole: tile === undefined,
          freed: outcome.freed,
          said: cacheClearWords(outcome),
          anything: outcome.anything,
          complete: outcome.inUse.length === 0 && outcome.notNow.length === 0,
        });
        setMark({ after: measureAfter(), low });
      });
    },
    [client, measureAfter, model],
  );

  const older = useOlderVersions(details.vault ?? null, remeasure);

  // The vault's acts: a bound vault's move, export and old copy through the sheets, an unbound profile's first
  // placement through main's own wizard. Each is offered only where main's door is.
  const host = peekHost()?.vaultMaintenance;
  const bound = usage?.vault !== undefined;
  const placing = useVaultPlace(bound ? undefined : host, measureAfter);
  const placeOffered = !bound && host !== undefined && placing.result?.state !== "unavailable";
  // what a move copies is the vault's whole folder, its cache areas with it: the one figure the Move row says too
  const sheets = useVaultSheetProps({
    vaultBytes: model.moveBytes,
    exportBytes: model.exportBytes,
    remeasure,
  });
  const onExport = bound ? sheets.onExport : undefined;

  // Delete all data: offered where main's door answers anything but unavailable (a system that can ask its owner)
  const deleteDoor = peekHost()?.deleteAllData;
  const [deleteOffered, setDeleteOffered] = useState(false);
  useEffect(() => {
    if (deleteDoor === undefined) return;
    let live = true;
    void deleteDoor({ action: "status" })
      .then((raw) => DeleteAllResult.parse(raw).state !== "unavailable")
      .catch(() => false)
      .then((offered) => {
        if (live) setDeleteOffered(offered);
      });
    return () => {
      live = false;
    };
  }, [deleteDoor]);
  const [deleting, setDeleting] = useState<DeleteOpening | null>(null);
  const closeDelete = useCallback(() => setDeleting(null), []);

  if (part !== null)
    return (
      <StoragePartPageView
        part={part}
        model={model}
        picked={picked}
        onPick={setPicked}
        rows={tileRowsOf(part, details[part] ?? null, { ...names, profiles: profileNames })}
        clear={part === "cache" ? clear : null}
        looking={looking}
        focusHead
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
  const storage = (
    <StoragePageView
      model={model}
      now={now}
      looking={looking}
      vaultNotice={bound ? null : placeWords(placing.result)}
      clear={clear}
      freedNow={freedNow !== null && freedNow.reading === reading ? freedNow.low : []}
      focusManage={cameFrom}
      onClearCache={() => onClearCache()}
      onLookAgain={refresh}
      onManage={(next) => {
        setPicked(null);
        setPart(next);
      }}
      onMove={
        usage === null
          ? undefined
          : bound
            ? sheets.onMove
            : placeOffered
              ? placing.place
              : undefined
      }
      onExport={onExport}
      onRemoveOldCopy={bound ? sheets.onRemoveOldCopy : undefined}
      oldCopy={sheets.oldCopy}
      onDelete={deleteOffered ? () => setDeleting(deleteOpeningOf(model)) : undefined}
    />
  );
  if (deleting === null || deleteDoor === undefined) return storage;
  return (
    <>
      {storage}
      <DeleteAllDataSheet
        door={deleteDoor}
        sizes={deleting.sizes}
        exportBytes={deleting.exportBytes}
        oldCopy={deleting.oldCopy}
        linked={linked}
        onClose={closeDelete}
        {...(onExport === undefined
          ? {}
          : {
              onExport: () => {
                setDeleting(null);
                onExport();
              },
            })}
      />
    </>
  );
}
