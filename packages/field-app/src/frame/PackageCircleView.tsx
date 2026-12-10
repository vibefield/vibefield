import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { ReactElement, Ref } from "react";
import { ARTIFACTS } from "./head-artifacts";
import type { PeekStep } from "./PeekView";
import "./package-circle.css";

// THE PACKAGE CIRCLE (DESIGN.md §8 "The head" — the package circle; PL-D2
// ruled by James 2026-10-29, Cards in Hand: "Agents start their servers in
// Godview. Publishing one shouldn't need a trip to the desk."; HN-8) —
// controller-free, so the catalog mounts this exact markup on fixtures. Apps'
// door stands alone at the head's left, the mirror of search's circle at its
// right: the frame's, above the cover — in all four views since A3
// (2026-12-03), Canvas too, where the pill gave up its package. Its tooltip,
// its name and its dot are the package's, in Apps' words (MA-D13 (a); DESIGN.md
// §9 "Apps"). What it DOES lives in `PackageCircle.tsx`; what it shows is all
// props.

export interface PackageCircleViewProps {
  /** Its sheet shows: the frame's one owner holds `artifacts`. */
  readonly open: boolean;
  /** The standing dot (PL-D1): the words its tooltip and its name say while
   * a live app's source is unavailable — which, or how many; null, no dot. */
  readonly dot: string | null;
  /** A press, and whether the keyboard made it — a click the keyboard makes
   * (Return, Space) has no count. */
  readonly onPress?: (keyboard: boolean) => void;
  readonly buttonRef?: Ref<HTMLButtonElement>;
  /** Godview's terminals are maximized: the same button stands at their title
   * bar's left end, folded to it, as search stands at its right (GV-D11). */
  readonly bar?: boolean;
  /** Leaving the bar with search: `out` while the bar's control fades where
   * it stands, `in` while the head's circle fades back. */
  readonly step?: PeekStep | null;
}

/** The package circle: `package` 18 on the line's glass at x 96, which grows
 * the Apps sheet in every view (A3). While the sheet
 * shows, the sheet stands in its place, its head row the circle's own, so the
 * circle steps aside — unseen, but where the keyboard comes back to — and its
 * button is on, saying what pressing it again does, as the pill's package
 * does. */
export function PackageCircleView({
  open,
  dot,
  onPress,
  buttonRef,
  bar = false,
  step = null,
}: PackageCircleViewProps): ReactElement {
  const name = dot ?? ARTIFACTS;
  return (
    <div
      className="vf-package-circle no-drag"
      data-open={open ? "true" : undefined}
      data-bar={bar ? "true" : undefined}
      data-step={step ?? undefined}
    >
      <button
        ref={buttonRef}
        type="button"
        className="vf-package-button"
        aria-label={open ? "Close the apps" : name}
        aria-expanded={open}
        title={open ? "Close  Esc" : name}
        onClick={(event) => onPress?.(event.detail === 0)}
      >
        <FieldGlyph name="package" size={18} />
        {dot === null ? null : <span className="vf-package-dot" aria-hidden="true" />}
      </button>
    </div>
  );
}
