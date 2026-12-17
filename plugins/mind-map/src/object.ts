// The MIND MAP's code half — the `ObjectBinding` its manifest row names (`binding: { kind: "mindMap" }`). The HOST makes
// the `defineObject` call (plugin code never owns a durable schema), compiling the manifest's durable half (manifest.ts)
// with what this export carries: the kind, whole (kind.ts); its DRIVER — the map's hand on one desk (hand.ts: the
// document, the field, the hand that holds it); its DOM HALF, declared — its text part, which leases the desk's one
// editor while a map is opened; its AGENT half (agent.ts); and its CARD in the hand (card.ts). It has no menu: a map on the desk is a still, and its own
// acts are in the hand's bar (acts.ts). Static, never registered from `activate`: the desk creates every kind's pass together at its mount.

import type { ObjectBinding, ObjectDomHost } from "@vibefield/plugin-sdk/desk";
import { mapAgent } from "./agent";
import { mapCard } from "./card";
import { type MapHand, mapHand } from "./hand";
import { type MapGeometry, mindMapKind } from "./kind";
import type { SheetInstance } from "./record";
import type { MapLook } from "./theme";

/** THE BINDING — the map's kind, its hand, its text part and what an agent can do with it. */
export const mindMap: ObjectBinding<MapGeometry, SheetInstance, MapLook> = {
  kind: mindMapKind(),
  drivers: mapHand,
  host: {
    text: (h: ObjectDomHost) => {
      const hand = h.driver as MapHand | undefined;
      return hand === undefined ? [] : [hand.join(h)];
    },
  },
  agent: mapAgent(),
  card: mapCard,
};
