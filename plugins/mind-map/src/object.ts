// The MIND MAP's code half — the `ObjectBinding` its manifest row names (`binding: { kind: "mindMap" }`). The HOST makes
// the `defineObject` call (plugin code never owns a durable schema), compiling the manifest's durable half (manifest.ts)
// with what this export carries: the kind, whole (kind.ts); its DRIVER — the map's hand on one desk (hand.ts: the
// document, the field, the hand that holds it); its DOM HALF, declared — its text part, which the desk routes a tap to
// and lends its one editor; its MENU — each map's three options on the selection bar (acts.ts); and its AGENT half
// (agent.ts). Static, never registered from `activate`: the desk creates every kind's pass together at its mount.

import type { ObjectBinding, ObjectDomHost } from "@vibefield/plugin-sdk/desk";
import { MAP_ACTS } from "./acts";
import { mapAgent } from "./agent";
import { type MapHand, mapHand } from "./hand";
import { type MapGeometry, mindMapKind } from "./kind";
import type { SheetInstance } from "./record";
import type { MapLook } from "./theme";

/** THE BINDING — the map's kind, its hand, its text part, its acts and what an agent can do with it. */
export const mindMap: ObjectBinding<MapGeometry, SheetInstance, MapLook> = {
  kind: mindMapKind(),
  drivers: mapHand,
  host: {
    text: (h: ObjectDomHost) => {
      const hand = h.driver as MapHand | undefined;
      return hand === undefined ? [] : [hand.join(h)];
    },
  },
  menu: MAP_ACTS,
  agent: mapAgent(),
};
