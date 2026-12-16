// THE WHITEBOARD, for an agent: its strokes are its children, which an agent's API does not reach yet, so it has no tool
// and says so honestly when opened. Its picture face is how an agent sees it.
import { agentToolHarness } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { whiteboardAgent } from "../../src/whiteboard/agent";
import { whiteboardRow } from "../../src/whiteboard/row";

describe("the whiteboard's agent half", () => {
  it("says its drawing cannot be read as text, and where to look instead", () => {
    expect(agentToolHarness(whiteboardAgent, whiteboardRow, {}).summary()).toEqual({
      note: "A whiteboard's drawing cannot be read as text. Ask the user for its picture.",
    });
  });

  it("has no tool to draw with, and a person is told so", () => {
    expect(whiteboardRow.agent?.tools).toEqual([]);
    expect(whiteboardAgent.read).toBeUndefined();
    expect(whiteboardAgent.act).toBeUndefined();
    expect(whiteboardRow.agent?.says).toContain("They can't draw on it yet.");
    expect(whiteboardRow.agent?.faces.map((face) => face.type)).toEqual(["ref", "image"]);
  });
});
