import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { UiButton } from "@vibefield/design-kit/primitives";
import { lazy, type ReactElement, Suspense, useCallback, useMemo, useState } from "react";
import { SessionStackView } from "../frame/apps/SessionStack";
import type { StackThing } from "../frame/apps/session-stack";
import {
  type PaneStickerFace,
  PaneToolStickersView,
} from "../godview/pane-stickers/PaneToolStickersView";
import type { PaneStickerItem } from "../godview/pane-stickers/pane-stickers-model";
import type { StickerDoorClient } from "../godview/pane-stickers/sticker-art";
import { sentence } from "./reason-words";
import "./history-foot.css";

// THE CONVERSATION'S FOOT (track HB, HB-D1…HB-D4 (a), 2026-12-17, the page *History's bottom row*;
// DESIGN.md §8 "History", the conversation's foot). The conversation (④) wears its session's foot as the session's
// Godview pane wears it: what the session made on the left (the pane's left pile, `SessionStackView`), the objects it
// holds on the right (the pane's right pile, `PaneToolStickersView`), and in the middle the way back into it. The
// room stands it at ④'s foot, on the transcript's measure, over a fade (rosetta-room's R12, `sessionFoot`):
// `host-inputs.tsx` hands it over, `history-foot.css` places it, `history-room-glass.css` paints the fade.
// `HistoryFootView` is controller-free (the catalog mounts it over fixtures). `HistoryFoot` holds the pile's fan, and
// while the session runs here it loads `HistoryFootHeld.tsx`, which reads the window's at-work feed and the desk for
// the run's objects, as a pane reads them. That part is a chunk of its own because the desk is ICE: History's own code
// loads no desk, and a session that does not run here never loads it.

/** The foot's height: the room keeps this much more at the transcript's end and stands its floating controls this
 * much higher (R12), so the act (28 tall, 12 up) and the piles (14 up) stand clear of both. */
export const HISTORY_FOOT_PX = 42;

/** The foot's words (DESIGN.md §9). The jump's word is its place's name (JC-D2 (a), picked 2026-12-04). */
export const HISTORY_FOOT_WORDS = {
  /** the group's name */
  group: "This session",
  jump: "Godview",
  jumpName: "Jump to this session in Godview",
  resume: "Resume",
  resumeName: "Resume this session",
} as const;

/** HB-D2 (a), the middle: the way back into the session (Godview while it runs here, else Resume), or why there is
 * none, in the words ②'s rows say it in (`resumeWaits`). The foot prints each as a sentence of its own: one reason,
 * or every missing thing of a stale conversation (its folder, its agent session). */
export type HistoryFootAct =
  | { readonly kind: "jump"; readonly onPress: () => void }
  | { readonly kind: "resume"; readonly onPress: () => void }
  | { readonly kind: "reason"; readonly reasons: readonly [string, ...string[]] };

export interface HistoryFootPile {
  readonly things: readonly StackThing[];
  readonly fanned: boolean;
  readonly onFan: (fanned: boolean) => void;
  readonly onOpen: (thing: StackThing) => void;
}

export interface HistoryFootObjects {
  readonly faces: readonly PaneStickerFace[];
  readonly more: number;
  readonly onShow: (item: PaneStickerItem) => void;
}

export interface HistoryFootViewProps {
  /** the middle; null: none (a session the model does not hold) */
  readonly act: HistoryFootAct | null;
  /** what it made, its pile on the left; null or empty: none */
  readonly made: HistoryFootPile | null;
  /** what it holds, its pile on the right; null: none (HB-D4 (a): only while it runs here) */
  readonly objects: HistoryFootObjects | null;
}

/** The middle's act: the session act (DESIGN.md §13) on the floating controls' glass. */
function FootAct({ act }: { act: Exclude<HistoryFootAct, { kind: "reason" }> }): ReactElement {
  const jump = act.kind === "jump";
  const name = jump ? HISTORY_FOOT_WORDS.jumpName : HISTORY_FOOT_WORDS.resumeName;
  return (
    <UiButton
      className="vf-history-foot__go"
      data-act={act.kind}
      aria-label={name}
      title={name}
      onClick={act.onPress}
    >
      {/* JC-D1 (c): the jump is Godview's own glyph wearing the hop badge */}
      <FieldGlyph
        name={jump ? "session" : "resume"}
        size={16}
        {...(jump ? { badge: "hop" } : {})}
      />
      <span>{jump ? HISTORY_FOOT_WORDS.jump : HISTORY_FOOT_WORDS.resume}</span>
    </UiButton>
  );
}

/** The foot as the room stands it: the made pile, the act, the objects' pile. */
export function HistoryFootView({ act, made, objects }: HistoryFootViewProps): ReactElement {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the session's row, its piles and its way back, not a fieldset of form inputs
    <div className="vf-history-foot" role="group" aria-label={HISTORY_FOOT_WORDS.group}>
      {made === null ? null : (
        <SessionStackView
          things={made.things}
          fanned={made.fanned}
          onFan={made.onFan}
          onOpen={made.onOpen}
        />
      )}
      {act === null ? null : (
        <div className="vf-history-foot__act">
          {act.kind === "reason" ? (
            act.reasons.map((reason) => (
              <span key={reason} className="vf-history-foot__reason">
                {sentence(reason)}
              </span>
            ))
          ) : (
            <FootAct act={act} />
          )}
        </div>
      )}
      {objects === null ? null : (
        <PaneToolStickersView faces={objects.faces} more={objects.more} onShow={objects.onShow} />
      )}
    </div>
  );
}

/** What the session holds, read off the desk (`HistoryFootHeld.tsx`): loaded only while the session runs here. */
const HistoryFootHeld = lazy(() =>
  import("./HistoryFootHeld").then((module) => ({ default: module.HistoryFootHeld })),
);

export interface HistoryFootProps {
  readonly act: HistoryFootAct | null;
  /** what the session made and how one opens; null: nothing */
  readonly made: {
    readonly things: readonly StackThing[];
    readonly open: (thing: StackThing) => void;
  } | null;
  /** fieldd's `runtimeRunId` of the session's run on this desktop's floor; undefined while it does not run here */
  readonly run: string | undefined;
  /** the door the plugins' sticker art comes through (the window's fieldd client); null: no art (blank papers) */
  readonly door: StickerDoorClient | null;
}

/**
 * The controller: the pile fanned and folded here. While the session runs here, `HistoryFootHeld` stands the run's
 * objects on the right; until it has loaded, and while the session does not run here, the right is empty (HB-D4 (a)).
 */
export function HistoryFoot({ act, made, run, door }: HistoryFootProps): ReactElement {
  const [fanned, setFanned] = useState(false);
  const onFan = useCallback((next: boolean) => setFanned(next), []);
  const pile = useMemo<HistoryFootPile | null>(
    () =>
      made === null || made.things.length === 0
        ? null
        : { things: made.things, fanned, onFan, onOpen: made.open },
    [made, fanned, onFan],
  );
  const bare = <HistoryFootView act={act} made={pile} objects={null} />;
  if (run === undefined) return bare;
  return (
    <Suspense fallback={bare}>
      <HistoryFootHeld act={act} made={pile} run={run} door={door} />
    </Suspense>
  );
}
