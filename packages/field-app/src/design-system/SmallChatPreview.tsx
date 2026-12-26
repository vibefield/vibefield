import { SegmentedControl } from "@vibefield/design-kit/primitives";
import { type ReactElement, useMemo, useState } from "react";
import { ChatComposerView } from "../chat/ChatComposerView";
import type { CrewCard } from "../chat/crew-card";
import { type NeedsCard, waitingCardOf } from "../chat/needs-card";
import { SmallChatView } from "../chat/SmallChatView";
import { pinsFullWords } from "../chat/spark-pins";
import type { SparkEntry } from "../chat/spark-status";
import { ThreadConversationMount, ThreadRecordLine } from "../chat/thread-chunk";
import { sparkWorking } from "../chat/thread-facts";
import { footItemsOf, type Starter } from "../chat/thread-items";
import type { ThreadPortsLike } from "../chat/thread-ports";
import { SmallChatShell } from "../frame/sparks/SmallChatShell";
import {
  CHAT_CHOSEN,
  CHAT_COMPOSER,
  CHAT_JOBS,
  type ChatState,
  chatFlowOf,
  chatHandlesOf,
  chatReadingOf,
  FIXTURE_NOW,
  type FlowPlate,
} from "./chat-fixtures";
import { CREW_PLATES } from "./crew-fixtures";
import { CREW_HISTORY, chatHistoryOf, historyPortsOf, threadOfRecord } from "./thread-fixtures";

// A spark's chat over any view on fixtures (SA-7, 2026-12-24; DESIGN.md §8 "A spark's chat, over any view";
// docs/UI_SYSTEM.md): the SHIPPING head and body (`SmallChatView`) over what Chat's plates and the crew card's stand on
// already (`chat-fixtures.ts`, `crew-fixtures.ts`): the product's own readings of a fixture spark, its record, what waits
// on you and its crews, its conversation from the room's own demo (`thread-fixtures.ts`), drawn by the shipping thread
// (`ThreadConversationMount`), its message field the shipping `ChatComposerView`. `SmallChatPreview` is the chat alone, on
// whichever of those it is handed, and fills the glass it stands in: the sparks' row's plates hang it from the row
// (`SparksRowPreview.tsx`), and `SmallChatPlate` stands it in the shipping glass (`SmallChatShell`) at the right end of a
// window, 440 by 640, or 376 where the window is at its smallest. Its acts and its starters answer nothing here; its
// name opens the spark's profile.

/** What a plate's chat stands on. */
export interface SmallChatShown {
  readonly entry: SparkEntry;
  readonly record: FlowPlate;
  /** its conversation in History: a fresh demo each time, so each mount reads its own */
  readonly ports: () => ThreadPortsLike;
  /** what waits on you, at the thread's foot */
  readonly waits: NeedsCard | null;
  readonly crews?: ReadonlyMap<string, CrewCard>;
}

/** What Chat's own plate of `state` shows of `spark`: the one it opens on, unless another is asked for. */
export function shownInChat(state: ChatState, spark = CHAT_CHOSEN[state]): SmallChatShown {
  const reading = chatReadingOf(state);
  const entry =
    reading.state === "ready" ? reading.entries.find((each) => each.spark.id === spark) : undefined;
  if (entry === undefined) throw new Error(`Chat's plate ${state} holds no spark ${spark}`);
  return {
    entry,
    record: chatFlowOf(state, entry.spark.id),
    ports: () => chatHistoryOf(state, entry.spark.id),
    waits: waitingCardOf(entry, { handles: chatHandlesOf(entry.spark) }),
  };
}

/** What the crew card's plate `id` shows. */
function shownWithCrew(id: string): SmallChatShown {
  const plate = CREW_PLATES.find((each) => each.id === id);
  if (plate === undefined) throw new Error(`the crew card has no plate ${id}`);
  return {
    entry: plate.entry,
    record: { reading: plate.reading },
    ports: () => historyPortsOf(CREW_HISTORY),
    waits: plate.foot,
    crews: plate.cards,
  };
}

export interface SmallChatPreviewProps {
  readonly shown: SmallChatShown;
  readonly pinned?: boolean;
  /** Pin was pressed with five pinned */
  readonly full?: boolean;
  /** the hello's; absent, its own */
  readonly starters?: readonly Starter[] | undefined;
  /** Chat's plate whose draft stands in the message field */
  readonly draft?: ChatState;
  readonly onMinimize?: () => void;
}

/** The hello's starters, as another Mac fills them: one too long for its line. */
export const SMALL_CHAT_STARTERS = CHAT_JOBS["empty-filled"]?.starters;

interface SmallChatState extends SmallChatPreviewProps {
  readonly label: string;
}

