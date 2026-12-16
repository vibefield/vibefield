import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AGENT_PLACEABLE_LIVE,
  isAlwaysInstalled,
  LIVE_PAGE_SCOPES,
  OBJECT_LIMITS,
  type ObjectAgentHalf,
  type ObjectConcurrency,
  type ObjectContribution,
  type ObjectElsewhere,
  type PluginRecord,
  SIMULATOR_OBJECT,
  whereMade,
} from "@vibefield/contracts";

// OB-3b — the one seam the desk room reads a kind through (OB-L2: one declaration per kind): each enabled plugin's kinds
// with their manifest's `agent` block. A kind with no agent half can still be placed and named; it gives an agent no
// tools. PK-6 (2026-12-16): the built-ins' table is gone. The note, the image, the whiteboard and the mini mat are the
// Essential pack's rows beside its comment pad, read as any plugin's are, and the pack is read first.

export interface DeskKindTool {
  readonly name: string;
  readonly readOnly: boolean;
  readonly destructive?: boolean | undefined;
  readonly description: string;
  /** JSON Schema, the kind's declaration unchanged */
  readonly input: Readonly<Record<string, unknown>>;
}

export interface DeskKind {
  readonly kind: string;
  readonly title: string;
  readonly summary?: string;
  /** false: an agent cannot make one, only be handed it */
  readonly placeable: boolean;
  readonly concurrency: ObjectConcurrency;
  readonly tools: readonly DeskKindTool[];
  readonly guide?: string;
  /** whose words the guide is, for a plugin's kind (MT-L6); never said of the Essential pack's, which are VibeField's */
  readonly guideFrom?: string | undefined;
  readonly version: number;
  /** item 581 (2026-11-19): its plugin asks a live surface's powers (`LIVE_PAGE_SCOPES`), so only the user adds one.
   * Corrected 2026-11-24 (item 581 overturned for the browser pane and the iOS Simulator): no longer every such kind.
   * It is set unless the door's list names the kind under each pair its plugin asks (`AGENT_PLACEABLE_LIVE`, the bundled
   * iOS Simulator alone); the browser pane keeps it, and an agent opens one with the pages room's row instead. */
  readonly livePages?: true | undefined;
  /** R-2 (2026-11-19): its agent tools are this tool-plane room's rows, not the desk's (the manifest's `agent.room`) */
  readonly room?: ObjectAgentHalf["room"];
  /** Only the enabled bundled Simulator with both current grants may use native control. */
  readonly simulatorControl?: true;
  /** WO-1 (2026-11-27): where its objects live, as contracts' `whereMade` reads its manifest row: a where-made kind
   * carries all three, a kind that lives everywhere none (the Essential pack's five). Read here; no verb acts on it
   * until WO-4. */
  readonly lives?: "where-made";
  /** what a desktop the object does not live on draws in its place (WO-1) */
  readonly elsewhere?: ObjectElsewhere;
  /** the props that go with the board; its place and size always go (WO-1) */
  readonly travels?: readonly string[];
}

/** At most `max` bytes of `text`, ending on a whole character. */
export const cutBytes = (text: string, max: number): string =>
  Buffer.from(text, "utf8")
    .subarray(0, Math.max(0, max))
    .toString("utf8")
    .replace(/\uFFFD+$/, "");

const readGuide = (root: string | undefined, guide: string | undefined): string | undefined => {
  if (root === undefined || guide === undefined) return undefined;
  try {
    return cutBytes(readFileSync(join(root, guide), "utf8"), OBJECT_LIMITS.GUIDE_BYTES);
  } catch {
    // a guide its plugin no longer ships: the manual goes without it
    return undefined;
  }
};

const LIVE_SOURCES = Object.keys(LIVE_PAGE_SCOPES) as readonly (keyof typeof LIVE_PAGE_SCOPES)[];

