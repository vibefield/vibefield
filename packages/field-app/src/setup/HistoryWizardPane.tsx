import { setupStorageImported } from "@vibefield/contracts/setup";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useEffect, useRef } from "react";
import {
  BackAction,
  primaryCls,
  SkipAction,
  useWizardFrame,
  WizardError,
  WizardHold,
  WizardPane,
  WizardStatus,
} from "../boot/onboarding/wizard-ui";
import {
  HistoryConsentPane,
  type HistoryPaneEnd,
  type HistoryPaneParts,
} from "./HistoryConsentPane";
import { HISTORY_LOOKING_FACE, HISTORY_WORDS } from "./history-words";
import { useSetupLedger } from "./ledger";
import { useHistoryCensus } from "./use-history-census";

// The History pane on the Setup Assistant's glass (track AO, AO-3; DESIGN.md §8
// "The Setup Assistant's agent chapter" — History): the Setup Assistant's own
// pane, and the same pane in Finish setting up's sheet. A pane with nothing to
// decide moves on by itself (AO-L2): no history on this Mac, or all of it
// already brought in. On the glass, after this setup brought in a vault (the
// ledger's Storage row says so), it says what came with it (VS, 2026-12-19).

export function HistoryWizardPane({
  onDone,
  onBack,
  now,
}: {
  onDone: (end: HistoryPaneEnd) => void;
  onBack?: (() => void) | undefined;
  /** the moment "last used" is said against; the pane's own clock when not given */
  now?: number | undefined;
}): ReactElement {
  const client = useFielddClient();
  const ledger = useSetupLedger();
  const imported = useWizardFrame() === "glass" && ledger !== null && setupStorageImported(ledger);
  // after an import the pane draws History's total, which comes once History has taken in what came (2026-12-19)
  const { census } = useHistoryCensus(client, { untilSettled: imported });
  // The pane ends once, however it ends (an act, or nothing to ask).
  const ended = useRef(false);
  const end = (how: HistoryPaneEnd): void => {
    if (ended.current) return;
    ended.current = true;
    onDone(how);
  };
  const nothingToAsk = census.kind === "found" && !census.rows.some((row) => !row.consented);
  useEffect(() => {
    if (nothingToAsk && !ended.current) {
      ended.current = true;
      onDone("skipped");
    }
  }, [nothingToAsk, onDone]);
  return (
    <HistoryConsentPane
      census={census}
      onDone={end}
      now={now}
      imported={imported}
      frame={(parts) => <HistoryWizardPaneView parts={parts} onBack={onBack} />}
    />
  );
}

/** The pane on the wizard's glass, controller-free (the catalog's face): the
 * question, its body, Bring in history, Not now with its home, Back. While the
 * census looks, the glass holds on its one line (FG-L5), the same load as the
 * hold while the pane's code arrives; the sheet keeps its pane (FG-D26). */
export function HistoryWizardPaneView({
  parts,
  onBack,
}: {
  parts: HistoryPaneParts;
  onBack?: (() => void) | undefined;
}): ReactElement {
  const frame = useWizardFrame();
  if (parts.looking && frame === "glass") {
    return (
      <WizardHold face={HISTORY_LOOKING_FACE}>
        <WizardStatus line={HISTORY_WORDS.looking} />
      </WizardHold>
    );
  }
  return (
    <WizardPane
      eyebrow={HISTORY_WORDS.eyebrow}
      title={parts.said?.title ?? HISTORY_WORDS.title}
      voice={parts.said?.voice ?? HISTORY_WORDS.voice}
      later={parts.choosing ? HISTORY_WORDS.later : undefined}
      onSubmit={parts.onPrimary}
      back={<BackAction onBack={onBack} />}
      actions={
        <>
          {parts.choosing && <SkipAction label={HISTORY_WORDS.notNow} onSkip={parts.onLater} />}
          <button type="submit" className={primaryCls} disabled={parts.primaryBusy}>
            {parts.primaryLabel}
          </button>
        </>
      }
    >
      {parts.body}
      {parts.error !== null && <WizardError reason={parts.error} />}
    </WizardPane>
  );
}
