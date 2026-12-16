import type { ObjectContribution } from "@vibefield/contracts";
import { WHITEBOARD_TYPE } from "../ids";

/** THE WHITEBOARD, for the manifest: four markers and an eraser. The engine draws it and keeps its strokes, so the row says
 * none of its props. */
export const whiteboardRow: ObjectContribution = {
  type: WHITEBOARD_TYPE,
  title: "Whiteboard",
  description: "Draw on it in four colours, and wipe it clean.",
  schemaVersion: 1,
  size: { w: 480, h: 320 },
  props: {},
  groups: {},
  agent: {
    summary: "A whiteboard the user draws on.",
    says: "Your agents can see what you drew and lay an empty one. They can't draw on it yet.",
    concurrency: "many",
    faces: [
      { type: "ref", id: "live", label: "Live" },
      { type: "image", id: "picture", label: "Picture" },
    ],
    guide: "./assets/whiteboard/guide.md",
    tools: [],
  },
  sticker: { art: "./assets/whiteboard/sticker.svg", radius: 2.2 },
  // its card is printed on photo paper, as the image's is (DESIGN.md §5 "The stock book")
  card: { stock: "photo" },
  binding: { kind: "whiteboard" },
};
