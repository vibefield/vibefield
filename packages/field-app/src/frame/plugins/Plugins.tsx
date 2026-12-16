import {
  type DesktopBrowserSignIns,
  type FrameView,
  type PluginRecord,
  type PluginRegistrySnapshot,
  PluginRuntimeDiagnosticsSnapshot,
  type PluginsCatalog,
} from "@vibefield/contracts";
import { useFielddClient, useFielddStatus, useSubscription } from "@vibefield/fieldd-client/react";
import {
  type KeyboardEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { peekHost } from "../../host";
import { usePluginRegistrySnapshot } from "../../plugin-host/plugin-registry-store";
import { useUnstartedPlugins } from "../../plugin-host/unstarted-plugins";
import { useGodviewFindDoor } from "../find-door";
import { type FrameSurface, foldSurface } from "../frame-surface";
import { CommunityTileView, useCommunitySwitch } from "./CommunityTile";
import { PageActView } from "./InstallCard";
import { PackBand } from "./PackBand";
import type { PackPictures } from "./PackMat";
import { PackPage } from "./PackPage";
import { PluginSettings } from "./PluginSettings";
import { PluginsView } from "./PluginsView";
import { type ActsInput, bandOf, pillOf } from "./packs-band";
import {
  firstPick,
  gridColumns,
  holdOrder,
  inOrder,
  isWalkKey,
  layMats,
  matches,
  type Pack,
  type Pick,
  packsOf,
  samePick,
  thingsOf,
  walk,
} from "./packs-model";
import { dropCarry, keepCarry, type PluginsCarry, takeCarry } from "./plugins-carry";
import {
  type CommunityStatementDoor,
  communityDoor,
  communityFrom,
  communityTile,
  statementDoor,
} from "./plugins-community";
import { claimWindowAsk, primePluginUpdates, takePluginUpdates } from "./plugins-count";
import { hostRows as hostRowsOver } from "./plugins-host-rows";
import { type InstallFlow, installRefusal, pageAct, refusedWhileUpdating } from "./plugins-install";
import { FRAME_LAY_DOORS, type LayDoors, putOneOnDesk } from "./plugins-lay";
import {
  type FailedHere,
  listLine,
  listState,
  type PluginsRead,
  packPowers,
  pluginsLayout,
  powerSwitchOf,
  type Refusal,
  refusalStale,
  runtimeFailures,
  settingsOf,
  switchKey,
  type UnstartedHere,
} from "./plugins-model";
import { type PluginsPort, pluginsPortOver } from "./plugins-port";
import { type RemoveAsk, removable, removeQuestion } from "./plugins-remove";
import { type HostRows, NO_HOST_ROWS, rowDoors } from "./plugins-rows";
import { asksFirst, removedObjects, type UpdateFlow, updateAct } from "./plugins-updates";
import { PACK_WORDS, PLUGINS_AWAY, READING_YOURS } from "./plugins-words";
import { RemoveView } from "./RemoveQuestion";

// THE PLUGINS POPUP'S CONTROLLER (MK-4a; DESIGN.md §8 "Plugins — the frame's second popup"; MK-S1…MK-S7, 2026-12-16, §8 "In
// packs"): the frame's second popup, built the way search is, one of the frame's open surfaces (`plugins`), so opening it
// folds the others and any of them, Settings or a change of view folds it; the field goes inert and recedes under it.
//
// ONE PAGE OF MATS. Each pack (one plugin: what a person installs and removes, whole) is a mat with its objects lying on it
// (`packs-model.ts`), in an order settled as the popup opens and held while it stands, so a mat never moves under the hand.
// One thing is picked at a time — an object on a mat of several, or a whole mat — and the band says what it is and what can
// be done with it (`packs-band.ts`): Put one on the desk (`plugins-lay.ts`), On the pegboard, Details. Typed words dim what
// doesn't match and pick the first that does; ↑ ↓ ← → pick the nearest thing that way while the field holds no words or the
// caret is at its end; ↵ is the act. Details turns the body and the band to the pack's page: its picture, its settings, its
// powers' switches, Made by, Remove this pack….
//
// WHAT STAYS UNDERNEATH. Each opening shows the list fieldd holds at once (`catalog`) and reads it once (`refresh`, MK-D5:
// the person's act — no timer, no retry); its line stands after the last mat, with Check again. Install of a pack whose
// files are here (it came with VibeField, or is being written) is one request, `plugins.enable`, and Remove `plugins.disable`
// (PA-31); a pack from the list downloads first, its install card standing where the act stands on its page (O2-C), the
// community statement before it at a desktop's first community install (MK-O3D), and Remove uninstalls it (MK-4f). An Update
// from a mat's pill downloads, is taken at once when fieldd says it can do no more and removes no object, and otherwise its
// card stands on the pack's page (MK-UC). A switch — a pack's install or removal over enable and disable, a power's, an
// object's on the pegboard (`plugins.pegboard.set`) — moves only when fieldd's next snapshot does; while its request is out
// it takes no press, and a refusal is said in §9's words, never the error's text. A pack that isn't working says so in the
// band in its row's words, and Try again turns it off and on (MK-5b). As an install or an update of a pack with objects is
// sent, a note is kept in the window's session, so a window that comes back fresh opens the popup where it stood
// (`plugins-carry.ts`, `FramePlugins`); folding lets the note go. The catalog mounts this controller over a fixture port
// (`design-system/PluginsPreview.tsx`).

function boxOf(container: HTMLElement | null | undefined): { width: number; height: number } {
  if (container !== null && container !== undefined) {
    return { width: container.clientWidth, height: container.clientHeight };
  }
  return { width: window.innerWidth, height: window.innerHeight };
}

const NO_PICTURES: PackPictures = new Map();
const NO_SNAPSHOT: PluginRegistrySnapshot = { generation: 0, plugins: [], problems: [] };

export interface PluginsProps {
  /** The frame's open surface, from its one owner. */
  surface: FrameSurface | null;
  onSurfaceChange: (next: FrameSurface | null) => void;
  port: PluginsPort;
  /** The plugins this desktop has (`plugins.subscribe`); null: none held yet. */
  snapshot: PluginRegistrySnapshot | null;
  /** Item 476: the plugins that cannot start in this window, by id; none passed: none. */
  unstarted?: UnstartedHere;
  /** MK-5b: the plugins whose runtime fieldd says failed, by id; none passed: none. */
  failed?: FailedHere | undefined;
  /** MK-S2: each pack's pictures, by plugin id; none passed: none, and each mat keeps its ground. */
  pictures?: PackPictures | undefined;
  /** Whether Esc is heard on the window. A catalog plate binds none. */
  bindKeys?: boolean;
  /** Where the scrim and the popup are drawn: the document's body in the product, a catalog plate's box in the catalog. */
  container?: HTMLElement | null;
  /** Whether opening takes the keyboard. A plate drawn open must not. */
  takeFocus?: boolean;
  /** The pack whose first thing is picked as each opening starts (the pegboard's More in Plugins… hands its filter's); null:
   * the first thing that can be put on a desk. */
  initialPack?: string | null;
  /** BD-4: the words each opening starts searching, `""` none (the pegboard's search hands its own). */
  initialQuery?: string;
  /** A pack whose page each opening starts on (a door's: a pane's badge's Browser settings…; a plate's). */
  initialPage?: string | null;
  /** Over Godview the stage holds its keys while the popup stands (QL-D2). */
  holdKeys?: (() => () => void) | undefined;
  /** Every answer the popup takes, in the order it takes them (MK-4b: the Me row's count). A plate passes none. */
  onCatalog?: ((catalog: PluginsCatalog) => void) | undefined;
  /** Whether a page says a power's Mac note (and "this Mac" where a power names the machine). */
  onMac?: boolean;
  /** fieldd isn't answering this window (MK-4c2a): no switch takes a press. A plate passes a fixture's. */
  away?: boolean;
  /** MK-O3D: community plugins on or off, as fieldd's app preferences say; null: not read. */
  community?: boolean | null;
  /** MK-O3D: the community switch's request (`communityDoor`); none: the tile's switch takes no press. */
  onCommunity?: ((on: boolean) => Promise<void>) | undefined;
  /** MK-O3D (MK-O1 B): this desktop's statement mark (`statementDoor`); none: it asks each time. */
  statement?: CommunityStatementDoor | undefined;
  /** MK-O3D: a plate drawn with the community tile's ask standing. */
  initialAsk?: boolean;
  /** O2-C: whether each opening presses its starting page's Install, so a plate shows the download, the card or a failure
   * (a plate's; the product passes none). */
  initialInstall?: boolean;
  /** O2-C: whether that opening then presses the card's Install once it stands (a plate's). */
  initialConfirm?: boolean;
  /** MK-UC: a pack whose pill's Update each opening presses once, so a plate shows the download or the update card. */
  initialUpdate?: string | null;
  /** MK-S1: a plate drawn with its starting page's Remove question standing. */
  initialRemove?: boolean;
  /** BP-S6: what the host serves a settings row, by the power a plugin holds; none: the host serves no row. */
  hostRows?: HostRows | undefined;
  /** MK-S2: the doors Put one on the desk goes through; none: the frame's. */
  lay?: LayDoors | undefined;
  now?: () => number;
}

export function Plugins({
  surface,
  onSurfaceChange,
  port,
  snapshot,
  unstarted,
  failed,
  pictures = NO_PICTURES,
  bindKeys = true,
  container,
  takeFocus = true,
  initialPack = null,
  initialQuery = "",
  initialPage = null,
  holdKeys,
  onCatalog,
  onMac = false,
  away = false,
  community = null,
  onCommunity,
  statement,
  initialAsk = false,
  initialInstall = false,
  initialConfirm = false,
  initialUpdate = null,
  initialRemove = false,
  hostRows,
  lay = FRAME_LAY_DOORS,
  now = Date.now,
}: PluginsProps): ReactElement | null {
  const open = surface === "plugins";
  // BP-S6: a settings row's door, by its server alone: the plugin's own method over the port, or the host's
  const doors = useMemo(() => rowDoors(port, hostRows ?? NO_HOST_ROWS), [port, hostRows]);
  const [query, setQuery] = useState(initialQuery);
  const [read, setRead] = useState<PluginsRead>({ kind: "asking" });
  const [reading, setReading] = useState(false);
  const [box, setBox] = useState(() => boxOf(container));
  const [page, setPage] = useState<string | null>(initialPage);
  const [pick, setPick] = useState<Pick | null>(null);
  // the order settled as the popup opened, held while it stands (§8 "The order")
  const [order, setOrder] = useState<readonly string[]>([]);
  // the switches whose request is out, and those fieldd refused, by key; the set is also kept in a ref, so a second press
  // before React renders still sends nothing
  const underRef = useRef(new Set<string>());
  const [under, setUnder] = useState<ReadonlySet<string>>(() => new Set());
  const [refused, setRefused] = useState<ReadonlyMap<string, Refusal>>(() => new Map());
  // O2-C: the one install under way, kept in a ref too, so an answer that lands late knows whether its install is still the
  // one the window holds
  const flowNow = useRef<InstallFlow | null>(null);
  const [flow, setFlow] = useState<InstallFlow | null>(null);
  const putFlow = useCallback((next: InstallFlow | null) => {
    flowNow.current = next;
    setFlow(next);
  }, []);
  // MK-UC: the one update under way, in a ref too, and the packs whose update didn't happen
  const updateNow = useRef<UpdateFlow | null>(null);
  const [update, setUpdate] = useState<UpdateFlow | null>(null);
  const putUpdate = useCallback((next: UpdateFlow | null) => {
    updateNow.current = next;
    setUpdate(next);
  }, []);
  const [unmade, setUnmade] = useState<ReadonlySet<string>>(() => new Set());
  // MK-S1: Remove this pack…'s question, and the pack whose last removal fieldd refused
  const [removing, setRemoving] = useState<RemoveAsk | null>(null);
  const [removeRefused, setRemoveRefused] = useState<string | null>(null);
  // MK-S2: a lay the desk refused, said on its band
  const [unlaid, setUnlaid] = useState<ActsInput["unlaid"]>(null);
  const snapshotNow = useRef(snapshot);
  useLayoutEffect(() => {
    snapshotNow.current = snapshot;
  }, [snapshot]);
  // Check again's read: a later one, or a new opening, leaves an earlier answer untaken
  const checkTurn = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<Element | null>(null);
  const heard = useRef(onCatalog);
  useLayoutEffect(() => {
    heard.current = onCatalog;
  }, [onCatalog]);
  const openNow = useRef(open);
  useLayoutEffect(() => {
    openNow.current = open;
  }, [open]);
  // the keyboard goes back to the field after a press, while the popup stands
  const toField = useCallback(() => {
    if (takeFocus && openNow.current) inputRef.current?.focus({ preventScroll: true });
  }, [takeFocus]);

  const fold = useCallback(
    () => onSurfaceChange(foldSurface(surface, "plugins")),
    [onSurfaceChange, surface],
  );

  // Each opening starts with its door's words and page, a fresh order and a fresh pick, where the keyboard was read
  // BEFORE this render commits (the field goes inert under it).
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setQuery(initialQuery);
      setPage(initialPage);
      setPick(null);
      setOrder([]);
      setRefused(new Map());
      setUnmade(new Set());
      setUnlaid(null);
      setRead((was) => (was.kind === "away" ? { kind: "asking" } : was));
      setBox(boxOf(container));
      if (takeFocus) {
        const before = document.activeElement;
        returnFocus.current = before !== null && before !== document.body ? before : null;
      }
    }
  }

  // THE READ (MK-D5): one `catalog` for the list held, shown at once, and one `refresh`. A refresh that answers is the newer
  // list, so a late `catalog` never replaces it; neither door answering is said, never a blank.
  const readList = useCallback(
    (current: () => boolean) => {
      let fresh = false;
      let heldAnswered = false;
      let refreshFailed = false;
      setReading(true);
      port.catalog().then(
        (catalog) => {
          heldAnswered = true;
          if (current() && !fresh) {
            setRead({ kind: "answered", catalog });
            heard.current?.(catalog);
          }
        },
        () => {
          heldAnswered = true;
          if (current() && refreshFailed) {
            setRead((was) => (was.kind === "asking" ? { kind: "away" } : was));
          }
        },
      );
      port.refresh().then(
        (catalog) => {
          fresh = true;
          if (!current()) return;
          setRead({ kind: "answered", catalog });
          setReading(false);
          heard.current?.(catalog);
        },
        () => {
          refreshFailed = true;
          if (!current()) return;
          setReading(false);
          if (heldAnswered) setRead((was) => (was.kind === "asking" ? { kind: "away" } : was));
        },
      );
    },
    [port],
  );
  useEffect(() => {
    if (!open) return;
    let current = true;
    checkTurn.current += 1;
    readList(() => current);
    return () => {
      current = false;
    };
  }, [open, readList]);

  const catalog = read.kind === "answered" ? read.catalog : null;
  const list = listState(read, reading);

  // ── the packs, their order and what is picked ─────────────────────────────────────────────────────────────────────────
  const all = useMemo(
    () => packsOf({ snapshot, catalog, community, unstarted, failed }),
    [snapshot, catalog, community, unstarted, failed],
  );
  const held = useMemo(() => holdOrder(order, all), [order, all]);
  useEffect(() => {
    if (!open) return;
    setOrder((was) =>
      was.length === held.length && was.every((id, at) => held[at] === id) ? was : held,
    );
  }, [open, held]);
  const packs = useMemo(() => inOrder(all, held), [all, held]);
  const packOf = useCallback((id: string) => packs.find((pack) => pack.id === id), [packs]);
  // the pick stands while its thing does and holds the typed words; else, while words are typed, the first thing that
  // holds them (§8 "Search": ↵ acts on the first match); else the door's pack, else the first that can be put on a desk
  const picked = useMemo(() => {
    const holds = (thing: Pick): boolean => {
      const pack = packs.find((one) => one.id === thing.pack);
      return (
        pack !== undefined &&
        thingsOf(pack).some((one) => samePick(one, thing)) &&
        matches(pack, thing, query)
      );
    };
    if (pick !== null && holds(pick)) return pick;
    if (query.trim() !== "")
      return (
        packs.flatMap((pack) => thingsOf(pack).filter((thing) => matches(pack, thing, query)))[0] ??
        pick
      );
    return firstPick(packs, initialPack);
  }, [pick, packs, initialPack, query]);
  // the first match the words picked stays picked once they are cleared
  useEffect(() => {
    if (query.trim() !== "" && picked !== null && !samePick(picked, pick)) setPick(picked);
  }, [query, picked, pick]);
  const pickedPack = picked === null ? undefined : packOf(picked.pack);

  // ── the window it fits (MK-E1), and the grid ─────────────────────────────────────────────────────────────────────────
  useLayoutEffect(() => {
    setBox(boxOf(container));
  }, [container]);
  useEffect(() => {
    if (!open) return;
    const onResize = (): void => setBox(boxOf(container));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open, container]);
  const layout = useMemo(() => pluginsLayout(box.width, box.height), [box]);
  const laid = useMemo(() => layMats(packs, gridColumns(layout.width)), [packs, layout.width]);

  // ── switches: one request each, the snapshot their one truth ─────────────────────────────────────────────────────────
  const run = useCallback(
    (
      key: string,
      refusal: Refusal | (() => Refusal),
      ask: () => Promise<void>,
      onRefused?: () => void,
    ) => {
      if (away || underRef.current.has(key)) return;
      underRef.current.add(key);
      setUnder(new Set(underRef.current));
      setRefused((was) => {
        if (!was.has(key)) return was;
        const next = new Map(was);
        next.delete(key);
        return next;
      });
      ask()
        .then(
          () => undefined,
          (error: unknown) => {
            const said = typeof refusal === "function" ? refusal() : refusal;
            setRefused((was) =>
              new Map(was).set(
                key,
                refusedWhileUpdating(error) ? { ...said, updating: true } : said,
              ),
            );
            onRefused?.();
          },
        )
        .finally(() => {
          underRef.current.delete(key);
          setUnder(new Set(underRef.current));
        });
    },
    [away],
  );
  // a refusal goes once fieldd's snapshot shows its switch the way it was being turned
  useEffect(() => {
    if (snapshot === null) return;
    setRefused((was) => {
      const stale = [...was].filter(([, refusal]) => refusalStale(refusal, snapshot));
      if (stale.length === 0) return was;
      const next = new Map(was);
      for (const [key] of stale) next.delete(key);
      return next;
    });
  }, [snapshot]);
  const recordOf = useCallback(
    (id: string): PluginRecord | undefined => snapshot?.plugins.find((plugin) => plugin.id === id),
    [snapshot],
  );
  const onTurnPower = useCallback(
    (id: string, capability: string, on: boolean) => {
      const record = recordOf(id);
      if (record === undefined || powerSwitchOf(record, capability)?.live !== true) return;
      run(switchKey.power(id, capability), { id, capability, turningOn: on }, () =>
        port.grant(id, capability, on),
      );
    },
    [recordOf, run, port],
  );
  // MK-D9: an object on the pegboard, or off it, on every desktop of the account; sent only over a snapshot that says
  // which are off, for an older fieldd keeps no such set
  const onPeg = useCallback(
    (pack: string, object: string, on: boolean) => {
      if (snapshot?.offPegboard === undefined) return;
      run(switchKey.peg(object), { id: pack, capability: null, turningOn: on, object }, () =>
        port.pegboard(object, on),
      );
    },
    [snapshot, run, port],
  );
  // MK-5b: Try again on a pack that isn't working: off and on (`restart`), or on again after fieldd stopped it (`start`),
  // under its one key, so neither takes a press until both are answered. A refusal is said by the request refused.
  const onRetry = useCallback(
    (pack: Pack) => {
      const how = pack.trouble?.retry;
      if (how === null || how === undefined) return;
      let turningOn = how === "start";
      run(
        switchKey.one(pack.id),
        () => ({ id: pack.id, capability: null, turningOn }),
        async () => {
          if (how === "restart") {
            await port.disable(pack.id);
            turningOn = true;
          }
          await port.enable(pack.id);
        },
      );
    },
    [run, port],
  );

  // ── install: one request for a pack whose files are here; a download, the card and its commit for one from the list ──
  const communitySwitch = useCommunitySwitch({
    open,
    on: community,
    away,
    send: onCommunity,
    statement,
    markWanted: community === true || communityTile(list, catalog, community) !== null,
    initialAsk,
  });
  const { markShown, shownHere } = communitySwitch;
  const dropInstall = useCallback(() => {
    const was = flowNow.current;
    if (was === null || was.at.step === "installing") return;
    if (was.at.step === "card" || was.at.step === "statement") {
      void port.discard(was.at.candidate).catch(() => undefined);
    }
    putFlow(null);
  }, [port, putFlow]);
  // a listed pack's download, then (MK-O3D) the community statement at a desktop that hasn't shown it, or the card
  const download = useCallback(
    (id: string) => {
      const updating = updateNow.current?.at.step;
      if (away || flowNow.current?.at.step === "installing") return;
      if (updating === "downloading" || updating === "updating") return;
      dropInstall();
      const started: InstallFlow = { id, at: { step: "downloading" } };
      const first =
        shownHere !== true &&
        catalog?.plugins.find((listed) => listed.id === id)?.listedAs === "community";
      putFlow(started);
      Promise.all([port.prepare(id), port.desktops().catch(() => null)]).then(
        ([prepared, roster]) => {
          if (flowNow.current !== started) {
            void port.discard(prepared.candidate).catch(() => undefined);
            return;
          }
          const { candidate, record } = prepared;
          putFlow({
            id,
            at: first
              ? { step: "statement", candidate, record, roster }
              : { step: "card", candidate, record, roster },
          });
        },
        (error: unknown) => {
          if (flowNow.current !== started) return;
          putFlow({ id, at: { step: "failed", refusal: installRefusal(error) } });
        },
      );
    },
    [away, port, putFlow, dropInstall, shownHere, catalog],
  );
  const install = useCallback(
    (id: string) => {
      const pack = packOf(id);
      if (pack === undefined || pack.installed || !pack.runs) return;
      if (pack.from === "here") {
        run(switchKey.one(id), { id, capability: null, turningOn: true, as: "install" }, () =>
          port.enable(id),
        );
        return;
      }
      // a listed pack's card stands where the act stands on its page
      setPage(id);
      download(id);
    },
    [packOf, run, port, download],
  );
  // the card's Install installs what it showed; the act says Installing… until the snapshot holds it
  const confirmInstall = useCallback(() => {
    const was = flowNow.current;
    if (away || was === null || was.at.step !== "card") return;
    const objects = was.at.record.contributions.objects.length;
    const installing: InstallFlow = { id: was.id, at: { step: "installing", objects } };
    putFlow(installing);
    if (objects > 0) keepCarry({ page: was.id });
    port.commit(was.at.candidate).then(
      () => undefined,
      (error: unknown) => {
        if (flowNow.current !== installing) return;
        putFlow({ id: was.id, at: { step: "failed", refusal: installRefusal(error) } });
        dropCarry();
      },
    );
    toField();
  }, [away, port, putFlow, toField]);
  // MK-O3D: the statement's Continue marks this desktop, and the card stands where it stood
  const goOn = useCallback(() => {
    const was = flowNow.current;
    if (away || was === null || was.at.step !== "statement") return;
    markShown();
    const { candidate, record, roster } = was.at;
    putFlow({ id: was.id, at: { step: "card", candidate, record, roster } });
    toField();
  }, [away, markShown, putFlow, toField]);
  const cancelInstall = useCallback(() => {
    dropInstall();
    toField();
  }, [dropInstall, toField]);
  // an install is done when the plugins this desktop has hold it
  useEffect(() => {
    if (flow?.at.step !== "installing") return;
    if (snapshot?.plugins.some((plugin) => plugin.id === flow.id) === true) putFlow(null);
  }, [snapshot, flow, putFlow]);

  // ── update: from a mat's pill; its card, when it asks, on the pack's page ─────────────────────────────────────────────
  const dropUpdate = useCallback(() => {
    const was = updateNow.current;
    if (was === null || was.at.step === "updating") return;
    if (was.at.step === "card") void port.discard(was.at.candidate).catch(() => undefined);
    putUpdate(null);
  }, [port, putUpdate]);
  const failUpdate = useCallback(
    (id: string) => {
      setUnmade((was) => new Set(was).add(id));
      putUpdate(null);
      dropCarry();
    },
    [putUpdate],
  );
  const takeUpdate = useCallback(
    (from: UpdateFlow, candidate: string, record: PluginRecord) => {
      const taking: UpdateFlow = { ...from, at: { step: "updating", version: record.version } };
      putUpdate(taking);
      const had = snapshotNow.current?.plugins.find((plugin) => plugin.id === from.id);
      const objects =
        (had?.contributions.objects.length ?? 0) + record.contributions.objects.length;
      if (objects > 0) keepCarry({ page: from.where === "page" ? from.id : null });
      port.commit(candidate).then(
        () => undefined,
        () => {
          if (updateNow.current === taking) failUpdate(from.id);
        },
      );
    },
    [port, putUpdate, failUpdate],
  );
  const startUpdate = useCallback(
    (id: string) => {
      const step = updateNow.current?.at.step;
      const installing = flowNow.current?.at.step;
      if (away || step === "downloading" || step === "updating") return;
      if (installing === "downloading" || installing === "installing") return;
      const version = packOf(id)?.update;
      if (version === null || version === undefined) return;
      dropUpdate();
      setUnmade((was) => {
        if (!was.has(id)) return was;
        const next = new Set(was);
        next.delete(id);
        return next;
      });
      const started: UpdateFlow = { id, where: "mat", at: { step: "downloading" } };
      putUpdate(started);
      port.prepareUpdate(id, version).then(
        (prepared) => {
          if (updateNow.current !== started) {
            void port.discard(prepared.candidate).catch(() => undefined);
            return;
          }
          const had = snapshotNow.current?.plugins.find((plugin) => plugin.id === id);
          const removes = had === undefined ? [] : removedObjects(had, prepared.record);
          const asksFor = prepared.update?.asksFor ?? null;
          if (!asksFirst(asksFor, removes)) {
            takeUpdate(started, prepared.candidate, prepared.record);
            return;
          }
          const { candidate, record } = prepared;
          // the card stands on the pack's page, where the act stands
          putUpdate({
            id,
            where: "page",
            at: { step: "card", candidate, record, asksFor, removes },
          });
          setPage(id);
        },
        () => {
          if (updateNow.current === started) failUpdate(id);
        },
      );
    },
    [away, port, packOf, putUpdate, dropUpdate, takeUpdate, failUpdate],
  );
  const confirmUpdate = useCallback(() => {
    const was = updateNow.current;
    if (away || was === null || was.at.step !== "card") return;
    takeUpdate(was, was.at.candidate, was.at.record);
    toField();
  }, [away, takeUpdate, toField]);
  const cancelUpdate = useCallback(() => {
    dropUpdate();
    toField();
  }, [dropUpdate, toField]);
  // an update is done when the plugins this desktop has hold its version; a pack gone ends it with nothing to say
  useEffect(() => {
    const at = update?.at;
    if (update === null || at === undefined || at.step !== "updating" || snapshot === null) return;
    const record = snapshot.plugins.find((plugin) => plugin.id === update.id);
    if (record !== undefined && record.version !== at.version) return;
    putUpdate(null);
  }, [snapshot, update, putUpdate]);

  // an install's download or card, and an update's card, belong to their page: leaving it, or folding the popup, lets them
  // go; folding lets the note go, and so does the window closing the popup
  useEffect(() => {
    const was = flowNow.current;
    if (was !== null && (!open || page !== was.id)) dropInstall();
    const card = updateNow.current;
    if (card !== null && (!open || (card.where === "page" && page !== card.id))) dropUpdate();
  }, [open, page, dropInstall, dropUpdate]);
  useEffect(() => {
    if (!open) dropCarry();
  }, [open]);
  useEffect(
    () => () => {
      dropInstall();
      dropUpdate();
      dropCarry();
    },
    [dropInstall, dropUpdate],
  );

  // ── Remove this pack… ───────────────────────────────────────────────────────────────────────────────────────────────
  const askRemove = useCallback(
    (id: string) => {
      if (away) return;
      setRemoveRefused(null);
      setRemoving({ id, roster: null, sending: false });
      port.desktops().then(
        (roster) => setRemoving((was) => (was?.id === id ? { ...was, roster } : was)),
        () => undefined,
      );
    },
    [away, port],
  );
  const cancelRemove = useCallback(() => {
    setRemoving((was) => (was?.sending === true ? was : null));
    toField();
  }, [toField]);
  const confirmRemove = useCallback(() => {
    if (away || removing === null || removing.sending) return;
    const pack = packOf(removing.id);
    if (pack === undefined) return;
    const { id } = removing;
    setRemoving({ ...removing, sending: true });
    const refusedNow = (): void => {
      setRemoving((was) => (was?.id === id ? null : was));
      setRemoveRefused(id);
      toField();
    };
    if (pack.from === "here") {
      run(
        switchKey.one(id),
        { id, capability: null, turningOn: false, as: "remove" },
        () => port.disable(id),
        refusedNow,
      );
      return;
    }
    port.uninstall(id).then(() => undefined, refusedNow);
  }, [away, removing, packOf, run, port, toField]);
  // the question stands until the pack is no longer installed: then the page goes back to the mats, where its mat stays
  useEffect(() => {
    if (removing === null || snapshot === null) return;
    if (packOf(removing.id)?.installed === true) return;
    const id = removing.id;
    setRemoving(null);
    setPage((was) => (was === id ? null : was));
    toField();
  }, [snapshot, removing, packOf, toField]);
  // the question and a refusal's line belong to their page
  useEffect(() => {
    const here = open ? page : null;
    setRemoving((was) => (was !== null && was.id !== here ? null : was));
    setRemoveRefused((was) => (was !== null && was !== here ? null : was));
  }, [open, page]);

  // ── the act ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const acts = useMemo<ActsInput>(
    () => ({
      flow,
      update,
      unmade,
      under,
      refused,
      state: catalog?.state ?? null,
      community,
      away,
      offPegboard: snapshot?.offPegboard,
      unlaid,
    }),
    [flow, update, unmade, under, refused, catalog, community, away, snapshot, unlaid],
  );
  const layOne = useCallback(
    (thing: Pick) => {
      if (thing.object === null) return;
      setUnlaid(null);
      void putOneOnDesk(thing.object, fold, lay).then((laid) => {
        if (!laid.ok && openNow.current) setUnlaid({ pick: thing, words: laid.words });
      });
    },
    [fold, lay],
  );
  // the band's act, or the page's when no install or update stands there
  const pressBand = useCallback(
    (pack: Pack, thing: Pick): boolean => {
      const act = bandOf(pack, thing, acts).act;
      if (act.kind === "lay") layOne(thing);
      else if (act.kind === "install" && act.live) install(pack.id);
      else if (act.kind === "retry" && act.live) onRetry(pack);
      else return false;
      return true;
    },
    [acts, layOne, install, onRetry],
  );

  // ── the page ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const pagePack = page === null ? undefined : packOf(page);
  // a page whose pack went closes to the mats, once both the snapshot and a list have answered
  useEffect(() => {
    if (open && page !== null && pagePack === undefined && snapshot !== null && catalog !== null)
      setPage(null);
  }, [open, page, pagePack, snapshot, catalog]);
  // what the page acts on: the pick when it is this pack's, else the pack's first thing
  const pageThing =
    pagePack === undefined
      ? null
      : picked !== null && picked.pack === pagePack.id
        ? picked
        : (thingsOf(pagePack)[0] ?? null);
  // an install or an update standing where the page's act stands: its download, its card, its step or its failure
  const flowAct = useMemo(() => {
    if (pagePack === undefined) return null;
    const updating = updateAct(update, pagePack.id, snapshot, onMac, away);
    if (updating !== null) return updating;
    if (pagePack.installed || pagePack.from !== "list") return null;
    return pageAct({
      pack: pagePack,
      entry: catalog?.plugins.find((listed) => listed.id === pagePack.id),
      state: catalog?.state ?? null,
      flow,
      away: away || (update !== null && update.at.step !== "card"),
      community,
      snapshot,
      onMac,
    });
  }, [pagePack, update, snapshot, onMac, away, catalog, flow, community]);
  const pressPage = useCallback((): boolean => {
    if (pagePack === undefined || pageThing === null || removing !== null) return false;
    if (flowAct === null) return pressBand(pagePack, pageThing);
    if (flowAct.kind === "card" && flowAct.live) {
      if (update?.id === pagePack.id) confirmUpdate();
      else confirmInstall();
      return true;
    }
    if ((flowAct.kind === "install" || flowAct.kind === "failed") && flowAct.live) {
      download(pagePack.id);
      return true;
    }
    return false;
  }, [
    pagePack,
    pageThing,
    removing,
    flowAct,
    update,
    confirmUpdate,
    confirmInstall,
    download,
    pressBand,
  ]);

  // ── keys ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const back = useCallback(() => {
    setPage(null);
    toField();
  }, [toField]);
  const { asking: communityAsking, cancel: dropAsk, confirm: takeAsk } = communitySwitch;
  // Esc is the popup's before anything else hears it, nearest first (§8 "Keys"): the words, then a question — the install
  // card or the community statement, the update card, Remove's, the community tile's ask — then a page, then the popup
  useEffect(() => {
    if (!open || !bindKeys) return;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      const step = flowNow.current?.at.step;
      if (query !== "") {
        setQuery("");
        toField();
      } else if (step === "card" || step === "statement") cancelInstall();
      else if (updateNow.current?.at.step === "card") cancelUpdate();
      else if (removing !== null) cancelRemove();
      else if (communityAsking) {
        dropAsk();
        toField();
      } else if (page !== null) back();
      else fold();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    open,
    bindKeys,
    query,
    fold,
    page,
    back,
    communityAsking,
    dropAsk,
    cancelInstall,
    cancelUpdate,
    removing,
    cancelRemove,
    toField,
  ]);
  // QL-D2: over Godview, the stage holds its keys while the popup stands
  const hold = open && bindKeys ? holdKeys : undefined;
  useEffect(() => {
    if (hold === undefined) return;
    return hold();
  }, [hold]);
  // the keyboard: the field on open, and back where it was on a close
  useLayoutEffect(() => {
    if (open && takeFocus) inputRef.current?.focus({ preventScroll: true });
  }, [open, takeFocus]);
  useEffect(() => {
    if (open || !takeFocus) return;
    const was = returnFocus.current;
    returnFocus.current = null;
    if (was instanceof HTMLElement && was.isConnected) was.focus({ preventScroll: true });
  }, [open, takeFocus]);

  // typed words dim what doesn't match, and the pick follows the first that does (`picked`); on a page they go back to
  // the mats
  const onQuery = useCallback((next: string) => {
    setQuery(next);
    setPage(null);
    setUnlaid(null);
  }, []);
  const onPick = useCallback(
    (thing: Pick) => {
      setPick(thing);
      setUnlaid(null);
      toField();
    },
    [toField],
  );
  const onPill = useCallback(
    (id: string, press: "install" | "update") => {
      const pack = packOf(id);
      if (pack === undefined) return;
      setPick(thingsOf(pack)[0] ?? null);
      if (press === "install") install(id);
      else startUpdate(id);
    },
    [packOf, install, startUpdate],
  );
  // the picked thing stays in sight as the keys walk it
  useEffect(() => {
    if (!open || page !== null || picked === null) return;
    const slot = bodyRef.current?.querySelector<HTMLElement>(
      `[data-pack="${CSS.escape(picked.pack)}"]`,
    );
    if (slot !== null && slot !== undefined && typeof slot.scrollIntoView === "function")
      slot.scrollIntoView({ block: "nearest" });
  }, [open, page, picked]);
  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.nativeEvent.isComposing) return;
      const onButton = event.target instanceof HTMLButtonElement;
      if (page !== null) {
        if (event.key !== "Enter" || onButton) return;
        if (pressPage()) event.preventDefault();
        return;
      }
      const key = event.key;
      if (isWalkKey(key)) {
        const input = inputRef.current;
        if (event.target !== input || input === null) return;
        // ↑ ↓ ← → pick while the field holds no words or the caret is at its end
        const atEnd = input.selectionStart === query.length && input.selectionEnd === query.length;
        if (query !== "" && !atEnd) return;
        event.preventDefault();
        setUnlaid(null);
        setPick(walk(packs, laid, picked, key, query));
        return;
      }
      if (key !== "Enter" || onButton) return;
      if (pickedPack === undefined || picked === null) return;
      if (query !== "" && !matches(pickedPack, picked, query)) return;
      if (pressBand(pickedPack, picked)) event.preventDefault();
    },
    [page, pressPage, query, packs, laid, picked, pickedPack, pressBand],
  );

  // ── the list's line: Check again, or Try again where neither door answered ──────────────────────────────────────────
  const checkAgain = useCallback(() => {
    if (reading || away) return;
    checkTurn.current += 1;
    const turn = checkTurn.current;
    if (list.kind === "away") {
      setRead({ kind: "asking" });
      readList(() => openNow.current && checkTurn.current === turn);
      toField();
      return;
    }
    setReading(true);
    port.refresh().then(
      (answer) => {
        if (checkTurn.current !== turn) return;
        setRead({ kind: "answered", catalog: answer });
        setReading(false);
        heard.current?.(answer);
      },
      () => {
        if (checkTurn.current === turn) setReading(false);
      },
    );
  }, [reading, away, list.kind, readList, port, toField]);

  // ── a plate's openings ──────────────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (open && initialInstall && initialPage !== null) install(initialPage);
  }, [open, initialInstall, initialPage, install]);
  useEffect(() => {
    if (open && initialConfirm && flow?.at.step === "card") confirmInstall();
  }, [open, initialConfirm, flow, confirmInstall]);
  const platePressed = useRef(false);
  useEffect(() => {
    if (!open) platePressed.current = false;
    if (!open || initialUpdate === null || platePressed.current) return;
    const version = packOf(initialUpdate)?.update;
    if (version === null || version === undefined) return;
    platePressed.current = true;
    startUpdate(initialUpdate);
  }, [open, initialUpdate, packOf, startUpdate]);
  useEffect(() => {
    if (open && initialRemove && initialPage !== null && snapshot !== null) askRemove(initialPage);
  }, [open, initialRemove, initialPage, snapshot, askRemove]);

  // ── drawn ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  const pills = useMemo(
    () => new Map(packs.map((pack) => [pack.id, pillOf(pack, acts)])),
    [packs, acts],
  );
  const target = container === undefined ? document.body : container;
  if (target === null) return null;
  // where neither door answered, the line says so, with Try again (MK-5b)
  const said =
    list.kind === "away"
      ? { words: PLUGINS_AWAY, attention: false }
      : listLine(read, reading, now(), community === false);
  const tile = communityTile(list, catalog, community);
  const record = pagePack === undefined ? undefined : recordOf(pagePack.id);
  const settings = record === undefined ? null : settingsOf(record);
  // What it can do: a pack read from the list alone has no powers known here (its card says them); one not installed lists
  // its powers with no switch
  const powers =
    pagePack === undefined || record === undefined
      ? null
      : packPowers(record, snapshot ?? NO_SNAPSHOT, onMac).map((power) =>
          pagePack.installed ? power : { ...power, switch: null },
        );
  const powersLive =
    !away &&
    record !== undefined &&
    (powers ?? []).some((power) => powerSwitchOf(record, power.key)?.live === true);
  const removeShown = pagePack !== undefined && removable(pagePack) ? pagePack : undefined;
  const pageView =
    pagePack === undefined || pageThing === null ? null : (
      <PackPage
        pack={pagePack}
        picture={pictures.get(pagePack.id)}
        band={bandOf(pagePack, pageThing, acts)}
        flowAct={
          flowAct === null ? null : (
            <PageActView
              act={flowAct}
              onInstall={() => download(pagePack.id)}
              onConfirm={update?.id === pagePack.id ? confirmUpdate : confirmInstall}
              onCancel={update?.id === pagePack.id ? cancelUpdate : cancelInstall}
              onGoOn={goOn}
              takeFocus={takeFocus}
            />
          )
        }
        powers={powers}
        powersLive={powersLive}
        under={under}
        refused={refused}
        settings={
          settings === null || record === undefined ? null : (
            <PluginSettings
              key={record.id}
              id={record.id}
              settings={settings}
              port={port}
              away={away}
              doors={doors}
            />
          )
        }
        remove={
          removeShown === undefined ? null : (
            <RemoveView
              question={
                removing?.id === removeShown.id
                  ? removeQuestion(removeShown, removing.roster, onMac)
                  : null
              }
              sending={removing?.sending === true}
              refused={removeRefused === removeShown.id}
              live={!away}
              takeFocus={takeFocus}
              onAsk={() => askRemove(removeShown.id)}
              onConfirm={confirmRemove}
              onCancel={cancelRemove}
            />
          )
        }
        onBack={back}
        onAct={() => pressBand(pagePack, pageThing)}
        onPeg={(on) => {
          if (pageThing.object !== null) onPeg(pagePack.id, pageThing.object, on);
        }}
        onTurnPower={(capability, on) => onTurnPower(pagePack.id, capability, on)}
      />
    );
  const searching = query.trim() !== "";
  const shown =
    pickedPack === undefined ||
    picked === null ||
    (searching && !matches(pickedPack, picked, query))
      ? null
      : bandOf(pickedPack, picked, acts);
  const bandView =
    page !== null ? null : (
      <PackBand
        band={shown}
        empty={searching && shown === null ? PACK_WORDS.noMatch(query) : null}
        onAct={() => {
          if (pickedPack !== undefined && picked !== null) pressBand(pickedPack, picked);
        }}
        onPeg={(on) => {
          if (picked !== null && picked.object !== null) onPeg(picked.pack, picked.object, on);
        }}
        onDetails={() => {
          if (picked !== null) setPage(picked.pack);
          toField();
        }}
      />
    );
  return createPortal(
    <PluginsView
      open={open}
      layout={layout}
      query={query}
      packs={snapshot === null ? null : packs}
      waiting={list.kind === "away" || away ? PLUGINS_AWAY : READING_YOURS}
      laid={laid}
      pictures={pictures}
      pick={picked}
      pills={pills}
      community={
        tile === null ? null : (
          <CommunityTileView
            tile={tile}
            control={{
              ...communitySwitch,
              cancel: () => {
                dropAsk();
                toField();
              },
              confirm: () => {
                takeAsk();
                toField();
              },
            }}
            takeFocus={takeFocus}
          />
        )
      }
      listLine={said}
      listAct={
        list.kind === "held"
          ? { kind: "check", live: !reading && !away }
          : list.kind === "away"
            ? { kind: "retry", live: !away }
            : null
      }
      band={bandView}
      page={pageView}
      inputRef={inputRef}
      bodyRef={bodyRef}
      onQuery={onQuery}
      onPick={onPick}
      onPill={onPill}
      onListAct={checkAgain}
      onClose={fold}
      onKeyDown={onKeyDown}
    />,
    target,
  );
}

