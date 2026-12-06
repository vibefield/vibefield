import type { PluginManifestV1 } from "@vibefield/contracts";
import {
  MAP_ANCHOR,
  MAP_CELL_MAX,
  MAP_COLOURS,
  MAP_LEAVES,
  MAP_PENS,
  MAP_SHAPES,
  MAP_SIZE,
  MIND_MAP_TYPE,
} from "./ids";

/** The specimen that hangs on the pegboard: a sheet with one word at its centre (test/manifest.test.ts holds it to the model's own cell). */
export const SPECIMEN_CELL = '{"v":1,"n":2,"i":[[1,0,0,0,"ideas"]]}';

const ID = {
  type: "integer",
  minimum: 1,
  description: "An idea's id, as read_map lists them.",
} as const;
const IDS = { type: "array", items: ID, minItems: 1, maxItems: 200 } as const;

/**
 * THE MIND MAP (track WW) — a map of ideas written in the desk's hand on one sheet of paper that is as big as the
 * map: a plugin kind, built as a third party builds one. This manifest is its DURABLE half:
 *
 * - its ideas, ONE cell: `map` (model.ts — a row an idea: its id, the idea it stands under, its flags, its hand, its
 *   words, its letters' seeds and marks), in a conflict group of its own, `words`, written whole in one transaction;
 * - each map's three options (settled 2026-12-04: every map keeps its own): its `shape` (a tree, or a web), its
 *   `colour` (a colour a branch, or one ink) and its `leaves` (in a list, or a line each), and its `pen` (the host's
 *   ink, by name) and `seed` (the centre's hand);
 * - where the centre's word stands in the sheet (`ax`, `ay`, in a group of their own, `fit`): written with the sheet's
 *   size whenever the map changes, so the centre never moves on the desk when the paper grows;
 * - its size as a new one spawns (a blank map's sheet), its interaction (movable, selectable, never resized by hand:
 *   the paper is as big as the map), what it PROVIDES (it lies on the desk and goes into a mini mat), how it hangs on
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
  description:
    "A map of ideas written in the desk's hand on one sheet of paper that grows with the map: a tree of long curves or a web of words, a colour a branch, keepers ringed in red",
  engines: { app: ">=0.0.0", contracts: "^0.1.0" },
  entries: { renderer: "./dist/renderer.js" },
  activation: [`onObject:${MIND_MAP_TYPE}`],
  capabilities: [], // a kind draws what it is handed and writes its own cells through the desk's gate; it asks for nothing
  contributes: {
    objects: [
      {
        type: MIND_MAP_TYPE,
        title: "Mind map",
        description:
          "A map of ideas on one sheet: pick it up and write — Tab an idea under, Enter one after — and the paper grows with it",
        schemaVersion: 1,
        size: { w: MAP_SIZE.w, h: MAP_SIZE.h },
        interaction: { selectable: true, movable: true, resizable: false, snap: "both" },
        provides: [MIND_MAP_TYPE, "desk.object", "desk.containable"],
        props: {
          map: { kind: "string", default: "", maxLength: MAP_CELL_MAX },
          shape: { kind: "enum", options: [...MAP_SHAPES], default: "tree" },
          colour: { kind: "enum", options: [...MAP_COLOURS], default: "branch" },
          leaves: { kind: "enum", options: [...MAP_LEAVES], default: "list" },
          pen: { kind: "enum", options: [...MAP_PENS], default: "ball" },
          seed: { kind: "number", default: 0 },
          ax: { kind: "number", default: MAP_ANCHOR.x },
          ay: { kind: "number", default: MAP_ANCHOR.y },
        },
        groups: { words: ["map"], fit: ["ax", "ay"] },
        // on the pegboard: a sheet clipped among the desk's papers, one word written at its centre; one lifted off is blank
        tray: {
          category: "paper",
          label: "Mind map",
          order: 30,
          hang: { w: 120, h: 110, accessory: "clip", pegs: [[0, -0.5]] },
          props: { shape: "web", map: SPECIMEN_CELL },
          local: true,
        },
        agent: {
          summary:
            "A mind map: ideas written on one sheet, each under another, round one centre. Read it as an outline; each idea has an id.",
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
