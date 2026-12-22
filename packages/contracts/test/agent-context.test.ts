// `agent.context` (2026-12-22): what stands in a running agent's context window.
// What the shapes promise beyond each fixture parsing: the parts add up, a missing
// figure is never a 0, and no file's path reaches another screen.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AgentContextParams,
  type AgentContextPart,
  AgentContextResult,
  METHODS,
} from "../src/index";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const answer = (name: string): AgentContextResult =>
  AgentContextResult.parse(JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")));
const sum = (parts: readonly { tokens?: number | undefined }[]): number =>
  parts.reduce((all, part) => all + (part.tokens ?? 0), 0);
const part = (from: AgentContextResult, id: string): AgentContextPart | undefined =>
  from.parts?.find((one) => one.id === id);

describe("agent.context", () => {
  it("is the board's scope, asked where the agent runs, a read and no stream", () => {
    expect(METHODS.find((row) => row.method === "agent.context")).toEqual({
      surface: "product",
      method: "agent.context",
      scope: "agent.observe",
      idempotent: true,
      locality: "federate",
    });
    expect(AgentContextParams.safeParse({}).success).toBe(false);
  });

  it("the parts add up to what the model counted, and a part's rows to the part", () => {
    const whole = answer("agent-context.valid");
    expect(sum(whole.parts ?? [])).toBe(whole.usedTokens);
    for (const one of whole.parts ?? []) {
      expect(sum(one.rows), one.id).toBe(one.tokens);
      for (const row of one.rows)
        if (row.holds !== undefined && row.holds.length === row.count)
          expect(sum(row.holds), row.name).toBe(row.tokens);
    }
    expect(whole.parts?.map((one) => one.id)).toEqual([
      "system",
      "mcp",
      "skills",
      "instructions",
      "conversation",
    ]);
  });

  it("one figure for a whole part stands on the part, and its rows say none, never 0", () => {
    const one = answer("agent-context.one-figure");
    expect(sum(one.parts ?? [])).toBe(one.usedTokens);
    const skills = part(one, "skills");
    expect(skills?.tokens).toBeGreaterThan(0);
    for (const row of skills?.rows ?? []) expect("tokens" in row).toBe(false);
    // a part with nothing in it is listed with no row and no figure
    expect(part(one, "instructions")).toEqual({
      id: "instructions",
      name: "Instructions",
      rows: [],
    });
  });

  it("a part that is counted but not named says how many, and is not the part that holds nothing", () => {
    const counted = answer("agent-context.counted");
    expect(sum(counted.parts ?? [])).toBe(counted.usedTokens);
    expect(part(counted, "skills")).toEqual({
      id: "skills",
      name: "Skills",
      tokens: 1068,
      count: 3,
      rows: [],
    });
    expect(part(counted, "instructions")).toEqual({
      id: "instructions",
      name: "Instructions",
      rows: [],
    });
  });

  it("another screen's answer is this desktop's without the files' paths", () => {
    const here = answer("agent-context.valid");
    const there = answer("agent-context.remote");
    expect(part(here, "instructions")?.rows.every((row) => row.path !== undefined)).toBe(true);
    const skills = part(here, "skills")?.rows.flatMap((row) => row.holds ?? []) ?? [];
    expect(skills.filter((one) => one.path !== undefined)).toHaveLength(1);
    expect(JSON.stringify(there)).not.toContain("/");
    const unplaced = (key: string, value: unknown) => (key === "path" ? undefined : value);
    expect(there).toEqual(JSON.parse(JSON.stringify(here, unplaced)));
  });

  it("the total alone says why, and a window of no size is refused", () => {
    const total = answer("agent-context.total");
    expect(total.parts).toBeUndefined();
    expect(total.reason).toBe("unsupported");
    expect(AgentContextResult.safeParse({ usedTokens: 0, windowTokens: 0 }).success).toBe(false);
  });
});
