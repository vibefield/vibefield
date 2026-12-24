import type { AgentAccountUsageEntry, AgentProfileSet } from "@vibefield/contracts";
import type {
  MonitorCapabilities,
  MonitorHistory,
  MonitorTheme,
  StageGeometry,
  ViewReport,
} from "@vibefield/puppeteer-view-sdk";
import {
  frameScheduler,
  keepStage,
  MonitorViewHost,
  type ViewSlotCommands,
  viewWantsHistory,
  viewWantsSpend,
} from "@vibefield/puppeteer-view-sdk/host";
import type { MonitorEndedRow } from "@vibefield/puppeteer-view-sdk/model";
import { AgentIcon, ProfileGlyph } from "@vibefield/puppeteer-view-sdk/react";
import {
  ChromeBoundary,
  type HistoryPort,
  MONITOR_STAGE_CLASS,
  MONITOR_VIEWS,
  type MonitorParameters,
  useMonitorPalette,
} from "@vibefield/puppeteer-views";
import {
  memo,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  emitGodviewMonitorMarker,
  type GodviewMonitorRunFacts,
  godviewMarkersEnabled,
} from "../development-console";
import { NO_SESSIONS, peerProfileOf } from "../devices/homes";
import { useHomes } from "../devices/use-homes";
import { useGodviewDeckMaximized } from "../frame/deck-door";
import {
  type GodviewFindDoor,
  type LiveFilters,
  type LiveFindAgent,
  publishGodviewFindDoor,
} from "../frame/find-door";
import { planChoice, planInProfile, planRunSet, runRecedes } from "../usage/plan-sessions";
import { isHidden, onVisibilityChange } from "../visibility";
import { type GodviewFilters, storedGodviewFilters, storeGodviewFilters } from "./filter-state";
import { GodviewHeadView } from "./GodviewHeadView";
import type { GodviewTheme } from "./GodviewTuningPanel";
import { HEAD_RESERVE } from "./head-row";
import { type MonitorAccountFacts, MonitorAccountFactsContext } from "./monitor/account-facts";
import { type ChromeRun, NO_RUNS, useChromeKey } from "./monitor/chrome-facts";
import type { DeviceChoice } from "./monitor/device-filter";
import { useMonitorFeed } from "./monitor/GodviewAgentsProvider";
import { useHeldWhileSame } from "./monitor/held-while-same";
import { setMonitorHoldsKeys } from "./monitor/launcher-keys";
import { liveFiltersOf, NO_COUNTED_ROWS } from "./monitor/live-filters";
import { MonitorMomentRowsContext } from "./monitor/moment-rows";
import { useMonitorHistory } from "./monitor/monitor-history";
import { useMonitorSpend } from "./monitor/monitor-spend";
import { openEndedLane } from "./monitor/open-ended-lane";
import {
  chosenPeerProfile,
  chosenProfile,
  peerProfileTabs,
  sessionsByDesk,
  showsProfileTabs,
} from "./monitor/profile-tabs";
import type { MonitorDoor, MonitorFeedState } from "./monitor/remote-door";
import type { MonitorViewEntry } from "./monitor/types";
import {
  type MonitorAgentsResult,
  type MonitorPaneFacts,
  type MonitorSourceCounts,
  useMonitorAgents,
} from "./monitor/useMonitorAgents";
import { agentOf, projectOf, workRecedes } from "./monitor/work-facets";
import { OsMark } from "./os-marks";
import { ProfilesColumn } from "./profiles-column/ProfilesColumn";
import { useSpawnFuel } from "./profiles-column/useSpawnFuel";
import { WorkColumn } from "./work-column/WorkColumn";
import { AgentMark, ProjectMark } from "./work-column/WorkMarks";

const ACKNOWLEDGEMENT_MS = 2_600;

/**
 * THE LOCAL CLAIM (AR-3), where the mock's label used to stand.
 *
 * GT-D13's law was that invented rows say so on screen. There are no invented
 * rows any more: the local half of the field is fieldd's fold, and the chip
 * counts what the daemon reports — managed agents on this device — or says
 * nothing when there are none (DESIGN.md's sync law: quiet is the honesty when
 * there are no facts, never a vacuous "no agents"). The one sentence that must
 * never be quiet is the degraded one below.
 */
export function localClaim(sources: MonitorSourceCounts): string | null {
  if (sources.localState !== "live" || sources.local === 0) return null;
  return `${sources.local} managed agent${sources.local === 1 ? "" : "s"}`;
}

/** The honest-states law for the local half: a fold that could not be read
 * is UNAVAILABLE with fieldd's reason, never a blank stage that looks idle. */
export function localUnavailableClaim(sources: MonitorSourceCounts): string | null {
  if (sources.localState !== "unavailable") return null;
  return sources.localReason === undefined || sources.localReason === ""
    ? "agents unavailable"
    : `agents unavailable · ${sources.localReason}`;
}

/** The desktops other than this one that are running agents on the stage. */
export function otherDesktops(devices: readonly DeviceChoice[]): readonly DeviceChoice[] {
  return devices.filter((device) => !device.here && device.agents > 0);
}

/** Other desktops' agents, counted where they live (DS-3): the desktop's NAME
 * when there is one (DS §11's witness — "the chip reads a device name"),
 * how many desktops when there are several, and the chip draws their marks
 * before the words. No chip at all when there are none — DESIGN.md's sync
 * law, that quiet is the honesty when there are no facts. */
export function remoteClaim(
  sources: MonitorSourceCounts,
  devices: readonly DeviceChoice[] = [],
): string | null {
  if (sources.remote === 0) return null;
  const agents = `${sources.remote} agent${sources.remote === 1 ? "" : "s"}`;
  const others = otherDesktops(devices);
  const [only] = others;
  if (others.length === 1 && only !== undefined) return `${agents} on ${only.name}`;
  return `${agents} on ${sources.hosts} desktop${sources.hosts === 1 ? "" : "s"}`;
}

/**
 * THE DEGRADED STATE, on the surface GT-D17 made responsible for it (GT-5c).
 *
 * `remoteClaim` above is null whenever there are no rows, which includes the
 * case where there are no rows BECAUSE THE MESH COULD NOT BE ASKED — so a mesh
 * that was on with its gateway down drew exactly what a healthy empty mesh
 * draws, at the one surface a decision declared to BE the door. The
 * honest-states law says a degraded plane surfaces as UNAVAILABLE with its
 * reason, never as a blank, and this is that sentence.
 *
 * It is the ordinary state on a machine whose mesh flag is off, which is why it
 * is worded and styled as a STATE and not a fault: quiet type, the floor's own
 * words, and no color from §2.5's status scale. Nothing is wrong with a machine
 * that is not on a mesh; what would be wrong is not saying so.
 *
 * `no-door` says nothing, deliberately: nobody has been asked yet, and a deck
 * that has not finished coming up is not a mesh that is down.
 *
 * *Correction 2026-09-30 (DS-3):* "the ordinary state on a machine whose mesh
 * flag is off" was the poll's — ghosttea's host ask, refused or thrown. The
 * mesh board is this desktop's own fieldd answering, and a desktop alone
 * answers it with itself: no claim at all. This sentence now speaks only when
 * the board could not be READ — the daemon refused it, or a frame did not
 * parse — and the reason is fieldd's or the reader's own.
 */
export function remoteUnavailableClaim(sources: MonitorSourceCounts): string | null {
  if (sources.remoteState !== "unavailable") return null;
  return sources.remoteReason === undefined || sources.remoteReason === ""
    ? "mesh unavailable"
    : `mesh unavailable · ${sources.remoteReason}`;
}

