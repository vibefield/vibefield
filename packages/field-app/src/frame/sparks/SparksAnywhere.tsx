import type { FrameView, SparkId } from "@vibefield/contracts";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { rowSparks } from "../../chat/spark-pins";
import { useSparksShown } from "../../chat/spark-shown";
import { chooseSpark, useSparkPins, useThreadMarks } from "../../chat/sparks-feed";
import { lastingMarkOf } from "../../chat/thread-marks";
import { useReducedMotion } from "../../field/desk/bar/bar-motion";
import { listenForProductChord } from "../../field/product-chords";
import { useGodviewDeckMaximized } from "../deck-door";
import type { FrameSurface } from "../frame-surface";
import { useFindStep } from "../Peek";
import { openSparkChat, publishSparkChatDoor, type StarBox } from "../spark-chat-door";
import type { ViewKeys } from "../views";
import { pinForKey, SPARKS_ROW, sparksRowSaid } from "./row-model";
import { publishSparksRowWidth } from "./row-width";
import { type SparksRowStar, SparksRowView } from "./SparksRowView";
import { foldSmallChat, openSmallChat, smallChatNow, useSmallChat } from "./small-chat";

// SPARKS IN EVERY VIEW (SA-6, 2026-12-24; DESIGN.md §8 "The sparks' row"): the frame's one owner of the pinned sparks
// and of the chat a star opens. Mounted once for the window's life, so nothing here goes as the view changes. It holds
// the door every star calls (`spark-chat-door.ts`), the pins' keys, and what the head's centre gives up to the row
// (`row-width.ts`). Which chat stands is the window's own small store (`small-chat.ts`), for Chat reads it too. What the
// row looks like is `SparksRowView.tsx`'s.

function onWindowResize(fn: () => void): () => void {
  window.addEventListener("resize", fn);
  return () => window.removeEventListener("resize", fn);
}

export interface SparksAnywhereProps {
  readonly view: FrameView;
  readonly keys: ViewKeys;
  /** Folds what lies over the window, and says whether anything did (`useFoldSurfaces`). */
  readonly onFoldSurfaces: () => boolean;
}

/** Folds the frame's open surface, whichever it is, and Settings, and says whether one was open: a spark's chat is none
 * of them, and opens over none (DESIGN.md §10). */
export function useFoldSurfaces({
  surface,
  onSurfaceChange,
  settingsOpen,
  onCloseSettings,
}: {
  readonly surface: FrameSurface | null;
  readonly onSurfaceChange: (next: FrameSurface | null) => void;
  readonly settingsOpen: boolean;
  readonly onCloseSettings: () => void;
}): () => boolean {
  const open = surface !== null || settingsOpen;
  return useCallback(() => {
    onSurfaceChange(null);
    onCloseSettings();
    return open;
  }, [open, onSurfaceChange, onCloseSettings]);
}

export function SparksAnywhere({ view, keys, onFoldSurfaces }: SparksAnywhereProps): ReactElement {
  // In Chat's own view no chat stands over it: a star chooses Chat's thread
  const inChat = view === "assistant";
  const small = useSmallChat();
  const chat = !inChat && small?.open ? small : null;

  const pins = useSparkPins();
  const shown = useSparksShown(rowSparks(pins, chat === null ? [] : [chat.spark]));
  const marks = useThreadMarks();
  const stars = useMemo(
    () =>
      shown.flatMap((spark): SparksRowStar[] => {
        if (spark === null) return [];
        const pin = pins.indexOf(spark.spark);
        const open = spark.spark === chat?.spark;
        return [
          {
            ...spark,
            lasting: lastingMarkOf(spark, marks.get(spark.spark) ?? null),
            pin: pin < 0 ? null : pin,
            open,
            from: open && pin < 0 ? chat.from : null,
          },
        ];
      }),
    [shown, marks, pins, chat],
  );

  const open = useCallback(
    (spark: SparkId, from: StarBox | null) => {
      const standing = smallChatNow();
      const stands = !inChat && standing?.open === true && standing.spark === spark;
      // Only an opening folds what lies over the window, so the star of an open chat folds that chat alone. Its key,
      // pressed while something lies over it, folds that, and the chat is back in sight.
      const folded = !(stands && from !== null) && onFoldSurfaces();
      if (inChat) chooseSpark(spark);
      else openSmallChat(spark, from, folded);
    },
    [inChat, onFoldSurfaces],
  );
  useEffect(() => publishSparkChatDoor(open), [open]);

  // ⌘5–⌘9 — product chords, as the views' four are (`ViewFrame.tsx`): caught before a focused pane, a held key's
  // repeats claimed and nothing done. One with no pin behind it is nobody's, and goes on to what has the keyboard.
  useEffect(() => {
    const pinned = (event: KeyboardEvent): SparkId | undefined => {
      const pin = pinForKey(event, keys);
      return pin === null ? undefined : pins[pin];
    };
    return listenForProductChord(
      (event) => pinned(event) !== undefined,
      (event) => {
        const spark = pinned(event);
        if (spark !== undefined && !event.repeat) openSparkChat(spark, null);
      },
    );
  }, [pins, keys]);

  // What it takes of the head, also while the stars stand in the terminals' bar: the centre is behind the terminals
  // there, so a change of view never moves it. A window made narrower says so only where the row then takes less.
  const width = useSyncExternalStore(onWindowResize, () =>
    sparksRowSaid(
      stars.map(() => SPARKS_ROW.head.star),
      window.innerWidth,
    ),
  );
  useLayoutEffect(() => publishSparksRowWidth(width), [width]);
  useLayoutEffect(() => () => publishSparksRowWidth(0), []);

  // In the terminals' title bar while they fill the window, and out of it on search's own two steps (GV-D11)
  const { bar, step } = useFindStep(
    view === "godview",
    useGodviewDeckMaximized(),
    useReducedMotion(),
  );

  // The chat hangs from the row and stands before it here (SA-7; DESIGN.md §8 "A spark's chat, over any view").
  return (
    <SparksRowView
      stars={stars}
      keys={keys}
      bar={bar}
      step={step}
      opens={!inChat}
      onOpen={openSparkChat}
      onFold={foldSmallChat}
    />
  );
}
