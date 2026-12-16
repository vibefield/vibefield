// THE ESSENTIAL PACK IN THE HOST (MK-S1, 2026-12-16; DK-8, DK-D14) — VibeField's own pack (`plugins/essential`, through
// `@vibefield/plugin-sdk/desk` alone), read by the host as any plugin is: its record, and the exports its rows name
// (`objectBindingsFrom`). Five objects. Four the ENGINE draws (the image, the note, the whiteboard, the mini mat): for those the
// host makes no type, it takes ICE's own, which every desk registers whether or not a pack was read, and lays the pack's half
// beside it (`typeDefinition`: its agent row and its handlers). The fifth, the comment pad, is a kind of the pack's own,
// compiled through `defineObject` exactly as ICE compiles a built-in (K-L2): the desk's catalog finds the kind by its OBJECT,
// places it, hangs it on no hook, and carries its DECLARED halves — its driver, its sheet (the text part the desk lends its one
// editor) and its menu. Then the whole road a line of text takes, on a REAL engine and document: the sheet the compiled object
// declares, its driver the one it declares, a draft written and landed as ONE transaction through the document's writer's
// gate — and one undo step takes the line back.
//
// IK (2026-11-25): the pad's writing is the KIT'S (ICE I60 — `inkPart`, `inkTyping`, `inkActs`), its words keep their
// MARKS (`ink`: the text, its seeds and its marks, one cell): the words bar's acts — Pen, Highlight, Strike, Underline,
// Clear — each ONE undoable step on the cell through `ops.runMenuAction`, an open draft landed first as its own; a word
// typed inside a highlight, and over one, keeps it; a copy lifts the words with their marks and a paste lays them back;
// a typing with its marks undone in one step.
import {
  defineQuery,
  Not,
  Position,
  PrefabId,
  Size,
  Specimen,
  type WidgetType,
} from "@vibecook/ice";
import {
  CONTAINABLE,
  DESK_OBJECT,
  driversOf,
  type EditorLease,
  highlightOf,
  hostOf,
  INK_ACTS,
  inkOf,
  type ObjectDomHost,
  objectKindOf,
  penOf,
  strikeOf,
  underlineOf,
} from "@vibecook/ice/desk";
import { SHEET_PEN_ACT } from "@vibecook/ice/desk/kit";
import { BOARD_TYPE, MINIMAT_TYPE, NOTE_TYPE, PHOTO_TYPE } from "@vibecook/ice/desk/objects";
import {
  agentFaceHasHandler,
  ENGINE_OBJECTS,
  ESSENTIAL_OBJECTS,
  ESSENTIAL_PACK,
  isEngineObject,
  type ObjectContribution,
  type ObjectIntent,
  type ObjectIntentAnswer,
  type PluginManifestV1,
  type PluginRecord,
} from "@vibefield/contracts";
import * as browserPane from "@vibefield/plugin-browser-pane";
import * as pad from "@vibefield/plugin-essential";
import { engineObject, isEngineBinding } from "@vibefield/plugin-sdk/desk";
import { describe, expect, it } from "vitest";
import { agentHalfOf } from "../src/field/desk/agent/agent-half";
import { createDeskApplier } from "../src/field/desk/agent/applier";
import { capabilityTypes } from "../src/field/desk/desk-capabilities";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { ENGINE_OBJECT_NAMES, objectWords } from "../src/field/desk/desk-object-words";
import { FIELD_DESK_OBJECTS } from "../src/field/desk/desk-objects";
import { packOfHung } from "../src/field/desk/pack-groups";
import {
  buildDevRegistry,
  buildRegistry,
  createFieldEngine,
  loadDevBundledPlugins,
} from "../src/field-engine";
import { type RendererLogger, setRendererLogger } from "../src/logging";
import {
  engineObjectType,
  objectBindingsFrom,
  typeDefinition,
} from "../src/plugin-host/build-widget";

const { COMMENT_PAD_PART, COMMENT_PAD_TYPE, essentialManifest } = pad;
const rows = essentialManifest.contributes?.objects ?? [];
const bindings = () => objectBindingsFrom(pad, rows);