/**
 * AR-7 — this desktop's runs as the marker names them: every run, whether the
 * stage draws it or not. The pane is the run's own join (`terminal`, a LOCAL
 * row only — a peer's session id names no pane here), the provenance is the
 * row's word with the contract's default (absent reads `app`), and `drawn` is
 * asked of the RUNS the stage actually shows (MV-3b: the model's rows, each
 * joined to its run through the board row it rode in on). The model carries
 * neither the PTY join, nor the provenance, nor the exit a smoke reads here
 * (M19): MV-3d reads them off each run's row of the model board, the chrome's
 * facts beside the model (`local`), where the fold's `full` row used to be.
 */
export function monitorRunFacts(
  runs: readonly ChromeRun[],
  drawnRuns: ReadonlySet<string>,
): GodviewMonitorRunFacts[] {
  return runs.map((run) => {
    const terminal = run.terminal?.hosted === "local" ? run.terminal.runtimeSessionId : undefined;
    return {
      run: run.runtimeRunId,
      provider: run.kind,
      ...(terminal !== undefined && terminal !== "" ? { terminal } : {}),
      spawnedBy: run.local?.spawnedBy ?? "app",
      status: run.status,
      exited: run.local?.exited === true,
      observed: run.local?.mirror !== undefined,
      drawn: drawnRuns.has(run.runtimeRunId),
    };
  });
}

const NO_DRAWN: ReadonlySet<string> = new Set();

/** The chrome layer laid out in the stage's own box (DESIGN.md §8 "Where the chrome stands"): both stand in the
 * Godview root, so the stage's offsets are the layer's, in layout pixels (a cover's scale moves both alike). */
export function mirrorStageBox(stage: HTMLElement, layer: HTMLElement): void {
  const box = {
    top: `${stage.offsetTop}px`,
    left: `${stage.offsetLeft}px`,
    width: `${stage.offsetWidth}px`,
    height: `${stage.offsetHeight}px`,
  };
  for (const [side, value] of Object.entries(box)) {
    if (layer.style.getPropertyValue(side) !== value) layer.style.setProperty(side, value);
  }
}

/** What the marker states of the runs before `drawn` is joined: a key, so the
 * stage renders again for a marker fact and never for a token count. */
function markerRunsKey(runs: readonly ChromeRun[]): string {
  return JSON.stringify(monitorRunFacts(runs, NO_DRAWN));
}

/** What a view has said about itself before it says anything. */
const NO_REPORT: ViewReport = Object.freeze({});

/** The stage before it is measured: no size, no chrome. */
const EMPTY_STAGE: StageGeometry = Object.freeze({
  width: 0,
  height: 0,
  insets: Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 }),
  obstacles: Object.freeze([]),
});

/** What makes Live now's rows the same: every fact the find model reads or
 * the Peek draws — never a token count or an evidence tick (M19). */
function liveRowsKey(rows: readonly LiveFindAgent[]): string {
  return rows
    .map((row) =>
      [
        row.id,
        row.status,
        row.project,
        row.detail,
        row.agent?.provider.id ?? "",
        row.agent?.provider.label ?? "",
        row.agent?.model ?? "",
        row.agent?.branch ?? "",
        row.agent?.account ?? "",
        row.agent?.nativeSessionId ?? "",
        row.agent?.monitor?.statusSince ?? "",
        row.agent?.monitor?.session?.startedAt ?? "",
        row.floorSessionId ?? "",
        row.desk.id,
        row.desk.name,
        row.desk.os,
        // SE-D1: the profile a row of this desktop's says
        row.profileSet ?? "",
      ].join("\u0001"),
    )
    .join("\n");
}

/** With no deck there is no daemon to ask: search's Live now says the
 * transcript search is off, and invents no answer. */
const NO_TRANSCRIPTS: HistoryPort = {
  status: async () => ({
    reachable: false,
    detail: "no deck",
    checkedAt: new Date().toISOString(),
  }),
  facts: async () => [],
  search: async () => ({
    status: { reachable: false, detail: "no deck", checkedAt: new Date().toISOString() },
    answered: false,
    hits: [],
    clipped: false,
  }),
};

/** M195 — the head renders only when one of its own inputs moves. The monitor
 * renders on every model publish (about once a frame while agents work), and
 * every circle of the head has its own handlers: rendered inline it would be
 * rebuilt with each publish, and each view the registry adds would cost one
 * more circle per frame (the bar it replaced, GV-D1, was measured doing so).
 * Its inputs — the registry's views, the view's id, the deck's state and one
 * stable select — keep their identity while what they say is the same, so the
 * memo holds; the theme reaches it as tokens, never as a render. */
const MonitorHead = memo(GodviewHeadView);

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function reducedMotionQuery(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(REDUCED_MOTION)
    : null;
}

function subscribeReducedMotion(onChange: () => void): () => void {
  const query = reducedMotionQuery();
  if (query === null) return () => undefined;
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const readReducedMotion = (): boolean => reducedMotionQuery()?.matches ?? false;

/** MV-W4 — the viewer's reduced-motion preference, live: a change reaches the
 * mounted view without waiting for the stage to render for another reason. */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
}

export interface GodviewMonitorProps {
  view: MonitorViewEntry;
  parameters: MonitorParameters;
  theme?: GodviewTheme;
  /** The deck's verbs (GT-D17, AR-3), or null while there is no deck. The
   * stage passes it to the source and never calls it — a view is still a pure
   * function of its props, and this component is not a view. */
  door?: MonitorDoor | null;
  /** The deck's pane facts, read-only. */
  panes?: MonitorPaneFacts;
  /** Q04 — whether the terminals are up, the value its owner holds (the
   * window's Godview: not `away`). Away, the focused pane is hidden, so its
   * row is not reported shown and a reply there turns unread; its outer light
   * stays. Default true: a stage with no terminals' state (the catalog's). */
  terminalsUp?: boolean;
  /** MV-W4 — the stage's animations switch, the value its owner hands
   * `GodviewStage` (GT-3p: the lab's kill switch; the catalog's still stage;
   * GV-D11: the window's own Godview, off while its terminals are maximized).
   * Off, a ported view's loop holds still, as the stage's CSS loops do under
   * the attribute the stage writes from the same value. */
  animations?: boolean;
  /** A maximized deck covers this view. A covered view can skip even still frames. */
  covered?: boolean;
  /** P2 — whether this stage lends the frame's Peek its Live now
   * (`find-door.ts`): the window's own Godview does; a catalog's stages, of
   * which a page mounts several, do not. */
  publishesFind?: boolean;
  /** The catalog's: a profile chosen from the first render (a stage whose
   * search is not the window's has no other way to be filtered). */
  initialProfile?: string | null;
  onSelectView?: (viewId: string) => void;
  /** LR (2026-10-15) — the stage draws last run's picture (its owner hands the
   * still feed above it, `MonitorFeedOverride`): no motion, no verb reaches the
   * door, the stage takes no pointer or key, and the Peek is not lent — the
   * curtain over it is the window's one question. The head stays live. */
  still?: boolean;
  /** AO-6b — a moment VibeField says once on its claims strip, after the
   * counts: since UM-D23 (2026-11-06) the approval line alone (TS-4b,
   * `ClaimsStripMoment.tsx`), the overlay's controller in the product and the
   * shipping card in the catalog. Its own boundary, solid to the swarm as the
   * strip is, and lent the stage's account facts (`MonitorAccountFacts`: the
   * profile filter's sets, the usage rows) and its rows
   * (`MonitorMomentRowsContext`), so it opens no feed of its own. Withheld
   * while the stage is still: the curtain is the window's one question. */
  moment?: ReactNode;
  /** TS-4 (TS-D7) — this Mac is not connected (its owner reads the link: the
   * overlay's `useOffersConnect`): the desktop filter is offered on This Mac
   * alone and ends on the ghost row. Default false: a catalog's stage. */
  offersConnect?: boolean;
  /** UM-D22 — the profiles column's add: Settings → Agent Profiles on New
   * profile… (`openNewProfile`, AO-6b3's door); absent while Settings is open,
   * where the add draws disabled. */
  openNewProfile?: (() => void) | undefined;
  /** UM-3 (ruling 9) — a popover's Sign in and Agent Profiles…: Settings →
   * Agent Profiles on that profile's page; absent while Settings is open. */
  openProfile?: ((setId: string) => void) | undefined;
  /** UM-D23 — the limit moment (`LimitMoment.tsx`), beside the profiles
   * column's add in its card's place, lent the stage's account facts as the
   * strip's moment is. Withheld while the stage is still. */
  limitMoment?: ReactNode;
}

