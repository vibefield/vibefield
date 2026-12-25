import type { NeedsItem, SparkId } from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { EmptyState, UiButton, UnavailableState } from "@vibefield/design-kit/primitives";
import {
  SparkFace,
  SparkStage,
  type SparkStatus,
  sparkStatusWord,
} from "@vibefield/design-kit/spark-face";
import { type CSSProperties, type ReactElement, type ReactNode, type Ref, useRef } from "react";
import type { DealFrom } from "../frame/cards/cards-store";
import { MAKE_WORDS } from "../frame/cards/cards-words";
import { dealFromElement } from "../frame/cards/copy-door";
import { PaperCard } from "../frame/cards/PaperCard";
import { COVER_RESERVE_PX, HEAD_BAND_PX } from "../frame/frame-geometry";
import { ChatEmptyView } from "./ChatEmptyView";
import { headActOf, NO_PAUSE, type PauseAct } from "./head-act";
import { SparkName } from "./SparkName";
import { activityWords, type SparkEntry } from "./spark-status";
import { SPARKS_UNREADABLE, type SparksReading } from "./sparks-feed";
import { ThreadBodyView } from "./ThreadBodyView";
import type { ThreadItem } from "./thread-items";
import type { ChatAct } from "./thread-keep";
import { lastingMarkOf, NO_LATCHES, type ThreadMark, threadMarksOf } from "./thread-marks";
import "./chat.css";

// CHAT, THE PANEL (SP-1b, SP-1d; DESIGN.md §8 "Chat's list", "Chat's thread"; the Sparks page's `ch-view`,
// `ch-needs`) — controller-free, so the catalog mounts this exact markup on fixtures. The list's column holds the
// sparks fieldd keeps, newest activity first (CH-D1); a row is the face, the name and the status word (CH-D3); the
// needs-you three take the attention ink (CH-D4), and a row wears its thread's mark: the orange dot, or unread's cyan
// one, said in the row's name too where it outlasts the word (SP-1d). The thread's column is a fixed box (TH-1): the
// chosen spark's head, then what stands under it wherever its thread is drawn (`ThreadBodyView`, SA-7): its
// conversation, handed in, and the foot, covering nothing. TH-2: the head carries the thread's act in its end slot
// (`head-act.ts`): Jump to awake, Wake asleep, and Pause current turn before Jump to while the spark's own run works;
// the status's place says a refused Wake or Pause, or a cancellation fieldd could not confirm. CF (2026-12-16): Make a card
// stands after the act, the paper card in the spark's night and the word, before the spark has started too; it deals the
// spark's card from the head's star. SA-14 (2026-12-24): the head's name is a button (`SparkName`), and a press hangs the
// spark's profile under it. SA-7 (the same day): Pin stands just before the act, Unpin while the spark is in the sparks'
// row; why a spark could not be pinned is its host's to say, since the head has no room for a sentence more.
// *Amended 2026-11-05 (TH-1, the pane leaves Chat):* the column was the head, the spark's own pane (`SparkPane`,
// handed in) or, asleep or not started, one honest line under the head, then the foot, whose items stood over the
// pane's bottom rows. The pane, its place's words and the line left Chat with TH-1; they are in git.
// *Amended 2026-11-08 (track ES):* with no spark the panel is the night (`ChatEmptyView`, handed in), never "No sparks
// yet"; there is no list column until the first spark.

export type { ChatAct };

