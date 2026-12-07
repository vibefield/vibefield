import { useEffect } from "react";
import { getActiveView, subscribeActiveView } from "../../../frame/view-state";
import { currentDesk, subscribeDesk } from "../desk-door";
import { createDeskGlass } from "./desk-glass-carrier";

// THE GLASS IN THE DESK'S FRAME, MOUNTED (LG-2b, 2026-12-06; DESIGN.md §5 "The glass in the desk's frame"). Mounted as
// `<Desk>`'s child in the Canvas stage, beside the at-work marks and the peers, it gives the document the glass's one
// carrier (`desk-glass-carrier.ts`) for as long as the stage stands, over the product's own facts: the desk the stage
// publishes (the desk door), the window's view (the frame's view store), the cover's element, the boxes the field
// recedes, and what the page's layers report placing over the canvas (the window's registry, the carrier's default).
// It draws nothing of its own.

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
      }).attach(),
    [],
  );
  return null;
}
