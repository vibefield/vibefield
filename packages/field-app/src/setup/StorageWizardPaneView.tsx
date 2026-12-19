import type { ReactElement } from "react";
import { BackAction, primaryCls, WizardPane } from "../boot/onboarding/wizard-ui";
import { STORAGE_WORDS } from "./storage-words";

// The Storage step (track VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step"). Controller-free, so the
// catalog mounts the shipping face: the title and its voice, Back to You and Continue, and the later line.

export function StorageWizardPaneView({
  onContinue,
  onBack,
}: {
  onContinue: () => void;
  onBack?: (() => void) | undefined;
}): ReactElement {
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
