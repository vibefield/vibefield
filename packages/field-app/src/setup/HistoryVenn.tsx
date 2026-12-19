import { type CSSProperties, type ReactElement, useId } from "react";
import { VENN_HEIGHT, VENN_WIDTH, vennLayout } from "./history-venn";
import { HISTORY_WORDS } from "./history-words";
import "./history-venn.css";

// History after an import, its picture: two circles (track VS, 2026-12-19; DESIGN.md §8 "The Setup
// Assistant's Storage step", History; §13 "A picture is never a glyph"). Your vault in the solid chrome ringed in the
// strong hairline, the vault's own drawing in it; this Mac's ticked conversations beside it, overlapping by what the
// vault holds already, its new part in ink and its outline dashed where it lies inside. The labels say the counts in
// words; the drawing itself is hidden. This Mac's circle and its label arrive once; it follows the ticks.

export function HistoryVenn({
  vault,
  here,
  held,
}: {
  /** the conversations that came in the vault */
  vault: number;
  /** this Mac's conversations in the ticked rows */
  here: number;
  /** of those, how many the vault holds already */
  held: number;
}): ReactElement {
  const clip = `${useId().replace(/[^a-zA-Z0-9_-]/g, "")}-vault`;
  const layout = vennLayout({ vault, here, held });
  const { vault: v, mac } = layout;
  // the labels say the overlap the circles draw
  const shared = layout.held;
  const added = here - shared;
  const at = (x: number): CSSProperties => ({ transform: `translate(${x}px, ${v.y}px)` });
  return (
    <div className="vf-history-venn" data-case={layout.case}>
      <svg
        className="vf-history-venn-art"
        viewBox={`0 0 ${VENN_WIDTH} ${VENN_HEIGHT}`}
        aria-hidden="true"
      >
        <defs>
          <clipPath id={clip}>
            <circle cx={v.x} cy={v.y} r={v.r} />
          </clipPath>
        </defs>
        <circle className="vf-history-venn-vault" cx={v.x} cy={v.y} r={v.r} />
        {mac !== null && (
          <g className="vf-history-venn-mac" style={at(mac.x)}>
            <circle className="vf-history-venn-new" r={mac.r} />
          </g>
        )}
        {mac !== null && (
          <g clipPath={`url(#${clip})`}>
            <g className="vf-history-venn-mac" style={at(mac.x)}>
              <circle className="vf-history-venn-in" r={mac.r} />
            </g>
          </g>
        )}
        <circle className="vf-history-venn-rim" cx={v.x} cy={v.y} r={v.r} />
        {mac !== null && (
          <g className="vf-history-venn-mac" style={at(mac.x)}>
            <circle className="vf-history-venn-ring" r={mac.r} />
          </g>
        )}
        {/* the vault, the picture's own drawing in the set's construction (§13): a body, a dial, two feet */}
        <g
          className="vf-history-venn-mark"
          transform={`translate(${v.x - v.r / 2 - 14} ${v.y - 12})`}
        >
          <path d="M6 4h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z" />
          <circle cx="12" cy="11.5" r="3.5" />
          <path d="M7 19v1.5M17 19v1.5" />
        </g>
      </svg>
      <span
        className="vf-history-venn-label"
        data-side="vault"
        style={{ right: `${VENN_WIDTH - layout.vaultLabelEnd}px` }}
      >
        <span className="vf-history-venn-cap">{HISTORY_WORDS.vennVault}</span>
        <span className="vf-history-venn-num">{vault.toLocaleString("en-US")}</span>
        <span className="vf-history-venn-sub">{HISTORY_WORDS.vennConversations(vault)}</span>
      </span>
      {mac !== null && (
        <span
          className="vf-history-venn-label"
          data-side="mac"
          style={{ left: `${layout.macLabelStart}px` }}
        >
          <span className="vf-history-venn-cap">{HISTORY_WORDS.vennMac}</span>
          <span className="vf-history-venn-num">
            {added > 0 ? HISTORY_WORDS.vennAdded(added) : HISTORY_WORDS.nothingNew}
          </span>
          <span className="vf-history-venn-sub">
            {shared === 0
              ? HISTORY_WORDS.newToVault
              : added > 0
                ? HISTORY_WORDS.alreadyIn(shared)
                : HISTORY_WORDS.allAlreadyIn(shared)}
          </span>
        </span>
      )}
    </div>
  );
}
