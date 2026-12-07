import { useEffect } from "react";
import { getActiveView, subscribeActiveView } from "../../../frame/view-state";
import { currentDesk, subscribeDesk } from "../desk-door";
import { createDeskGlass } from "./desk-glass-carrier";

// THE GLASS IN THE DESK'S FRAME, MOUNTED (LG-2b, 2026-12-06; DESIGN.md §5 "The glass in the desk's frame"). Mounted as
// `<Desk>`'s child in the Canvas stage, beside the at-work marks and the peers, it gives the document the glass's one
// carrier (`desk-glass-carrier.ts`) for as long as the stage stands, over the product's own facts: the desk the stage
// publishes (the desk door), the window's view (the frame's view store), the cover's element, the boxes the field
// recedes, and the page's layers over the canvas that follow things on the desk. It draws nothing of its own.

/** The page's layers over the desk's canvas that follow things on it (DESIGN.md §5 "What lies under a piece"): the
 * at-work marks' (at-work.css), the peers' (peers.css) and the pegboard's chrome (pegboard.css) — each `position:
 * absolute; inset: 0` in a box the canvas's own size. A carried piece's hole is cut in each. */
export const DESK_GLASS_LAYERS = ".vf-atwork, .vf-peers, .vf-pegboard";

/** The cover the covered views live in (view-frame.css; ViewCover.tsx stamps its `data-cover`). */
const COVER = ".vf-cover";

/** The boxes the field recedes (field.tsx stamps them; styles/base.css and frame/peek.css recede by the stamps): the
 * scene, the canvas's own box, and the frame's box, the pieces' (LG-2b's recede fact, 2026-12-06). */
const RECEDES = ".field-scene, .field-recede";

export function DeskGlassInTheFrame(): null {
  useEffect(
    () =>
      createDeskGlass({
        document,
        current: currentDesk,
        subscribe: subscribeDesk,
        canvasShown: () => getActiveView() === "canvas",
        subscribeView: subscribeActiveView,
        cover: () => document.querySelector(COVER),
        recedes: () => document.querySelectorAll(RECEDES),
        layers: () => document.querySelectorAll<HTMLElement>(DESK_GLASS_LAYERS),
      }).attach(),
    [],
  );
  return null;
}
