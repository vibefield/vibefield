import type { PluginManifestV1 } from "@vibefield/contracts";
import { DEVICE_IDS, hundredth, PANE_MIN_SIZE, PANE_SIZE } from "./devices";
import {
  BROWSER_PANE_TYPE,
  PANE_FINISHES,
  PANE_SCHEMES,
  PANE_TRAVELS,
  PROFILE_ID_MAX,
  SAMPLE_URL,
  URL_MAX,
} from "./ids";

/**
 * THE BROWSER PANE (PT-1, PORTALS — the first live surface back on the desk as a proper object kind, built as a plugin
 * kind exactly as a third party builds one, the comment pad's shape): a pane of clear glass lying on the desk, cut to its
 * page at its device's density, its head engraved with the browser's chrome, its page a STILL in PT-1 (live frames are
 * PT-2's; use is PT-3's).
 *
 * This manifest is the pane's DURABLE half: its `url` (the address its head prints and its page shows), its `device`
 * (laptop, desktop, tablet, phone — a viewport AND a density), its `finish` (the glass) and its `scheme` (the page's
 * colours: the desk's, or fixed); its size — a laptop's page, 1280 × 800 — and the floor a resize stops at (the
 * smallest viewport at the finest density; a pane's viewport is DERIVED from its size, never stored — PT-1 ruling 5);
 * its interaction (selectable, carried by core's drag, RESIZED by core's handles — they write the size, and the page
 * follows); what it PROVIDES (it lies on the desk; it does not go into a mini mat yet — no chip); and its tray entry — a
 * pane on a shelf, its specimen a new pane's start page (PK-3) drawn with the kind's desk state. It names no group on the
 * pegboard: an object hangs with its pack (MK-S1). The pack is this one object, so its picture's mat takes one column. The
 * code half is the export `binding.kind` names (object.ts). Emitted to `vibefield.plugin.json` by `pnpm gen:manifest`;
 * the imports here stay pure (ids and devices) so emitting needs no bundle.
 */
