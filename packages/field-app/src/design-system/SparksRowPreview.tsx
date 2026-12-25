import type { SparkId } from "@vibefield/contracts";
import { type CSSProperties, type ReactElement, useMemo, useState } from "react";
import { SPARKS_ROW, sparksRowWidth } from "../frame/sparks/row-model";
import { type SparksRowStar, SparksRowView } from "../frame/sparks/SparksRowView";
import { GodviewStage, GodviewUnavailableDeck } from "../godview/GodviewStage";
import { GodviewPreview } from "./GodviewPreview";
import { FIXTURE_HATCHED, FIXTURE_SPARKS } from "./spark-fixtures";

// The sparks' row's fixture ADAPTER (SA-6, 2026-12-24; docs/UI_SYSTEM.md): the shipping row, `SparksRowView`, at its own
// place in the window's top right, one plate per state: over the desk with the label under a star; over Godview with a
// spark that isn't pinned at its left end, its chat open; and in the terminals' title bar while they fill the window.
// What it replaces is only what a host supplies: who is pinned, how each spark is, and which chat stands, which is the
// plate's own here, so a press rings a star and a second lets it go. No chat hangs from it on this page. The markup and
// the CSS are the product's.

/** The row's plates, in the page's order. */
export const SPARKS_ROW_STATES = ["desk", "visitor", "bar"] as const;
export type SparksRowState = (typeof SPARKS_ROW_STATES)[number];

/** A star of the plates, its chat folded. */
const star = (
  { name, seed }: { readonly name: string; readonly seed: number },
  pin: number | null,
  over: Pick<SparksRowStar, "status"> & Partial<SparksRowStar>,
): SparksRowStar => ({
  spark: `sp-${name.toLowerCase()}01`,
  name,
  seed,
  needsYou: false,
  lasting: null,
  pin,
  open: false,
  from: null,
  ...over,
});
const [vela, lyra, juno, kiwi] = FIXTURE_SPARKS;
const VELA = star(vela, 0, { status: "running" });
const LYRA = star(lyra, 1, { status: "ready", lasting: "unread" });
const JUNO = star(juno, 2, { status: "asking", needsYou: true });
const KIWI = star(kiwi, 3, { status: "sleeping" });
const PINNED = [VELA, LYRA, JUNO, KIWI];
const VISITOR = star(FIXTURE_HATCHED, null, { status: "thinking" });

/** Whose chat each plate opens with. */
const OPEN: Readonly<Record<SparksRowState, SparkId | null>> = {
  desk: null,
  visitor: VISITOR.spark,
  bar: LYRA.spark,
};

/** The view the row stands over. The terminals' stage is handed no monitor, for they cover it whole while they fill the
 * window, and nobody hears its two buttons: what is under the row on this page is a picture. */
function Ground({
  state,
  dark,
}: {
  readonly state: SparksRowState;
  readonly dark: boolean;
}): ReactElement | null {
  const theme = dark ? "dark" : "light";
  if (state === "desk") return null;
  return (
    <div className="vf-ds-sparks-row-ground" inert>
      {state === "visitor" ? (
        <GodviewPreview theme={theme} deckState="away" />
      ) : (
        <GodviewStage
          open
          theme={theme}
          tuningOpen={false}
          animations={false}
          deckState="maximized"
          onDeckState={() => undefined}
          deck={<GodviewUnavailableDeck />}
        />
      )}
    </div>
  );
}

/** The window's top, the row at its right end. */
export function SparksRowPlate({
  state,
  dark,
}: {
  readonly state: SparksRowState;
  readonly dark: boolean;
}): ReactElement {
  const [chat, setChat] = useState(OPEN[state]);
  const stars = useMemo(
    () =>
      (chat === VISITOR.spark ? [VISITOR, ...PINNED] : PINNED).map((each) =>
        each.spark === chat ? { ...each, open: true } : each,
      ),
    [chat],
  );
  // what the window's own row says to its document, said here to the plate alone: Godview's circles give way to it, and
  // the title bar draws its hairline
  const width = sparksRowWidth(
    stars.map(() => SPARKS_ROW.head.star),
    "head",
  );
  return (
    <div
      className="vf-ds-sparks-row-plate"
      data-state={state}
      style={{ "--vf-sparks-row-width": `${width}px` } as CSSProperties}
    >
      <Ground state={state} dark={dark} />
      <SparksRowView
        stars={stars}
        keys="mac"
        bar={state === "bar"}
        onOpen={(spark) => setChat((open) => (open === spark ? null : spark))}
        onFold={() => setChat(null)}
        {...(state === "desk" ? { initialLabel: VELA.spark } : {})}
      />
    </div>
  );
}