/** The registry a dev run builds with the pack: the host's own reading of its module, as the dev fallback reads it. */
const withPad = () =>
  buildRegistry({
    generation: -1,
    staged: [],
    bundled: [
      { manifest: essentialManifest, mod: pad.essentialRenderer, objectBindings: bindings() },
    ],
  });

/** The pack as fieldd publishes it: its record (the renderer's registration authority), staged with the module's halves. */
const stagedPack = () =>
  buildRegistry({
    generation: 1,
    staged: [
      {
        record: {
          id: essentialManifest.id,
          title: essentialManifest.title,
          version: essentialManifest.version,
          enabled: true,
          contributions: { objects: rows, behaviors: [] },
        } as unknown as PluginRecord,
        module: { pluginId: essentialManifest.id } as never,
        activation: { state: "active", behaviors: new Map() },
        objectBindings: bindings(),
      },
    ],
    bundled: [],
  });

/** A desk with NO Essential record: only the browser pane's plugin was read. */
const withoutPack = () =>
  buildRegistry({
    generation: -1,
    staged: [],
    bundled: [
      {
        manifest: browserPane.browserPaneManifest,
        mod: browserPane.browserPaneRenderer,
        objectBindings: objectBindingsFrom(
          browserPane,
          browserPane.browserPaneManifest.contributes?.objects ?? [],
        ),
      },
    ],
  });

const QUIET: RendererLogger = {
  child: () => QUIET,
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  isLevelEnabled: () => false,
};

/** ICE's own object for an engine type, as every desk registers it. */
const engineOf = (type: string): WidgetType => {
  const object = FIELD_DESK_OBJECTS.find((candidate) => candidate.type === type);
  if (object === undefined) throw new Error(`the desk registers no ${type}`);
  return object;
};

const engineRows = (): ObjectContribution[] => rows.filter((row) => isEngineObject(row.type));

const objectsQ = defineQuery([Position, Size, PrefabId, Not(Specimen)]);

/**
 * A pad on a REAL engine and document, written as the desk writes it: the driver the compiled object DECLARES, made on the
 * kind host; the sheet its DOM half DECLARES, over an editor that does what the platform's field does (its words, its caret
 * after an input, the field written by a paste).
 */
