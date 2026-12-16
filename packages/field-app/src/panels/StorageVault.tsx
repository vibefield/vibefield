import { type VaultAction, VaultResult } from "@vibefield/contracts";
import { InlineNotice, UiButton } from "@vibefield/design-kit/primitives";
import { type ReactElement, useEffect, useRef, useState } from "react";
import type { FieldHost } from "../host";
import { SettingsRow, SettingsSection } from "./settings-ui";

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

export function StorageVault({
  host,
  managed,
  remeasure,
}: {
  host: NonNullable<FieldHost["vaultMaintenance"]>;
  managed: boolean;
  remeasure: () => void;
}): ReactElement | null {
  const [result, setResult] = useState<VaultResult | null>(null);
  const running = result?.state === "running";
  const initial = result === null;
  const generation = useRef(0);
  useEffect(() => {
    const seq = ++generation.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Observe a native operation even after the panel is reopened. Never
    // replace a completion with a late poll from an earlier operation.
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
  const start = async (action: VaultAction) => {
    if (active.current || running) return;
    active.current = true;
    setResult({ state: "running", action, phase: "choosing" });
    try {
      const answer = VaultResult.parse(await host({ action }));
      setResult(answer);
      if (answer.state === "finished" && answer.restarted) remeasure();
    } catch {
      setResult({ state: "failed", reason: "operation" });
    } finally {
      active.current = false;
    }
  };

  if (!result || result.state === "unavailable") return null;
  const restartFailed = result.state === "finished" && !result.restarted;
  const notice =
    result.state === "running"
      ? phases[result.phase]
      : result.state === "failed"
        ? errors[result.reason]
        : result.state === "finished"
          ? done[result.action] + (restartFailed ? " " + errors.restart : "")
          : result.state === "cancelled"
            ? "Cancelled before copying."
            : "";
  return (
    <SettingsSection
      title="Local vault"
      description="Your vault holds your boards and their pictures, sparks, flow runs, plugin data, History, app records, and published apps and pages. Your settings, agent profiles, spark folders and sign-ins stay on this computer."
    >
      <SettingsRow
        title={managed ? "Move your vault" : "Choose a vault location"}
        description="Review the required space and confirm before copying. Your original files stay in place."
      >
        <UiButton disabled={running} onClick={() => void start(managed ? "move" : "place")}>
          {managed ? "Move vault…" : "Choose location…"}
        </UiButton>
      </SettingsRow>
      {managed && (
        <SettingsRow
          title="Encrypted backup"
          description="One file with what your vault holds, and your settings, terminal settings, agent profiles, MCP servers, skills, spark folders and flow scripts. Not in it: sign-ins, saved keys, plugins you installed, your theme and the Godview look. You’ll need its separate recovery key to restore."
        >
          <UiButton disabled={running} onClick={() => void start("backup")}>
            Back up…
          </UiButton>
        </SettingsRow>
      )}
      <SettingsRow
        title="Restore a private copy"
        description="Verify a backup and unpack it into a new, offline folder. Your active data stays in place."
      >
        <UiButton disabled={running} onClick={() => void start("restore")}>
          Restore privately…
        </UiButton>
      </SettingsRow>
      {notice && (
        <InlineNotice
          tone={result.state === "failed" || restartFailed ? "attention" : "neutral"}
          role="status"
        >
          {notice}
        </InlineNotice>
      )}
    </SettingsSection>
  );
}
