import type { SparkId } from "@vibefield/contracts";
import { type CSSProperties, type ReactElement, useMemo, useState } from "react";
import { lastingMarkOf } from "../chat/thread-marks";
import { SPARKS_ROW, sparksRowWidth } from "../frame/sparks/row-model";
import { SmallChatShell } from "../frame/sparks/SmallChatShell";
import { type SparksRowStar, SparksRowView } from "../frame/sparks/SparksRowView";
import { GodviewStage, GodviewUnavailableDeck } from "../godview/GodviewStage";
import { type ChatState, chatMarksOf } from "./chat-fixtures";
import { GodviewPreview } from "./GodviewPreview";
import {
  SMALL_CHAT_STARTERS,
  SmallChatPreview,
  type SmallChatShown,
  shownInChat,
} from "./SmallChatPreview";

// The sparks' row's fixture ADAPTER (SA-6, SA-7, 2026-12-24; docs/UI_SYSTEM.md): the shipping row, `SparksRowView`, and
// the glass a spark's chat stands in, `SmallChatShell`, each at its own place in the window's top right, one plate per
// state: over the desk with the label under a star; over Godview with a spark that isn't pinned at the row's left end, its
// chat open; and in the terminals' title bar while they fill the window. What it replaces is only what a host supplies:
// who is pinned and which chat stands, which is the plate's own here, so a press opens a star's chat, another star's
// takes its place, and a second press or Minimize folds it. The sparks are one list, that of Chat's own plate of a spark
// just hatched, and a star and the chat under it are read from the same entry of it: one name, one star, one status.
// What stands in the glass is the shipping chat on that spark's conversation (`SmallChatPreview`); its other acts answer
// nothing here. The markup and the CSS are the product's.

/** The row's plates, in the page's order. */
export const SPARKS_ROW_STATES = ["desk", "visitor", "bar"] as const;
export type SparksRowState = (typeof SPARKS_ROW_STATES)[number];

/** Chat's plate whose list they are: it opens on the spark just hatched, which isn't pinned. */
const LIST: ChatState = "thread-hello";
const VISITOR = shownInChat(LIST);
const VELA = shownInChat(LIST, "sp-vela0001");
const JUNO = shownInChat(LIST, "sp-juno0001");
const PINNED = [VELA, shownInChat(LIST, "sp-lyra0001"), JUNO, shownInChat(LIST, "sp-kiwi0001")];
const SPARKS = [VISITOR, ...PINNED];

const idOf = ({ entry }: SmallChatShown): SparkId => entry.spark.id;

/** Whose chat each plate opens with. */
const OPEN: Readonly<Record<SparksRowState, SparkId | null>> = {
  desk: null,
  visitor: idOf(VISITOR),
  bar: idOf(JUNO),
};

/** The stars that stand while `open`'s chat does, each as the window's own row reads it (`SparksAnywhere.tsx`). */
function starsOf(open: SparkId | null): readonly SparksRowStar[] {
  const marks = chatMarksOf(
    SPARKS.map(({ entry }) => entry),
    open,
  );
  return SPARKS.filter((each) => each !== VISITOR || idOf(each) === open).map((each) => {
    const { spark, status, needsYou } = each.entry;
    const pin = PINNED.indexOf(each);
    return {
      spark: spark.id,
      name: spark.name,
      seed: spark.face.seed,
      status,
      needsYou,
      lasting: lastingMarkOf(each.entry, marks.get(spark.id) ?? null),
      pin: pin < 0 ? null : pin,
      open: spark.id === open,
      from: null,
    };
  });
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
  const stars = useMemo(() => starsOf(open), [open]);
  const shown = SPARKS.find((each) => idOf(each) === chat?.spark);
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
      {chat === null || shown === undefined ? null : (
        <SmallChatShell
          name={shown.entry.spark.name}
          spark={chat.spark}
          stars={stars}
          bar={state === "bar"}
          open={chat.open}
          from={null}
          onFold={fold}
        >
          <SmallChatPreview
            key={chat.spark}
            shown={shown}
            pinned={shown !== VISITOR}
            starters={SMALL_CHAT_STARTERS}
            onMinimize={fold}
          />
        </SmallChatShell>
      )}
      <SparksRowView
        stars={stars}
        keys="mac"
        bar={state === "bar"}
        onOpen={(spark) => (spark === open ? fold() : setChat({ spark, open: true }))}
        onFold={fold}
        {...(state === "desk" ? { initialLabel: idOf(VELA) } : {})}
      />
    </div>
  );
}
