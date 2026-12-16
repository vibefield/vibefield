import {
  BROWSER_PROFILE_COLORS,
  BROWSER_PROFILES_NAMED_MAX,
  type BrowserProfileRecord,
  BrowserProfiles,
  BrowserProfilesListResult,
  type BrowserProfilesRefusal,
  DeviceListResult,
  PluginRecord,
  PluginRegistrySnapshot,
  PluginRuntimeDiagnosticsSnapshot,
  PluginsCatalog,
  PluginsInstallPrepareResult,
  SettingsGetResult,
} from "@vibefield/contracts";
import type { PluginsPort } from "../frame/plugins/plugins-port";
import type { FieldBrowserProfilesHost } from "../host";

// The Plugins popup's fixtures (MK-4a; DESIGN.md §8 "Plugins — the frame's
// second popup"): data the catalog hands the SHIPPING controller in place of
// what the frame supplies — a port answering the two doors as a fieldd would
// in each state of the read, and the plugins a desktop has. Every value is
// parsed by the contracts at load, so a fixture that drifts from the wire
// fails here, never on screen. MK-4c2a: the port also answers a plugin's
// switches — at once, with a refusal, or never — and moves nothing itself, as
// fieldd's answer moves nothing: the snapshot a plate or a test hands next
// does. MK-4c2b: the port also keeps a plugin's settings, as fieldd answers a
// window — a secret only as kept or not, never its value. O2-C: the port also
// answers an install — the row fieldd would answer for a download, this
// desktop's roster, and the install itself — and moves nothing. MK-UC's UC-C:
// a list held with three updates for plugins the desktop has from it (one that
// needs a newer VibeField), and what an update's download answers — the row and
// what it can do that the version you have can't. MK-5b: each plugin's runtime
// as fieldd's runtime read says it, each carrying a failure: iOS Simulator's renderer
// and Key-value store's service failed, Desk clock's failed while it is off, and
// Comment pad's is in a window that left. No fieldd, no network, no child.
// Item 573 (2026-11-19): the plugins that ship are drawn as they ship (the iOS Simulator, Built in, its one
// object and the powers it asks for; Comment pad, no setting), and what the plates need beyond them is a
// made-up set from the list, Brass & Glass, and the made-up examples beside it.

/** The clock every plate reads: twelve minutes after its list was read. */
export const PLUGINS_FIXTURE_READ_AT = 1762823100000;
export const PLUGINS_FIXTURE_NOW = PLUGINS_FIXTURE_READ_AT + 12 * 60_000;

const PIN = `sha256:${"a".repeat(64)}`;

const NO_LIST = { checkedAt: null, plugins: [], featured: [], updates: 0 } as const;

export const CATALOG_FIXTURES = {
  unconfigured: PluginsCatalog.parse({ state: "unconfigured", ...NO_LIST }),
  unread: PluginsCatalog.parse({ state: "unread", ...NO_LIST }),
  unreachable: PluginsCatalog.parse({ state: "unreachable", ...NO_LIST }),
  refused: PluginsCatalog.parse({ state: "refused", ...NO_LIST }),
  /** A list held (a state no build reaches today: none configures a registry). Its one set, Brass & Glass, is made
   * up (item 573): a Built in plugin is never listed. */
  ready: PluginsCatalog.parse({
    state: "ready",
    checkedAt: PLUGINS_FIXTURE_READ_AT,
    featured: ["vibefield.brass-glass"],
    updates: 0,
    plugins: [
      {
        id: "vibefield.brass-glass",
        listedAs: "vibefield",
        latest: {
          version: "1.2.0",
          artifactUrl: "artifacts/vibefield.brass-glass-1.2.0.vfplugin",
          sha256: PIN,
          minApp: "0.9.0",
          minContracts: "0.1.0",
          publishedAt: PLUGINS_FIXTURE_READ_AT,
        },
        compatible: true,
        listing: {
          title: "Brass & Glass",
          summary: "A barometer, a compass and a spirit level in brass, for the desk.",
          publisherName: "VibeField",
          objects: [
            { type: "vibefield.brass-glass.barometer", label: "Barometer", category: "devices" },
            { type: "vibefield.brass-glass.compass", label: "Compass", category: "devices" },
            { type: "vibefield.brass-glass.level", label: "Spirit level", category: "devices" },
          ],
        },
      },
    ],
  }),
} as const;

/** A list held that also lists a community plugin this desktop has (MK-4c's
 * page plate): its maker and its own words come from here alone. */
export const CATALOG_LISTED = PluginsCatalog.parse({
  ...CATALOG_FIXTURES.ready,
  plugins: [
    ...CATALOG_FIXTURES.ready.plugins,
    {
      id: "acme.kanban",
      listedAs: "community",
      latest: {
        version: "2.1.0",
        artifactUrl: "artifacts/acme.kanban-2.1.0.vfplugin",
        sha256: PIN,
        minApp: "0.9.0",
        minContracts: "0.1.0",
        publishedAt: PLUGINS_FIXTURE_READ_AT,
      },
      compatible: true,
      listing: {
        title: "Kanban",
        summary: "A board and its cards, for the work on your desk.",
        publisherName: "Acme Tools",
        objects: [
          { type: "acme.kanban.board", label: "Board", category: "things" },
          { type: "acme.kanban.card", label: "Card", category: "things" },
        ],
      },
    },
  ],
});

/** A release the list pins, as a fixture entry's `latest`. */
function release(id: string, version: string): Record<string, unknown> {
  return {
    version,
    artifactUrl: `artifacts/${id}-${version}.vfplugin`,
    sha256: PIN,
    minApp: "0.9.0",
    minContracts: "0.1.0",
    publishedAt: PLUGINS_FIXTURE_READ_AT,
  };
}

/** A list held with sets to show (MK-4e's shelf plates): Brass & Glass, featured, which the listed desktop has
 * from it; Desk things, four objects it doesn't have; Burndown, which needs a newer VibeField; Kanban, a
 * community set, shown only while community plugins are on; and one the list holds with no listing, never
 * shown. */
export const CATALOG_SHELF = PluginsCatalog.parse({
  ...CATALOG_LISTED,
  plugins: [
    ...CATALOG_LISTED.plugins,
    {
      id: "vibefield.desk-things",
      listedAs: "vibefield",
      latest: release("vibefield.desk-things", "1.0.0"),
      compatible: true,
      listing: {
        title: "Desk things",
        summary: "Small things that keep time and measure, for the desk.",
        publisherName: "VibeField",
        objects: [
          { type: "vibefield.desk-things.clock", label: "Clock", category: "things" },
          { type: "vibefield.desk-things.calendar", label: "Calendar", category: "things" },
          { type: "vibefield.desk-things.timer", label: "Timer", category: "things" },
          { type: "vibefield.desk-things.ruler", label: "Ruler", category: "tools" },
        ],
        tools: 0,
        services: 0,
      },
    },
    {
      id: "vibefield.burndown",
      listedAs: "vibefield",
      latest: release("vibefield.burndown", "0.7.0"),
      compatible: false,
      listing: {
        title: "Burndown",
        summary: "How much is left, drawn as it goes.",
        objects: [{ type: "vibefield.burndown.chart", label: "Burndown", category: "things" }],
      },
    },
    {
      id: "acme.unlisted",
      listedAs: "community",
      latest: release("acme.unlisted", "0.1.0"),
      compatible: true,
    },
  ],
});

