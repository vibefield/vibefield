// @vitest-environment node
/**
 * IK, redrawn 2026-12-16 (OM-D6, OM-D7) — WHAT THE WORDS BAR SAYS (field/desk/bar/bar-words.ts; DESIGN.md §8 "The words bar" — Order,
 * The highlighters; ICE I60 on I61/I62's act shape). While a sheet is written and words on it are selected, the anchor's `words.menu`
 * holds the object's WORDS acts as slots; the bar prints them as the kind declares them, read off their own data, never their ids, by
 * the objects' bar's own rules: a choice act is a track of up to four (the Pen's dots), or a button that opens the small menu (the
 * Highlight's five stripes and None); a switch is lit while its kind says so; a plain act its glyph or its label; a rule between the
 * choices and the rest, and the desk's More past a rule.
 */
import type { MenuSlot } from "@vibecook/ice/desk";
import { describe, expect, it } from "vitest";
import { type WordsCell, wordsCells, wordsKey } from "../src/field/desk/bar/bar-words";

const PENS = ["felt", "ball", "fountain", "red"] as const;
const HIGHLIGHTERS = ["yellow", "green", "pink", "blue", "orange"] as const;
const titled = (name: string): string => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
/** A kind's own colour for a role, one CSS string each. */
const colourOf = (role: string): string => `rgb(${role.length} ${role.charCodeAt(4)} 9)`;

/** ICE's ink acts as the anchor carries them, the kind's colours folded in, each as it stands for the words now. */
function inkMenu(
  now: { pen?: string; highlight?: string; strike?: boolean; underline?: boolean } = {},
): MenuSlot[] {
  const current = (id: string, at: string | undefined) => (id === at ? { current: true } : {});
  return [
    {
      id: "ink.pen",
      label: "Pen",
      glyph: "pen",
      choices: PENS.map((n) => ({
        id: n,
        label: `${titled(n)} pen`,
        swatch: colourOf(`pen.${n}`),
        ...current(n, now.pen),
      })),
    },
    {
      id: "ink.highlight",
      label: "Highlight",
      glyph: "highlighter",
      keys: "⇧⌘H",
      choices: [
        ...HIGHLIGHTERS.map((n) => ({
          id: n,
          label: titled(n),
          swatch: colourOf(`highlight.${n}`),
          ...current(n, now.highlight),
        })),
        { id: "none", label: "None", ...current("none", now.highlight) },
      ],
    },
    {
      id: "ink.strike",
      label: "Strike",
      glyph: "strike",
      keys: "⇧⌘X",
      pressed: now.strike ?? false,
    },
    {
      id: "ink.underline",
      label: "Underline",
      glyph: "underline",
      keys: "⌘U",
      pressed: now.underline ?? false,
    },
    { id: "ink.clear", label: "Clear", glyph: "clear-marks" },
  ];
}

/** The row as a reader meets it: each cell's kind and id, `|` a rule. */
const said = (cells: readonly WordsCell[]): string[] =>
  cells.map((cell) => {
    switch (cell.kind) {
      case "rule":
        return "|";
      case "more":
        return "more";
      case "act":
        return cell.on === undefined ? `act:${cell.id}` : `switch:${cell.id}:${cell.on}`;
      default:
        return `${cell.kind}:${cell.id}`;
    }
  });

