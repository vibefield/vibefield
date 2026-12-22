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

/** What a run's own row says it has used. */
export function usedOfRun(run: ChromeRun | undefined): Used {
  const { cost, tokens } = run?.monitorRow ?? {};
  const priced = cost !== undefined && cost.coverage !== "unavailable" && cost.usd > 0;
  return {
    tokens: tokens?.total ?? 0,
    ...(priced ? { usd: cost.usd } : {}),
    partial: priced && cost.coverage !== "complete",
  };
}

/** The same of a figure `agent.spend` answers. */
export function usedOfFigure(figure: AgentSpendFigure): Used {
  const micro = figure.costMicroUsd ?? 0;
  return {
    tokens: figure.tokens,
    ...(micro > 0 ? { usd: micro / MICRO } : {}),
    partial: micro > 0 && figure.coverage !== "complete",
  };
}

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
  if (usd < 0.01) return partial ? "at least part of a cent" : "less than a cent";
  return `${partial ? "at least" : "about"} ${formatUsd(usd)}`;
}