/** How a plate's fixture port answers: a list, a door that fails, or a read
 * still under way (it never ends, so the plate holds the reading state). */
export interface PluginsFixtureRead {
  readonly catalog: PluginsCatalog | "fails";
  readonly refresh: PluginsCatalog | "fails" | "pending";
}

/** How a plate's fixture port answers a switch (MK-4c2a): at once, with a
 * refusal, or never (the switch stays under way). */
export type PluginsFixtureActs = "answers" | "refuses" | "pending";

/** The text a fixture's refusal carries: a page never says it (§8 "Its
 * switches": a refusal is said in §9's words, never the error's own text). */
export const PLUGINS_FIXTURE_REFUSAL = "fixture refusal: PLUGIN_STATE_CONFLICT at registry row 7";

/** The text a fixture's refused read carries (MK-4c2b, Unread): a made-up phrase a page never
 * says. */
export const PLUGINS_FIXTURE_READ_REFUSAL = "fixture read refusal: SETTING_UNREADABLE at row 4";

/** One setting a fixture's fieldd keeps (MK-4c2b): a value, or, for a secret, only whether one is kept. A key it
 * keeps nothing for answers unset, and the page shows the declared default. */
export interface PluginsFixtureSetting {
  readonly value?: unknown;
  readonly secret?: boolean;
  readonly kept?: boolean;
  /** fieldd refuses to read it (§8 Its settings, Unread), with the made-up text above */
  readonly unread?: boolean;
}

/** What a fixture's fieldd keeps of each plugin's settings, by plugin and key. */
export type PluginsFixtureSettings = Readonly<
  Record<string, Readonly<Record<string, PluginsFixtureSetting>>>
>;

/** How a plate's fixture port answers an install (O2-C): its download (`prepare`, which answers the row
 * `PLUGINS_FIXTURE_DOWNLOADS` holds for a plugin, and refuses any other) and its install (`commit`), each at once,
 * with a refusal, or never. Either answers at once when not said. */
export interface PluginsFixtureInstall {
  readonly prepare?: PluginsFixtureActs;
  readonly commit?: PluginsFixtureActs;
  /** MK-4f: a removal (`uninstall`), which moves nothing either */
  readonly uninstall?: PluginsFixtureActs;
}

/** The handle a fixture's download answers with: fieldd's opaque candidate, as its shape holds it. */
export const PLUGINS_FIXTURE_CANDIDATE = "c".repeat(32);

export function pluginsFixturePort(
  read: PluginsFixtureRead,
  acts: PluginsFixtureActs = "answers",
  settings: PluginsFixtureSettings = {},
  install: PluginsFixtureInstall = {},
): PluginsPort {
  const answer = (value: PluginsCatalog | "fails"): Promise<PluginsCatalog> =>
    value === "fails"
      ? Promise.reject(new Error("the fixture's door does not answer"))
      : Promise.resolve(value);
  const settle = <T>(how: PluginsFixtureActs, value: T): Promise<T> =>
    how === "answers"
      ? Promise.resolve(value)
      : how === "refuses"
        ? Promise.reject(new Error(PLUGINS_FIXTURE_REFUSAL))
        : new Promise<T>(() => undefined);
  const act = (): Promise<void> => settle(acts, undefined);
  // this port's own copy, so a set on one plate or test never reaches another
  const kept = new Map<string, PluginsFixtureSetting>(
    Object.entries(settings).flatMap(([id, keys]) =>
      Object.entries(keys).map(([key, entry]) => [`${id}/${key}`, entry] as const),
    ),
  );
  return {
    catalog: () => answer(read.catalog),
    refresh: () =>
      read.refresh === "pending"
        ? new Promise<PluginsCatalog>(() => undefined)
        : answer(read.refresh),
    enable: act,
    disable: act,
    grant: act,
    settingsGet: async (id, key) => {
      const entry = kept.get(`${id}/${key}`);
      if (entry?.unread === true) throw new Error(PLUGINS_FIXTURE_READ_REFUSAL);
      if (entry?.secret === true) {
        return SettingsGetResult.parse({ isSet: entry.kept === true, secret: true });
      }
      return SettingsGetResult.parse(
        entry?.value === undefined ? { isSet: false } : { isSet: true, value: entry.value },
      );
    },
    settingsSet: (id, key, value) =>
      act().then(() => {
        const was = kept.get(`${id}/${key}`);
        // a secret is kept as kept, never as its value
        kept.set(`${id}/${key}`, was?.secret === true ? { secret: true, kept: true } : { value });
      }),
    // MK-4c2c: a setting back to its default, as fieldd's `storage.settings.reset` does: a kept secret is deleted, a
    // value is no longer kept
    settingsReset: (id, key) =>
      act().then(() => {
        const was = kept.get(`${id}/${key}`);
        kept.set(`${id}/${key}`, was?.secret === true ? { secret: true, kept: false } : {});
      }),
    prepare: (id) => {
      const record = PLUGINS_FIXTURE_DOWNLOADS[id];
      if (record === undefined) return Promise.reject(new Error(PLUGINS_FIXTURE_REFUSAL));
      const prepared = PluginsInstallPrepareResult.parse({
        candidate: PLUGINS_FIXTURE_CANDIDATE,
        record,
      });
      return settle(install.prepare ?? "answers", prepared);
    },
    // MK-UC's UC-C: an update's download answers the row and what it can do that the version you have can't, as
    // fieldd's does; the version a row pins must be the one the fixture holds
    prepareUpdate: (id, version) => {
      const download = PLUGINS_FIXTURE_UPDATE_DOWNLOADS[id];
      if (download === undefined || download.record.version !== version) {
        return Promise.reject(new Error(PLUGINS_FIXTURE_REFUSAL));
      }
      const prepared = PluginsInstallPrepareResult.parse({
        candidate: PLUGINS_FIXTURE_CANDIDATE,
        record: download.record,
        update: { from: download.from, asksFor: download.asksFor },
      });
      return settle(install.prepare ?? "answers", prepared);
    },
    // an install moves nothing here, as fieldd's answer moves nothing: only a snapshot does
    commit: () => settle(install.commit ?? "answers", undefined),
    discard: () => Promise.resolve(),
    desktops: () => Promise.resolve(PLUGINS_FIXTURE_ROSTER),
    uninstall: () => settle(install.uninstall ?? "answers", undefined),
    // MK-D9: an object on the pegboard, or off it; the answer moves nothing, as fieldd's moves nothing: only a snapshot does
    pegboard: () => act(),
    // BP-S6: no fixture plugin serves a settings row from its own service, so fieldd refuses the method
    serve: () => Promise.reject(new Error(PLUGINS_FIXTURE_REFUSAL)),
  };
}

