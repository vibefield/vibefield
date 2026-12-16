// PT-2 — THE LIVE FACE'S GATE (surfaces/live/live-gate.ts; ruling 3): the HOST decides, by the OBJECT a face's durable key names —
// its entity, its type, the plugin that contributes it, that plugin's effective capabilities — never by a kind's spec. On a REAL
// engine and document: the browser pane (granted `surface.attach` + `surface.browser`) opens; the comment pad (granted neither) is
// refused in the plugin door's own words, and so is a note, its pack's since MK-S1 (2026-12-16); a note on a desk with no
// pack read and an unknown key open nothing; a staged plugin's grants are its record's. PT-S2 — the scopes are the SOURCE's: the simulator's object (granted `surface.attach` + `surface.simulator`, its
// manifest's since item 569) opens a bound Simulator and no page; the pane opens no Simulator.
import {
  defineQuery,
  Not,
  Position,
  PrefabId,
  Size,
  Specimen,
  type WidgetType,
} from "@vibecook/ice";
import { LIVE_PAGE_SCOPES } from "@vibefield/contracts";
import * as pane from "@vibefield/plugin-browser-pane";
import * as pad from "@vibefield/plugin-essential";
import type { RegisteredPlugin } from "@vibefield/plugin-runtime";
import * as phone from "@vibefield/plugin-simulator";
import { describe, expect, it } from "vitest";
import { buildRegistry, createFieldEngine } from "../src/field-engine";
import { objectBindingsFrom } from "../src/plugin-host/build-widget";
import {
  createLiveGate,
  grantsOf,
  LIVE_FACE_SCOPES,
  SIMULATOR_SCOPES,
} from "../src/surfaces/live/live-gate";

const objectsQ = defineQuery([Position, Size, PrefabId, Not(Specimen)]);

/** The board, with the Essential pack read (the product's) or without it (fieldd away). */
function board(withPack = true) {
  const essential = {
    manifest: pad.essentialManifest,
    mod: pad.essentialRenderer,
    objectBindings: objectBindingsFrom(pad, pad.essentialManifest.contributes?.objects ?? []),
  };
  const registry = buildRegistry({
    generation: -1,
    staged: [],
    bundled: [
      {
        manifest: pane.browserPaneManifest,
        mod: pane.browserPaneRenderer,
        objectBindings: objectBindingsFrom(
          pane,
          pane.browserPaneManifest.contributes?.objects ?? [],
        ),
      },
      ...(withPack ? [essential] : []),
      {
        manifest: phone.simulatorManifest,
        mod: phone.simulatorRenderer,
        objectBindings: objectBindingsFrom(
          phone,
          phone.simulatorManifest.contributes?.objects ?? [],
        ),
      },
    ],
  });
  const ce = createFieldEngine(registry);
  ce.docs.create();
  ce.ops.spawnWidget(pane.BROWSER_PANE_TYPE, { x: 0, y: 0, ...pane.PANE_SIZE, props: {} });
  if (withPack)
    ce.ops.spawnWidget(pad.COMMENT_PAD_TYPE, { x: 900, y: 0, w: 220, h: 280, props: {} });
  ce.ops.spawnWidget(phone.SIMULATOR_TYPE, { x: 1400, y: 0, ...phone.PHONE_SIZE, props: {} });
  ce.ops.spawnWidget("desk.note", { x: 0, y: 700, w: 200, h: 200, props: {} });
  ce.world.sync();
  const keyOf = (type: string): string => {
    let key: string | undefined;
    ce.world.query(objectsQ).each((batch) => {
      for (const row of batch) {
        const e = batch.entity(row);
        if (ce.world.get(e, PrefabId)?.id === type)
          key = ce.docs.current()?.store.keyOf(e) as string | undefined;
      }
    });
    if (key === undefined) throw new Error(`no durable ${type}`);
    return key;
  };
  return { ce, registry, gate: createLiveGate({ engine: ce, registry }), keyOf };
}

