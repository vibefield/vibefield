import { z } from "zod";

// The prices, kept current between releases (2026-12-22). rosetta's repository publishes what every model costs as one
// public file, and a job of its own brings it up to date. fieldd fetches it and hands its text to the history daemon,
// which checks it before it uses it (rosetta docs/ARCHITECTURE.md §4.1.3). TS-only, as the rest of the agent plane.

/** The one address. */
export const PRICE_BOOK_URL =
  "https://raw.githubusercontent.com/vibefield/rosetta/prices/prices.json";

/** rosetta's word on the prices in use: `POST /api/pricing`'s answer, and `book` in its `GET`. */
export const IndexPriceBook = z
  .object({ version: z.string().min(1), date: z.string().min(1), built_in: z.boolean() })
  .passthrough();
export type IndexPriceBook = z.infer<typeof IndexPriceBook>;

/** `system.shell.updateChecks`: the local shell tells its fieldd whether VibeField may check for updates by itself (the
 * switch in Settings → Updates), when it reaches that fieldd and when the switch turns. fieldd fetches the prices only
 * while it may. The shell's alone, as the lease's verbs are; idempotent, so a lost call heals at the next. */
export const SystemShellUpdateChecksParams = z.object({ automatic: z.boolean() }).passthrough();
export type SystemShellUpdateChecksParams = z.infer<typeof SystemShellUpdateChecksParams>;