export const SMALL_CHAT_STATES = {
  rest: { label: "At rest", shown: shownInChat("thread"), pinned: true },
  made: {
    label: "Just made",
    shown: shownInChat("thread-hello"),
    starters: SMALL_CHAT_STARTERS,
  },
  waiting: { label: "Waiting on you", shown: shownInChat("waiting") },
  crew: { label: "A crew, a long name in it", shown: shownWithCrew("done-ended") },
  "crew-line": { label: "A crew's line", shown: shownWithCrew("crews-unreadable") },
  full: { label: "Five pinned, Pin pressed", shown: shownInChat("thread-asks"), full: true },
  at: { label: "@", shown: shownInChat("at"), draft: "at" },
  asleep: { label: "Asleep", shown: shownInChat("thread-asleep"), pinned: true },
  unreadable: { label: "Can't read", shown: shownInChat("thread-unreadable") },
} as const satisfies Record<string, SmallChatState>;
export type SmallChatStateName = keyof typeof SMALL_CHAT_STATES;
const NAMES = Object.keys(SMALL_CHAT_STATES) as SmallChatStateName[];

/** A catalog window does nothing. */
const nothing = (): void => undefined;

/** A spark's chat, filling the glass it stands in. */
export function SmallChatPreview({
  shown,
  pinned = false,
  full = false,
  starters,
  draft,
  onMinimize = nothing,
}: SmallChatPreviewProps): ReactElement {
  const { entry, record, waits, crews } = shown;
  const { spark } = entry;
  const ports = useMemo(() => shown.ports(), [shown]);
  const thread = useMemo(
    () => threadOfRecord(entry, record.reading, record.earlier === true, record.pending),
    [entry, record],
  );
  return (
    <SmallChatView
      entry={entry}
      pinned={pinned}
      says={full ? pinsFullWords(spark.name) : null}
      onPin={nothing}
      onOpenInChat={nothing}
      onMinimize={onMinimize}
      flow={
        record.reading.state === "ready" ? (
          <ThreadConversationMount
            sessionPort={ports.sessionPort}
            assets={ports.assets}
            entry={entry}
            reading={record.reading}
            spine={thread.spine}
            facts={thread.facts}
            now={FIXTURE_NOW}
            face={{ seed: spark.face.seed, status: entry.status }}
            starters={starters}
            working={sparkWorking(entry)}
            crews={crews}
          />
        ) : (
          <ThreadRecordLine name={spark.name} reading={record.reading} />
        )
      }
      items={footItemsOf(waits)}
      onAnswer={undefined}
      onShowAsk={undefined}
      cardRef={undefined}
      composer={
        <ChatComposerView
          name={spark.name}
          {...(draft === undefined ? {} : CHAT_COMPOSER[draft])}
        />
      }
    />
  );
}

/** The chat open at the right end of a window: one that leaves it its 640, or, `low`, the smallest there is. */
export function SmallChatPlate({
  state,
  low = false,
}: {
  state: SmallChatStateName;
  low?: boolean;
}): ReactElement {
  const { label, ...chat }: SmallChatState = SMALL_CHAT_STATES[state];
  const { spark } = chat.shown.entry;
  return (
    <figure className="vf-ds-small-chat-plate">
      <div className="vf-ds-small-chat-window" {...(low ? { "data-low": "" } : {})}>
        <SmallChatShell
          name={spark.name}
          spark={spark.id}
          stars={[]}
          open
          from={null}
          onFold={nothing}
        >
          <SmallChatPreview {...chat} />
        </SmallChatShell>
      </div>
      <figcaption className="vf-ds-small-chat-label">
        {low ? "In the smallest window" : label}
      </figcaption>
    </figure>
  );
}

/** Every state on a control, at both heights, by this page's light and then by the Moon's. Each state is mounted anew, so
 * its glass grows out of its star's place in the row as it is chosen. */
export function SmallChatSpecimen(): ReactElement {
  const [state, setState] = useState<SmallChatStateName>("rest");
  return (
    <>
      <div className="vf-ds-frame-controls">
        <SegmentedControl
          options={NAMES.map((name) => SMALL_CHAT_STATES[name].label)}
          value={SMALL_CHAT_STATES[state].label}
          onChange={(label) => {
            const next = NAMES.find((name) => SMALL_CHAT_STATES[name].label === label);
            if (next !== undefined) setState(next);
          }}
          label="A spark's chat, its state"
        />
      </div>
      {[false, true].map((night) => (
        <div
          key={night ? "night" : "day"}
          className={night ? "vf-ds-small-chat-plates dark" : "vf-ds-small-chat-plates"}
        >
          <SmallChatPlate key={state} state={state} />
          <SmallChatPlate key={`${state} low`} state={state} low />
        </div>
      ))}
    </>
  );
}
