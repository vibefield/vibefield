// @vitest-environment node
/**
 * DK-11, redrawn 2026-12-16 (OM-D4 … OM-D9) — WHAT THE SELECTION BAR AND ITS SMALL MENU SAY (field/desk/bar/bar-model.ts; DESIGN.md
 * §8 "The selection bar" — Order, Keyboard; "More, and a choice's menu"). The bar: Make a card · rule · the object's own, Open first
 * (Clean up over several) · rule · Duplicate, or Lift the tape in its place · More · rule · Delete. A kind's act prints no key (R1);
 * the desk's acts print theirs. More holds only what the bar does not show: what a track left out, Comment, Bring to front, Send to
 * back, Tape it down. A kind's act is an act, a SWITCH (`pressed`) lit while on, or a CHOICE: a track of its settings, or the button
 * that opens them all.
 */

import type { ActChoice } from "@vibecook/ice";
import type { MenuSlot } from "@vibecook/ice/desk";
import { describe, expect, it } from "vitest";
import {
  type BarCell,
  barCells,
  type ChoiceCell,
  choiceGroups,
  MIXED_LABEL,
  menuGroups,
  type SelectionFacts,
  type TrackCell,
  tipOf,
} from "../src/field/desk/bar/bar-model";

const note = { type: "desk.note", title: "Note", state: null, label: "Note" } as const;
const clockOff = {
  type: "vibefield.example.desk-clock",
  title: "Clock",
  state: "plugin off",
  label: "Clock · plugin off",
} as const;

const facts = (over: Partial<SelectionFacts> = {}): SelectionFacts => ({
  count: 1,
  locked: false,
  menu: [],
  words: [note],
  openable: false,
  downloadable: false,
  commentable: true,
  elsewhere: false,
  ...over,
});

/** A cell as one word: its kind, its act or id. */
const said = (cells: readonly BarCell[]): string[] =>
  cells.map((cell) => {
    switch (cell.kind) {
      case "copy":
        return `copy:${cell.label}`;
      case "rule":
        return "|";
      case "act":
        return `act:${cell.id}`;
      case "track":
        return `track:${cell.id}:${cell.choices.map((c) => (c.on ? `[${c.id}]` : c.id)).join(",")}`;
      case "choice":
        return `choice:${cell.id}:${cell.current}`;
      case "words":
        return `words:${cell.label}`;
      default:
        return `${cell.act}:${cell.glyph}`;
    }
  });

const rowIds = (f: SelectionFacts): string[][] =>
  menuGroups(f, "mac").map((g) => g.map((row) => row.id));

const SECONDS: MenuSlot = { id: "seconds", label: "Seconds hand", glyph: { path: "M0 0" } };
const DEVICES: readonly ActChoice[] = [
  { id: "laptop", label: "Laptop", glyph: "laptop", hint: "1280 × 800", group: "devices" },
  {
    id: "phone",
    label: "iPhone 17 Pro",
    glyph: "phone",
    hint: "402 × 874",
    group: "devices",
    current: true,
    tries: { size: { w: 402, h: 874 } },
  },
  { id: "landscape", label: "Turn to landscape", glyph: "size", group: "size" },
  {
    id: "custom",
    label: "Custom size",
    group: "size",
    verb: "Use",
    fields: [
      { id: "width", label: "Width", kind: "number", value: 1280, min: 320, max: 8192, step: 1 },
    ],
  },
];
const DEVICE: MenuSlot = { id: "device", label: "Device", choices: DEVICES };
const PROFILES: readonly ActChoice[] = [
  { id: "default", label: "Default", group: "profiles" },
  { id: "work", label: "Work", group: "profiles", current: true },
  { id: "new", label: "New browser profile…", group: "new" },
];
const PROFILE: MenuSlot = {
  id: "profile",
  label: "Browser profile",
  glyph: "person",
  choices: PROFILES,
};

