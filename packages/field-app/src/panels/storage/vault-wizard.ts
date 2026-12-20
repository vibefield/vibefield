import { VaultResult } from "@vibefield/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldHost } from "../../host";
import { NOT_RESTARTED } from "../vault-sheets/vault-sheet-words";

// A FIRST PLACEMENT (DESIGN.md §8 "Settings → Storage", Choose a vault location): the one native wizard of main's the
// page still starts, for a profile with no vault. Main runs it with its own picker and questions and keeps nothing of
// it; the page starts it, follows its steps in main's status while it runs, and says how it ended. A move, an export and
// the old copy's removal are the vault's sheets' (§8 "The vault's sheets"), whose host follows them.

type VaultHost = NonNullable<FieldHost["vaultMaintenance"]>;

const phases = {
  choosing: "Follow the prompts to select files and folders.",
  pausing: "Checking activity and pausing services for this user…",
  checking: "Checking the files and available space…",
  review: "Review the estimate in the confirmation window.",
  writing: "Copying and verifying files. Keep both drives connected.",
  restarting: "Reconnecting this user's services…",
};
const errors = {
  sessions: "Finish agent runs and close terminals, then try again.",
  confirmation: "Storage changed or the estimate expired. Start again to review a new estimate.",
  space: "Make room on the profile or destination drive before trying again.",
  destination: "Choose a fresh location outside your profile and vault.",
  verification:
    "Couldn't check the storage. Check the drive and the folder you chose, then try again.",
  pause: "Couldn't pause services safely. Wait for a connection and try again.",
  // the event Done says on the vault's sheets: one event, one sentence (2026-12-19)
  restart: NOT_RESTARTED,
  operation: "Couldn't verify completion. Keep both locations intact until you check the vault.",
  busy: "VibeField is busy ejecting your vault's drive or deleting your data. Wait until it's done, then try again.",
};
const placed = "Vault created. The original files remain in your profile.";

/** What the page says of a placement's state, or null where it says nothing. */
export function placeWords(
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
        ? { text: placed, attention: false }
        : { text: `${placed} ${errors.restart}`, attention: true };
    case "cancelled":
      return { text: "Cancelled before copying.", attention: false };
    default:
      return null;
  }
}

/** A placement running in main's status. Main's status also holds the sheets' operations, which are not this page's
 * to say. */
const placing = (result: VaultResult): boolean =>
  result.state === "running" && result.action === "place";

/** The placement for this page: `unavailable` where main runs no vault door. Main's status is read when the page opens
 * (a placement outlives a closed Settings) and every 900 ms while one runs; a late answer never replaces a newer one. */
export function useVaultPlace(
  host: VaultHost | undefined,
  remeasure: () => void,
): { readonly result: VaultResult | null; readonly place: () => void } {
  const [result, setResult] = useState<VaultResult | null>(null);
  const running = result !== null && placing(result);
  const initial = result === null;
  const generation = useRef(0);
  // the page's own `place` call is unanswered
  const active = useRef(false);
  useEffect(() => {
    if (host === undefined) return;
    const seq = ++generation.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const status = await host({ action: "status" })
        .then((value) => VaultResult.parse(value))
        .catch(() => null);
      if (seq !== generation.current) return;
      if (status === null) {
        setResult(running ? { state: "failed", reason: "operation" } : { state: "unavailable" });
        return;
      }
      if (placing(status)) {
        setResult(status);
        timer = setTimeout(poll, 900);
        return;
      }
      // the page's own placement before main says it runs (its picker and first question are open): keep following
      if (active.current) {
        timer = setTimeout(poll, 900);
        return;
      }
      setResult(status.state === "unavailable" ? status : { state: "idle" });
      // a placement the page followed has ended: its room is measured again
      if (running) remeasure();
    };
    if (initial || running) void poll();
    return () => {
      generation.current += 1;
      clearTimeout(timer);
    };
  }, [host, remeasure, running, initial]);

  const place = useCallback(() => {
    if (host === undefined || active.current || running) return;
    active.current = true;
    setResult({ state: "running", action: "place", phase: "choosing", cancellable: false });
    void host({ action: "place" })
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
  }, [host, remeasure, running]);
  return { result, place };
}