function padDesk(text = "") {
  const registry = withPad();
  const widget = registry.allWidgets().get(COMMENT_PAD_TYPE);
  if (widget === undefined) throw new Error("the pad is not registered");
  const ce = createFieldEngine(registry);
  ce.docs.create();
  // laid outside the undo stack: every step these rows undo is the pad's writing
  ce.ops.spawnWidget(COMMENT_PAD_TYPE, {
    x: 0,
    y: 0,
    w: 220,
    h: 280,
    props: { text },
    undoable: false,
  });
  ce.world.sync();
  let padEntity: number | undefined;
  ce.world.query(objectsQ).each((batch) => {
    for (const row of batch) {
      const e = batch.entity(row);
      if (ce.world.get(e, PrefabId)?.id === COMMENT_PAD_TYPE) padEntity = e as number;
    }
  });
  if (padEntity === undefined) throw new Error("no pad was laid");
  const e = padEntity as never;
  const isPad = (x: unknown) => ce.world.get(x as never, PrefabId)?.id === COMMENT_PAD_TYPE;
  const driver = driversOf(widget)?.({
    world: ce.world,
    docs: ce.docs,
    local: undefined,
    look: () => undefined,
    isKind: isPad,
    kind: () => undefined,
    provides: () => undefined,
    geometryOf: () => undefined,
    heldToWorld: () => undefined,
    hand: () => undefined,
    refused: () => {},
    wake: () => {},
  } as never);
  let lent: EditorLease | undefined;
  const element = { selectionStart: 0, selectionEnd: 0, value: "" };
  const editor = {
    element,
    lend: (lease: EditorLease, index?: number) => {
      lent = lease;
      element.value = lease.value() ?? element.value;
      element.selectionStart = index ?? element.value.length;
      element.selectionEnd = element.selectionStart;
    },
    release: () => {
      const l = lent;
      lent = undefined;
      l?.ended();
    },
    lease: () => lent,
    write: (words: string, from: number, to: number) => {
      element.value = element.value.slice(0, from) + words + element.value.slice(to);
      element.selectionStart = from + words.length;
      element.selectionEnd = element.selectionStart;
      return true;
    },
    blur: () => {},
    follow: () => {},
    placement: () => null,
    command: async () => false,
    dispose: () => {},
  };
  const parts = hostOf(widget)?.text?.({
    container: {},
    world: ce.world,
    docs: ce.docs,
    use: () => undefined,
    editor,
    object: widget,
    driver,
    look: () => undefined,
    geometryOf: () => undefined,
    hand: () => undefined,
    heldToWorld: () => undefined,
    wake: () => {},
  } as unknown as ObjectDomHost);
  const sheet = parts?.[0] as pad.PadSheet | undefined;
  if (sheet === undefined) throw new Error("the pad declares no sheet");
  const inkCell = widget.groups.find((g) => g.name === "ink")?.component;
  if (inkCell === undefined) throw new Error("no ink cell");
  /** The pad's cell as the document holds it. */
  const cell = () =>
    (ce.world.get(e, inkCell) as { text: string; seeds: string; marks: string } | undefined) ?? {
      text: "",
      seeds: "",
      marks: "",
    };
  /** The marks the cell holds over [from, to), each field read by `read`. */
  const marks = (from: number, to: number, read: (m: number) => number) =>
    inkOf(cell(), 0).marks.slice(from, to).map(read);
  /** The lease the sheet took on the pad (the editor lent at `index`). */
  const lease = (index?: number): EditorLease => {
    expect(sheet.focus(e, index)).toBe(true);
    if (lent === undefined) throw new Error("the sheet took no lease");
    return lent;
  };
  /** What the platform does with a key or an IME commit: the field's words, the caret where the edit ends, then the input. */
  const type = (l: EditorLease, value: string, caret = value.length) => {
    element.value = value;
    element.selectionStart = caret;
    element.selectionEnd = caret;
    l.input(value);
  };
  /** Undo as ⌘Z does, the world shown the document (the bare engine projects at `sync`). */
  const undo = (): boolean => {
    const did = ce.docs.undo();
    ce.world.sync();
    return did;
  };
  return { ce, widget, e, sheet, editor, element, cell, marks, lease, type, undo, isPad };
}

/**
 * THE ACTS' ONE DOOR in these rows: an act run on the pad's words, and what an act shows for them (the words bar's state —
 * a choice's `chosen`, a toggle's `pressed`), as the desk's anchor reads them. ICE's menu-act shape moves once before its
 * release (`chosen` → a choice's `current`, `pressed` into the act's state, `runMenuAction`'s arguments): only this changes.
 */
function actsOn(p: ReturnType<typeof padDesk>) {
  const def = (id: string) => {
    const act = p.widget.menu.find((a) => a.id === id);
    if (act === undefined) throw new Error(`the pad offers no act ${id}`);
    return act;
  };
  const ctx = (from: number, to: number) => ({
    world: p.ce.world,
    entities: [p.e],
    props: (x: never) => propsOf(p, x),
    range: { entity: p.e, from, to },
  });
  return {
    // I62's call: the choice TAKEN as `{ id }`, the words as the options' range
    run: (id: string, from: number, to: number, choice?: string): boolean =>
      p.ce.ops.runMenuAction(id, choice === undefined ? undefined : { id: choice }, {
        range: { entity: p.e, from, to },
      }),
    // what the act says of the words now: its `current` choice (I62's `choices(ctx)`), a toggle's `pressed` (its `state`)
    state: (id: string, from: number, to: number) => {
      const act = def(id);
      const c = ctx(from, to) as never;
      return {
        current: act.choices?.(c)?.find((choice) => choice.current === true)?.id,
        pressed: act.state?.(c)?.pressed,
      };
    },
  };
}

/** A pad's props as an act reads them: every group's cell, flat. */
function propsOf(p: ReturnType<typeof padDesk>, e: never): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const g of p.widget.groups)
    Object.assign(out, (p.ce.world.get(e, g.component) as object | undefined) ?? {});
  return out;
}

let serial = 0;
/** An agent's intent, as fieldd hands it to the window. */
const intent = (rest: Record<string, unknown>): ObjectIntent => {
  serial += 1;
  return {
    intent: `pack${serial}`,
    run: "run-1",
    handle: "claude·2",
    expiresAt: Number.MAX_SAFE_INTEGER,
    ...rest,
  } as ObjectIntent;
};