/** One of a plugin's objects, as its manifest declares it; `label`, its name
 * tag on the pegboard, when it hangs there under a name of its own. */
function object(title: string, kind: string, label?: string): Record<string, unknown> {
  const hang = { w: 110, h: 140, accessory: "hook", pegs: [[0, -0.5]] };
  return {
    type: kind,
    title,
    schemaVersion: 1,
    size: { w: 220, h: 280 },
    binding: { kind },
    ...(label !== undefined ? { tray: { category: "devices", label, hang } } : {}),
  };
}

function record(fields: {
  id: string;
  title: string;
  version: string;
  source: "bundled" | "dev-linked" | "sideload" | "registry";
  enabled?: boolean;
  objects?: readonly Record<string, unknown>[];
  service?: "none" | "active";
  /** the powers it holds (MK-4c's page plates) */
  granted?: readonly string[];
  /** the powers fieldd denies it, and why (MK-4c2a's switch plates) */
  denied?: readonly { capability: string; reason: string }[];
  /** the powers it asked for, when not every one it holds and every one denied (an off plugin holds none) */
  requested?: readonly string[];
  /** powers of its own it declares */
  declares?: readonly Record<string, unknown>[];
  /** tools for your agents it brings */
  tools?: readonly Record<string, unknown>[];
  /** what a registry plugin's folder says of itself: a display copy no page reads (item 321) */
  registry?: Record<string, unknown>;
  /** the settings it declares, by key (MK-4c2b's plates) */
  settings?: Record<string, Record<string, unknown>>;
  /** BP-S6: the settings rows it declares that keep no value */
  rows?: readonly Record<string, unknown>[];
  /** MK-S2: its manifest's own words, and its picture's declaration */
  description?: string;
  picture?: Record<string, unknown>;
}): Record<string, unknown> {
  const enabled = fields.enabled ?? true;
  const granted = fields.granted ?? [];
  const denied = fields.denied ?? [];
  return {
    id: fields.id,
    version: fields.version,
    title: fields.title,
    ...(fields.description !== undefined ? { description: fields.description } : {}),
    ...(fields.picture !== undefined ? { picture: fields.picture } : {}),
    source: fields.source,
    manifestHash: PIN,
    installRevision: "fixture",
    ...(fields.registry !== undefined ? { registry: fields.registry } : {}),
    state: enabled ? "enabled" : "disabled",
    compatible: true,
    enabled,
    requestedCapabilities: fields.requested ?? [...granted, ...denied.map((d) => d.capability)],
    grantedCapabilities: granted,
    deniedCapabilities: denied,
    contributions: {
      objects: fields.objects ?? [],
      commands: [],
      surfaces: [],
      capabilities: fields.declares ?? [],
      ...(fields.tools !== undefined ? { mcp: { tools: fields.tools, servers: [] } } : {}),
      ...(fields.settings !== undefined || fields.rows !== undefined
        ? {
            settings: {
              properties: fields.settings ?? {},
              ...(fields.rows !== undefined ? { rows: fields.rows } : {}),
            },
          }
        : {}),
    },
    renderer: (fields.objects ?? []).length > 0 ? "active" : "none",
    service: fields.service ?? "none",
  };
}

/** An object's agent half, as Plugins reads it: what your agents can do, one sentence (`says`). */
function agentSays(says: string): Record<string, unknown> {
  return {
    summary: says,
    concurrency: "many",
    faces: [{ id: "live", label: "Live", type: "ref" }],
    tools: [],
    says,
  };
}

/** THE ESSENTIAL PACK as it ships (MK-S1, 2026-12-16; `plugins/essential`'s manifest, its words §9's "In packs"): five
 * objects on one mat three columns wide, each where its picture lays it. The engine draws four of them, so their rows say
 * nothing of their own size or hook; the image and the comment pad say how one comes to the desk instead. */
const ESSENTIAL_OBJECTS = [
  {
    type: "desk.photo",
    title: "Image",
    description: "Any picture, laid down like a photo.",
    arrives: "Drop or paste a picture on the desk.",
    agent: agentSays("Your agents can see the picture."),
  },
  {
    type: "desk.note",
    title: "Note",
    description: "A sticky note. Tap it and write.",
    agent: agentSays("Your agents can read it, write on it, mark its words and lay new ones."),
  },
  {
    type: "vibefield.comment-pad",
    title: "Comment pad",
    description: "Your comments on something, one to a line.",
    arrives: "Select anything on the desk and press Comment.",
    agent: agentSays("Your agents can read your comments and add their own."),
  },
  {
    type: "desk.board",
    title: "Whiteboard",
    description: "Draw on it in four colours, and wipe it clean.",
    agent: agentSays(
      "Your agents can see what you drew and lay an empty one. They can't draw on it yet.",
    ),
  },
  {
    type: "desk.minimat",
    title: "Mini mat",
    description: "A smaller desk with a name, to keep notes and pads together.",
    agent: agentSays("Your agents can lay one and name it. What's inside stays yours."),
  },
].map((row) => ({
  schemaVersion: 1,
  size: { w: 200, h: 200 },
  binding: { kind: row.title.replaceAll(" ", "") },
  ...row,
}));

const ESSENTIAL_RECORD = record({
  id: "vibefield.essential",
  title: "Essential pack",
  description: "What every desk has: images, notes, comment pads, whiteboards and mini mats.",
  version: "0.1.0",
  source: "bundled",
  objects: ESSENTIAL_OBJECTS,
  picture: {
    columns: 3,
    places: [
      { object: "desk.photo", x: 30, y: 93, w: 138, h: 103.5 },
      { object: "desk.note", x: 218, y: 127.5, w: 69, h: 69 },
      { object: "vibefield.comment-pad", x: 336.5, y: 100, w: 76, h: 96.5 },
      { object: "desk.board", x: 462, y: 86, w: 165.5, h: 110.5 },
      { object: "desk.minimat", x: 677, y: 31, w: 221, h: 165.5 },
    ],
  },
});

/** The iOS Simulator's one object as it ships (item 573; plugins/simulator's manifest, its title and label after
 * item 572): a phone the default model's size, on a shelf under Devices at 0.4 of that size. */
const SIMULATOR_OBJECT = {
  type: "vibefield.simulator",
  title: "iOS Simulator",
  description: "An iPhone from Xcode that you tap and type into. Pick the model and iOS version.",
  agent: agentSays(
    "Your agents can open a phone of their own, tap, swipe, type and take screenshots.",
  ),
  schemaVersion: 1,
  size: { w: 188.71, h: 393.7 },
  binding: { kind: "simulator" },
  tray: {
    category: "devices",
    label: "iOS Simulator",
    order: 0,
    hang: {
      w: 75.48,
      h: 157.48,
      accessory: "shelf",
      pegs: [
        [-1, 0.5],
        [1, 0.5],
      ],
    },
  },
};

