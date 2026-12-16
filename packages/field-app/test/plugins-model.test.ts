import {
  type PluginRecord,
  type PluginRegistrySnapshot,
  PluginsCatalog,
  SettingsGetResult,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  CATALOG_FIXTURES,
  PLUGINS_FIXTURE_HELD_SNAPSHOT,
  PLUGINS_FIXTURE_NOW,
  PLUGINS_FIXTURE_READ_AT,
  PLUGINS_FIXTURE_SETTINGS_SNAPSHOT,
  PLUGINS_FIXTURE_SNAPSHOT,
  PLUGINS_FIXTURE_SWITCHES_SNAPSHOT,
} from "../src/design-system/plugins-fixtures";
import {
  controlsHere,
  listLine,
  listState,
  type PageSetting,
  type PluginsRead,
  packPowers,
  pluginsLayout,
  powerSwitchOf,
  refusalStale,
  settingAct,
  settingDraft,
  settingKind,
  settingsOf,
  settingToSend,
} from "../src/frame/plugins/plugins-model";
import * as words from "../src/frame/plugins/plugins-words";

// MK-4a — the Plugins popup's model (DESIGN.md §8 "Plugins — the frame's second popup", §9 "The plugins'
// words"): its place in a window (MK-E1), what Discover and Updates say in each state of the read, the foot,
// and Installed's rows from the registry snapshot; MK-4c adds a plugin's page, read only, and the hot row's walk;
// MK-4c2a, which plugins carry switches here and where each stands; MK-4c2b, a plugin's settings on its page.

const answered = (catalog: PluginsCatalog): PluginsRead => ({ kind: "answered", catalog });
const when = words.listTime(PLUGINS_FIXTURE_READ_AT, PLUGINS_FIXTURE_NOW);

describe("where the popup stands (MK-E1)", () => {
  it("is 960 × 640 at 60…700 in the default 1180 × 780 window, 110 in from each side", () => {
    expect(pluginsLayout(1180, 780)).toEqual({ width: 960, height: 640, top: 60 });
  });

  it("clamps to min(960, W − 48) × min(640, H − 140) in a smaller window", () => {
    expect(pluginsLayout(800, 600)).toEqual({ width: 752, height: 460, top: 60 });
  });

  it("stays centred in the band between the head and the line in a taller one", () => {
    expect(pluginsLayout(1400, 1000)).toEqual({ width: 960, height: 640, top: 170 });
  });

  it("never goes below nothing", () => {
    expect(pluginsLayout(10, 10)).toEqual({ width: 0, height: 0, top: 60 });
  });
});

describe("where the plugin list stands, in each state of the read", () => {
  it("says the read before fieldd answers, and says it when neither door answers", () => {
    expect(listState({ kind: "asking" }, true)).toEqual({ kind: "reading" });
    expect(listState({ kind: "away" }, false)).toEqual({ kind: "away" });
  });

  it("says no registry is configured, whatever the read", () => {
    expect(listState(answered(CATALOG_FIXTURES.unconfigured), true)).toEqual({
      kind: "unconfigured",
    });
  });

  it("with no list held: the read, offline or a list VibeField couldn't use", () => {
    expect(listState(answered(CATALOG_FIXTURES.unread), false)).toEqual({ kind: "reading" });
    expect(listState(answered(CATALOG_FIXTURES.unreachable), true)).toEqual({ kind: "reading" });
    expect(listState(answered(CATALOG_FIXTURES.unreachable), false)).toEqual({
      kind: "no-list",
      words: words.NO_LIST.unreachable,
    });
    expect(listState(answered(CATALOG_FIXTURES.refused), false)).toEqual({
      kind: "no-list",
      words: words.NO_LIST.refused,
    });
  });

  it("with a list held, its count, in every state (Q2: a state no build reaches today)", () => {
    for (const state of ["ready", "reading", "stale", "unreachable", "refused"] as const) {
      const catalog = PluginsCatalog.parse({ ...CATALOG_FIXTURES.ready, state });
      expect(listState(answered(catalog), false)).toEqual({
        kind: "held",
        words: "1 plugin, 3 objects",
      });
    }
  });
});

