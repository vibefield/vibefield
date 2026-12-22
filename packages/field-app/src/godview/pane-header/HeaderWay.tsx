import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { ReactElement, ReactNode } from "react";
import type { ChromeRun } from "../monitor/chrome-facts";
import { usePaneHeader } from "./header-store";

// WHAT A CARD'S HEAD LEADS TO (DESIGN.md §8 "The pane header's cards"): back out of what is opened in it, and on to the
// rest of the app. The ways on are lent by whoever mounts the deck, and one that isn't lent has no button.

export interface HeaderWays {
  /** History, at a run's own conversation */
  readonly history?: ((run: ChromeRun) => void) | undefined;
  /** an Agent Profile's page in Settings */
  readonly settings?: ((profileSet: string) => void) | undefined;
  /** Godview's Spend view */
  readonly spend?: (() => void) | undefined;
}

export function HeaderBack({ word, to }: { word: string; to: string }): ReactElement {
  const header = usePaneHeader();
  return (
    <button
      type="button"
      className="vf-header-back"
      data-header-back=""
      aria-label={`${word}. Back to ${to}`}
      onClick={header.back}
    >
      <FieldGlyph name="chevron" size={13} turn={180} />
      <b>{word}</b>
    </button>
  );
}

/** One way on. The card closes behind it. */
export function HeaderWay({
  word,
  mark,
  onGo,
}: {
  word: string;
  mark: ReactNode;
  onGo: (() => void) | undefined;
}): ReactElement | null {
  const header = usePaneHeader();
  if (onGo === undefined) return null;
  return (
    <button
      type="button"
      className="vf-header-way"
      title={word}
      aria-label={word}
      onClick={() => {
        header.close();
        onGo();
      }}
    >
      {mark}
    </button>
  );
}

/** To the run's own conversation, once the agent has one. */
export function HistoryWay({
  run,
  ways: { history },
}: {
  run: ChromeRun;
  ways: HeaderWays;
}): ReactElement {
  return (
    <HeaderWay
      word="Open in History"
      mark={<FieldGlyph name="history" size={13} />}
      onGo={history && run.local?.nativeSessionId ? () => history(run) : undefined}
    />
  );
}
