/**
 * The pegboard's search, its match (track BD, BD-3, 2026-12-05; BD-D7 (a); DESIGN.md §8 "The pegboard", "A search"):
 * the words folded, the points a word scores and where, every word needed, best first then the lay's order, and what a
 * search reads of each object the board hangs — its name, its pack's name and the descriptions its records give of it.
 * MK-S1 (2026-12-16): a group is a pack and a pack is a plugin, so the category's 4 and the plugin's 3 are one row, the
 * pack's name at 4; ICE's own objects are the Essential pack's, found by its rows' descriptions too.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESSENTIAL_PACK, PluginRegistrySnapshot } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { packGroup } from "../src/field/desk/pack-groups";
import {
  type BoardItem,
  boardItemsOf,
  fold,
  type HungEntry,
  MATCH,
  objectAboutOf,
  searchBoard,
  searchWords,
  wordsOf,
} from "../src/field/desk/pegboard/board-search";
import { packTitlesOf } from "../src/field/desk/pegboard/pegboard-model";
import { packManifest, packSnapshot } from "./pack-records";

const HANG = { w: 80, h: 80, pegs: [[0, 0]] as const, accessory: "hook" as const };

const CLOCKS = packGroup({ id: "acme.clockwork", title: "Clockwork pack" });

/** An object the board hangs, as a search reads it. */
const item = (
  type: string,
  label: string,
  category: string,
  pack: string,
  more: Partial<Pick<BoardItem, "order" | "about">> = {},
): BoardItem => ({
  type,
  hang: HANG,
  category,
  label,
  pack,
  about: more.about ?? [],
  ...(more.order === undefined ? {} : { order: more.order }),
});

/** The Essential pack's three that hang (the engine's, their entries in the engine's words), by its rows' words, and a
 * maker's pack of two, as a board hangs them. */
