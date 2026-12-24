import type { NeedsItem, SparkId } from "@vibefield/contracts";
import {
  type ReactElement,
  type Ref,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "../field/desk/bar/bar-motion";
import type { KeyedCallClient } from "../forwarded-call";
import type { FrameSurface } from "../frame/frame-surface";
import { jumpNote, sayOnLine } from "../frame/line-door";
import { sayStatus } from "../frame/status-line";
import { requestView } from "../frame/view-state";
import { floorRunOf, RUNS_UNREAD, readRunRows } from "../history/jump";
import { getRendererLogger } from "../logging";
import { NO_HANDLES, sessionHandlesOf } from "./at-rows";
import { ChatComposer, type ComposerPort } from "./ChatComposer";
import { CREW_WORDS, type CrewActRefusal, type CrewCard, crewCardsOf } from "./crew-card";
import { CREWS_READING, type CrewsDoor, type CrewsReading, useSparkCrews } from "./crews-port";
import { pauseTurn, type SparkPauser } from "./head-act";
import { useNeedsCard } from "./needs-card-stand";
import { letGoPendingSays, usePendingSays } from "./pending-says";
import { useProfileSets } from "./profile-sets";
import { revealRun } from "./reveal-run";
import type { SparkEntry } from "./spark-status";
import {
  boardRowNow,
  type SparkStopper,
  showThread,
  threadOnScreen,
  useBoardRows,
  useNeedsAnswerer,
  useSparkOpener,
  useSparkPauser,
  useSparkSayer,
  useSparkStopper,
} from "./sparks-feed";
import type { StartersReading } from "./starters";
import { sendIntoThread, startThread, type ThreadDoors } from "./thread-acts";
import { ThreadConversationMount, ThreadRecordLine } from "./thread-chunk";
import { sparkWorking, threadFactsOf } from "./thread-facts";
import type { ThreadHistory, ThreadHistoryFeedLike } from "./thread-history";
import { footItemsOf, type ThreadItem } from "./thread-items";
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

// A SPARK'S THREAD, UNDER ITS HEAD (SP-1d, TH-1, HR-V5; DESIGN.md §8 "Chat's thread", "Chat's composer", "A spark's
// chat, over any view"). The controller of all that stands under a thread's head, for whoever draws the head and the box
// (SA-7, 2026-12-24: cut out of `ChatView`, which stays Chat's, so that a chat over another view draws the same
// thread). The host hands it a spark, whether its thread is on screen, and the window's doors, and draws what it
// answers in `ThreadBodyView`; with no spark there is no conversation, no composer and no record read. What the thread
// keeps is not here (`thread-keep.ts`), nor are its acts (`thread-acts.ts`), so it goes on wherever it is drawn next.
// One place at a time draws a spark's thread, and a hand-over changes both places in one commit. Nothing here stops a
// second: two composers would stand on one draft, where what is typed in one can be lost to the other's copy of it, and
// two conversations on the window's one port (`thread-ports.ts`), where the second to open a session ends the first
// one's lease on it.
// It draws the spark's conversation, read from History's service by the shared view (`ThreadConversationMount`, the
// thread's chunk) over the chain the record's spine names (`threadSpineOf`), with VibeField's own facts in its places
// (`threadFactsOf`). The record, read through the window's own ticket (`useSparkTranscript`; the earlier conversations
// once asked for), is read for those facts and the spine alone, with this window's sends it does not show yet
// (`usePendingSays`, let go as it shows them). It stands the needs-you card (CP-3, `useNeedsCard`): its acts answered
// through the feed (`needs.answer`, by their place), an agent's ask shown in its pane by Jump to's path. It mounts the
// composer (`ChatComposer`) under every thread, awake or not, and a starter pressed in the flow's hello is sent as Send
// sends. It tells the feed which thread is on screen, so opening a thread reads it. It reads the Agent Profiles once
// for every thread (`useProfileSets`: on the host's first show, and again as @ opens) and hands the reading to the
// composer's @; with the board's rows it numbers the thread's sessions as @ does (`sessionHandlesOf`), and its card
// names them so. Since SP-1e4 (2026-11-19) it runs a crew card's Stop all and Pause all through the feed
// (`terminal.terminate`, `agent.pause`), with the Stop all presses it holds and a press's refusal handed to the card
// (`crewCardsOf`).
// *Amended 2026-11-27 (HR-V5; DESIGN.md §8 "The spark's transcript", reversed 2026-11-26):* it drew the conversation
// from the record (`ThreadFlowView` over `transcriptItemsOf`).
// *Amended 2026-11-05 (TH-1, the pane leaves Chat):* it mounted the shown spark's own pane while it was awake
// (`SparkPane`), stood the hello over it while the thread was quiet (`threadItemsOf`), and kept which threads' hello
// had left. They are in git.

export interface SparkThreadProps {
  /** the spark whose thread it is; none, nothing is mounted here */
  readonly entry: SparkEntry | undefined;
  /** the thread is on screen: it is read, its marks go, and its composer is a place for cards */
  readonly active: boolean;
  /** the clock the thread's times are said by, epoch ms */
  readonly now: number;
  /** the hello's starters, as the host reads them (`starters.ts`; Chat's night takes the one reading too) */
  readonly starters: StartersReading;
  /** the frame's open surface, from its one owner (@'s list is `at`) */
  readonly surface: FrameSurface | null;
  readonly onSurfaceChange: (next: FrameSurface | null) => void;
  /** what @'s rows read: the Agent Profiles fieldd offers, read here, and an agent's own picker, the composer's
   * (`ComposerPort`; its agents are said by the catalog's labels, so `agent.providers` is not read) */
  readonly port: ComposerPort;
  /** the window's door to its sparks' transcripts (`transcriptDoorOver`): fieldd's ticket, the worker's socket */
  readonly transcripts: TranscriptDoor;
  /** HR-V5 — the thread's own ports to History's service (`thread-ports.ts`); absent, the window's over `runs` */
  readonly thread?: ThreadPortsLike | undefined;
  /** SP-1e2 — the window's door to the spark's crews (`crewsDoorOver`); absent: no crew card is drawn */
  readonly crews?: CrewsDoor | undefined;
  /** item 187 — the window's door to fieldd's runs (`agent.list`, whole for this desktop's windows): where a run's
   * terminal is, read once at the press by the card's Show, a crew member's reveal and Stop all */
  readonly runs: KeyedCallClient;
  /** the reader of the window's History status where the thread is mounted (`ThreadHistoryFeed`, the window's): a
   * thread with no session held says History's service is not serving (prf-9's mend, 2026-11-30). Read here, never at
   * the window's root, and folded, so a status frame redraws the thread's state alone (2026-11-30); absent, it is
   * not heard */
  readonly historyFeed?: ThreadHistoryFeedLike | undefined;
  /** counted: the draft takes the caret each time it moves, as when a chat is opened by hand */
  readonly takeKeyboard?: number | undefined;
}

/** What stands under the head, for `ThreadBodyView`; and what the head has to know. */
export interface SparkThreadParts {
  /** the conversation, or the line in its place; none with no spark */
  readonly flow: ReactElement | undefined;
  readonly items: readonly ThreadItem[];
  readonly onAnswer: (item: NeedsItem, choice: number) => void;
  readonly onShowAsk: (item: NeedsItem) => void;
  readonly cardRef: Ref<HTMLDivElement>;
  readonly composer: ReactElement | undefined;
  /** an act holds the thread: a head's Wake waits */
  readonly sending: boolean;
}

export function useSparkThread({
  entry,
  active,
  now,
  starters,
  surface,
  onSurfaceChange,
  port,
  transcripts,
  thread,
  crews,
  runs,
  historyFeed,
  takeKeyboard = 0,
}: SparkThreadProps): SparkThreadParts {
  const spark = entry?.spark;
  const sparkId = spark?.id ?? null;
  // The thread on screen (DESIGN.md §8 "Chat's list", Needs you): this one while its host shows it, and none in another
  // view, nor once the host is gone. Opening it reads it. Only what was said here is taken back: by then another host
  // may have said its own.
  const onScreen = active ? sparkId : null;
  useEffect(() => {
    if (onScreen === null) return;
    showThread(onScreen);
    return () => {
      if (threadOnScreen() === onScreen) showThread(null);
    };
  }, [onScreen]);

  // what the thread keeps, wherever it is drawn: its draft, whether its earlier conversations were asked for, and
  // whether an act holds it
  const kept = useThreadKept(sparkId);
  const open = useSparkOpener();
  const sayer = useSparkSayer();
  const doors: ThreadDoors | null = open === null || sayer === null ? null : { open, say: sayer };

  // the Agent Profiles, read once for every thread's @ (on the host's first show, and again as @ opens)
  const profiles = useProfileSets(port, active);
  const rows = useBoardRows();
  const handles = useMemo(
    () => (spark === undefined ? NO_HANDLES : sessionHandlesOf(spark, rows, profiles.sets)),
    [spark, rows, profiles.sets],
  );

  // CP-3 — the needs-you card the thread stands, answered through the feed; a card that leaves holding the keyboard,
  // with none to take its place, hands it to the draft. It names a session as the thread's @ does (track CO, the
  // handle): @'s handles for the spark, on the board's rows and the one reading of the profiles.
  const answerer = useNeedsAnswerer();
  const reduced = useReducedMotion();
  const [draftKeyboard, setDraftKeyboard] = useState(0);
  const needs = useNeedsCard(
    entry,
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

  // TH-1 — the spark's record, read through the window's own ticket while the thread is on screen (the latest
  // conversation, or every one once "Earlier conversations" is pressed, for the window's life), with this window's
  // sends the record does not show yet; a send the record shows is the record's, and its bubble is let go.
  // HR-V5 (2026-11-27; DESIGN.md §8 "The spark's transcript", reversed 2026-11-26) — the record is VibeField's own
  // facts and the thread's spine; the conversation itself is read from History's service by the shared view, over the
  // chain the spine names, through the thread's own ports (`ThreadConversationMount`, the thread's chunk).
  const record = useSparkTranscript(onScreen, transcripts, onScreen !== null && kept.whole);
  // off screen nothing is read, and the thread keeps what it last drew (so it neither flashes nor loses its scroll
  // when it shows again)
  const lastRecord = useRef<{ readonly spark: SparkId; readonly record: TranscriptReading } | null>(
    null,
  );
  if (record !== null && onScreen !== null) lastRecord.current = { spark: onScreen, record };
  const held = lastRecord.current;
  const drawn = record ?? (held !== null && held.spark === sparkId ? held.record : READING);
  const pending = usePendingSays(sparkId);
  useEffect(() => {
    if (onScreen === null || record === null) return;
    const said = saidRequestsOf(record);
    if (said.size > 0) letGoPendingSays(onScreen, said);
  }, [onScreen, record]);
  const live = entry?.run?.alive === true ? entry.run.runtimeRunId : null;
  const spine = useMemo(() => threadSpineOf(drawn, kept.whole, live), [drawn, kept.whole, live]);
  const facts = useMemo(
    () => (entry === undefined ? [] : threadFactsOf({ entry, reading: drawn, spine, pending })),
    [entry, drawn, spine, pending],
  );
  // the thread's own ports over the window's client, made once; in the packaged app they push their grants to the
  // video door (S19.5, `thread-media.ts`), elsewhere a video is History's tile
  const ports = useMemo(
    () => thread ?? windowThreadPorts(runs, () => ({ media: threadMediaDoor() })),
    [thread, runs],
  );

  // SP-1e2 — each crew's card under its act line (DESIGN.md §8 "Chat's crew card"): the spark's crews, read on their
  // own door while the thread is on screen (off it the thread keeps the cards it last drew, as it keeps its lines),
  // with the board's rows and @'s handles. A member the board has held and no longer holds is Ended; one it has not
  // held yet is Starting, since its start can reach the record before its row reaches the board. The runs seen are
  // crew members only, so the set grows by the crews' members alone.
  const crewsRead = useSparkCrews(onScreen, crews ?? null);
  const lastCrews = useRef<{ readonly spark: SparkId; readonly reading: CrewsReading } | null>(
    null,
  );
  if (crewsRead !== null && onScreen !== null)
    lastCrews.current = { spark: onScreen, reading: crewsRead };
  const crewsHeld = lastCrews.current;
  const crewsDrawn =
    crewsRead ??
    (crewsHeld !== null && crewsHeld.spark === sparkId ? crewsHeld.reading : CREWS_READING);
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
  const pauser = useSparkPauser();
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
        name: entry?.spark.name ?? "",
        asleep: entry !== undefined && !entry.awake,
        seen: seenRuns.current,
        acts: { stopping, refusal: crewRefusal },
      }),
    [crewIds, crewsDrawn, rows, handles, entry, stopping, crewRefusal],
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

  const faceSeed = spark?.face.seed;
  const faceStatus = entry?.status;
  const face = useMemo(
    () =>
      faceSeed === undefined || faceStatus === undefined
        ? null
        : { seed: faceSeed, status: faceStatus },
    [faceSeed, faceStatus],
  );
  const flow =
    entry === undefined || face === null ? undefined : drawn.state !== "ready" ? (
      // the record is first read, or can't be: said centred in the flow, as Chat's other honest lines are
      <ThreadRecordLine name={entry.spark.name} reading={drawn} />
    ) : (
      threadOver(historyFeed, (history, restartHistory) => (
        <ThreadConversationMount
          key={entry.spark.id}
          sessionPort={ports.sessionPort}
          assets={ports.assets}
          entry={entry}
          reading={drawn}
          spine={spine}
          facts={facts}
          now={now}
          face={face}
          starters={starters.starters}
          startersHeld={starters.state === "reading"}
          sending={kept.held}
          {...(doors === null
            ? {}
            : { onStarter: (words: string) => void startThread(entry, doors, words) })}
          onEarlier={() => askWhole(entry.spark.id)}
          working={sparkWorking(entry)}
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
    entry === undefined || doors === null ? undefined : (
      <ChatComposer
        key={entry.spark.id}
        entry={entry}
        active={active}
        parked={kept.draft}
        onPark={(next) => parkDraft(entry.spark.id, next)}
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        profiles={profiles}
        port={port}
        send={(message, stills, carried) => sendIntoThread(entry, doors, message, stills, carried)}
        threadSending={kept.held}
        takeKeyboard={draftKeyboard + takeKeyboard}
      />
    );
  return {
    flow,
    items: footItemsOf(needs.card),
    onAnswer: needs.answer,
    onShowAsk: showAsk,
    cardRef: needs.cardRef,
    composer,
    sending: kept.held,
  };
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
