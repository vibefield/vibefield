import type { FrameView, SparkId } from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { SparkStatus } from "@vibefield/design-kit/spark-face";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  useEffect,
  useState,
} from "react";
import type { ThreadMark } from "../chat/thread-marks";
import { SparkStarButton } from "./SparkStarButton";
import {
  FRAME_VIEWS,
  type FrameViewCell,
  type ViewKeys,
  viewKeyLabel,
  viewKeyParts,
  viewKeyShortcut,
} from "./views";
import "./view-frame.css";

// THE VIEWS TRACK (DESIGN.md §8; One Frame FC-D2, FC-D11, FC-D17) — the frame's
// way to each view, controller-free so the catalog mounts this exact markup on
// fixtures. Four cells, each printing its key under its glyph; the thumb is the
// key that is down. It is the line's left end (FR-2: `ComposerLineView` takes
// it as a slot), on the line's glass; FR-1 drew it there alone.

/** One press of a view's key (⌘ + a digit), for the thumb's 1px dip. `seq`
 * counts presses, so the same key pressed twice dips twice; `moved` holds the
 * dip until the thumb has landed on the cell it slid to. */
export interface ViewKeyPress {
  readonly seq: number;
  readonly moved: boolean;
}

/** CH-D4 — a spark that started to need you while the window is in another view, as the note over Chat's cell
 * says it (DESIGN.md §8 "Chat's list"). `seq` counts the notes, so a spark that asks again says it again. */
export interface ViewsNote {
  readonly seq: number;
  readonly spark: SparkId;
  readonly name: string;
  readonly seed: number;
  readonly status: SparkStatus;
}

export interface ViewsTrackViewProps {
  /** The window's view: the cell the thumb sits under. */
  view: FrameView;
  /** ⌘ on the Mac, Ctrl elsewhere — how the keys are printed and said. */
  keys: ViewKeys;
  /** ⌘ held alone for 400ms: the keys light up and the glyphs step back. */
  held?: boolean;
  /** The last press of a view's key, or null before the first. */
  press?: ViewKeyPress | null;
  /** A cell was chosen — by a click, Enter or Space. */
  onSelect?: (view: FrameView) => void;
  /** CH-D4, SP-1d — Chat's cell's dot, while the window is in another view: the orange one while a needs-you dot
   * stands, the cyan one while a thread is unread (DESIGN.md §8 "Chat's list"); null, none. */
  mark?: ThreadMark | null;
  /** CH-D4 — the last note over Chat's cell, or null: it stands there once, for 2.4 s. */
  note?: ViewsNote | null;
  /** SA-10 — the note was pressed: open that spark's chat, from the element pressed. */
  onOpenSpark?: (spark: SparkId, from: Element) => void;
  /** SA-10 — the spark whose thread is on screen over this view, or null: its note has said it. */
  onScreen?: SparkId | null;
  /** AO-4b — History imports (`history/first-reading.ts`): its cell carries
   * the arc (DESIGN.md §6) and its name says so, "History, reading" (item 282, IS-282-7, 2026-11-11). */
  importing?: boolean;
}

/** A view's cell, as a card carried over the line finds it to open that view (HN-D6,
 * `cards/card-drag.ts`): named here, beside the markup it selects. */
export const VIEW_CELL_SELECTOR = "button.vf-views-cell[data-view]";

/** The track's glyphs, in CSS px. */
const GLYPH_PX = 15;

