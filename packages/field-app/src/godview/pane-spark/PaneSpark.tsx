import type { SparkId } from "@vibefield/contracts";
import { keepTerminalFocus } from "@vibefield/puppeteer-views";
import { type ReactElement, type ReactPortal, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { type SparkShown, useSparkShown } from "../../chat/spark-shown";
import { SparkStarButton, type SparkStarButtonProps } from "../../frame/SparkStarButton";
import { openSparkChat } from "../../frame/spark-chat-door";
import type { ChromeRun } from "../monitor/chrome-facts";
import { useHeaderWord, usePaneHeader } from "../pane-header/header-store";
import "./pane-spark.css";

// THE SPARK THAT STARTED A PANE'S AGENT (SA-9, 2026-12-24; DESIGN.md §2.7): its star stands before the badge, and a press
// opens that spark's chat over Godview. The band is the views package's own markup and has no place there for a host's
// control, so the star stands inside the band by a portal, as Make a card stands among its verbs
// (`pane-card/PaneMakeCard.tsx`), with nothing of the package patched. A press takes no keyboard from the terminal and
// does not choose the pane (`keepTerminalFocus`).

/** The frame's band, the views package's own (`styles/deck-frame.css`). */
const BAND = ".vf-pane-top";

/** Whose star a pane wears: the spark whose own session it shows, else the one that started its agent. The run's row says
 * both, and goes on saying them after fieldd restarts. The star grants nothing, so the row is enough. */
export const paneSparkOf = (run: ChromeRun | undefined): SparkId | undefined =>
  run?.spark ?? (run?.origin?.by === "spark" ? run.origin.spark : undefined);

export interface PaneSparkViewProps extends Pick<SparkStarButtonProps, "onOpen"> {
  /** ghosttea's pane element: where its frame's band is */
  readonly pane: HTMLElement;
  readonly shown: SparkShown;
}

/** The star in the band, controller-free. The frame has drawn its band by the time it is looked for here, and keeps it for
 * as long as the pane is the same element. ghosttea makes the pane another element as a split moves it, and the frame
 * draws its band in that one. */
export function PaneSparkView({ pane, shown, onOpen }: PaneSparkViewProps): ReactPortal | null {
  const [band, setBand] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setBand(pane.querySelector<HTMLElement>(BAND)), [pane]);
  return band === null
    ? null
    : createPortal(
        <SparkStarButton
          className="vf-pane-spark"
          spark={shown.spark}
          name={shown.name}
          seed={shown.seed}
          status={shown.status}
          size={20}
          onPointerDown={keepTerminalFocus}
          onOpen={onOpen}
        />,
        band,
      );
}

export interface PaneSparkProps {
  readonly pane: HTMLElement;
  /** the session the pane shows, one of this desktop's */
  readonly sessionId: string;
}

/** The deck's: whose agent it is as a word, so a cost that moves many times a minute draws nothing here, and the spark as
 * Chat's list holds it. With no row there is no star: the badge says nothing of the agent then either, and both come back
 * with the rows. */
export function PaneSpark({ pane, sessionId }: PaneSparkProps): ReactElement | null {
  const header = usePaneHeader();
  const shown = useSparkShown(useHeaderWord(() => paneSparkOf(header.run(sessionId))));
  return shown === null ? null : <PaneSparkView pane={pane} shown={shown} onOpen={openSparkChat} />;
}