/** The powers the iOS Simulator asks for (item 569). */
const SIMULATOR_POWERS = ["surface.attach", "surface.simulator"];

/** Brass & Glass's three objects, made up (item 573): a Barometer that hangs under Devices as a Weather glass, and a
 * Compass and a Spirit level that hang nowhere. */
const BRASS_GLASS_OBJECTS = [
  object("Barometer", "VfBarometer", "Weather glass"),
  object("Compass", "VfCompass"),
  object("Spirit level", "VfLevel"),
];

/** The plugins a desktop has: two that come with VibeField, as they ship (item
 * 18); one in development, turned off; and one sideloaded that runs a service. */
export const PLUGINS_FIXTURE_SNAPSHOT = PluginRegistrySnapshot.parse({
  generation: 1,
  problems: [],
  plugins: [
    record({
      id: "vibefield.simulator",
      title: "iOS Simulator",
      version: "0.1.0",
      source: "bundled",
      objects: [SIMULATOR_OBJECT],
      granted: SIMULATOR_POWERS,
    }),
    ESSENTIAL_RECORD,
    record({
      id: "example.desk-clock",
      title: "Desk clock",
      version: "0.3.0",
      source: "dev-linked",
      enabled: false,
      objects: [object("Clock", "DeskClock")],
    }),
    record({
      id: "example.kv-service",
      title: "Key-value store",
      version: "0.2.0",
      source: "sideload",
      service: "active",
    }),
  ],
});

/** MK-5b: the text a fixture's failed runtime carries, fieldd's own sentence, which no row says (§9, VibeField's
 * insides). */
export const PLUGINS_FIXTURE_RUNTIME_ERROR = "fixture runtime: activation threw at module row 3";

/** A runtime controller that failed, as fieldd's runtime read says it (`plugins.runtime.subscribe`): nothing it
 * committed or wants, no scope and no close. */
function failedController(): Record<string, unknown> {
  return {
    label: "fixture",
    state: "failed",
    desired: null,
    committed: null,
    desiredRevision: 0,
    error: PLUGINS_FIXTURE_RUNTIME_ERROR,
    blocked: null,
    scope: null,
    lastClose: null,
    force: { confirmedCount: 0, last: null },
    history: [],
    omittedHistory: 0,
  };
}

/** A plugin's renderer in one window, its controller failed: a window still connected, or one that left. */
function failedRenderer(participant: string, connected: boolean): Record<string, unknown> {
  return {
    participantId: participant,
    incarnation: "1",
    connected,
    status: "live",
    sequence: 1,
    receivedAt: PLUGINS_FIXTURE_READ_AT,
    controller: failedController(),
    behaviorGeneration: null,
  };
}

/** One of the Doctor's issues, as fieldd says it (`plugin-runtime-diagnostics.ts`, `doctorIssues`): a failed
 * controller, in the error ink, or a window that left, a warning. */
function doctorIssue(
  code: "controller-failed" | "renderer-disconnected",
  face: "service" | "renderer",
  participant?: string,
): Record<string, unknown> {
  const left = code === "renderer-disconnected";
  return {
    code,
    severity: left ? "warning" : "error",
    face,
    ...(participant === undefined ? {} : { participantId: participant }),
    message: left
      ? "Renderer diagnostics are retained but the participant is disconnected."
      : PLUGINS_FIXTURE_RUNTIME_ERROR,
  };
}

/** One plugin's runtime: its record's facts, its service's controller, its renderers and the Doctor's issues. */
function runtimeOf(fields: {
  id: string;
  enabled?: boolean;
  renderer: "none" | "active";
  service: "none" | "active";
  serviceController?: Record<string, unknown>;
  renderers?: readonly Record<string, unknown>[];
  issues: readonly Record<string, unknown>[];
}): Record<string, unknown> {
  const enabled = fields.enabled ?? true;
  return {
    pluginId: fields.id,
    registry: {
      state: enabled ? "enabled" : "disabled",
      installRevision: "fixture",
      manifestHash: PIN,
      grantGeneration: 0,
      renderer: fields.renderer,
      service: fields.service,
    },
    commitEpoch: null,
    serviceController: fields.serviceController ?? null,
    serviceControllerOmitted: false,
    renderers: fields.renderers ?? [],
    omittedRenderers: 0,
    update: null,
    issues: fields.issues,
    omittedIssues: 0,
  };
}

/** MK-5b: each plugin's runtime as fieldd's runtime read says it, for the desktop `PLUGINS_FIXTURE_SNAPSHOT` holds,
 * in fieldd's order (by id): Desk clock, off, keeps the last report of a renderer that failed; Key-value store's
 * service failed; Comment pad's renderer failed in a window that has since left, whose last report fieldd keeps;
 * the iOS Simulator's renderer failed in a window still connected. */
export const PLUGINS_FIXTURE_RUNTIME = PluginRuntimeDiagnosticsSnapshot.parse({
  version: 1,
  generation: 1,
  capturedAt: PLUGINS_FIXTURE_READ_AT,
  plugins: [
    runtimeOf({
      id: "example.desk-clock",
      enabled: false,
      renderer: "active",
      service: "none",
      renderers: [failedRenderer("fixture-window", true)],
      issues: [doctorIssue("controller-failed", "renderer", "fixture-window")],
    }),
    runtimeOf({
      id: "example.kv-service",
      renderer: "none",
      service: "active",
      serviceController: failedController(),
      issues: [doctorIssue("controller-failed", "service")],
    }),
    runtimeOf({
      id: "vibefield.essential",
      renderer: "active",
      service: "none",
      renderers: [failedRenderer("fixture-gone", false)],
      issues: [
        doctorIssue("controller-failed", "renderer", "fixture-gone"),
        doctorIssue("renderer-disconnected", "renderer", "fixture-gone"),
      ],
    }),
    runtimeOf({
      id: "vibefield.simulator",
      renderer: "active",
      service: "none",
      renderers: [failedRenderer("fixture-window", true)],
      issues: [doctorIssue("controller-failed", "renderer", "fixture-window")],
    }),
  ],
  omittedPlugins: 0,
  omittedControllers: 0,
});

/** MK-5b: the same desktop with a plugin this VibeField can't run — Gauge, in development, incompatible — for the
 * plate whose runtime read is `PLUGINS_FIXTURE_RUNTIME`'s. */
export const PLUGINS_FIXTURE_NOT_WORKING_SNAPSHOT = PluginRegistrySnapshot.parse({
  generation: 6,
  problems: [],
  plugins: [
    ...PLUGINS_FIXTURE_SNAPSHOT.plugins,
    {
      ...record({
        id: "example.gauge",
        title: "Gauge",
        version: "0.1.0",
        source: "dev-linked",
        objects: [object("Gauge", "Gauge")],
      }),
      state: "incompatible",
      compatible: false,
    },
  ],
});

