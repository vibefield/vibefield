import type { NeedsItem, SparkId } from "@vibefield/contracts";
import { ChromeBoundary } from "@vibefield/puppeteer-views";
import type { ReactElement, ReactNode, Ref } from "react";
import { ThreadItemsView } from "./ThreadItemsView";
import type { ThreadItem } from "./thread-items";
import "./chat.css";

// A THREAD UNDER ITS HEAD (TH-1; DESIGN.md §8 "Chat's thread"): the conversation, taking every height the rest leaves,
// then the foot: what waits on you (CP-3), above the composer, covering nothing. Controller-free, so the catalog mounts
// this exact markup on fixtures. It has no box of its own: its two pieces stand in the column of whoever draws the head
// (SA-7, 2026-12-24: `ChatPanelView`'s thread, and a chat over another view).

export function ThreadBodyView({
  spark,
  flow,
  items,
  onAnswer,
  onShowAsk,
  cardRef,
  composer,
}: {
  /** the spark whose thread it is: a conversation that could not draw is tried again for another's */
  spark: SparkId;
  /** its conversation, drawn; absent, the body is the foot alone */
  flow: ReactNode;
  /** what stands above the composer, in order (`footItemsOf`) */
  items: readonly ThreadItem[];
  /** CP-3 — an act pressed on the needs-you card, by its place */
  onAnswer: ((item: NeedsItem, choice: number) => void) | undefined;
  /** CP-3 — Show pressed on an agent's ask: its pane in Godview */
  onShowAsk: ((item: NeedsItem) => void) | undefined;
  /** CP-3 — the needs-you card's own element (the controller puts the keyboard on it) */
  cardRef: Ref<HTMLDivElement> | undefined;
  composer: ReactNode;
}): ReactElement {
  return (
    <>
      {flow === undefined ? null : (
        // the flow is a chrome piece of its own, tried again for the spark it draws
        <ChromeBoundary name="Spark thread" retryKey={spark}>
          {flow}
        </ChromeBoundary>
      )}
      <div className="vf-chat-foot">
        <ThreadItemsView items={items} onAnswer={onAnswer} onShow={onShowAsk} cardRef={cardRef} />
        {composer}
      </div>
    </>
  );
}
