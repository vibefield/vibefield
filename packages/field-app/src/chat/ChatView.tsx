import type { SparkId } from "@vibefield/contracts";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyedCallClient } from "../forwarded-call";
import { dealSession } from "../frame/cards/cards-sources";
import type { FrameSurface } from "../frame/frame-surface";
import { jumpNote, sayOnLine } from "../frame/line-door";
import { letGoSmallChat, useSmallChat } from "../frame/sparks/small-chat";
import type { ViewKeys } from "../frame/views";
import type { ComposerPort } from "./ChatComposer";
import { ChatEmptyView } from "./ChatEmptyView";
import { ChatPanelView, shownOf } from "./ChatPanelView";
import { useChatClock } from "./chat-clock";
import type { CrewsDoor } from "./crews-port";
import {
  NO_PAUSE,
  type PauseAct,
  pauseTurn,
  type SparkPauser,
  standingPause,
  turnOf,
} from "./head-act";
import { type NightAgentsDoor, nightProviders, useNightAgents } from "./night-agents";
import { sayPinOnLine, usePinAct } from "./pin-act";
import { revealRun } from "./reveal-run";
import { sparkCardOrigin, sparkCardSession } from "./spark-card";
import type { SparkEntry } from "./spark-status";
import { useSparkThread } from "./spark-thread";
import {
  sparkEntryNow,
  takeFirstJob,
  useBoardRows,
  useChooseRequest,
  useSparkOpener,
  useSparkPauser,
  useSparkSayer,
  useSparksReading,
  useThreadMarks,
} from "./sparks-feed";
import { startersOf } from "./starters";
import { startThread, wakeThread } from "./thread-acts";
import type { ThreadHistoryFeedLike } from "./thread-history";
import { type Starter, sparkIsNew } from "./thread-items";
import { useThreadAct } from "./thread-keep";
import { useThreadPlace } from "./thread-place";
import type { ThreadPortsLike } from "./thread-ports";
import type { TranscriptDoor } from "./transcript-port";

