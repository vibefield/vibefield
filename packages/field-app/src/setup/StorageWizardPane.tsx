import { useFielddClient } from "@vibefield/fieldd-client/react";
import { type ReactElement, useRef } from "react";
import { answerSetupStep } from "./ledger";
import { StorageWizardPaneView } from "./StorageWizardPaneView";

// The Storage step on the Setup Assistant's glass (track VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage
// step"): where a new person's data will live. The vault is made on This Mac before setup opens, so Continue on the
// drive it is on records the step and goes on (AO-L3: it always works).

/** How the step ended: the vault stays where it was made, it was moved to another drive, or a vault was brought in. */
export type StoragePaneEnd = "answered" | "moved" | "imported";

export function StorageWizardPane({
  onDone,
  onBack,
}: {
  onDone: (end: StoragePaneEnd) => void;
  onBack?: (() => void) | undefined;
  /** the wizard entered here (W6) */
  resumed?: boolean;
}): ReactElement {
  const client = useFielddClient();
  const ended = useRef(false);
  const onContinue = (): void => {
    if (ended.current) return;
    ended.current = true;
    // a refused write is the ledger's loss, never the person's: Settings → Storage shows the vault
    void answerSetupStep(client, "storage", "answered").catch(() => undefined);
    onDone("answered");
  };
  return <StorageWizardPaneView onContinue={onContinue} onBack={onBack} />;
}
