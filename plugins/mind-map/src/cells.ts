// THE MAP'S CELLS — where each prop of a map lives in the document. A prop is a field of its group's component (the
// map's words in one cell, where the centre's word stands in another, its options in the object's own), and the host
// compiles those components from the manifest: this asks the object's compiled type for one (`/canvas`), so the map's
// hand and its acts write the same cells the host made, never a name of their own.

import { getWidgetType } from "@vibefield/plugin-sdk/canvas";
import { MIND_MAP_TYPE } from "./ids";

/** A cell of the map: the component one of its prop groups is stored in. */
export type Cell = NonNullable<ReturnType<typeof getWidgetType>>["groups"][number]["component"];

/** The cell the prop `prop` is a field of — undefined before the host has compiled the map's type. */
export function cellOf(prop: string): Cell | undefined {
  const type = getWidgetType(MIND_MAP_TYPE);
  const group = type?.propToGroup[prop];
  return group === undefined ? undefined : type?.groups.find((g) => g.name === group)?.component;
}