describe("the pack's five objects, through the dev fallback and through a staged record (MK-S1)", () => {
  it("are the image, the note, the comment pad, the whiteboard and the mini mat, each under the type it was stored as before the pack", () => {
    expect(essentialManifest.id).toBe(ESSENTIAL_PACK);
    expect(rows.map((row) => row.type)).toEqual([
      PHOTO_TYPE,
      NOTE_TYPE,
      COMMENT_PAD_TYPE,
      BOARD_TYPE,
      MINIMAT_TYPE,
    ]);
    expect(rows.map((row) => row.type).sort()).toEqual([...ESSENTIAL_OBJECTS].sort());
  });

  it("the dev fallback loads the pack, every row bound: the engine's four by their halves, the pad by its kind", async () => {
    const essential = (await loadDevBundledPlugins()).find(
      (plugin) => plugin.manifest.id === ESSENTIAL_PACK,
    );
    for (const type of ENGINE_OBJECTS)
      expect(isEngineBinding(essential?.objectBindings?.get(type)), type).toBe(true);
    expect(essential?.objectBindings?.get(COMMENT_PAD_TYPE)).toBe(pad.commentPad);
  });

  it.each([
    ["the dev fallback", () => buildDevRegistry()],
    ["a staged record", async () => stagedPack()],
  ] as const)(
    "%s registers all five under the pack, the engine's four as ICE's own objects",
    async (_how, make) => {
      const registry = await make();
      for (const row of rows) expect(registry.ownerOf(row.type), row.type).toBe(ESSENTIAL_PACK);
      const widgets = registry.plugin(ESSENTIAL_PACK)?.widgets;
      // no type made for them: the very objects the engine registered
      for (const type of ENGINE_OBJECTS) expect(widgets?.get(type), type).toBe(engineOf(type));
      // WO mend B2 (2026-11-28): the pad's kind scoped to its own objects, made over the plugin's kind as its prototype
      expect(Object.getPrototypeOf(objectKindOf(widgets?.get(COMMENT_PAD_TYPE)))).toBe(
        pad.commentPad.kind,
      );
    },
  );

  it("lays each engine object's half beside its type: the window reads it as it reads a plugin's kind", () => {
    stagedPack();
    for (const row of engineRows()) {
      const definition = typeDefinition(row.type);
      expect(definition, row.type).toMatchObject({
        face: "kind",
        schemaVersion: engineOf(row.type).version,
        agent: row.agent,
      });
      expect(isEngineBinding(definition?.binding), row.type).toBe(true);
      expect(agentHalfOf(row.type), row.type).toBe(definition?.binding?.agent);
    }
  });

  it("lists an engine's type with the engine ONCE (ICE refuses a type listed twice), and its pack marker once", () => {
    const registry = withPad();
    const ce = createFieldEngine(registry);
    for (const type of ENGINE_OBJECTS) expect(ce.catalog.widget(type), type).toBe(engineOf(type));
    const types = capabilityTypes(registry, null);
    expect(types).toHaveLength(new Set(types).size);
    expect(types).toEqual(expect.arrayContaining([...ESSENTIAL_OBJECTS]));
    ce.dispose();
  });
});