/** LR — a still stage's verbs: nothing is selected or born on a picture. The
 * shape is the live one's (`openEnded` present), so a view mounted under the
 * picture keeps its controls once the picture lifts. */
const STILL_COMMANDS: ViewSlotCommands = {
  select: () => undefined,
  create: () => Promise.reject(new Error("last run's picture is still")),
  openEnded: () => undefined,
};

export function GodviewMonitor({
  view,
  parameters,
  theme = "light",
  door = null,
  panes,
  terminalsUp = true,
  animations = true,
  covered = false,
  publishesFind = false,
  initialProfile = null,
  onSelectView,
  still = false,
  moment,
  offersConnect = false,
  openNewProfile,
  openProfile,
  limitMoment,
}: GodviewMonitorProps): ReactElement {
  const stageRef = useRef<HTMLElement>(null);
  // The palette reads THIS stage's Godview root, never the document's first:
  // the catalog mounts two roots in two themes, and the order of its
  // specimens must not decide which theme the bodies wear (AR-5b). The ref
  // is filled in layout, before the palette's own effect reads it.
  const godviewRootRef = useRef<Element | null>(null);
  useLayoutEffect(() => {
    godviewRootRef.current = stageRef.current?.closest(".vf-godview") ?? null;
  }, []);
  const palette = useMonitorPalette(godviewRootRef);
  const reducedMotion = usePrefersReducedMotion();
  const pageHidden = useSyncExternalStore(onVisibilityChange, isHidden, () => false);
  const hidden = covered || pageHidden;
  const [markersEnabled] = useState(godviewMarkersEnabled);

  // AR-S5 — THE PROFILE FILTER (the agents-settings record's T3; GV-D3 moved
  // its tabs into search's Live now, P2). The feed is the one Settings reads,
  // held only while this stage is (PF6). A chosen profile keeps its sessions
  // and recedes every other one. Terminal creation is independent of it: a new
  // terminal's profile is the spawn bloom's to choose (SB-3), never the filter's.
  const [profileSets, setProfileSets] = useState<readonly AgentProfileSet[]>([]);
  /** Whether the feed has answered at all: until it has, the spawn menu's
   * desktop is `reading` — an empty list is an answer, and not the same one. */
  const [profileSetsRead, setProfileSetsRead] = useState(false);
  // N4 (a) — the two filters are the run's (`filter-state.ts`): the window's
  // stage opens on what this run left, so a Godview closed and opened again
  // (which unmounts this stage) wears the same filter. A catalog's stage reads
  // only its own `initialProfile`.
  const [opened] = useState<GodviewFilters>(() =>
    publishesFind
      ? storedGodviewFilters()
      : { desk: null, profile: initialProfile, plan: null, project: null, agent: null },
  );
  const [profileTab, setProfileTab] = useState<string | null>(opened.profile);
  // UM-5a (UM-D14; DESIGN.md §8 "Godview's profiles column") — THE PLAN FILTER, for everyone, with one profile too:
  // it is not the lens, which one profile does not have. Kept as chosen, read where it stands (`planChoice` of a key
  // the feed no longer has is none: no token, no filter). It reaches the stage as `runs`, a value-stable string.
  const [planTab, setPlanTab] = useState<string | null>(opened.plan);
  const profilesPort = door?.profiles;
  useEffect(() => {
    setProfileSetsRead(false);
    if (profilesPort === undefined) {
      setProfileSets([]);
      return;
    }
    return profilesPort.subscribe((sets) => {
      setProfileSets(sets);
      setProfileSetsRead(true);
    });
  }, [profilesPort]);
  // DV-5 (track DV, DV-D4 A; DESIGN.md §8 "Godview's profiles column", "By machine") — THE HOMES: every desktop's
  // profiles and meters while the stage stands (PF6), a peer's through this daemon (`device`, DV-2); its sessions are
  // counted below from the window's own rows. With a second desktop the column is a pill per desktop, and a peer's
  // profile is a lens too, named `desktop/profile` (`peerProfileKey`).
  const homes = useHomes(door?.homes ?? null, !hidden, { readings: true, sessions: false });
  const severalHomes = homes.homes.length > 1;
  const showTabs = showsProfileTabs(profileSets) || severalHomes;
  const chosen = useMemo(
    () =>
      peerProfileOf(profileTab) !== null
        ? chosenPeerProfile(homes.homes, profileTab)
        : severalHomes
          ? profileSets.find((set) => set.id === profileTab)
          : chosenProfile(profileSets, profileTab),
    [profileSets, profileTab, homes.homes, severalHomes],
  );
  const chosenId = chosen?.id;
  const plan = useMemo(
    () => (planTab === null ? undefined : planChoice(profileSets, planTab)),
    [profileSets, planTab],
  );
  // A lens clears a plan not in it (the drawing's rule), and choosing a plan clears a lens it is not in (‹for James›):
  // read at the moment of the choice, through a ref, so the door and the column keep one stable verb each.
  const profileSetsRef = useRef(profileSets);
  profileSetsRef.current = profileSets;
  const chooseProfile = useCallback((id: string | null): void => {
    setProfileTab(id);
    // DV-D4 A: a peer's lens clears a desktop filter on another desktop (the two cannot both stand)
    const peer = peerProfileOf(id);
    if (peer !== null)
      setDeviceChoice((desk) => (desk !== null && desk !== peer.device ? null : desk));
    if (id === null) return;
    setPlanTab((key) =>
      key !== null && !planInProfile(profileSetsRef.current, key, id) ? null : key,
    );
  }, []);
  const choosePlan = useCallback((key: string | null): void => {
    setPlanTab(key);
    if (key === null) return;
    setProfileTab((id) =>
      id !== null && !planInProfile(profileSetsRef.current, key, id) ? null : id,
    );
  }, []);

  // DS-3 — THE DEVICE FILTER: one desktop's rows, or every desktop's (the
  // default). A desktop that leaves the board falls back to all. It is chosen
  // in search's Live now since P2 (GV-D3), which offers it only when there is
  // a choice to make — two desktops or more.
  const [deviceChoice, setDeviceChoice] = useState<string | null>(opened.desk);
  // DV-D4 A — the desktop lens, one state with the column's cap and the Peek's desktop token: a desktop chosen clears
  // a peer's lens on another desktop
  const chooseDesk = useCallback((desk: string | null): void => {
    setDeviceChoice(desk);
    if (desk === null) return;
    setProfileTab((id) => {
      const peer = peerProfileOf(id);
      return peer !== null && peer.device !== desk ? null : id;
    });
  }, []);
  // WL-1 (DESIGN.md §8 "Godview's work column") — THE WORK LENS: a project and an
  // agent chosen on the work column or in search's Live now, one at a time in each
  // group, kept as chosen and read where they stand (`standingWork`), as the
  // desktop is. Every row off either recedes, as under a profile.
  const [projectTab, setProjectTab] = useState<string | null>(opened.project);
  const [agentTab, setAgentTab] = useState<string | null>(opened.agent);
  // Kept as chosen, never as standing: a desktop that left, or a profile
  // deleted, falls back where it is read, and a desktop that returns is chosen
  // again — as it was before the choice outlived the stage.
  useEffect(() => {
    if (!publishesFind) return;
    storeGodviewFilters({
      desk: deviceChoice,
      profile: profileTab,
      plan: planTab,
      project: projectTab,
      agent: agentTab,
    });
  }, [publishesFind, deviceChoice, profileTab, planTab, projectTab, agentTab]);
  /** P2 — whether the Peek listens for Live now's rows (the find door's
   * `subscribeRows`): the find join is made only while it does. */
  const [findWanted, setFindWanted] = useState(false);
  const usagePort = door?.usage;
  const [usageState, setUsageState] = useState<MonitorFeedState>({ state: "no-door" });
  const [usageAttempt, setUsageAttempt] = useState(0);
  // A failed profiles column is tried again only for a fact that can fix it: a
  // new port (a new door) or the viewer's Retry. Never the model's rows (keyed
  // on them, a persistent failure remounted on every publish, M176), and never
  // the host update that follows the failure itself (the circle count it
  // observes changes with it). A new key inside the boundary's window waits for
  // its end (the backoff).
  const profilesRetryKey = useMemo(() => ({ usagePort, usageAttempt }), [usagePort, usageAttempt]);
  useEffect(() => {
    setUsageState({ state: usagePort === undefined ? "no-door" : "loading" });
    return usagePort?.subscribeState?.(setUsageState);
  }, [usagePort]);
  // AO-6b3, UM-3 — fieldd's usage rows through the port's ONE subscription,
  // which this reader holds while the stage stands (UM-3a: the port opens it
  // for its first reader): the profiles column, the spawn bloom's buds and the
  // moment speak from them. The viewer's Retry is this reader leaving and coming
  // back, which opens a refused subscription again; the rows it held stay until
  // new ones answer.
  const [usageRows, setUsageRows] = useState<readonly AgentAccountUsageEntry[] | null>(null);
  useEffect(() => {
    setUsageRows(null);
  }, [usagePort]);
  useEffect(() => profilesRetryKey.usagePort?.subscribeRows?.(setUsageRows), [profilesRetryKey]);
  // a port with no rows feed never answers: its circles say the usage cannot be read, never a first read that never
  // ends (the review; meters.ts NoMeterReason). The column and the buds read this one boolean.
  const usageUnavailable =
    usageState.state === "unavailable" || usagePort?.subscribeRows === undefined;
  /** the column's sets: none until the feed has answered, or with no profiles door */
  const columnSets = profilesPort !== undefined && profileSetsRead ? profileSets : null;
  // PU-R — each spawn bloom bud wears its profile's circle (DESIGN.md §8 "Hold, reach, let go")
  const spawnFuel = useSpawnFuel({
    sets: columnSets,
    rows: usageRows,
    usageUnavailable,
    port: usagePort,
  });
  // MV-3b — THE WINDOW on the replica (`useMonitorAgents`): the backend's rows
  // through this window's one door, joined with the deck's panes, the chosen
  // profile and the chosen desktop; list and rain as SDK views on the window's
  // cut of it (MV-4…MV-6); Live now's rows alone adapt its local chrome facts
  // (M19).
  const {
    viewReplica,
    commands,
    capabilities,
    agents,
    shown,
    findAgents,
    runByRow,
    sources,
    acknowledgement,
    clearAcknowledgement,
    devices,
    deviceChosen,
    work,
    workSessions,
    projectChosen,
    agentChosen,
    tabs,
    here,
  } = useMonitorAgents({
    palette,
    door,
    ...(panes ? { panes } : {}),
    terminalsUp,
    profiles: profileSets,
    profilesRead: profileSetsRead,
    hasProfiles: profilesPort !== undefined,
    spawnFuel,
    chosenProfile: chosenId,
    chosenPlanRuns: plan?.runs,
    device: deviceChoice,
    project: projectTab,
    agent: agentTab,
    find: findWanted,
  });
  // DV-D3 A (DESIGN.md §8 "The Bands circle") — this desktop's own profile wears its machine, as the roster names it;
  // until the roster has answered (and in the catalog, which has none) it wears its glyph
  const hereMachine = devices.find((device) => device.here)?.os;
  // DV-5 — the Peek's offer of each peer's profiles, and each desktop's sessions for the column's caps, value-stable so
  // a model publish that moves no count moves nothing (M195's rule for the stage's chrome)
  const peerTabs = useMemo(() => peerProfileTabs(homes.homes, agents), [homes.homes, agents]);
  const deskCountsNow = sessionsByDesk(agents, here);
  const deskCounts = useHeldWhileSame(
    deskCountsNow,
    [...deskCountsNow]
      .map(([desk, count]) => `${desk}:${count.working}:${count.waiting}:${count.idle}`)
      .join("|"),
  );
  const columnHomes = useMemo(
    () =>
      severalHomes
        ? homes.homes.map((home) => ({
            ...home,
            sessions: deskCounts.get(home.id) ?? NO_SESSIONS,
          }))
        : undefined,
    [severalHomes, homes.homes, deskCounts],
  );
  const chromeRef = useRef<HTMLDivElement>(null);
  const accountFacts = useMemo<MonitorAccountFacts>(
    () => ({ sets: profileSetsRead ? profileSets : null, usage: usageRows }),
    [profileSets, profileSetsRead, usageRows],
  );
  // UM-D23 — the limit moment beside the column's add, lent the facts it speaks from
  const columnMoment = useMemo(
    () =>
      still || limitMoment === undefined || limitMoment === null ? undefined : (
        <MonitorAccountFactsContext.Provider value={accountFacts}>
          <ChromeBoundary name="Moment">{limitMoment}</ChromeBoundary>
        </MonitorAccountFactsContext.Provider>
      ),
    [still, limitMoment, accountFacts],
  );
  const claimsRef = useRef<HTMLDivElement>(null);
  /** WL-1 — the work column's slot at the stage's top right: measured as the profiles column's is. */
  const workRef = useRef<HTMLDivElement>(null);
  // M49 — the claims behind their own boundary, INSIDE the strip: the strip
  // stays measured (its rectangle is the stage's top inset and an obstacle),
  // and the acknowledgement keeps its voice. They try again for the facts they
  // state, never for the stage geometry a failure republishes (M176).
  const claimsRetryKey = useMemo(
    () => ({ sources, devices, usageState }),
    [sources, devices, usageState],
  );
  // MV-5 (W5) — what the mounted view says about itself (`commands.report`):
  // what it paints with, where its simulation runs, and whether it holds the
  // keys. Never read off its DOM; the slot clears it when the view changes.
  const [viewReport, setViewReport] = useState<ViewReport>(NO_REPORT);
  /** Read by the Peek's ⌘F at event time (SB-3): a report lands between renders. */
  const viewHoldsKeysRef = useRef(false);
  const onReport = useCallback((report: ViewReport): void => {
    viewHoldsKeysRef.current = report.keysHeld === true;
    setViewReport(report);
  }, []);
  // TL (docket v9; B-D6 (a); TIMELINE SHAPES v2) — the record's past for the
  // mounted view whose manifest declares `history`, the backend's through this
  // window's door, read only while that view is mounted (PF6: this stage
  // unmounts with Godview). An ended lane does exactly what a live row does
  // under each filter (the MV lead's ruling, 2026-10-10): the chosen desktop
  // (Live now's desktop token, SE-D1) NARROWS — lanes elsewhere leave before
  // the past is lent — and the chosen profile (the profiles column's ring, one
  // state with Live now's profile token, SE-D2) RECEDES, where a run whose
  // profile is unknown recedes; a chosen plan (UM-5a) recedes a lane off it, the
  // same predicate as a live row's (`runRecedes`). WL-1: the work column's lens
  // recedes a lane off its project or its agent (`workRecedes`), as a live row's.
  const wantsHistory = viewWantsHistory(view.view);
  const planRuns = plan?.runs;
  const pastPlanRuns = useMemo(
    () => (planRuns === undefined ? undefined : planRunSet(planRuns)),
    [planRuns],
  );
  const pastReceded = useCallback(
    (lane: MonitorEndedRow): boolean =>
      runRecedes(
        { profile: chosenId, planRuns: pastPlanRuns },
        {
          self: lane.device.self,
          device: lane.device.id,
          profileSet: lane.profileSet,
          provider: lane.provider?.id,
        },
      ) ||
      workRecedes(
        { project: projectChosen ?? undefined, agent: agentChosen ?? undefined },
        { project: projectOf(lane), agent: agentOf({ kind: "agent", provider: lane.provider }) },
      ),
    [chosenId, pastPlanRuns, projectChosen, agentChosen],
  );
  const history = useMonitorHistory({
    port: door?.pastLanes,
    wants: wantsHistory,
    rows: agents,
    here,
    palette,
    receded: pastReceded,
    desk: deviceChosen,
  });
  const spend = useMonitorSpend({
    port: door?.spend,
    wants: viewWantsSpend(view.view),
    span: viewReport.spendSpan,
    runByRow,
    here,
    desk: deviceChosen,
    palette,
  });
  const viewCapabilities = useMemo<MonitorCapabilities>(
    () =>
      history === undefined && spend === undefined
        ? capabilities
        : { ...capabilities, history, spend },
    [capabilities, history, spend],
  );
  // TV-8 (RULED 2026-10-11) — the view host's commands with the host's own
  // fourth: an ended lane opens its session in History. `openEndedLane` is the
  // module's one function (`open-ended-lane.ts`), handed over as itself — never
  // wrapped, never a placeholder — and from the FIRST render, before any past
  // is lent: a view reads the command's PRESENCE as it mounts, and what it
  // opens is read when it is called. Keyed on the window's commands alone,
  // which are one object for the stage's life, so no publish rebuilds this
  // (M195) and the past's coming and going never moves it.
  const viewCommands = useMemo<ViewSlotCommands>(
    () => (still ? STILL_COMMANDS : { ...commands, openEnded: openEndedLane }),
    [commands, still],
  );
  const viewHoldsKeys = viewReport.keysHeld === true;
  /** A profile or a plan chosen with no sessions under it says so over the
   * stage (a plan, the drawing's word, before a profile); with no sessions at
   * all the view's own empty state speaks instead. WL-1: the work column's
   * project and agent follow, joined by " · " ("vibe-field · Codex"). */
  const chosenProject = work.projects.find((entry) => entry.id === projectChosen);
  const chosenAgent = work.agents.find((entry) => entry.id === agentChosen);
  const lensOn =
    chosen !== undefined ||
    plan !== undefined ||
    chosenProject !== undefined ||
    chosenAgent !== undefined;
  const emptyUnder =
    lensOn && agents.length > 0 && shown.length === 0
      ? [plan?.label ?? chosen?.label, chosenProject?.label, chosenAgent?.label]
          .filter((part): part is string => part !== undefined)
          .join(" · ")
      : undefined;

  // MV-D19 — the view host's stage: the chrome measured below, as plain data.
  // Every view reads it (MV-4…MV-6): the list's and the timeline's band and
  // gutter are its insets, the swarm steers around its obstacles. The CSS
  // variables the legacy views read off the stage are gone with them.
  const fullStage =
    "stageAllocation" in view.view.manifest && view.view.manifest.stageAllocation === "full";
  const [measuredStage, setMeasuredStage] = useState({ fullStage, geometry: EMPTY_STAGE });
  // A newly allocated view waits for its own measurement. Reusing a flow
  // view's geometry would spawn full-stage bodies behind the terminal pane.
  const stageGeometry =
    measuredStage.fullStage === fullStage ? measuredStage.geometry : EMPTY_STAGE;
  // MV-W4 — the motion a view may make: none while the viewer asks for reduced
  // motion, and none while the stage's animations switch is off (the lab's
  // kill switch, the catalog's still stage, and the window's own Godview while
  // its terminals are maximized, GV-D11). A view's loop stops on either
  // (the rain draws once per change instead, the swarm holds still and pauses
  // its physics). Both are known at the first render, so a view mounted under
  // a still stage never starts its loop.
  const monitorTheme = useMemo<MonitorTheme>(
    () => ({
      scheme: theme,
      tokens: palette,
      reducedMotion,
      animations: animations && !still,
      hidden,
    }),
    [theme, palette, reducedMotion, animations, still, hidden],
  );

  // Views that lay out in flow clear the chrome with these two insets — the
  // list, the timeline and spend as the stage's `insets.left` and `insets.top` (M58);
  // the swarm instead steers its bodies around the chrome's rectangles, the
  // stage's `obstacles` (MV-D19).
  //
  // The LEFT inset is the usage column's right edge: the column down the
  // stage's left edge is host chrome, and a view learns it as geometry, never
  // by finding the host's DOM. The TOP inset is the same for the strip above —
  // and it is VibeField's to publish because the strip is VibeField's: AR-3's
  // claims are not in the reference host at all, so the package's `list.css`
  // reserved nothing for them and its toolbar laid out at y=11px, under a
  // strip pinned at y=11px. James's 2026-09-13 pass
  // photographed the result: "1 MANAGED AGENT · MESH UNAVAILABLE…" and
  // "1 SESSIONS" printed over each other in the same corner. Two claims that
  // overlap are one unreadable claim, which is the failure GT-D17 names.
  //
  // Measured rather than assumed, and for a reason worth keeping: the strip's
  // height is not a constant. It carries between zero and four chips, the
  // floor's own refusal sentence can run long enough to wrap, and a viewer's
  // text scale moves all of it. A hardcoded band would be right on this
  // machine and wrong on the next.
  //
  // GV-D1 — THE HEAD'S RESERVE. The stage runs under the head to the window's
  // top, so the top inset is never less than the reserve (56: the head's foot
  // at 48, plus 8 — DESIGN.md §8 "Godview's head — Stories"): a silent strip
  // publishes the reserve where it published 0, and a strip with something to
  // say stands below the reserve (godview.css), so its bottom is past it. The
  // flow views read the top inset; the swarm reads the head's `obstacles`
  // (the SDK: insets are advisory, obstacles are the chrome's rectangles), so
  // the reserve is its first obstacle — the band across the stage's top that
  // holds the head's row, the window's lights and the search button — and its
  // bodies keep below the head as they kept below the bar.
  //
  // WL-1 (DESIGN.md §8 "Godview's work column") — THE WORK COLUMN'S ROOM. The
  // pill at the stage's right is chrome like the profiles column: the swarm
  // steers around its rectangle (an obstacle) and hears its edge as the right
  // inset. The views in flow read no right inset (their stylesheets pad the
  // left and the top alone), so their slot ends at the pill's edge
  // (godview.css) and the stage they are lent is that slot's: its width less
  // the pill's room. While the column draws nothing it measures no height, and
  // the stage is what it was.
  useEffect(() => {
    const stage = stageRef.current;
    const chrome = chromeRef.current;
    const claims = claimsRef.current;
    const work = workRef.current;
    if (!stage || !chrome || !claims || !work || typeof ResizeObserver === "undefined") return;
    const root = stage.closest<HTMLElement>(".vf-godview");
    const wall = fullStage ? root?.querySelector<HTMLElement>(".vf-godview-field-wall") : null;
    // UM-R4 — the limit card stands beside the add, outside the strip's measure; a Retry on the Profiles boundary
    // remounts it, so it is re-found at each publish
    let observedMoment: HTMLElement | null = null;
    const publish = (): void => {
      const stageRect = stage.getBoundingClientRect();
      const chromeRect = chrome.getBoundingClientRect();
      // Layout pixels, even while the cover scales the entire stage.
      const width = stage.clientWidth || Math.round(stageRect.width);
      const height = stage.clientHeight || Math.round(stageRect.height);
      const sx = stageRect.width > 0 ? width / stageRect.width : 1;
      const sy = stageRect.height > 0 ? height / stageRect.height : 1;
      const chromeRight = Math.round((chromeRect.right - stageRect.left) * sx);
      const floor = wall ? (wall.getBoundingClientRect().top - stageRect.top) * sy : height;
      const bottomInset = Math.max(0, Math.min(height, height - floor));
      // A strip with nothing to say takes no room of its own: it publishes the
      // head's reserve, and the view's own band then measures from there.
      // The GAP is not published — the list's own stylesheet adds its band to
      // the inset, and the timeline starts at it (M63) — so no new spacing
      // number is invented here (docs/UI_SYSTEM.md: a visual constant belongs
      // in DESIGN.md and the token sheet, never loose in a component).
      //
      // "Nothing to say" is read off the HEIGHT, not off the child count: the
      // strip always carries its `aria-live` acknowledgement span, empty or
      // not, so counting children would reserve a band for a silent strip.
      const claimsRect = claims.getBoundingClientRect();
      const moment = chrome.querySelector<HTMLElement>(".vf-profiles-moment");
      if (moment !== observedMoment) {
        if (observedMoment) observer.unobserve(observedMoment);
        if (moment) observer.observe(moment);
        observedMoment = moment;
      }
      const momentRect = moment?.getBoundingClientRect();
      const workRect = work.getBoundingClientRect();
      const workOn = workRect.width > 0 && workRect.height > 0;
      const workRoom = workOn ? Math.max(0, Math.round((stageRect.right - workRect.left) * sx)) : 0;
      const bottom =
        claimsRect.height === 0
          ? HEAD_RESERVE
          : Math.max(HEAD_RESERVE, Math.round((claimsRect.bottom - stageRect.top) * sy));
      // the same measurement as the view host's stage (MV-D19): the chrome's
      // right edge as the left inset, the strip's bottom as the top one, both
      // elements as obstacles — unrounded, the rectangles the swarm measured
      // off these two elements itself before it ported, so its bodies steer
      // exactly as they did — after the head's reserve, the stage's own width
      const rect = (box: DOMRect) => ({
        x: (box.left - stageRect.left) * sx,
        y: (box.top - stageRect.top) * sy,
        width: box.width * sx,
        height: box.height * sy,
      });
      const measured: StageGeometry = {
        width: fullStage ? width : Math.max(0, width - workRoom),
        height,
        insets: {
          top: bottom,
          right: fullStage ? workRoom : 0,
          bottom: Math.round(bottomInset),
          left: chromeRight,
        },
        obstacles: [
          { x: 0, y: 0, width, height: HEAD_RESERVE },
          rect(chromeRect),
          ...(claimsRect.height === 0 ? [] : [rect(claimsRect)]),
          ...(momentRect !== undefined && momentRect.height > 0 ? [rect(momentRect)] : []),
          ...(workOn ? [rect(workRect)] : []),
        ],
      };
      // M176 item 1: every tick measures a fresh object; one that measures the
      // same keeps the stage held (the SDK's own rule), so it renders nothing
      setMeasuredStage((current) => {
        const geometry = keepStage(current.geometry, measured);
        return current.fullStage === fullStage && geometry === current.geometry
          ? current
          : { fullStage, geometry };
      });
    };
    const observer = new ResizeObserver(publish);
    observer.observe(chrome);
    observer.observe(claims);
    observer.observe(work);
    // the stage itself too: a window that resizes moves the stage's size
    // without resizing the column or the strip
    observer.observe(stage);
    // A pane moves without resizing the full stage. Its owner changes these
    // attributes for both programmatic travel and each pointer/keyboard move.
    const movement = wall && root ? new MutationObserver(publish) : null;
    if (movement && root) {
      movement.observe(root, {
        attributes: true,
        attributeFilter: ["style", "data-godview-deck"],
      });
    }
    publish();
    return () => {
      observer.disconnect();
      movement?.disconnect();
    };
  }, [fullStage]);

  // SB-3 — while the view holds the keys (the spawn bloom held open, or opened
  // for the keys: its `report`, MV-D8) the monitor holds them (QL-D2's other
  // half): the deck's launchers stand aside. A HOLD's bloom needs no hold: its
  // ⎋ is the swarm field's own, heard with the focus on the field.
  useEffect(() => {
    if (!viewHoldsKeys) return;
    setMonitorHoldsKeys(true);
    return () => setMonitorHoldsKeys(false);
  }, [viewHoldsKeys]);

  useEffect(() => {
    if (acknowledgement === null) return;
    const timer = window.setTimeout(clearAcknowledgement, ACKNOWLEDGEMENT_MS);
    return () => window.clearTimeout(timer);
  }, [acknowledgement, clearAcknowledgement]);

  // The stage binds no key of its own any more. FC-D18 (ruled 2026-10-01)
  // removed the counters' ⌘1–⌘3 (⌘1–⌘4 are the frame's views, One Frame FR-1);
  // P2 moved ⌘F to the frame's Peek (a product chord, `product-chords.ts`), and
  // docket PK4 (a, 2026-10-09) retired ⌥0–⌥9 with the profile tabs they chose:
  // the profiles are chosen in search's Live now (GV-D3), so ⌥ and every digit
  // reach the pane — a fresh pane's launcher keeps its own ⌥n (QL-D2).

  // P2 — WHAT THE PEEK READS (`find-door.ts`): the live runs this stage shows
  // (its desktop and its profile, GV-D3 — they filter the view and search's
  // Live now alike), rosetta's words through the deck's door, the view's own
  // select (what the find sheet's pick did), the two filters, which the Peek's
  // tokens stand for in its field (SE-D1: + Filter's menu and a typed name's
  // offer set one, a token's × or ⌫ clears it), and the stage's two key facts. The rows are computed ONLY while
  // the Peek listens (open on Live now) and handed on only when their content
  // moves (MV's after-MV list: "Find re-renders on every publish"): the door
  // itself is the same object while its filters are, so a closed Peek renders
  // nothing for a model publish.
  const rowListeners = useRef(new Set<() => void>());
  const liveRowsRef = useRef<readonly LiveFindAgent[] | null>(null);
  const shownKey = findWanted ? shown.map((row) => row.id).join("\n") : "";
  const liveRowsNow = useMemo<readonly LiveFindAgent[] | null>(() => {
    if (!findWanted) return null;
    const ids = new Set(shownKey === "" ? [] : shownKey.split("\n"));
    return findAgents.filter((row) => ids.has(row.id));
  }, [findWanted, findAgents, shownKey]);
  const liveRows = useHeldWhileSame(
    liveRowsNow,
    liveRowsNow === null ? "\u0000none" : liveRowsKey(liveRowsNow),
  );
  useEffect(() => {
    liveRowsRef.current = liveRows;
    for (const listener of [...rowListeners.current]) listener();
  }, [liveRows]);
  const readRows = useCallback(() => liveRowsRef.current, []);
  const subscribeRows = useCallback((listener: () => void) => {
    rowListeners.current.add(listener);
    if (rowListeners.current.size === 1) setFindWanted(true);
    return () => {
      rowListeners.current.delete(listener);
      if (rowListeners.current.size === 0) setFindWanted(false);
    };
  }, []);
  // QL-D2: the Peek over the stage holds the keys while it is open, as the
  // find sheet did — its Escape is the Peek's, never a fresh pane's launcher's
  const holdKeys = useCallback(() => {
    setMonitorHoldsKeys(true);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      setMonitorHoldsKeys(false);
    };
  }, []);
  // SB-3: read at event time — a view's report lands between renders
  const readViewHoldsKeys = useCallback(() => viewHoldsKeysRef.current, []);
  // TS-4 (TS-D7) — not connected: the filter is offered on This Mac alone, so
  // its ghost row, Your other devices · Connect…, has somewhere to be; SE-D1 —
  // each choice counts what it holds, every row's (`live-filters.ts`), but only
  // while Live now listens: its menu and its offer are all that read a count,
  // so for a closed Peek a session that starts or ends moves no filter
  const liveFiltersNow = liveFiltersOf({
    devices,
    desk: deviceChosen,
    // DV-5 — each peer's profiles after this desktop's, a lens each (`desktop/profile`)
    tabs: showTabs ? [...tabs, ...peerTabs] : null,
    profile: chosenId ?? null,
    plan:
      plan === undefined
        ? undefined
        : { key: plan.key, label: plan.label, provider: plan.provider },
    connect: offersConnect,
    agents: findWanted ? agents : NO_COUNTED_ROWS,
    here,
    // WL-1 — the work column's groups and its lens, one state with search's tokens (SE-D2)
    work,
    project: projectChosen,
    agent: agentChosen,
  });
  const liveFilters = useHeldWhileSame<LiveFilters>(liveFiltersNow, JSON.stringify(liveFiltersNow));
  const transcripts = door?.transcripts ?? NO_TRANSCRIPTS;
  const findDoor = useMemo<GodviewFindDoor>(
    () => ({
      rows: readRows,
      subscribeRows,
      transcripts,
      select: (rowId) => commands.select(rowId),
      filters: liveFilters,
      setDesk: chooseDesk,
      setProfile: chooseProfile,
      setPlan: choosePlan,
      setProject: setProjectTab,
      setAgent: setAgentTab,
      holdKeys,
      viewHoldsKeys: readViewHoldsKeys,
    }),
    [
      readRows,
      subscribeRows,
      transcripts,
      commands,
      liveFilters,
      chooseProfile,
      chooseDesk,
      choosePlan,
      holdKeys,
      readViewHoldsKeys,
    ],
  );
  // LR — a still stage lends the Peek nothing: its rows are a picture
  const lendsFind = publishesFind && !still;
  useEffect(() => {
    if (!lendsFind) return;
    publishGodviewFindDoor(findDoor);
  }, [lendsFind, findDoor]);
  useEffect(() => {
    if (!lendsFind) return;
    return () => publishGodviewFindDoor(null);
  }, [lendsFind]);

  // M195 — the head's one handler, the same function while its owner's is, so
  // `MonitorHead` renders for the view or the deck's state — never for a
  // publish that moved neither. GV-D1: what the bar held beside the views is
  // gone or moved — the counters (FC-D18) and the ☼◐ switch (FC-D7), the
  // spacer for the window's lights (the frame's head row clears them), the
  // bridge notice's empty slot, and System control, now an act in the palette
  // (`frame/system-control-door.ts`). The frame's search button stands beside
  // Apps, at the row's left (DESIGN.md §8 "Search — the Peek").
  const selectView = useCallback((viewId: string) => onSelectView?.(viewId), [onSelectView]);
  const deckMaximized = useGodviewDeckMaximized();
  // UM-R1 — the cards layer, the stage's sibling, handed to the column as an element
  const [cardLayer, setCardLayer] = useState<HTMLDivElement | null>(null);
  // the chrome layer stands in the stage's box, measured before it paints and whenever the stage resizes
  const chromeLayerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const layer = chromeLayerRef.current;
    if (!stage || !layer) return;
    const mirror = (): void => mirrorStageBox(stage, layer);
    mirror();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(mirror);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {markersEnabled && (
        <MonitorMarker
          viewId={view.id}
          agents={agents}
          shown={shown}
          runByRow={runByRow}
          sources={sources}
          viewReport={viewReport}
          profileTab={chosenId ?? "all"}
          history={history}
          chromeRef={chromeRef}
        />
      )}
      {/* The head's slot: the frame's head row, over the stage (godview-head.css).
          A head that fails says so here, where the row stood. */}
      <div className="vf-stories-slot">
        <ChromeBoundary name="Monitor views">
          <MonitorHead
            views={MONITOR_VIEWS}
            viewId={view.id}
            // GV-D11 — the head steps away while the terminals are maximized.
            // Their owner publishes away · up · maximized (`frame/deck-door.ts`);
            // the head reads only whether they fill the window, so it renders
            // for that flip and never for away ⇄ up.
            deck={deckMaximized ? "maximized" : "up"}
            onSelectView={selectView}
          />
        </ChromeBoundary>
      </div>

      <section
        ref={stageRef}
        className={MONITOR_STAGE_CLASS}
        data-stage-allocation={fullStage ? "full" : undefined}
        inert={still}
        {...(still ? { "data-still": "" } : {})}
        aria-label={
          sources.remote === 0 ? "Agent monitor" : "Agent monitor — local and remote sessions"
        }
      >
        {/* One SDK view reads this window's model, on the host's one frame
            scheduler. Each view owns its styles, effects and resources. */}
        <MonitorViewHost
          replica={viewReplica}
          view={view.view}
          stage={stageGeometry}
          theme={monitorTheme}
          parameters={parameters}
          capabilities={viewCapabilities}
          commands={viewCommands}
          onReport={onReport}
          scheduler={frameScheduler}
          className="vf-monitor-view-slot"
        />
        {emptyUnder !== undefined ? (
          <ChromeBoundary name="Profile">
            <div className="vf-monitor-profile-empty" role="status">
              <span className="vf-monitor-profile-empty-ring" aria-hidden="true">
                {plan !== undefined ? (
                  <AgentIcon providerId={plan.provider} />
                ) : chosen !== undefined ? (
                  <ProfileGlyph
                    glyph={chosen.glyph}
                    kind={chosen.kind}
                    filled={chosen.default === true}
                    size={16}
                  />
                ) : chosenProject !== undefined ? (
                  <ProjectMark ink={chosenProject.colour} size={16} />
                ) : chosenAgent !== undefined ? (
                  <AgentMark id={chosenAgent.id} shell={chosenAgent.shell} size={16} />
                ) : null}
              </span>
              <b>No sessions on {emptyUnder}</b>
              <span>
                Only its sessions show. Click it again, or the × on search, to show them all.
              </span>
            </div>
          </ChromeBoundary>
        ) : null}
      </section>
      {/* The chrome layer (DESIGN.md §8 "Where the chrome stands"; asked 2026-11-16): the column and the claims
          strip are chrome, so they stand over the CRT layers as the head does and wear neither the scanlines nor
          the vignette. Inside the stage no z-index could lift them past those layers (its head mask is a stacking
          context), so they stand in this sibling, laid out in the stage's own box (`mirrorStageBox`) so every
          measure they take, and the swarm takes of them, is the stage's. */}
      <div
        ref={chromeLayerRef}
        className="vf-monitor-chrome-layer"
        data-stage-allocation={fullStage ? "full" : undefined}
        inert={still}
      >
        {/* The chrome slot: the profiles column at the stage's top left (UM-D21,
            DESIGN.md §8 "Godview's profiles column"), VibeField's own since UM-3;
            the swarm steers around it. */}
        <div ref={chromeRef} className="vf-monitor-chrome">
          <ChromeBoundary name="Profiles" retryKey={profilesRetryKey}>
            <ProfilesColumn
              sets={columnSets}
              rows={usageRows}
              usageUnavailable={usageUnavailable}
              port={usagePort}
              chosen={chosenId ?? null}
              onChoose={chooseProfile}
              chosenPlanFamily={plan?.family ?? null}
              onChoosePlan={choosePlan}
              openNewProfile={openNewProfile}
              openProfile={openProfile}
              moment={columnMoment}
              cardLayer={cardLayer}
              covered={deckMaximized}
              machine={hereMachine}
              homes={columnHomes}
              chosenDesk={deviceChosen}
              onChooseDesk={chooseDesk}
            />
          </ChromeBoundary>
        </div>
        {/* WL-1 — the work column at the stage's top right (DESIGN.md §8 "Godview's work column"): what runs, by
            project and by agent, each circle a lens; the profiles column's twin, measured and steered around as it
            is. Its slot measures no height while the column draws nothing. */}
        <div ref={workRef} className="vf-monitor-work">
          <ChromeBoundary name="Work">
            <WorkColumn
              work={work}
              sessions={workSessions}
              project={projectChosen}
              agent={agentChosen}
              onProject={setProjectTab}
              onAgent={setAgentTab}
              cardLayer={cardLayer}
              covered={deckMaximized}
            />
          </ChromeBoundary>
        </div>
        {/* The claims: VibeField's, on their own strip — also solid to the swarm. */}
        <div ref={claimsRef} className="vf-monitor-claims">
          <ChromeBoundary name="Agent counts" retryKey={claimsRetryKey}>
            {localClaim(sources) !== null ? (
              <span className="vf-monitor-local-chip">{localClaim(sources)}</span>
            ) : null}
            {localUnavailableClaim(sources) !== null ? (
              <span
                className="vf-monitor-remote-unavailable-chip"
                title={sources.localReason ?? "the agent fold could not be read"}
              >
                {localUnavailableClaim(sources)}
              </span>
            ) : null}
            {remoteClaim(sources, devices) !== null ? (
              <span className="vf-monitor-remote-chip">
                {otherDesktops(devices).map((device) => (
                  <OsMark key={device.id} os={device.os} size={8} />
                ))}
                {remoteClaim(sources, devices)}
              </span>
            ) : null}
            {remoteUnavailableClaim(sources) !== null ? (
              <span
                className="vf-monitor-remote-unavailable-chip"
                title={sources.remoteReason ?? "the mesh could not be asked"}
              >
                {remoteUnavailableClaim(sources)}
              </span>
            ) : null}
            {usageState.state === "unavailable" ? (
              <button
                type="button"
                className="vf-monitor-feed-retry"
                title={usageState.reason}
                onClick={() => setUsageAttempt((attempt) => attempt + 1)}
              >
                Usage unavailable · Retry
              </button>
            ) : null}
          </ChromeBoundary>
          <span className="vf-monitor-ack" aria-live="polite">
            {acknowledgement?.message ?? ""}
          </span>
          {still || moment === undefined || moment === null ? null : (
            <MonitorAccountFactsContext.Provider value={accountFacts}>
              <MonitorMomentRowsContext.Provider value={agents}>
                <ChromeBoundary name="Moment">{moment}</ChromeBoundary>
              </MonitorMomentRowsContext.Provider>
            </MonitorAccountFactsContext.Provider>
          )}
        </div>
      </div>
      {/* The column's cards (UM-R1, DESIGN.md §8 "Where the cards stand"): the stage's sibling, over the terminals
          and the CRT layers as nothing inside the stage can be. Its own `inert`: a stage-wide attribute no longer
          reaches a card. */}
      <div ref={setCardLayer} className="vf-monitor-cards" inert={still} />
    </>
  );
}

