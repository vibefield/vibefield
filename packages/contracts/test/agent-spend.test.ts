// `agent.spend` (2026-12-22): what sessions used and what it costs at API list
// prices, over any window. What the shapes promise beyond each fixture parsing:
// the parts add up to their whole, a missing price is never $0, and a window
// holds a bounded number of steps.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AGENT_SPEND,
  type AgentSpendAmount,
  type AgentSpendFigure,
  AgentSpendMember,
  AgentSpendOpen,
  AgentSpendParams,
  AgentSpendResult,
  IndexSpendResponse,
  METHODS,
} from "../src/index";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

/** Amounts laid together, as the parts of one figure. */
function summed(parts: readonly AgentSpendAmount[]): AgentSpendAmount {
  const priced = parts.filter((part) => part.costMicroUsd !== undefined);
  return {
    tokens: parts.reduce((sum, part) => sum + part.tokens, 0),
    ...(priced.length > 0
      ? { costMicroUsd: priced.reduce((sum, part) => sum + (part.costMicroUsd ?? 0), 0) }
      : {}),
  };
}
const whole = (figure: AgentSpendFigure): AgentSpendAmount => ({
  tokens: figure.tokens,
  ...(figure.costMicroUsd !== undefined ? { costMicroUsd: figure.costMicroUsd } : {}),
});