/** The same desktop with a community plugin from the list (MK-4c's page
 * plate): it adds two objects, brings a tool for your agents and holds a power
 * it names itself. Its folder calls its maker "Someone Else", which no page
 * reads: the list held calls it "Acme Tools". */
export const PLUGINS_FIXTURE_LISTED_SNAPSHOT = PluginRegistrySnapshot.parse({
  generation: 2,
  problems: [],
  plugins: [
    ...PLUGINS_FIXTURE_SNAPSHOT.plugins,
    // item 573: Brass & Glass, a made-up VibeField set this desktop has from the list (CATALOG_LISTED names it),
    // so its pill is the list's; its three objects hang in two ways
    record({
      id: "vibefield.brass-glass",
      title: "Brass & Glass",
      version: "1.2.0",
      source: "registry",
      objects: BRASS_GLASS_OBJECTS,
      granted: ["canvas.read"],
    }),
    record({
      id: "acme.kanban",
      title: "Kanban",
      version: "2.1.0",
      source: "registry",
      objects: [object("Board", "AcmeBoard", "Board"), object("Card", "AcmeCard", "Card")],
      granted: ["canvas.write", "x.acme.kanban.sync"],
      declares: [
        {
          id: "x.acme.kanban.sync",
          title: "Keep your boards in step",
          description: "Copies a board's cards to the boards you share.",
          risk: "write",
        },
      ],
      tools: [
        {
          name: "add_card",
          title: "Add a card",
          description: "Adds a card to a board.",
          method: "cards.add",
        },
      ],
      registry: {
        indexRef: "index.json",
        artifactSha256: `sha256:${"b".repeat(64)}`,
        publisher: "acme",
        publisherName: "Someone Else",
      },
    }),
  ],
});

/** The same desktop as its powers' switches show it (MK-4c2a's switch plates):
 * the iOS Simulator, on, holds one of the two powers it asks for and had the
 * other taken back; Brass & Glass, made up, on, holds one and asked for one its
 * kind of plugin can't have (item 573: no plugin that ships asks for one here);
 * Desk clock, in development and off, asked for two, one taken back. Each
 * record says what fieldd's would: an off plugin holds no power, and every
 * power it asked for is held or denied. */
export const PLUGINS_FIXTURE_SWITCHES_SNAPSHOT = PluginRegistrySnapshot.parse({
  generation: 3,
  problems: [],
  plugins: [
    record({
      id: "vibefield.simulator",
      title: "iOS Simulator",
      version: "0.1.0",
      source: "bundled",
      objects: [SIMULATOR_OBJECT],
      granted: ["surface.attach"],
      denied: [{ capability: "surface.simulator", reason: "revoked" }],
      requested: SIMULATOR_POWERS,
    }),
    record({
      id: "vibefield.brass-glass",
      title: "Brass & Glass",
      version: "1.2.0",
      source: "registry",
      objects: BRASS_GLASS_OBJECTS,
      granted: ["canvas.read"],
      denied: [{ capability: "process.spawn", reason: "entry-kind" }],
      requested: ["canvas.read", "process.spawn"],
    }),
    ESSENTIAL_RECORD,
    record({
      id: "example.desk-clock",
      title: "Desk clock",
      version: "0.3.0",
      source: "dev-linked",
      enabled: false,
      objects: [object("Clock", "DeskClock")],
      denied: [{ capability: "net.outbound", reason: "revoked" }],
      requested: ["canvas.read", "net.outbound"],
    }),
    record({
      id: "example.kv-service",
      title: "Key-value store",
      version: "0.2.0",
      source: "sideload",
      service: "active",
    }),
  ],
});

/** The same desktop as a plugin's settings show it (MK-4c2b's plates): Brass & Glass, made up, on, declares one
 * setting of each kind the page draws, and one it can't; Desk clock, in development and off, one that syncs; a
 * plugin from the list, one that syncs, and a Sideloaded one, one kept on this desktop alone (made up: the example
 * declares none), which their pages carry since N18, as a Built in plugin's does. The iOS Simulator and Comment pad
 * declare none, as they ship (item 573). */
export const PLUGINS_FIXTURE_SETTINGS_SNAPSHOT = PluginRegistrySnapshot.parse({
  generation: 4,
  problems: [],
  plugins: [
    record({
      id: "vibefield.simulator",
      title: "iOS Simulator",
      version: "0.1.0",
      source: "bundled",
      objects: [SIMULATOR_OBJECT],
      granted: SIMULATOR_POWERS,
    }),
    record({
      id: "vibefield.brass-glass",
      title: "Brass & Glass",
      version: "1.2.0",
      source: "registry",
      objects: BRASS_GLASS_OBJECTS,
      granted: ["canvas.read"],
      settings: {
        showFrame: {
          title: "Show the brass frames",
          description: "The rim around its face.",
          scope: "user",
          schema: { type: "boolean", default: true },
        },
        units: {
          title: "Units",
          scope: "user",
          schema: { type: "string", enum: ["Metric", "Imperial", "Nautical"] },
        },
        rate: {
          title: "Readings per second",
          description: "How often an instrument is read on your desk.",
          scope: "device",
          schema: { type: "integer", minimum: 1, maximum: 60, default: 30 },
        },
        caption: {
          title: "Caption under each instrument",
          scope: "user",
          schema: { type: "string", default: "" },
        },
        token: {
          title: "Weather service token",
          description: "Kept on this Mac.",
          scope: "secret",
          schema: { type: "string" },
        },
        calibrations: {
          title: "Calibrations",
          scope: "user",
          schema: { type: "array" },
        },
      },
    }),
    ESSENTIAL_RECORD,
    record({
      id: "example.desk-clock",
      title: "Desk clock",
      version: "0.3.0",
      source: "dev-linked",
      enabled: false,
      objects: [object("Clock", "DeskClock")],
      settings: {
        secondHand: {
          title: "Second hand",
          scope: "user",
          schema: { type: "boolean", default: true },
        },
      },
    }),
    record({
      id: "acme.kanban",
      title: "Kanban",
      version: "2.1.0",
      source: "registry",
      objects: [object("Board", "AcmeBoard", "Board")],
      settings: {
        columns: { title: "Columns on a new board", scope: "user", schema: { type: "integer" } },
      },
    }),
    record({
      id: "example.kv-service",
      title: "Key-value store",
      version: "0.2.0",
      source: "sideload",
      service: "active",
      settings: {
        limit: { title: "Largest value", scope: "device", schema: { type: "integer" } },
      },
    }),
  ],
});

/** What the settings plates' fieldd keeps: Brass & Glass's frame turned off, units chosen and a token kept (its value
 * never here); every other setting unset, so its page shows the declared default. */
export const PLUGINS_FIXTURE_SETTINGS: PluginsFixtureSettings = {
  "vibefield.brass-glass": {
    showFrame: { value: false },
    units: { value: "Imperial" },
    token: { secret: true, kept: true },
  },
};

/** The unread plate's fieldd (MK-4c2b, Unread): the settings plates' own, with Brass & Glass's readings
 * each second one it refuses to read. */
