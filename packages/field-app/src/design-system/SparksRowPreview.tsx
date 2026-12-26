import type { SparkId } from "@vibefield/contracts";
import { type CSSProperties, type ReactElement, useMemo, useState } from "react";
import { ChatComposerView } from "../chat/ChatComposerView";
import { SmallChatView } from "../chat/SmallChatView";
import { ThreadRecordLine } from "../chat/thread-chunk";
import { SPARKS_ROW, sparksRowWidth } from "../frame/sparks/row-model";
import { SmallChatShell } from "../frame/sparks/SmallChatShell";
import { type SparksRowStar, SparksRowView } from "../frame/sparks/SparksRowView";
import { GodviewStage, GodviewUnavailableDeck } from "../godview/GodviewStage";
import { type ChatState, chatReadingOf } from "./chat-fixtures";
import { GodviewPreview } from "./GodviewPreview";
import { FIXTURE_HATCHED, FIXTURE_SPARKS } from "./spark-fixtures";

// The sparks' row's fixture ADAPTER (SA-6, SA-7, 2026-12-24; docs/UI_SYSTEM.md): the shipping row, `SparksRowView`, and
// the glass a spark's chat stands in, `SmallChatShell`, each at its own place in the window's top right, one plate per
// state: over the desk with the label under a star; over Godview with a spark that isn't pinned at the row's left end, its
// chat open; and in the terminals' title bar while they fill the window. What it replaces is only what a host supplies:
// who is pinned, how each spark is, and which chat stands, which is the plate's own here, so a press opens a star's chat,
// another star's takes its place, and a second press or Minimize folds it. What stands in the glass is the shipping
// `SmallChatView` while its thread is first read, on the spark Chat's own plates know by that name; its other acts answer
// nothing here. The markup and the CSS are the product's.

/** The row's plates, in the page's order. */
export const SPARKS_ROW_STATES = ["desk", "visitor", "bar"] as const;
export type SparksRowState = (typeof SPARKS_ROW_STATES)[number];

/** A star of the plates, its chat folded. */
const star = (
  { name, seed }: { readonly name: string; readonly seed: number },
  pin: number | null,
  over: Pick<SparksRowStar, "status"> & Partial<SparksRowStar>,
): SparksRowStar => ({
  spark: `sp-${name.toLowerCase()}01`,
  name,
  seed,
  needsYou: false,
  lasting: null,
  pin,
  open: false,
  from: null,
  ...over,
});
const [vela, lyra, juno, kiwi] = FIXTURE_SPARKS;
const VELA = star(vela, 0, { status: "running" });
const LYRA = star(lyra, 1, { status: "ready", lasting: "unread" });
const JUNO = star(juno, 2, { status: "asking", needsYou: true });
const KIWI = star(kiwi, 3, { status: "sleeping" });
const PINNED = [VELA, LYRA, JUNO, KIWI];
const VISITOR = star(FIXTURE_HATCHED, null, { status: "thinking" });

/** Whose chat each plate opens with. */
const OPEN: Readonly<Record<SparksRowState, SparkId | null>> = {
  desk: null,
  visitor: VISITOR.spark,
  bar: LYRA.spark,
};

/** The star of a spark called by its id, as each plate knows them. */
const starOf = (spark: SparkId): SparksRowStar =>
  [VISITOR, ...PINNED].find((each) => each.spark === spark) ?? VISITOR;

/** The sparks of Chat's own plates, and the one just hatched. */
const ENTRIES = (["thread", "thread-hello"] satisfies ChatState[]).flatMap((state) => {
  const reading = chatReadingOf(state);
  return reading.state === "ready" ? reading.entries : [];
});

const nothing = (): void => undefined;

/** What stands in the glass. */
function Chat({
  star: { name, status, needsYou, pin },
  onMinimize,
}: {
  readonly star: SparksRowStar;
  readonly onMinimize: () => void;
}): ReactElement | null {
  const entry = ENTRIES.find(({ spark }) => spark.name === name);
  if (entry === undefined) return null;
  return (
    <SmallChatView
      entry={{ ...entry, status, needsYou }}
      pinned={pin !== null}
      says={null}
      onPin={nothing}
      onOpenInChat={nothing}
      onMinimize={onMinimize}
      flow={<ThreadRecordLine name={name} reading={{ state: "reading" }} />}
      items={[]}
      onAnswer={undefined}
      onShowAsk={undefined}
      cardRef={undefined}
      composer={<ChatComposerView name={name} />}
    />
  );
}

/** The view the row stands over. The terminals' stage is handed no monitor, for they cover it whole while they fill the
 * window, and nobody hears its two buttons: what is under the row on this page is a picture. */
function Ground({
  state,
  dark,
}: {
  readonly state: SparksRowState;
  readonly dark: boolean;
}): ReactElement | null {
  const theme = dark ? "dark" : "light";
  if (state === "desk") return null;
  return (
    <div className="vf-ds-sparks-row-ground" inert>
      {state === "visitor" ? (
        <GodviewPreview theme={theme} deckState="away" />
      ) : (
        <GodviewStage
          open
          theme={theme}
          tuningOpen={false}
          animations={false}
          deckState="maximized"
          onDeckState={() => undefined}
          deck={<GodviewUnavailableDeck />}
        />
      )}
    </div>
  );
}

/** The smallest window's height and the plate's own width, the row and the chat at its right end. */
export function SparksRowPlate({
  state,
  dark,
}: {
  readonly state: SparksRowState;
  readonly dark: boolean;
}): ReactElement {
  // as the window keeps it: folded, the chat stays mounted behind its star
  const [chat, setChat] = useState(
    OPEN[state] === null ? null : { spark: OPEN[state], open: true },
  );
  const open = chat?.open ? chat.spark : null;
  const stars = useMemo(
    () =>
      (open === VISITOR.spark ? [VISITOR, ...PINNED] : PINNED).map((each) =>
        each.spark === open ? { ...each, open: true } : each,
      ),
    [open],
  );
  const fold = (): void => setChat((now) => now && { ...now, open: false });
  // what the window's own row says to its document, said here to the plate alone: Godview's circles give way to it, and
  // the title bar draws its hairline
  const width = sparksRowWidth(
    stars.map(() => SPARKS_ROW.head.star),
    "head",
  );
  return (
    <div
      className="vf-ds-sparks-row-plate"
      data-state={state}
      style={{ "--vf-sparks-row-width": `${width}px` } as CSSProperties}
    >
      <Ground state={state} dark={dark} />
      {chat === null ? null : (
        <SmallChatShell
          name={starOf(chat.spark).name}
          spark={chat.spark}
          stars={stars}
          bar={state === "bar"}
          open={chat.open}
          from={null}
          onFold={fold}
        >
          <Chat star={starOf(chat.spark)} onMinimize={fold} />
        </SmallChatShell>
      )}
      <SparksRowView
        stars={stars}
        keys="mac"
        bar={state === "bar"}
        onOpen={(spark) => (spark === open ? fold() : setChat({ spark, open: true }))}
        onFold={fold}
        {...(state === "desk" ? { initialLabel: VELA.spark } : {})}
      />
    </div>
  );
}
