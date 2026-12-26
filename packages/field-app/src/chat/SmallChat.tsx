import type { SparkId } from "@vibefield/contracts";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import type { KeyedCallClient } from "../forwarded-call";
import type { FrameSurface } from "../frame/frame-surface";
import { letGoSmallChat } from "../frame/sparks/small-chat";
import type { ComposerPort } from "./ChatComposer";
import { useChatClock } from "./chat-clock";
import type { CrewsDoor } from "./crews-port";
import { type NightAgentsDoor, nightProviders, useNightAgents } from "./night-agents";
import { sayPinOnLine, usePinAct } from "./pin-act";
import { SmallChatView } from "./SmallChatView";
import { pinsFull } from "./spark-pins";
import { useSparkThread } from "./spark-thread";
import { useBoardRows, useSparkPins, useSparksReading } from "./sparks-feed";
import { startersOf } from "./starters";
import type { ThreadHistoryFeedLike } from "./thread-history";
import { sparkIsNew } from "./thread-items";
import { useThreadPlace } from "./thread-place";
import type { ThreadPortsLike } from "./thread-ports";
import type { TranscriptDoor } from "./transcript-port";

// A SPARK'S CHAT OVER ANY VIEW, THE CONTROLLER (SA-7, 2026-12-24; DESIGN.md §8 "A spark's chat, over any view"). The frame
// mounts it in the box it opens (`frame/sparks`), one at a time, and never while Chat is the view: Chat draws the thread
// itself then. It reads the spark's entry off the window's one feed and stands Chat's own thread and composer under a
// smaller head (`useSparkThread`), so the half-written message, the act under way and the earlier conversations are the
// thread's, wherever it is drawn next. Its own are three small things: the caret, given to the draft once at each
// opening; what an act of the head came to; and that nothing plays or stands open in it while it is folded.
// Another spark takes this one's place in it, so it is never keyed by its spark. A spark the list held and no longer holds
// is let go, and the chat with it; one the list has not held yet is waited for in an empty box, since a spark made in
// another view opens its chat before its row is read. It never shows another spark instead.

export interface SmallChatProps {
  readonly spark: SparkId;
  /** open and in reach; false while folded: then nothing is on screen, nothing is read, and the draft stands */
  readonly active: boolean;
  /** in its star: on nobody's screen. Not so a chat that stands under Settings, which is not `active` either */
  readonly folded?: boolean | undefined;
  /** counted: each opening by hand moves it, and gives the draft the caret. A chat that opens by itself, as a spark just
   * made's does, moves nothing */
  readonly openings: number;
  // the window's doors, as Chat is handed them (`ChatView`)
  readonly port: ComposerPort;
  readonly transcripts: TranscriptDoor;
  readonly thread?: ThreadPortsLike | undefined;
  readonly crews?: CrewsDoor | undefined;
  readonly runs: KeyedCallClient;
  readonly agents?: NightAgentsDoor | undefined;
  readonly historyFeed?: ThreadHistoryFeedLike | undefined;
  readonly surface: FrameSurface | null;
  readonly onSurfaceChange: (next: FrameSurface | null) => void;
  readonly onMinimize: () => void;
  readonly onOpenInChat: () => void;
}

