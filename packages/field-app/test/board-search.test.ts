/**
 * The pegboard's search, its match (track BD, BD-3, 2026-12-05; BD-D7 (a); DESIGN.md §8 "The pegboard", "A search"):
 * the words folded, the points a word scores and where, every word needed, best first then the lay's order, and what a
 * search reads of each object the board hangs — its name, its category's name, its plugin's name and descriptions.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PluginRegistrySnapshot } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  type BoardItem,
  boardItemsOf,
  fold,
  type HungEntry,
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
  /** Two plugins' records as fieldd's `plugins.subscribe` hands them: titles, their own descriptions (BD-7) and
   * their objects'. */
  const SNAPSHOT = {
    generation: 3,
    problems: [],
    plugins: [
      {
        title: "Clockwork",
        description: "Clocks and timers for the desk",
        contributions: {
          objects: [{ type: "clock.face", description: "A round clock" }, { type: "clock.timer" }],
        },
      },
      { title: "Sketchbook", contributions: { objects: [{ type: "sketch.pad" }] } },
    ],
  } as unknown as PluginRegistrySnapshot;

  it("takes each plugin object's plugin name and descriptions — its own and its plugin's — from the window's records", () => {
    const words = objectWordsOf(SNAPSHOT);
    expect([...words.entries()]).toEqual([
      [
        "clock.face",
        { plugin: "Clockwork", about: ["A round clock", "Clocks and timers for the desk"] },
      ],
      ["clock.timer", { plugin: "Clockwork", about: ["Clocks and timers for the desk"] }],
      ["sketch.pad", { plugin: "Sketchbook", about: [] }],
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
        about: ["A round clock", "Clocks and timers for the desk"],
      },
    ]);
  });
});

describe("“web” finds the Browser (BD-7: the ruled page's sentence)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  /** The Browser plugin's own manifest, as it ships. */
  const manifest = JSON.parse(
    readFileSync(join(here, "../../../plugins/browser-pane/vibefield.plugin.json"), "utf8"),
  ) as {
    id: string;
    title: string;
    description: string;
    contributes: { objects: { type: string; tray: unknown }[] };
  };
  /** A snapshot carrying the Browser's record, on the contracts' own fixture row, read through the contract. */
  const snapshotWith = (description: string | undefined): PluginRegistrySnapshot => {
    const fixture = JSON.parse(
      readFileSync(
        join(here, "../../contracts/fixtures/plugin-registry-snapshot.valid.json"),
        "utf8",
      ),
    ) as { plugins: Record<string, unknown>[] };
    const { description: _theirs, ...row } = fixture.plugins[0] ?? {};
    return PluginRegistrySnapshot.parse({
      generation: 1,
      problems: [],
      plugins: [
        {
          ...row,
          id: manifest.id,
          title: manifest.title,
          ...(description === undefined ? {} : { description }),
          contributions: {
            ...(row["contributions"] as object),
            objects: manifest.contributes.objects,
          },
        },
      ],
    });
  };
  /** The board hanging the Browser's one object, as its manifest's tray entry says. */
  const items = (snapshot: PluginRegistrySnapshot): BoardItem[] =>
    boardItemsOf(
      manifest.contributes.objects.map((o) => ({
        type: o.type,
        tray: o.tray as HungEntry["tray"],
      })),
      [{ id: "portals", label: "Portals", count: 1 }],
      new Set(),
      objectWordsOf(snapshot),
    );

  it("finds it inside its plugin's description, the record's since BD-7 — the one place the word stands", () => {
    expect(manifest.description).toContain("web pages");
    const snapshot = snapshotWith(manifest.description);
    expect(snapshot.plugins[0]?.description).toBe(manifest.description);
    expect(searchBoard("web", items(snapshot))).toEqual([
      { type: "vibefield.browser-pane", score: MATCH.inAbout },
    ]);
  });

  it("finds nothing by it through a record that carries no description — neither the Browser's name nor its object's words say it", () => {
    expect(searchBoard("web", items(snapshotWith(undefined)))).toEqual([]);
  });

  it("reads the contracts' own fixture row as the window gets it: the comment pad's words, its object's and its plugin's", () => {
    const fixture = PluginRegistrySnapshot.parse(
      JSON.parse(
        readFileSync(
          join(here, "../../contracts/fixtures/plugin-registry-snapshot.valid.json"),
          "utf8",
        ),
      ),
    );
    const pad = fixture.plugins[0];
    expect(pad?.description).toBeDefined();
    expect(objectWordsOf(fixture).get("vibefield.comment-pad")).toEqual({
      plugin: "Comment pad",
      about: [pad?.contributions.objects[0]?.description, pad?.description],
    });
  });
});
