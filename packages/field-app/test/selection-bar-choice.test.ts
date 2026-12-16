// @vitest-environment node
/**
 * 2026-12-16 (OM-D6) — A CHOICE ON THE BAR (field/desk/bar/bar-choice.ts; DESIGN.md §8 "An act that is a choice"; ICE I62, I67), and
 * THE KEYS A KIND PRINTS (bar-keys.ts). The rule: an act's first group, up to four choices that can be drawn, stands on the bar in a
 * track; a longer group, or names alone, is a button that opens all of them. A choice is drawn by its swatch or its own drawing,
 * never by an id the host knows.
 */
import type { ActChoice } from "@vibecook/ice";
import { describe, expect, it } from "vitest";
import {
  askingLabel,
  choiceOnBar,
  choicesShown,
  TRACK_MOST,
} from "../src/field/desk/bar/bar-choice";
import { spellKey } from "../src/field/desk/bar/bar-keys";

const dots = (n: number): ActChoice[] =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i}`, label: `C${i}`, swatch: `#00000${i}` }));

describe("the track's rule", () => {
  it("two, three or four that can be drawn stand on the bar; one, or five, do not", () => {
    const tracks = [1, 2, 3, 4, 5].map(
      (n) => choiceOnBar({ label: "Ink", choices: dots(n) }).track?.length ?? null,
    );
    expect(tracks).toEqual([null, 2, 3, 4, null]);
    expect(TRACK_MOST).toBe(4);
  });

  it("it reads the FIRST group alone: the others are left for More, in the kind's order", () => {
    const choices = [
      ...dots(3).map((c) => ({ ...c, group: "a" })),
      { id: "turn", label: "Turn", group: "b" },
      { id: "custom", label: "Custom size", group: "c" },
    ];
    const { track, rest } = choiceOnBar({ label: "Device", choices });
    expect(track?.map((c) => c.id)).toEqual(["c0", "c1", "c2"]);
    expect(rest.map((c) => c.id)).toEqual(["turn", "custom"]);
  });

  it("a choice that is a name alone, or one that asks for values, keeps the act a button, with nothing left over", () => {
    const named = [...dots(2), { id: "n", label: "Named" }].map(({ swatch: _, ...c }) => c);
    expect(choiceOnBar({ label: "Profile", choices: named })).toMatchObject({
      track: null,
      rest: [],
    });
    const asks: ActChoice[] = [
      ...dots(2),
      {
        id: "own",
        label: "Own",
        swatch: "#111111",
        fields: [{ id: "w", label: "Width", kind: "number", value: 1, min: 1, max: 2, step: 1 }],
      },
    ];
    expect(choiceOnBar({ label: "Ink", choices: asks }).track).toBeNull();
  });

  it("says the one it is on, wherever it stands; none while the selected objects differ", () => {
    const choices: ActChoice[] = [
      ...dots(2).map((c) => ({ ...c, group: "a" })),
      { id: "own", label: "Own", group: "b", current: true },
    ];
    expect(choiceOnBar({ label: "Device", choices }).current?.id).toBe("own");
    expect(choiceOnBar({ label: "Ink", choices: dots(3) }).current).toBeUndefined();
  });
});

describe("what a choice shows of itself", () => {
  it("its paint in the shape its act's drawing asks for: a highlighter's stripes, a vinyl's sheets, every other's dots", () => {
    const shapes = (["pen", "highlighter", "vinyl", "constructor", { path: "M0 0" }] as const).map(
      (glyph) => choicesShown({ label: "A", glyph, choices: dots(2) })[0]?.face,
    );
    expect(shapes.map((f) => (f?.by === "paint" ? f.shape : null))).toEqual([
      "dot",
      "stripe",
      "sheet",
      "dot",
      "dot",
    ]);
  });

  it("its own drawing where it has no paint; among painted ones, one with neither is the shape, hollow", () => {
    expect(
      choicesShown({ label: "Device", choices: [{ id: "p", label: "Phone", glyph: "phone" }] })[0]
        ?.face,
    ).toEqual({ by: "glyph", glyph: "phone" });
    const marks = choicesShown({
      label: "Highlight",
      glyph: "highlighter",
      choices: [...dots(2), { id: "none", label: "None" }],
    });
    expect(marks.at(-1)?.face).toEqual({ by: "paint", shape: "stripe", paint: undefined });
    expect(choicesShown({ label: "P", choices: [{ id: "a", label: "A" }] })[0]?.face).toBe(
      undefined,
    );
  });

  it("one that asks for something first ends in an ellipsis, once", () => {
    const fields = [{ id: "name", label: "Name", kind: "text" as const, value: "", maxLength: 40 }];
    expect(askingLabel({ id: "a", label: "Custom size", fields })).toBe("Custom size…");
    expect(askingLabel({ id: "a", label: "New browser profile…", fields })).toBe(
      "New browser profile…",
    );
    expect(askingLabel({ id: "a", label: "Laptop" })).toBe("Laptop");
  });
});

describe("a kind's printed key, as this platform spells it", () => {
  it("the Mac's glyphs stand on the Mac", () => {
    for (const key of ["⇧⌘X", "⌘⌫", "1", "Esc"]) expect(spellKey(key, "mac")).toBe(key);
  });

  it("elsewhere the modifiers are words, in the one order, and the Mac's own keys are named", () => {
    expect(["⌘U", "⇧⌘X", "⌥⌘K", "⌘⌫", "⌫", "⌘[", "⌃⌘F"].map((k) => spellKey(k, "other"))).toEqual([
      "Ctrl+U",
      "Ctrl+Shift+X",
      "Ctrl+Alt+K",
      "Ctrl+Backspace",
      "Backspace",
      "Ctrl+[",
      "Ctrl+F",
    ]);
  });

  it("anything else is printed as it came", () => {
    for (const key of ["1", "E", "Esc", "←", "T then T", "", "⌘"])
      expect(spellKey(key, "other"), key).toBe(key);
  });
});