describe("the list's line after the last mat (§9 'Reading the list')", () => {
  const foot = (read: PluginsRead, reading = false) => listLine(read, reading, PLUGINS_FIXTURE_NOW);

  it("says no time, and nothing at all, when no registry is configured", () => {
    expect(foot(answered(CATALOG_FIXTURES.unconfigured), true)).toBeNull();
  });

  it("says the read with no list, and the list's time while a read runs over one", () => {
    expect(foot({ kind: "asking" }, true)?.words).toBe(words.READING);
    expect(foot(answered(CATALOG_FIXTURES.unread))?.words).toBe(words.READING);
    expect(foot(answered(CATALOG_FIXTURES.ready), true)?.words).toBe(
      `Reading the plugin list… · showing the list from ${when}`,
    );
  });

  it("says what a held list holds and when it was read", () => {
    expect(foot(answered(CATALOG_FIXTURES.ready))).toEqual({
      words: `1 plugin, 3 objects · checked ${when}`,
      attention: false,
    });
  });

  it("is honest offline, about a list it couldn't use, and about one past its date", () => {
    const held = (state: "unreachable" | "refused" | "stale") =>
      answered(PluginsCatalog.parse({ ...CATALOG_FIXTURES.ready, state }));
    expect(foot(held("unreachable"))?.words).toBe(`Offline · the list from ${when}`);
    expect(foot(held("refused"))?.words).toBe(words.CATALOG_FOOT.refused);
    expect(foot(held("stale"))).toEqual({ words: words.CATALOG_FOOT.stale, attention: true });
    expect(foot(answered(CATALOG_FIXTURES.unreachable))?.words).toBe(words.NO_LIST.unreachable);
    expect(foot(answered(CATALOG_FIXTURES.refused))?.words).toBe(words.NO_LIST.refused);
  });

  it("says the clock today and the day before it otherwise", () => {
    const at = new Date(2026, 10, 6, 9, 5).getTime();
    expect(words.listTime(at, new Date(2026, 10, 6, 23, 0).getTime())).toBe("09:05");
    expect(words.listTime(at, new Date(2026, 10, 11, 14, 2).getTime())).toBe("Nov 6, 09:05");
  });
});

/** A record of a fixture snapshot, by id. */
function recordOf(snapshot: PluginRegistrySnapshot, id: string): PluginRecord {
  const record = snapshot.plugins.find((plugin) => plugin.id === id);
  if (record === undefined) throw new Error(`the fixture holds no ${id}`);
  return record;
}

/** One of Brass & Glass's settings, as its page draws it (MK-4c2b's fixture; item 573: a made-up set, since no
 * plugin that ships declares a setting). */
function brassGlassSetting(key: string): PageSetting {
  const record = recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "vibefield.brass-glass");
  const setting = settingsOf(record)?.rows.find((row) => row.key === key);
  if (setting === undefined) throw new Error(`the fixture's Brass & Glass declares no ${key}`);
  return setting;
}