export const PLUGINS_FIXTURE_SETTINGS_UNREAD: PluginsFixtureSettings = {
  ...PLUGINS_FIXTURE_SETTINGS,
  "vibefield.brass-glass": {
    ...PLUGINS_FIXTURE_SETTINGS["vibefield.brass-glass"],
    rate: { unread: true },
  },
};

/** BP-S6 (2026-11-27): the Browser's one object as it ships (`plugins/browser-pane`'s manifest): a pane on a shelf
 * under Portals. */
const BROWSER_OBJECT = {
  type: "vibefield.browser-pane",
  title: "Browser",
  description: "A live web page at any screen size. Each profile keeps its own sign-ins.",
  agent: agentSays(
    "Your agents can open pages of their own and work them. They never touch yours.",
  ),
  schemaVersion: 1,
  size: { w: 698.16, h: 461.94 },
  binding: { kind: "browserPane" },
  tray: {
    category: "portals",
    label: "Browser",
    order: 0,
    local: true,
    hang: {
      w: 209.45,
      h: 138.58,
      accessory: "shelf",
      pegs: [
        [-2, 0.5],
        [2, 0.5],
      ],
    },
  },
};

/** BP-S6: the Browser's settings rows as its manifest declares them (DESIGN.md §8 "The Browser's rows", §9's words):
 * this Mac's browser profiles, a list, and Clear all browsing data, an act, both served by the host for the power it
 * holds, `surface.browser`. `plugins-settings-rows.test.tsx` holds them equal to the manifest's. */
export const BROWSER_SETTINGS_ROWS: readonly Record<string, unknown>[] = [
  {
    kind: "list",
    id: "profiles",
    title: "Browser profiles",
    description: "Each keeps its own sign-ins and site data, on this Mac.",
    servedBy: { power: "surface.browser", source: "profiles" },
    itemActs: [
      {
        id: "clear",
        act: "Clear data…",
        ask: {
          line: "This signs {name} out of every site and deletes what its sites stored on this Mac. Its open pages reload.",
          confirm: "Clear data",
        },
        destroys: true,
      },
      {
        id: "delete",
        act: "Delete…",
        ask: {
          line: "This deletes {name} and what its sites stored on this Mac. Its panes stay on your desk and ask for another profile.",
          confirm: "Delete",
        },
        destroys: true,
        removes: true,
      },
    ],
    add: { act: "New browser profile…", confirm: "Create" },
  },
  {
    kind: "act",
    id: "clear-all",
    title: "Clear all browsing data",
    description: "Signs every profile out of every site, open or not.",
    servedBy: { power: "surface.browser", source: "clear-all" },
    act: "Clear all data…",
    ask: {
      line: "This signs every browser profile out of every site and deletes what their sites stored on this Mac, open or not. Open pages reload.",
      confirm: "Clear all data",
    },
    destroys: true,
  },
];

/** BP-S6: the desktop the Browser's page plates show: the iOS Simulator and Comment pad as they ship, and the Browser,
 * Built in, holding both powers it asks for, with its settings rows. */
export const PLUGINS_FIXTURE_BROWSER_SNAPSHOT = PluginRegistrySnapshot.parse({
  generation: 6,
  problems: [],
  plugins: [
    record({
      id: "vibefield.browser-pane",
      title: "Browser",
      version: "0.1.0",
      source: "bundled",
      objects: [BROWSER_OBJECT],
      granted: ["surface.attach", "surface.browser"],
      rows: BROWSER_SETTINGS_ROWS,
    }),
    record({
      id: "vibefield.simulator",
      title: "iOS Simulator",
      version: "0.1.0",
      source: "bundled",
      objects: [SIMULATOR_OBJECT],
      granted: SIMULATOR_POWERS,
    }),
    ESSENTIAL_RECORD,
  ],
});

/** MK-S1 (2026-12-16): the packs a desktop has as VibeField ships them — the Essential pack, the Browser and the iOS
 * Simulator, every one installed and every object on the pegboard. */
export const PACKS_FIXTURE_SNAPSHOT = PluginRegistrySnapshot.parse({
  generation: 7,
  problems: [],
  offPegboard: [],
  plugins: [
    ESSENTIAL_RECORD,
    record({
      id: "vibefield.browser-pane",
      title: "Browser",
      description:
        "Live web pages on your desk: browse them, sign in, and choose the device they're shown at. No account needed.",
      version: "0.1.0",
      source: "bundled",
      objects: [BROWSER_OBJECT],
      granted: ["surface.attach", "surface.browser"],
      rows: BROWSER_SETTINGS_ROWS,
      picture: { columns: 1 },
    }),
    record({
      id: "vibefield.simulator",
      title: "iOS Simulator",
      description:
        "Run iPhones from Xcode on your desk: choose a model and an iOS version, then tap and type into them. No account needed.",
      version: "0.1.0",
      source: "bundled",
      objects: [SIMULATOR_OBJECT],
      granted: SIMULATOR_POWERS,
      picture: { columns: 1 },
    }),
  ],
});

/** The same desktop with the Browser removed: it came with VibeField, so it is turned off, and its mat offers Install. */
export const PACKS_FIXTURE_REMOVED_SNAPSHOT = PluginRegistrySnapshot.parse({
  ...PACKS_FIXTURE_SNAPSHOT,
  generation: 8,
  plugins: PACKS_FIXTURE_SNAPSHOT.plugins.map((plugin) =>
    plugin.id === "vibefield.browser-pane"
      ? { ...plugin, enabled: false, state: "disabled", grantedCapabilities: [] }
      : plugin,
  ),
});

/** A desktop's snapshot with the packs VibeField ships beside its own plugins (one it holds already is its own). */
export function withPacks(snapshot: PluginRegistrySnapshot): PluginRegistrySnapshot {
  const own = new Set(snapshot.plugins.map((plugin) => plugin.id));
  return {
    ...snapshot,
    offPegboard: snapshot.offPegboard ?? [],
    plugins: [
      ...PACKS_FIXTURE_SNAPSHOT.plugins.filter((plugin) => !own.has(plugin.id)),
      ...snapshot.plugins,
    ],
  };
}

/** BP-S6: how a plate's or a test's browser profiles answer (main's door from BP-S3, in memory): each change at once,
 * refused as main refuses one (`refusal`), or never; and a list main can't read. BP-S7 (2026-11-27): `named`, how many
 * named profiles the Mac holds at the start (Work and Personal lead them; absent, those two), up to main's cap. */
export interface BrowserProfilesFixture {
  readonly acts?: PluginsFixtureActs;
  readonly refusal?: BrowserProfilesRefusal;
  readonly unreadable?: boolean;
  readonly named?: number;
}

/** One of the fixture's profiles: its record, whether its folder is on disk, and its pages open now. */
interface FixtureProfile {
  readonly record: BrowserProfileRecord;
  readonly stored: boolean;
  readonly open: number;
}

const FIXTURE_MADE_AT = new Date(PLUGINS_FIXTURE_READ_AT).toISOString();