const ITEMS: readonly BoardItem[] = [
  item("desk.note", "Note", "paper", "Essential pack", {
    order: 0,
    about: ["A sticky note. Tap it and write."],
  }),
  item("desk.board", "Whiteboard", "surfaces", "Essential pack", {
    order: 1,
    about: ["Draw on it in four colours, and wipe it clean."],
  }),
  item("desk.minimat", "Mini mat", "surfaces", "Essential pack", {
    order: 0,
    about: ["A smaller desk with a name, to keep notes and pads together."],
  }),
  item("clock.face", "Desk clock", CLOCKS, "Clockwork pack", {
    about: ["A round clock for the desk, its hands sweeping"],
  }),
  item("clock.timer", "Egg timer", CLOCKS, "Clockwork pack", { about: ["Counts down"] }),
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

describe("the match (BD-D7 (a), as MK-S1 amends it)", () => {
  it("is one table: 6 the name's start, 5 a word of the name, 4 a word of the pack's name, 2 inside the name, 1 inside the descriptions", () => {
    expect(MATCH).toEqual({ start: 6, nameWord: 5, pack: 4, inName: 2, inAbout: 1, inside: 3 });
  });

  it("scores 6 when the name starts with the word, 5 when a word of the name does", () => {
    expect(found("no")).toEqual([["desk.note", MATCH.start]]);
    expect(found("mini m")).toEqual([["desk.minimat", MATCH.start + MATCH.start]]);
    expect(found("mat")).toEqual([["desk.minimat", MATCH.nameWord]]);
    // the timer is its pack's object, the pack's name a word starting so too: a lesser match, after it
    expect(found("clo")).toEqual([
      ["clock.face", MATCH.nameWord],
      ["clock.timer", MATCH.pack],
    ]);
  });

  it("scores 4 for a word of the pack's name — ties in the lay's order", () => {
    // every Essential object, in the lay's (category, order, type) order
    expect(found("ess")).toEqual([
      ["desk.note", MATCH.pack],
      ["desk.minimat", MATCH.pack],
      ["desk.board", MATCH.pack],
    ]);
    expect(found("clockw")).toEqual([
      ["clock.face", MATCH.pack],
      ["clock.timer", MATCH.pack],
    ]);
  });

  it("finds a word inside the name (2) or the descriptions (1) only from three letters on", () => {
    expect(found("board")).toEqual([["desk.board", MATCH.inName]]);
    expect(found("swee")).toEqual([["clock.face", MATCH.inAbout]]);
    // two letters match only at a word's start
    expect(found("rd")).toEqual([]);
    expect(found("ee")).toEqual([]);
  });

  it("needs every word typed to match somewhere, and adds their points — best first", () => {
    expect(found("desk clock")).toEqual([["clock.face", MATCH.start + MATCH.nameWord]]);
    // ICE's own objects are found by their rows' words: the mini mat keeps notes on a desk
    expect(found("desk note")).toEqual([["desk.minimat", MATCH.inAbout + MATCH.inAbout]]);
    expect(found("clockwork counts")).toEqual([["clock.timer", MATCH.pack + MATCH.inAbout]]);
    // a better match leads whatever the lay's order
    expect(found("e")).toEqual([
      ["clock.timer", MATCH.start],
      ["desk.note", MATCH.pack],
      ["desk.minimat", MATCH.pack],
      ["desk.board", MATCH.pack],
    ]);
  });

  it("folds what is typed as it folds the names: case and accents never matter", () => {
    expect(found("NÔ")).toEqual([["desk.note", MATCH.start]]);
    expect(found("Whíteboard")).toEqual([["desk.board", MATCH.start]]);
  });

  it("finds nothing for words that match nowhere, and nothing for a query with no words", () => {
    expect(found("synth")).toEqual([]);
    expect(found("   ")).toEqual([]);
    expect(found("—")).toEqual([]);
  });
});

describe("what a search reads of the board (BD-3; MK-S1)", () => {
  /** Two packs' records as fieldd's `plugins.subscribe` hands them: a maker's pack of two and a pack of one. */
  const SNAPSHOT = {
    generation: 3,
    problems: [],
    plugins: [
      {
        id: "acme.clockwork",
        title: "Clockwork pack",
        description: "Clocks and timers for the desk",
        contributions: {
          objects: [{ type: "clock.face", description: "A round clock" }, { type: "clock.timer" }],
        },
      },
      {
        id: "acme.sketchbook",
        title: "Sketchbook",
        description: "A pad to sketch on",
        contributions: { objects: [{ type: "sketch.pad", description: "Pencil on paper" }] },
      },
    ],
  } as unknown as PluginRegistrySnapshot;

  it("takes each object's own description, and its pack's where the pack is that object alone", () => {
    expect([...objectAboutOf(SNAPSHOT).entries()]).toEqual([
      ["clock.face", ["A round clock"]],
      ["clock.timer", []],
      ["sketch.pad", ["Pencil on paper", "A pad to sketch on"]],
    ]);
    expect(objectAboutOf(null).size).toBe(0);
  });

  it("reads every type the board hangs but those it hangs nowhere, each with its pack's whole name — the engine's own the Essential pack's", () => {
    const sketch = packGroup({ id: "acme.sketchbook", title: "Sketchbook" });
    const unread = packGroup({ id: "acme.unread", title: "Unread" });
    const hung = [
      { type: "desk.note", tray: { label: "Note", hang: HANG, category: "paper", order: 0 } },
      { type: "clock.face", tray: { label: "Desk clock", hang: HANG, category: CLOCKS } },
      { type: "sketch.pad", tray: { label: "Pad", hang: HANG, category: sketch, order: 3 } },
      { type: "acme.ghost", tray: { label: "Ghost", hang: HANG, category: unread } },
      { type: "acme.stand-in", tray: { label: "Stand-in", hang: HANG, category: "portals" } },
      { type: "acme.loose", tray: { label: "Loose", hang: HANG } },
    ];
    const items = boardItemsOf(
      hung,
      new Set(["sketch.pad"]),
      objectAboutOf(SNAPSHOT),
      new Map([...packTitlesOf(SNAPSHOT), [ESSENTIAL_PACK, "Essential pack"]]),
    );
    expect(items).toEqual([
      {
        type: "desk.note",
        hang: HANG,
        category: "paper",
        order: 0,
        label: "Note",
        pack: "Essential pack",
        about: [],
      },
      {
        type: "clock.face",
        hang: HANG,
        category: CLOCKS,
        label: "Desk clock",
        pack: "Clockwork pack",
        about: ["A round clock"],
      },
      // a pack no record names yet, a type that names no pack, one with no category: no pack's name to find it by
      { type: "acme.ghost", hang: HANG, category: unread, label: "Ghost", pack: "", about: [] },
      {
        type: "acme.stand-in",
        hang: HANG,
        category: "portals",
        label: "Stand-in",
        pack: "",
        about: [],
      },
      { type: "acme.loose", hang: HANG, category: "", label: "Loose", pack: "", about: [] },
    ]);
  });
});

describe("the packs as they ship, read off their records (MK-S1)", () => {
  const essential = packManifest("essential");
  const browser = packManifest("browser-pane");
  /** The board hanging a pack's objects that have entries, each in the pack's group as the host writes it. */
  const hangsOf = (manifest: typeof essential): HungEntry[] => {
    const category = packGroup(manifest);
    return manifest.contributes.objects.flatMap((o) => {
      const tray = o.tray as Omit<HungEntry["tray"], "category"> | undefined;
      return tray === undefined ? [] : [{ type: o.type, tray: { ...tray, category } }];
    });
  };
  /** The engine's own entries for the Essential pack's three that hang (their rows declare none: the engine's half), in
   * the engine's words. */
  const ENGINE: HungEntry[] = [
    { type: "desk.note", tray: { label: "Note", hang: HANG, category: "paper", order: 0 } },
    {
      type: "desk.minimat",
      tray: { label: "Mini mat", hang: HANG, category: "surfaces", order: 0 },
    },
    {
      type: "desk.board",
      tray: { label: "Whiteboard", hang: HANG, category: "surfaces", order: 1 },
    },
  ];
  const itemsOf = (snapshot: PluginRegistrySnapshot, hung: readonly HungEntry[]): BoardItem[] =>
    boardItemsOf(hung, new Set(), objectAboutOf(snapshot), packTitlesOf(snapshot));

  it("finds ICE's own objects by their rows' words, never by the Essential pack's own, which names all five", () => {
    const items = itemsOf(packSnapshot([essential]), ENGINE);
    expect(items.map((i) => i.pack)).toEqual([
      "Essential pack",
      "Essential pack",
      "Essential pack",
    ]);
    // the note's row: "Tap it and write"
    expect(searchBoard("write", items)).toEqual([{ type: "desk.note", score: MATCH.inAbout }]);
    // the mini mat's row keeps pads; the pack's "comment pads" finds no other
    expect(essential.description).toContain("comment pads");
    expect(searchBoard("pads", items)).toEqual([{ type: "desk.minimat", score: MATCH.inAbout }]);
    expect(searchBoard("comment", items)).toEqual([]);
    // its name finds every one of them, in the lay's order
    expect(searchBoard("essential", items).map((m) => m.type)).toEqual([
      "desk.note",
      "desk.minimat",
      "desk.board",
    ]);
  });

  it("“web” finds the Browser in its own line (BD-7: the ruled page's sentence), and “device” in its pack's, the pack being it alone", () => {
    const own = browser.contributes.objects[0]?.description;
    expect(own).toContain("web page");
    expect(own).not.toContain("device");
    expect(browser.description).toContain("device");
    const found = [{ type: "vibefield.browser-pane", score: MATCH.inAbout }];
    const snapshot = packSnapshot([browser]);
    expect(snapshot.plugins[0]?.description).toBe(browser.description);
    expect(searchBoard("web", itemsOf(snapshot, hangsOf(browser)))).toEqual(found);
    expect(searchBoard("device", itemsOf(snapshot, hangsOf(browser)))).toEqual(found);
    // a record that carries no description: the Browser's own line still says "web", and nothing says "device"
    const bare = packSnapshot([browser], { bare: [browser.id] });
    expect(searchBoard("web", itemsOf(bare, hangsOf(browser)))).toEqual(found);
    expect(searchBoard("device", itemsOf(bare, hangsOf(browser)))).toEqual([]);
  });

  it("reads the contracts' own fixture rows as the window gets them: each object's row, and its plugin's where it is one", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const fixture = PluginRegistrySnapshot.parse(
      JSON.parse(
        readFileSync(
          join(here, "../../contracts/fixtures/plugin-registry-snapshot.valid.json"),
          "utf8",
        ),
      ),
    );
    const about = objectAboutOf(fixture);
    let read = 0;
    for (const record of fixture.plugins) {
      const objects = record.contributions.objects;
      for (const object of objects) {
        const pack = objects.length === 1 ? record.description : undefined;
        expect(about.get(object.type)).toEqual(
          [object.description, pack].filter((words) => words !== undefined && words !== ""),
        );
        read += 1;
      }
    }
    expect(read).toBeGreaterThan(0);
  });
});