describe('a pack\'s powers on its page (MK-4c2a; §8 "In packs", "Details": What it can do)', () => {
  it("stand for every plugin, whatever its source, but one held while community plugins are off (N18)", () => {
    for (const record of PLUGINS_FIXTURE_SWITCHES_SNAPSHOT.plugins)
      expect(controlsHere(record)).toBe(true);
    const held = PLUGINS_FIXTURE_HELD_SNAPSHOT.plugins.find(
      (plugin) => plugin.held === "community-off",
    );
    expect(held === undefined ? undefined : controlsHere(held)).toBe(false);
  });

  it("lists each power a Built in plugin asked for, with its switch: one taken back stands off", () => {
    const simulators = recordOf(PLUGINS_FIXTURE_SWITCHES_SNAPSHOT, "vibefield.simulator");
    const powers = packPowers(simulators, PLUGINS_FIXTURE_SWITCHES_SNAPSHOT, false);
    expect(powers.map((power) => [power.key, power.switch, power.cant])).toEqual([
      ["surface.attach", true, null],
      ["surface.simulator", false, null],
    ]);
    expect(powers.every((power) => powerSwitchOf(simulators, power.key)?.live === true)).toBe(true);
  });

  it("says why a power its kind of plugin can't have can't be had, with no switch (item 573)", () => {
    const brassGlass = recordOf(PLUGINS_FIXTURE_SWITCHES_SNAPSHOT, "vibefield.brass-glass");
    expect(
      packPowers(brassGlass, PLUGINS_FIXTURE_SWITCHES_SNAPSHOT, false).map((power) => [
        power.key,
        power.switch,
        power.cant,
      ]),
    ).toEqual([
      ["canvas.read", true, null],
      ["process.spawn", null, words.SWITCH_WORDS.cant["entry-kind"]],
    ]);
  });

  it("shows an off plugin's powers as fieldd grants them once on, taking no press", () => {
    const clock = recordOf(PLUGINS_FIXTURE_SWITCHES_SNAPSHOT, "example.desk-clock");
    expect(clock.grantedCapabilities).toEqual([]);
    expect(
      packPowers(clock, PLUGINS_FIXTURE_SWITCHES_SNAPSHOT, false).map((power) => [
        power.key,
        power.switch,
      ]),
    ).toEqual([
      ["canvas.read", true],
      ["net.outbound", false],
    ]);
    expect(powerSwitchOf(clock, "canvas.read")?.live).toBe(false);
    const on: PluginRecord = {
      ...clock,
      enabled: true,
      state: "enabled",
      grantedCapabilities: ["canvas.read"],
    };
    expect(
      packPowers(on, PLUGINS_FIXTURE_SWITCHES_SNAPSHOT, false).map((power) => power.switch),
    ).toEqual([true, false]);
    expect(powerSwitchOf(on, "canvas.read")?.live).toBe(true);
  });

  it("calls a refusal stale once the snapshot shows its switch the way it was being turned (VF-PM 19:05:12Z, 4)", () => {
    const snapshot = PLUGINS_FIXTURE_SWITCHES_SNAPSHOT;
    const off = {
      ...snapshot,
      plugins: snapshot.plugins.map((plugin) =>
        plugin.id === "vibefield.simulator"
          ? { ...plugin, enabled: false, state: "disabled" as const, grantedCapabilities: [] }
          : plugin,
      ),
    };
    const turningOff = { id: "vibefield.simulator", capability: null, turningOn: false };
    expect([refusalStale(turningOff, snapshot), refusalStale(turningOff, off)]).toEqual([
      false,
      true,
    ]);
    const granting = {
      id: "vibefield.simulator",
      capability: "surface.simulator",
      turningOn: true,
    };
    const granted = {
      ...snapshot,
      plugins: snapshot.plugins.map((plugin) =>
        plugin.id === "vibefield.simulator"
          ? {
              ...plugin,
              grantedCapabilities: [...plugin.grantedCapabilities, "surface.simulator"],
              deniedCapabilities: plugin.deniedCapabilities.filter(
                (entry) => entry.capability !== "surface.simulator",
              ),
            }
          : plugin,
      ),
    };
    expect([refusalStale(granting, snapshot), refusalStale(granting, granted)]).toEqual([
      false,
      true,
    ]);
    // a plugin gone from the snapshot leaves nothing to say
    expect(refusalStale({ ...turningOff, id: "gone.plugin" }, snapshot)).toBe(true);
  });

  it("calls an object's pegboard refusal stale once the snapshot shows it hanging the way it was being turned (MK-D9)", () => {
    const off = { ...PLUGINS_FIXTURE_SWITCHES_SNAPSHOT, offPegboard: ["desk.note"] };
    const turningOn = {
      id: "vibefield.essential",
      capability: null,
      turningOn: true,
      object: "desk.note",
    };
    expect(refusalStale(turningOn, off)).toBe(false);
    expect(refusalStale(turningOn, { ...off, offPegboard: [] })).toBe(true);
    expect(refusalStale({ ...turningOn, turningOn: false }, off)).toBe(true);
  });
});

