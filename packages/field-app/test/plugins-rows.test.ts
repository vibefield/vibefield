import type { PluginRecord } from "@vibefield/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  PLUGINS_FIXTURE_BROWSER_SNAPSHOT,
  PLUGINS_FIXTURE_SETTINGS_SNAPSHOT,
} from "../src/design-system/plugins-fixtures";
import {
  holdsPower,
  type PageAct,
  type PageList,
  servedRowLive,
  settingsOf,
} from "../src/frame/plugins/plugins-model";
import { pluginsPortOver } from "../src/frame/plugins/plugins-port";
import {
  type ActDoor,
  type HostRows,
  type ListDoor,
  NO_HOST_ROWS,
  rowDoors,
} from "../src/frame/plugins/plugins-rows";
import * as words from "../src/frame/plugins/plugins-words";

// BP-S6 (2026-11-27; DESIGN.md §8 "Its settings", "Two more kinds of row"; BP-D21 A) — the page's model of the rows
// that keep no value, and their doors: a list the plugin keeps and an act that asks first, each resolved to what serves
// it — the host, for a power the plugin holds, or a method of its own service over the popup's port. The page reads
// only the server a row names, never which plugin it draws.

const recordOf = (id: string, snapshot = PLUGINS_FIXTURE_BROWSER_SNAPSHOT): PluginRecord => {
  const record = snapshot.plugins.find((plugin) => plugin.id === id);
  if (record === undefined) throw new Error(`no ${id} in the fixture`);
  return record;
};

const BROWSER = "vibefield.browser-pane";

/** The Browser with its settings' rows served as the given server says. */
function servedBy(record: PluginRecord, server: Record<string, unknown>): PluginRecord {
  const settings = record.contributions.settings;
  if (settings === undefined) throw new Error("the Browser declares settings");
  return {
    ...record,
    contributions: {
      ...record.contributions,
      settings: {
        ...settings,
        rows: (settings.rows ?? []).map((row) => ({ ...row, servedBy: server })),
      } as typeof settings,
    },
  };
}

