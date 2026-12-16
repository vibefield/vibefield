import type { ObjectContribution } from "@vibefield/contracts";
import { MINI_MAT_TYPE } from "../ids";
import { MINI_MAT_NAME_MAX } from "./law";

/** THE MINI MAT, for the manifest: a smaller desk with a name. The engine draws it and keeps its name and what lies inside, so
 * the row says none of its props; a title an agent gives is kept in its `name`. */
export const miniMatRow: ObjectContribution = {
  type: MINI_MAT_TYPE,
  title: "Mini mat",
  description: "A smaller desk with a name, to keep notes and pads together.",
  schemaVersion: 1,
  size: { w: 640, h: 480 },
  props: {},
  groups: {},
  agent: {
    summary: "A small mat with a desk of its own inside, for keeping objects together.",
    says: "Your agents can lay one and name it. What's inside stays yours.",
    concurrency: "many",
    titleProp: "name",
    faces: [
      { type: "ref", id: "live", label: "Live" },
      { type: "image", id: "picture", label: "Picture" },
    ],
    guide: "./assets/mini-mat/guide.md",
    tools: [
      {
        name: "rename",
        readOnly: false,
        description: "Give this mini mat a new name. The user can undo it.",
        input: {
          type: "object",
          properties: { name: { type: "string", maxLength: MINI_MAT_NAME_MAX } },
          required: ["name"],
          additionalProperties: false,
        },
        output: {
          type: "object",
          properties: { name: { type: "string" } },
          required: ["name"],
        },
      },
    ],
  },
  sticker: { art: "./assets/mini-mat/sticker.svg", radius: 2.4 },
  // its card is printed on the mat's own stock (DESIGN.md §5 "The stock book")
  card: { stock: "mat" },
  binding: { kind: "miniMat" },
};