/** The Me row's count takes every answer the popup takes. */
const takeCount = (catalog: PluginsCatalog): void => takePluginUpdates(catalog.updates);

/** MK-5b: no plugin's runtime read as failed. */
const NO_FAILURES: ReadonlySet<string> = new Set<string>();

/** Two reads of failed runtimes that name the same plugins. */
function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

/** MK-5b: the plugins whose runtime fieldd says failed (`runtimeFailures`), read over the feed Settings → Diagnostics'
 * Plugins section reads (`plugins.runtime.subscribe`) and handed up. The frame mounts it while the popup stands, so folding
 * lets the read go. A read not answered yet, refused, or one this window can't parse reads as none failed; so does a read the
 * client ended (`useSubscription`): only a live read is read. */
function RuntimeRead({ onRead }: { onRead: (failed: ReadonlySet<string>) => void }): null {
  const runtime = useSubscription<unknown>("plugins.runtime.subscribe", {});
  useEffect(() => {
    if (runtime.status !== "live") {
      onRead(NO_FAILURES);
      return;
    }
    const parsed = PluginRuntimeDiagnosticsSnapshot.safeParse(runtime.data);
    onRead(parsed.success ? runtimeFailures(parsed.data) : NO_FAILURES);
  }, [runtime.status, runtime.data, onRead]);
  useEffect(() => () => onRead(NO_FAILURES), [onRead]);
  return null;
}

