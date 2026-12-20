import {
  type AgentProfileSet,
  type AgentProviderSummary,
  AgentProvidersResult,
  AgentsProfileSetsListResult,
  type DeviceInfo,
  DeviceListResult,
  ProjectGetResult,
} from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import type {
  HistoryRoomHandle,
  RoomImportSign,
  RoomSelection,
  RoomTarget,
} from "@vibefield/rosetta-room";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useOffersConnect } from "../account/use-link-door";
import { requestShellPresentation } from "../field/shell-presentation";
import { openStackThing } from "../frame/apps/SessionStack";
import {
  stackSessionIds,
  stackThings,
  useSessionStackPublished,
  useSessionStackRead,
} from "../frame/apps/session-stack";
import { publishImportSign } from "../frame/import-sign-door";
import {
  type JumpOutcome,
  jumpNote,
  type NewTerminalOutcome,
  publishHistoryLineDoor,
  type ResumeOutcome,
  resumeNote,
  sayOnHistoryLine,
} from "../frame/line-door";
import { viewKeysOf } from "../frame/views";
import { missingSaidBy } from "../godview/launcher-doors";
import { getHost } from "../host";
import { getRendererLogger } from "../logging";
import { terminalBootstrapHome } from "../terminal/pool";
import {
  type HistoryActsDeps,
  intentNote,
  jumpTarget,
  newAgent,
  newAgentNote,
  newTerminalIn,
  projectIntent,
  resumeTarget,
  type SessionTarget,
  thrownReason,
} from "./acts";
import { HistoryCard } from "./HistoryCard";
import { HistoryHead } from "./HistoryOffer";
import { useHistoryHolding } from "./history-hold";
import {
  type HistoryHostActs,
  type HistoryHostState,
  type HistoryMade,
  historyHostInputs,
  NO_HOST_STATE,
  newTerminalWhy,
  startPlaceOf,
} from "./host-inputs";
import { deviceOf, EMPTY_HOST_MODEL, type HistoryHostModel, hostModelOf } from "./host-model";
import { HistoryIndexRestart } from "./index-restart";
import { readLiveRun } from "./jump";
import { launchActs } from "./launch-acts";
import { useHistoryOpenAt } from "./open-at";
import { type ResumeReading, readResume } from "./resume";
import { HistoryRoomMount } from "./room-chunk";
import { onHistoryRoomRefresh } from "./room-refresh";
import { productHistoryPorts } from "./window-ports";

// HISTORY'S CONTROLLER (AR-8c). It holds the room's ports — the WINDOW's
// (`window-ports.ts`, PJ-4: the Peek's reader reads the same) — tells the
// catalog when the view shows, says the index's state in the frame's words,
// and lends the frame History's door: the line's create, New terminal in the
// project the room shows (LN-D2, HN-7), and the chosen session's act, Resume —
// the line's create until HN-7, the palette's History row since. The room
// itself is its own chunk (`room-chunk.tsx`, 2026-10-04): this controller
// rides the canvas's chunk and mounts the room through it, "Opening History"
// saying so while it arrives.
//
// While the chosen session runs on this desktop its act is Jump to (P3,
// `jump.ts`): the pane it runs in, revealed by Godview's deck — and Resume
// refuses it in Jump to's words, asking `agent.resume` nothing.
//
// Its search is the frame's — the Peek (2026-10-08, GV-D8; `frame/Peek.tsx`):
// a past row the Peek opens arrives through `open-at.ts`, and this controller
// hands it to the room's own `openAt`.
//
// PJ-4 (H1–H6) — History by project. Beside the room's ports it hands the room
// its HOST INPUTS (`host-inputs.tsx`), drawn from one host model per listing
// (`host-model.ts`): fieldd's projects and this desktop's keyed sessions (the
// catalog port's listing), each desktop's name and OS (`device.list`), what
// runs here now (one plain `agent.list` — P3's reading, asked per listing and
// only while History shows: PF6) and the agents this desktop offers
// (`agent.providers`) with the Agent Profiles they run in
// (`agents.profileSets.list`, PJ-6). The room's own acts — a row's Resume or
// Jump to, ④'s, New agent, the project's acts — are this controller's
// (`acts.ts`), and what each came to is said on the line (`sayOnHistoryLine`).
// PJ-6 — New agent's pages (`launch.ts`) ask each agent's own picker of fieldd
// (`agent.models`) as a page needs it, and turn in place (`turn-page.ts`).

