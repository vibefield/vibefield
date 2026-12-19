import type { VaultResult } from "@vibefield/contracts";
import type { VaultRunner, VaultScope } from "./vault-maintenance";

// THE PAUSE SCREEN'S ACTS THAT WRITE (2026-12-19; DESIGN.md §9 "The vault's words while it is paused"). They run while
// the vault cannot be opened, so there is no service to pause and none to restart: main holds every start of the
// person's pair while the worker reads and writes, asks in its own box, and says in its own box what it did or would
// not do. The window that asked hears only the outcome.

type Phase = Extract<VaultResult, { state: "running" }>["phase"];
const CANCELLED: VaultResult = { state: "cancelled" };

const TOKEN = /^[0-9a-f]{76}$/;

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
