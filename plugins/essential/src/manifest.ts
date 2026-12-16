import type { PluginManifestV1 } from "@vibefield/contracts";
import { commentPadRow } from "./comment-pad/row";
import { ESSENTIAL_PACK } from "./ids";
import { imageRow } from "./image/row";
import { miniMatRow } from "./mini-mat/row";
import { noteRow } from "./note/row";
import { ESSENTIAL_PICTURE } from "./picture";
import { whiteboardRow } from "./whiteboard/row";

/**
 * THE ESSENTIAL PACK (MK-S1, 2026-12-16): what every desk has. One plugin, one version, installed always and never removed
 * (contracts' `isAlwaysInstalled`), with a folder for each object it adds: `image`, `note`, `comment-pad`, `whiteboard` and
 * `mini-mat`. A folder holds everything VibeField says and does about its object: its ROW here (`row.ts`: its name, its line
 * to a person, what an agent may do with it), the code half the row names (`object.ts`, `agent.ts`), and beside the code its
 * sticker and its guide (`assets/<object>/`).
 *
 * Four of the five are drawn by the engine (contracts' `ENGINE_OBJECTS`): their rows declare no props, for the engine keeps
 * them, and their code half is an agent's alone. The comment pad is a kind of the pack's own, written as a third party
 * writes one. Emitted to `vibefield.plugin.json` by `pnpm gen:manifest`; the imports here stay pure, so emitting needs no
 * bundle.
 */
export const essentialManifest: PluginManifestV1 = {
  manifestVersion: 1,
  id: ESSENTIAL_PACK,
  version: "0.1.0",
  title: "Essential pack",
  description: "What every desk has: images, notes, comment pads, whiteboards and mini mats.",
  engines: { app: ">=0.0.0", contracts: "^0.1.0" },
  entries: { renderer: "./dist/renderer.js" },
  activation: [`onObject:${commentPadRow.type}`],
  capabilities: [], // its objects draw what they are handed and write their own cells through the desk's gate
  picture: ESSENTIAL_PICTURE,
  contributes: {
    // the order a person meets them in
    objects: [imageRow, noteRow, commentPadRow, whiteboardRow, miniMatRow],
  },
};
