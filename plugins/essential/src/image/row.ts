import type { ObjectContribution } from "@vibefield/contracts";
import { IMAGE_TYPE } from "../ids";

/** THE IMAGE, for the manifest: any picture, laid down like a photo. The engine draws it (its print), so the row says none of
 * its props. It hangs on no hook: one is made from a picture a person drops or pastes, so an agent can be handed one and
 * never makes one. */
export const imageRow: ObjectContribution = {
  type: IMAGE_TYPE,
  title: "Image",
  description: "Any picture, laid down like a photo.",
  arrives: "Drop or paste a picture on the desk.",
  schemaVersion: 1,
  size: { w: 400, h: 400 / 1.5 },
  props: {},
  groups: {},
  agent: {
    summary: "A picture lying on the desk.",
    says: "Your agents can see the picture.",
    manual: 2,
    concurrency: "many",
    placeable: false,
    faces: [
      { type: "ref", id: "live", label: "Live" },
      { type: "image", id: "picture", label: "Picture" },
    ],
    guide: "./assets/image/guide.md",
    tools: [],
  },
  sticker: { art: "./assets/image/sticker.svg", radius: 1.6 },
  // its card is printed on photo paper (DESIGN.md §5 "The stock book")
  card: { stock: "photo" },
  binding: { kind: "image" },
};
