import type { NeedsItem, SparkId } from "@vibefield/contracts";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "../field/desk/bar/bar-motion";
import type { KeyedCallClient } from "../forwarded-call";
import { dealSession } from "../frame/cards/cards-sources";
import type { FrameSurface } from "../frame/frame-surface";
import { jumpNote, sayOnLine } from "../frame/line-door";
import { sayStatus } from "../frame/status-line";
import { requestView } from "../frame/view-state";
import type { ViewKeys } from "../frame/views";
import { floorRunOf, RUNS_UNREAD, readRunRows } from "../history/jump";
import { getRendererLogger } from "../logging";
import { NO_HANDLES, sessionHandlesOf } from "./at-rows";
import { ChatComposer, type ComposerPort } from "./ChatComposer";
import { ChatEmptyView } from "./ChatEmptyView";
import { ChatPanelView, shownOf } from "./ChatPanelView";
import { CREW_WORDS, type CrewActRefusal, type CrewCard, crewCardsOf } from "./crew-card";
import { CREWS_READING, type CrewsDoor, type CrewsReading, useSparkCrews } from "./crews-port";
import {
  NO_PAUSE,
  type PauseAct,
  pauseTurn,
  type SparkPauser,
  standingPause,
  turnOf,
} from "./head-act";
import { useNeedsCard } from "./needs-card-stand";
import { type NightAgentsDoor, nightProviders, useNightAgents } from "./night-agents";
import { letGoPendingSays, usePendingSays } from "./pending-says";
import { useProfileSets } from "./profile-sets";
import { revealRun } from "./reveal-run";
import { sparkCardOrigin, sparkCardSession } from "./spark-card";
import type { SparkEntry } from "./spark-status";
import {
  boardRowNow,
  type SparkStopper,
  showThread,
  sparkEntryNow,
  takeFirstJob,
  useBoardRows,
  useChooseRequest,
  useNeedsAnswerer,
  useSparkOpener,
  useSparkPauser,
  useSparkSayer,
  useSparkStopper,
  useSparksReading,
  useThreadMarks,
} from "./sparks-feed";
import { startersOf } from "./starters";
import { sendIntoThread, startThread, type ThreadDoors, wakeThread } from "./thread-acts";
import { ThreadConversationMount, ThreadRecordLine } from "./thread-chunk";
import { sparkWorking, threadFactsOf } from "./thread-facts";
import type { ThreadHistory, ThreadHistoryFeedLike } from "./thread-history";
import { footItemsOf, type Starter, sparkIsNew } from "./thread-items";
import { askWhole, parkDraft, useThreadKept } from "./thread-keep";
import { threadMediaDoor } from "./thread-media";
import { type ThreadPortsLike, windowThreadPorts } from "./thread-ports";
import { threadSpineOf } from "./thread-spine";
import { saidRequestsOf } from "./transcript-items";
import {
  READING,
  type TranscriptDoor,
  type TranscriptReading,
  useSparkTranscript,
} from "./transcript-port";