describe("the selection bar's cells (OM-D4)", () => {
  it("in the one order: Make a card · rule · the object's own, Open first · rule · Duplicate · More · rule · Delete", () => {
    expect(said(barCells(facts({ openable: true, menu: [SECONDS] }), "mac"))).toEqual([
      "copy:Make a card",
      "|",
      "open:open",
      "act:seconds",
      "|",
      "duplicate:duplicate",
      "more:ellipsis",
      "|",
      "delete:trash",
    ]);
  });

  it("with nothing of its own the middle goes, its rule with it: never two rules together", () => {
    expect(said(barCells(facts(), "mac"))).toEqual([
      "copy:Make a card",
      "|",
      "duplicate:duplicate",
      "more:ellipsis",
      "|",
      "delete:trash",
    ]);
    for (const f of [
      facts(),
      facts({ count: 2 }),
      facts({ locked: true }),
      facts({ words: [clockOff] }),
      facts({ elsewhere: true, menu: [SECONDS] }),
      facts({ downloadable: true, openable: true }),
    ]) {
      const cells = said(barCells(f, "mac"));
      expect(cells.join(" ")).not.toContain("| |");
    }
  });

  it("several: Clean up leads, with no Open; Make a card keeps its words", () => {
    const cells = said(barCells(facts({ count: 2, menu: [SECONDS] }), "mac"));
    expect(cells[0]).toBe("copy:Make a card");
    expect(cells.slice(2, 5)).toEqual(["cleanup:tidy", "act:seconds", "|"]);
    expect(cells).not.toContain("open:open");
  });

  it("a print: Open, then Download… by its own drawing", () => {
    expect(
      said(barCells(facts({ openable: true, downloadable: true }), "mac")).slice(2, 5),
    ).toEqual(["open:open", "download:download", "|"]);
  });

  it("taped: Lift the tape stands in Duplicate's place, so no other button moves", () => {
    const loose = barCells(facts({ menu: [SECONDS] }), "mac");
    const taped = barCells(facts({ menu: [SECONDS], locked: true }), "mac");
    expect(taped).toHaveLength(loose.length);
    const at = loose.findIndex((c) => c.kind === "desk" && c.act === "duplicate");
    expect(taped[at]).toMatchObject({
      act: "tape",
      label: "Lift the tape",
      glyph: "lift",
      tip: "Lift the tape  ⇧⌘L",
    });
    expect(taped.filter((_, i) => i !== at)).toEqual(loose.filter((_, i) => i !== at));
  });

  it("a missing face: its name and word where its acts would stand, its acts not offered, Duplicate still (R11)", () => {
    expect(said(barCells(facts({ words: [clockOff], menu: [SECONDS] }), "mac"))).toEqual([
      "copy:Make a card",
      "|",
      "words:Clock · plugin off",
      "|",
      "duplicate:duplicate",
      "more:ellipsis",
      "|",
      "delete:trash",
    ]);
  });

  it("the DESK's acts say their keys the frame's way, spelt for the platform; a kind's act says none (R1)", () => {
    const tips = (keys: "mac" | "other", f: SelectionFacts) =>
      barCells(f, keys).flatMap((c) => (c.kind === "desk" || c.kind === "copy" ? [c.tip] : []));
    expect(tips("mac", facts({ openable: true }))).toEqual([
      "Make a card  ⌘C",
      "Open  ↩",
      "Duplicate  ⌘D",
      "More",
      "Delete  ⌫",
    ]);
    expect(tips("other", facts({ openable: true }))).toEqual([
      "Make a card  Ctrl+C",
      "Open  Enter",
      "Duplicate  Ctrl+D",
      "More",
      "Delete  Delete",
    ]);
    const act = barCells(facts({ menu: [{ ...SECONDS, keys: "S" }] }), "mac").find(
      (c) => c.kind === "act",
    );
    expect(act).toEqual({
      kind: "act",
      id: "seconds",
      label: "Seconds hand",
      glyph: { path: "M0 0" },
    });
    expect(tipOf("More")).toBe("More");
  });
});

