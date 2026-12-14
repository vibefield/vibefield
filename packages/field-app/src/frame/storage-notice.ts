import { type DesktopShellState, StorageCapacityResult } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { useEffect, useMemo } from "react";
import { isHidden, onVisibilityChange } from "../visibility";
import { sayStatus, withdrawStatus } from "./status-line";

const interval = 5 * 60_000;
const id = "storage:low";
type Drive = StorageCapacityResult["volumes"][number]["holds"];
const roles = { profile: ["profile"], vault: ["vault"], both: ["profile", "vault"] } as const;
const words = {
  profile: "Your profile drive is low on space.",
  vault: "Your vault drive is low on space.",
  both: "The drive holding your profile and vault is low on space.",
};

// Only the product window mounts this hook and receives main's desktop state.
// Each client belongs to one attachment. A switch reloads this window. A
// rejected switch or reconnect can reuse it, including its dismissal choices.
export function useStorageNotice(
  client: Pick<FielddClient, "request">,
  desktop: Pick<DesktopShellState, "fieldd" | "quitting"> | null,
  switching: boolean,
  openSettings: (target: "storage") => void,
): void {
  const enabled = desktop?.fieldd === null && !desktop.quitting && !switching;
  const monitor = useMemo(
    () => ({
      read: () => client.request("storage.capacity", {}, { timeoutMs: 10_000 }),
      dismissed: new Set<Drive>(),
    }),
    [client],
  );

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let due = 0;
    let shown: Drive[] = [];

    function clear() {
      if (shown.length) withdrawStatus(id);
      shown = [];
    }

    function report({ volumes }: StorageCapacityResult) {
      // A missing measurement is not evidence of recovery. Only a known
      // healthy reading re-arms the advisory for that drive.
      const low: Drive[] = [];
      for (const { holds, capacity } of volumes) {
        if (!capacity) continue;
        if (!capacity.low) {
          for (const role of roles[holds]) monitor.dismissed.delete(role);
        } else if (roles[holds].some((role) => !monitor.dismissed.has(role))) {
          low.push(holds);
        }
      }
      if (low.join() === shown.join()) return;
      clear();
      const first = low[0];
      if (!first) return;
      shown = low;
      function dismiss() {
        if (!active || shown !== low) return;
        for (const drive of low) {
          for (const role of roles[drive]) monitor.dismissed.add(role);
        }
        clear();
      }
      sayStatus({
        id,
        text: low.length === 1 ? words[first] : "Your profile and vault drives are low on space.",
        dismiss,
        act: {
          label: "Review storage",
          run: () => {
            if (!active || shown !== low) return;
            dismiss();
            openSettings("storage");
          },
        },
      });
    }

    async function check() {
      if (!active || isHidden() || pending) return;
      pending = true;
      try {
        const answer = StorageCapacityResult.parse(await monitor.read());
        if (active && !isHidden()) report(answer);
      } catch {
        // Older or temporarily unavailable daemons have no capacity to report.
        if (active) clear();
      } finally {
        pending = false;
        if (active) {
          due = isHidden() ? 0 : Date.now() + interval;
          schedule();
        }
      }
    }

    // No hidden timers, no catch-up loop and no new query on every refocus.
    // This asks for free space only. A category scan requires opening Settings.
    function schedule() {
      clearTimeout(timer);
      if (!isHidden() && !pending) {
        const delay = Math.max(0, Math.min(interval, due - Date.now()));
        timer = setTimeout(check, delay);
      }
    }
    const stop = onVisibilityChange(schedule);
    schedule();
    return () => {
      active = false;
      clearTimeout(timer);
      stop();
      clear();
    };
  }, [enabled, monitor, openSettings]);
}
