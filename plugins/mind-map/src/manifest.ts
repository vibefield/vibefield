import type { PluginManifestV1 } from "@vibefield/contracts";
import {
  MAP_CELL_MAX,
  MAP_COLOURS,
  MAP_LEAVES,
  MAP_PENS,
  MAP_SHAPES,
  MAP_SIZE,
  MIND_MAP_TYPE,
} from "./ids";

/** The specimen that hangs on the pegboard: a small map, a few branches (test/manifest.test.ts holds it to its outline and the model's own cell). */
export const SPECIMEN_CELL =
  '{"v":1,"n":13,"i":[[1,0,0,0,"ideas"],[2,1,0,-1433870574,"make"],[3,2,0,1483092507,"draw"],[4,2,0,-668052796,"build"],[5,1,0,-1195945671,"find"],[6,5,0,527980741,"read"],[7,5,0,-285401771,"ask"],[8,1,0,-765387964,"share"],[9,8,0,-396022512,"show"],[10,8,0,1235937922,"tell"],[11,1,0,-1929848475,"rest"],[12,11,0,-1136342288,"walk"]]}';

const ID = {
  type: "integer",
  minimum: 1,
  description: "An idea's id, as read_map lists them.",
} as const;
const IDS = { type: "array", items: ID, minItems: 1, maxItems: 200 } as const;

/**
 * THE MIND MAP (track WW) — a map of ideas written in the desk's hand on one sheet of paper: a still on the desk, and
 * opened, as the whiteboard is, a view onto a map with no edge. A plugin kind, built as a third party builds one. This
 * manifest is its DURABLE half:
 *
 * - its ideas, ONE cell: `map` (model.ts — a row an idea: its id, the idea it stands under, its flags, its hand, its
 *   words, its letters' seeds and marks), in a conflict group of its own, `words`, written whole in one transaction;
 * - each map's three options (settled 2026-12-04: every map keeps its own): its `shape` (a tree, or a web), its
 *   `colour` (a colour a branch, or one ink) and its `leaves` (a line each, or in a list), and its `pen` (the host's
 *   ink, by name) and `seed` (the centre's hand);
 * - its size, one for every map (how a map lies on its sheet is never stored: the whole of it on the desk, the hand's
 *   own view opened), its interaction (movable, selectable, never resized), what it PROVIDES (it lies on the desk and goes into a mini mat), how it hangs on
 *   the pegboard, what an agent can do with it, and its sticker.
 *
 * The code half is the export `binding.kind` names (object.ts). Emitted to `vibefield.plugin.json` by `pnpm
 * gen:manifest`; the imports here stay pure (ids only) so emitting needs no bundle.
 */