export function ViewsTrackView({
  view,
  keys,
  held = false,
  press = null,
  onSelect,
  importing = false,
  mark = null,
  note = null,
  onOpenSpark,
  onScreen = null,
}: ViewsTrackViewProps): ReactElement {
  const index = Math.max(
    0,
    FRAME_VIEWS.findIndex((cell) => cell.view === view),
  );
  // Space is the canvas's pan modifier, and ICE's adapter prevents its default
  // on every target that is not an editable — a button included, which would
  // then never be pressed by it. So a cell answers Space itself, and ICE leaves
  // alone a key that is already answered.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, chosen: FrameView): void => {
    if (event.key !== " " || event.repeat) return;
    event.preventDefault();
    onSelect?.(chosen);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a fieldset of inputs
    <div
      className="vf-views-line"
      role="group"
      aria-label="Views"
      data-view={view}
      {...(held ? { "data-held": "true" } : {})}
    >
      <div className="vf-views" style={{ "--vf-views-index": index } as CSSProperties}>
        <span className="vf-views-thumb" aria-hidden="true">
          <span
            key={press?.seq ?? 0}
            className="vf-views-thumb-face"
            {...(press === null ? {} : { "data-dip": press.moved ? "landed" : "pressed" })}
          />
        </span>
        {FRAME_VIEWS.map((cell) => {
          const on = cell.view === view;
          const arc = importing && cell.view === "history";
          const dot = cell.view === "assistant" ? mark : null;
          const { modifier, digit } = viewKeyParts(cell, keys);
          return (
            <button
              key={cell.view}
              type="button"
              className="vf-views-cell"
              data-view={cell.view}
              {...(on ? { "data-on": "true" } : {})}
              aria-pressed={on}
              aria-label={cellLabel(cell, arc, dot)}
              aria-keyshortcuts={viewKeyShortcut(cell, keys)}
              title={`${cell.name}  ${viewKeyLabel(cell, keys)}`}
              onClick={() => onSelect?.(cell.view)}
              onKeyDown={(event) => onKeyDown(event, cell.view)}
            >
              <span className="vf-views-glyph" {...(arc ? { "data-importing": "true" } : {})}>
                <FieldGlyph name={cell.glyph} size={GLYPH_PX} />
                {arc && <FieldGlyph name="importing" size={GLYPH_PX} className="vf-views-arc" />}
              </span>
              {/* The cell's name is its label and its key is `aria-keyshortcuts`;
                  the printed key is the picture of both. */}
              <kbd className="vf-views-key">
                <span>{modifier}</span>
                <b>{digit}</b>
              </kbd>
              {dot === null ? null : (
                <span className="vf-views-dot" data-mark={dot} aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
      {note === null ? null : (
        <ViewsNoteView newest={note} onOpenSpark={onOpenSpark} onScreen={onScreen} />
      )}
    </div>
  );
}

/** How long the note says it (CH-D4), and the last of that, as it fades (`view-frame.css`). */
const NOTE_MS = 2_400;
const NOTE_FADE_MS = 480;

/** A note said now, and when its time is over. */
const saidNow = (note: ViewsNote) => ({ note, until: performance.now() + NOTE_MS });

/** The note over Chat's cell: one button, which opens that spark's chat over the view (SA-10, 2026-12-24). It stands for
 * 2.4 s, but under the pointer, or holding the keyboard's focus, it waits until it is left: a button that leaves under a
 * finger is a press that hits what lies behind it. A pressed note has said what it had to say. It fades where it is, and
 * until it has gone a double click's second press is still its own. So a newer note waits for a held one to be left, and
 * for a pressed one to have gone; of several that begin meanwhile the last alone is said. */
function ViewsNoteView({
  newest,
  onOpenSpark,
  onScreen,
}: {
  newest: ViewsNote;
  onOpenSpark: ViewsTrackViewProps["onOpenSpark"];
  onScreen: SparkId | null;
}): ReactElement | null {
  const [{ note, until }, setSaid] = useState(() => saidNow(newest));
  const [stage, setStage] = useState<"stands" | "fades" | "gone">("stands");
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  // its spark's chat came on screen another way: it has said it, as a pressed one has, and one that waited is not said
  const read = note.spark === onScreen;
  const held = !read && (pointed || focused);
  // its time is over at once then, as a pressed note's is (`onOpen`), and either keeps its place until it has gone
  if (read && until !== 0) {
    setSaid({ note, until: 0 });
  } else if (note.seq !== newest.seq && !held && (until > 0 || stage === "gone")) {
    setSaid(saidNow(newest));
    setStage(newest.spark === onScreen ? "gone" : "stands");
    // nothing is on the newer one yet, whatever was on this one as it went
    setPointed(false);
    setFocused(false);
  }
  useEffect(() => {
    if (held) return;
    const left = Math.max(until - performance.now(), NOTE_FADE_MS);
    const fades = (): void => setStage((last) => (last === "gone" ? last : "fades"));
    const fade = window.setTimeout(fades, left - NOTE_FADE_MS);
    const gone = window.setTimeout(() => setStage("gone"), left);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(gone);
    };
  }, [held, until]);

  const onOpen = (spark: SparkId, from: Element): void => {
    onOpenSpark?.(spark, from);
    // its time is over, whatever is still on it
    setSaid({ note, until: 0 });
    setPointed(false);
    setFocused(false);
  };
  if (stage === "gone") return null;
  return (
    <div
      key={note.seq}
      className="vf-views-note"
      role="status"
      {...(stage === "fades" && !held ? { "data-leaving": "true" } : {})}
    >
      <SparkStarButton
        spark={note.spark}
        name={note.name}
        seed={note.seed}
        status={note.status}
        size={18}
        onOpen={onOpen}
        onPointerEnter={() => setPointed(true)}
        onPointerLeave={() => setPointed(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        {`${note.name} needs you`}
      </SparkStarButton>
    </div>
  );
}

/** A cell's accessible name: its view's, and what its arc or its dot says. */
function cellLabel(cell: FrameViewCell, arc: boolean, dot: ThreadMark | null): string {
  if (arc) return `${cell.name}, reading`;
  if (dot === "needs") return `${cell.name}, a spark needs you`;
  if (dot === "unread") return `${cell.name}, a thread is unread`;
  return cell.name;
}