/** BP-S6: this Mac's browser profiles as main keeps them, for the Browser's page plates: Default and two named, Work
 * (violet) and Personal (aqua). Default and Work have stored site data and one open page each, and Personal nothing. A
 * Clear counts as main's does (`browser-data.ts`): each profile whose folder is on disk, and its open pages, which
 * reload; a folder stays once made. Every change is told to each `onChanged`, as main tells every window, and moves
 * nothing past this host. */
export function browserProfilesFixtureHost(
  fixture: BrowserProfilesFixture = {},
): FieldBrowserProfilesHost {
  const profiles: FixtureProfile[] = [
    {
      record: {
        id: `p-${"w".repeat(24)}`,
        label: "Work",
        color: "violet",
        createdAt: FIXTURE_MADE_AT,
      },
      stored: true,
      open: 1,
    },
    {
      record: {
        id: `p-${"h".repeat(24)}`,
        label: "Personal",
        color: "aqua",
        createdAt: FIXTURE_MADE_AT,
      },
      stored: false,
      open: 0,
    },
  ];
  // BP-S7: more named profiles where a plate or a test asks for them, each in the next light dealt, nothing stored
  const start = Math.min(fixture.named ?? profiles.length, BROWSER_PROFILES_NAMED_MAX);
  profiles.length = Math.min(profiles.length, start);
  for (let n = profiles.length; n < start; n += 1) {
    profiles.push({
      record: {
        id: `p-s${String(n).padStart(23, "0")}`,
        label: `Profile ${n + 1}`,
        color: BROWSER_PROFILE_COLORS[n % BROWSER_PROFILE_COLORS.length] ?? "violet",
        createdAt: FIXTURE_MADE_AT,
      },
      stored: false,
      open: 0,
    });
  }
  const desk = { stored: true, open: 1 };
  const removed: string[] = [];
  let lastUsed = "desk";
  let made = 0;
  const heard = new Set<(list: BrowserProfiles) => void>();
  const listNow = (): BrowserProfiles =>
    BrowserProfiles.parse({ profiles: profiles.map((p) => p.record), removed, lastUsed });
  const told = (): void => {
    const list = listNow();
    for (const handler of heard) handler(list);
  };
  const refused = { status: "refused" as const, reason: fixture.refusal ?? "unwritable" };
  /** a change, as the fixture answers it: done, refused, or never */
  const change = <T>(done: () => T): Promise<T | typeof refused> => {
    if (fixture.acts === "pending") return new Promise(() => undefined);
    if (fixture.acts === "refuses") return Promise.resolve(refused);
    const answer = done();
    told();
    return Promise.resolve(answer);
  };
  const named = (id: string): FixtureProfile | undefined =>
    profiles.find((profile) => profile.record.id === id);
  const at = (id: string): number => profiles.findIndex((profile) => profile.record.id === id);
  return {
    list: () =>
      Promise.resolve(
        fixture.unreadable === true
          ? BrowserProfilesListResult.parse({ status: "unreadable", problem: "corrupt" })
          : BrowserProfilesListResult.parse({ status: "listed", list: listNow() }),
      ),
    create: ({ label, color }) =>
      change(() => {
        // BP-S7 (the cap): main refuses a profile past the most a Mac keeps, as `full`
        if (profiles.length >= BROWSER_PROFILES_NAMED_MAX)
          return { ...refused, reason: "full" as const };
        made += 1;
        const record = {
          id: `p-n${String(made).padStart(23, "0")}`,
          label,
          color,
          createdAt: FIXTURE_MADE_AT,
        };
        profiles.push({ record, stored: false, open: 0 });
        return { status: "done" as const, profile: record };
      }),
    rename: ({ id, label }) =>
      change(() => {
        const index = at(id);
        const was = profiles[index];
        if (was === undefined) return { ...refused, reason: "not-listed" as const };
        profiles[index] = { ...was, record: { ...was.record, label } };
        return { status: "done" as const, profile: { ...was.record, label } };
      }),
    recolor: ({ id, color }) =>
      change(() => {
        const index = at(id);
        const was = profiles[index];
        if (was === undefined) return { ...refused, reason: "not-listed" as const };
        profiles[index] = { ...was, record: { ...was.record, color } };
        return { status: "done" as const, profile: { ...was.record, color } };
      }),
    // BP-S7 (2026-11-27): main's delete door, as main does it — off the list (its id kept removed), its data cleared
    // and its open pages ended in the one request
    delete: ({ id }) =>
      change(() => {
        const index = at(id);
        if (index < 0) return { ...refused, reason: "not-listed" as const };
        profiles.splice(index, 1);
        removed.push(id);
        if (lastUsed === id) lastUsed = "desk";
        return { status: "done" as const };
      }),
    setLastUsed: ({ ref }) =>
      change(() => {
        lastUsed = ref;
        return { status: "done" as const };
      }),
    clear: (request) => {
      const cleared =
        "all" in request
          ? [desk, ...profiles]
          : [request.profile === "desk" ? desk : named(request.profile)];
      if (cleared.some((one) => one === undefined)) {
        return Promise.resolve({ ...refused, reason: "not-listed" as const });
      }
      const on = cleared.filter((one) => one?.stored === true);
      const counts = {
        profiles: on.length,
        pages: on.reduce((sum, one) => sum + (one?.open ?? 0), 0),
      };
      if (fixture.acts === "pending") return new Promise(() => undefined);
      if (fixture.acts === "refuses") return Promise.resolve(refused);
      return Promise.resolve(counts);
    },
    onChanged: (handler) => {
      heard.add(handler);
      return () => heard.delete(handler);
    },
  };
}

/** MK-O3D: the same desktop as the stop holds it (O3-C; James's MK-O3 pick, "Stop"): Kanban, a
 * plugin by other people, held while community plugins are off. It is off as if turned off, holds
 * no power, draws nothing, and fieldd says why (`held`); the powers it asked for are the ones it
 * holds when on (the listed plates' Kanban). */
export const PLUGINS_FIXTURE_HELD_SNAPSHOT = PluginRegistrySnapshot.parse({
  generation: 5,
  problems: [],
  plugins: [
    ...PLUGINS_FIXTURE_SNAPSHOT.plugins,
    {
      ...record({
        id: "acme.kanban",
        title: "Kanban",
        version: "2.1.0",
        source: "registry",
        enabled: false,
        objects: [object("Board", "AcmeBoard", "Board"), object("Card", "AcmeCard", "Card")],
        requested: ["canvas.write", "x.acme.kanban.sync"],
        declares: [
          {
            id: "x.acme.kanban.sync",
            title: "Keep your boards in step",
            description: "Copies a board's cards to the boards you share.",
            risk: "write",
          },
        ],
      }),
      renderer: "inactive",
      held: "community-off",
    },
  ],
});

/** MK-O3D: a plate's or a test's community switch door: it answers at once, with a refusal, or
 * never, as a switch's does, and moves nothing, as fieldd's answer moves nothing: the preferences
 * a plate or a test hands next do. */
