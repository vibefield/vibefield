/**
 * The pegboard's search, its match (track BD, BD-3, 2026-12-05; BD-D7 (a); DESIGN.md §8 "The pegboard", "A search"):
 * the words folded, the points a word scores and where, every word needed, best first then the lay's order, and what a
 * search reads of each object the board hangs — its name, its category's name, its plugin's name and descriptions.
 */
import type { PluginRegistrySnapshot } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  type BoardItem,
  boardItemsOf,
  fold,
  MATCH,
  objectWordsOf,
  searchBoard,
  searchWords,
  wordsOf,
} from "../src/field/desk/pegboard/board-search";

const HANG = { w: 80, h: 80, pegs: [[0, 0]] as const, accessory: "hook" as const };

/** An object the board hangs, as a search reads it. */
const item = (
  type: string,
  label: string,
  category: string,
  more: Partial<Pick<BoardItem, "order" | "plugin" | "about">> = {},
): BoardItem => ({
  type,
  hang: HANG,
  category,
  label,
  categoryLabel: category.charAt(0).toUpperCase() + category.slice(1),
  plugin: more.plugin ?? "",
  about: more.about ?? [],
  ...(more.order === undefined ? {} : { order: more.order }),
});

/** ICE's own objects (no plugin, no description) and one plugin's two, as the first launch's board hangs them. */
const ITEMS: readonly BoardItem[] = [
  item("desk.note", "Note", "paper", { order: 1 }),
  item("desk.print", "Print", "paper", { order: 2 }),
  item("desk.whiteboard", "Whiteboard", "surfaces", { order: 1 }),
  item("desk.mini-mat", "Mini mat", "surfaces", { order: 2 }),
  item("clock.face", "Desk clock", "things", {
    plugin: "Clockwork",
    about: ["A round clock for the desk, its hands sweeping"],
  }),
  item("clock.timer", "Timer", "things", { plugin: "Clockwork", about: ["Counts down"] }),
];

const found = (query: string): [string, number][] =>
  searchBoard(query, ITEMS).map((m) => [m.type, m.score]);

describe("the words a search reads (BD-D7 (a))", () => {
  it("folds a text: accents off, then lower case", () => {
    expect(fold("Café Crème")).toBe("cafe creme");
    expect(fold("ÅNGSTRÖM")).toBe("angstrom");
  });

  it("splits a text into its runs of letters and digits, in any script, folded", () => {
    expect(wordsOf("Mini-mat")).toEqual(["mini", "mat"]);
    expect(wordsOf("  Desk  clock 2 ")).toEqual(["desk", "clock", "2"]);
    expect(wordsOf("白板 note")).toEqual(["白板", "note"]);
    expect(wordsOf(" -- ")).toEqual([]);
  });

  it("shows back the words as typed, trimmed and never folded — or none when they hold no word", () => {
    expect(searchWords("  Café ")).toBe("Café");
    expect(searchWords(" - ")).toBe("");
    expect(searchWords("")).toBe("");
  });
});