describe("the engine's rows are pinned to ICE's own objects (MK-S1)", () => {
  it("name ICE's own types, in contracts' order", () => {
    expect([...ENGINE_OBJECTS]).toEqual([PHOTO_TYPE, NOTE_TYPE, BOARD_TYPE, MINIMAT_TYPE]);
    expect([pad.IMAGE_TYPE, pad.NOTE_TYPE, pad.WHITEBOARD_TYPE, pad.MINI_MAT_TYPE]).toEqual([
      ...ENGINE_OBJECTS,
    ]);
  });

  it.each(ENGINE_OBJECTS.map((type) => [type] as const))(
    "%s: its row says the engine's version and size, and declares nothing the engine declares",
    (type) => {
      const row = rows.find((candidate) => candidate.type === type);
      const object = engineOf(type);
      expect(row?.schemaVersion).toBe(object.version);
      expect(row?.size).toEqual(object.defaultSize);
      expect(row?.props).toEqual({});
      expect(row?.tray).toBeUndefined();
    },
  );

  it.each(ENGINE_OBJECTS.map((type) => [type] as const))(
    "%s: its handlers and its declaration agree, both ways",
    (type) => {
      const row = rows.find((candidate) => candidate.type === type);
      const binding = bindings().get(type);
      if (row?.agent === undefined || !isEngineBinding(binding))
        throw new Error(`${type}: no agent row or no engine half`);
      const half = binding.agent;
      const tools = row.agent.tools;
      expect(Object.keys(half.read ?? {}).sort()).toEqual(
        tools
          .filter((tool) => tool.readOnly)
          .map((tool) => tool.name)
          .sort(),
      );
      expect(Object.keys(half.act ?? {}).sort()).toEqual(
        tools
          .filter((tool) => !tool.readOnly)
          .map((tool) => tool.name)
          .sort(),
      );
      expect(Object.keys(half.faces ?? {}).sort()).toEqual(
        row.agent.faces
          .filter(agentFaceHasHandler)
          .map((face) => face.id)
          .sort(),
      );
    },
  );

  it("refuses, by name, a binding that is a kind or that binds another engine object", () => {
    const note = rows.find((row) => row.type === NOTE_TYPE);
    if (note === undefined) throw new Error("no note row");
    expect(() => engineObjectType(note, pad.commentPad)).toThrow(
      /is a kind, and the engine draws this object/,
    );
    expect(() => engineObjectType(note, engineObject(BOARD_TYPE, { summary: () => ({}) }))).toThrow(
      /binds the engine's desk\.board/,
    );
  });

  it("refuses WHOLE a plugin other than the Essential pack that declares an engine object; the desk still draws the type", () => {
    setRendererLogger(QUIET); // the refusal is said, as it should be
    const note = rows.find((row) => row.type === NOTE_TYPE);
    if (note === undefined) throw new Error("no note row");
    const { picture: _picture, ...pack } = essentialManifest;
    const rogue: PluginManifestV1 = {
      ...pack,
      id: "example.rogue",
      title: "Rogue",
      activation: [],
      contributes: { objects: [note] },
    };
    const registry = buildRegistry({
      generation: -1,
      staged: [],
      bundled: [
        {
          manifest: rogue,
          mod: pad.essentialRenderer,
          objectBindings: new Map([[NOTE_TYPE, pad.note]]),
        },
      ],
    });
    expect(registry.plugin(rogue.id)).toBeUndefined();
    expect(registry.ownerOf(NOTE_TYPE)).toBeUndefined();
    const ce = createFieldEngine(registry);
    expect(ce.catalog.widget(NOTE_TYPE)).toBe(engineOf(NOTE_TYPE));
    ce.dispose();
  });
});

describe("a desk with NO Essential record (fieldd away, the pack not read)", () => {
  it("still registers the engine's four, so a board's notes draw, each called by its own name", () => {
    const registry = withoutPack();
    expect(registry.plugin(ESSENTIAL_PACK)).toBeUndefined();
    const ce = createFieldEngine(registry);
    for (const type of ENGINE_OBJECTS) {
      expect(ce.catalog.widget(type), type).toBe(engineOf(type));
      expect(objectKindOf(ce.catalog.widget(type)), type).toBeDefined();
      const words = objectWords(type, { snapshot: null, off: new Set(), faults: [], kinded: true });
      expect(words.label).toBe(ENGINE_OBJECT_NAMES[type]);
    }
    ce.docs.create();
    ce.ops.spawnWidget(NOTE_TYPE, {
      x: 0,
      y: 0,
      w: 200,
      h: 200,
      props: { text: "kept" },
      undoable: false,
    });
    ce.world.sync();
    const notes: string[] = [];
    ce.world.query(objectsQ).each((batch) => {
      for (const row of batch) {
        const id = ce.world.get(batch.entity(row), PrefabId)?.id;
        if (id === NOTE_TYPE) notes.push(id);
      }
    });
    expect(notes).toEqual([NOTE_TYPE]);
    ce.dispose();
  });

  it("names them as their pack's rows do, and hangs what it hangs of them as the Essential pack's", () => {
    for (const row of engineRows())
      expect(ENGINE_OBJECT_NAMES[row.type as keyof typeof ENGINE_OBJECT_NAMES]).toBe(row.title);
    for (const type of ENGINE_OBJECTS)
      expect(packOfHung(type, engineOf(type).tray?.category), type).toBe(ESSENTIAL_PACK);
  });
});

