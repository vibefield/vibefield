import { FieldGlyph, type FieldGlyphProps } from "@vibefield/design-kit/glyphs";
import { sparkStatusWord } from "@vibefield/design-kit/spark-face";
import { type ComponentProps, type ReactElement, type Ref, useEffect, useState } from "react";
import { SparkName } from "./SparkName";
import type { SparkEntry } from "./spark-status";
import { ThreadBodyView } from "./ThreadBodyView";
import "./small-chat.css";

// A SPARK'S CHAT OVER ANY VIEW, DRAWN (SA-7, 2026-12-24; DESIGN.md §8 "A spark's chat, over any view") — controller-free,
// so the catalog mounts this exact markup on fixtures. It fills the box the frame opens for it: the head, then the
// thread's own body, the one Chat draws (`ThreadBodyView`), narrower. The head says the spark's name, the way to its
// profile, over its status's word, and ends in the chat's three acts: Pin or Unpin, Open in Chat, Minimize. No star
// stands in it, since the one you pressed stands in the row above. The glass, the corners and the growth, the chat's name
// to a screen reader and the keys pressed in it are the frame's.

export interface SmallChatViewProps extends Omit<ComponentProps<typeof ThreadBodyView>, "spark"> {
  readonly entry: SparkEntry;
  /** folded into its star: what hangs from the name goes, since open it hears the window's keys */
  readonly folded?: boolean | undefined;
  /** kept in the sparks' row */
  readonly pinned: boolean;
  /** what an act came to, in the status's place until the next one; null: the status's word */
  readonly says: string | null;
  /** Pin or Unpin; absent, neither is drawn */
  readonly onPin: (() => void) | undefined;
  readonly onOpenInChat: () => void;
  readonly onMinimize: () => void;
  readonly rootRef?: Ref<HTMLDivElement> | undefined;
}

/** One of the head's acts: round, by its glyph, its word its name and its tooltip. A pointer's press leaves the focus
 * where it is, so the message being written keeps the caret; the keyboard gives it the focus as any button. */
function HeadAct({
  label,
  glyph,
  on = false,
  onPress,
}: {
  label: string;
  glyph: Pick<FieldGlyphProps, "name" | "badge">;
  /** drawn filled: what it turns on stands */
  on?: boolean;
  onPress: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="vf-small-chat-act"
      title={label}
      aria-label={label}
      {...(on ? { "data-on": "" } : {})}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      <FieldGlyph {...glyph} size={16} />
    </button>
  );
}

export function SmallChatView({
  entry,
  folded = false,
  pinned,
  says,
  onPin,
  onOpenInChat,
  onMinimize,
  rootRef,
  ...body
}: SmallChatViewProps): ReactElement {
  // The name is drawn anew as the chat folds, its card gone with it, but only once the fold is drawn: the keyboard may be
  // on either, and the frame reads that it is in the chat, to give it back to what had it before.
  const [wasFolded, setWasFolded] = useState(folded);
  useEffect(() => setWasFolded(folded), [folded]);
  return (
    <div ref={rootRef} className="vf-small-chat" data-spark={entry.spark.id}>
      <header className="vf-small-chat-head">
        <span className="vf-small-chat-words">
          <SparkName key={wasFolded ? "folded" : "open"} entry={entry} />
          <span
            className="vf-small-chat-status"
            {...(says === null ? {} : { title: says })}
            {...(says !== null || entry.needsYou ? { "data-tone": "attention" } : {})}
          >
            {says === null ? sparkStatusWord(entry.status) : null}
            {/* what a reader hears: it stands before the words come, and the status's own word is not read out */}
            <span role="status">{says}</span>
          </span>
        </span>
        <span className="vf-small-chat-acts">
          {onPin === undefined ? null : (
            <HeadAct
              label={pinned ? "Unpin" : "Pin"}
              glyph={{ name: "pin" }}
              on={pinned}
              onPress={onPin}
            />
          )}
          <HeadAct
            label="Open in Chat"
            glyph={{ name: "message", badge: "hop" }}
            onPress={onOpenInChat}
          />
          <HeadAct label="Minimize" glyph={{ name: "minimize" }} onPress={onMinimize} />
        </span>
      </header>
      <ThreadBodyView spark={entry.spark.id} {...body} />
    </div>
  );
}
