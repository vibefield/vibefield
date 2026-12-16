// The comment pad's ROW in miniature (DK-8): its placement keys are the SDK's own; its writing is ONE cell; it hangs on no
// hook; its pens are the kit's and its accents DESIGN.md §2.6's. What every row of the pack shares (its binding, its words,
// its files) is the pack's manifest test.
import { CONTAINABLE, DESK_OBJECT, PENS } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import { COMMENT_PAD_TYPE, PAD_ACCENTS, PAD_PENS, PAD_SIZE } from "../../src/comment-pad/ids";
import { commentPadRow as row } from "../../src/comment-pad/row";
import { COMMENT_PAD_PALETTE } from "../../src/comment-pad/theme";

describe("the comment pad's row", () => {
  it("places by the SDK's keys — on the desk and into a mini mat — never by a list that names it", () => {
    expect(row.type).toBe(COMMENT_PAD_TYPE);
    expect(row.provides).toEqual([COMMENT_PAD_TYPE, DESK_OBJECT, CONTAINABLE]);
  });

  it("keeps its writing in ONE cell, `ink` — the text, its seeds and its marks, written in one transaction, never split", () => {
    expect(row.groups).toEqual({ ink: ["text", "seeds", "marks"] });
    expect(Object.keys(row.props).sort()).toEqual([
      "accent",
      "marks",
      "pen",
      "seed",
      "seeds",
      "text",
    ]);
    // a pad stored before the marks reads unmarked: the field is additive, its default the unmarked cell, the type's schema as it was
    expect(row.props.marks).toEqual({ kind: "string", default: "", maxLength: 200000 });
    expect(row.schemaVersion).toBe(1);
  });

  it("hangs on no hook: the selection bar's Comment is its door (the first launch's lineup)", () => {
    expect(row.tray).toBeUndefined();
    expect(row.size).toEqual(PAD_SIZE);
  });

  it("CF: its card is printed on ivory, the book's stock nearest its own paper, and deals Live and its words", () => {
    // DESIGN.md §5 "The stock book": ivory is #f3ebdc, the notebooks' paper, the pad's own (theme.ts)
    expect(row.card).toEqual({ stock: "ivory" });
    expect(COMMENT_PAD_PALETTE.paper.css).toBe("#f3ebdc");
    expect(row.agent?.faces.map((face) => face.type)).toEqual(["ref", "text"]);
  });

  it("writes with the kit's pens by name (the inks are the host's) and wears one of DESIGN.md §2.6's accents", () => {
    expect([...PAD_PENS]).toEqual([...PENS]);
    const pen = row.props.pen;
    expect(pen?.kind === "enum" ? pen.options : undefined).toEqual([...PENS]);
    const accent = row.props.accent;
    expect(accent?.kind === "enum" ? accent.options : undefined).toEqual([...PAD_ACCENTS]);
    expect(PAD_ACCENTS).toHaveLength(8);
  });
});