// WO-4 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop").
describe("an object that lives on another desktop (WO-4)", () => {
  const there = { menu: [SECONDS, DEVICE], openable: true, elsewhere: true } as const;

  it("the bar carries the board's acts alone, its placeholder's words where its kind wears one", () => {
    expect(said(barCells(facts(there), "mac"))).toEqual([
      "copy:Make a card",
      "|",
      "duplicate:duplicate",
      "more:ellipsis",
      "|",
      "delete:trash",
    ]);
    expect(said(barCells(facts({ ...there, placeholder: "Clock · On Mac mini" }), "mac"))[2]).toBe(
      "words:Clock · On Mac mini",
    );
  });

  it("More offers nothing of the kind's, and keeps the board's rows", () => {
    expect(rowIds(facts(there))).toEqual([["comment", "front", "back", "tape"]]);
    expect(rowIds(facts({ ...there, elsewhere: false }))[0]).toEqual([
      "choice:device:landscape",
      "choice:device:custom",
    ]);
  });
});

describe("what a kind's act says now (ICE I60, I61; OM-D7)", () => {
  it("a SWITCH is lit while on, under the one name; an act done once says neither", () => {
    const menu = [
      { id: "sound", label: "Mute", glyph: "sound", pressed: true },
      { id: "ring", label: "24-hour ring", pressed: false },
      { id: "settings", label: "Settings" },
    ];
    const cells = barCells(facts({ menu }), "mac").filter((c) => c.kind === "act");
    expect(cells.map((c) => [c.label, c.on])).toEqual([
      ["Mute", true],
      ["24-hour ring", false],
      ["Settings", undefined],
    ]);
  });

  it("an act its kind says is disabled is a disabled cell; one with a swatch carries it", () => {
    const menu = [
      { id: "sound", label: "Mute", glyph: "sound", enabled: false as const },
      { id: "ink", label: "Ink", swatch: "#2b3c5c" },
    ];
    expect(barCells(facts({ menu }), "mac").filter((c) => c.kind === "act")).toEqual([
      { kind: "act", id: "sound", label: "Mute", glyph: "sound", disabled: true },
      { kind: "act", id: "ink", label: "Ink", glyph: undefined, swatch: "#2b3c5c" },
    ]);
  });
});

