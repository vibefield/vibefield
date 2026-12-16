import { INK_TOOLS, type ObjectContribution } from "@vibefield/contracts";
import { NOTE_TYPE } from "../ids";
import { NOTE_TEXT_MAX } from "./law";

/** THE NOTE, for the manifest: a sticky note. The engine draws it and keeps its words (its paper), so the row says none of its
 * props. */
export const noteRow: ObjectContribution = {
  type: NOTE_TYPE,
  title: "Note",
  description: "A sticky note. Tap it and write.",
  schemaVersion: 1,
  size: { w: 200, h: 200 },
  props: {},
  groups: {},
  agent: {
    summary: "A paper note: a few lines written by hand.",
    says: "Your agents can read it, write on it, mark its words and lay new ones.",
    manual: 2,
    concurrency: "many",
    faces: [
      { type: "ref", id: "live", label: "Live" },
      { type: "text", id: "words", label: "Its words", format: "plain" },
    ],
    guide: "./assets/note/guide.md",
    tools: [
      {
        name: "read_text",
        readOnly: true,
        description: "Read everything written on this note, as plain text.",
        input: { type: "object", properties: {}, additionalProperties: false },
        output: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"],
        },
      },
      {
        name: "write_text",
        readOnly: false,
        destructive: true,
        description:
          "Replace everything written on this note with this text, unmarked. The user can undo it. Read it first if the words already on it matter; to change some words and keep the rest, use edit_text.",
        input: {
          type: "object",
          properties: { text: { type: "string", maxLength: NOTE_TEXT_MAX } },
          required: ["text"],
          additionalProperties: false,
        },
        output: {
          type: "object",
          properties: { chars: { type: "integer", minimum: 0 } },
          required: ["chars"],
        },
      },
      // the three every written object shares (contracts' ink-tools.ts)
      ...INK_TOOLS,
    ],
  },
  sticker: { art: "./assets/note/sticker.svg", radius: 2.4 },
  // its card is printed on the note's own paper (DESIGN.md §5 "The stock book")
  card: { stock: "note" },
  binding: { kind: "note" },
};