/** Only instrumented windows subscribe to marker facts or observe the profiles DOM. */
function MonitorMarker({
  viewId,
  agents,
  shown,
  runByRow,
  sources,
  viewReport,
  profileTab,
  history,
  chromeRef,
}: Pick<MonitorAgentsResult, "agents" | "shown" | "runByRow" | "sources"> & {
  viewId: string;
  viewReport: ViewReport;
  profileTab: string;
  history: MonitorHistory | undefined;
  chromeRef: RefObject<HTMLDivElement | null>;
}): null {
  const swarmRenderer =
    viewReport.renderer ?? (viewReport.physics === undefined ? "none" : "starting");
  const swarmPhysics = viewReport.physics ?? "none";
  const chrome = useMonitorFeed()?.chrome ?? null;
  const markerKey = useChromeKey(chrome, markerRunsKey);
  const drawnRunIds = shown.flatMap((row) => {
    const run = row.kind !== "agent" ? undefined : runByRow.get(row.id);
    return run === undefined ? [] : [run];
  });
  const drawnKey = JSON.stringify(drawnRunIds);
  const drawnRuns = useMemo(() => new Set(drawnRunIds), [drawnKey]);
  const runs = useMemo(
    () => monitorRunFacts(chrome?.runs() ?? NO_RUNS, drawnRuns),
    [chrome, markerKey, drawnRuns],
  );
  const [profileCircles, setProfileCircles] = useState(-1);
  // The profiles column's circles, counted off the chrome slot the same way:
  // its sets arrive on the feed's schedule, and a harness wants the count as a
  // fact rather than a screenshot (the marker's `profileCircles`).
  useEffect(() => {
    const chrome = chromeRef.current;
    if (!chrome || typeof MutationObserver === "undefined") return;
    const read = (): void => {
      const column = chrome.querySelector(".vf-profiles-column");
      setProfileCircles(column ? column.querySelectorAll(".vf-profiles-circle").length : -1);
    };
    const observer = new MutationObserver(read);
    observer.observe(chrome, { subtree: true, childList: true });
    read();
    return () => observer.disconnect();
  }, [chromeRef]);

  useEffect(() => {
    emitGodviewMonitorMarker({
      viewId,
      agents: agents.length,
      agentBacked: agents.filter((agent) => agent.kind === "agent").length,
      localClaim: localClaim(sources),
      localAgents: sources.local,
      terminals: sources.terminals,
      localState: sources.localState,
      ...(sources.localReason !== undefined ? { localReason: sources.localReason } : {}),
      remoteSessions: sources.remote,
      remoteHosts: sources.hosts,
      remoteState: sources.remoteState,
      ...(sources.remoteReason !== undefined ? { remoteReason: sources.remoteReason } : {}),
      swarmPhysics,
      swarmRenderer,
      profileCircles,
      profileTab,
      shownAgents: shown.length,
      history: history?.state ?? "absent",
      endedLanes: history?.ended.length ?? 0,
      runs,
    });
  }, [
    agents,
    viewId,
    sources,
    swarmPhysics,
    swarmRenderer,
    profileCircles,
    profileTab,
    shown,
    history,
    runs,
  ]);

  return null;
}
