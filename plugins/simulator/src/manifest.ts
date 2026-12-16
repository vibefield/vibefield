import type { PluginManifestV1 } from "@vibefield/contracts";
import {
  DEFAULT_MODEL,
  FINISH_ID_MAX,
  MODEL_ID_MAX,
  NEW_FINISH,
  PROP,
  SIMULATOR_BINDING_EXPORT,
  SIMULATOR_TRAVELS,
  SIMULATOR_TYPE,
  UNBOUND,
} from "./ids";
import { DEFAULT_PHONE, MM } from "./law";
import { SIMULATOR_FINISHES, SIMULATOR_PALETTE } from "./theme";

/** OB-D16 — the sticker's paint, from the finishes table (DESIGN.md §5.1): the body in its finish, the front in its ink. */
const FRONT_INK = {
  black: SIMULATOR_PALETTE.inkBlack.css,
  white: SIMULATOR_PALETTE.inkWhite.css,
} as const;
const STICKER_FINISH: Record<string, string> = Object.fromEntries(
  Object.entries(SIMULATOR_FINISHES).map(([id, finish]) => [id, finish.css]),
);
const STICKER_FRONT: Record<string, string> = Object.fromEntries(
  Object.entries(SIMULATOR_FINISHES).map(([id, finish]) => [id, FRONT_INK[finish.front]]),
);
const STICKER_FINISH_DEFAULT = SIMULATOR_FINISHES[DEFAULT_PHONE.finishes[0] ?? ""]?.css;
if (STICKER_FINISH_DEFAULT === undefined)
  throw new Error("the default phone's first finish is not in the finishes table");
if (!DEFAULT_PHONE.finishes.includes(NEW_FINISH))
  throw new Error(`a new phone's finish ${NEW_FINISH} is not one of the default model's own`);

/** Round to the hundredth of a world unit — a size as a document holds it. */
const hundredth = (v: number): number => Math.round(v * 100) / 100;

/** The phone's `Size`: the default model's body at the desk's one scale (law.ts `MM`) — a 17 Pro, 188.71 × 393.7. */
export const PHONE_SIZE = {
  w: hundredth(DEFAULT_PHONE.body.mm[0] * MM),
  h: hundredth(DEFAULT_PHONE.body.mm[1] * MM),
} as const;

/** How large a phone hangs on the pegboard, of its size (the notebook's and the calendar's specimens are ~160 tall). */
const HANG = 0.4;

/**
 * A canvas iPhone with a live, interactive CoreSimulator display.
 *
 * This manifest is the phone's DURABLE half: its `model` (the CoreSimulator device type it IS — a free string: Xcode's set
 * grows and drops, and an enum may only grow), its `finish` (one of its model's launch colours) and its `binding` (the device
 * it is bound to: a device type and a runtime, never a UDID — contracts' `LiveSurfaceIosSimulatorBindingV1`; empty, unbound);
 * its size — the default model's body — and NO angle: a phone is never turned; its interaction (selectable, carried by core's
 * drag on the desk's springs, never resized: a phone is its model's size); what it PROVIDES (it lies on the desk; it goes into
 * no mini mat yet — no chip); and its tray entry — a phone on a shelf, its specimen drawn by its own pass with its desk
 * state, bound to nothing: dark, the Apple logo in the middle (PK-4); it names no group on the pegboard, for an object hangs
 * with its pack (MK-S1), and the pack is this one object, so its picture's mat takes one column. Its CAPABILITIES (PT-S2; item 569):
 * `surface.attach` and `surface.simulator` — a bound device's own display, never another app's window: the desk's
 * `LIVE` service opens a Simulator only for an object whose plugin is granted both. The settings sheet reads compatible
 * models and installed runtimes from the host on demand.
 * WHERE IT LIVES (WO-5, 2026-11-27): on the desktop that made it. Its model and its finish travel with the board; its
 * binding stays on that Mac, in its own store (home.ts), and every other desktop draws the phone covered.
 * The code half is the export `binding.kind` names (object.ts). Emitted to
 * `vibefield.plugin.json` by `pnpm gen:manifest`.
 */
