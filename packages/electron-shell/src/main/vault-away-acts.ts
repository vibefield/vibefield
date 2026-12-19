import { realpath } from "node:fs/promises";
import type { VaultResult } from "@vibefield/contracts";
import type { VaultRunner, VaultScope } from "./vault-maintenance";

// THE PAUSE SCREEN'S ACTS THAT WRITE (2026-12-19; DESIGN.md §9 "The vault's words while it is paused"). They run while
// the vault cannot be opened, so there is no service to pause and none to restart: main holds every start of the
// person's pair while the worker reads and writes, asks in its own box, and says in its own box what it did or would
// not do. The window that asked hears only the outcome.

type Phase = Extract<VaultResult, { state: "running" }>["phase"];
const CANCELLED: VaultResult = { state: "cancelled" };

const TOKEN = /^[0-9a-f]{76}$/;
/** The worker's own sentence for what it refused (vault-maintenance.ts `vaultRefusal`), when it has one. */
function said(error: unknown): string | undefined {
  const says = (error as { says?: unknown } | null)?.says;
  return typeof says === "string" && says ? says : undefined;
}

/** Locate…: the vault's own folder where it is now, on its own drive. The person shows the folder in main's picker;
 * the worker binds the profile to it only when it proves to be the same vault, and says why when it will not.
 * Nothing is copied and nothing in the vault is written. */
export async function locateVault(
  run: VaultRunner,
  scope: VaultScope,
  phase: (value: Phase) => void,
): Promise<VaultResult> {
  const { dialogs, profile } = scope;
  const release = scope.hold?.();
  if (!release) return { state: "failed", reason: "pause" };
  try {
    const picked = await dialogs.directory("Find your vault");
    if (!picked || !scope.current()) return CANCELLED;
    // The folder itself, however the person reached it: the worker reads one canonical path and refuses any other.
    const folder = await realpath(picked).catch(() => picked);
    phase("checking");
    const plan = await run(["plan-locate", profile, folder]);
    const token = plan["confirmation"];
    if (plan["same"] !== true || typeof token !== "string" || !TOKEN.test(token))
      throw new Error("no plan");
    if (!scope.current()) return CANCELLED;
    phase("review");
    const agreed = await dialogs.confirm(
      "Open your vault from this folder?",
      `${folder}\n\nThis is the vault this Mac set up, at a new place on its drive. VibeField will look for it here from now on. Nothing is copied or moved.`,
      "Open vault",
    );
    if (!agreed || !scope.current()) return CANCELLED;
    phase("writing");
    const answer = await run(["locate", profile, folder], token);
    if (answer["located"] !== true) throw new Error("no answer");
    return { state: "done", action: "locate" };
  } catch (error) {
    // One write binds it, and only the last step makes it: a refusal before that changed nothing.
    if (scope.attached?.() ?? scope.current())
      await dialogs
        .notice(
          "VibeField didn’t open your vault from that folder",
          said(error) ?? "Nothing changed. Try again.",
        )
        .catch(() => {});
    return { state: "failed", reason: "operation" };
  } finally {
    release();
  }
}

/** How many links the worker says a start would serve; anything else is no answer. */
function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** Stop sharing links…: every public link of this person's, withdrawn in the profile. It needs no drive. */
export async function stopSharing(
  run: VaultRunner,
  scope: VaultScope,
  phase: (value: Phase) => void,
): Promise<VaultResult> {
  const { dialogs, profile } = scope;
  const release = scope.hold?.();
  if (!release) return { state: "failed", reason: "pause" };
  try {
    phase("checking");
    const plan = await run(["plan-unshare", profile]);
    const links = count(plan["links"]);
    const token = plan["confirmation"];
    if (links === null || typeof token !== "string" || !TOKEN.test(token))
      throw new Error("no plan");
    if (!scope.current()) return CANCELLED;
    if (links === 0) {
      await dialogs.notice("You aren’t sharing any links.", "");
      return { state: "done", action: "unshare" };
    }
    const one = links === 1;
    phase("review");
    const agreed = await dialogs.confirm(
      one ? "Stop sharing your link?" : `Stop sharing ${links} links?`,
      one
        ? "People who have it can’t open it. You can share it again when your vault is back."
        : "People who have them can’t open them. You can share each again when your vault is back.",
      "Stop sharing",
    );
    if (!agreed || !scope.current()) return CANCELLED;
    phase("writing");
    const answer = await run(["unshare", profile], token);
    if (count(answer["stopped"]) === null) throw new Error("no answer");
    await dialogs
      .notice(
        one ? "Your link is stopped" : "Your links are stopped",
        one
          ? "Nobody can open it until you share it again."
          : "Nobody can open them until you share them again.",
      )
      .catch(() => {});
    return { state: "done", action: "unshare" };
  } catch {
    // The worker's own word is about a file or a check, never something to read here. Nothing was written unless the
    // last step answered, and that step is one write.
    if (scope.attached?.() ?? scope.current())
      await dialogs
        .notice("VibeField couldn’t stop your links", "Nothing changed. Try again.")
        .catch(() => {});
    return { state: "failed", reason: "operation" };
  } finally {
    release();
  }
}
