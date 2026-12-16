// THE MINI MAT, for an agent: its name, which is its only text, and one tool to change it. What lies inside stays the user's.
import type { ObjectContribution } from "@vibefield/contracts";
import { agentToolHarness } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { miniMatAgent } from "../../src/mini-mat/agent";
import { MINI_MAT_NAME_MAX } from "../../src/mini-mat/law";
import { miniMatRow } from "../../src/mini-mat/row";

/** The row as the harness drives it: the pack's declares none of the mat's props, for the engine keeps them, so the test
 * names the one this half reads and writes. */
const row: ObjectContribution = {
  ...miniMatRow,
  props: { name: { kind: "string", default: "" } },
};

describe("the mini mat's agent half", () => {
  it("says its name and nothing of what lies inside", () => {
    expect(agentToolHarness(miniMatAgent, row, { name: "Ideas" }).summary()).toEqual({
      name: "Ideas",
    });
    expect(miniMatAgent.read).toBeUndefined();
    expect(miniMatAgent.faces).toBeUndefined();
  });

  it("is renamed by its one tool, the title an agent gives kept in its name, and the person's undo takes it back", () => {
    expect(miniMatRow.agent?.tools.map((tool) => tool.name)).toEqual(["rename"]);
    expect(miniMatRow.agent?.titleProp).toBe("name");
    const mat = agentToolHarness(miniMatAgent, row, { name: "Ideas" });
    const { value, changed, inverse } = mat.act("rename", { name: "Launch" });
    expect(value).toEqual({ name: "Launch" });
    expect(changed).toBe('Renamed the mat "Launch"');
    expect(mat.summary()).toEqual({ name: "Launch" });
    expect(inverse && mat.undo(inverse)).toBe(true);
    expect(mat.summary()).toEqual({ name: "Ideas" });
  });

  it("takes a name no longer than a mat holds", () => {
    const input = miniMatRow.agent?.tools[0]?.input as {
      properties: { name: { maxLength: number } };
    };
    expect(input.properties.name.maxLength).toBe(MINI_MAT_NAME_MAX);
  });
});
