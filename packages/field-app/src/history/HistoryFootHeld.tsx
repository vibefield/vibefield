import { type ReactElement, useEffect, useMemo, useSyncExternalStore } from "react";
import { usePresence } from "../field/desk/agent/presence-store";
import { currentDesk, subscribeDesk } from "../field/desk/desk-door";
import { showOnDesk } from "../field/desk/look-at-object";
import { stickerFace } from "../godview/pane-stickers/PaneToolStickers";
import {
  type PaneStickerItem,
  paneStickerItems,
  shownStickers,
} from "../godview/pane-stickers/pane-stickers-model";
import {
  connectStickerArt,
  type StickerDoorClient,
  useStickerArts,
} from "../godview/pane-stickers/sticker-art";
import {
  type HistoryFootAct,
  type HistoryFootObjects,
  type HistoryFootPile,
  HistoryFootView,
} from "./HistoryFoot";

// WHAT THE SESSION HOLDS, on the conversation's foot (track HB, HB-D4 (a), 2026-12-17): its run's objects from the
// window's at-work feed (`presence-store.ts`, the desk's one subscription), each wearing its kind's art on the desk it
// is on, as a pane's stickers do. It reads the mounted desk (ICE) for each object's kind and props, so it is a chunk
// of its own: `HistoryFoot.tsx` loads it only while the session runs here, and History's own code loads no desk.

/** A sticker's click: Canvas comes forward and the object is looked at (OB-D16's touch A, as a pane's). */
function showFromFoot(item: PaneStickerItem): void {
  void showOnDesk(item);
}

export interface HistoryFootHeldProps {
  readonly act: HistoryFootAct | null;
  readonly made: HistoryFootPile | null;
  /** fieldd's `runtimeRunId` of the session's run on this desktop's floor */
  readonly run: string;
  /** the door the plugins' sticker art comes through (the window's fieldd client); null: no art (blank papers) */
  readonly door: StickerDoorClient | null;
}

/** The foot of a session that runs here: its act and its pile as given, and on the right what its run holds. */
export function HistoryFootHeld({ act, made, run, door }: HistoryFootHeldProps): ReactElement {
  const presence = usePresence();
  const arts = useStickerArts();
  const desk = useSyncExternalStore(subscribeDesk, currentDesk, currentDesk);
  useEffect(() => {
    if (door !== null) connectStickerArt(door);
  }, [door]);
  const objects = useMemo<HistoryFootObjects | null>(() => {
    const { shown, more } = shownStickers(paneStickerItems(presence, run));
    if (shown.length === 0) return null;
    return {
      faces: shown.map((item) => stickerFace(item, run, desk, arts, presence)),
      more,
      onShow: showFromFoot,
    };
  }, [run, presence, desk, arts]);
  return <HistoryFootView act={act} made={made} objects={objects} />;
}
