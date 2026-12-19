import { type VaultAction, VaultResult } from "@vibefield/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldHost } from "../../host";

// The vault's native wizards, as Settings → Storage's Move… and Export… open them today (DESIGN.md §8 "Settings →
// Storage"): main runs each one; the page starts it, follows it while it runs, and says how it ended. Its words are
// the wizard's own.

type VaultHost = NonNullable<FieldHost["vaultMaintenance"]>;

const phases = {
  choosing: "Follow the prompts to select files and folders.",
  pausing: "Checking activity and pausing services for this user…",
  checking: "Checking the files and available space…",
  review: "Review the estimate in the confirmation window.",
  writing: "Copying and verifying files. Keep both drives connected.",
  restarting: "Reconnecting this user’s services…",
};
const errors = {
  sessions: "Finish agent runs and close terminals, then try again.",
  confirmation: "Storage changed or the estimate expired. Start again to review a new estimate.",
  space: "Make room on the profile or destination drive before trying again.",
  destination: "Choose a fresh location outside your profile and vault.",
  verification:
    "Couldn’t check the storage or the backup. Check the drive and the files you chose, then try again.",
  pause: "Couldn’t pause services safely. Wait for a connection and try again.",
  restart: "Couldn’t reconnect. Check the drives and retry the service.",
  operation: "Couldn’t verify completion. Keep both locations intact until you check the vault.",
};
const done = {
  place: "Vault created. The original files remain in your profile.",
  move: "Vault moved. The previous copy remains on the original drive.",
  backup: "Backup verified. Store the recovery key separately.",
  restore: "Private copy restored. Your active data hasn’t changed.",
};

/** What the page says of a wizard's state, or null where it says nothing. */
export function vaultWizardWords(
  result: VaultResult | null,
): { readonly text: string; readonly attention: boolean } | null {
  if (result === null) return null;
  switch (result.state) {
    case "running":
      return { text: phases[result.phase], attention: false };
    case "failed":
      return { text: errors[result.reason], attention: true };
    case "finished":
      return result.restarted
        ? { text: done[result.action], attention: false }
        : { text: `${done[result.action]} ${errors.restart}`, attention: true };
    case "cancelled":
      return { text: "Cancelled before copying.", attention: false };
    default:
      return null;
  }
}

/** The wizard host's state for this page: absent where main runs none. Its status is read when the page opens (a
 * wizard can outlive a closed Settings) and every 900 ms while one runs; a late answer never replaces a newer one. */
export function useVaultWizard(
  host: VaultHost | undefined,
  remeasure: () => void,
): { readonly result: VaultResult | null; readonly start: (action: VaultAction) => void } {
  const [result, setResult] = useState<VaultResult | null>(null);
  const running = result?.state === "running";
  const initial = result === null;
  const generation = useRef(0);
  useEffect(() => {
    if (host === undefined) return;
    const seq = ++generation.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const status = await host({ action: "status" })
        .then((value) => VaultResult.parse(value))
        .catch(() => null);
      if (seq !== generation.current) return;
      if (!status) {
        setResult(running ? { state: "failed", reason: "operation" } : { state: "unavailable" });
        return;
      }
      setResult(status);
      if (status.state === "running") timer = setTimeout(poll, 900);
      else if (running) remeasure();
    };
    if (initial || running) void poll();
    return () => {
      generation.current += 1;
      clearTimeout(timer);
    };
  }, [host, remeasure, running, initial]);

  const active = useRef(false);
  const start = useCallback(
    (action: VaultAction) => {
      if (host === undefined || active.current || running) return;
      active.current = true;
      setResult({ state: "running", action, phase: "choosing" });
      void host({ action })
        .then((value) => VaultResult.parse(value))
        .then(
          (answer) => {
            setResult(answer);
            if (answer.state === "finished" && answer.restarted) remeasure();
          },
          () => setResult({ state: "failed", reason: "operation" }),
        )
        .finally(() => {
          active.current = false;
        });
    },
    [host, remeasure, running],
  );
  return { result, start };
}