describe("the match (BD-D7 (a))", () => {
  it("scores 6 when the name starts with the word, 5 when a word of the name does", () => {
    expect(found("no")).toEqual([["desk.note", MATCH.start]]);
    expect(found("mini m")).toEqual([["desk.mini-mat", MATCH.start + MATCH.start]]);
    expect(found("mat")).toEqual([["desk.mini-mat", MATCH.nameWord]]);
    // the timer is its plugin's object, the plugin's name a word starting so too: a lesser match, after it
    expect(found("clo")).toEqual([
      ["clock.face", MATCH.nameWord],
      ["clock.timer", MATCH.plugin],
    ]);
  });

  it("scores 4 for a word of the category's name and 3 for a word of the plugin's — ties in the lay's order", () => {
    // every Surfaces object, in the lay's (category, order, type) order
    expect(found("surf")).toEqual([
      ["desk.whiteboard", MATCH.category],
      ["desk.mini-mat", MATCH.category],
    ]);
    // the plugin's name finds both its objects; its object named for it first
    expect(found("clockw")).toEqual([
      ["clock.face", MATCH.plugin],
      ["clock.timer", MATCH.plugin],
    ]);
  });

  it("finds a word inside the name (2) or the descriptions (1) only from three letters on", () => {
    expect(found("board")).toEqual([["desk.whiteboard", MATCH.inName]]);
    expect(found("swee")).toEqual([["clock.face", MATCH.inAbout]]);
    // two letters match only at a word's start
    expect(found("rd")).toEqual([]);
    expect(found("ee")).toEqual([]);
  });

  it("needs every word typed to match somewhere, and adds their points — best first", () => {
    expect(found("desk clock")).toEqual([["clock.face", MATCH.start + MATCH.nameWord]]);
    // "desk" is no word of the note's: ICE's own objects have no plugin and no description
    expect(found("desk note")).toEqual([]);
    // the timer's name is its plugin's object, found by the plugin's name and its own description's word
    expect(found("clockwork counts")).toEqual([["clock.timer", MATCH.plugin + MATCH.inAbout]]);
    // a better match leads whatever the lay's order
    expect(found("t")).toEqual([
      ["clock.timer", MATCH.start],
      ["clock.face", MATCH.category],
    ]);
  });

  it("folds what is typed as it folds the names: case and accents never matter", () => {
    expect(found("NÔTE")).toEqual([["desk.note", MATCH.start]]);
    expect(found("Prínt")).toEqual([["desk.print", MATCH.start]]);
  });

  it("finds nothing for words that match nowhere, and nothing for a query with no words", () => {
    expect(found("synth")).toEqual([]);
    expect(found("   ")).toEqual([]);
    expect(found("—")).toEqual([]);
  });
});

describe("what a search reads of the board (BD-3)", () => {
  /** Two plugins' records as fieldd's `plugins.subscribe` hands them: titles and their objects' descriptions. */
  const SNAPSHOT = {
    generation: 3,
    problems: [],
    plugins: [
      {
        title: "Clockwork",
        contributions: {
          objects: [{ type: "clock.face", description: "A round clock" }, { type: "clock.timer" }],
        },
      },
      { title: "Sketchbook", contributions: { objects: [] } },
    ],
  } as unknown as PluginRegistrySnapshot;

  it("takes each plugin object's plugin name and description from the window's records", () => {
    const words = objectWordsOf(SNAPSHOT);
    expect([...words.entries()]).toEqual([
      ["clock.face", { plugin: "Clockwork", about: ["A round clock"] }],
      ["clock.timer", { plugin: "Clockwork", about: [] }],
    ]);
    expect(objectWordsOf(null).size).toBe(0);
  });

  it("reads every type the board hangs but those whose plugin is off, with its category's name as the board says it", () => {
    const hung = [
      { type: "desk.note", tray: { label: "Note", hang: HANG, category: "paper", order: 1 } },
      { type: "clock.face", tray: { label: "Desk clock", hang: HANG, category: "things" } },
      { type: "sketch.pad", tray: { label: "Pad", hang: HANG, category: "paper", order: 3 } },
    ];
    const categories = [
      { id: "paper", label: "Paper", count: 2 },
      { id: "things", label: "Things", count: 1 },
    ];
    const items = boardItemsOf(hung, categories, new Set(["sketch.pad"]), objectWordsOf(SNAPSHOT));
    expect(items).toEqual([
      {
        type: "desk.note",
        hang: HANG,
        category: "paper",
        order: 1,
        label: "Note",
        categoryLabel: "Paper",
        plugin: "",
        about: [],
      },
      {
        type: "clock.face",
        hang: HANG,
        category: "things",
        label: "Desk clock",
        categoryLabel: "Things",
        plugin: "Clockwork",
        about: ["A round clock"],
      },
    ]);
  });
});
