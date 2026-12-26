import type { SparkId } from "@vibefield/contracts";
import { sparkEntryNow } from "../chat/sparks-feed";

// WHAT THE FRAME LENDS EVERY STAR: ITS ONE WAY TO OPEN A SPARK'S CHAT (SA-2, 2026-12-24). A spark's star is drawn all
// over the window: on the desk, in a pane's header, in the note over Chat's cell, in the row of pinned sparks. The chat
// it opens is the frame's, one for the window. So the frame publishes one verb while it stands and every star calls it,
// in the module-store shape of `plugin-page-door.ts` and for its reason: the publisher and the callers sit in siblings
// of the field, and a prop drilled between them would make the field a second owner of the chat. One verb and no state:
// which chat stands, and what a second press on the same star does, is the frame's. It asks fieldd nothing, and it is
// not Wake, which resumes a spark's session (`SparkOpener`, `chat/sparks-feed.ts`).

/** Where a star stood as it was pressed, in window px. */
export interface StarBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The frame's side: open `spark`'s chat, growing from `from`; null, out of its own star in the row. */
export type SparkChatOpener = (spark: SparkId, from: StarBox | null) => void;

let opener: SparkChatOpener | null = null;

/** The frame publishes its way in while it stands; the answer takes it back (only if it is still the one standing). */
export function publishSparkChatDoor(next: SparkChatOpener): () => void {
  opener = next;
  return () => {
    if (opener === next) opener = null;
  };
}

/** A star's side: open `spark`'s chat from `from`, the element pressed (null: nothing on the screen was, as for a key).
 * False: no frame has published its way in, or Chat's list does not hold the spark. */
export function openSparkChat(spark: SparkId, from: Element | null): boolean {
  if (opener === null || sparkEntryNow(spark) === null) return false;
  opener(spark, from === null ? null : starBoxOf(from));
  return true;
}

/** The box of the star `pressed` holds, else its own. Read at the press, for a star may leave a moment later (the
 * note's does after 2.4 s) and the chat still grows from where it was. */
function starBoxOf(pressed: Element): StarBox {
  const star = pressed.querySelector(".vf-spark-face") ?? pressed;
  const { x, y, width, height } = star.getBoundingClientRect();
  return { x, y, width, height };
}

/** Test seam. */
export function resetSparkChatDoorForTest(): void {
  opener = null;
}