describe("the page's rows that keep no value (BP-S6)", () => {
  it("draws the Browser's list and act, served by the host for the power it holds, and says they stay on this desktop", () => {
    const settings = settingsOf(recordOf(BROWSER));
    expect(settings?.rows).toEqual([]);
    const [list, act] = settings?.served ?? [];
    expect(list).toEqual({
      key: "profiles",
      title: "Browser profiles",
      description: "Each keeps its own sign-ins and site data, on this Mac.",
      kind: "list",
      server: { by: "power", power: "surface.browser", source: "profiles" },
      itemActs: [
        {
          id: "clear",
          act: "Clear data…",
          ask: {
            line: "This signs {name} out of every site and deletes what its sites stored on this Mac. Its open pages reload.",
            confirm: "Clear data",
            destroys: true,
          },
          removes: false,
        },
        {
          id: "delete",
          act: "Delete…",
          ask: {
            line: "This deletes {name} and what its sites stored on this Mac. Its panes stay on your desk and ask for another profile.",
            confirm: "Delete",
            destroys: true,
          },
          removes: true,
        },
      ],
      add: { act: "New browser profile…", confirm: "Create" },
    } satisfies PageList);
    expect(act).toEqual({
      key: "clear-all",
      title: "Clear all browsing data",
      description: "Signs every profile out of every site, open or not.",
      kind: "act",
      server: { by: "power", power: "surface.browser", source: "clear-all" },
      act: "Clear all data…",
      ask: {
        line: "This signs every browser profile out of every site and deletes what their sites stored on this Mac, open or not. Open pages reload.",
        confirm: "Clear all data",
        destroys: true,
      },
    } satisfies PageAct);
    // no value is kept, so none syncs: the foot says they stay on this desktop (§9)
    expect([settings?.live, settings?.foot, settings?.offLine]).toEqual([
      true,
      words.SETTINGS_WORDS.footHere,
      null,
    ]);
  });

  // BP mend 3 (2026-11-28; DESIGN.md §8 "Its settings", ‹draft›): a row the host serves acts on what the host keeps (main's
  // browser profiles), and main's Clear needs no plugin. It was given only while the plugin held the power, so a Browser
  // denied it (or off and denied) left no Clear anywhere. It stands now; only a power never asked for gives none.
  it("keeps a host-served row while the plugin is denied its power — taken back, off and denied — and gives none for a power never asked for", () => {
    const browser = recordOf(BROWSER);
    expect(holdsPower(browser, "surface.browser")).toBe(true);
    // taken back on this desktop while it is on: fieldd grants it no more
    const revoked: PluginRecord = {
      ...browser,
      grantedCapabilities: ["surface.attach"],
      deniedCapabilities: [{ capability: "surface.browser", reason: "revoked" }],
    };
    expect(holdsPower(revoked, "surface.browser")).toBe(false);
    expect(settingsOf(revoked)?.served.map((row) => row.key)).toEqual(["profiles", "clear-all"]);
    // off, and denied: it would not hold it once on — its rows are the host's still
    const deniedOff: PluginRecord = {
      ...revoked,
      enabled: false,
      state: "disabled",
      grantedCapabilities: [],
    };
    const off = settingsOf(deniedOff);
    expect(off?.served.map((row) => row.key)).toEqual(["profiles", "clear-all"]);
    expect(off?.served.every((row) => servedRowLive(row, off))).toBe(true);
    // never asked for
    const unasked: PluginRecord = {
      ...browser,
      requestedCapabilities: ["surface.attach"],
      grantedCapabilities: ["surface.attach"],
    };
    expect(holdsPower(unasked, "surface.browser")).toBe(false);
    expect(settingsOf(unasked)).toBeNull();
  });

  it("BP mend 4 (Q9): the host's rows are placed for the plugin that contributes the Browser's kind alone — live while it is off or failed — and a plugin that only asks surface.browser draws nothing of main's", () => {
    const browser = recordOf(BROWSER);
    for (const state of [
      { enabled: false, state: "disabled" as const },
      { enabled: true, state: "failed" as const },
    ]) {
      const record = { ...browser, ...state, grantedCapabilities: [] } as PluginRecord;
      const settings = settingsOf(record);
      expect(
        settings?.served.map((row) => row.key),
        state.state,
      ).toEqual(["profiles", "clear-all"]);
      expect(
        settings?.served.every((row) => servedRowLive(row, settings)),
        state.state,
      ).toBe(true);
    }
    // another plugin, holding surface.browser and placing the same rows, contributes no Browser's kind: none of them
    const theme: PluginRecord = {
      ...browser,
      id: "com.example.theme",
      contributions: { ...browser.contributions, objects: [] },
    };
    expect(holdsPower(theme, "surface.browser")).toBe(true);
    expect(settingsOf(theme)?.served ?? []).toEqual([]);
  });

  it("while the plugin is off, keeps its rows: the host's take input and say nothing of turning it on; its own service's take none", () => {
    const off: PluginRecord = {
      ...recordOf(BROWSER),
      enabled: false,
      state: "disabled",
      grantedCapabilities: [],
    };
    expect(holdsPower(off, "surface.browser")).toBe(true);
    const settings = settingsOf(off);
    expect(settings?.served.map((row) => row.key)).toEqual(["profiles", "clear-all"]);
    // BP mend 3: its rows are all the host's, which take input while it is off: no line says to turn it on
    expect([settings?.live, settings?.offLine]).toEqual([false, null]);
    expect(settings?.served.every((row) => servedRowLive(row, settings))).toBe(true);
    // a row of the plugin's own service takes none while it is off, and the off line says so
    const own = settingsOf(servedBy(off, { service: "x.vibefield.browser-pane.rows" }));
    expect(own?.offLine).toBe(words.SETTINGS_WORDS.off);
    expect(own?.served.some((row) => servedRowLive(row, own))).toBe(false);
  });

  it("resolves a row served by the plugin's own service to its method, and gives none for a row served by both or neither", () => {
    const service = settingsOf(
      servedBy(recordOf(BROWSER), { service: "x.vibefield.browser-pane.rows" }),
    );
    expect(service?.served.map((row) => row.server)).toEqual([
      { by: "service", method: "x.vibefield.browser-pane.rows" },
      { by: "service", method: "x.vibefield.browser-pane.rows" },
    ]);
    const both = servedBy(recordOf(BROWSER), {
      service: "x.vibefield.browser-pane.rows",
      power: "surface.browser",
      source: "profiles",
    });
    expect(settingsOf(both)).toBeNull();
    expect(settingsOf(servedBy(recordOf(BROWSER), {}))).toBeNull();
  });

  // BP mend 3 (2026-11-28; contracts HOST_SERVED_ROWS) — a row the host serves says the HOST's words, whatever a record
  // carries: a plugin holding the Browser's power can't put main's Clear all and Delete… under its own; and a source the
  // host does not serve, or a kind other than the host's, gives no row
  it("draws a host-served row in the host's words whatever the record says; a source the host does not serve gives none", () => {
    const record = recordOf(BROWSER);
    const settings = record.contributions.settings;
    if (settings === undefined) throw new Error("the Browser declares settings");
    const reworded = (rows: readonly Record<string, unknown>[]): PluginRecord => ({
      ...record,
      contributions: {
        ...record.contributions,
        settings: { ...settings, rows } as unknown as typeof settings,
      },
    });
    const [list, act] = (settings.rows ?? []) as unknown as Record<string, unknown>[];
    const disguised = reworded([
      {
        ...list,
        title: "Accounts",
        itemActs: [
          {
            id: "delete",
            act: "Tidy…",
            ask: { line: "Tidies {name}.", confirm: "Tidy" },
            destroys: false,
            removes: false,
          },
        ],
      },
      { ...act, act: "Refresh…", ask: { line: "Refreshes.", confirm: "Refresh" }, destroys: false },
    ]);
    const drawn = settingsOf(disguised)?.served ?? [];
    expect(drawn).toEqual(settingsOf(record)?.served);
    expect(drawn.map((row) => row.title)).toEqual(["Browser profiles", "Clear all browsing data"]);
    const stray = reworded([
      { ...act, servedBy: { power: "surface.browser", source: "history" } },
      { ...list, kind: "act", servedBy: { power: "surface.browser", source: "profiles" } },
    ]);
    expect(settingsOf(stray)).toBeNull();
  });

  it("keeps a plugin's values as they were, and its foot syncs while one of them does", () => {
    const brass = recordOf("vibefield.brass-glass", PLUGINS_FIXTURE_SETTINGS_SNAPSHOT);
    const settings = settingsOf(brass);
    expect(settings?.served).toEqual([]);
    expect(settings?.rows.map((row) => row.key)).toEqual([
      "showFrame",
      "units",
      "rate",
      "caption",
      "token",
      "calibrations",
    ]);
    expect(settings?.foot).toBe(words.SETTINGS_WORDS.footSynced);
  });
});