export interface ChatPanelViewProps {
  reading: SparksReading;
  /** the spark whose head the thread's column shows; null takes the newest */
  chosen: SparkId | null;
  /** the clock the rows' times are said by, epoch ms */
  now: number;
  /** each thread's mark, by its spark (the window's feed keeps them: `useThreadMarks`); absent, the reading's alone,
   * a need standing now */
  marks?: ReadonlyMap<SparkId, ThreadMark>;
  /** what the shown thread's Wake is doing */
  act?: ChatAct;
  onChoose?: (spark: SparkId) => void;
  /** its last session, resumed (`compose.sparks.open`) */
  onWake?: (entry: SparkEntry) => void;
  /** TH-2 — Jump to, in the head: the spark's own session in Godview (`reveal-run.ts`) */
  onJump?: ((entry: SparkEntry) => void) | undefined;
  /** TH-2 — Jump to is under way for the shown spark: its pill waits */
  jumping?: boolean | undefined;
  /** TH-2 — Pause current turn, in the head, while the spark's own run works (`agent.pause`) */
  onPause?: ((entry: SparkEntry) => void) | undefined;
  /** TH-2 — the shown spark's own Pause: pressed, sent or refused, for the turn it was pressed in */
  pause?: PauseAct | undefined;
  /** SA-7, 2026-12-24 — the shown spark stands in the sparks' row: the head's act is Unpin, its pin filled */
  pinned?: boolean | undefined;
  /** SA-7 — Pin or Unpin, in the head (`pin-act.ts`); absent, neither is drawn */
  onPin?: (() => void) | undefined;
  /** CF, 2026-12-16 — Make a card, in the head: the spark's card, dealt from its star's box (null where it has none) */
  onMakeCard?: ((entry: SparkEntry, from: DealFrom | null) => void) | undefined;
  /** TH-1 — the shown spark's conversation, drawn (the product's and the catalog's `ThreadFlowView`), under the head,
   * awake or asleep; absent, the column is the head and the foot alone */
  flow?: ReactNode;
  /** what stands in the shown thread's foot, above the composer, in order (`footItemsOf`) */
  items?: readonly ThreadItem[];
  /** an act holds the shown thread — a send into it, a starter's or Send's, or a wake: Wake waits (the flow's starters
   * are handed the same fact) */
  sending?: boolean | undefined;
  /** CP-3 — an act pressed on the thread's needs-you card, by its place */
  onAnswer?: ((item: NeedsItem, choice: number) => void) | undefined;
  /** CP-3 — Show pressed on an agent's ask: its pane in Godview */
  onShowAsk?: ((item: NeedsItem) => void) | undefined;
  /** CP-3 — the needs-you card's own element (the controller puts the keyboard on it) */
  cardRef?: Ref<HTMLDivElement> | undefined;
  /** the shown thread's composer, in its foot (the product's `ChatComposer`; the catalog's `ChatComposerView`) */
  composer?: ReactNode;
  /** the locale the times are said in; the window's own when absent */
  locale?: string;
  /** track ES — what stands in the panel while the list holds no spark: the night (the product's `ChatEmptyView`, its
   * agents read and its acts; the catalog's on fixtures); absent, the night with its defaults */
  empty?: ReactNode;
}

/** The statuses a face moves through while the spark works: "live while it works" (§2.10's table). */
const AT_WORK: ReadonlySet<SparkStatus> = new Set([
  "thinking",
  "planning",
  "searching",
  "reviewing",
  "running",
  "focus",
]);

/** The spark the thread's column shows: the chosen one while the list holds it, else the newest. */
export function shownOf(
  entries: readonly SparkEntry[],
  chosen: SparkId | null,
): SparkEntry | undefined {
  return entries.find((entry) => entry.spark.id === chosen) ?? entries[0];
}

