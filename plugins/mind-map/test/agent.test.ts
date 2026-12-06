// A plugin's agent half, witnessed: the map's tools run over a map with no desk.
import { highlightOf } from "@vibefield/plugin-sdk/desk";
import {
  agentToolHarness,
  productPalette,
  runKindConformance,
} from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import states from "../playground/states";
import { MAP_TOOL, mapAgent } from "../src/agent";
import { MAP_IDEAS_MAX } from "../src/ids";
import { manifest } from "../src/manifest";
import { decodeMap, encodeMap, fromOutline, ideaOf, order, seeder } from "../src/model";
import { mindMap } from "../src/object";
import { outlineOf } from "../src/outline";

const row = manifest.contributes?.objects?.[0];
if (row === undefined) throw new Error("no object row");
const maps = (states as Record<string, Record<string, Record<string, unknown>>>)[row.type];
const cell = (src: string): string => encodeMap(fromOutline(src, 1));
const make = (src = "plan\n  first\n    read\n    ask\n  second") =>
  agentToolHarness(mapAgent(seeder(9)), row, { map: cell(src), seed: 1 });
const outline = (m: ReturnType<typeof make>): string =>
  outlineOf(decodeMap(String(m.props()["map"]), 1));

describe("the mind map's agent half", () => {
  it("passes conformance over every playground state", async () => {
    const report = await runKindConformance({
      binding: mindMap,
      row,
      states: maps,
      palette: productPalette,
    });
    expect(report.verdicts.filter((v) => v.status === "refused")).toEqual([]);
    expect(report.verdicts.filter((v) => v.detail.includes("agent half"))).toHaveLength(
      Object.keys(maps ?? {}).length,
    );
  });

  it("reads a map as its outline and its ideas by id", () => {
    const m = make();
    const read = m.read(MAP_TOOL.read) as {
      outline: string;
      centre: number;
      ideas: { id: number; text: string; under?: number; depth: number }[];
    };
    expect(read.outline).toBe("- plan\n  - first\n    - read\n    - ask\n  - second");
    expect(read.centre).toBe(1);
    expect(read.ideas.map((i) => [i.id, i.text, i.under, i.depth])).toEqual([
      [1, "plan", undefined, 0],
      [2, "first", 1, 1],
      [3, "read", 2, 2],
      [4, "ask", 2, 2],
      [5, "second", 1, 1],
    ]);
  });

  it("a blank map reads as one wordless centre, and takes ideas", () => {
    const m = agentToolHarness(mapAgent(seeder(9)), row, {});
    expect((m.read(MAP_TOOL.read) as { ideas: unknown[] }).ideas).toHaveLength(1);
    m.act(MAP_TOOL.edit, { id: 1, text: "trip" });
    m.act(MAP_TOOL.add, { outline: "- pack\n- book\n  - flights" });
    expect(outline(m)).toBe("- trip\n  - pack\n  - book\n    - flights");
  });

  it("adds ideas from an outline under an idea, one change the person can undo", () => {
    const m = make();
    const { value, changed, inverse } = m.act(MAP_TOOL.add, {
      under: 5,
      outline: "build\n\ttest\n**ship**",
    });
    expect(value).toEqual({ added: 3, ids: [6, 8] });
    expect(changed).toBe("Added 3 ideas under “second”");
    expect(outline(m)).toBe(
      "- plan\n  - first\n    - read\n    - ask\n  - second\n    - build\n      - test\n    - **ship**",
    );
    expect(inverse && m.undo(inverse)).toBe(true);
    expect(outline(m)).toBe("- plan\n  - first\n    - read\n    - ask\n  - second");
  });

  it("changes an idea's words, marks ideas, moves them and takes them away", () => {
    const m = make();
    expect(m.act(MAP_TOOL.edit, { id: 3, text: " read  widely " }).changed).toBe(
      "Changed “read” to “read widely”",
    );
    expect(m.act(MAP_TOOL.mark, { ids: [3, 4], ring: true, highlight: true }).changed).toBe(
      "Marked 2 ideas: ringed, highlighted",
    );
    const marked = decodeMap(String(m.props()["map"]), 1);
    expect([ideaOf(marked, 3).ring, highlightOf(ideaOf(marked, 4).ink.marks[0] ?? 0)]).toEqual([
      true,
      1,
    ]);
    m.act(MAP_TOOL.mark, { ids: [3], ring: false, highlight: false });
    expect(m.act(MAP_TOOL.move, { ids: [4], under: 5 }).changed).toBe("Moved “ask” under “second”");
    m.act(MAP_TOOL.move, { ids: [5], under: 1, before: 2 });
    expect(outline(m)).toBe("- plan\n  - second\n    - **ask**\n  - first\n    - read widely");
    expect(m.act(MAP_TOOL.remove, { ids: [5] })).toMatchObject({
      value: { removed: 2 },
      changed: "Took away “second” and the 1 under it",
    });
    expect(outline(m)).toBe("- plan\n  - first\n    - read widely");
  });

  it("says no in words an agent can act on, and writes nothing", () => {
    const m = make();
    const before = m.props()["map"];
    const no = (tool: string, input: Record<string, unknown>): string => {
      try {
        m.act(tool, input);
      } catch (error) {
        return (error as Error).message;
      }
      return "";
    };
    expect(no(MAP_TOOL.add, { under: 99, outline: "x" })).toContain("no idea 99");
    expect(no(MAP_TOOL.add, { outline: "  \n" })).toContain("outline");
    expect(no(MAP_TOOL.edit, { id: 2, text: "  " })).toContain(MAP_TOOL.remove);
    expect(no(MAP_TOOL.mark, { ids: [2] })).toContain("ring");
    expect(no(MAP_TOOL.move, { ids: [2], under: 3 })).toContain("never goes under itself");
    expect(no(MAP_TOOL.move, { ids: [5], under: 2, before: 5 })).toContain("does not stand under");
    expect(no(MAP_TOOL.remove, { ids: [1] })).toContain("centre stays");
    expect(m.props()["map"]).toBe(before);
  });

  it("never passes the most a map holds", () => {
    const m = make("c");
    const many = Array.from({ length: MAP_IDEAS_MAX + 20 }, (_, i) => `idea ${i}`).join("\n");
    const { value } = m.act(MAP_TOOL.add, { outline: many });
    expect(value).toMatchObject({ added: MAP_IDEAS_MAX - 1 });
    expect(order(decodeMap(String(m.props()["map"]), 1))).toHaveLength(MAP_IDEAS_MAX);
    expect(() => m.act(MAP_TOOL.add, { outline: "one more" })).toThrow("full");
  });
});