describe("a plugin's settings (MK-4c2b; §8 'Its settings', corrected for James's MK-O6)", () => {
  it("draws each setting by what its schema declares, as Settings → Plugins does", () => {
    expect(settingKind("secret", { type: "string" })).toBe("secret");
    expect(settingKind("user", { type: "string", enum: ["a", "b"] })).toBe("choice");
    expect(settingKind("user", { type: "string" })).toBe("text");
    expect(settingKind("device", { type: "integer" })).toBe("integer");
    expect(settingKind("user", { type: "number" })).toBe("number");
    expect(settingKind("user", { type: "boolean" })).toBe("switch");
    expect(settingKind("user", { type: "array" })).toBe("unsupported");
    expect(settingKind("user", {})).toBe("unsupported");
  });

  it("lists a plugin's settings, from the list, in its order, with its own words and bounds, and says where they go back", () => {
    const brassGlass = recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "vibefield.brass-glass");
    const settings = settingsOf(brassGlass);
    expect(settings?.rows.map((setting) => [setting.key, setting.kind])).toEqual([
      ["showFrame", "switch"],
      ["units", "choice"],
      ["rate", "integer"],
      ["caption", "text"],
      ["token", "secret"],
      ["calibrations", "unsupported"],
    ]);
    expect(settings?.rows[2]).toEqual({
      key: "rate",
      title: "Readings per second",
      description: "How often an instrument is read on your desk.",
      kind: "integer",
      options: [],
      min: 1,
      max: 60,
      fallback: 30,
    });
    expect(settings?.rows[1]?.options).toEqual(["Metric", "Imperial", "Nautical"]);
    expect(settings?.rows[1]?.description).toBeNull();
    expect([settings?.live, settings?.foot, settings?.offLine]).toEqual([
      true,
      words.SETTINGS_WORDS.footSynced,
      null,
    ]);
    // no Undo and no Redo on the page (James's MK-O6), and no "Reset": Back to default (MK-4c2c)
    // BP-S6: and the rows that keep no value beside the values (none on Brass & Glass)
    expect(Object.keys(settings ?? {}).sort()).toEqual([
      "foot",
      "live",
      "offLine",
      "rows",
      "served",
    ]);
    expect(settings?.served).toEqual([]);
    expect(Object.values(words.SETTINGS_WORDS).join(" ")).not.toMatch(/\b(undo|redo|reset)\b/i);
  });

  it("shows an off plugin's settings taking no input, and says how to change them", () => {
    const clock = settingsOf(recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "example.desk-clock"));
    expect([clock?.live, clock?.offLine, clock?.foot]).toEqual([
      false,
      words.SETTINGS_WORDS.off,
      words.SETTINGS_WORDS.footSynced,
    ]);
    // one that is on but not working takes no input either, and is not called off
    const brassGlass = recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "vibefield.brass-glass");
    const broken = settingsOf({ ...brassGlass, state: "invalid" });
    expect([broken?.live, broken?.offLine]).toEqual([false, null]);
    // one whose settings all stay on this desktop (item 573: the made-up Key-value store's one)
    const store = settingsOf(recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "example.kv-service"));
    expect(store?.foot).toBe(words.SETTINGS_WORDS.footHere);
  });

  it("offers a kept setting its way back, a kept secret its removal, and one at its default none (MK-4c2c)", () => {
    const brassGlass = recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "vibefield.brass-glass");
    const rows = settingsOf(brassGlass)?.rows ?? [];
    const of = (key: string): PageSetting => {
      const found = rows.find((setting) => setting.key === key);
      if (found === undefined) throw new Error(`no setting ${key}`);
      return found;
    };
    const kept = SettingsGetResult.parse({ isSet: true, value: false });
    const unset = SettingsGetResult.parse({ isSet: false });
    const keptSecret = SettingsGetResult.parse({ isSet: true, secret: true });
    const noSecret = SettingsGetResult.parse({ isSet: false, secret: true });
    expect(settingAct(of("showFrame"), kept)).toBe("toDefault");
    expect(settingAct(of("showFrame"), unset)).toBeNull();
    expect(settingAct(of("calibrations"), kept)).toBe("toDefault");
    expect(settingAct(of("token"), keptSecret)).toBe("forget");
    expect(settingAct(of("token"), noSecret)).toBeNull();
  });

  it("carries a plugin from the list's settings, and a Sideloaded one's, as a Built in plugin's (N18)", () => {
    const kanban = settingsOf(recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "acme.kanban"));
    expect(kanban?.rows.map((row) => [row.key, row.title, row.kind])).toEqual([
      ["columns", "Columns on a new board", "integer"],
    ]);
    expect([kanban?.live, kanban?.foot, kanban?.offLine]).toEqual([
      true,
      words.SETTINGS_WORDS.footSynced,
      null,
    ]);
    const store = settingsOf(recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "example.kv-service"));
    expect(store?.rows.map((row) => [row.key, row.title, row.kind])).toEqual([
      ["limit", "Largest value", "integer"],
    ]);
    expect([store?.live, store?.foot]).toEqual([true, words.SETTINGS_WORDS.footHere]);
  });

  it("carries no section for a plugin held while community plugins are off, nor one that declares no setting (U2)", () => {
    // fieldd keeps it held whatever is sent (O3-C), so its page has no switch and no settings
    const listed = recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "acme.kanban");
    const held: PluginRecord = {
      ...listed,
      enabled: false,
      state: "disabled",
      held: "community-off",
    };
    expect(settingsOf(held)).toBeNull();
    // the iOS Simulator and the Essential pack, as they ship
    const bare = recordOf(PLUGINS_FIXTURE_SNAPSHOT, "vibefield.simulator");
    expect(settingsOf(bare)).toBeNull();
    const pad = recordOf(PLUGINS_FIXTURE_SETTINGS_SNAPSHOT, "vibefield.essential");
    expect(settingsOf(pad)).toBeNull();
    const contributions = { ...bare.contributions, settings: { properties: {} } };
    expect(settingsOf({ ...bare, contributions })).toBeNull();
  });

  it("shows what fieldd keeps, or the default while nothing is kept, and never a secret", () => {
    const frame = brassGlassSetting("showFrame");
    expect(settingDraft(frame, { isSet: false })).toBe("true");
    expect(settingDraft(frame, { isSet: true, value: false })).toBe("false");
    const units = brassGlassSetting("units");
    expect(settingDraft(units, { isSet: true, value: "Nautical" })).toBe("2");
    // nothing kept and no default, or a kept choice it no longer offers: no choice shown
    expect(settingDraft(units, { isSet: false })).toBe("");
    expect(settingDraft(units, { isSet: true, value: "Furlongs" })).toBe("");
    const rate = brassGlassSetting("rate");
    expect(settingDraft(rate, { isSet: false })).toBe("30");
    expect(settingDraft(rate, { isSet: true, value: 45 })).toBe("45");
    expect(settingDraft(brassGlassSetting("caption"), { isSet: false })).toBe("");
    // a secret's field is empty, kept or not, whatever an answer carries
    const token = brassGlassSetting("token");
    const carried = { isSet: true, secret: true, value: "plum orchard lantern" };
    expect(settingDraft(token, carried) === "").toBe(true);
    expect(settingDraft(token, { isSet: false, secret: true }) === "").toBe(true);
  });

  it("sends a field's words, a number as a number and a secret as typed; nothing unchanged, blank or unreadable", () => {
    const unset = { isSet: false };
    const rate = brassGlassSetting("rate");
    expect(settingToSend(rate, "30", unset)).toBeNull();
    expect(settingToSend(rate, "45", unset)).toEqual({ value: 45 });
    expect(settingToSend(rate, " ", unset)).toBeNull();
    expect(settingToSend(rate, "lots", unset)).toBeNull();
    const caption = brassGlassSetting("caption");
    expect(settingToSend(caption, "", unset)).toBeNull();
    expect(settingToSend(caption, "Lab bench", unset)).toEqual({ value: "Lab bench" });
    const token = brassGlassSetting("token");
    const kept = { isSet: true, secret: true };
    const typed = "plum orchard lantern";
    expect(settingToSend(token, "", kept)).toBeNull();
    expect(settingToSend(token, typed, kept)?.value === typed).toBe(true);
    // a switch and a choice send from their own controls, never from a field
    expect(settingToSend(brassGlassSetting("showFrame"), "false", unset)).toBeNull();
    expect(settingToSend(brassGlassSetting("units"), "1", unset)).toBeNull();
  });
});