export const browserPaneManifest: PluginManifestV1 = {
  manifestVersion: 1,
  id: BROWSER_PANE_TYPE,
  version: "0.1.0",
  // decided 2026-11-19: one name, "Browser", as its kind's title and its pegboard label
  title: "Browser",
  // decided 2026-11-19: what a person gets, in their words, last that it asks for no account
  description:
    "Live web pages on your desk: browse them, sign in, and choose the device they're shown at. No account needed.",
  engines: { app: ">=0.0.0", contracts: "^0.1.0" },
  entries: { renderer: "./dist/renderer.js" },
  activation: [`onObject:${BROWSER_PANE_TYPE}`],
  // PT-2: a live page — the desk's LIVE service opens it only for an object whose plugin is granted both (ruling 3)
  capabilities: ["surface.attach", "surface.browser"],
  picture: { columns: 1 },
  contributes: {
    objects: [
      {
        type: BROWSER_PANE_TYPE,
        title: "Browser",
        // MK-S1 (2026-12-16; DESIGN.md §9 "In packs"): what it is, to a person
        description:
          "A live web page at any screen size. Each profile keeps its own sign-ins.",
        schemaVersion: 1,
        size: { w: PANE_SIZE.w, h: PANE_SIZE.h },
        minSize: { w: PANE_MIN_SIZE.w, h: PANE_MIN_SIZE.h },
        interaction: { selectable: true, movable: true, resizable: true, snap: "both" },
        // the SDK's DESK_OBJECT (test/manifest.test.ts holds it equal): it lies on the desk, by what it provides (K8a)
        provides: [BROWSER_PANE_TYPE, "desk.object"],
        // WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop", WO-D1 A and WO-D2 A): a pane runs on the
        // desktop that made it. Every other desktop draws the pane's own body with its screen covered (`own`: kind.ts), from
        // what travels: its device and the device's scale, its glass and its page's scheme. Its address, its run's address,
        // its run, its mute and the Custom device's settings stay on its Mac (home.ts), never on the board
        lives: "where-made",
        elsewhere: "own",
        travels: [...PANE_TRAVELS],
        // the props in one cell (a device switch writes the device beside the size it cuts, one transaction — device.ts) but
        // the URL in a cell of its own (PT-3 ruling 9): strata's undo re-asserts a WHOLE cell as it stood before the undone
        // edit, so an undo of the desk's edit to the props (a finish, a device switch) would take back with it a page's later
        // navigation — written into the url, never an undo step — and send the page back
        // PI-1 (2026-11-24): and a run's pane's address (`runAddress`) beside it in the same cell, never in `url`: a reader
        // that does not know `agentRun` (an older build, a device on one) reads `url` alone and drops a field it does not
        // declare, so it shows the start page, never an agent's page in the person's signed-in profile
        groups: { page: ["url", "runAddress"] },
        props: {
          url: { kind: "string", default: SAMPLE_URL, maxLength: URL_MAX },
          // PI-1 (2026-11-24): the address a run's pane is at, set by VibeField (the pages room's place, the page's own
          // moves); "" on a person's pane, which never reads it
          runAddress: { kind: "string", default: "", maxLength: URL_MAX },
          device: { kind: "enum", options: [...DEVICE_IDS], default: "laptop" },
          deviceScaleFactor: { kind: "number", default: 0, min: 0, max: 8 },
          inputMode: {
            kind: "enum",
            options: ["device", "desktop", "desktop-touch", "mobile", "mobile-pointer"],
            default: "device",
          },
          userAgentMode: {
            kind: "enum",
            options: ["device", "browser", "custom"],
            default: "device",
          },
          userAgent: { kind: "string", default: "", maxLength: 512 },
          navigatorPlatform: { kind: "string", default: "", maxLength: 32 },
          muted: { kind: "boolean", default: false },
          finish: { kind: "enum", options: [...PANE_FINISHES], default: "low-iron" },
          scheme: { kind: "enum", options: [...PANE_SCHEMES], default: "desk" },
          // EY-2 (2g, 2026-11-19): the run whose pages room made this pane, set by VibeField, never by an agent or a
          // plugin; "" names no run (the person's own pane, and every pane saved before this prop). 128 is a run id's
          // bound on the control call (ShellSurfacesControlParams.run)
          agentRun: { kind: "string", default: "", maxLength: 128 },
          // BP-S4 (2026-11-28; DESIGN.md §8 "A pane's browser profile", BP-D10 A, BP-D18 A): the browser profile its pages
          // open in — the desk's ("desk", Default) or one of this Mac's listed ids; "" names none (a pane made before
          // profiles existed: Default). It stays on the pane's Mac (`travels` never names it), so ⌘Z never reaches it
          // (BP-D17 B); the host writes the one used last when a pane is made here, and only the person switches it
          profile: { kind: "string", default: "", maxLength: PROFILE_ID_MAX },
        },
        // on the pegboard (ICE design-017 §8): a pane on a shelf, hung at its own aspect, its specimen drawn with the
        // kind's desk state (its head engraved by the host's service)
        tray: {
          label: "Browser",
          order: 0,
          hang: {
            w: hundredth(PANE_SIZE.w * 0.3),
            h: hundredth(PANE_SIZE.h * 0.3),
            accessory: "shelf",
            pegs: [
              [-2, 0.5],
              [2, 0.5],
            ],
          },
          local: true,
        },
        // OB-D16 (2026-11-25): the likeness Godview's pane wears while an agent holds one (its art ships in assets/)
        sticker: { art: "./assets/sticker.svg", radius: 6, name: "url" },
        // CF (2026-12-16; DESIGN.md §5 "The stock book"): its card is printed on low-iron, the tint of the pane's own glass
        card: { stock: "low-iron" },
        binding: { kind: "browserPane" },
        // EY-2 (2g, 2026-11-19): the pane's agent half. Its tools are the pages room's rows, so it declares none of
        // its own and names the room: an agent is handed a page as any object, and opens its own with browser_open,
        // never canvas_place. Its one face needs no handler: the object itself. CF (2026-12-16): a page's card is its
        // Live alone, once an agent may work a page it is handed; until then the binding carries no agent half, the desk
        // names the page to nobody, and its card deals the host's Picture in the Live's place
        agent: {
          summary:
            "A web page on the desk. Work it with the browser tools; you can work only the pages you opened with them, not the user's.",
          says: "Your agents can open pages of their own and work them. They never touch yours.",
          concurrency: "many",
          faces: [{ type: "ref", label: "Live" }],
          tools: [],
          room: "pages",
        },
      },
    ],
    // BP-S6 (2026-11-27; BP-D19 A, BP-D21 A): its settings are its own, on its page in Plugins…. It keeps no value, and
    // the host serves its two rows for the power it asks for, `surface.browser`: this Mac's browser profiles, each
    // cleared or deleted (Default cleared alone), and a new one made; and every profile's data cleared at once. Its
    // words are the page's (DESIGN.md §9 "The Browser's rows"); `{name}` is the profile's
    settings: {
      properties: {},
      rows: [
        {
          kind: "list",
          id: "profiles",
          title: "Browser profiles",
          description: "Each keeps its own sign-ins and site data, on this Mac.",
          servedBy: { power: "surface.browser", source: "profiles" },
          itemActs: [
            {
              id: "clear",
              act: "Clear data…",
              ask: {
                line: "This signs {name} out of every site and deletes what its sites stored on this Mac. Its open pages reload.",
                confirm: "Clear data",
              },
              destroys: true,
            },
            {
              id: "delete",
              act: "Delete…",
              ask: {
                line: "This deletes {name} and what its sites stored on this Mac. Its panes stay on your desk and ask for another profile.",
                confirm: "Delete",
              },
              destroys: true,
              removes: true,
            },
          ],
          add: { act: "New browser profile…", confirm: "Create" },
        },
        {
          kind: "act",
          id: "clear-all",
          title: "Clear all browsing data",
          description: "Signs every profile out of every site, open or not.",
          servedBy: { power: "surface.browser", source: "clear-all" },
          act: "Clear all data…",
          ask: {
            line: "This signs every browser profile out of every site and deletes what their sites stored on this Mac, open or not. Open pages reload.",
            confirm: "Clear all data",
          },
          destroys: true,
        },
      ],
    },
  },
};
