import { formatTokens, formatUsd } from "@vibefield/puppeteer-view-sdk/toolkit";
import type { ChromeRun } from "../monitor/chrome-facts";

// THE HEADER'S WORDS FOR MONEY (DESIGN.md §2.7). What a session's tokens would cost at its provider's own list prices is
// an estimate, so it always wears `~`; `+` says part of it has no price, so it is at least that much. With no price at
// all the tokens are said, never $0.

/** What something used, and what is known of its price. `usd` is absent when nothing of it has one. */
export interface Used {
  readonly tokens: number;
  readonly usd?: number | undefined;
  /** part of it has no price */
  readonly partial: boolean;
}

export const CENT = 0.01;

/** What can be said of an amount. Less than a cent says nothing of a part with no price, so beside one it counts as no price
 * at all. */
export const usedOf = (tokens: number, usd: number | undefined, partial: boolean): Used =>
  usd === undefined || (partial && usd < CENT)
    ? { tokens, partial: false }
    : { tokens, usd, partial };

/** What a run's own row says it has used. */
export function usedOfRun(run: ChromeRun | undefined): Used {
  const { cost, tokens } = run?.monitorRow ?? {};
  const priced = cost !== undefined && cost.coverage !== "unavailable" && cost.usd > 0;
  return usedOf(tokens?.total ?? 0, priced ? cost.usd : undefined, cost?.coverage !== "complete");
}

/** Dollars in words. Under a cent it says that. */
export const dollarWords = (usd: number): string =>
  usd > 0 && usd < CENT ? "<$0.01" : formatUsd(usd);

/** `~$3.35`, `~$3.35+`, `214k` where nothing has a price, and nothing where nothing was used. */
export function moneyWords({ tokens, usd, partial }: Used): string {
  if (usd !== undefined) return `${usd < CENT ? "" : "~"}${dollarWords(usd)}${partial ? "+" : ""}`;
  return tokens > 0 ? formatTokens(tokens) : "";
}

/** The same, for a screen reader. */
export function moneySpoken({ tokens, usd, partial }: Used): string {
  if (usd === undefined) return tokens > 0 ? `${formatTokens(tokens)} tokens` : "";
  if (usd < CENT) return usd > 0 ? "less than a cent" : "";
  return `${partial ? "at least" : "about"} ${formatUsd(usd)}`;
}