describe("an act that is a choice (OM-D6; ICE I62, I67)", () => {
  const cellOf = (slot: MenuSlot): TrackCell | ChoiceCell => {
    const cell = barCells(facts({ menu: [slot] }), "mac").find(
      (c) => c.kind === "track" || c.kind === "choice",
    );
    if (cell?.kind !== "track" && cell?.kind !== "choice") throw new Error("no choice");
    return cell;
  };

  it("its first group stands on the bar as a track; the rest of its groups are rows in More, first there", () => {
    expect(cellOf(DEVICE)).toMatchObject({ kind: "track", id: "device", label: "Device" });
    expect(said(barCells(facts({ menu: [DEVICE] }), "mac"))[2]).toBe("track:device:laptop,[phone]");
    const [rest, board] = menuGroups(facts({ menu: [DEVICE] }), "mac");
    expect(rest?.map((r) => [r.id, r.label, r.takes, r.checked])).toEqual([
      [
        "choice:device:landscape",
        "Turn to landscape",
        { of: "act", id: "device", choice: "landscape" },
        undefined,
      ],
      [
        "choice:device:custom",
        "Custom size…",
        { of: "act", id: "device", choice: "custom" },
        undefined,
      ],
    ]);
    expect(rest?.[1]).toMatchObject({ verb: "Use", fields: [{ id: "width" }] });
    expect(board?.map((r) => r.id)).toEqual(["comment", "front", "back", "tape"]);
  });

  it("names alone are a button that opens them all: the act's drawing, the name it is on, and nothing of it in More", () => {
    expect(cellOf(PROFILE)).toEqual({
      kind: "choice",
      id: "profile",
      label: "Browser profile",
      face: undefined,
      glyph: "person",
      current: "Work",
      mixed: false,
      tip: "Browser profile: Work",
    });
    expect(rowIds(facts({ menu: [PROFILE] }))).toEqual([["comment", "front", "back", "tape"]]);
  });

  it("the selected objects on different settings: a track with none marked, a button that says Mixed", () => {
    const off = (slot: MenuSlot): MenuSlot => ({
      ...slot,
      choices: (slot.choices ?? []).map(({ current: _, ...c }) => c),
    });
    const track = cellOf(off(DEVICE));
    expect(track.kind === "track" && track.choices.some((c) => c.on)).toBe(false);
    expect(cellOf(off(PROFILE))).toMatchObject({
      current: MIXED_LABEL,
      mixed: true,
      tip: "Browser profile: Mixed",
    });
  });

  it("a choice its kind says is disabled is a disabled track, a disabled button", () => {
    expect(cellOf({ ...DEVICE, enabled: false })).toMatchObject({ kind: "track", disabled: true });
    expect(cellOf({ ...PROFILE, enabled: false })).toMatchObject({
      kind: "choice",
      disabled: true,
    });
  });

  it("its menu: the choices as they are read, a rule where the group changes, each marked or not, its hint in the key's place", () => {
    const groups = choiceGroups("act", DEVICE);
    expect(groups.map((g) => g.map((r) => [r.label, r.key, r.checked]))).toEqual([
      [
        ["Laptop", "1280 × 800", false],
        ["iPhone 17 Pro", "402 × 874", true],
      ],
      [
        ["Turn to landscape", undefined, false],
        ["Custom size…", undefined, false],
      ],
    ]);
    expect(groups[0]?.[1]).toMatchObject({
      face: { by: "glyph", glyph: "phone" },
      tries: { size: { w: 402, h: 874 } },
    });
    // a name that brought its own ellipsis keeps one, never two
    expect(choiceGroups("act", PROFILE)[1]?.[0]?.label).toBe("New browser profile…");
  });
});

describe("More: only what the bar does not show (OM-D5)", () => {
  it("Comment · Bring to front · Send to back · Tape it down, each drawn, the tape's key alone", () => {
    const [rows, ...more] = menuGroups(facts({ openable: true, menu: [SECONDS] }), "mac");
    expect(more).toEqual([]);
    expect(rows).toEqual([
      { id: "comment", label: "Comment", glyph: "message" },
      { id: "front", label: "Bring to front", glyph: "front" },
      { id: "back", label: "Send to back", glyph: "behind" },
      { id: "tape", label: "Tape it down", glyph: "tape", key: "⇧⌘L" },
    ]);
    expect(menuGroups(facts(), "other")[0]?.at(-1)?.key).toBe("Ctrl+Shift+L");
  });

  it("no Comment where no pad can be laid; no Tape it down while taped, its lift on the bar", () => {
    expect(rowIds(facts({ commentable: false, locked: true }))).toEqual([["front", "back"]]);
  });

  it("an act is on the bar or in More, never both", () => {
    const selections = [
      facts({ openable: true, downloadable: true }),
      facts({ count: 2, menu: [SECONDS, DEVICE, PROFILE] }),
      facts({ locked: true, menu: [DEVICE] }),
      facts({ words: [clockOff], menu: [SECONDS] }),
    ];
    for (const f of selections) {
      const onBar = new Set(
        barCells(f, "mac").flatMap((c) => {
          if (c.kind === "track") return c.choices.map((x) => x.label);
          return c.kind === "rule" ? [] : [c.label];
        }),
      );
      for (const row of menuGroups(f, "mac").flat())
        expect(onBar.has(row.label), row.label).toBe(false);
    }
  });
});