// CHAT, THE CONTROLLER (SP-1b, SP-1d, TH-1; DESIGN.md §8 "Chat's list", "Chat's thread", "Chat's composer"). It draws
// the window's one feed (`sparks-feed.ts`, which the frame's host starts for the window's life, so Chat's cell hears a
// spark that needs you from any view), holds the chosen spark (the newest when Chat first shows one, kept until
// another is chosen), draws the shown spark's conversation (since HR-V5, the amendment below: read from History's
// service by the shared view, with VibeField's own facts from the spark's record, read through the window's own ticket,
// `useSparkTranscript`; the earlier conversations once asked for) with this window's sends the record does not show
// yet (`usePendingSays`, let go as the record shows them), mounts its composer (`ChatComposer`), and presses the
// thread's two acts that wake a spark: Wake (in the head since TH-2) and Send (`thread-acts.ts`, over what the thread
// keeps, `thread-keep.ts`: each was this controller's own until SA-7, 2026-12-24). Since TH-2 it runs the head's other
// acts: Jump to, the spark's own session in Godview by Jump to's path, its row read at the press (`reveal-run.ts`,
// which the card's Show goes through too), and Pause current turn, `agent.pause` once through the feed
// (`head-act.ts`), each Pause kept for the turn it was pressed in. A starter pressed in the flow's hello is sent as
// Send sends, one act at a time into a thread, a wake's or a send's. Since CP-3 the needs-you card stands in the
// thread's foot (`useNeedsCard`): its acts answered through the feed (`needs.answer`, by their place), an agent's ask
// shown in its pane by Jump to's path. It tells the feed which thread is on screen — the shown one while Chat is the
// view — so opening a thread reads it, and draws each row's mark as the feed keeps it. It reads the Agent Profiles once
// for every thread (`useProfileSets`: on its first show, and again as @ opens) and hands the reading to the composer's
// @; with the board's rows it numbers the shown thread's sessions as @ does (`sessionHandlesOf`), and its card names
// them so. What it chose, and what its cards answer, are this view's alone.
// Since track ES, with no spark the panel is the night (`ChatEmptyView`): it reads which agents here can be a spark
// while the night stands (`useNightAgents`), and its New spark and first jobs open the New spark sheet, the line's
// create; Open Agents settings is the window's (`onOpenAgents`). ES-2: a first job is handed to the frame as the sheet
// opens (`onFirstJob`, the frame's hold), and a hatched spark's job, handed back with its choice, is sent here once as
// Send sends, as soon as its row is read.
// Since SP-1e4 (2026-11-19) it runs a crew card's Stop all and Pause all through the feed (`terminal.terminate`,
// `agent.pause`), with the Stop all presses it holds and a press's refusal handed to the card (`crewCardsOf`).
// *Amended 2026-11-27 (HR-V5; DESIGN.md §8 "The spark's transcript", reversed 2026-11-26):* the shown spark's
// conversation is read from History's service by the shared view (`ThreadConversationMount`, the thread's chunk) over
// the chain the record's spine names (`threadSpineOf`), with VibeField's own facts in its places (`threadFactsOf`); the
// record is read for those facts and the spine alone. It drew the conversation from the record (`ThreadFlowView` over
// `transcriptItemsOf`).
// *Amended 2026-11-05 (TH-1, the pane leaves Chat):* it mounted the shown spark's own pane while it was awake
// (`SparkPane`), stood the hello over it while the thread was quiet (`threadItemsOf`), and kept which threads' hello
// had left. They are in git.

/** How often the rows' times are said again while Chat shows ("now" becomes "9:41"). */
const CLOCK_MS = 30_000;

