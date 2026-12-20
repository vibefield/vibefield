import type { VaultResult } from "@vibefield/contracts";
import type { VaultDialogs, VaultRunner, VaultScope } from "./vault-maintenance";

// THE PAUSE SCREEN'S ACTS THAT WRITE (2026-12-19; DESIGN.md §9 "The vault's words while it is paused"). They run while
// the vault cannot be opened, so there is no service to pause and none to restart: main holds every start of the
// person's pair while the worker reads and writes, asks in its own box, and says in its own box what it did or would
// not do. The window that asked hears only the outcome.

type Phase = Extract<VaultResult, { state: "running" }>["phase"];
const CANCELLED: VaultResult = { state: "cancelled" };

const TOKEN = /^[0-9a-f]{76}$/;

/** A count as the worker gives one: a number, or null for one it could not make. Anything else is no answer. */
function count(value: unknown): number | null | undefined {
  if (value === null) return null;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** Main's refusal of Stop sharing links… before it began, said in its own box, never nothing (2026-12-20; DESIGN.md §9
 * "The vault's words while it is paused"): `pause`, the person's services are held by something else of VibeField's
 * (a quit's or an update's stop); `busy`, an Eject or Delete all data holds them. */
export async function sayUnshareRefused(
  dialogs: Pick<VaultDialogs, "notice">,
  why: "pause" | "busy",
): Promise<void> {
  await dialogs
    .notice(
      "VibeField couldn’t stop your links",
      why === "busy"
        ? "VibeField is busy ejecting a drive or deleting data, so nothing changed. Wait until it’s done, then try again."
        : "VibeField is busy with something else right now, so nothing changed. Try again in a moment.",
    )
    .catch(() => {});
}

/** Stop sharing links…: every public link of this person's, withdrawn in the profile. It needs no drive. */
export async function stopSharing(
  run: VaultRunner,
  scope: VaultScope,
  phase: (value: Phase) => void,
): Promise<VaultResult> {
  const { dialogs, profile } = scope;
  const release = scope.hold?.();
  if (!release) {
    if (scope.attached?.() ?? scope.current()) await sayUnshareRefused(dialogs, "pause");
    return { state: "failed", reason: "pause" };
  }
  try {
    phase("checking");
    const plan = await run(["plan-unshare", profile]);
    // `links`: what the next start would serve, null when the worker could not read how many. `inactive`: the links
    // that are stopped already, null when it could not read them.
    const links = count(plan["links"]);
    const inactive = count(plan["inactive"]);
    const token = plan["confirmation"];
    if (links === undefined || inactive === undefined || typeof token !== "string")
      throw new Error("no plan");
    if (!TOKEN.test(token)) throw new Error("no plan");
    if (!scope.current()) return CANCELLED;
    if (links === 0) {
      // Nothing to stop. Links that are stopped already are said as that, never as none.
      if (!inactive) await dialogs.notice("You aren’t sharing any links.", "");
      else if (inactive === 1)
        await dialogs.notice(
          "Your link is already stopped",
          "Nobody can open it until you share it again.",
        );
      else
        await dialogs.notice(
          "Your links are already stopped",
          "Nobody can open them until you share them again.",
        );
      return { state: "done", action: "unshare" };
    }
    const one = links === 1;
    phase("review");
    const agreed = await dialogs.confirm(
      one
        ? "Stop sharing your link?"
        : links === null
          ? "Stop sharing your links?"
          : `Stop sharing ${links} links?`,
      one
        ? "People who have it can’t open it. You can share it again when your vault is back."
        : "People who have them can’t open them. You can share each again when your vault is back.",
      "Stop sharing",
    );
    if (!agreed || !scope.current()) return CANCELLED;
    phase("writing");
    const answer = await run(["unshare", profile], { confirmation: token });
    if (count(answer["stopped"]) === undefined) throw new Error("no answer");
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