/** Item 581 (2026-11-19): whether a plugin REQUESTS a whole pair of a live surface's powers, by its request and never
 * its grants: the person's toggles move the grants, and a kind an agent placed while one was off would wake live,
 * signed in as the person, at the re-grant. Half a pair opens nothing live: the gate and the door ask the whole
 * pair.
 * Corrected 2026-11-24 (item 581 overturned for the browser pane and the iOS Simulator): this was asked of the plugin
 * and kept every one of its kinds from an agent. It is asked of each KIND now: a kind is the user's to add when its
 * plugin requests a whole pair, unless the door's list names that kind under that pair (`AGENT_PLACEABLE_LIVE`) AND the
 * plugin is a bundled one. Still by the request, never the grants.
 *  - The list names kinds, never pairs: a kind is on it because something other than this rule keeps the person's own
 *    pages and devices from an agent (the desk door holds the iOS Simulator's binding to a device of its own). Any other
 *    kind under the same pair reads its page or device from props that door cannot hold.
 *  - Bundled only: no source may shadow a bundled id (the registry walks the bundled roots first), so the name on the
 *    list is the product's own plugin; a dev-linked, installed or sideloaded plugin that takes the name is not it.
 *    Under `pnpm dev` the repository's `plugins/` folder is the bundled root.
 *  - One pair the list does not name the kind under is enough to keep it the user's: a named kind whose plugin also
 *    asks another pair could show that pair's page or window. */
const showsLive = (record: PluginRecord, kind: string): boolean =>
  LIVE_SOURCES.some(
    (source) =>
      LIVE_PAGE_SCOPES[source].every((scope) => record.requestedCapabilities.includes(scope)) &&
      !(record.source === "bundled" && AGENT_PLACEABLE_LIVE[source].includes(kind)),
  );

const fromPlugin = (
  object: ObjectContribution,
  root: string | undefined,
  plugin: PluginRecord,
  livePages: boolean,
): DeskKind => {
  const guide = readGuide(root, object.agent?.guide);
  return {
    kind: object.type,
    title: object.title,
    // Only pages requires an object created by main. Simulator keeps its canvas_place path. PK-6: a row may say no
    // itself (an image is made from a person's picture, never by an agent).
    placeable:
      object.agent !== undefined &&
      object.agent.placeable !== false &&
      object.agent.room !== "pages" &&
      !livePages,
    ...(object.type === SIMULATOR_OBJECT &&
    object.agent?.room === "simulator" &&
    plugin.source === "bundled" &&
    plugin.id === SIMULATOR_OBJECT &&
    !livePages &&
    LIVE_PAGE_SCOPES["ios-simulator"].every(
      (scope) =>
        plugin.requestedCapabilities.includes(scope) && plugin.grantedCapabilities.includes(scope),
    )
      ? { simulatorControl: true as const }
      : {}),
    concurrency: object.agent?.concurrency ?? "many",
    tools: object.agent?.tools ?? [],
    ...(object.agent !== undefined ? { summary: object.agent.summary } : {}),
    // PK-6: the guideIs line tells an agent a guide is a plugin's words, never the user's. The Essential pack's guides
    // are VibeField's own, as the built-ins' were: no plugin list may hold the pack (the registry refuses one), so only
    // the product's own folder speaks under its id. Asked by `isAlwaysInstalled`, the one name the host knows it by,
    // never by `source`: the bundled browser and iOS Simulator are packs like any other, and their guides stay marked.
    ...(guide !== undefined
      ? { guide, ...(isAlwaysInstalled(plugin.id) ? {} : { guideFrom: plugin.title }) }
      : {}),
    // the manual's own version where the row names one, else the object's schema (PK-6: the note's manual was 2)
    version: object.agent?.manual ?? object.schemaVersion,
    ...(object.agent?.room !== undefined ? { room: object.agent.room } : {}),
    ...(livePages ? { livePages: true as const } : {}),
    ...(whereMade(object) ?? {}),
  };
};

/** Every kind an agent can place or be handed: each enabled plugin's object kinds, read once per registry change (fieldd
 * holds the list). The one seam: nothing else reads a kind's declaration. The order agents read them in (PK-6): the
 * Essential pack's first, in its manifest's order, then every other plugin's in the registry's order, each in its own
 * manifest's. */
export const deskKinds = (
  records: readonly PluginRecord[],
  rootPath: (id: string) => string | undefined,
): readonly DeskKind[] =>
  [
    ...records.filter((record) => isAlwaysInstalled(record.id)),
    ...records.filter((record) => !isAlwaysInstalled(record.id)),
  ].flatMap((record) =>
    record.enabled
      ? record.contributions.objects.map((object) =>
          fromPlugin(object, rootPath(record.id), record, showsLive(record, object.type)),
        )
      : [],
  );