describe("the words row", () => {
  it("in the kind's declared order: the pens' track · Highlight · rule · Strike · Underline · Clear · rule · More", () => {
    expect(said(wordsCells(inkMenu({ underline: true })))).toEqual([
      "track:ink.pen",
      "choice:ink.highlight",
      "|",
      "switch:ink.strike:false",
      "switch:ink.underline:true",
      "act:ink.clear",
      "|",
      "more",
    ]);
  });

  it("reads each slot by its own data, never its id: a rule only where the run changes, More last past its own", () => {
    const menu: MenuSlot[] = [
      { id: "a", label: "Bold", glyph: "strike", pressed: true },
      { id: "c", label: "Wipe" },
      { id: "d", label: "Ink", choices: [{ id: "x", label: "X", swatch: "rgb(1 2 3)" }] },
    ];
    expect(said(wordsCells(menu))).toEqual([
      "switch:a:true",
      "act:c",
      "|",
      "choice:d",
      "|",
      "more",
    ]);
    // a choice act declaring an empty list gives none: a plain act
    expect(said(wordsCells([{ id: "e", label: "Empty", choices: [] }]))).toEqual([
      "act:e",
      "|",
      "more",
    ]);
    // a bare caret: More alone, with no rule before it
    expect(wordsCells([])).toEqual([{ kind: "more", label: "More", tip: "More" }]);
  });

  it("the pens: four dots in the kind's own colours, the words' own marked; none where the words share none", () => {
    const track = (now: Parameters<typeof inkMenu>[0]) => {
      const cell = wordsCells(inkMenu(now))[0];
      if (cell?.kind !== "track") throw new Error("the pens are no track");
      return cell.choices;
    };
    expect(track({ pen: "ball" }).map((c) => [c.label, c.face, c.on])).toEqual(
      PENS.map((n) => [
        `${titled(n)} pen`,
        { by: "paint", shape: "dot", paint: colourOf(`pen.${n}`) },
        n === "ball",
      ]),
    );
    expect(track({}).some((c) => c.on)).toBe(false);
  });

  it("the highlighters: more than a track holds, so a button wearing the words' own stripe; hollow for None and for none shared", () => {
    const button = (now: Parameters<typeof inkMenu>[0]) => wordsCells(inkMenu(now))[1];
    expect(button({ highlight: "pink" })).toMatchObject({
      kind: "choice",
      face: { by: "paint", shape: "stripe", paint: colourOf("highlight.pink") },
      tip: "Highlight: Pink",
    });
    for (const now of [{}, { highlight: "none" }])
      expect(button(now)).toMatchObject({
        face: { by: "paint", shape: "stripe", paint: undefined },
      });
    expect(button({})).toMatchObject({ mixed: true, tip: "Highlight: Mixed" });
  });

  it("an act's tip is its label and its declared key, spelt for the platform; none declared, or an empty one, the label alone", () => {
    const tips = (keys: "mac" | "other") =>
      wordsCells(
        inkMenu().map((s) => (s.id === "ink.clear" ? { ...s, keys: "" } : s)),
        keys,
      ).flatMap((c) => (c.kind === "act" ? [c.tip] : []));
    expect(tips("mac")).toEqual(["Strike  ⇧⌘X", "Underline  ⌘U", "Clear"]);
    expect(tips("other")).toEqual(["Strike  Ctrl+Shift+X", "Underline  Ctrl+U", "Clear"]);
  });

  it("a slot its kind says is not enabled is a DISABLED cell, whatever its kind", () => {
    const cells = wordsCells(
      inkMenu().map((s) => (s.id === "ink.clear" ? s : { ...s, enabled: false })),
    );
    expect(
      cells.flatMap((c) =>
        c.kind === "rule" || c.kind === "more" ? [] : [[c.id, c.disabled === true]],
      ),
    ).toEqual([
      ["ink.pen", true],
      ["ink.highlight", true],
      ["ink.strike", true],
      ["ink.underline", true],
      ["ink.clear", false],
    ]);
  });

  it("what the bar says of the acts is one key: the same slots read the same, a state that moved does not", () => {
    expect(wordsKey(inkMenu({ pen: "felt" }))).toBe(wordsKey(inkMenu({ pen: "felt" })));
    expect(wordsKey(inkMenu({ pen: "felt" }))).not.toBe(wordsKey(inkMenu({ pen: "red" })));
    expect(wordsKey(inkMenu({ strike: false }))).not.toBe(wordsKey(inkMenu({ strike: true })));
  });
});