/** Every function the words module exports, at any depth, called with sample
 * arguments: a word built by a function is read as it is said. A function
 * with no samples here is a red that names it (VF-PM 2026-11-11 12:21:20Z). */
const SAMPLES: Readonly<Record<string, readonly (readonly unknown[])[]>> = {
  plural: [
    [1, "plugin", "plugins"],
    [2, "plugin", "plugins"],
  ],
  listCount: [
    [1, 3],
    [12, 31],
  ],
  "CATALOG_FOOT.reading": [["14:02"]],
  "CATALOG_FOOT.ready": [["12 plugins, 31 objects", "Nov 6, 14:02"]],
  "CATALOG_FOOT.unreachable": [["14:02"]],
  "INSTALLED_LINE.broken": [["Desk clock"]],
  // MK-5b (2026-11-14): a plugin that can't run here, a line of its own with no Try again
  "INSTALLED_LINE.cantRun": [["Desk clock"]],
  // MK-O3D: the community tile's line, with no plugin by other people listed, one, and many
  "COMMUNITY_WORDS.line": [[0], [1], [12]],
  listTime: [
    [PLUGINS_FIXTURE_READ_AT, PLUGINS_FIXTURE_NOW],
    [PLUGINS_FIXTURE_READ_AT, PLUGINS_FIXTURE_NOW + 7 * 24 * 60 * 60_000],
  ],
  updatesWords: [[0], [1], [2]],
  "SWITCH_WORDS.refused": [[true], [false]],
  // acts b: the install card and its steps
  "CARD_WORDS.ask": [["Desk clock"]],
  "CARD_WORDS.adds": [[1], [3]],
  "CARD_WORDS.tools": [[1], [4]],
  "CARD_WORDS.here": [[true], [false]],
  "CARD_WORDS.reaches": [[2], [3]],
  "INSTALL_WORDS.installing": [[0], [1], [3]],
  "INSTALL_WORDS.failed": [["Desk clock"]],
  // MK-S1: Remove this pack…'s question
  listNames: [[["Laptop"]], [["Laptop", "Studio"]], [["Laptop", "Studio", "Office"]]],
  "REMOVE_WORDS.ask": [
    ["Browser", null],
    ["Browser", "this Mac"],
  ],
  // MK-S7: nothing holds every typed word
  "PACK_WORDS.noMatch": [["draw"]],
  "REMOVE_WORDS.here": [[true], [false]],
  // O3-E: the first community install's line
  "INSTALL_WORDS.firstCommunity": [["this Mac"]],
  // UC-C: an update that didn't happen, and the update card
  "UPDATE_WORDS.failed": [["Desk clock"]],
  "UPDATE_CARD_WORDS.ask": [["Desk clock"]],
  "UPDATE_CARD_WORDS.here": [[true], [false]],
  "UPDATE_CARD_WORDS.missing": [["2"]],
  // BD-D9: an empty search on the pegboard offers Discover searching its words
  "PLUGINS_DOOR.searchFor": [["synth"]],
  // BP-S6: an item's ask naming its item; the Browser's rows' outcomes and a name already on its list
  "ROW_WORDS.asked": [["This signs {name} out of every site.", "Work"]],
  "BROWSER_ROW_WORDS.cleared": [
    ["Work", 0],
    ["Work", 1],
    ["Default", 3],
  ],
  "BROWSER_ROW_WORDS.clearedAll": [[0], [2]],
  "BROWSER_ROW_WORDS.clearedReachable": [[0], [1], [3]],
  "BROWSER_ROW_WORDS.nothing": [["Work"]],
  "BROWSER_ROW_WORDS.taken": [["Work"]],
};

