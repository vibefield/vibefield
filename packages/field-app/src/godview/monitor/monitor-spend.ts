import type { AgentSpendResult } from "@vibefield/contracts";
import type { MonitorSpend } from "@vibefield/puppeteer-view-sdk";
import { lendSpend } from "@vibefield/puppeteer-view-sdk/host";
import type {
  MonitorSpendSnapshot,
  MonitorSpendSpan,
  MonitorSpendWindow,
} from "@vibefield/puppeteer-view-sdk/model";
import { projectColourFor, spendWindow } from "@vibefield/puppeteer-view-sdk/toolkit";
import type { MonitorPalette } from "@vibefield/puppeteer-views";
import { useEffect, useMemo, useState } from "react";
import { agentName } from "../../usage/meters";
import { isNoRecord } from "./monitor-history";

// 2026-12-22 — WHAT SESSIONS SPENT, LENT TO A VIEW (capability `spend`), over the window the view chooses
// (`ViewReport.spendSpan`). fieldd answers it from rosetta's one count (`agent.spend`), the same figure as a row's own;
// this window reads it, says which row holds a session, and colours it. It counts nothing.
//
// It is read only while the mounted view's manifest declares `spend`, and again every SPEND_REFRESH_MS. A read that
// fails leaves the last answer standing. A desktop that keeps no record lends nothing and is asked no more: the view
// then draws its rows' own ten minutes. It is this desktop's record: another desktop's row says its total alone.

export const SPEND_REFRESH_MS = 15_000;

/** The door, as the window reads it (`doors.ts` `spendPortOver`). */
export interface SpendPort {
  read(window: MonitorSpendWindow): Promise<AgentSpendResult>;
}

/** The answer in the view's words. `rowOf` names the model row a running agent has. */
export function spendSnapshotFrom(
  answer: AgentSpendResult,
  rowOf: (runtimeRunId: string) => string | undefined,
): MonitorSpendSnapshot {
  return {
    since: answer.sinceMs,
    until: answer.untilMs,
    stepMs: answer.stepMs ?? 0,
    truncated: answer.truncated,
    sessions: answer.sessions.map(({ key, runtimeRunId, title, provider, project, ...session }) => {
      const { costMicroUsd, coverage } = session.window;
      return {
        key,
        id: runtimeRunId === undefined ? undefined : rowOf(runtimeRunId),
        title,
        provider: agentName(provider),
        project,
        usd: costMicroUsd === undefined ? undefined : costMicroUsd / 1e6,
        coverage: costMicroUsd === undefined ? "unavailable" : coverage,
        steps: (session.steps ?? []).flatMap((step) =>
          step.costMicroUsd ? [{ at: step.at, usd: step.costMicroUsd / 1e6 }] : [],
        ),
      };
    }),
  };
}

export interface MonitorSpendOptions {
  /** absent: this door has no record (the catalog, an older fieldd) */
  readonly port: SpendPort | undefined;
  /** the mounted view declares `spend` (`viewWantsSpend`) */
  readonly wants: boolean;
  /** the window the view chose; absent: the last ten minutes */
  readonly span: MonitorSpendSpan | undefined;
  /** model row → the run it stands for, this desktop's */
  readonly runByRow: ReadonlyMap<string, string>;
  readonly here: string | undefined;
  /** the chosen desktop, which NARROWS as it does the rows. Null: all */
  readonly desk: string | null;
  readonly palette: Pick<MonitorPalette, "tint" | "neutral">;
}

/** `capabilities.spend` for the mounted view, read only while it declares it. */
export function useMonitorSpend(options: MonitorSpendOptions): MonitorSpend | undefined {
  const { port, wants, span = "10m", runByRow, here, desk, palette } = options;
  const [held, setHeld] = useState<{ span: MonitorSpendSpan; answer: AgentSpendResult }>();

  useEffect(() => {
    if (!wants || port === undefined) {
      setHeld(undefined);
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async (): Promise<void> => {
      try {
        const answer = await port.read(spendWindow(span, Date.now()));
        if (live) setHeld({ span, answer });
      } catch (error) {
        if (live && isNoRecord(error)) {
          setHeld(undefined);
          return;
        }
      }
      if (live) timer = setTimeout(() => void read(), SPEND_REFRESH_MS);
    };
    void read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [port, wants, span]);

  const { l, c } = palette.tint;
  const { neutral } = palette;
  return useMemo(() => {
    if (held === undefined) return undefined;
    const rowByRun = new Map([...runByRow].map(([row, run]) => [run, row]));
    const snapshot = spendSnapshotFrom(held.answer, (run) => rowByRun.get(run));
    const elsewhere = desk !== null && desk !== here;
    return lendSpend(elsewhere ? { ...snapshot, sessions: [] } : snapshot, {
      span: held.span,
      colourFor: projectColourFor({ tint: { l, c }, neutral }),
    });
  }, [held, runByRow, desk, here, l, c, neutral]);
}