export function ChatView({
  active,
  surface,
  onSurfaceChange,
  port,
  transcripts,
  thread,
  crews,
  runs,
  agents,
  keys = "mac",
  onOpenAgents,
  onFirstJob,
  historyFeed,
}: {
  /** Chat is the view showing: the rows' times are said again while it is, and the thread on screen is read */
  active: boolean;
  /** the frame's open surface, from its one owner (@'s list is `at`) */
  surface: FrameSurface | null;
  onSurfaceChange: (next: FrameSurface | null) => void;
  /** what @'s rows read: the Agent Profiles fieldd offers, read here, and an agent's own picker, the composer's
   * (`ComposerPort`; its agents are said by the catalog's labels, so `agent.providers` is not read) */
  port: ComposerPort;
  /** the window's door to its sparks' transcripts (`transcriptDoorOver`): fieldd's ticket, the worker's socket */
  transcripts: TranscriptDoor;
  /** HR-V5 — the thread's own ports to History's service (`thread-ports.ts`); absent, the window's over `runs` */
  thread?: ThreadPortsLike | undefined;
  /** SP-1e2 — the window's door to the shown spark's crews (`crewsDoorOver`); absent: no crew card is drawn */
  crews?: CrewsDoor | undefined;
  /** item 187 — the window's door to fieldd's runs (`agent.list`, whole for this desktop's windows): where a run's
   * terminal is, read once at the press by Jump to, the card's Show and a crew member's reveal (`reveal-run.ts`) */
  runs: KeyedCallClient;
  /** track ES — the night's door (`agent.providers`): which agents here can be a spark, read while Chat is the view
   * and holds no spark; absent, the night is live and its agents unread */
  agents?: NightAgentsDoor | undefined;
  /** the window's keys: New spark's key as the night prints it (⌘N on a Mac, Ctrl+N elsewhere) */
  keys?: ViewKeys | undefined;
  /** track ES — Open Agents settings, pressed on the night while no agent here can be a spark: Settings → Agents */
  onOpenAgents?: (() => void) | undefined;
  /** ES-2 — the job the night hands the frame as it opens the New spark sheet (a first job), or none (New spark) */
  onFirstJob?: ((job: Starter | null) => void) | undefined;
  /** the reader of the window's History status where the thread is mounted (`ThreadHistoryFeed`, the window's): a
   * thread with no session held says History's service is not serving (prf-9's mend, 2026-11-30). Read here, never at
   * the window's root, and folded, so a status frame redraws the thread's state alone (2026-11-30); absent, it is
   * not heard */
  historyFeed?: ThreadHistoryFeedLike | undefined;
}): ReactElement {
  const reading = useSparksReading();
  // track ES — the night before the first spark (DESIGN.md §8 "Chat's list", Empty: the night): which agents here can
  // be a spark, read only while it stands
  const night = reading.state === "ready" && reading.entries.length === 0;
  // the Agent Profiles, read once for every thread's @ (on Chat's first show, and again as @ opens)
  const profiles = useProfileSets(port, active);
  const [chosen, setChosen] = useState<SparkId | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // SP-1c — a spark just hatched from the sheet is the one Chat shows
  const request = useChooseRequest();
  useEffect(() => {
    if (request !== null) setChosen(request.spark);
  }, [request]);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => window.clearInterval(timer);
  }, [active]);

  // the feed's one wake and its say: what Wake, Send and a starter go through
  const open = useSparkOpener();
  const sayer = useSparkSayer();
  const doors: ThreadDoors | null = open === null || sayer === null ? null : { open, say: sayer };

  // Jump to, in the head (TH-2): the spark's own session in Godview by Jump to's path, its row read at the press, never
  // from what was drawn; the note says what came of it ("Jumped to its pane", or Jump to's refusal). It holds no
  // thread, so Send goes on, and while it runs its pill waits: the ref is the guard, the state draws it.
  const [jumping, setJumping] = useState<ReadonlySet<SparkId>>(() => new Set());
  const jumpingNow = useRef(new Set<SparkId>());
  const jump = useCallback(
    async (entry: SparkEntry): Promise<void> => {
      const spark = entry.spark.id;
      if (jumpingNow.current.has(spark)) return;
      jumpingNow.current.add(spark);
      setJumping(new Set(jumpingNow.current));
      try {
        sayOnLine(jumpNote(await revealRun(sparkEntryNow(spark)?.run ?? null, runs)));
      } finally {
        jumpingNow.current.delete(spark);
        setJumping(new Set(jumpingNow.current));
      }
    },
    [runs],
  );

  // Pause current turn, in the head (TH-2; TH-Q3 (b)): `agent.pause` once for the spark's own run, for the turn at
  // work at the press. Kept for that turn alone: pausing from the press until fieldd answers, then while its accepted
  // send stands (the board's `stop` takes over as it lands), or its refusal said in the status's place. A turn already
  // pressed is never sent again (the ref is the guard; fieldd coalesces a second press too).
  const pauser = useSparkPauser();
  const [pauses, setPauses] = useState<ReadonlyMap<SparkId, PauseAct>>(() => new Map());
  const pausingNow = useRef(new Set<SparkId>());
  const pause = useCallback(async (door: SparkPauser, entry: SparkEntry): Promise<void> => {
    const spark = entry.spark.id;
    const now = sparkEntryNow(spark) ?? entry;
    const turn = turnOf(now);
    if (turn === null || now.run === null || pausingNow.current.has(spark)) return;
    pausingNow.current.add(spark);
    const keep = (pressed: PauseAct) => setPauses((held) => new Map(held).set(spark, pressed));
    keep({ state: "busy", turn });
    try {
      const outcome = await pauseTurn(door, now.run.runtimeRunId);
      keep(
        outcome.state === "sent"
          ? { state: "sent", turn }
          : { state: "refused", turn, reason: outcome.reason },
      );
    } finally {
      pausingNow.current.delete(spark);
    }
  }, []);
  // CP-5c: once the board holds the stop a press asked for, the board alone says what came of it. It may hold it, and
  // have heard it, before fieldd's answer to the press comes
  useEffect(() => {
    if (reading.state !== "ready") return;
    const over = reading.entries.filter((entry) => {
      const pressed = pauses.get(entry.spark.id);
      return pressed !== undefined && standingPause(pressed, entry) !== pressed;
    });
    if (over.length > 0)
      setPauses(
        (held) => new Map([...held, ...over.map(({ spark }) => [spark.id, NO_PAUSE] as const)]),
      );
  }, [reading, pauses]);

  // ES-2 — a hatch's first job (DESIGN.md §8 "The New spark sheet", Its first job): the sheet hands it with its choice,
  // only after the hatch; it is sent here as Send sends, once (`takeFirstJob`), as soon as the spark's row is read
  useEffect(() => {
    if (request === null || reading.state !== "ready" || open === null || sayer === null) return;
    for (const entry of reading.entries) {
      const job = takeFirstJob(entry.spark.id);
      if (job !== null) void startThread(entry, { open, say: sayer }, job);
    }
  }, [open, reading, request, sayer]);

  const shown = shownOf(reading.state === "ready" ? reading.entries : [], chosen);
  // Chat opens on the newest spark and keeps it until another is chosen (DESIGN.md §8 "Chat's list", the thread it
  // shows): a spark whose activity is newer moves up the list, and never takes the thread.
  // A hatch's choice asked in the same pass stands (the updater keeps what was chosen first).
  const shownId = shown?.spark.id;
  const kept = useThreadKept(shownId ?? null);
  useEffect(() => {
    if (active && chosen === null && shownId !== undefined) {
      setChosen((current) => current ?? shownId);
    }
  }, [active, chosen, shownId]);
  // The thread on screen (DESIGN.md §8 "Chat's list", Needs you): the shown one while Chat is the view, and none in
  // another view, nor once Chat is gone. Opening it reads it.
  const onScreen = active ? (shownId ?? null) : null;
  useEffect(() => showThread(onScreen), [onScreen]);
  useEffect(() => () => showThread(null), []);
  const marks = useThreadMarks();

  // CP-3 — the needs-you card the shown thread stands, answered through the feed; a card that leaves holding the
  // keyboard, with none to take its place, hands it to the draft. It names a session as the thread's @ does (track
  // CO, the handle): @'s handles for the shown spark, on the board's rows and the one reading of the profiles.
  const answerer = useNeedsAnswerer();
  const reduced = useReducedMotion();
  const [draftKeyboard, setDraftKeyboard] = useState(0);
  const rows = useBoardRows();
  // track ES — this Mac's agents, read while the night stands or a new spark's hello does (DESIGN.md §8 "Chat's list",
  // Empty: the night; §9 the hello): which can be a spark (the night's Off), and, with the board's runs, the starters'
  // words (ES-4, `starters.ts`), one reading for both
  const hello = shown !== undefined && sparkIsNew(shown);
  const nightAgents = useNightAgents(agents, active && (night || hello));
  const starters = useMemo(
    () => startersOf({ agents: nightProviders(nightAgents), rows }),
    [nightAgents, rows],
  );
  const shownSpark = shown?.spark;
  const handles = useMemo(
    () =>
      shownSpark === undefined ? NO_HANDLES : sessionHandlesOf(shownSpark, rows, profiles.sets),
    [shownSpark, rows, profiles.sets],
  );
  const needs = useNeedsCard(
    shown,
    onScreen !== null,
    reduced,
    {
      answer: answerer,
      say: sayStatus,
      focusDraft: () => setDraftKeyboard((count) => count + 1),
    },
    handles,
  );
  // Show, on an agent's ask: its pane in Godview by the head's one reveal (TH-2, `reveal-run.ts`), its board row read at
  // the press. One it cannot show — not running, its terminal not on this desktop's floor, or a deck that could not —
  // is said in Jump to's words; shown, it says nothing (CP-3)
  const showAsk = useCallback(
    (item: NeedsItem) => {
      const id = item.from.session;
      if (id === undefined) return;
      void revealRun(boardRowNow(id), runs).then((outcome) => {
        if (outcome.state !== "jumped") sayOnLine(jumpNote(outcome));
      });
    },
    [runs],
  );

  // TH-1 — the shown spark's record, read through the window's own ticket while Chat is the view (the latest
  // conversation, or every one once "Earlier conversations" is pressed, for the window's life), with this window's
  // sends the record does not show yet; a send the record shows is the record's, and its bubble is let go.
  // HR-V5 (2026-11-27; DESIGN.md §8 "The spark's transcript", reversed 2026-11-26) — the record is VibeField's own
  // facts and the thread's spine; the conversation itself is read from History's service by the shared view, over the
  // chain the spine names, through the thread's own ports (`ThreadConversationMount`, the thread's chunk).
  const record = useSparkTranscript(onScreen, transcripts, onScreen !== null && kept.whole);
  // in another view nothing is read, and the thread keeps what it last drew (so it neither flashes nor loses its
  // scroll when Chat shows again)
  const lastRecord = useRef<{ readonly spark: SparkId; readonly record: TranscriptReading } | null>(
    null,
  );
  if (record !== null && onScreen !== null) lastRecord.current = { spark: onScreen, record };
  const held = lastRecord.current;
  const drawn = record ?? (held !== null && held.spark === shownId ? held.record : READING);
  const pending = usePendingSays(shownId ?? null);
  useEffect(() => {
    if (onScreen === null || record === null) return;
    const said = saidRequestsOf(record);
    if (said.size > 0) letGoPendingSays(onScreen, said);
  }, [onScreen, record]);
  const live = shown?.run?.alive === true ? shown.run.runtimeRunId : null;
  const spine = useMemo(() => threadSpineOf(drawn, kept.whole, live), [drawn, kept.whole, live]);
  const facts = useMemo(
    () =>
      shown === undefined ? [] : threadFactsOf({ entry: shown, reading: drawn, spine, pending }),
    [shown, drawn, spine, pending],
  );
  // the thread's own ports over the window's client, made once; in the packaged app they push their grants to the
  // video door (S19.5, `thread-media.ts`), elsewhere a video is History's tile
  const ports = useMemo(
    () => thread ?? windowThreadPorts(runs, () => ({ media: threadMediaDoor() })),
    [thread, runs],
  );

  // SP-1e2 — each crew's card under its act line (DESIGN.md §8 "Chat's crew card"): the shown spark's crews, read on
  // their own door while Chat is the view (in another view the thread keeps the cards it last drew, as it keeps its
  // lines), with the board's rows and @'s handles. A member the board has held and no longer holds is Ended; one it
  // has not held yet is Starting, since its start can reach the record before its row reaches the board. The runs
  // seen are crew members only, so the set grows by the crews' members alone.
  const crewsRead = useSparkCrews(onScreen, crews ?? null);
  const lastCrews = useRef<{ readonly spark: SparkId; readonly reading: CrewsReading } | null>(
    null,
  );
  if (crewsRead !== null && onScreen !== null)
    lastCrews.current = { spark: onScreen, reading: crewsRead };
  const crewsHeld = lastCrews.current;
  const crewsDrawn =
    crewsRead ??
    (crewsHeld !== null && crewsHeld.spark === shownId ? crewsHeld.reading : CREWS_READING);
  const seenRuns = useRef(new Set<string>());
  if (Array.isArray(rows))
    for (const row of rows)
      if (row.origin?.crew !== undefined) seenRuns.current.add(row.runtimeRunId);
  const crewIds = useMemo(
    () => facts.flatMap((fact) => (fact.kind === "act" && fact.crew !== null ? [fact.crew] : [])),
    [facts],
  );

  // SP-1e4 — a crew card's Stop all and Pause all (DESIGN.md §8 "Chat's crew card", "The crew's acts"). Each sends
  // once to each member it takes (`CrewCard.acts`, of the card as drawn at the press), never to the spark's own run.
  // Stop all ends a member as a pane's Stop agent does, `terminal.terminate` on its floor session, which fieldd's runs
  // name at the press (`agent.list`, read once, by Jump to's rule: item 187's road, since the board's terminal join is
  // withheld while this desktop's terminal doors are off the tailnet). Its row says "Stopping agent…" from the press
  // until it reads Ended, this window's alone; a member stopping is never sent again (the ref is the guard, the state
  // draws it). Pause all pauses each Working member's turn by the head's own `pauseTurn`, once for the turn it was
  // pressed in (the ref keeps that turn, read from the board at the press); what came of it is fieldd's record on the
  // board's row. A refused member may be sent again by a later press. The first refusal of a press is its card's line,
  // until the next press of either act.
  const stopper = useSparkStopper();
  const [stopping, setStopping] = useState<ReadonlySet<string>>(() => new Set());
  const stoppingNow = useRef(new Set<string>());
  const pausedTurns = useRef(new Map<string, string>());
  const [crewRefusal, setCrewRefusal] = useState<CrewActRefusal | null>(null);
  const crewPresses = useRef(0);
  const stopAll = useCallback(
    async (door: SparkStopper, card: CrewCard): Promise<void> => {
      const press = ++crewPresses.current;
      setCrewRefusal(null);
      const members = card.acts.stop.filter((id) => !stoppingNow.current.has(id));
      if (members.length === 0) return;
      for (const id of members) stoppingNow.current.add(id);
      setStopping(new Set(stoppingNow.current));
      const listed = await readRunRows(runs);
      const outcomes = await Promise.all(
        members.map(async (id) => ({ id, why: await stopMember(door, listed, id) })),
      );
      const refused = outcomes.flatMap(({ id, why }) => (why === null ? [] : [{ id, why }]));
      for (const { id } of refused) stoppingNow.current.delete(id);
      if (refused.length > 0) setStopping(new Set(stoppingNow.current));
      const first = refused[0];
      if (first !== undefined && press === crewPresses.current) {
        setCrewRefusal({
          crew: card.id,
          words: CREW_WORDS.couldntStop(nameIn(card, first.id), first.why),
        });
      }
    },
    [runs],
  );
  const pauseAll = useCallback(async (door: SparkPauser, card: CrewCard): Promise<void> => {
    const press = ++crewPresses.current;
    setCrewRefusal(null);
    // each member's turn is read from the board at the press: one already sent for this turn is passed over
    const members = card.acts.pause.flatMap((id) => {
      const row = boardRowNow(id);
      if (row === null || !row.alive || row.status !== "working") return [];
      return pausedTurns.current.get(id) === row.statusSince ? [] : [{ id, turn: row.statusSince }];
    });
    for (const { id, turn } of members) pausedTurns.current.set(id, turn);
    const outcomes = await Promise.all(
      members.map(async ({ id }) => ({ id, outcome: await pauseTurn(door, id) })),
    );
    const refused = outcomes.flatMap(({ id, outcome }) =>
      outcome.state === "refused" ? [{ id, why: outcome.reason }] : [],
    );
    for (const { id } of refused) pausedTurns.current.delete(id);
    const first = refused[0];
    if (first !== undefined && press === crewPresses.current) {
      setCrewRefusal({
        crew: card.id,
        words: CREW_WORDS.couldntPause(nameIn(card, first.id), first.why),
      });
    }
  }, []);

  const cards = useMemo(
    () =>
      crewCardsOf({
        crews: crewIds,
        reading: crewsDrawn,
        rows,
        handles,
        name: shown?.spark.name ?? "",
        asleep: shown !== undefined && !shown.awake,
        seen: seenRuns.current,
        acts: { stopping, refusal: crewRefusal },
      }),
    [crewIds, crewsDrawn, rows, handles, shown, stopping, crewRefusal],
  );
  // a row pressed: that member's pane in Godview by the one reveal (TH-2), its board row read at the press; the note
  // says what came of it, as Jump to's does. While it runs the row waits: the ref is the guard, the state draws it.
  const [revealing, setRevealing] = useState<ReadonlySet<string>>(() => new Set());
  const revealingNow = useRef(new Set<string>());
  const revealMember = useCallback(
    async (runtimeRunId: string): Promise<void> => {
      if (revealingNow.current.has(runtimeRunId)) return;
      revealingNow.current.add(runtimeRunId);
      setRevealing(new Set(revealingNow.current));
      try {
        sayOnLine(jumpNote(await revealRun(boardRowNow(runtimeRunId), runs)));
      } finally {
        revealingNow.current.delete(runtimeRunId);
        setRevealing(new Set(revealingNow.current));
      }
    },
    [runs],
  );
  const openGodview = useCallback(() => void requestView("godview"), []);

  const faceSeed = shown?.spark.face.seed;
  const faceStatus = shown?.status;
  const shownFace = useMemo(
    () =>
      faceSeed === undefined || faceStatus === undefined
        ? null
        : { seed: faceSeed, status: faceStatus },
    [faceSeed, faceStatus],
  );
  const flow =
    shown === undefined || shownFace === null ? undefined : drawn.state !== "ready" ? (
      // the record is first read, or can't be: said centred in the flow, as Chat's other honest lines are
      <ThreadRecordLine name={shown.spark.name} reading={drawn} />
    ) : (
      threadOver(historyFeed, (history, restartHistory) => (
        <ThreadConversationMount
          key={shown.spark.id}
          sessionPort={ports.sessionPort}
          assets={ports.assets}
          entry={shown}
          reading={drawn}
          spine={spine}
          facts={facts}
          now={now}
          face={shownFace}
          starters={starters.starters}
          startersHeld={starters.state === "reading"}
          sending={kept.held}
          {...(doors === null
            ? {}
            : { onStarter: (words: string) => void startThread(shown, doors, words) })}
          onEarlier={() => askWhole(shown.spark.id)}
          working={sparkWorking(shown)}
          crews={cards}
          onCrewRow={(runtimeRunId) => void revealMember(runtimeRunId)}
          onOpenGodview={openGodview}
          {...(pauser === null
            ? {}
            : { onPauseAll: (card: CrewCard) => void pauseAll(pauser, card) })}
          {...(stopper === null
            ? {}
            : { onStopAll: (card: CrewCard) => void stopAll(stopper, card) })}
          revealing={revealing}
          history={history}
          onRestartHistory={restartHistory}
        />
      ))
    );
  // the composer stands under every thread, awake or not: Send wakes the spark (no feed, no wake and no say: none is
  // drawn)
  const composer =
    shown === undefined || doors === null ? undefined : (
      <ChatComposer
        key={shown.spark.id}
        entry={shown}
        active={active}
        parked={kept.draft}
        onPark={(next) => parkDraft(shown.spark.id, next)}
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        profiles={profiles}
        port={port}
        send={(message, stills, carried) => sendIntoThread(shown, doors, message, stills, carried)}
        threadSending={kept.held}
        takeKeyboard={draftKeyboard}
      />
    );
  const footItems = footItemsOf(needs.card);
  // the night's acts: New spark and a first job open the line's create, the New spark sheet, a job carried (ES-2)
  const empty = night ? (
    <ChatEmptyView
      agents={nightAgents}
      jobs={starters.starters}
      held={starters.state === "reading"}
      keys={keys}
      active={active}
      onNewSpark={() => {
        onFirstJob?.(null);
        onSurfaceChange("new-spark");
      }}
      onJob={(job) => {
        onFirstJob?.(job);
        onSurfaceChange("new-spark");
      }}
      onAgents={onOpenAgents}
    />
  ) : undefined;
  return (
    <ChatPanelView
      reading={reading}
      chosen={chosen}
      now={now}
      marks={marks}
      act={kept.act}
      onChoose={setChosen}
      {...(open === null
        ? {}
        : { onWake: (entry: SparkEntry) => void wakeThread(entry.spark.id, open) })}
      onJump={(entry) => void jump(entry)}
      jumping={shown !== undefined && jumping.has(shown.spark.id)}
      {...(pauser === null ? {} : { onPause: (entry: SparkEntry) => void pause(pauser, entry) })}
      pause={shown === undefined ? NO_PAUSE : (pauses.get(shown.spark.id) ?? NO_PAUSE)}
      onMakeCard={(entry, from) => {
        dealSession(sparkCardSession(entry), sparkCardOrigin(entry), from);
      }}
      {...(flow === undefined ? {} : { flow })}
      items={footItems}
      sending={kept.held}
      onAnswer={needs.answer}
      onShowAsk={showAsk}
      cardRef={needs.cardRef}
      {...(composer === undefined ? {} : { composer })}
      {...(empty === undefined ? {} : { empty })}
    />
  );
}