describe("a note drawn and worked by an agent, through the pack's half alone (MK-S1)", () => {
  function deskWithPack() {
    const ce = createFieldEngine(stagedPack());
    ce.docs.create();
    ce.step(1);
    const desk = {
      engine: ce,
      handle: {} as never,
      generation: 1,
      mount: 0,
      theme: "light",
      docId: "doc-1",
    } as MountedDesk;
    const applier = createDeskApplier(desk, { onCanvas: () => true, handOn: () => false });
    const ok = (rest: Record<string, unknown>) => {
      const answer: ObjectIntentAnswer = applier.apply(intent(rest));
      if (!answer.ok) throw new Error(`refused: ${answer.fact}: ${answer.text}`);
      return answer;
    };
    return { ce, applier, ok };
  }

  it("an agent lays a note drawn by the engine's kind, writes it with the pack's tool and reads it back", () => {
    const { ce, ok } = deskWithPack();
    const key = (ok({ op: "place", kind: NOTE_TYPE, props: {} }).value as { key: string }).key;
    expect(objectKindOf(ce.catalog.widget(NOTE_TYPE))).toBeDefined();
    ok({ op: "act", key, tool: "write_text", doing: "writing", input: { text: "from the pack" } });
    expect(ok({ op: "read", key, tool: "read_text", input: {} }).value).toEqual({
      text: "from the pack",
    });
    ce.dispose();
  });

  it("takes whether one is placeable, and where its title is kept, from its pack's row", () => {
    const { ce, applier, ok } = deskWithPack();
    const image = applier.apply(intent({ op: "place", kind: PHOTO_TYPE, props: {} }));
    expect(image).toMatchObject({
      ok: false,
      fact: "needs-you",
      text: "An image is made from a picture. The user has to place it.",
    });
    const key = (
      ok({ op: "place", kind: MINIMAT_TYPE, props: {}, title: "Inbox" }).value as {
        key: string;
      }
    ).key;
    expect((ok({ op: "open", key }).value as { now: Record<string, unknown> }).now).toMatchObject({
      name: "Inbox",
    });
    ce.dispose();
  });
});

