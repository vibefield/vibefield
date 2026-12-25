import { useEffect } from "react";
import { type CardTarget, cardTargets, TARGET_LAYER } from "../frame/cards/card-targets";

// THE WHOLE THREAD TAKES A CARD (SA-7, 2026-12-24; DESIGN.md §8 "Chat's composer", A card from the hand). The
// composer registers its own box with the hand. This is the thread around it, in whichever chat draws it: a card carried
// over it is answered as the composer answers it and rings the composer, and let go there it lands as a chip in the draft.
// Over a chat that stands over another view it would land nowhere else: what is behind that chat is covered. It asks the
// composer for everything, so where the composer takes no card, neither does the thread.

/** Take cards for the composer over the whole thread around it, while `active`. */
export function useThreadPlace(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    return cardTargets.register({
      id: "chat-thread",
      kind: "prompt",
      layer: TARGET_LAYER.prompt,
      rect: () => (ringNow() === null ? null : (threadNow()?.getBoundingClientRect() ?? null)),
      element: threadNow,
      destination: (at) => composerNow()?.destination?.(at) ?? null,
      answer: (card, at) => {
        const said = composerNow()?.answer(card, at) ?? null;
        const ring = ringNow();
        return said === null || ring === null ? null : { ...said, ring };
      },
      play: async (card, face, at) =>
        (await composerNow()?.play(card, face, at)) ?? { ok: false, note: "" },
    });
  }, [active]);
}

/** The composer's own place: there is one while a thread is on screen. */
function composerNow(): CardTarget | undefined {
  return cardTargets.list().find((place) => place.id === "chat-composer");
}

/** The composer's box, where the ring is drawn; null where it takes no card. */
function ringNow(): DOMRect | null {
  return composerNow()?.rect() ?? null;
}

/** The thread the composer stands in: Chat's own, or that of a chat over another view. */
function threadNow(): Element | null {
  return composerNow()?.element?.()?.closest(".vf-chat-thread, .vf-small-chat") ?? null;
}
