import type { AgentSpendFigure } from "@vibefield/contracts";
import { formatTokens, formatUsd } from "@vibefield/puppeteer-view-sdk/toolkit";
import type { ChromeRun } from "../monitor/chrome-facts";

// THE HEADER'S WORDS FOR MONEY (DESIGN.md §2.7). What a session's tokens would cost at its provider's own list prices is
// an estimate, so it always wears `~`; `+` says part of it has no price, so it is at least that much. With no price at
// all the tokens are said, never $0.

const MICRO = 1_000_000;

/** What something used, and what is known of its price. `usd` is absent when nothing of it has one. */
export interface Used {
  readonly tokens: number;
  readonly usd?: number | undefined;
  /** part of it has no price */
  readonly partial: boolean;
}

/** A priced part under a cent says nothing of the part with no price, so it counts as no price at all. */
function used(tokens: number, usd: number, whole: boolean): Used {
  const says = usd >= 0.01 || (usd > 0 && whole);
  return { tokens, ...(says ? { usd } : {}), partial: says && !whole };
}

/** What a run's own row says it has used. */
export function usedOfRun(run: ChromeRun | undefined): Used {
  const { cost, tokens } = run?.monitorRow ?? {};
  const usd = cost === undefined || cost.coverage === "unavailable" ? 0 : cost.usd;
  return used(tokens?.total ?? 0, usd, cost?.coverage === "complete");
}

/** The same of a figure `agent.spend` answers. */
export const usedOfFigure = (figure: AgentSpendFigure): Used =>
  used(figure.tokens, (figure.costMicroUsd ?? 0) / MICRO, figure.coverage === "complete");

/** Dollars in words. Under a cent it says that. */
export const dollarWords = (usd: number): string => (usd < 0.01 ? "<$0.01" : formatUsd(usd));

/** `~$3.35`, `~$3.35+`, `214k` where nothing has a price, and nothing where nothing was used. */
export function moneyWords({ tokens, usd, partial }: Used): string {
  if (usd !== undefined) return `${usd < 0.01 ? "" : "~"}${dollarWords(usd)}${partial ? "+" : ""}`;
  return tokens > 0 ? formatTokens(tokens) : "";
}

/** The same, for a screen reader. */
export function moneySpoken({ tokens, usd, partial }: Used): string {
  if (usd === undefined) return tokens > 0 ? `${formatTokens(tokens)} tokens` : "";
  if (usd < 0.01) return "less than a cent";
  return `${partial ? "at least" : "about"} ${formatUsd(usd)}`;
}
