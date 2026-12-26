import type { FrameView, SparkId } from "@vibefield/contracts";
import {
  type ReactElement,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { SmallChat, type SmallChatProps } from "../../chat/SmallChat";
import { rowSparks } from "../../chat/spark-pins";
import { useSparkShown, useSparksShown } from "../../chat/spark-shown";
import { chooseSparkByHand, useSparkPins, useThreadMarks } from "../../chat/sparks-feed";
import { lastingMarkOf } from "../../chat/thread-marks";
import { useReducedMotion } from "../../field/desk/bar/bar-motion";
import { isNewTerminalChord, listenForProductChord } from "../../field/product-chords";
import { isField } from "../cards/caret";
import { useGodviewDeckMaximized } from "../deck-door";
import type { FrameSurface } from "../frame-surface";
import { dropRepeatsOf, dropRestOfSentence } from "../held-key";
import { useFindStep } from "../Peek";
import { openSparkChat, publishSparkChatDoor, type StarBox } from "../spark-chat-door";
import { requestView } from "../view-state";
import type { ViewKeys } from "../views";
import { pinForKey, SPARKS_ROW, sparksRowSaid } from "./row-model";
import { publishSparksRowWidth } from "./row-width";
import { SmallChatShell } from "./SmallChatShell";
import { type SparksRowStar, SparksRowView } from "./SparksRowView";
import {
  foldSmallChat,
  openSmallChat,
  type SmallChatNow,
  smallChatNow,
  useSmallChat,
} from "./small-chat";

// SPARKS IN EVERY VIEW (SA-6, SA-7, 2026-12-24; DESIGN.md §8 "The sparks' row", "A spark's chat, over any view"): the
// frame's one owner of the pinned sparks and of the chat a star opens. Mounted once for the window's life, so nothing
// here goes as the view changes. It holds the door every star calls (`spark-chat-door.ts`), the pins' keys, and what the
// head's centre gives up to the row (`row-width.ts`). Which chat stands is the window's own small store
// (`small-chat.ts`), for Chat reads it too. It hangs that chat from the row: Chat's own thread and composer
// (`chat/SmallChat.tsx`) in the glass (`SmallChatShell.tsx`), and where the keyboard goes as it opens and folds. What
// the row looks like is `SparksRowView.tsx`'s.

function onWindowResize(fn: () => void): () => void {
  window.addEventListener("resize", fn);
  return () => window.removeEventListener("resize", fn);
}

/** What the chat is handed of the window's, which is what Chat's view is handed (`ChatView`). */
type ChatDoors = Omit<
  SmallChatProps,
  "spark" | "active" | "folded" | "openings" | "onMinimize" | "onOpenInChat"
>;

export interface SparksAnywhereProps extends ChatDoors {
  readonly view: FrameView;
  readonly keys: ViewKeys;
  /** Folds what lies over the window, and says whether anything did (`useFoldSurfaces`). */
  readonly onFoldSurfaces: () => boolean;
  /** Settings, which is none of the frame's surfaces, stands over the window: the chat under it is out of reach. */
  readonly settingsOpen: boolean;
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

export function SparksAnywhere({
  view,
  keys,
  onFoldSurfaces,
  settingsOpen,
  ...doors
}: SparksAnywhereProps): ReactElement {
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

  /** The last opening by hand: by a star, or its key. A spark just made opens its chat by itself (`NewSparkSheet.tsx`), and
   * you may be writing elsewhere by then, so that one is given no caret. */
  const [byHand, setByHand] = useState(0);
  const open = useCallback(
    (spark: SparkId, from: StarBox | null) => {
      const standing = smallChatNow();
      const stands = !inChat && standing?.open === true && standing.spark === spark;
      // Only an opening folds what lies over the window, so the star of an open chat folds that chat alone. Its key,
      // pressed while something lies over it, folds that, and the chat is back in sight.
      const folded = !(stands && from !== null) && onFoldSurfaces();
      if (inChat) {
        chooseSparkByHand(spark);
        return;
      }
      openSmallChat(spark, from, folded);
      const now = smallChatNow();
      if (now?.open) setByHand(now.seq);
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

  // The chat stands before the row, whose label lies over it. In Chat's own view none does: Chat takes the thread as it
  // shows, in that same commit, for two of one thread are never drawn at once.
  return (
    <>
      {inChat || small === null ? null : (
        <ChatFromRow
          small={small}
          byHand={byHand}
          stars={stars}
          bar={bar}
          keys={keys}
          settingsOpen={settingsOpen}
          doors={doors}
        />
      )}
      <SparksRowView
        stars={stars}
        keys={keys}
        bar={bar}
        step={step}
        opens={!inChat}
        onOpen={openSparkChat}
        onFold={foldSmallChat}
      />
    </>
  );
}

const openInChat = (): void => void requestView("assistant");

/** The chat hung from the row, open or folded into its star. Another star turns it to its spark in the same place, so it
 * is never keyed by one. */
function ChatFromRow({
  small,
  byHand,
  stars,
  bar,
  keys,
  settingsOpen,
  doors,
}: {
  readonly small: SmallChatNow;
  readonly byHand: number;
  readonly stars: readonly SparksRowStar[];
  readonly bar: boolean;
  readonly keys: ViewKeys;
  readonly settingsOpen: boolean;
  readonly doors: ChatDoors;
}): ReactElement {
  const { spark, open, from, seq } = small;
  const shown = useSparkShown(spark);
  const { root, onEscape } = useChatKeyboard(small, shown !== null, settingsOpen, keys);
  // Chat's own view takes the chat down: an opening by hand before this one was drawn is none of its own
  const [first] = useState(seq);

  // What it takes of the window's right, its 440 and the 16 beside it (small-chat-shell.css): the status line centres on
  // the rest (status-line.css).
  useLayoutEffect(() => {
    if (!open) return;
    const { style } = document.documentElement;
    style.setProperty("--vf-spark-chat-room", "456px");
    return () => void style.removeProperty("--vf-spark-chat-room");
  }, [open]);

  return (
    <SmallChatShell
      ref={root}
      name={shown?.name ?? null}
      spark={spark}
      stars={stars}
      bar={bar}
      open={open}
      under={settingsOpen}
      from={from}
      onFold={onEscape}
    >
      <SmallChat
        {...doors}
        spark={spark}
        active={open && !settingsOpen}
        folded={!open}
        openings={byHand < first ? 0 : byHand}
        onMinimize={foldSmallChat}
        onOpenInChat={openInChat}
      />
    </SmallChatShell>
  );
}

/** A caret in an editor, or what is selected there. */
type Caret = Parameters<Selection["setBaseAndExtent"]>;

/** Where it stands in `field`; null in an input or a text area, which keep their own. */
function caretIn(field: Node): Caret | null {
  const said = document.getSelection();
  if (!said?.anchorNode || !said.focusNode || !field.contains(said.anchorNode)) return null;
  return [said.anchorNode, said.anchorOffset, said.focusNode, said.focusOffset];
}

/** Gives `field` the keyboard and stands its caret at `caret`: an editor that is given the keyboard may start at its
 * beginning. */
function giveBack(field: HTMLElement, caret: Caret | null): void {
  field.focus({ preventScroll: true });
  if (caret !== null && field.contains(caret[0]))
    document.getSelection()?.setBaseAndExtent(...caret);
}

/** Where the keyboard goes (DESIGN.md §8 "A spark's chat, over any view", The keyboard). The chat's composer takes it at
 * each opening. Here is where it goes as the chat folds, back to what had it before; that it stays in the chat as another
 * spark's takes the place, and is in the message again once Settings, `under` which the chat stood, has gone; and that
 * while you write in the chat, no terminal that comes up behind it takes it from you. A chat that goes for good gives it to
 * nothing: what you were still typing would run in the terminal it went back to. Nor is that the desk's. */
function useChatKeyboard(
  { spark, open, seq }: SmallChatNow,
  listed: boolean,
  under: boolean,
  keys: ViewKeys,
): { readonly root: RefObject<HTMLElement | null>; readonly onEscape: () => void } {
  const root = useRef<HTMLElement>(null);
  /** What in the chat has the keyboard, read as this renders: the commit may take it off the page, and nothing has the
   * keyboard then. */
  const had = useRef<HTMLElement | null>(null);
  const at = document.activeElement;
  had.current = at instanceof HTMLElement && root.current?.contains(at) ? at : null;
  /** Something else on the page had it then: search, the palette, or a terminal. */
  const elsewhere = useRef(false);
  elsewhere.current = had.current === null && at !== null && at !== document.body;
  /** The chat was open as this renders: another star's opening is a turn of it. */
  const stands = useRef(false);
  /** What had the keyboard each time it came into the chat, while it stands, the latest last: a surface opened meanwhile
   * has it for a moment, and is gone when the chat folds. null, and then the first: nothing had it. */
  const before = useRef<(HTMLElement | null)[]>([]);
  /** The chat folded with the keyboard in it. */
  const owes = useRef(false);
  /** What in the chat had the keyboard as Settings came over it, and where its caret stood. */
  const covered = useRef<[field: HTMLElement, caret: Caret | null] | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `seq` is an opening, counted: another star's chat opens where one is open
  useLayoutEffect(() => {
    const holds = (it: EventTarget | null): boolean =>
      it instanceof Node && root.current?.contains(it) === true;
    const turned = stands.current;
    stands.current = open;
    if (!open) {
      // read now, before the browser takes the keyboard from what has just gone out of reach
      owes.current ||= holds(document.activeElement);
      return;
    }
    // A message is its spark's own, so a turn to another spark takes the one you are writing in off the page. The glass has
    // the keyboard until the next message takes it, if it does: what you type on is neither the desk's nor that spark's.
    if (had.current?.isConnected === false) root.current?.focus({ preventScroll: true });
    // one opened by its key in Settings, in search or in the palette, over a chat you were writing in, is a turn of that one
    const turn = turned && elsewhere.current;
    if (!holds(document.activeElement) && covered.current === null && !turn) before.current = [];

    // A terminal takes the keyboard by itself: as Godview shows, as it comes up, which may be seconds after, and as its
    // pane is made the one in use. What you were typing here would run in a shell. So one that takes it from the chat's
    // message gives it back at once, unless the last thing you did sends it there: a press outside the chat, Tab, or ⌘T,
    // whose terminal is a moment in coming.
    let sent = false;
    let returning = false;
    let pressed: string | null = null;
    // followed as it moves, and read again as the message loses the keyboard: a browser may take it from the page first
    let caret: Caret | null = null;
    const noteCaret = (field: EventTarget | null): void => {
      if (holds(field)) caret = caretIn(field as Node) ?? caret;
    };
    const onCaret = (): void => noteCaret(document.activeElement);
    const steals = (from: EventTarget | null, to: EventTarget | null): boolean =>
      !sent &&
      holds(from) &&
      isField(from) &&
      (to as Element | null)?.closest(".vf-godview") != null;
    const onPress = (event: PointerEvent): void => {
      sent = !holds(event.target);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (holds(event.target)) pressed = event.key;
      sent = event.key === "Tab" || isNewTerminalChord(event, keys);
    };
    // Nobody is told of it, there and back. A terminal that hears it has the keyboard asks for it again in the next frame,
    // so the two would pass it to and fro for good; and the message, told that it lost it, would fold the list of @.
    const onLeave = (event: FocusEvent): void => {
      const { target, relatedTarget: to } = event;
      if (returning || steals(target, to)) event.stopPropagation();
      noteCaret(target);
    };
    const onTake = (event: FocusEvent): void => {
      const { target, relatedTarget: from } = event;
      if (returning) event.stopPropagation();
      else if (holds(target)) {
        sent = false;
        // from nowhere is also how it comes back with the window
        if (!holds(from) && (from !== null || before.current.length === 0)) {
          const standing = before.current.filter((it) => it?.isConnected !== false);
          before.current = [...standing, from as HTMLElement | null];
        }
      } else if (steals(from, target)) {
        event.stopPropagation();
        returning = true;
        giveBack(from as HTMLElement, caret);
        returning = false;
      }
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("focusout", onLeave, true);
    window.addEventListener("focusin", onTake, true);
    document.addEventListener("selectionchange", onCaret);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("focusout", onLeave, true);
      window.removeEventListener("focusin", onTake, true);
      document.removeEventListener("selectionchange", onCaret);
      // the key pressed last in the chat may still be held as it folds (an Escape, a Return on Minimize), turns or goes
      if (pressed !== null) dropRepeatsOf(pressed);
    };
  }, [open, seq, keys]);

  // A spark that leaves the list takes its chat with it (`SmallChat.tsx`), and nothing has the keyboard then: what you were
  // still typing is no terminal's, where it might go back to, nor the desk's.
  const stood = useRef(listed);
  useLayoutEffect(() => {
    if (stood.current && !listed && had.current !== null) dropRestOfSentence();
    stood.current = listed;
  }, [listed]);

  // Settings gives the keyboard back itself, to what had it as its panel is first drawn. The first time in a window that is
  // once its code has come, and by then the browser has taken the keyboard from the chat, which is out of reach.
  useLayoutEffect(() => {
    if (under) covered.current = had.current && [had.current, caretIn(had.current)];
  }, [under]);
  useEffect(() => {
    if (under || covered.current === null) return;
    const [field, caret] = covered.current;
    covered.current = null;
    if (document.activeElement === document.body) giveBack(field, caret);
  }, [under]);

  // Given back in an effect and never in a layout effect's cleanup, where React hears no focus: a star claims its keys as
  // it hears that it has it (`SparkStarButton.tsx`).
  useEffect(() => {
    if (open || !owes.current) return;
    owes.current = false;
    // the browser gives none to what has gone, is hidden or is out of reach
    const takes = (it: HTMLElement | null): boolean => {
      it?.focus({ preventScroll: true });
      return it !== null && document.activeElement === it;
    };
    const inRow = (which: string): HTMLElement | null =>
      document.querySelector(`.vf-sparks-row > ${which}`);
    if ([...before.current].reverse().some(takes)) return;
    // else to the spark's star, and where that leaves the row with its chat, to the row's one stop of Tab
    if (before.current[0] !== null && [`[id$="${spark}"]`, '[tabindex="0"]'].map(inRow).some(takes))
      return;
    (document.activeElement as HTMLElement | null)?.blur();
  }, [open, spark]);

  // Escape is pressed in the chat, and the composer has let go of the caret by the time the key comes to the glass
  const onEscape = useCallback(() => {
    owes.current = true;
    foldSmallChat();
  }, []);

  return { root, onEscape };
}
