import type { FrameView } from "@vibefield/contracts";
import {
  type MutableRefObject,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  threadOnScreen,
  useCellMark,
  useNeedsNoNews,
  useSparksNeedingYou,
  useThreadOnScreen,
} from "../chat/sparks-feed";
import { emitViewKeyMarker } from "../development-console";
import { listenForProductChord } from "../field/product-chords";
import { historyImporting, useIndexStatus } from "../history/first-reading";
import { getHost } from "../host";
import { useSoundAttention } from "../sound/useSoundAttention";
import { Composer, type LineActs } from "./Composer";
import type { FrameSurface } from "./frame-surface";
import { openSparkChat } from "./spark-chat-door";
import { type CoverState, coverAfter, coverAt, ViewCoverView } from "./ViewCover";
import { type ViewKeyPress, type ViewsNote, ViewsTrackView } from "./ViewsTrack";
import { requestView, useActiveView } from "./view-state";
import { FRAME_VIEWS, viewForKey, viewKeysOf } from "./views";

// THE VIEW FRAME (One Frame FR-1; DESIGN.md §10, §8, §6) — the controller.
// It reads the window's view from its one owner (main, mirrored by
// `view-state.ts`), asks that owner for another, and draws the frame over the
// views: the cover the covered views live in, and the line above it with the
// views track at its left end (FR-2; the line's own controller is
// `Composer.tsx`). What it owns is only presentation — the ⌘-held light, the
// key's dip, the note that a spark needs you, and which motion the cover is
// making —
// never the view, and never which of the frame's surfaces is open, which has
// its own one owner (`frame-surface.ts`).

/** How long ⌘ is held alone before the keys light (DESIGN.md §8): long enough
 * that ⌘C and ⌘V never set it off. */
const HOLD_MS = 400;