// CHAT, THE CONTROLLER (SP-1b, SP-1d, TH-1; DESIGN.md §8 "Chat's list", "Chat's thread", the head's act). It draws the
// window's one feed (`sparks-feed.ts`, which the frame's host starts for the window's life, so Chat's cell hears a
// spark that needs you from any view), holds the chosen spark (the newest when Chat first shows one, kept until another
// is chosen), draws each row's mark as the feed keeps it, and runs the head's acts: Wake, through the feed's one wake
// (`thread-acts.ts`); Jump to, the spark's own session in Godview by Jump to's path, its row read at the press
// (`reveal-run.ts`, which the card's Show goes through too); Pause current turn, `agent.pause` once through the
// feed (`head-act.ts`), each Pause kept for the turn it was pressed in; and Pin or Unpin (`pin-act.ts`, SA-7, 2026-12-24),
// the one act the head of a chat over another view has too. Everything under the head, the conversation,
// the needs-you card and the composer, is the thread's own controller's (`useSparkThread`, SA-7, 2026-12-24: cut out of
// this one, so that a chat over another view draws the same thread). What Chat chose is this view's alone.
// One thread is mounted in the window at a time (SA-7; DESIGN.md §8 "A spark's chat, over any view"): this view's, until a
// small chat stands over another one (`small-chat.ts`); then that one's, until Chat shows and takes it. All of it takes a
// card for the composer in it, wherever it stands (`thread-place.ts`).
// Since track ES, with no spark the panel is the night (`ChatEmptyView`): it reads which agents here can be a spark
// while the night stands (`useNightAgents`), and its New spark and first jobs open the New spark sheet, the line's
// create; Open Agents settings is the window's (`onOpenAgents`). ES-2: a first job is handed to the frame as the sheet
// opens (`onFirstJob`, the frame's hold), and a hatched spark's job, handed back with its choice, is sent here once as
// Send sends, as soon as its row is read with a session.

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
  // SP-1c — a spark just hatched from the sheet is the one Chat shows. One asked for before Chat was first drawn is shown
  // from the first render (SA-7, 2026-12-24): another drawn for one commit would be read
  const request = useChooseRequest();
  const [chosen, setChosen] = useState<SparkId | null>(request?.spark ?? null);
  /** The spark whose message is to have the caret, as soon as it stands. */
  const caretFor = useRef<SparkId | null>(null);
  useEffect(() => {
    if (request === null) return;
    setChosen(request.spark);
    if (request.byHand) caretFor.current = request.spark;
  }, [request]);
  const now = useChatClock(active);

  const open = useSparkOpener();
  const sayer = useSparkSayer();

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
  // only after the hatch; it is sent here as Send sends, once (`takeFirstJob`), as soon as the spark's row is read with
  // a session
  useEffect(() => {
    if (request === null || reading.state !== "ready" || open === null || sayer === null) return;
    for (const entry of reading.entries) {
      const job = takeFirstJob(entry.spark.id);
      if (job !== null) void startThread(entry, { open, say: sayer }, job);
    }
  }, [open, reading, request, sayer]);

  // SA-7 (2026-12-24) — Chat shown while a small chat is open takes its thread in this render, never in an effect: Chat
  // would draw its own last thread for one commit first, and a thread drawn is a thread read
  const small = useSmallChat();
  const handed = active && small?.open === true ? small.spark : null;
  // and with the thread its keyboard, read while the small chat still stands: what you go on typing is in the same message
  if (handed !== null && document.activeElement?.closest(".vf-small-chat-glass"))
    caretFor.current = handed;
  const wanted = handed ?? chosen;
  // One the list does not hold yet, just hatched or asked for by a small chat that still waits for its row, leaves the
  // thread where it stood: the newest drawn in its place would be read
  const stood = useRef<SparkId | null>(null);
  const entries = reading.state === "ready" ? reading.entries : [];
  const held = wanted === null || entries.some((entry) => entry.spark.id === wanted);
  const shown = shownOf(entries, held ? wanted : stood.current);
  // A chosen spark that leaves the list is let go (SA-7, 2026-12-24), and the newest is taken as on Chat's first show.
  // The list is heard as it changes, so a spark is seen as it is born, and is gone again when its first session doesn't
  // start: were its id kept, it would take the thread from under what you type if it came back. One chosen before the
  // list holds it, as a hatch's is, is waited for.
  const listed = useRef<SparkId | null>(null);
  useEffect(() => {
    if (chosen === null || reading.state !== "ready") return;
    if (reading.entries.some((entry) => entry.spark.id === chosen)) listed.current = chosen;
    else if (listed.current === chosen) {
      setChosen((current) => (current === chosen ? null : current));
    }
  }, [chosen, reading]);
  // Chat opens on the newest spark and keeps it until another is chosen (DESIGN.md §8 "Chat's list", the thread it
  // shows): a spark whose activity is newer moves up the list, and never takes the thread.
  // A hatch's choice asked in the same pass stands (the updater keeps what was chosen first).
  const shownId = shown?.spark.id;
  useEffect(() => {
    stood.current = shownId ?? null;
  }, [shownId]);
  useEffect(() => {
    if (active && chosen === null && shownId !== undefined) {
      setChosen((current) => current ?? shownId);
    }
  }, [active, chosen, shownId]);
  // What was handed over becomes Chat's own choice, and only then is the small chat let go, so no commit has neither. One
  // folded into its star is let go as well, Chat keeping its own thread: leaving Chat brings nothing back.
  useEffect(() => {
    if (!active || small === null) return;
    if (handed !== null && chosen !== handed) setChosen(handed);
    else letGoSmallChat();
  }, [active, small, handed, chosen]);
  // while a small chat stands over another view the window's one mounted thread is that one's
  const mounted = active || small === null;
  const marks = useThreadMarks();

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

  // the shown spark's thread, under its head
  const [takeKeyboard, setTakeKeyboard] = useState(0);
  const body = useSparkThread({
    entry: mounted ? shown : undefined,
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
    takeKeyboard,
  });
  // A composer never takes the keyboard as it mounts, so it is asked to after
  const writable = active && body.composer !== undefined;
  useEffect(() => {
    if (!writable || shownId === undefined || caretFor.current !== shownId) return;
    caretFor.current = null;
    setTakeKeyboard((count) => count + 1);
  });
  const act = useThreadAct(shownId ?? null);
  // Pin or Unpin, in the head (SA-7, 2026-12-24): the head has no room for a sentence more, so why a spark could not be
  // pinned is said on the status line
  const { pinned, onPin } = usePinAct(shown?.spark, (words) => {
    if (words !== null && shownId !== undefined) sayPinOnLine(shownId, words);
  });
  useThreadPlace(active);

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
      chosen={shownId ?? null}
      now={now}
      marks={marks}
      act={act}
      onChoose={setChosen}
      {...(open === null
        ? {}
        : { onWake: (entry: SparkEntry) => void wakeThread(entry.spark.id, open) })}
      onJump={(entry) => void jump(entry)}
      jumping={shown !== undefined && jumping.has(shown.spark.id)}
      {...(pauser === null ? {} : { onPause: (entry: SparkEntry) => void pause(pauser, entry) })}
      pause={shown === undefined ? NO_PAUSE : (pauses.get(shown.spark.id) ?? NO_PAUSE)}
      pinned={pinned}
      onPin={onPin}
      onMakeCard={(entry, from) => {
        dealSession(sparkCardSession(entry), sparkCardOrigin(entry), from);
      }}
      {...body}
      {...(empty === undefined ? {} : { empty })}
    />
  );
}