export const manifest: PluginManifestV1 = {
  manifestVersion: 1,
  id: MIND_MAP_TYPE,
  version: "0.1.0",
  title: "Mind map",
  // MK-S1 (2026-12-16): its pack's page says this to a person, as the Browser's and the iOS Simulator's do
  description:
    "Mind maps on your desk: write ideas, branch from them, and ring the ones to keep. No account needed.",
  engines: { app: ">=0.0.0", contracts: "^0.1.0" },
  entries: { renderer: "./dist/renderer.js" },
  activation: [`onObject:${MIND_MAP_TYPE}`],
  capabilities: [], // a kind draws what it is handed and writes its own cells through the desk's gate; it asks for nothing
  picture: { columns: 1 }, // a pack of this one object, so its mat takes one column (MK-S2)
  contributes: {
    objects: [
      {
        type: MIND_MAP_TYPE,
        title: "Mind map",
        // MK-S1 (2026-12-16; DESIGN.md §9 "In packs"): what it is, to a person
        description: "Ideas on one sheet of paper that never runs out of room.",
        schemaVersion: 1,
        size: { w: MAP_SIZE.w, h: MAP_SIZE.h },
        interaction: { selectable: true, movable: true, resizable: false, snap: "both" },
        provides: [MIND_MAP_TYPE, "desk.object", "desk.containable"],
        props: {
          map: { kind: "string", default: "", maxLength: MAP_CELL_MAX },
          shape: { kind: "enum", options: [...MAP_SHAPES], default: "tree" },
          colour: { kind: "enum", options: [...MAP_COLOURS], default: "branch" },
          leaves: { kind: "enum", options: [...MAP_LEAVES], default: "each" },
          pen: { kind: "enum", options: [...MAP_PENS], default: "ball" },
          seed: { kind: "number", default: 0 },
        },
        groups: { words: ["map"] },
        // on the pegboard: a sheet on a clip, a small map on it; one lifted off is blank. It names no group: it hangs with
        // its pack (MK-S1)
        tray: {
          label: "Mind map",
          hang: { w: 180, h: 120, accessory: "clip", pegs: [[0, -0.5]] },
          props: { map: SPECIMEN_CELL },
          local: true,
        },
        // CF (2026-12-16; DESIGN.md §5 "The stock book"): its card is printed on ivory, its own paper (theme.ts), and the map is
        // written on it (card.ts)
        card: { stock: "ivory" },
        agent: {
          summary:
            "A mind map: ideas written on one sheet, each under another, round one centre. Read it as an outline; each idea has an id.",
          says: "Your agents can read it as an outline, and add, move, mark or remove ideas.",
          concurrency: "many",
          faces: [
            { type: "ref", id: "live", label: "Live" },
            { type: "image", id: "picture", label: "Picture" },
            { type: "text", id: "outline", label: "Outline", format: "markdown" },
          ],
          guide: "./assets/agent/guide.md",
          tools: [
            {
              name: "read_map",
              readOnly: true,
              description:
                "Read this map: its outline (a Markdown list, a keeper in bold) and its ideas, each with its id and the id of the idea it stands under.",
              input: { type: "object", properties: {}, additionalProperties: false },
              output: {
                type: "object",
                properties: {
                  outline: { type: "string" },
                  centre: { type: "integer" },
                  ideas: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        id: { type: "integer" },
                        text: { type: "string" },
                        under: { type: "integer" },
                        depth: { type: "integer" },
                        ring: { type: "boolean" },
                        folded: { type: "integer" },
                      },
                      required: ["id", "text", "depth"],
                    },
                  },
                  more: { type: "integer", minimum: 1 },
                },
                required: ["outline", "centre", "ideas"],
              },
            },
            {
              name: "add_ideas",
              readOnly: false,
              description:
                "Write new ideas under an idea (the centre when `under` is left out). Give them as an outline: a line an idea, indented under the idea it belongs to; a Markdown list works. The user can undo it.",
              input: {
                type: "object",
                properties: {
                  under: ID,
                  outline: { type: "string", minLength: 1, maxLength: 20000 },
                },
                required: ["outline"],
                additionalProperties: false,
              },
              output: {
                type: "object",
                properties: {
                  added: { type: "integer", minimum: 0 },
                  ids: { type: "array", items: { type: "integer" } },
                },
                required: ["added", "ids"],
              },
            },
            {
              name: "edit_idea",
              readOnly: false,
              description: "Change one idea's words. The user can undo it.",
              input: {
                type: "object",
                properties: { id: ID, text: { type: "string", maxLength: 400 } },
                required: ["id", "text"],
                additionalProperties: false,
              },
              output: {
                type: "object",
                properties: { id: { type: "integer" }, text: { type: "string" } },
                required: ["id", "text"],
              },
            },
            {
              name: "mark_ideas",
              readOnly: false,
              description:
                "Mark ideas: ring them as keepers, or highlight, strike through or underline their words. Each is true to mark and false to unmark. The user can undo it.",
              input: {
                type: "object",
                properties: {
                  ids: IDS,
                  ring: { type: "boolean" },
                  highlight: { type: "boolean" },
                  strike: { type: "boolean" },
                  underline: { type: "boolean" },
                },
                required: ["ids"],
                additionalProperties: false,
              },
              output: {
                type: "object",
                properties: { marked: { type: "integer", minimum: 1 } },
                required: ["marked"],
              },
            },
            {
              name: "move_ideas",
              readOnly: false,
              description:
                "Move ideas, with everything under them, under another idea: last, or before one of its ideas (`before`). The user can undo it.",
              input: {
                type: "object",
                properties: { ids: IDS, under: ID, before: ID },
                required: ["ids", "under"],
                additionalProperties: false,
              },
              output: {
                type: "object",
                properties: { moved: { type: "integer", minimum: 1 } },
                required: ["moved"],
              },
            },
            {
              name: "remove_ideas",
              readOnly: false,
              destructive: true,
              description:
                "Take ideas away, with everything under them. The centre stays. The user can undo it.",
              input: {
                type: "object",
                properties: { ids: IDS },
                required: ["ids"],
                additionalProperties: false,
              },
              output: {
                type: "object",
                properties: { removed: { type: "integer", minimum: 1 } },
                required: ["removed"],
              },
            },
          ],
        },
        sticker: { art: "./assets/sticker.svg", radius: 3 },
        binding: { kind: "mindMap" },
      },
    ],
  },
};
