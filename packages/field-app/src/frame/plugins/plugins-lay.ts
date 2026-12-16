import { Camera, trayTakeProps, Viewport } from "@vibecook/ice";
import type { FrameView } from "@vibefield/contracts";
import { currentDesk, type MountedDesk } from "../../field/desk/desk-door";
import { makeHere } from "../../field/desk/homes/host-make";
import { OUTCOME_WORDS, TARGET_WORDS } from "../cards/cards-words";
import { sayStatus } from "../status-line";
import { getActiveView, requestView } from "../view-state";

// PUT ONE ON THE DESK (MK-S2, 2026-12-16; DESIGN.md §8 "In packs", "The act"): the popup folds and one lies in the middle of
// the desk you see, picked, as one taken off the pegboard does — at its kind's own size, carrying what one taken off the
// board carries (`trayTakeProps`), in the frame you are in — and one undo takes it back. It is made by the host's one maker
// (`makeHere`), as the bar's Comment and a dropped card make one, so a where-made kind's staying props go to this desktop's
// store. A board this window may not write takes nothing, and says so in the desk's own words.
//
// The canvas stands behind every view, so under Godview or History a desk may be mounted and still not be the one you see.
// The frame has a door to Canvas (`requestView`), so the honest thing there is to turn to it and lay one once the host says
// Canvas is the view; a turn the host refused, or a desk that went meanwhile, is said on the status line, for the popup has
// folded by then.

/** A making's outcome: laid, or why not in the desk's words. */
export type Laid = { readonly ok: true } | { readonly ok: false; readonly words: string };

/** The doors a lay goes through: the frame's (`FRAME_LAY_DOORS`), or a test's. */
export interface LayDoors {
  view(): FrameView;
  toCanvas(): Promise<void>;
  desk(): MountedDesk | null;
  say(words: string): void;
}

export const FRAME_LAY_DOORS: LayDoors = {
  view: getActiveView,
  toCanvas: () => requestView("canvas"),
  desk: currentDesk,
  say: (words) => sayStatus({ id: "plugins.lay", text: words }),
};

/** One of `type` in the middle of the view of `desk`, selected: one spawn, one undo step. */
export function layOnDesk(desk: MountedDesk | null, type: string): Laid {
  if (desk === null) return { ok: false, words: OUTCOME_WORDS.notPlaced };
  const { engine } = desk;
  const session = engine.docs.current();
  if (session === undefined || session.readOnly)
    return { ok: false, words: TARGET_WORDS.deskReadOnly };
  const kind = engine.catalog.widget(type);
  if (kind === undefined) return { ok: false, words: OUTCOME_WORDS.notPlaced };
  const { w, h } = kind.defaultSize;
  const camera = engine.world.getResource(Camera);
  const view = engine.world.getResource(Viewport);
  const zoom = camera?.zoom ?? 1;
  const props = kind.tray === undefined ? undefined : trayTakeProps(kind.tray);
  try {
    const made = makeHere(engine, type, {
      x: (camera?.x ?? 0) + ((view?.w ?? 0) / zoom - w) / 2,
      y: (camera?.y ?? 0) + ((view?.h ?? 0) / zoom - h) / 2,
      w,
      h,
      ...(props === undefined ? {} : { props }),
    });
    if (!made.ok) return { ok: false, words: OUTCOME_WORDS.notPlaced };
    engine.ops.setSelection([made.e]);
    return { ok: true };
  } catch {
    // ICE refuses a spawn by throwing (a document gone, a prop its schema refuses): nothing was made
    return { ok: false, words: OUTCOME_WORDS.notPlaced };
  }
}

/**
 * Put one of `type` on the desk you see. On Canvas it is laid at once, and the answer says whether the popup may fold (it
 * stays, saying why, when the desk takes nothing). Under another view `fold` runs first, then the frame turns to Canvas and
 * it is laid there; a refusal then is said on the status line. Resolves when it is laid or said.
 */
export async function putOneOnDesk(
  type: string,
  fold: () => void,
  doors: LayDoors = FRAME_LAY_DOORS,
): Promise<Laid> {
  if (doors.view() === "canvas") {
    const laid = layOnDesk(doors.desk(), type);
    if (laid.ok) fold();
    return laid;
  }
  fold();
  await doors.toCanvas();
  const laid =
    doors.view() === "canvas"
      ? layOnDesk(doors.desk(), type)
      : { ok: false as const, words: OUTCOME_WORDS.notPlaced };
  if (!laid.ok) doors.say(laid.words);
  return laid;
}
