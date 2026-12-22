import { PRICE_BOOK_URL } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { IndexService } from "./agent-index";
import type { RosettadState, RosettadSupervisor } from "./rosettad-supervisor";

// 2026-12-22 — THE PRICES, KEPT CURRENT BETWEEN RELEASES. rosetta's repository publishes what every model costs as one
// public file. fieldd fetches it and hands its text to the history daemon, which checks it, prices what it has stored
// again and keeps it for its next start. The request says nothing about the person, and one that fails changes
// nothing: the prices in use stay.
//
// It follows the switch of the app's own update check (Settings → Updates). The shell says how the switch stands, and
// nothing is fetched until it has: not with the switch off, and not in a build that has no update check.

const HOUR_MS = 3_600_000;
const READ_EVERY_MS = 6 * HOUR_MS;
const TIMEOUT_MS = 30_000;

export interface PriceBookOptions {
  /** null: no history daemon here, so nothing to price */
  supervisor: RosettadSupervisor | null;
  index: Pick<IndexService, "adoptPrices">;
  /** test seam: the address (default: the published one) */
  url?: string | undefined;
  now?: () => number;
  logger?: Logger;
}

export class PriceBook {
  readonly #logger: Logger;
  readonly #now: () => number;
  // an hour's tick and not six: a Mac that slept through the sixth hour looks within one of waking
  readonly #tick = setInterval(() => void this.look(), HOUR_MS);
  #on = false;
  #askedAt = Number.NEGATIVE_INFINITY;
  #readAt = Number.NEGATIVE_INFINITY;
  /** read, and not yet answered for by the daemon */
  #file: string | null = null;

  constructor(private readonly opts: PriceBookOptions) {
    this.#logger = (opts.logger ?? createNoopLogger()).child({ component: "price_book" });
    this.#now = opts.now ?? Date.now;
    this.#tick.unref();
    opts.supervisor?.on("transition", this.#onTransition);
  }

  readonly #onTransition = (state: RosettadState): void => {
    if (state.phase === "ready") void this.look();
  };

  /** How the switch stands, in the shell's word. */
  async follow(on: boolean): Promise<void> {
    this.#on = on;
    await this.look();
  }

  /** Fetches the file once it was last read six hours ago, or at once when a figure came back with a model that has no
   * price (`missing`); never twice within an hour, also when the last time failed. A daemon that went away meanwhile
   * is handed the file when it is back. One that refuses it is not offered it again: the file would be the same an hour
   * later. */
  async look(missing = false): Promise<void> {
    if (!this.#on || this.opts.supervisor?.health().phase !== "ready") return;
    try {
      if (this.#file === null) {
        const now = this.#now();
        if (now - this.#askedAt < HOUR_MS) return;
        if (!missing && now - this.#readAt < READ_EVERY_MS) return;
        this.#askedAt = now;
        const response = await fetch(this.opts.url ?? PRICE_BOOK_URL, {
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`it answered ${response.status}`);
        this.#file = await response.text();
        this.#readAt = now;
        if (!this.#on) return;
      }
      const answer = await this.opts.index.adoptPrices(this.#file);
      this.#file = null;
      if (typeof answer === "string") throw new Error(answer);
      this.#logger.info("fieldd.prices.used", "The published prices are in use", {
        version: answer.version,
      });
    } catch (error) {
      this.#logger.warn("fieldd.prices.unused", "The published prices are not used", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  dispose(): void {
    clearInterval(this.#tick);
    this.opts.supervisor?.off("transition", this.#onTransition);
    this.#on = false;
  }
}