export function SmallChat({
  spark,
  active,
  folded = false,
  openings,
  port,
  transcripts,
  thread,
  crews,
  runs,
  agents,
  historyFeed,
  surface,
  onSurfaceChange,
  onMinimize,
  onOpenInChat,
}: SmallChatProps): ReactElement | null {
  const reading = useSparksReading();
  const entry =
    reading.state === "ready" ? reading.entries.find((each) => each.spark.id === spark) : undefined;
  const listed = useRef<SparkId | null>(null);
  useEffect(() => {
    if (reading.state !== "ready") return;
    if (entry !== undefined) listed.current = spark;
    else if (listed.current === spark) letGoSmallChat();
  }, [reading, entry, spark]);

  const now = useChatClock(active);
  // a spark that has said nothing yet greets you, its starters filled from this Mac as Chat fills them (ES-4)
  const hello = entry !== undefined && sparkIsNew(entry);
  const nightAgents = useNightAgents(agents, active && hello);
  const rows = useBoardRows();
  const starters = useMemo(
    () => startersOf({ agents: nightProviders(nightAgents), rows }),
    [nightAgents, rows],
  );

  const [takeKeyboard, setTakeKeyboard] = useState(0);
  const { sending, ...body } = useSparkThread({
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
    takeKeyboard,
  });
  // Opened by hand, the caret stands in the draft: once at each opening, as soon as there is a composer to hold it. A
  // composer never takes it as it mounts, so it is asked to after.
  const caretGiven = useRef(0);
  const writable = active && body.composer !== undefined;
  useEffect(() => {
    if (!writable || caretGiven.current === openings) return;
    caretGiven.current = openings;
    setTakeKeyboard((count) => count + 1);
  }, [writable, openings]);

  // What Pin came to stands in the status's place until the next act, of this head or of the thread. It is said of one
  // spark at one opening, so another spark, or this one opened again, never wears it. An answer that comes once the chat
  // is folded or turned to another spark is said on the status line, as a waiting card's is.
  const opening = `${spark} ${openings}`;
  const [said, setSaid] = useState<{
    readonly opening: string;
    readonly words: string;
    readonly full: boolean;
  } | null>(null);
  const standing = useRef<string | null>(null);
  useEffect(() => {
    standing.current = active ? opening : null;
    return () => {
      standing.current = null;
    };
  }, [active, opening]);
  const { pinned, onPin } = usePinAct(entry?.spark, (words, full) => {
    if (standing.current === opening) setSaid(words === null ? null : { opening, words, full });
    else if (words !== null) sayPinOnLine(spark, words);
  });
  useEffect(() => {
    if (sending) setSaid(null);
  }, [sending]);
  // That the row is full is said only while it is: the sentence goes as another screen takes a pin off, or pins this
  // spark. fieldd can refuse a sixth before this window has heard of the five, and then it stands as they come.
  const noRoom = pinsFull(useSparkPins(), spark);
  useEffect(() => {
    if (!noRoom) setSaid((now) => (now?.full === true ? null : now));
  }, [noRoom]);

  // Folded, it is kept as it was, and nothing goes on in it unseen: a video is paused, and @'s list, the frame's open
  // surface, folds with it
  const rootRef = useRef<HTMLDivElement>(null);
  const surfaceNow = useRef({ surface, onSurfaceChange });
  surfaceNow.current = { surface, onSurfaceChange };
  useEffect(() => {
    if (active) return;
    for (const video of rootRef.current?.querySelectorAll("video") ?? []) video.pause();
    if (surfaceNow.current.surface === "at") surfaceNow.current.onSurfaceChange(null);
  }, [active]);

  useThreadPlace(active);

  // Folded, nobody sees it: it stands as its fold drew it, and what other agents do draws nothing of it until it opens.
  // @'s list folds a moment after the chat does, so another open surface draws it once more.
  const rested = useRef<Pick<SmallChatProps, "spark" | "surface"> & { chat: ReactElement }>(null);
  if (!folded || rested.current?.spark !== spark || rested.current.surface !== surface)
    rested.current = null;
  if (entry === undefined) return <div className="vf-small-chat" data-spark={spark} />;
  if (rested.current !== null) return rested.current.chat;
  const chat = (
    <SmallChatView
      rootRef={rootRef}
      entry={entry}
      folded={!active}
      pinned={pinned}
      says={said?.opening === opening ? said.words : null}
      onPin={onPin}
      onOpenInChat={onOpenInChat}
      onMinimize={onMinimize}
      {...body}
    />
  );
  if (folded) rested.current = { spark, surface, chat };
  return chat;
}