export function ViewFrame({
  godview,
  history,
  chat,
  surface,
  onSurfaceChange,
  lineActs,
}: {
  godview: ReactNode;
  /** History's view (AR-8c: rosetta's room, `history/HistoryView.tsx`), drawn
   * once History has first been opened and kept after; `active` is whether it
   * is the view showing. */
  history?: (active: boolean) => ReactNode;
  /** Chat's view (SP-1b), drawn once Chat has first been opened and kept
   * after, as History's is; `active` is whether it is the view showing. */
  chat?: (active: boolean) => ReactNode;
  /** The frame's open surface, from its one owner. */
  surface: FrameSurface | null;
  onSurfaceChange: (next: FrameSurface | null) => void;
  /** Where the line lends its acts to the palette (One Frame FR-3). */
  lineActs?: MutableRefObject<LineActs | null>;
}): ReactElement {
  const view = useActiveView();
  const [keys] = useState(() => viewKeysOf(getHost().platform));
  // SD-2 — where this window's agents are, for the field's sounds (§14 rules 3 and 9)
  useSoundAttention();
  const [held, setHeld] = useState(false);
  const [press, setPress] = useState<ViewKeyPress | null>(null);
  const presses = useRef(0);
  const pendingView = useRef<Promise<void> | null>(null);
  const current = useRef(view);
  current.current = view;
  // AO-4b — History's cell carries the arc while History imports, heard pushed
  // (`index.status.subscribe`), whether or not History was ever opened.
  const importing = historyImporting(useIndexStatus());
  // CH-D4, SP-1d, CP-3 — the window's one feed (`chat/sparks-feed.ts`): Chat's cell takes its mark in another view
  // (the orange dot while a needs-you dot stands, which lasts until its thread is opened, else the cyan one while a
  // thread is unread), and each thing that STARTS to need you there says so over the cell, once: a spark's own run
  // blocking, or a new item for it in the queue — each item a need of its own (a reading of CP3-D8), so a second
  // question from a spark already waiting on you says it again, while the dot stays one dot. What needed you before
  // the first reading of the board and the queue is no news, and so is what a first reading finds that comes only
  // after a refusal the feed asked past (`useNeedsNoNews`); the dot says it. Nor is it said of the spark whose thread
  // is on screen in a chat over this view: you are looking at it (SA-10, 2026-12-24). The cell has one note at a time: of
  // several that begin on one reading the first in Chat's list is said, of those that begin while a note keeps its place
  // the last (`ViewsTrack.tsx`), and the dot stands for the others.
  const mark = useCellMark();
  const needing = useSparksNeedingYou();
  const noNews = useNeedsNoNews();
  const onScreen = useThreadOnScreen();
  const [note, setNote] = useState<ViewsNote | null>(null);
  const notes = useRef(0);
  const seen = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (needing === null) return;
    const before = seen.current;
    seen.current = new Set(needing.flatMap((entry) => entry.needs));
    if (before === null || current.current === "assistant") return;
    const fresh = needing.find(
      (entry) =>
        entry.spark.id !== threadOnScreen() &&
        entry.needs.some((need) => !before.has(need) && !noNews.has(need)),
    );
    if (fresh === undefined) return;
    notes.current += 1;
    setNote({
      seq: notes.current,
      spark: fresh.spark.id,
      name: fresh.spark.name,
      seed: fresh.spark.face.seed,
      status: fresh.status,
    });
  }, [needing, noNews]);

  // The cover's motion is decided when the view changes and KEPT until the
  // next change, so an unrelated render mid-fade (a dip, the ⌘ light) can never
  // cancel a swap's fade. React's own "state from the previous render" pattern.
  const [shown, setShown] = useState<FrameView>(view);
  const [cover, setCover] = useState<CoverState>(() => coverAt(view));
  if (shown !== view) {
    setShown(view);
    setCover(coverAfter(cover, shown, view));
    // in Chat the spark's row says it, and the note is not said again on the way back
    if (view === "assistant") setNote(null);
  }
  // History's view (AR-8c) mounts on History's first open — rosetta's room reads
  // the whole catalog and holds a stream per open session, none of which a
  // window that never shows History should pay for — and stays mounted after,
  // so ⌘3 out and back in keeps its scroll, its selection and its open stream.
  const [historyOpened, setHistoryOpened] = useState(view === "history");
  if (view === "history" && !historyOpened) setHistoryOpened(true);
  // Chat's view (SP-1b) mounts the same way: on its first open, and kept.
  const [chatOpened, setChatOpened] = useState(view === "assistant");
  if (view === "assistant" && !chatOpened) setChatOpened(true);

  /** A view was chosen — by its key or by its cell — and is asked of the
   * owner. Only a key dips the thumb (the button is the key) and tells the
   * probe what it did. */
  const choose = useCallback((asked: FrameView, fromKey: boolean): void => {
    const from = current.current;
    const cell = FRAME_VIEWS.find((entry) => entry.view === asked);
    const moved = asked !== from;
    if (fromKey) {
      presses.current += 1;
      setPress({ seq: presses.current, moved });
      if (cell) {
        emitViewKeyMarker({
          key: cell.digit,
          view: asked,
          from,
          outcome: moved ? "moved" : "stayed",
        });
      }
    }
    // A fast A → B → A can arrive before main publishes B. Forward that last
    // choice too. Only the host's publication ever moves the visible thumb.
    if (moved || pendingView.current !== null) {
      const request = requestView(asked);
      pendingView.current = request;
      void request.then(() => {
        if (pendingView.current === request) pendingView.current = null;
      });
    }
  }, []);

  // ⌘1–⌘4 — product chords (GT-D21): the window's capture phase, stopped there,
  // so a focused pane never sees them. (Ghostty binds ⌘1–⌘8 to goto_tab; the
  // workspace's own window listener still hears the key after this one and
  // consumes it with nothing to do — the deck has no tabs.) A held key's
  // repeats are claimed too, and do nothing.
  useEffect(
    () =>
      listenForProductChord(
        (event) => viewForKey(event, keys) !== null,
        (event) => {
          const asked = viewForKey(event, keys);
          if (asked === null || event.repeat) return;
          choose(asked, true);
        },
      ),
    [choose, keys],
  );

  const covered = view !== "canvas";
  // Under a cover the field is frozen and out of reach (DESIGN.md §6), and so
  // must its keys be: the canvas's keymap listens on the window for any key no
  // control claims, so with nothing focused — History's room holds no control —
  // Delete or ⌘Z would act on a selection nobody can see. A key aimed at the
  // document itself is stopped on the capture phase, where the product's own
  // chords (this node's other listeners) still run; a key aimed at a view's
  // control, a dialog or the frame goes on as ever. (FieldView makes the field
  // inert under a cover, so nothing in it can hold the keyboard either.)
  useEffect(() => {
    if (!covered) return;
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target;
      if (target === document || target === document.body || target === document.documentElement) {
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [covered]);

  // ⌘ held ALONE for 400ms lights the keys; letting go, another key with it, a
  // pointerdown, a wheel or the window losing focus puts them out (§8). Heard
  // on the capture phase for the same reason as the chords: a focused pane
  // consumes its keys at the target.
  useEffect(() => {
    const modifier = keys === "mac" ? "Meta" : "Control";
    let timer: number | null = null;
    const out = (): void => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      setHeld(false);
    };
    const onDown = (event: KeyboardEvent): void => {
      if (event.key !== modifier) {
        out();
        return;
      }
      if (event.repeat || timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        setHeld(true);
      }, HOLD_MS);
    };
    const onUp = (event: KeyboardEvent): void => {
      if (event.key === modifier) out();
    };
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("wheel", out, { capture: true, passive: true });
    window.addEventListener("blur", out);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keyup", onUp, true);
      window.removeEventListener("pointerdown", out, true);
      window.removeEventListener("wheel", out, { capture: true });
      window.removeEventListener("blur", out);
    };
  }, [keys]);

  const select = useCallback((asked: FrameView) => choose(asked, false), [choose]);

  // Reuse a kept view until either its inputs or its own visibility change.
  // A thumb press, badge or switch between two other views costs it no render.
  const historyActive = view === "history";
  const chatActive = view === "assistant";
  const historyPanel = useMemo(
    () => (historyOpened ? history?.(historyActive) : null),
    [historyOpened, history, historyActive],
  );
  const chatPanel = useMemo(
    () => (chatOpened ? chat?.(chatActive) : null),
    [chatOpened, chat, chatActive],
  );

  return (
    <>
      <ViewCoverView
        view={view}
        content={cover.content}
        motion={cover.motion}
        godview={godview}
        history={historyPanel}
        chat={chatPanel}
      />
      <Composer
        view={view}
        keys={keys}
        surface={surface}
        onSurfaceChange={onSurfaceChange}
        {...(lineActs === undefined ? {} : { actsRef: lineActs })}
        track={
          <ViewsTrackView
            view={view}
            keys={keys}
            held={held}
            press={press}
            onSelect={select}
            importing={importing}
            mark={view === "assistant" ? null : mark}
            note={note}
            onOpenSpark={openSparkChat}
            onScreen={onScreen}
          />
        }
      />
    </>
  );
}
