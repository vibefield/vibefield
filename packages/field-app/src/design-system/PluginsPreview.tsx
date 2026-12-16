import { type ReactElement, useCallback, useState } from "react";
import type { FrameSurface } from "../frame/frame-surface";
import { Plugins } from "../frame/plugins/Plugins";
import { hostRows } from "../frame/plugins/plugins-host-rows";
import { runtimeFailures } from "../frame/plugins/plugins-model";
import type { HostRows } from "../frame/plugins/plugins-rows";
import { PACK_PICTURES_FIXTURE } from "./pack-pictures-fixtures";
import {
  browserProfilesFixtureHost,
  CATALOG_FIXTURES,
  CATALOG_SHELF,
  CATALOG_UPDATES,
  communityFixtureDoor,
  PACKS_FIXTURE_REMOVED_SNAPSHOT,
  PACKS_FIXTURE_SNAPSHOT,
  PLUGINS_FIXTURE_HELD_SNAPSHOT,
  PLUGINS_FIXTURE_NOT_WORKING_SNAPSHOT,
  PLUGINS_FIXTURE_NOW,
  PLUGINS_FIXTURE_OUTDATED_SNAPSHOT,
  PLUGINS_FIXTURE_RUNTIME,
  PLUGINS_FIXTURE_SETTINGS,
  PLUGINS_FIXTURE_SETTINGS_SNAPSHOT,
  PLUGINS_FIXTURE_SNAPSHOT,
  type PluginsFixtureInstall,
  type PluginsFixtureRead,
  pluginsFixturePort,
  withPacks,
} from "./plugins-fixtures";

// Plugins — the frame's second popup, in the catalog (MK-4a; DESIGN.md §8 "Plugins — the frame's second popup", "In
// packs"; docs/UI_SYSTEM.md, Catalog fidelity): the SHIPPING controller (`frame/plugins/Plugins.tsx`) over a fixture port
// and a fixture snapshot (`plugins-fixtures.ts`), drawn open in a plate the size of the default window, one plate per
// state. The plate is the window: the scrim and the popup are drawn in it. No plate binds a key on the page and none takes
// its focus; a click on its scrim folds it, as the product's does. A press on a plate is sent to its fixture port, which
// answers and moves nothing, as fieldd's answer moves nothing: only a snapshot does. Nothing a plate presses installs,
// removes or lays anything: Put one on the desk goes through the frame's doors, and a plate has no desk. MK-S1…MK-S7
// (2026-12-16): one page of mats, a pack each — every pack installed; words typed; a pack removed (Install on its mat); a
// list with packs to add and the community tile, and its ask; an update on a mat, and its card on the pack's page; a listed
// pack's install card; a pack that isn't working; a held pack; a development plugin with nothing to lay; the Browser's page
// with its settings rows over a fixture main (`hostRows`, `browserProfilesFixtureHost`) and with its removal's question; a
// pack's page with its settings and its powers' switches; the read's states; and a narrow popup. The packs' pictures are
// the files the packs ship, through the plate's port (`pack-pictures-fixtures.ts`).

export type PluginsPlateState =
  | "packs"
  | "words"
  | "removed"
  | "listed"
  | "community-ask"
  | "update"
  | "update-card"
  | "install-card"
  | "not-working"
  | "held"
  | "dev"
  | "browser"
  // BP-1c: the Browser's page with the honest state over its rows, when this desktop keeps sign-ins only until quit
  | "browser-until-quit"
  | "remove"
  | "settings"
  | "reading"
  | "offline"
  | "away"
  | "narrow";

const NONE_READ: PluginsFixtureRead = {
  catalog: CATALOG_FIXTURES.unconfigured,
  refresh: CATALOG_FIXTURES.unconfigured,
};
const SHELF_READ: PluginsFixtureRead = { catalog: CATALOG_SHELF, refresh: CATALOG_SHELF };

const PLATE_READS: Readonly<Record<PluginsPlateState, PluginsFixtureRead>> = {
  packs: NONE_READ,
  words: NONE_READ,
  removed: NONE_READ,
  listed: SHELF_READ,
  "community-ask": SHELF_READ,
  update: { catalog: CATALOG_UPDATES, refresh: CATALOG_UPDATES },
  "update-card": { catalog: CATALOG_UPDATES, refresh: CATALOG_UPDATES },
  "install-card": SHELF_READ,
  "not-working": NONE_READ,
  held: { catalog: CATALOG_FIXTURES.ready, refresh: CATALOG_FIXTURES.ready },
  dev: NONE_READ,
  browser: NONE_READ,
  "browser-until-quit": NONE_READ,
  remove: NONE_READ,
  settings: { catalog: CATALOG_FIXTURES.ready, refresh: CATALOG_FIXTURES.ready },
  reading: { catalog: CATALOG_FIXTURES.ready, refresh: "pending" },
  offline: { catalog: CATALOG_FIXTURES.unreachable, refresh: CATALOG_FIXTURES.unreachable },
  away: { catalog: "fails", refresh: "fails" },
  narrow: NONE_READ,
};

