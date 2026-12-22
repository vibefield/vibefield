// @vitest-environment happy-dom
/**
 * 2026-12-22 — what sessions spent, lent to a view as `capabilities.spend` through the window's door (`agent.spend`).
 *
 * The claims:
 * - PF6: the door is read only while the mounted view declares `spend`, over the window the view chose, and again every
 *   SPEND_REFRESH_MS; never otherwise, never after the stage goes.
 * - The answer is fieldd's, said in the view's words: the row that holds a session, the agent by its name, dollars, and
 *   no cost where nothing has a price.
 * - The last answer stands while the next is asked, or when it fails. A desktop with no record lends nothing.
 */
import { AgentSpendResult } from "@vibefield/contracts";
import type { MonitorSpend } from "@vibefield/puppeteer-view-sdk";
import type { MonitorSpendSpan, MonitorSpendWindow } from "@vibefield/puppeteer-view-sdk/model";
import { fixturePalette } from "@vibefield/puppeteer-view-sdk/testing";
import { projectColourFor, spendWindow } from "@vibefield/puppeteer-view-sdk/toolkit";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import board from "../../contracts/fixtures/agent-spend.valid.json";
import {
  SPEND_REFRESH_MS,
  type SpendPort,
  useMonitorSpend,
} from "../src/godview/monitor/monitor-spend";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.UTC(2026, 11, 22, 12, 0, 7);
const HERE = "01JDESK";
const PALETTE = fixturePalette("dark");
const RUNS = new Map([["row-1", "pty-7"]]);
/** the contract's own golden: a pane, a session with a part no price reaches, and one with no price at all */
const ANSWER = AgentSpendResult.parse(board);

interface Fake extends SpendPort {
  readonly asks: MonitorSpendWindow[];
  answer(result?: AgentSpendResult | object): Promise<void>;
}
function fakePort(): Fake {
  const asks: MonitorSpendWindow[] = [];
  const waiting: Array<{ resolve: (r: AgentSpendResult) => void; reject: (e: unknown) => void }> =
    [];
  return {
    asks,
    read(window) {
      asks.push(window);
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    async answer(result = ANSWER) {
      const next = waiting.shift();
      if (next === undefined) throw new Error("no read is waiting");
      await act(async () => {
        if ("sessions" in result) next.resolve(result as AgentSpendResult);
        else next.reject(result);
      });
    },
  };
}

interface ProbeProps {
  port: SpendPort | undefined;
  wants: boolean;
  span?: MonitorSpendSpan;
  desk?: string | null;
}
let root: Root;
let seen: MonitorSpend | undefined;
let setProps: (props: ProbeProps) => void;

function Probe(initial: ProbeProps) {
  const [{ port, wants, span, desk = null }, set] = useState(initial);
  setProps = set;
  seen = useMonitorSpend({
    port,
    wants,
    span,
    desk,
    runByRow: RUNS,
    here: HERE,
    palette: PALETTE,
  });
  return null;
}
const show = (props: ProbeProps) => act(async () => setProps(props));
const mount = (props: ProbeProps) =>
  act(async () => {
    root = createRoot(document.createElement("div"));
    root.render(<Probe {...props} />);
  });
const pass = (ms: number) => act(async () => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["setTimeout", "clearTimeout", "Date"] });
  seen = undefined;
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

describe("what sessions spent, lent to the view that asks", () => {
  it("reads the chosen window only while the view asks for it, and again every fifteen seconds", async () => {
    const port = fakePort();
    await mount({ port, wants: false });
    await pass(SPEND_REFRESH_MS * 3);
    expect(port.asks).toEqual([]);

    await show({ port, wants: true, span: "1h" });
    expect(port.asks).toEqual([spendWindow("1h", Date.now())]);
    expect(seen).toBeUndefined();
    // one read at a time, however long it takes
    await pass(SPEND_REFRESH_MS * 3);
    expect(port.asks).toHaveLength(1);
    await port.answer();
    expect(seen?.span).toBe("1h");
    await pass(SPEND_REFRESH_MS - 1);
    expect(port.asks).toHaveLength(1);
    await pass(1);
    expect(port.asks).toEqual([port.asks[0], spendWindow("1h", Date.now())]);
    await port.answer();

    await show({ port, wants: false });
    expect(seen).toBeUndefined();
    await pass(SPEND_REFRESH_MS * 3);
    expect(port.asks).toHaveLength(2);
  });

  it("says fieldd's answer in the view's words: the row that holds a session, its agent, dollars, and no $0", async () => {
    const port = fakePort();
    await mount({ port, wants: true });
    await port.answer();
    const colourFor = projectColourFor(PALETTE);
    const [held, part, none] = ANSWER.sessions;
    expect(seen).toMatchObject({
      span: "10m",
      since: ANSWER.sinceMs,
      until: ANSWER.untilMs,
      stepMs: ANSWER.stepMs,
      truncated: false,
    });
    expect(seen?.sessions).toMatchObject([
      {
        key: held?.key,
        id: "row-1",
        title: "Retry the billing webhook",
        provider: "Claude Code",
        project: { name: "billing-api", seq: 4 },
        colour: colourFor(4),
        usd: (held?.window.costMicroUsd ?? 0) / 1e6,
        coverage: "complete",
      },
      { key: part?.key, id: undefined, coverage: "partial", usd: expect.any(Number) },
      { key: none?.key, usd: undefined, coverage: "unavailable", steps: [] },
    ]);
    for (const [at, line] of (seen?.sessions ?? []).entries()) {
      const spent = line.steps.reduce((all, step) => all + step.usd, 0);
      expect(spent).toBeCloseTo((ANSWER.sessions[at]?.window.costMicroUsd ?? 0) / 1e6, 9);
    }
  });

  it("keeps the last answer, saying its own window, until the next one comes, and when a read fails", async () => {
    const port = fakePort();
    await mount({ port, wants: true, span: "1h" });
    await port.answer();
    await show({ port, wants: true, span: "7d" });
    expect(port.asks.at(-1)).toEqual(spendWindow("7d", Date.now()));
    expect(seen?.span).toBe("1h");
    await port.answer({ kind: "UNAVAILABLE" });
    expect(seen?.span).toBe("1h");
    await pass(SPEND_REFRESH_MS);
    await port.answer();
    expect(seen?.span).toBe("7d");
  });

  it("lends nothing where the desktop keeps no record, and asks it no more", async () => {
    const port = fakePort();
    await mount({ port, wants: true });
    await port.answer({ kind: "NOT_FOUND", details: { state: "no-record" } });
    await pass(SPEND_REFRESH_MS * 3);
    expect(seen).toBeUndefined();
    expect(port.asks).toHaveLength(1);
  });

  it("holds this desktop's sessions, so another chosen desktop has none here", async () => {
    const port = fakePort();
    await mount({ port, wants: true, desk: HERE });
    await port.answer();
    expect(seen?.sessions).toHaveLength(3);
    await show({ port, wants: true, desk: "01JPEER" });
    expect(seen?.sessions).toEqual([]);
    expect(port.asks).toHaveLength(1);
  });
});