describe("agent.spend — the ask", () => {
  it("is the board's scope, asked where the session lives, a read and no stream", () => {
    expect(METHODS.find((row) => row.method === "agent.spend")).toEqual({
      surface: "product",
      method: "agent.spend",
      scope: "agent.observe",
      idempotent: true,
      locality: "federate",
    });
  });

  it("takes a pane's whole life without steps, and any window's steps up to the bound", () => {
    expect(AgentSpendParams.safeParse({ runtimeRunId: "pty-7", sinceMs: 0 }).success).toBe(true);
    const until = 1_797_932_700_000;
    const steps = (count: number, stepMs = 60_000) =>
      AgentSpendParams.safeParse({ sinceMs: until - count * stepMs, untilMs: until, stepMs });
    expect(steps(AGENT_SPEND.MAX_STEPS).success).toBe(true);
    expect(steps(AGENT_SPEND.MAX_STEPS + 1).success).toBe(false);
    expect(steps(10, AGENT_SPEND.MIN_STEP_MS).success).toBe(true);
    expect(steps(10, AGENT_SPEND.MIN_STEP_MS - 1).success).toBe(false);
    // a named pane's whole life is asked for from 0 at any step: the door begins it at the pane's first moment
    const life = { runtimeRunId: "pty-7", sinceMs: 0, untilMs: until, stepMs: 60_000 };
    expect(AgentSpendParams.safeParse(life).success).toBe(true);
    expect(AgentSpendParams.safeParse({ ...life, runtimeRunId: undefined }).success).toBe(false);
  });

  it("refuses a window that holds no time, and a run with no name", () => {
    const at = 1_797_932_700_000;
    for (const bad of [
      { sinceMs: at, untilMs: at },
      { sinceMs: at, untilMs: at - 1 },
      { sinceMs: -1, untilMs: at },
      { untilMs: at },
      { sinceMs: 0, runtimeRunId: "" },
    ])
      expect(AgentSpendParams.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("agent.spend — the answer", () => {
  it("one pane: its steps, models, conversations and subagents each add up to its window, its kinds to every figure", () => {
    const [pane] = AgentSpendResult.parse(fixture("agent-spend.pane.json")).sessions;
    if (pane === undefined) throw new Error("the fixture holds no session");
    expect(pane.runtimeRunId).toBe("pty-7");
    for (const parts of [pane.steps, pane.models, pane.members])
      expect(summed(parts ?? [])).toEqual(whole(pane.window));
    for (const figure of [pane.total, pane.window, ...(pane.models ?? []), ...(pane.members ?? [])])
      expect(summed(Object.values(figure.byKind ?? {}) as AgentSpendAmount[])).toEqual(
        whole(figure),
      );
    // a web search is money that belongs to no token
    expect(pane.window.byKind?.other).toEqual({ tokens: 0, costMicroUsd: 10_000 });
    // each member's own steps add up to it, and together they are the pane's
    const members = pane.members ?? [];
    for (const member of members) expect(summed(member.steps ?? [])).toEqual(whole(member));
    for (const step of pane.steps ?? [])
      expect(
        summed(members.flatMap((m) => (m.steps ?? []).filter((own) => own.at === step.at))),
      ).toEqual(summed([step]));
    // the agent itself in both of the pane's conversations, and the subagent that worked in the first
    expect(pane.members?.map((member) => [member.id, member.root, member.kind])).toEqual([
      ["ses_a", true, undefined],
      ["ses_a_1", false, "Explore"],
    ]);
  });

  it("a named pane says when it was open: stretches that never overlap, each step in one, the last to now", () => {
    const answer = AgentSpendResult.parse(fixture("agent-spend.pane.json"));
    const [pane] = answer.sessions;
    const open = pane?.open ?? [];
    expect(open.length).toBeGreaterThan(1);
    open.slice(1).forEach((one, i) => {
      expect(one.fromMs).toBeGreaterThanOrEqual(open[i]?.toMs ?? Number.NaN);
    });
    expect(open.at(-1)?.toMs).toBe(answer.untilMs);
    for (const { at } of pane?.steps ?? [])
      expect(open.some((one) => one.fromMs <= at && at < one.toMs)).toBe(true);
    // a clock kept without its moments was open for part of its stretch, and never for more than all of it
    expect(open[0]?.openMs).toBeLessThan((open[0]?.toMs ?? 0) - (open[0]?.fromMs ?? 0));
    expect(AgentSpendOpen.safeParse({ fromMs: 0, toMs: 60_000, openMs: 60_001 }).success).toBe(
      false,
    );
  });

  it("a window: the steps add up, a part with no price is `partial`, and no price at all says no cost", () => {
    const board = AgentSpendResult.parse(fixture("agent-spend.valid.json"));
    for (const session of board.sessions)
      expect(summed(session.steps ?? []), session.key).toEqual(whole(session.window));
    const [held, part, none] = board.sessions;
    expect([held?.window.coverage, part?.window.coverage, none?.window.coverage]).toEqual([
      "complete",
      "partial",
      "partial",
    ]);
    // the whole life of the pane is more than the window's
    expect(held?.total.costMicroUsd).toBeGreaterThan(held?.window.costMicroUsd ?? 0);
    expect(none?.window).not.toHaveProperty("costMicroUsd");
    expect(none?.window.tokens).toBeGreaterThan(0);
  });

  it("a member is one agent, or the rest of the subagents and how many", () => {
    const [pane] = AgentSpendResult.parse(fixture("agent-spend.pane.json")).sessions;
    const { id: _id, kind: _kind, ...rest } = pane?.members?.[1] ?? {};
    const says = (member: object) => AgentSpendMember.safeParse(member).success;
    expect(says({ ...rest, others: 3_403 })).toBe(true);
    expect(says(rest), "neither").toBe(false);
    expect(says({ ...rest, id: "ses_a_1", others: 3_403 }), "both").toBe(false);
    expect(says({ ...rest, others: 0 }), "none of them").toBe(false);
  });

  it("a cost of null is refused: no price is an absent one", () => {
    const board = fixture("agent-spend.valid.json") as { sessions: { window: object }[] };
    const [first] = board.sessions;
    const bad = {
      ...board,
      sessions: [{ ...first, window: { ...first?.window, costMicroUsd: null } }],
    };
    expect(AgentSpendResult.safeParse(bad).success).toBe(false);
  });
});

describe("rosetta's /api/spend, as fieldd reads it", () => {
  it("reads rosetta's own golden, a price left out or null, and a field a newer rosetta added", () => {
    const body = fixture("index-spend-response.valid.json") as {
      sessions: Record<string, unknown>[];
    };
    const read = IndexSpendResponse.parse(body);
    // the root, one subagent said apart, and the three that share the last member
    expect(read.sessions[0]?.members?.map(({ id, others }) => id ?? others)).toEqual([
      "s1",
      "s1-explore",
      3,
    ]);
    const [first] = body.sessions;
    const later = {
      ...body,
      sessions: [
        {
          ...first,
          window: { ...(first?.window as object), cost_micro_usd: null },
          models: undefined,
          members: null,
          a_field_from_a_newer_rosetta: true,
        },
      ],
    };
    const again = IndexSpendResponse.safeParse(later);
    expect(again.success).toBe(true);
    expect(again.success && again.data.sessions[0]).toHaveProperty(
      "a_field_from_a_newer_rosetta",
      true,
    );
  });
});