export function ChatPanelView({
  reading,
  chosen,
  now,
  marks,
  act = { state: "idle" },
  onChoose,
  onWake,
  onJump,
  jumping = false,
  onPause,
  pause = NO_PAUSE,
  pinned = false,
  onPin,
  onMakeCard,
  flow,
  items = [],
  sending = false,
  onAnswer,
  onShowAsk,
  cardRef,
  composer,
  locale,
  empty,
}: ChatPanelViewProps): ReactElement {
  const place = {
    "--vf-chat-head": `${HEAD_BAND_PX}px`,
    "--vf-chat-reserve": `${COVER_RESERVE_PX}px`,
  } as CSSProperties;
  return (
    <div className="vf-chat" style={place}>
      <SparkStage className="vf-chat-panel">{panelOf()}</SparkStage>
    </div>
  );

  function panelOf(): ReactElement {
    if (reading.state === "opening") {
      return (
        <div className="vf-chat-panel-state">
          <EmptyState title="Opening Chat…" />
        </div>
      );
    }
    if (reading.state === "unavailable") {
      return (
        <div className="vf-chat-panel-state">
          <UnavailableState card title={SPARKS_UNREADABLE} description={reading.reason} />
        </div>
      );
    }
    const entries = reading.entries;
    if (entries.length === 0) return <>{empty ?? <ChatEmptyView />}</>;
    const shown = shownOf(entries, chosen);
    const marked = marks ?? threadMarksOf(entries, NO_LATCHES);
    return (
      <>
        <section className="vf-chat-list" aria-label="Sparks">
          <header className="vf-chat-list-head">
            <h2>Sparks</h2>
            <span className="vf-chat-count">{entries.length}</span>
          </header>
          <div className="vf-chat-rows">
            {entries.map((entry) => (
              <SparkRow
                key={entry.spark.id}
                entry={entry}
                on={entry === shown}
                mark={marked.get(entry.spark.id) ?? null}
                time={activityWords(entry.activityAt, now, locale)}
                onChoose={onChoose}
              />
            ))}
          </div>
        </section>
        {shown === undefined ? null : (
          <ThreadColumn
            entry={shown}
            act={act}
            onWake={onWake}
            onJump={onJump}
            jumping={jumping}
            onPause={onPause}
            pause={pause}
            pinned={pinned}
            onPin={onPin}
            onMakeCard={onMakeCard}
            flow={flow}
            items={items}
            sending={sending}
            onAnswer={onAnswer}
            onShowAsk={onShowAsk}
            cardRef={cardRef}
            composer={composer}
          />
        )}
      </>
    );
  }
}

function SparkRow({
  entry,
  on,
  mark,
  time,
  onChoose,
}: {
  entry: SparkEntry;
  on: boolean;
  mark: ThreadMark | null;
  time: string;
  onChoose: ((spark: SparkId) => void) | undefined;
}): ReactElement {
  const { spark, status, needsYou } = entry;
  const lasting = lastingMarkOf(entry, mark);
  return (
    <button
      type="button"
      className="vf-chat-row"
      data-spark={spark.id}
      aria-pressed={on}
      onClick={() => onChoose?.(spark.id)}
    >
      <SparkFace seed={spark.face.seed} status={status} size={40} live={AT_WORK.has(status)} />
      <span className="vf-chat-row-words">
        <span className="vf-chat-row-name">
          <span className="vf-chat-row-label">{spark.name}</span>
          <time className="vf-chat-row-time" dateTime={new Date(entry.activityAt).toISOString()}>
            {time}
          </time>
        </span>
        <span className="vf-chat-row-status" {...(needsYou ? { "data-tone": "attention" } : {})}>
          {sparkStatusWord(status)}
        </span>
        {/* the dot is a picture: what it says beyond the word is in the row's name ("Asleep, needed you") */}
        {lasting === null ? null : <span className="sr-only">{`, ${lasting}`}</span>}
      </span>
      {mark === null ? null : (
        <span className="vf-chat-row-dot" data-mark={mark} aria-hidden="true" />
      )}
    </button>
  );
}