describe("the host compiles VibeField's comment pad as ICE compiles a built-in (K-L2)", () => {
  it("reads the export the row names, and the desk finds the kind by its OBJECT", () => {
    const widget = withPad().allWidgets().get(COMMENT_PAD_TYPE);
    // WO mend B2 (2026-11-28): the host hands ICE the kind scoped to its own objects (plugin-host/kind-homes.ts),
    // made over the plugin's kind as its prototype: the desk finds the plugin's kind under it
    expect(Object.getPrototypeOf(objectKindOf(widget))).toBe(pad.commentPad.kind);
    expect(widget?.stratum).toBe("things");
    expect(widget?.defaultSize).toEqual({ w: 220, h: 280 });
  });

  it("hangs it on no hook (Comment is its door), lays it on the desk and lets it into a mini mat by what it provides", () => {
    const widget = withPad().allWidgets().get(COMMENT_PAD_TYPE);
    expect(widget?.tray).toBeUndefined();
    expect(widget?.provides).toEqual([COMMENT_PAD_TYPE, DESK_OBJECT, CONTAINABLE]);
    const ce = createFieldEngine(withPad());
    expect(ce.catalog.placementFor(ce.catalog.rootCanvas.id).has(COMMENT_PAD_TYPE)).toBe(true);
    ce.dispose();
  });

  it("is a PRODUCT plugin: a dev run with no staged artifact registers it from the dev-bundled set, its kind bound", async () => {
    const widget = (await buildDevRegistry()).allWidgets().get(COMMENT_PAD_TYPE);
    // WO mend B2 (2026-11-28): the host hands ICE the kind scoped to its own objects (plugin-host/kind-homes.ts),
    // made over the plugin's kind as its prototype: the desk finds the plugin's kind under it
    expect(Object.getPrototypeOf(objectKindOf(widget))).toBe(pad.commentPad.kind);
  });

  it("compiles its writing as ONE cell (`ink`: the text, its seeds and its marks) and carries its DECLARED halves: its driver, its sheet and the words' acts", () => {
    const widget = withPad().allWidgets().get(COMMENT_PAD_TYPE);
    const ink = widget?.groups.find((g) => g.name === "ink");
    expect(Object.keys(ink?.fields ?? {}).sort()).toEqual(["marks", "seeds", "text"]);
    // WO mend A5 (2026-11-28): the host hands ICE the declared driver behind its own door (kind-homes.ts,
    // `kindDriversFor`), so the driver is handed the document as a kind is (kind-docs.ts); the pad's own driver at work
    // on a real document is the typing rows' below
    expect(typeof driversOf(widget)).toBe("function");
    expect(driversOf(widget)).not.toBe(pad.padDriver);
    expect(typeof hostOf(widget)?.text).toBe("function");
    // the sheet's own pen, on the object; then the words' acts
    expect(widget?.menu.map((a) => [a.id, a.on])).toEqual([
      [SHEET_PEN_ACT, undefined],
      ...Object.values(INK_ACTS).map((id) => [id, "words"]),
    ]);
    expect(widget?.openable).toBe(false); // a pad is written in place, never picked up to be set
  });

  it("takes a LINE OF TEXT on a real document: its declared sheet leases the editor, the draft lands as ONE transaction, and one undo takes it back", () => {
    const p = padDesk();
    expect(p.sheet.part).toBe(COMMENT_PAD_PART);
    const lease = p.lease();
    expect(lease.value()).toBe("");
    for (const typed of ["a", "a l", "a line of text"]) p.type(lease, typed);
    expect(p.cell().text).toBe(""); // the document has not moved — the draft is the kit's, drawn by the pad
    lease.idle(); // the typing's end: ONE transaction
    expect(p.cell().text).toBe("a line of text");
    expect(lease.value()).toBe("a line of text");
    expect(p.undo()).toBe(true); // one undo step takes the whole line back, never a keystroke
    expect(p.cell().text).toBe("");
    p.ce.dispose();
  });

  it("a pad stored before the marks reads unmarked: its cell projects with the marks' default", () => {
    const p = padDesk("one two");
    expect(p.cell()).toMatchObject({ text: "one two", marks: "" });
    expect(actsOn(p).state(INK_ACTS.highlight, 4, 7).current).toBe("none");
    p.ce.dispose();
  });
});