/** The popup as the frame holds it (ChromeLayer): over this window's fieldd client and the registry snapshot FieldView
 * feeds, holding Godview's keys while it stands there (QL-D2). As the window opens it asks fieldd once for the list it holds,
 * so the Me menu's row says what the last read found (MK-4b; never on a timer, once per window). Its switches take no press
 * while this window's fieldd client isn't ready. MK-O3D: the community switch as this window's app preferences say it, and
 * this desktop's statement mark. Item 476 and MK-5b: the plugins that cannot start in this window, and while the popup stands
 * those whose runtime failed. BP-S6: what the host serves a plugin's settings rows. Its doors hand it the pack whose first
 * thing is picked as it opens (`openPack`: the pegboard's More in Plugins… hands its filter's), the words it opens searching
 * (`openQuery`, BD-4) and the page it opens on (`openPage`: a pane's badge's Browser settings…); a note kept as the window
 * came back fresh opens it once where it stood (MK-E6). MK-S2: and each pack's pictures (`pictures`). */
export function FramePlugins({
  view,
  surface,
  onSurfaceChange,
  openPack = null,
  openQuery = "",
  openPage = null,
  onMac = false,
  browserSignIns,
  pictures,
}: {
  view: FrameView;
  surface: FrameSurface | null;
  onSurfaceChange: (next: FrameSurface | null) => void;
  openPack?: string | null;
  /** BD-4: the words the opening starts searching (the pegboard's search's; none: no words) */
  openQuery?: string;
  /** BP mend 2: the pack whose page the opening starts on (a door's; none: the mats) */
  openPage?: string | null;
  onMac?: boolean;
  /** BP-1c: whether this desktop's browser keeps sign-ins across a restart, as main found it; absent: it said nothing */
  browserSignIns?: DesktopBrowserSignIns | undefined;
  /** MK-S2: each pack's pictures, by plugin id */
  pictures?: PackPictures | undefined;
}): ReactElement | null {
  const fieldd = useFielddClient();
  const port = useMemo(() => pluginsPortOver(fieldd), [fieldd]);
  const hostRows = useMemo(() => hostRowsOver(peekHost() ?? {}, browserSignIns), [browserSignIns]);
  const snapshot = usePluginRegistrySnapshot();
  const unstarted = useUnstartedPlugins();
  const godview = useGodviewFindDoor();
  const away = useFielddStatus() !== "ready";
  const preferences = useSubscription<unknown>("storage.appPreferences.subscribe", {});
  const community = preferences.status === "live" ? communityFrom(preferences.data) : null;
  const onCommunity = useMemo(() => communityDoor(fieldd), [fieldd]);
  const statement = useMemo(() => statementDoor(fieldd), [fieldd]);
  useEffect(() => {
    if (!claimWindowAsk()) return;
    port.catalog().then(
      (catalog) => primePluginUpdates(catalog.updates),
      () => undefined,
    );
  }, [port]);
  // MK-E6: the note an install or an update kept as the window came back fresh, read once as the frame first mounts; the
  // popup opens on it once, and every later opening is a door's
  const [carried, setCarried] = useState<PluginsCarry | null>(() => takeCarry());
  const carriedOpened = useRef(false);
  const [failed, setFailed] = useState<ReadonlySet<string>>(NO_FAILURES);
  const takeFailed = useCallback(
    (next: ReadonlySet<string>) => setFailed((was) => (sameIds(was, next) ? was : next)),
    [],
  );
  useEffect(() => {
    if (carried === null) return;
    if (surface === "plugins") {
      carriedOpened.current = true;
      return;
    }
    if (carriedOpened.current) setCarried(null);
    else onSurfaceChange("plugins");
  }, [carried, surface, onSurfaceChange]);
  return (
    <>
      {surface === "plugins" && <RuntimeRead onRead={takeFailed} />}
      <Plugins
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        port={port}
        snapshot={snapshot}
        unstarted={unstarted}
        failed={failed}
        pictures={pictures}
        initialPack={carried === null ? openPack : null}
        initialQuery={carried === null ? openQuery : ""}
        initialPage={carried === null ? openPage : carried.page}
        holdKeys={view === "godview" ? godview?.holdKeys : undefined}
        onCatalog={takeCount}
        onMac={onMac}
        away={away}
        community={community}
        onCommunity={onCommunity}
        statement={statement}
        hostRows={hostRows}
      />
    </>
  );
}