export const simulatorManifest: PluginManifestV1 = {
  manifestVersion: 1,
  id: SIMULATOR_TYPE,
  version: "0.1.0",
  title: "iOS Simulator",
  // decided 2026-11-19: a plugin that asks for no account says so, last in its own description
  description:
    "Run iPhones from Xcode on your desk: choose a model and an iOS version, then tap and type into them. No account needed.",
  // item 565 (2026-11-19): CoreSimulator is macOS's alone, so fieldd refuses this plugin elsewhere
  engines: { app: ">=0.0.0", contracts: "^0.1.0", platforms: ["darwin"] },
  entries: { renderer: "./dist/renderer.js" },
  activation: [`onObject:${SIMULATOR_TYPE}`],
  capabilities: ["surface.attach", "surface.simulator"],
  picture: { columns: 1 },
  contributes: {
    objects: [
      {
        type: SIMULATOR_TYPE,
        // item 572 (2026-11-19): the object is named as the plugin is
        title: "iOS Simulator",
        // MK-S1 (2026-12-16; DESIGN.md §9 "In packs"): what it is, to a person
        description:
          "An iPhone from Xcode that you tap and type into. Pick the model and iOS version.",
        schemaVersion: 1,
        size: { w: PHONE_SIZE.w, h: PHONE_SIZE.h },
        interaction: { selectable: true, movable: true, resizable: false, snap: "both" },
        // the SDK's DESK_OBJECT (test/manifest.test.ts holds it equal): it lies on the desk, by what it provides (K8a)
        provides: [SIMULATOR_TYPE, "desk.object"],
        // WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop", WO-D1 A and WO-D2 A): it lives on the
        // desktop that made it, and every other desktop draws its own body covered (kind.ts), naming that desktop. Its
        // model and finish travel with the board; its binding stays on its Mac, in that desktop's store (home.ts)
        lives: "where-made",
        elsewhere: "own",
        travels: [...SIMULATOR_TRAVELS],
        // the props in ONE cell: the model and its finish are each a desk edit, an undo step, and nothing writes one outside
        // the undo stack — no prop needs a cell of its own (the pane's url does, PT-3 ruling 9). WO-5 (2026-11-27): the
        // binding is declared here as before (an older build reads it off the board), and is kept in the desktop's store
        groups: {},
        props: {
          [PROP.model]: { kind: "string", default: DEFAULT_MODEL, maxLength: MODEL_ID_MAX },
          // PK-4 (2026-12-16): a new phone is silver; one already on a desk keeps the finish its cell holds (ids.ts)
          [PROP.finish]: { kind: "string", default: NEW_FINISH, maxLength: FINISH_ID_MAX },
          [PROP.binding]: {
            kind: "json",
            inner: {
              kind: "object",
              fields: { deviceType: { kind: "string" }, runtime: { kind: "string" } },
            },
            default: UNBOUND,
          },
        },
        // on the pegboard (ICE design-017 §8): a phone on a shelf, hung at its own aspect,
        // its specimen drawn with the kind's desk state (PK-4, 2026-12-16: its screen shows the logo the words' raster draws;
        // it opens no face and asks for no device)
        tray: {
          label: "iOS Simulator",
          order: 0,
          hang: {
            w: hundredth(PHONE_SIZE.w * HANG),
            h: hundredth(PHONE_SIZE.h * HANG),
            accessory: "shelf",
            pegs: [
              [-1, 0.5],
              [1, 0.5],
            ],
          },
          local: true,
        },
        // OB-D16 (2026-11-25): the likeness Godview's pane wears while an agent holds one, in its own finish (its art ships in assets/)
        sticker: {
          art: "./assets/sticker.svg",
          radius: 9,
          paint: [
            {
              prop: PROP.finish,
              slot: "--finish",
              values: STICKER_FINISH,
              fallback: STICKER_FINISH_DEFAULT,
            },
            {
              prop: PROP.finish,
              slot: "--front",
              values: STICKER_FRONT,
              fallback: FRONT_INK.black,
            },
          ],
        },
        // CF (2026-12-16; DESIGN.md §5 "The stock book"): its card is printed on cosmic, the 17 Pro's Cosmic Orange
        card: { stock: "cosmic" },
        binding: { kind: SIMULATOR_BINDING_EXPORT },
        // The plugin supplies the summary. Native input and capture use the simulator room.
        agent: {
          room: "simulator",
          guide: "./assets/agent.md",
          summary:
            "An iPhone on the desk. Use simulator_open for a dedicated device and simulator_status and simulator_screenshot to check it. Tap, swipe, type or press keys with simulator tools. A phone placed without a binding waits for the user to choose a model and iOS version.",
          says: "Your agents can open a phone of their own, tap, swipe, type and take screenshots.",
          concurrency: "one",
          faces: [{ type: "ref", id: "live", label: "Live" }],
          tools: [],
        },
      },
    ],
  },
};