/** The strings a value says: strings as they are, objects and arrays by their
 * values (never their keys, which are names in the code), functions by what
 * SAMPLES calls them with. */
function said(
  value: unknown,
  path: string,
  out: string[],
  uncalled: string[],
  used: Set<string>,
): void {
  if (typeof value === "string") {
    out.push(value);
  } else if (typeof value === "function") {
    const samples = SAMPLES[path];
    if (samples === undefined) {
      uncalled.push(path);
      return;
    }
    used.add(path);
    for (const args of samples) {
      said((value as (...args: unknown[]) => unknown)(...args), `${path}()`, out, uncalled, used);
    }
  } else if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      said(item, `${path}[${index}]`, out, uncalled, used);
    }
  } else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value))
      said(item, `${path}.${key}`, out, uncalled, used);
  }
}

describe("the popup's words (§9; James 2026-11-10 00:46Z: no insides)", () => {
  it("names no key, signature, hash, daemon, worker, restart, reload or registry", () => {
    const out: string[] = [];
    const uncalled: string[] = [];
    const used = new Set<string>();
    for (const [name, value] of Object.entries(words)) said(value, name, out, uncalled, used);
    expect(uncalled).toEqual([]);
    expect(Object.keys(SAMPLES).filter((path) => !used.has(path))).toEqual([]);
    expect(out.length).toBeGreaterThan(30);
    // no exemption: James's MK-O5 pick took the last word that said it (§9, Sources)
    // BP-S6 (2026-11-27): one, for "reload": main's count of the open pages a Clear reloaded is the page's own words
    // (DESIGN.md §9 "The Browser's rows", the card's before them), the pages a person sees, never VibeField's insides
    // (MK-E6: no word says the WINDOW came back fresh); it is held to exactly that phrase
    const all = out.join("\n").replace(/ · \d+ open pages? reloaded\./gu, ".");
    expect(all).not.toMatch(/registry|signature|\bkeys?\b|hash|daemon|worker|restart|reload/i);
  });

  it("says the doors as §9 holds them, and a count only once a read found one (MK-4b, MK-4d, BD-D5, BD-D9)", () => {
    const { searchFor, ...said } = words.PLUGINS_DOOR;
    expect(said).toEqual({
      name: "Plugins…",
      check: "Check plugins for updates",
      nameWhere: "Me menu",
      checkWhere: "Plugins",
      // carved on the pegboard, its chevron standing for the "…" (§9 "The '…'", as amended)
      more: "More in Plugins",
    });
    expect(searchFor("synth")).toBe("Search Plugins for “synth”");
    expect(words.updatesWords(0)).toBeNull();
    expect(words.updatesWords(1)).toBe("1 update");
    expect(words.updatesWords(2)).toBe("2 updates");
  });
});