function ThreadColumn({
  entry,
  act,
  onWake,
  onJump,
  jumping,
  onPause,
  pause,
  pinned,
  onPin,
  onMakeCard,
  flow,
  items,
  sending,
  onAnswer,
  onShowAsk,
  cardRef,
  composer,
}: {
  entry: SparkEntry;
  act: ChatAct;
  onWake: ((entry: SparkEntry) => void) | undefined;
  onJump: ((entry: SparkEntry) => void) | undefined;
  jumping: boolean;
  onPause: ((entry: SparkEntry) => void) | undefined;
  pause: PauseAct;
  pinned: boolean;
  onPin: (() => void) | undefined;
  onMakeCard: ((entry: SparkEntry, from: DealFrom | null) => void) | undefined;
  flow: ReactNode;
  items: readonly ThreadItem[];
  sending: boolean;
  onAnswer: ((item: NeedsItem, choice: number) => void) | undefined;
  onShowAsk: ((item: NeedsItem) => void) | undefined;
  cardRef: Ref<HTMLDivElement> | undefined;
  composer: ReactNode;
}): ReactElement {
  const { spark, status, needsYou } = entry;
  // a refused Wake is said in the status's place while the spark sleeps, Wake standing (TH-1, the line's words moved)
  const head = headActOf(entry, pause, act.state === "refused" ? act.reason : null);
  const headRef = useRef<HTMLElement>(null);
  return (
    <section className="vf-chat-thread" aria-label={`${spark.name}'s thread`}>
      <header ref={headRef} className="vf-chat-thread-head">
        {/* its star: where a card made of the spark leaves from (CF, 2026-12-16) */}
        <SparkFace
          seed={spark.face.seed}
          status={status}
          size={40}
          live
          className="vf-chat-thread-star"
        />
        <span className="vf-chat-thread-words">
          <SparkName entry={entry} />
          {/* a sentence is whole in the tooltip: the pills leave it less than its length in a narrow window (SA-7) */}
          <span
            className="vf-chat-thread-status"
            {...(head.says === null ? {} : { title: head.says })}
            {...(needsYou || head.says !== null ? { "data-tone": "attention" } : {})}
          >
            {head.says ?? sparkStatusWord(status)}
          </span>
        </span>
        {
          // the head's end slot (TH-2): Pause while the run works, then Pin or Unpin (SA-7, 2026-12-24), which keeps its
          // place as Pause comes and goes, then the one place, Jump to or Wake (none before the spark has started); then
          // Make a card, always, which is no act of the thread's (CF, 2026-12-16)
          <span className="vf-chat-thread-acts">
            {head.pause === null ? null : (
              <UiButton
                className="vf-chat-thread-act"
                data-act="pause"
                disabled={head.pause !== "ready"}
                running={head.pause === "pausing"}
                {...(head.pause === "pausing" ? { "aria-busy": true } : {})}
                onClick={() => onPause?.(entry)}
              >
                {head.pause === "pausing" ? "Pausing current turn…" : "Pause current turn"}
              </UiButton>
            )}
            {onPin === undefined ? null : (
              <UiButton
                className="vf-chat-thread-act"
                data-act="pin"
                {...(pinned ? { "data-on": "" } : {})}
                // a pointer's press leaves the focus where it is, so a message being written keeps the caret
                onMouseDown={(event) => event.preventDefault()}
                onClick={onPin}
              >
                <FieldGlyph name="pin" size={16} />
                <span>{pinned ? "Unpin" : "Pin"}</span>
              </UiButton>
            )}
            {head.main === null ? null : head.main === "jump" ? (
              <UiButton
                key="jump"
                className="vf-chat-thread-act"
                data-act="jump"
                aria-label={`Jump to ${spark.name}'s pane`}
                disabled={jumping}
                {...(jumping ? { "aria-busy": true } : {})}
                onClick={() => onJump?.(entry)}
              >
                <FieldGlyph name="jump" size={16} />
                <span>Jump to</span>
              </UiButton>
            ) : (
              <UiButton
                key="wake"
                className="vf-chat-thread-act"
                data-act="wake"
                disabled={act.state === "busy" || sending}
                running={act.state === "busy"}
                onClick={() => onWake?.(entry)}
              >
                <FieldGlyph name="resume" size={16} />
                <span>{act.state === "busy" ? "Waking…" : "Wake"}</span>
              </UiButton>
            )}
            <UiButton
              className="vf-chat-thread-act"
              data-act="card"
              onClick={() =>
                onMakeCard?.(
                  entry,
                  dealFromElement(headRef.current?.querySelector(".vf-chat-thread-star")),
                )
              }
            >
              <PaperCard stock={{ name: "night", seed: spark.face.seed }} />
              <span>{MAKE_WORDS.make}</span>
            </UiButton>
          </span>
        }
      </header>
      <ThreadBodyView
        spark={spark.id}
        flow={flow}
        items={items}
        onAnswer={onAnswer}
        onShowAsk={onShowAsk}
        cardRef={cardRef}
        composer={composer}
      />
    </section>
  );
}
