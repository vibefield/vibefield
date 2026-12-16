// THE NOTE, for an agent: its two tools and the three every written kind shares, over the props the engine keeps for it.
// The window's own suite drives them through its applier on a real document; this holds the half itself.
import type { ObjectContribution } from "@vibefield/contracts";
import { decodeMarks, highlightOf, inkCells, inkOf, mark, PENS } from "@vibefield/plugin-sdk/desk";
import { agentToolHarness } from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { noteAgent } from "../../src/note/agent";
import { noteRow } from "../../src/note/row";

/** The row as the harness drives it: the pack's declares none of the note's props, for the engine keeps them (its `ink`
 * cell, its pen, and the hand a glyph with no seed of its own takes), so the test names the ones this half reads and
 * writes, as the engine declares them. */
const row: ObjectContribution = {
  ...noteRow,
  props: {
    text: { kind: "string", default: "" },
    seeds: { kind: "string", default: "" },
    marks: { kind: "string", default: "" },
    pen: { kind: "enum", options: [...PENS], default: "fountain" },
    seed: { kind: "number", default: 0 },
  },
};

describe("the note's agent half", () => {
  it("answers its own two tools and the three every written kind shares", () => {
    expect(noteRow.agent?.tools.map((tool) => tool.name)).toEqual([
      "read_text",
      "write_text",
      "read_writing",
      "edit_text",
      "mark_text",
    ]);
    expect(Object.keys(noteAgent.read ?? {}).sort()).toEqual(["read_text", "read_writing"]);
    expect(Object.keys(noteAgent.act ?? {}).sort()).toEqual([
      "edit_text",
      "mark_text",
      "write_text",
    ]);
  });

  it("shows what it says when opened, and past two thousand characters says how many more there are", () => {
    expect(agentToolHarness(noteAgent, row, { text: "buy milk" }).summary()).toEqual({
      text: "buy milk",
    });
    const long = "x".repeat(2_500);
    expect(agentToolHarness(noteAgent, row, { text: long }).summary()).toEqual({
      text: "x".repeat(2_000),
      truncated: true,
      chars: 2_500,
    });
    const note = agentToolHarness(noteAgent, row, { text: long });
    expect(note.read("read_text")).toEqual({ text: long });
    expect(note.face("words")).toBe(long);
  });

  it("rewrites itself unmarked, each glyph in the note's own hand, and the person's undo takes it back", () => {
    const ink = mark(inkOf({ text: "old words" }, 0), 0, 3, { highlight: "yellow" });
    const cells = inkCells(ink);
    const note = agentToolHarness(noteAgent, row, {
      text: "old words",
      seeds: "kept",
      marks: cells.marks,
    });
    const { value, changed, inverse } = note.act("write_text", { text: "new words" });
    expect(value).toEqual({ chars: 9 });
    expect(changed).toBe("Rewrote the note");
    expect(note.props()).toMatchObject({ text: "new words", seeds: "", marks: "" });
    expect(inverse && note.undo(inverse)).toBe(true);
    expect(note.props()).toMatchObject({ text: "old words", seeds: "kept", marks: cells.marks });
  });

  it("marks its words by quote, and changes them keeping the marks on the rest", () => {
    const note = agentToolHarness(noteAgent, row, { text: "ship it\nnot yet" });
    note.act("mark_text", { quote: "not yet", highlight: "pink" });
    const { changed } = note.act("edit_text", { quote: "ship it", with: "ship it today" });
    expect(changed).toBe('Changed "ship it" to "ship it today"');
    const p = note.props();
    expect(p["text"]).toBe("ship it today\nnot yet");
    const marks = decodeMarks(String(p["marks"]), String(p["text"])).map(highlightOf);
    expect(marks.slice(14).every((h) => h !== 0)).toBe(true);
    expect(marks.slice(0, 14).every((h) => h === 0)).toBe(true);
  });
});