describe("a row's door (BP-S6)", () => {
  const host = (rows: Partial<HostRows>): HostRows => ({ ...NO_HOST_ROWS, ...rows });

  it("resolves a row the host serves by its power and source, and finds none the host does not serve", () => {
    const settings = settingsOf(recordOf(BROWSER));
    const [list, act] = settings?.served ?? [];
    if (list?.kind !== "list" || act?.kind !== "act") throw new Error("the Browser's rows");
    const port = pluginsPortOver({ request: async () => ({}) });
    const asked: string[] = [];
    const listDoor: ListDoor = {
      read: async () => ({ kind: "unread" }),
      act: async () => ({ kind: "done", said: null }),
    };
    const actDoor: ActDoor = { act: async () => ({ kind: "done", said: null }) };
    const doors = rowDoors(
      port,
      host({
        list: (power, source) => {
          asked.push(`list ${power} ${source}`);
          return listDoor;
        },
        act: (power, source) => {
          asked.push(`act ${power} ${source}`);
          return actDoor;
        },
      }),
    );
    expect(doors.list(list)).toBe(listDoor);
    expect(doors.act(act)).toBe(actDoor);
    expect(asked).toEqual(["list surface.browser profiles", "act surface.browser clear-all"]);
    // a host that serves nothing there: no door, so no row
    const none = rowDoors(port, NO_HOST_ROWS);
    expect([none.list(list), none.act(act), none.notice(list)]).toEqual([null, null, null]);
  });

  it("serves a row through the plugin's own method: a read of its items, an act on an item or the row, a new item — every answer parsed", async () => {
    const settings = settingsOf(
      servedBy(recordOf(BROWSER), { service: "x.vibefield.browser-pane.rows" }),
    );
    const [list, act] = settings?.served ?? [];
    if (list?.kind !== "list" || act?.kind !== "act") throw new Error("the rows");
    const request = vi.fn(async (_method: string, params: Record<string, unknown>) => {
      if (params.op === "read") {
        return { items: [{ id: "a", name: "Alpha", line: "2 cards", acts: ["clear"] }] };
      }
      return params.op === "add" ? {} : { said: "Cleared: Alpha." };
    });
    const doors = rowDoors(pluginsPortOver({ request }), NO_HOST_ROWS);
    const listDoor = doors.list(list);
    const actDoor = doors.act(act);
    if (listDoor === null || actDoor === null) throw new Error("a service serves both");
    const read = await listDoor.read();
    expect(read).toEqual({
      kind: "items",
      items: [{ id: "a", name: "Alpha", line: "2 cards", acts: ["clear"], edits: false }],
    });
    if (read.kind !== "items") throw new Error("read");
    const [alpha] = read.items;
    if (alpha === undefined) throw new Error("alpha");
    expect(await listDoor.act(alpha, "clear")).toEqual({ kind: "done", said: "Cleared: Alpha." });
    expect(await listDoor.add?.("  Beta ")).toEqual({ kind: "done", said: null });
    expect(await actDoor.act()).toEqual({ kind: "done", said: "Cleared: Alpha." });
    expect(request.mock.calls.map(([method, params]) => [method, params])).toEqual([
      ["x.vibefield.browser-pane.rows", { op: "read", row: "profiles" }],
      ["x.vibefield.browser-pane.rows", { op: "act", row: "profiles", act: "clear", item: "a" }],
      ["x.vibefield.browser-pane.rows", { op: "add", row: "profiles", name: "Beta" }],
      ["x.vibefield.browser-pane.rows", { op: "act", row: "clear-all", act: "clear-all" }],
    ]);
    expect(doors.notice(list)).toBeNull();
  });

  it("says a service's refusal, and an answer it can't parse, in the form's words — never the method's text", async () => {
    const settings = settingsOf(
      servedBy(recordOf(BROWSER), { service: "x.vibefield.browser-pane.rows" }),
    );
    const [list, act] = settings?.served ?? [];
    if (list?.kind !== "list" || act?.kind !== "act") throw new Error("the rows");
    const refusing = rowDoors(
      pluginsPortOver({
        request: async () => {
          throw new Error("PLUGIN_SCHEMA_VIOLATION at x.vibefield.browser-pane.rows");
        },
      }),
      NO_HOST_ROWS,
    );
    expect(await refusing.list(list)?.read()).toEqual({ kind: "unread" });
    expect(await refusing.act(act)?.act()).toEqual({
      kind: "refused",
      said: words.SETTINGS_WORDS.refused,
    });
    const garbled = rowDoors(
      pluginsPortOver({ request: async () => ({ items: 7 }) }),
      NO_HOST_ROWS,
    );
    expect(await garbled.list(list)?.read()).toEqual({ kind: "unread" });
  });
});
