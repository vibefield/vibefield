// The COMMENT PAD's code half — the `ObjectBinding` its manifest row names (`binding: { kind: "commentPad" }`). The
// HOST makes the `defineObject` call (spec §12.2: plugin code never owns a durable schema), compiling the
// row's durable half (row.ts — the props, the `ink` group, the size, what it provides)
// with what this export carries: the kind, whole (kind.ts); its AGENT HALF (agent.ts); its DRIVER — the hand onto
// the kind's state the desk makes once per desk (the pad's membership and its writing); its DOM HALF, declared — its
// sheet, the TEXT PART the desk routes a tap to and lends its one editor (body.ts: the kit's written part); and its
// MENU — the kit's ink acts on its selected words, the words bar's (typing.ts; IK, 2026-11-25). Static, never
// registered from `activate`: the desk creates every kind's pass together at its mount, so the host reads this export
// by name.

import type { KindDriverHost, ObjectBinding, ObjectDomHost } from "@vibefield/plugin-sdk/desk";
import { commentPadAgent } from "./agent";
import { createPadSheet, type PadDriver } from "./body";
import { commentPadKind } from "./kind";
import type { PadGeometry, PadInstance } from "./layout";
import type { PadLook } from "./theme";
import { padActs } from "./typing";
import type { PadWriting } from "./writing";

/** The pad's driver on one desk: its membership and its writing — what its sheet asks of the kind host. */
export function padDriver(h: KindDriverHost): PadDriver {
  return {
    isPad: h.isKind,
    writing: () => h.local as PadWriting | undefined,
    follow: () => {},
    idle: () => true,
  };
}

// docs:begin binding
/** THE BINDING — the pad's kind, its driver and its sheet (the text part the desk's one editor is lent to). */
export const commentPad: ObjectBinding<PadGeometry, PadInstance, PadLook> = {
  kind: commentPadKind(),
  drivers: padDriver,
  host: {
    text: (h: ObjectDomHost) => {
      const sheet = createPadSheet(h);
      return sheet === undefined ? [] : [sheet];
    },
  },
  // the words bar's acts on the selected words (DESIGN.md §8): Pen ▾, Highlight ▾, Strike, Underline, Clear — the kit's
  menu: padActs(),
  agent: commentPadAgent,
};
// docs:end binding