export function communityFixtureDoor(
  acts: PluginsFixtureActs = "answers",
): (on: boolean) => Promise<void> {
  return () =>
    acts === "answers"
      ? Promise.resolve()
      : acts === "refuses"
        ? Promise.reject(new Error(PLUGINS_FIXTURE_REFUSAL))
        : new Promise<void>(() => undefined);
}

/** What a fixture's fieldd answers for a download (O2-C), by plugin: the row the card is read from. Desk things,
 * from the shelf's list, adds four objects and asks for two powers. Any other plugin's download is refused. */
export const PLUGINS_FIXTURE_DOWNLOADS: Readonly<Record<string, PluginRecord>> = {
  "vibefield.desk-things": PluginRecord.parse(
    record({
      id: "vibefield.desk-things",
      title: "Desk things",
      version: "1.0.0",
      source: "registry",
      objects: [
        object("Clock", "DeskThingsClock", "Clock"),
        object("Calendar", "DeskThingsCalendar", "Calendar"),
        object("Timer", "DeskThingsTimer", "Timer"),
        object("Ruler", "DeskThingsRuler", "Ruler"),
      ],
      granted: ["canvas.read", "storage.self"],
    }),
  ),
};

/** MK-UC's UC-C: the plugins a desktop has, with three from the plugin list that the list holds newer releases of
 * (Updates' plates): Burndown 0.6.0, one object; Notes 0.6.1, no object, a service; Timers 1.0.0, a Timer and a
 * Stopwatch. */
export const PLUGINS_FIXTURE_OUTDATED_SNAPSHOT = PluginRegistrySnapshot.parse({
  generation: 5,
  problems: [],
  plugins: [
    ...PLUGINS_FIXTURE_SNAPSHOT.plugins,
    record({
      id: "vibefield.burndown",
      title: "Burndown",
      version: "0.6.0",
      source: "registry",
      objects: [object("Burndown", "VfBurndownChart", "Burndown")],
      granted: ["canvas.read"],
    }),
    record({
      id: "vibefield.notes",
      title: "Notes",
      version: "0.6.1",
      source: "registry",
      service: "active",
      granted: ["storage.self"],
    }),
    record({
      id: "vibefield.timers",
      title: "Timers",
      version: "1.0.0",
      source: "registry",
      objects: [
        object("Timer", "VfTimer", "Timer"),
        object("Stopwatch", "VfStopwatch", "Stopwatch"),
      ],
      granted: ["canvas.read"],
    }),
  ],
});

/** MK-UC's UC-C: the list held for Updates' plates: Burndown 0.7.0, which needs a newer VibeField; Notes 0.7.0,
 * published Nov 7; Timers 1.1.0, whose listing keeps the Timer, adds an Alarm and drops the Stopwatch. Two of
 * them can be taken, as the Me row counts. */
export const CATALOG_UPDATES = PluginsCatalog.parse({
  ...CATALOG_FIXTURES.ready,
  updates: 2,
  plugins: [
    ...CATALOG_FIXTURES.ready.plugins,
    {
      id: "vibefield.burndown",
      listedAs: "vibefield",
      latest: release("vibefield.burndown", "0.7.0"),
      compatible: false,
      listing: {
        title: "Burndown",
        objects: [{ type: "VfBurndownChart", label: "Burndown", category: "things" }],
      },
    },
    {
      id: "vibefield.notes",
      listedAs: "vibefield",
      latest: {
        ...release("vibefield.notes", "0.7.0"),
        // Nov 7, 2025, at noon UTC: the row says "Nov 7" in every time zone from UTC−12 to UTC+11
        publishedAt: Date.UTC(2025, 10, 7, 12),
      },
      compatible: true,
      listing: { title: "Notes", publisherName: "VibeField", objects: [] },
    },
    {
      id: "vibefield.timers",
      listedAs: "vibefield",
      latest: release("vibefield.timers", "1.1.0"),
      compatible: true,
      listing: {
        title: "Timers",
        publisherName: "VibeField",
        objects: [
          { type: "VfTimer", label: "Timer", category: "things" },
          { type: "VfAlarm", label: "Alarm", category: "things" },
        ],
      },
    },
  ],
});

/** MK-UC's UC-C: what a fixture's fieldd answers for an update's download. */
interface PluginsFixtureUpdateDownload {
  /** the row the card is read from */
  readonly record: PluginRecord;
  /** the version you have */
  readonly from: string;
  /** what it can do that the version you have can't */
  readonly asksFor: string[];
}

type UpdateDownloads = Readonly<Record<string, PluginsFixtureUpdateDownload>>;

/** MK-UC's UC-C: an update's download, by plugin: Notes 0.7.0 can also reach the internet; Timers 1.1.0 asks for
 * nothing new and drops the Stopwatch. Any other plugin's, or another version's, is refused. */
const PLUGINS_FIXTURE_UPDATE_DOWNLOADS: UpdateDownloads = {
  "vibefield.notes": {
    record: PluginRecord.parse(
      record({
        id: "vibefield.notes",
        title: "Notes",
        version: "0.7.0",
        source: "registry",
        service: "active",
        granted: ["storage.self", "net.outbound"],
      }),
    ),
    from: "0.6.1",
    asksFor: ["net.outbound"],
  },
  "vibefield.timers": {
    record: PluginRecord.parse(
      record({
        id: "vibefield.timers",
        title: "Timers",
        version: "1.1.0",
        source: "registry",
        objects: [object("Timer", "VfTimer", "Timer"), object("Alarm", "VfAlarm", "Alarm")],
        granted: ["canvas.read"],
      }),
    ),
    from: "1.0.0",
    asksFor: [],
  },
};

/** This desktop's roster as a fixture's fieldd answers it (O2-C): studio, the desktop the plate stands on; mini and
 * tower, whose VibeField has said itself; and a phone on the tailnet that runs none, which no card counts. */
export const PLUGINS_FIXTURE_ROSTER = DeviceListResult.parse({
  devices: [
    {
      deviceId: "fixture-studio",
      name: "studio",
      platform: "darwin",
      fielddVersion: "0.9.0",
      self: true,
      online: true,
      lastSeenAt: PLUGINS_FIXTURE_READ_AT,
    },
    {
      deviceId: "fixture-tower",
      name: "tower",
      platform: "win32",
      fielddVersion: "0.9.0",
      self: false,
      online: false,
      lastSeenAt: PLUGINS_FIXTURE_READ_AT,
    },
    {
      deviceId: "fixture-mini",
      name: "mini",
      platform: "darwin",
      fielddVersion: "0.9.0",
      self: false,
      online: true,
      lastSeenAt: PLUGINS_FIXTURE_READ_AT,
    },
    {
      deviceId: "fixture-phone",
      name: "iPhone",
      self: false,
      online: true,
      lastSeenAt: PLUGINS_FIXTURE_READ_AT,
    },
  ],
}).devices;
