/**
 * WO-1 (2026-11-27) — WHERE A KIND'S OBJECTS LIVE, AS THE WINDOW READS IT (plugin-host/build-widget.ts): an object
 * row's `lives`, `elsewhere` and `travels` reach the realm's type definition, the window's own reading of a kind, with
 * the contract's defaults filled; ICE's `defineObject` is handed none of them, since it has no such words. ICE's
 * `defineObject` is watched and still called: what the host hands it is the row (desk-layer-services.test.ts's pattern).
 * CF (2026-12-16): the row's `card` reaches the definition the same way, the stock Make a card prints the kind's card on.
 */
import { ObjectContribution } from "@vibefield/contracts";
import type { ObjectKind } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it, vi } from "vitest";

const handed: Record<string, unknown>[] = [];
vi.mock("@vibecook/ice/desk", async (original) => {
  const ice = await original<typeof import("@vibecook/ice/desk")>();
  return {
    ...ice,
    defineObject: (def: Parameters<typeof ice.defineObject>[0]) => {
      handed.push(def as unknown as Record<string, unknown>);
      return ice.defineObject(def);
    },
  };
});

// test/setup.ts loads the field's engine, and with it this module, before the mock above stands: the copy read after
// the reset is the one whose ICE is watched
vi.resetModules();
const { buildFacelessObjectType, buildObjectType, typeDefinition } = await import(
  "../src/plugin-host/build-widget"
);

const FACTS = ["lives", "elsewhere", "travels"] as const;

/** An object row of one plugin's and the kind its renderer module would export for it. */
const kindRow = (name: string, over: Record<string, unknown> = {}) => {
  const type = `com.example.lives.${name}`;
  const row = ObjectContribution.parse({
    type,
    title: name,
    schemaVersion: 1,
    size: { w: 120, h: 90 },
    provides: ["desk.object"],
    props: {
      url: { kind: "string", default: "" },
      finish: { kind: "enum", options: ["silver", "black"], default: "silver" },
    },
    binding: { kind: "kind" },
    ...over,
  });
  const kind: ObjectKind = {
    name: type,
    stratum: "things",
    reach: 0,
    create: () => Promise.reject(new Error("no GPU in a unit test")),
    resolve: () => ({}),
    record: () => ({}),
    hit: () => "content",
  };
  return { row, binding: { kind } };
};

/** What the host handed ICE's `defineObject` for `type`. */
const handedFor = (type: string): Record<string, unknown> | undefined =>
  handed.find((def) => def["type"] === type);

describe("the window reads where a kind's objects live (WO-1)", () => {
  it("carries a where-made row's three facts on the realm's type definition, and hands ICE's defineObject none of them", () => {
    const pane = kindRow("pane", { lives: "where-made", elsewhere: "own", travels: ["finish"] });
    buildObjectType(pane.row, pane.binding);
    expect(typeDefinition(pane.row.type)).toMatchObject({
      face: "kind",
      lives: "where-made",
      elsewhere: "own",
      travels: ["finish"],
    });
    const def = handedFor(pane.row.type);
    expect(def, "ICE's defineObject was never called for the pane").toBeDefined();
    for (const fact of FACTS) expect(Object.hasOwn(def ?? {}, fact), fact).toBe(false);
    // the rest of the row still reaches ICE: its durable half and its kind
    expect(def).toMatchObject({ type: pane.row.type, kind: pane.binding.kind });
  });

  it("fills a where-made row's defaults: the kit's placeholder elsewhere, and only its place and size travel", () => {
    const phone = kindRow("phone", { lives: "where-made" });
    buildObjectType(phone.row, phone.binding);
    expect(typeDefinition(phone.row.type)).toMatchObject({
      lives: "where-made",
      elsewhere: "placeholder",
      travels: [],
    });
    const def = handedFor(phone.row.type);
    expect(def, "ICE's defineObject was never called for the phone").toBeDefined();
    for (const fact of FACTS) expect(Object.hasOwn(def ?? {}, fact), fact).toBe(false);
  });

  it("reads a kind that says nothing, or says everywhere, as living everywhere: its definition carries none of the three", () => {
    for (const [name, over] of [
      ["plain", {}],
      ["everywhere", { lives: "everywhere" }],
    ] as const) {
      const plain = kindRow(name, over);
      buildObjectType(plain.row, plain.binding);
      const definition = typeDefinition(plain.row.type);
      expect(definition?.face, name).toBe("kind");
      for (const fact of FACTS)
        expect(Object.hasOwn(definition ?? {}, fact), `${name} ${fact}`).toBe(false);
    }
  });
});

// WO mend B (2026-11-28; B14) — a row whose kind could not be bound compiles FACELESS and keeps its data. It
// keeps where it lives too: a desktop whose pane module failed to bind still lists those panes as living on their
// desktop, never claims one, and writes nothing of one that lives elsewhere.
describe("a faceless registration keeps where its objects live (WO mend B, B14)", () => {
  it("carries a where-made row's facts when its kind could not be bound", () => {
    const pane = kindRow("unbound-pane", {
      lives: "where-made",
      elsewhere: "own",
      travels: ["finish"],
    });
    buildFacelessObjectType(pane.row);
    expect(typeDefinition(pane.row.type)).toMatchObject({
      face: "faceless",
      lives: "where-made",
      elsewhere: "own",
      travels: ["finish"],
    });
  });

  it("carries none of the three for a faceless row that lives everywhere", () => {
    const plain = kindRow("unbound-plain");
    buildFacelessObjectType(plain.row);
    const definition = typeDefinition(plain.row.type);
    expect(definition?.face).toBe("faceless");
    for (const fact of FACTS) expect(Object.hasOwn(definition ?? {}, fact), fact).toBe(false);
  });
});

// CF (2026-12-16; DESIGN.md §5 "The stock book") — a plugin's kind names the stock its card is printed on; the window reads
// it off the realm's definition when Make a card deals one, and ICE is never handed it.
describe("the window reads a kind's card (CF)", () => {
  it("carries the row's card on the realm's type definition, and hands ICE's defineObject none of it", () => {
    const pane = kindRow("carded", { card: { stock: "low-iron" } });
    buildObjectType(pane.row, pane.binding);
    expect(typeDefinition(pane.row.type)?.card).toEqual({ stock: "low-iron" });
    expect(Object.hasOwn(handedFor(pane.row.type) ?? {}, "card")).toBe(false);
  });

  it("carries none for a kind that names no stock, and none for a faceless row: both are printed on the house paper", () => {
    const plain = kindRow("uncarded");
    buildObjectType(plain.row, plain.binding);
    expect(Object.hasOwn(typeDefinition(plain.row.type) ?? {}, "card")).toBe(false);
    const unbound = kindRow("unbound-carded", { card: { stock: "sage" } });
    buildFacelessObjectType(unbound.row);
    expect(typeDefinition(unbound.row.type)?.face).toBe("faceless");
    expect(Object.hasOwn(typeDefinition(unbound.row.type) ?? {}, "card")).toBe(false);
  });
});
