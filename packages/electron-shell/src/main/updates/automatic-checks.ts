import type { SystemShellUpdateChecksParams } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { UpdateController } from "./controller";

/** The part of a pair's client this uses: main's own (the shell-main principal on loopback). */
interface PairClient {
  request(method: string, params: unknown): Promise<unknown>;
}

/** 2026-12-22 — fieldd fetches the published prices by itself only while the person lets VibeField check for updates
 * by itself (fieldd's price-book.ts), so every pair is told how that switch stands: when this shell reaches it, and
 * when the switch turns. A build with no updates has no switch and says nothing, and its fieldd fetches nothing. */
export function tellUpdateChecks(
  updates: Pick<UpdateController, "enabled" | "subscribe">,
  pairs: () => Iterable<PairClient>,
  logger: Logger = createNoopLogger(),
): { tell(pair: PairClient): void; dispose(): void } {
  let automatic = updates.enabled;
  const tell = (pair: PairClient): void => {
    const params: SystemShellUpdateChecksParams = { automatic };
    pair.request("system.shell.updateChecks", params).catch((error: unknown) => {
      logger.warn(
        "desktop.update.checks_untold",
        "fieldd was not told how the update switch stands",
        { error: error instanceof Error ? error.message : String(error) },
      );
    });
  };
  const everyone = (): void => {
    for (const pair of pairs()) tell(pair);
  };
  everyone();
  const dispose = updates.subscribe(() => {
    if (updates.enabled === automatic) return;
    automatic = updates.enabled;
    everyone();
  });
  return { tell, dispose };
}
