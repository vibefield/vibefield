// THE IMAGE, for an agent: its size, never the picture's bytes (EL2: the picture face is a file). An agent can be handed
// one and never makes one, for an image is made from a person's picture.
import { agentToolHarness } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { imageAgent } from "../../src/image/agent";
import { imageRow } from "../../src/image/row";

describe("the image's agent half", () => {
  it("says its size, and nothing of its pixels", () => {
    const image = agentToolHarness(imageAgent, imageRow, {
      width: 1200,
      height: 800,
      src: "blob:not-for-an-agent",
    });
    expect(image.summary()).toEqual({ width: 1200, height: 800 });
  });

  it("has no tool, and an agent cannot lay one: its picture face is the way to see it", () => {
    expect(imageRow.agent?.tools).toEqual([]);
    expect(imageRow.agent?.placeable).toBe(false);
    expect(imageAgent.read).toBeUndefined();
    expect(imageAgent.act).toBeUndefined();
    expect(imageRow.agent?.faces.map((face) => face.type)).toEqual(["ref", "image"]);
  });
});