/** The thread under the window's History status reader where one is given (`ThreadHistoryFeed`), else as nothing heard
 * of it. */
function threadOver(
  Feed: ThreadHistoryFeedLike | undefined,
  thread: (history: ThreadHistory, restart: (() => Promise<void>) | undefined) => ReactElement,
): ReactElement {
  return Feed === undefined ? thread(null, undefined) : <Feed>{thread}</Feed>;
}

/** SP-1e4 — end one crew member for Stop all: null when fieldd took it (`terminated: false` is a session already gone,
 * the end Stop all asks for), else why not. Its floor session is the one fieldd's runs name (`runs`, `agent.list` as
 * read at the press, null when fieldd could not answer), by the rule both Jump tos read (`floorRunOf`). A refusal is
 * fieldd's words, or the error of a daemon that could not be reached. */
async function stopMember(
  stopper: SparkStopper,
  runs: readonly unknown[] | null,
  runtimeRunId: string,
): Promise<string | null> {
  if (runs === null) return RUNS_UNREAD;
  const floor = floorRunOf(runs, runtimeRunId);
  if (floor === null) return CREW_WORDS.noTerminal;
  try {
    await stopper(floor.floorSessionId);
    return null;
  } catch (cause) {
    const log = getRendererLogger().child({ component: "chat" });
    log.error("renderer.chat.stop_failed", "Stop all could not end a member", cause, {
      runtimeRunId,
      sessionId: floor.floorSessionId,
    });
    return cause instanceof Error ? cause.message : String(cause);
  }
}

/** SP-1e4 — a member's name as `card` drew it, for a refusal's words. */
function nameIn(card: CrewCard, runtimeRunId: string): string {
  return card.rows.find((row) => row.runtimeRunId === runtimeRunId)?.name ?? runtimeRunId;
}
