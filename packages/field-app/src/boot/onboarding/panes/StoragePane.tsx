import { useFielddClient } from "@vibefield/fieldd-client/react";
import { lazy, type ReactElement, Suspense } from "react";
import { answerSetupStep } from "../../../setup/ledger";
import type { StoragePaneEnd } from "../../../setup/StorageWizardPane";
import { STORAGE_WORDS } from "../../../setup/storage-words";
import { OnboardingDerivingPaneView } from "../views/welcome";
import { BackAction, primaryCls, WizardPane } from "../wizard-ui";

// Storage — "Your data, in one local vault." (track VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage
// step"). The pane's code (the picture, the drives, the import) loads only when a first run reaches it, so it never
// weighs an ordinary boot. While it arrives the step already stands, Continue live: the vault is on the drive it was
// made on, so Continue records the step there. A window made again at Storage after a move or an import holds on the
// read before the first pane instead, the same load the pane's own read of how the work ended continues.
const StorageWizardPane = lazy(() =>
  import("../../../setup/StorageWizardPane").then((module) => ({
    default: module.StorageWizardPane,
  })),
);

export function StoragePane({
  onDone,
  onBack,
  resumed,
}: {
  onDone: (end: StoragePaneEnd) => void;
  onBack: (() => void) | undefined;
  /** the wizard entered here (W6): a move or an import may have just ended */
  resumed: boolean;
}): ReactElement {
  return (
    <Suspense
      fallback={
        resumed ? (
          <OnboardingDerivingPaneView />
        ) : (
          <StoragePaneArriving onDone={onDone} onBack={onBack} />
        )
      }
    >
      <StorageWizardPane onDone={onDone} onBack={onBack} resumed={resumed} />
    </Suspense>
  );
}

function StoragePaneArriving({
  onDone,
  onBack,
}: {
  onDone: (end: StoragePaneEnd) => void;
  onBack: (() => void) | undefined;
}): ReactElement {
  const client = useFielddClient();
  const onContinue = (): void => {
    // a refused write is the ledger's loss, never the person's: Settings → Storage shows the vault
    void answerSetupStep(client, "storage", "answered").catch(() => undefined);
    onDone("answered");
  };
  return (
    <WizardPane
      eyebrow={STORAGE_WORDS.eyebrow}
      title={STORAGE_WORDS.title}
      voice={STORAGE_WORDS.voice}
      later={STORAGE_WORDS.later}
      onSubmit={onContinue}
      back={<BackAction onBack={onBack} />}
      actions={
        <button type="submit" className={primaryCls}>
          {STORAGE_WORDS.continueOn}
        </button>
      }
    />
  );
}