describe("the live face's gate — the host's, by the object (ruling 3)", () => {
  it("opens the browser pane's face: its plugin is granted surface.attach and surface.browser", () => {
    const { ce, gate, keyOf } = board();
    expect(gate(keyOf(pane.BROWSER_PANE_TYPE))).toEqual({ type: "vibefield.browser-pane" });
    ce.dispose();
  });

  it("refuses an object whose plugin is not granted them — the plugin door's own words", () => {
    const { ce, gate, keyOf } = board();
    expect(gate(keyOf(pad.COMMENT_PAD_TYPE))).toEqual({
      refused: "FORBIDDEN_SCOPE: plugin vibefield.essential is not granted surface.attach",
    });
    ce.dispose();
  });

  it("refuses a note as its pack's (MK-S1): the Essential pack is granted no surface either", () => {
    const { ce, gate, keyOf } = board();
    expect(gate(keyOf("desk.note"))).toEqual({
      refused: "FORBIDDEN_SCOPE: plugin vibefield.essential is not granted surface.attach",
    });
    ce.dispose();
  });

  it("refuses a note on a desk with no pack read (no plugin's), and a key no object on the board holds", () => {
    const { ce, gate, keyOf } = board(false);
    expect(gate(keyOf("desk.note"))).toEqual({
      refused: "desk.note is no plugin's: it opens no page",
    });
    expect(gate("13918995204487956201-999")).toEqual({
      refused: "no object on this board holds this face",
    });
    ce.dispose();
  });

  it("reads a staged plugin's grants off its record, a bundled one's as its activation computes them", () => {
    const { ce, registry } = board();
    const bundled = registry.plugin(pane.BROWSER_PANE_TYPE);
    if (bundled === undefined) throw new Error("the pane is not registered");
    expect([...grantsOf(bundled)].sort()).toEqual(["surface.attach", "surface.browser"]);
    const staged = {
      record: { grantedCapabilities: ["surface.attach"] },
    } as unknown as RegisteredPlugin<WidgetType>;
    expect(grantsOf(staged)).toEqual(["surface.attach"]);
    ce.dispose();
  });

  it("PT-S2: the scopes are the SOURCE's — a page asks surface.attach + surface.browser (the default), a bound Simulator surface.attach + surface.simulator (item 569)", () => {
    expect(LIVE_FACE_SCOPES).toEqual({
      browser: ["surface.attach", "surface.browser"],
      "ios-simulator": ["surface.attach", "surface.simulator"],
    });
    expect(SIMULATOR_SCOPES).toEqual(["surface.attach", "surface.simulator"]);
    // item 581: the gate's two face sources are contracts' list, the one fieldd's canvas_place refuses by.
    // Corrected 2026-11-24 (item 581 overturned for the browser pane and the iOS Simulator): fieldd's door still reads
    // this list, and no longer refuses every kind under it: it lets an agent place the kinds contracts'
    // AGENT_PLACEABLE_LIVE names (the bundled iOS Simulator). The gate is unmoved: it asks the whole pair of every object
    expect(LIVE_FACE_SCOPES).toEqual({
      browser: LIVE_PAGE_SCOPES.browser,
      "ios-simulator": LIVE_PAGE_SCOPES["ios-simulator"],
    });
  });

  it("PT-S2; item 569: opens the device-bound Simulator — its plugin is granted surface.attach and surface.simulator — and no page of it; the pane opens no Simulator", () => {
    const { ce, registry, gate, keyOf } = board();
    const phoneKey = keyOf(phone.SIMULATOR_TYPE);
    const bundled = registry.plugin(phone.SIMULATOR_TYPE);
    if (bundled === undefined) throw new Error("the phone is not registered");
    expect([...grantsOf(bundled)].sort()).toEqual(["surface.attach", "surface.simulator"]);
    expect(gate(phoneKey, "ios-simulator")).toEqual({ type: "vibefield.simulator" });
    // asked as a page — the default — it is refused: the simulator scope grants no browser
    expect(gate(phoneKey)).toEqual({
      refused: "FORBIDDEN_SCOPE: plugin vibefield.simulator is not granted surface.browser",
    });
    // the pane's plugin is granted no simulator scope: its object opens no Simulator, whatever a spec says
    expect(gate(keyOf(pane.BROWSER_PANE_TYPE), "ios-simulator")).toEqual({
      refused: "FORBIDDEN_SCOPE: plugin vibefield.browser-pane is not granted surface.simulator",
    });
    // the comment pad is granted neither: refused at the first
    expect(gate(keyOf(pad.COMMENT_PAD_TYPE), "ios-simulator")).toEqual({
      refused: "FORBIDDEN_SCOPE: plugin vibefield.essential is not granted surface.attach",
    });
    ce.dispose();
  });
});
