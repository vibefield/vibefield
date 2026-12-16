import {
  type CSSProperties,
  type ReactElement,
  type Ref,
  useCallback,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import type { CardStock } from "../card-maker";
import type { CardWindow } from "../cards-model";
import type { InspectLayout } from "./inspect-layout";
import { cardEdge, type HeldPose, leadersOf, leadersSeen, makerLine, RING } from "./leaders";

/**
 * THE LINES, DRAWN (CF-D4 (a), 2026-12-16; DESIGN.md §8 "Picking one up"): one SVG over the layer. React draws each
 * line's parts once; where they lie is written straight onto them, in the frame the card is drawn in (`lay`). A line is
 * the inspect's ink over the quiet window and the stock's own ink over the card, whose paper is often as pale as the
 * first: the same parts drawn twice, cut along the card's edge as it turns. While the back is up the marks' lines rest
 * where they were, unseen. For the eye alone.
 */

export interface LeaderLinesHandle {
  /** Lay every line for a card that stands so. */
  readonly lay: (pose: HeldPose) => void;
}

export interface LeaderLinesProps {
  readonly faces: readonly { readonly id: string }[];
  readonly stock: CardStock;
  readonly layout: InspectLayout;
  readonly win: CardWindow;
  /** the face whose pair is lit */
  readonly lit: string | null;
  readonly ref: Ref<LeaderLinesHandle>;
}

/** The maker's line stops this far from its word. */
const WORD_CLEAR = 14;

/** Every part of a name in the drawing, the one over the window and the one over the card, given the same attribute. */
function write(svg: SVGSVGElement, part: string, name: string, value: string): void {
  for (const el of svg.querySelectorAll(`[data-part="${part}"]`)) el.setAttribute(name, value);
}

export function LeaderLines({
  faces,
  stock,
  layout,
  win,
  lit,
  ref,
}: LeaderLinesProps): ReactElement {
  const svg = useRef<SVGSVGElement | null>(null);
  const last = useRef<HeldPose | null>(null);
  const ids = useId();
  const { ends, word, card } = layout;
  const wordEnd = word === null ? null : { x: word.left - WORD_CLEAR, y: card.middle.y };
  const now = useRef({ ends, wordEnd, win });
  now.current = { ends, wordEnd, win };

  const lay = useCallback((pose: HeldPose): void => {
    last.current = pose;
    const el = svg.current;
    if (el === null) return;
    const to = now.current;
    const edge = cardEdge(pose);
    write(el, "on", "d", edge);
    write(el, "off", "d", `M0 0H${to.win.width}V${to.win.height}H0Z${edge}`);
    const seen = leadersSeen(to.ends, pose);
    write(el, "marks", "opacity", seen.toFixed(3));
    if (seen > 0) {
      for (const [i, leader] of leadersOf(to.ends, pose).entries()) {
        write(el, `line-${i}`, "d", leader.line);
        write(el, `ring-${i}`, "transform", leader.ring);
      }
    }
    if (to.wordEnd === null) return;
    const { line, from } = makerLine(to.wordEnd, pose);
    write(el, "maker", "d", line);
    write(el, "side", "cx", from.x.toFixed(1));
    write(el, "side", "cy", from.y.toFixed(1));
  }, []);
  useImperativeHandle(ref, () => ({ lay }), [lay]);

  // the callouts measured again, or the window resized, with no frame of its own to follow: laid where the card last was
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new layout is what asks for the lines to be laid again
  useLayoutEffect(() => {
    if (last.current !== null) lay(last.current);
  }, [layout, lay]);

  const stateOf = (id: string | null): { "data-lit"?: ""; "data-quiet"?: "" } => {
    if (lit === null) return {};
    return lit === id ? { "data-lit": "" } : { "data-quiet": "" };
  };
  const parts = (
    <>
      <g data-part="marks">
        {ends.map((end, i) => {
          const id = faces[i]?.id ?? "";
          return (
            <g key={id} data-mark={id} {...stateOf(id)}>
              <path data-part={`line-${i}`} className="vf-card-inspect-line" />
              <circle data-part={`ring-${i}`} className="vf-card-inspect-ring" r={RING} />
              <circle className="vf-card-inspect-dot" cx={end.x} cy={end.y} r={2.6} />
            </g>
          );
        })}
      </g>
      {wordEnd !== null && (
        <g {...stateOf(null)}>
          <path data-part="maker" className="vf-card-inspect-line" />
          <circle data-part="side" className="vf-card-inspect-side" r={3.6} />
          <circle className="vf-card-inspect-dot" cx={wordEnd.x} cy={wordEnd.y} r={2.6} />
        </g>
      )}
    </>
  );
  // a night's ink is the inspect's own, white
  const ink =
    stock.name === "night" ? "var(--vf-card-bloom-ink)" : `var(--vf-stock-${stock.name}-ink)`;
  return (
    <svg
      ref={svg}
      className="vf-card-inspect-lines"
      viewBox={`0 0 ${win.width} ${win.height}`}
      aria-hidden="true"
    >
      <clipPath id={`${ids}off`}>
        <path data-part="off" clipRule="evenodd" />
      </clipPath>
      <clipPath id={`${ids}on`}>
        <path data-part="on" />
      </clipPath>
      <g clipPath={`url(#${ids}off)`}>{parts}</g>
      <g clipPath={`url(#${ids}on)`} style={{ "--vf-inspect-line": ink } as CSSProperties}>
        {parts}
      </g>
    </svg>
  );
}