/** The page a plate opens on. */
const PLATE_PAGES: Readonly<Partial<Record<PluginsPlateState, string>>> = {
  "install-card": "vibefield.desk-things",
  browser: "vibefield.browser-pane",
  "browser-until-quit": "vibefield.browser-pane",
  remove: "vibefield.browser-pane",
  settings: "vibefield.brass-glass",
};

/** The pack whose first thing a plate picks as it opens. */
const PLATE_PACKS: Readonly<Partial<Record<PluginsPlateState, string>>> = {
  removed: "vibefield.browser-pane",
  listed: "vibefield.desk-things",
  update: "vibefield.notes",
  "not-working": "vibefield.simulator",
  held: "acme.kanban",
  dev: "example.kv-service",
};

/** How a plate's install answers, for the plate that presses its page's Install as it opens. */
const PLATE_INSTALLS: Readonly<Partial<Record<PluginsPlateState, PluginsFixtureInstall>>> = {
  "install-card": {},
};

/** MK-5b: the plugins whose runtime the not-working plate's fieldd says failed, read as the frame reads them. */
const PLATE_FAILED = runtimeFailures(PLUGINS_FIXTURE_RUNTIME);

/** The plugins a plate's desktop has. */
function plateSnapshot(state: PluginsPlateState) {
  switch (state) {
    case "removed":
      return PACKS_FIXTURE_REMOVED_SNAPSHOT;
    case "update":
    case "update-card":
      return withPacks(PLUGINS_FIXTURE_OUTDATED_SNAPSHOT);
    case "not-working":
      return withPacks(PLUGINS_FIXTURE_NOT_WORKING_SNAPSHOT);
    case "held":
      return withPacks(PLUGINS_FIXTURE_HELD_SNAPSHOT);
    case "dev":
      return withPacks(PLUGINS_FIXTURE_SNAPSHOT);
    case "settings":
      return withPacks(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT);
    default:
      return PACKS_FIXTURE_SNAPSHOT;
  }
}

/** BP-S6: the host's rows the Browser's page draws through: the shipping `hostRows` over a fixture main (this Mac's
 * Default, Work and Personal). */
function plateHostRows(state: PluginsPlateState): HostRows | undefined {
  if (state !== "browser" && state !== "browser-until-quit" && state !== "remove") return undefined;
  return hostRows(
    { browserProfiles: browserProfilesFixtureHost() },
    state === "browser-until-quit" ? "until-quit" : "kept",
  );
}

/** MK-O3D: the plates whose window has read the community switch, off, and sends it through a fixture door. */
const communityPlate = (state: PluginsPlateState): boolean =>
  state === "listed" || state === "community-ask" || state === "install-card" || state === "held";

export function PluginsPlate({ state }: { state: PluginsPlateState }): ReactElement {
  const [surface, setSurface] = useState<FrameSurface | null>("plugins");
  const [plate, setPlate] = useState<HTMLDivElement | null>(null);
  const [port] = useState(() => ({
    ...pluginsFixturePort(
      PLATE_READS[state],
      "answers",
      PLUGINS_FIXTURE_SETTINGS,
      PLATE_INSTALLS[state] ?? {},
    ),
    pictures: async () => PACK_PICTURES_FIXTURE,
  }));
  const now = useCallback(() => PLUGINS_FIXTURE_NOW, []);
  const [communityDoor] = useState(() =>
    communityPlate(state) ? communityFixtureDoor() : undefined,
  );
  const [rows] = useState(() => plateHostRows(state));
  const [snapshot] = useState(() => plateSnapshot(state));
  return (
    <div ref={setPlate} className="vf-ds-history-plate" data-state={`plugins-${state}`}>
      <Plugins
        surface={surface}
        onSurfaceChange={setSurface}
        port={port}
        snapshot={snapshot}
        failed={state === "not-working" ? PLATE_FAILED : undefined}
        bindKeys={false}
        container={plate}
        takeFocus={false}
        initialPage={PLATE_PAGES[state] ?? null}
        initialPack={PLATE_PACKS[state] ?? null}
        initialQuery={state === "words" ? "draw" : ""}
        initialRemove={state === "remove"}
        community={communityPlate(state) ? false : null}
        onCommunity={communityDoor}
        initialAsk={state === "community-ask"}
        initialInstall={state in PLATE_INSTALLS}
        initialUpdate={state === "update-card" ? "vibefield.notes" : null}
        hostRows={rows}
        onMac
        now={now}
      />
    </div>
  );
}
