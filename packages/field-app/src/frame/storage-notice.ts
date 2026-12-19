import { type DesktopShellState, StorageCapacityResult } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { useEffect, useMemo } from "react";
import { formatBytes } from "../format/bytes";
import { peekHost } from "../host";
import { isHidden, onVisibilityChange } from "../visibility";
import { sayStatus, withdrawStatus } from "./status-line";
import { clearCache } from "./storage-clear";

// A DRIVE RUNNING LOW (DESIGN.md §8 "The status line", 2026-12-19): one notice for each low drive, naming it and what
// is left. Where that drive holds the cache its first act is Clear cache (with what it would free, when the last
// complete reading knows it and one drive holds both sides, so all of it is there), which clears at once as Settings → Storage's press does and then says once what the
// drive has free now; its act after that, or its only one, is Open Storage. ✕ silences that drive's notice until a
// healthy reading. `storage.capacity` every five minutes while the window shows; it never walks files.

const interval = 5 * 60_000;
type Volume = StorageCapacityResult["volumes"][number];
type Drive = Volume["holds"];
const roles = { profile: ["profile"], vault: ["vault"], both: ["profile", "vault"] } as const;
const idOf = (drive: Drive): string => `storage:low:${drive}`;

/** A drive's name in the notice: its own, or which drive it is. */
function driveName(volume: Volume): string {
  return volume.name ?? (volume.holds === "vault" ? "Your vault’s drive" : "This Mac’s drive");
}

/** What a low drive's notice says (DESIGN.md §8 "The status line"). */
export function lowDriveWords(volume: Volume, free: number): string {
  const said = `${driveName(volume)} is almost full: ${formatBytes(free)} free.`;
  return volume.holds === "vault"
    ? `${said} Your vault is on it: your boards still save; big imports wait until there’s room.`
    : `${said} Your boards still save; big imports wait until there’s room.`;
}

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
      dismissed: new Set<"profile" | "vault">(),
    }),
    [client],
  );

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let due = 0;
    // what each drive's notice says now, and the drives a Clear cache was pressed for
    const shown = new Map<Drive, string>();
    const cleared = new Set<Drive>();

    function withdraw(drive: Drive) {
      if (shown.delete(drive)) withdrawStatus(idOf(drive));
    }
    function clear() {
      for (const drive of [...shown.keys()]) withdraw(drive);
    }

    function report({ volumes, cache }: StorageCapacityResult) {
      // A drive the reading no longer names holds nothing of this user's now.
      for (const drive of [...shown.keys()])
        if (!volumes.some((volume) => volume.holds === drive)) withdraw(drive);
      // A missing measurement is not evidence of recovery. Only a known
      // healthy reading re-arms the advisory for that drive.
      for (const volume of volumes) {
        const { holds, capacity } = volume;
        if (!capacity) continue;
        if (!capacity.low) {
          for (const role of roles[holds]) monitor.dismissed.delete(role);
          withdraw(holds);
          if (cleared.delete(holds))
            sayStatus({
              id: `storage:room:${holds}`,
              text: `${driveName(volume)} has ${formatBytes(capacity.free)} free now.`,
            });
          continue;
        }
        cleared.delete(holds);
        if (roles[holds].every((role) => monitor.dismissed.has(role))) {
          withdraw(holds);
          continue;
        }
        const text = lowDriveWords(volume, capacity.free);
        if (shown.get(holds) === text) continue;
        withdraw(holds);
        shown.set(holds, text);
        const dismiss = () => {
          if (!active || shown.get(holds) !== text) return;
          for (const role of roles[holds]) monitor.dismissed.add(role);
          withdraw(holds);
        };
        const openStorage = {
          label: "Open Storage",
          run: () => {
            if (!active || shown.get(holds) !== text) return;
            dismiss();
            openSettings("storage");
          },
        };
        const holdsCache = holds !== "vault" && (cache === null || cache.bytes > 0);
        const clearAct = {
          // the size is the whole cache's: said only where one drive holds both sides, so all of it is on this drive
          label:
            cache === null || holds !== "both"
              ? "Clear cache"
              : `Clear cache · ${formatBytes(cache.bytes)}`,
          run: () => {
            if (!active || shown.get(holds) !== text) return;
            withdraw(holds);
            cleared.add(holds);
            void clearCache(client, peekHost()?.browserCache).then(() => {
              if (active) checkNow();
            });
          },
        };
        sayStatus({
          id: idOf(holds),
          text,
          dismiss,
          ...(holdsCache ? { act: clearAct, secondAct: openStorage } : { act: openStorage }),
        });
      }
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
    function checkNow() {
      clearTimeout(timer);
      void check();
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
  }, [client, enabled, monitor, openSettings]);
}