function log() {
  return getRendererLogger().child({ component: "history" });
}

/** HN-7 — what ③ shows: a project, by its key, and a folder of it, by ③'s
 * key (null: none of the host's). */
interface ShownFolder {
  readonly project: string;
  readonly folder: string | null;
}

/** The room's selection as an act names it. */
function targetOfSelection(selection: RoomSelection): SessionTarget {
  return {
    sessionId: selection.sessionId,
    nativeSessionId: selection.nativeSessionId,
    folder: selection.folder,
    ...(selection.hostKey !== undefined ? { hostKey: selection.hostKey } : {}),
  };
}

export function HistoryView({ active }: { active: boolean }): ReactElement {
  const fieldd = useFielddClient();
  const ports = useMemo(() => productHistoryPorts(fieldd), [fieldd]);
  useEffect(() => ports.catalog.setActive(active), [ports, active]);
  const words = useSyncExternalStore(
    useCallback((listener: () => void) => ports.catalog.onWordsChange(listener), [ports]),
    () => ports.catalog.words(),
  );
  // fix7 — the index's phase: FAILED carries the frame's restart (DESIGN.md §8)
  const indexPhase = useSyncExternalStore(
    useCallback((listener: () => void) => ports.catalog.onWordsChange(listener), [ports]),
    () => ports.catalog.indexPhase(),
  );
  // History QA (2026-11-24) — the first reading holds behind the glass until fieldd's first projects are listed;
  // HR-V3 (HR-D9) — and the card stands only while the room is before its past: no session listed
  const { holding: hold, before } = useHistoryHolding(ports.catalog);

  /* ── the host model (PJ-4): one per listing, gathered while History shows ── */

  const [model, setModel] = useState<HistoryHostModel>(EMPTY_HOST_MODEL);
  const modelRef = useRef(model);
  modelRef.current = model;
  const roster = useRef<readonly DeviceInfo[]>([]);
  const providers = useRef<readonly AgentProviderSummary[]>([]);
  const profileSets = useRef<readonly AgentProfileSet[]>([]);
  const activeRef = useRef(active);
  activeRef.current = active;
  const gather = useCallback(async () => {
    if (ports.catalog.listing() === null) return;
    const [devices, offered, runs, sets] = await Promise.allSettled([
      fieldd.request("device.list", {}).then((answer) => DeviceListResult.parse(answer).devices),
      fieldd
        .request("agent.providers", {})
        .then((answer) => AgentProvidersResult.parse(answer).providers),
      fieldd.request("agent.list", {}).then((answer) => {
        const sessions =
          typeof answer === "object" && answer !== null
            ? (answer as { sessions?: unknown }).sessions
            : undefined;
        return Array.isArray(sessions) ? (sessions as unknown[]) : [];
      }),
      fieldd
        .request("agents.profileSets.list", {})
        .then((answer) => AgentsProfileSetsListResult.parse(answer).sets),
    ]);
    // a door that could not answer keeps what it said last (a desktop's name,
    // the agents offered, their profiles); what runs now is read afresh or
    // not at all
    if (devices.status === "fulfilled") roster.current = devices.value;
    if (offered.status === "fulfilled") providers.current = offered.value;
    if (sets.status === "fulfilled") profileSets.current = sets.value;
    const latest = ports.catalog.listing();
    if (latest === null) return;
    setModel(
      hostModelOf(
        latest,
        roster.current,
        runs.status === "fulfilled" ? runs.value : [],
        providers.current,
        profileSets.current,
      ),
    );
  }, [fieldd, ports]);
  useEffect(
    () =>
      ports.catalog.onListing(() => {
        if (activeRef.current) void gather();
      }),
    [ports, gather],
  );
  // History showing again reads what runs now (the catalog reads its listing
  // again if a ping was noted meanwhile)
  useEffect(() => {
    if (active) void gather();
  }, [active, gather]);

  /* ── the host's state (PJ-4), and what a refused Resume said is missing ── */

  const [hostState, setHostState] = useState<HistoryHostState>(() => ({
    ...NO_HOST_STATE,
    home: terminalBootstrapHome(),
  }));
  // History shown again starts from the listing's own words: what a refusal said is let go (2026-12-19)
  useEffect(() => {
    if (active)
      setHostState((state) =>
        state.refused.size === 0 ? state : { ...state, refused: new Map() },
      );
  }, [active]);
  /** A Resume refused for a missing folder or a missing agent session says so in the session's row from that
   * press on, where Resume stood (2026-12-19): the room lists again only when fieldd pings, and neither a thing
   * leaving a disk nor a refusal makes it ping, so the listing's row would go on offering what was just refused. */
  const noteRefused = useCallback((target: SessionTarget, outcome: ResumeOutcome): void => {
    if (outcome.state !== "refused") return;
    const missing = missingSaidBy(outcome.reason);
    if (missing === null) return;
    setHostState((state) =>
      state.refused.get(target.sessionId) === missing
        ? state
        : { ...state, refused: new Map(state.refused).set(target.sessionId, missing) },
    );
  }, []);

  /* ── the chosen session and its act ──────────────────────────────────── */

  const [selection, setSelection] = useState<RoomSelection | null>(null);
  const [reading, setReading] = useState<{
    readonly of: RoomSelection;
    readonly reading: ResumeReading;
  } | null>(null);
  useEffect(() => {
    if (selection === null) return;
    let cancelled = false;
    void readResume(fieldd, selection).then((answer) => {
      if (!cancelled) setReading({ of: selection, reading: answer });
    });
    return () => {
      cancelled = true;
    };
  }, [fieldd, selection]);
  const current = reading !== null && reading.of === selection ? reading.reading : null;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const readingRef = useRef(current);
  readingRef.current = current;

  // P3 — whether the chosen session runs here: one plain `agent.list`, asked
  // on a new choice and when History shows again (a press asks once more). The
  // LAST answer stands until the next arrives, so its act never flickers
  // through Resume on its way to Jump to.
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (selection === null) {
      setLive(false);
      return;
    }
    if (!active) return;
    let cancelled = false;
    // an unread fold reads as not running here, as before (item 187: only Jump to's press says it)
    void readLiveRun(fieldd, selection.nativeSessionId).then((reading) => {
      if (!cancelled) setLive(reading.state === "here");
    });
    return () => {
      cancelled = true;
    };
  }, [fieldd, selection, active]);

  const deps = useMemo<HistoryActsDeps>(
    () => ({
      client: fieldd,
      self: () => modelRef.current.self,
      nameOf: (device) => deviceOf(modelRef.current, device).name,
      unplaced: (what, reason) =>
        log().info("renderer.history.unplaced", "an act ran, but no pane showed it", {
          what,
          ...(reason !== undefined ? { reason } : {}),
        }),
    }),
    [fieldd],
  );
  /** An act that threw is said all the same (2026-10-11, the honest-states
   * rule): its own refusal in the throw's words, where its outcome would have
   * been said — and logged. The acts refuse in words themselves; this is the
   * controller's last word on one that does not. */
  const failed = useCallback((act: string, error: unknown): string => {
    log().error(
      "renderer.history.act_failed",
      "a History act threw; its refusal was said on the line",
      error,
      { act },
    );
    return thrownReason(error);
  }, []);
  /** A press's own answer moves the chosen session's act, as its reading would. */
  const noteRun = useCallback(
    async (target: SessionTarget) => {
      if (selectionRef.current?.sessionId !== target.sessionId) return;
      setLive((await readLiveRun(fieldd, target.nativeSessionId)).state === "here");
    },
    [fieldd],
  );

  const resume = useCallback(async (): Promise<ResumeOutcome> => {
    const chosen = selectionRef.current;
    if (chosen === null) return { state: "refused", reason: "choose a session first" };
    const target = targetOfSelection(chosen);
    let outcome: ResumeOutcome;
    try {
      outcome = await resumeTarget(deps, target, readingRef.current);
    } catch (error) {
      return { state: "refused", reason: failed("resume", error) };
    }
    if (outcome.state === "running") await noteRun(target);
    noteRefused(target, outcome);
    return outcome;
  }, [deps, noteRun, noteRefused, failed]);

  // P3 — Jump to: the run asked for again at the press, its floor session
  // revealed in Godview's focused pane (GV-D4)
  const jump = useCallback(async (): Promise<JumpOutcome> => {
    const chosen = selectionRef.current;
    if (chosen === null) return { state: "refused", reason: "choose a session first" };
    const target = targetOfSelection(chosen);
    let outcome: JumpOutcome;
    try {
      outcome = await jumpTarget(deps, target);
    } catch (error) {
      outcome = { state: "refused", reason: failed("jump", error) };
    }
    await noteRun(target);
    return outcome;
  }, [deps, noteRun, failed]);

  /* ── the line's create: New terminal, in the project the room shows ──── */

  // LN-D2 (HN-7) — ③ says which folder of which project it shows (R6's
  // `onShow`, the host's `shown`), and both are kept: a press finds the folder
  // as New agent finds it (`startPlaceOf`). ③ says it of every project the room
  // shows, one with no folders too (`host-inputs.tsx`), so the create follows
  // the room's choice; a project the model lacks — rosetta's unassigned bucket,
  // or one no longer listed (the room says nothing when it stops showing one) —
  // reads as none shown.
  const [shown, setShown] = useState<ShownFolder | null>(null);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const newTerminal = useCallback(async (): Promise<NewTerminalOutcome> => {
    const now = shownRef.current;
    const project = now === null ? undefined : modelRef.current.projects.get(now.project);
    let cwd: string | undefined;
    if (now !== null && project !== undefined) {
      const start = startPlaceOf(modelRef.current, project, now.folder);
      // a folder not mounted or gone, or none here, said in New agent's words;
      // another desktop's in History's own — and the window stays in History
      const why = newTerminalWhy(project, start);
      if (why !== null) return { state: "refused", reason: why };
      if (start.path !== null) cwd = start.path;
    }
    try {
      return await newTerminalIn(deps, cwd);
    } catch (error) {
      return { state: "refused", reason: failed("newTerminal", error) };
    }
  }, [deps, failed]);

  const chosen = selection?.sessionId ?? null;
  // why the chosen session's Resume waits: its own reading, else what its last press was refused for
  const waits =
    current?.state === "waits"
      ? current.why
      : chosen === null
        ? null
        : (hostState.refused.get(chosen) ?? null);
  // HN-7 — the create's tooltip names the project the room shows
  const shownName = shown === null ? null : (model.projects.get(shown.project)?.name ?? null);
  useEffect(() => {
    publishHistoryLineDoor({
      chosen,
      waits,
      live: chosen !== null && live,
      resume,
      jump,
      project: shownName,
      newTerminal,
    });
  }, [chosen, waits, live, resume, jump, shownName, newTerminal]);
  useEffect(() => () => publishHistoryLineDoor(null), []);

  /* ── the host's acts (PJ-4; its state is held above, with the refusals) ── */

  /** the listing each project's suggestions were last asked in, so a shown
   * project asks `project.get` once per listing */
  const asked = useRef(new Map<string, HistoryHostModel>());
  /** PJ-6 — New agent's pages and the pickers they show (`launch-acts.ts`) */
  const launch = useMemo(() => launchActs(fieldd, setHostState), [fieldd]);
  const showSuggestions = useCallback(
    (project: string) => {
      if (asked.current.get(project) === modelRef.current) return;
      asked.current.set(project, modelRef.current);
      void fieldd
        .request("project.get", { key: project })
        .then((answer) => {
          const { suggestions } = ProjectGetResult.parse(answer);
          setHostState((state) => {
            const held = new Map(state.suggestions);
            held.set(project, suggestions);
            return { ...state, suggestions: held };
          });
        })
        .catch(() => undefined);
    },
    [fieldd],
  );
  const offersConnect = useOffersConnect();
  const acts = useMemo<HistoryHostActs>(
    () => ({
      setDesktop: (desktop) => setHostState((state) => ({ ...state, desktop })),
      setAgent: (agent) => setHostState((state) => ({ ...state, agent })),
      // each act's outcome is said on the line — and one that threw, as its
      // own refusal (`failed`), never a press that ends in silence
      resume: (target) => {
        void resumeTarget(deps, target).then(
          (outcome) => {
            sayOnHistoryLine(resumeNote(outcome));
            if (outcome.state === "running") void noteRun(target);
            noteRefused(target, outcome);
          },
          (error: unknown) =>
            sayOnHistoryLine(resumeNote({ state: "refused", reason: failed("resume", error) })),
        );
      },
      jump: (target) => {
        void jumpTarget(deps, target).then(
          (outcome) => {
            sayOnHistoryLine(jumpNote(outcome));
            void noteRun(target);
          },
          (error: unknown) => {
            sayOnHistoryLine(jumpNote({ state: "refused", reason: failed("jump", error) }));
            void noteRun(target);
          },
        );
      },
      newAgent: (ask) => {
        void newAgent(deps, ask).then(
          (outcome) => sayOnHistoryLine(newAgentNote(outcome)),
          (error: unknown) =>
            sayOnHistoryLine(newAgentNote({ state: "refused", reason: failed("newAgent", error) })),
        );
      },
      intent: (params, words) => {
        void projectIntent(fieldd, params).then(
          (outcome) => sayOnHistoryLine(intentNote(outcome, words)),
          (error: unknown) =>
            sayOnHistoryLine(
              intentNote({ state: "refused", reason: failed("intent", error) }, words),
            ),
        );
      },
      // H4 — the room keeps its field open on a rejection and says the
      // error's words under it: the intent's own (`projectIntent`); a rename
      // that took is said on the line
      rename: async (key, name) => {
        const outcome = await projectIntent(fieldd, { key, op: "rename", name });
        if (outcome.state === "refused") throw new Error(outcome.reason);
        sayOnHistoryLine(`Renamed to ${name}`);
      },
      shown: (project, folder) => {
        // HN-7 — where the line's create opens: the project and the folder ③
        // shows, kept for one the model lacks too (rosetta's unassigned bucket)
        setShown((now) =>
          now?.project === project && now.folder === folder ? now : { project, folder },
        );
        // what only a project of fieldd's has: its suggestions and its recipe
        const found = modelRef.current.projects.get(project);
        if (found === undefined) return;
        showSuggestions(project);
        // PJ-6 — the recipe row says its model and effort in the picker's words
        launch.recipeShown(found);
      },
      page: (next) => launch.page(next),
      // TS-4 — the desktop chip's ghost row: the chrome opens the Connect door
      ...(offersConnect ? { connect: () => requestShellPresentation("open-connect") } : {}),
    }),
    [deps, fieldd, noteRun, noteRefused, showSuggestions, failed, launch, offersConnect],
  );
  // A6 (AP-D7 (a)) — what the chosen session made, as a pile at ④'s foot (HB-D1 (a), 2026-12-17)
  const madeIds = useMemo(
    () => (selection === null ? [] : stackSessionIds([selection.sessionId])),
    [selection],
  );
  const madeRead = useSessionStackRead(fieldd, madeIds);
  // PB-1 (2026-12-04) — and what it published, by the same rule as its pages; AP-7c, each by its declared kind
  const madePublished = useSessionStackPublished(fieldd, madeIds);
  const made = useMemo<HistoryMade | null>(
    () =>
      selection === null || madeRead === null
        ? null
        : {
            sessionId: selection.sessionId,
            things: stackThings(madeRead, madePublished),
            open: (thing) => openStackThing(thing, madeRead, madePublished, fieldd),
          },
    [selection, madeRead, madePublished, fieldd],
  );
  // HB-D4 (a) — the foot's stickers wear their kinds' art, through the window's own client, as a pane's do
  const inputs = useMemo(
    () => historyHostInputs(model, hostState, acts, made, fieldd),
    [model, hostState, acts, made, fieldd],
  );

  /* ── where the room opens ────────────────────────────────────────────── */

  // Where the Peek opened History at a line: each pick a fresh object, which
  // the room's `openAt` lands on (`open-at.ts`).
  const picked = useHistoryOpenAt();
  // PJ-4 — a regroup re-files sessions under new project keys, and the room
  // lets go of a project id it no longer holds: the chosen session is opened
  // again where it is filed now (`openAt` lands a session in its project). The
  // newest ask — the Peek's pick or this — is the one the room hears.
  const [openAt, setOpenAt] = useState<RoomTarget | null>(picked);
  useEffect(() => {
    if (picked !== null) setOpenAt(picked);
  }, [picked]);
  useEffect(
    () =>
      ports.catalog.onRegrouped(({ sessions }) => {
        const chosenNow = selectionRef.current;
        if (chosenNow !== null && sessions.has(chosenNow.sessionId))
          setOpenAt({ sessionId: chosenNow.sessionId });
      }),
    [ports],
  );
  const [keys] = useState(() => viewKeysOf(getHost().platform));
  // The room's handle, kept here so the card's grant can ask the
  // room's status at once (rosetta 0.1.3's `refreshStatus`, ux:X7) rather
  // than at the consent pause's next poll.
  const room = useRef<HistoryRoomHandle | null>(null);
  const onGranted = useCallback(() => room.current?.refreshStatus(), []);
  // HD-1 — an act outside the room (Settings → History's Clear, or a switch there) restarted the history service:
  // the room asks its status now, not at its next poll
  useEffect(() => onHistoryRoomRefresh(() => room.current?.refreshStatus()), []);

  return (
    <HistoryRoomMount
      roomRef={room}
      ports={ports}
      unavailable={words}
      act={
        <>
          {indexPhase === "failed" ? <HistoryIndexRestart client={fieldd} /> : null}
          {/* HR-V3 (HR-D23, HR-D31) — History's head, once the room is open: the update row while it is owed,
              then the offer of earlier sessions. Not while the room is before its past, whose card lists every
              agent (after a clear the two stood one over the other), nor while the first reading holds */}
          {before || hold !== null ? null : <HistoryHead />}
        </>
      }
      card={<HistoryCard onGranted={onGranted} />}
      before={before}
      shown={active}
      onSelect={setSelection}
      openAt={openAt}
      keys={keys}
      inputs={inputs}
      importSign={HISTORY_IMPORT_SIGN}
      hold={hold}
    />
  );
}

/** IM-1 — the room hands the import to the frame's History circle through its
 * door (DESIGN.md §8 "History", the import's sign): one object for the window's
 * life, so the room never reads a new host. */
const HISTORY_IMPORT_SIGN: RoomImportSign = { onSign: publishImportSign };