describe("the pad's words take the desk's marks (IK — the words bar's acts, ICE I60)", () => {
  it("each act is ONE undoable step on the cell — a pen, a highlighter, None, Strike and Underline as toggles, Clear — and its state is the words' own", () => {
    const p = padDesk("one two three");
    const acts = actsOn(p);
    // nothing marked: the sheet's own pen, no highlighter, the toggles off
    expect(acts.state(INK_ACTS.pen, 4, 7).current).toBe("ball");
    expect(acts.state(INK_ACTS.highlight, 4, 7).current).toBe("none");
    expect(acts.state(INK_ACTS.strike, 4, 7).pressed).toBe(false);
    expect(acts.run(INK_ACTS.highlight, 4, 7, "yellow")).toBe(true);
    expect(p.marks(4, 7, highlightOf)).toEqual([1, 1, 1]);
    expect(acts.state(INK_ACTS.highlight, 4, 7).current).toBe("yellow");
    expect(acts.run(INK_ACTS.pen, 4, 7, "red")).toBe(true);
    expect(p.marks(4, 7, penOf)).toEqual([4, 4, 4]); // red: PENS' fourth
    expect(acts.state(INK_ACTS.pen, 4, 7).current).toBe("red");
    expect(acts.run(INK_ACTS.strike, 0, 3)).toBe(true);
    expect(p.marks(0, 3, strikeOf)).toEqual([1, 1, 1]);
    expect(acts.state(INK_ACTS.strike, 0, 3).pressed).toBe(true);
    expect(acts.run(INK_ACTS.strike, 0, 3)).toBe(true); // pressed again: lifted
    expect(p.marks(0, 3, strikeOf)).toEqual([0, 0, 0]);
    expect(acts.run(INK_ACTS.underline, 8, 13)).toBe(true);
    expect(p.marks(8, 13, underlineOf)).toEqual([1, 1, 1, 1, 1]);
    expect(acts.run(INK_ACTS.highlight, 4, 7, "none")).toBe(true);
    expect(p.marks(4, 7, highlightOf)).toEqual([0, 0, 0]);
    expect(acts.run(INK_ACTS.clear, 0, 13)).toBe(true);
    expect(p.cell()).toMatchObject({ text: "one two three", marks: "" });
    // seven acts that moved something: seven steps, the words as they were at the end of them
    let undos = 0;
    while (p.undo()) undos += 1;
    expect(undos).toBe(7);
    expect(p.cell()).toMatchObject({ text: "one two three", marks: "" });
    p.ce.dispose();
  });

  it("an act on a pad with an OPEN draft lands the draft first — its own step — then marks the draft's words; the editor stays on it", () => {
    const p = padDesk("one two");
    const lease = p.lease();
    p.type(lease, "one two three");
    expect(p.cell().text).toBe("one two"); // the draft is open
    expect(actsOn(p).run(INK_ACTS.underline, 8, 13)).toBe(true); // "three", in the draft
    expect(p.cell().text).toBe("one two three");
    expect(p.marks(8, 13, underlineOf)).toEqual([1, 1, 1, 1, 1]);
    expect(p.sheet.editing()).toBe(p.e);
    expect(p.undo()).toBe(true); // the mark
    expect(p.cell()).toMatchObject({ text: "one two three", marks: "" });
    expect(p.undo()).toBe(true); // the draft
    expect(p.cell().text).toBe("one two");
    p.ce.dispose();
  });

  it("a word TYPED inside a highlight takes it, and one typed OVER highlighted words keeps it for the whole word; the typing with its marks lands as ONE step", () => {
    const p = padDesk("one two three");
    expect(actsOn(p).run(INK_ACTS.highlight, 4, 7, "green")).toBe(true);
    const lease = p.lease();
    p.type(lease, "one twXo three", 7); // a letter typed inside the highlighted "two"
    // "twXo" typed over as "Mon": the selection replaced by its first letter, then two more at its end
    p.type(lease, "one M three", 5);
    p.type(lease, "one Mo three", 6);
    p.type(lease, "one Mon three", 7);
    lease.idle();
    expect(p.cell().text).toBe("one Mon three");
    expect(p.marks(4, 7, highlightOf)).toEqual([2, 2, 2]); // green: the second
    expect(p.marks(0, 4, highlightOf)).toEqual([0, 0, 0, 0]);
    expect(p.undo()).toBe(true); // the typing, words and marks in one step
    expect(p.cell().text).toBe("one two three");
    expect(p.marks(4, 7, highlightOf)).toEqual([2, 2, 2]);
    p.ce.dispose();
  });

  it("a COPY lifts the words with their marks, and a PASTE lays them back marked — in a fresh hand, landed with the typing", () => {
    const p = padDesk("one two");
    expect(actsOn(p).run(INK_ACTS.strike, 4, 7)).toBe(true);
    const lease = p.lease();
    const lifted = lease.lift?.(4, 7);
    expect(lifted?.text).toBe("two");
    expect(lifted?.html).toContain("<s>two</s>");
    const piece = lifted?.piece;
    if (piece === undefined) throw new Error("the copy carried no piece");
    // pasted at the end, after a space: the piece's words and their strike
    p.type(lease, "one two ");
    expect(lease.lay?.({ text: "two", piece }, 8, 8)).toBe(true);
    expect(p.element.value).toBe("one two two");
    lease.idle();
    expect(p.cell().text).toBe("one two two");
    expect(p.marks(8, 11, strikeOf)).toEqual([1, 1, 1]);
    const seeds = inkOf(p.cell(), 0).seeds;
    expect(seeds.slice(8, 11)).not.toEqual(seeds.slice(4, 7)); // a fresh hand, never the copied letters' own
    p.ce.dispose();
  });
});
