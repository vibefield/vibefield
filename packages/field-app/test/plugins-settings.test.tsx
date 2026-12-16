// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CATALOG_FIXTURES,
  PLUGINS_FIXTURE_NOW,
  PLUGINS_FIXTURE_READ_REFUSAL,
  PLUGINS_FIXTURE_REFUSAL,
  PLUGINS_FIXTURE_SETTINGS,
  PLUGINS_FIXTURE_SETTINGS_SNAPSHOT,
  PLUGINS_FIXTURE_SETTINGS_UNREAD,
  type PluginsFixtureActs,
  type PluginsFixtureRead,
  pluginsFixturePort,
} from "../src/design-system/plugins-fixtures";
import { Plugins } from "../src/frame/plugins/Plugins";
import { type PluginsPort, pluginsPortOver } from "../src/frame/plugins/plugins-port";
import * as words from "../src/frame/plugins/plugins-words";

// MK-4c2b — a plugin's settings on its page in Plugins… (DESIGN.md §8 "Its settings", as corrected
// for James's MK-O6 pick: no Undo and no Redo on the page). A Built in or Development plugin's
// settings, each read as the page opens and after its own change, over the two requests Settings
// → Plugins' form sent until N18, with the same parameters; no undo or redo (C2); N18: a plugin
// from the list's and a Sideloaded one's too, and no section and no request on a page held while
// community plugins are off (U2); the off, under way, refused, unread and away states. MK-4c2c
// (asked for 2026-11-14: the way back on the plugin's page): a kept setting's
// Back to default and a kept secret's removal, which asks first, over the request Settings' Reset
// sent; the page learns only whether a secret is kept. No real fieldd, no network, no child.

const NO_REGISTRY: PluginsFixtureRead = {
  catalog: CATALOG_FIXTURES.unconfigured,
  refresh: CATALOG_FIXTURES.unconfigured,
};
/** A made-up phrase. Every assertion that touches it is a boolean, so a red never prints it. */
const SECRET = "plum orchard lantern";
// item 573: the settings plates stand on Brass & Glass, a made-up set from the list (no plugin that
// ships declares a setting)
const BRASS_GLASS = "vibefield.brass-glass";
const FRAME = "Show the brass frames";
const RATE = "Readings per second";
const TOKEN = "Weather service token";
const UNITS = "Units";
const NAUTICAL = "Nautical";
const CAPTION = "Caption under each instrument";
const KEYS = ["showFrame", "units", "rate", "caption", "token", "calibrations"];
/** N18: a plugin from the list and a Sideloaded one, each with its one setting — its id, its title, the setting's
 * key and title, and the foot it says (Kanban's syncs; the store's stays on this desktop). */
const LISTED_AND_SIDELOADED = [
  ["acme.kanban", "Kanban", "columns", "Columns on a new board", "footSynced"],
  ["example.kv-service", "Key-value store", "limit", "Largest value", "footHere"],
] as const;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  for (const node of document.body.querySelectorAll(".vf-plugins")) node.remove();
});

interface Sent {
  readonly what: "get" | "set" | "reset";
  readonly id: string;
  readonly key: string;
  readonly value?: unknown;
}

/** Every settings request a port sent, in order. */
function recording(inner: PluginsPort): { port: PluginsPort; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    port: {
      ...inner,
      settingsGet: (id, key) => {
        sent.push({ what: "get", id, key });
        return inner.settingsGet(id, key);
      },
      settingsSet: (id, key, value) => {
        sent.push({ what: "set", id, key, value });
        return inner.settingsSet(id, key, value);
      },
      settingsReset: (id, key) => {
        sent.push({ what: "reset", id, key });
        return inner.settingsReset(id, key);
      },
    },
  };
}

const fixture = (acts: PluginsFixtureActs = "answers"): PluginsPort =>
  pluginsFixturePort(NO_REGISTRY, acts, PLUGINS_FIXTURE_SETTINGS);
/** The unread plate's fieldd: Brass & Glass's readings per second is one it refuses to read. */
const unreadFixture = (): PluginsPort =>
  pluginsFixturePort(NO_REGISTRY, "answers", PLUGINS_FIXTURE_SETTINGS_UNREAD);

/** A read, its answer, the render it moves and the read that render starts: a few rounds, each
 * in act. */
async function settle(): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

interface PageProps {
  readonly port: PluginsPort;
  readonly id: string;
  readonly away: boolean;
}

/** The popup open at one pack's page. */
function Page({ port, id, away }: PageProps): ReactElement {
  return (
    <Plugins
      surface="plugins"
      onSurfaceChange={() => undefined}
      port={port}
      snapshot={PLUGINS_FIXTURE_SETTINGS_SNAPSHOT}
      initialPage={id}
      away={away}
      now={() => PLUGINS_FIXTURE_NOW}
    />
  );
}

async function openPage(port: PluginsPort, id: string, away = false): Promise<void> {
  act(() => root.render(<Page port={port} id={id} away={away} />));
  await settle();
}

const section = (): Element | null => document.body.querySelector(".vf-plugins-settings");

function titles(): string[] {
  const nodes = document.body.querySelectorAll(".vf-plugins-setting-title");
  return [...nodes].map((n) => n.textContent ?? "");
}

/** A setting's row, by its title. */
function row(title: string): Element | null {
  for (const li of document.body.querySelectorAll(".vf-plugins-setting")) {
    if (li.querySelector(".vf-plugins-setting-title")?.textContent === title) return li;
  }
  return null;
}

function switchIn(scope: ParentNode, label: string): HTMLButtonElement | null {
  for (const node of scope.querySelectorAll<HTMLButtonElement>('[role="switch"]')) {
    if (node.getAttribute("aria-label") === label) return node;
  }
  return null;
}

function switchOf(title: string): HTMLButtonElement | null {
  const at = row(title);
  return at === null ? null : switchIn(at, title);
}

function fieldOf(title: string): HTMLInputElement | null {
  return row(title)?.querySelector<HTMLInputElement>("input") ?? null;
}

function menuOf(title: string): HTMLSelectElement | null {
  return row(title)?.querySelector("select") ?? null;
}

/** Picking a menu's option, by its value (the option's place). */
function choose(menu: HTMLSelectElement | null, at: string): void {
  act(() => {
    if (menu === null) return;
    menu.value = at;
    menu.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function refusedLine(title: string): string | null {
  return row(title)?.querySelector(".vf-plugins-page-refused")?.textContent ?? null;
}

function foot(): string {
  return section()?.querySelector(".vf-plugins-settings-foot")?.textContent ?? "";
}

const gets = (sent: Sent[], key: string): number =>
  sent.filter((s) => s.what === "get" && s.key === key).length;
const sets = (sent: Sent[]): Sent[] => sent.filter((s) => s.what === "set");
const resets = (sent: Sent[]): Sent[] => sent.filter((s) => s.what === "reset");

/** A row's acts: its buttons but a switch's. */
function actsOf(title: string): HTMLButtonElement[] {
  const buttons = row(title)?.querySelectorAll<HTMLButtonElement>('button:not([role="switch"])');
  return [...(buttons ?? [])];
}

/** A row's act, by its words. */
function actOf(title: string, said: string): HTMLButtonElement | null {
  return actsOf(title).find((button) => button.textContent === said) ?? null;
}

async function press(button: HTMLButtonElement | null): Promise<void> {
  act(() => button?.click());
  await settle();
}
const allGets = (): Sent[] => KEYS.map((key) => ({ what: "get", id: BRASS_GLASS, key }));

function typeInto(input: HTMLInputElement | null, text: string): void {
  act(() => {
    if (input === null) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function enter(input: HTMLInputElement | null): Promise<void> {
  act(() => {
    input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await settle();
}

/** Leaving a field: React's onBlur hears focusout. */
async function leave(input: HTMLInputElement | null): Promise<void> {
  act(() => {
    input?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  await settle();
}

describe("a plugin's settings on its page (MK-4c2b; §8 'Its settings')", () => {
  it("stands in the page's left column under its picture, reads each setting once as the page opens, and has no Undo or Redo", async () => {
    const { port, sent } = recording(fixture());
    await openPage(port, BRASS_GLASS);
    // MK-S4 (2026-12-16; §8 "In packs", "Details"): left, its picture, then its settings
    const left = document.body.querySelector(".vf-pack-left");
    expect(left?.firstElementChild?.className).toBe("vf-pack-big");
    expect(left?.querySelector(".vf-plugins-settings")).not.toBeNull();
    expect(left?.querySelector(".vf-plugins-page-head")?.textContent).toBe(
      words.SETTINGS_WORDS.head,
    );
    expect(titles()).toEqual([FRAME, UNITS, RATE, CAPTION, TOKEN, "Calibrations"]);
    expect(sent).toEqual(allGets());
    const buttons = [...document.body.querySelectorAll("button")];
    expect(buttons.length).toBeGreaterThan(0);
    const said = buttons.map((b) => `${b.textContent} ${b.getAttribute("aria-label")}`);
    expect(said.some((s) => /\b(undo|redo)\b/i.test(s))).toBe(false);
    expect(foot()).toBe(words.SETTINGS_WORDS.footSynced);
    // no mark for where a setting is kept or that it is the default, and no Reset (§8): a kept
    // setting's way back is its own act, in its own words (MK-4c2c)
    const shown = (section()?.textContent ?? "")
      .replaceAll(words.SETTINGS_WORDS.toDefault, "")
      .replaceAll(words.SETTINGS_WORDS.forget, "");
    expect(shown).not.toMatch(/\b(user|secret|default|reset)\b/i);
  });

  it("shows what fieldd keeps, or the declared default, and never a secret's value", async () => {
    await openPage(fixture(), BRASS_GLASS);
    expect(switchOf(FRAME)?.getAttribute("aria-checked")).toBe("false");
    expect(row(UNITS)?.querySelector("select")?.value).toBe("1");
    const rate = fieldOf(RATE);
    expect([rate?.type, rate?.value, rate?.min, rate?.max]).toEqual(["number", "30", "1", "60"]);
    expect(fieldOf(CAPTION)?.value).toBe("");
    const token = fieldOf(TOKEN);
    expect([token?.type, token?.value, token?.placeholder]).toEqual([
      "password",
      "",
      words.SETTINGS_WORDS.saved,
    ]);
    expect(row("Calibrations")?.textContent).toContain(words.SETTINGS_WORDS.cantDraw);
    expect(row("Calibrations")?.querySelector("input, select, button")).toBeNull();
  });

  it("a switch sends one set with its new value, takes no second press while it is out, and moves when fieldd's next read says so", async () => {
    const inner = fixture();
    // the set is held until the test lets it go
    const held: (() => void)[] = [];
    const { port, sent } = recording({
      ...inner,
      settingsSet: async (id, key, value) => {
        await new Promise<void>((resolve) => {
          held.push(() => resolve());
        });
        return inner.settingsSet(id, key, value);
      },
    });
    await openPage(port, BRASS_GLASS);
    act(() => switchOf(FRAME)?.click());
    await settle();
    expect(sets(sent)).toEqual([{ what: "set", id: BRASS_GLASS, key: "showFrame", value: true }]);
    expect(switchOf(FRAME)?.getAttribute("aria-checked")).toBe("false");
    expect(switchOf(FRAME)?.disabled).toBe(true);
    act(() => switchOf(FRAME)?.click());
    expect(sets(sent)).toHaveLength(1);
    act(() => {
      for (const go of held) go();
    });
    await settle();
    expect(switchOf(FRAME)?.getAttribute("aria-checked")).toBe("true");
    expect(switchOf(FRAME)?.disabled).toBe(false);
    expect(gets(sent, "showFrame")).toBe(2);
  });

  it("a menu sends the option picked, takes no input while it is out, and moves when fieldd's next read says so", async () => {
    const inner = fixture();
    // the set is held until the test lets it go
    const held: (() => void)[] = [];
    const { port, sent } = recording({
      ...inner,
      settingsSet: async (id, key, value) => {
        await new Promise<void>((resolve) => {
          held.push(() => resolve());
        });
        return inner.settingsSet(id, key, value);
      },
    });
    await openPage(port, BRASS_GLASS);
    choose(menuOf(UNITS), "2");
    await settle();
    expect(sets(sent)).toEqual([{ what: "set", id: BRASS_GLASS, key: "units", value: NAUTICAL }]);
    expect(menuOf(UNITS)?.value).toBe("1");
    expect(menuOf(UNITS)?.disabled).toBe(true);
    act(() => {
      for (const go of held) go();
    });
    await settle();
    expect(menuOf(UNITS)?.value).toBe("2");
    expect(menuOf(UNITS)?.disabled).toBe(false);
    expect(gets(sent, "units")).toBe(2);
  });

  it("a menu with nothing kept and no default says Choose… above its options", async () => {
    await openPage(pluginsFixturePort(NO_REGISTRY), BRASS_GLASS);
    const options = menuOf(UNITS)?.querySelectorAll("option") ?? [];
    const said = [...options].map((option) => option.textContent);
    expect(said).toEqual([words.SETTINGS_WORDS.choose, "Metric", "Imperial", NAUTICAL]);
    expect(menuOf(UNITS)?.value).toBe("");
  });

  it("a refusal says §9's words under the setting, never the error's own text, and keeps the value", async () => {
    const { port, sent } = recording(fixture("refuses"));
    await openPage(port, BRASS_GLASS);
    act(() => switchOf(FRAME)?.click());
    await settle();
    expect(refusedLine(FRAME)).toBe(words.SETTINGS_WORDS.refused);
    expect(document.body.textContent?.includes(PLUGINS_FIXTURE_REFUSAL)).toBe(false);
    expect(switchOf(FRAME)?.getAttribute("aria-checked")).toBe("false");
    expect(gets(sent, "showFrame")).toBe(1);
  });

  it("a field sends what was typed on ↵ or on leaving it, a number as a number, and nothing when it is unchanged", async () => {
    const { port, sent } = recording(fixture());
    await openPage(port, BRASS_GLASS);
    await leave(fieldOf(RATE));
    await enter(fieldOf(RATE));
    expect(sets(sent)).toEqual([]);
    typeInto(fieldOf(RATE), "45");
    await enter(fieldOf(RATE));
    expect(sets(sent)).toEqual([{ what: "set", id: BRASS_GLASS, key: "rate", value: 45 }]);
    expect(fieldOf(RATE)?.value).toBe("45");
    expect(gets(sent, "rate")).toBe(2);
    typeInto(fieldOf(CAPTION), "Lab bench");
    await leave(fieldOf(CAPTION));
    expect(sets(sent).at(-1)).toEqual({
      what: "set",
      id: BRASS_GLASS,
      key: "caption",
      value: "Lab bench",
    });
  });

  it("a secret is sent as typed and never shown: once it is kept, its field empties and says it is saved", async () => {
    const { port, sent } = recording(fixture());
    await openPage(port, BRASS_GLASS);
    typeInto(fieldOf(TOKEN), SECRET);
    await enter(fieldOf(TOKEN));
    expect(sets(sent).some((s) => s.key === "token" && s.value === SECRET)).toBe(true);
    expect(fieldOf(TOKEN)?.value === "").toBe(true);
    expect(fieldOf(TOKEN)?.placeholder).toBe(words.SETTINGS_WORDS.saved);
    expect(document.body.innerHTML.includes(SECRET)).toBe(false);
  });

  it("a secret that is refused stays in its masked field, and its refusal line never says it", async () => {
    const { port, sent } = recording(fixture("refuses"));
    await openPage(port, BRASS_GLASS);
    typeInto(fieldOf(TOKEN), SECRET);
    await enter(fieldOf(TOKEN));
    expect(sets(sent).some((s) => s.key === "token" && s.value === SECRET)).toBe(true);
    expect(fieldOf(TOKEN)?.type === "password").toBe(true);
    expect(fieldOf(TOKEN)?.value === SECRET).toBe(true);
    expect(refusedLine(TOKEN) === words.SETTINGS_WORDS.refused).toBe(true);
    expect(gets(sent, "token")).toBe(1);
  });

  it("while the plugin is off, shows its values, takes no input, says how to change them, and a press sends nothing", async () => {
    const { port, sent } = recording(fixture());
    await openPage(port, "example.desk-clock");
    const note = section()?.querySelector(".vf-plugins-page-note")?.textContent;
    expect(note).toBe(words.SETTINGS_WORDS.off);
    const hand = switchOf("Second hand");
    expect([hand?.getAttribute("aria-checked"), hand?.disabled]).toEqual(["true", true]);
    act(() => hand?.click());
    await settle();
    expect(sets(sent)).toEqual([]);
    expect(gets(sent, "secondHand")).toBe(1);
  });

  it("while fieldd isn't answering, reads nothing and takes no input; when it answers again, each setting is read", async () => {
    const { port, sent } = recording(fixture());
    await openPage(port, BRASS_GLASS, true);
    expect(titles()).toHaveLength(KEYS.length);
    expect(sent).toEqual([]);
    expect(switchOf(FRAME)?.disabled).toBe(true);
    expect(fieldOf(RATE)?.disabled).toBe(true);
    await openPage(port, BRASS_GLASS, false);
    expect(sent).toEqual(allGets());
    expect(switchOf(FRAME)?.disabled).toBe(false);
    expect(fieldOf(RATE)?.disabled).toBe(false);
  });

  it("reads nothing anew when fieldd answers again after being away, once each setting was read (S1)", async () => {
    const { port, sent } = recording(fixture());
    await openPage(port, BRASS_GLASS);
    await openPage(port, BRASS_GLASS, true);
    expect(switchOf(FRAME)?.disabled).toBe(true);
    await openPage(port, BRASS_GLASS);
    expect(sent).toEqual(allGets());
    expect(switchOf(FRAME)?.getAttribute("aria-checked")).toBe("false");
    expect(switchOf(FRAME)?.disabled).toBe(false);
  });

  it("a setting fieldd refuses to read says §9's words under it, never the error's own text, and takes no input", async () => {
    const { port, sent } = recording(unreadFixture());
    await openPage(port, BRASS_GLASS);
    expect(refusedLine(RATE)).toBe(words.SETTINGS_WORDS.unread);
    expect(document.body.textContent?.includes(PLUGINS_FIXTURE_READ_REFUSAL)).toBe(false);
    expect(fieldOf(RATE)?.disabled).toBe(true);
    // a key dispatched to the field reaches the row, which has nothing read to send from
    typeInto(fieldOf(RATE), "45");
    await enter(fieldOf(RATE));
    expect(sets(sent)).toEqual([]);
    expect(gets(sent, "rate")).toBe(1);
    // the other settings were read, and take input
    expect(refusedLine(FRAME)).toBeNull();
    expect(switchOf(FRAME)?.disabled).toBe(false);
  });

  it("a setting fieldd refused to read is read again when fieldd answers after being away, and its line goes", async () => {
    const inner = fixture();
    let refusing = true;
    const { port, sent } = recording({
      ...inner,
      settingsGet: (id, key) => {
        if (refusing && key === "rate") {
          return Promise.reject(new Error(PLUGINS_FIXTURE_READ_REFUSAL));
        }
        return inner.settingsGet(id, key);
      },
    });
    await openPage(port, BRASS_GLASS);
    expect(refusedLine(RATE)).toBe(words.SETTINGS_WORDS.unread);
    refusing = false;
    await openPage(port, BRASS_GLASS, true);
    await openPage(port, BRASS_GLASS);
    expect(refusedLine(RATE)).toBeNull();
    expect([fieldOf(RATE)?.value, fieldOf(RATE)?.disabled]).toEqual(["30", false]);
    expect(gets(sent, "rate")).toBe(2);
    // the settings that were read are not read again (S1)
    expect(gets(sent, "showFrame")).toBe(1);
  });

  it("a setting whose read after its own change is refused takes no input, and a second change sends nothing", async () => {
    const inner = fixture();
    let reads = 0;
    const { port, sent } = recording({
      ...inner,
      settingsGet: (id, key) => {
        if (key === "rate") {
          reads += 1;
          if (reads === 2) return Promise.reject(new Error(PLUGINS_FIXTURE_READ_REFUSAL));
        }
        return inner.settingsGet(id, key);
      },
    });
    await openPage(port, BRASS_GLASS);
    typeInto(fieldOf(RATE), "45");
    await enter(fieldOf(RATE));
    expect(sets(sent)).toEqual([{ what: "set", id: BRASS_GLASS, key: "rate", value: 45 }]);
    expect(refusedLine(RATE)).toBe(words.SETTINGS_WORDS.unread);
    expect(fieldOf(RATE)?.disabled).toBe(true);
    // a dispatched change reaches the row, which sends nothing while its read is refused
    typeInto(fieldOf(RATE), "50");
    await enter(fieldOf(RATE));
    expect(sets(sent)).toHaveLength(1);
    expect(gets(sent, "rate")).toBe(2);
  });

  it("a plugin from the list's page, and a Sideloaded one's, carries its settings, each read once (N18)", async () => {
    for (const [id, title, key, setting, said] of LISTED_AND_SIDELOADED) {
      const { port, sent } = recording(fixture());
      await openPage(port, id);
      expect(document.body.querySelector(".vf-pack-page-name")?.textContent).toBe(title);
      expect(titles()).toEqual([setting]);
      expect(foot()).toBe(words.SETTINGS_WORDS[said]);
      expect(sent).toEqual([{ what: "get", id, key }]);
      // a change sends the request Settings → Plugins' own form sent, with the same parameters
      typeInto(fieldOf(setting), "4");
      await enter(fieldOf(setting));
      expect(sets(sent)).toEqual([{ what: "set", id, key, value: 4 }]);
      act(() => root.render(null));
    }
  });

  it("a plugin held while community plugins are off has no Settings section and asks fieldd nothing (U2)", async () => {
    const held = {
      ...PLUGINS_FIXTURE_SETTINGS_SNAPSHOT,
      plugins: PLUGINS_FIXTURE_SETTINGS_SNAPSHOT.plugins.map((plugin) =>
        plugin.id === "acme.kanban"
          ? {
              ...plugin,
              enabled: false,
              state: "disabled" as const,
              held: "community-off" as const,
            }
          : plugin,
      ),
    };
    const { port, sent } = recording(fixture());
    act(() =>
      root.render(
        <Plugins
          surface="plugins"
          onSurfaceChange={() => undefined}
          port={port}
          snapshot={held}
          initialPage="acme.kanban"
          now={() => PLUGINS_FIXTURE_NOW}
        />,
      ),
    );
    await settle();
    expect(document.body.querySelector(".vf-pack-page-name")?.textContent).toBe("Kanban");
    expect(section()).toBeNull();
    expect(sent).toEqual([]);
  });

  it("a plugin whose settings all stay on this desktop says so in the foot", async () => {
    // item 573: the made-up Key-value store's one setting (Comment pad, as it ships, declares none)
    await openPage(fixture(), "example.kv-service");
    expect(titles()).toEqual(["Largest value"]);
    expect(foot()).toBe(words.SETTINGS_WORDS.footHere);
  });

  it("the port asks fieldd for a setting, keeps one and sets one back, and has no undo or redo (James's MK-O6; MK-4c2c)", () => {
    const port = pluginsPortOver({ request: () => Promise.resolve({}) });
    // O2-C adds the install card's doors and the roster: commit, desktops, discard and prepare; MK-4f uninstall;
    // MK-UC's UC-C an update's download, prepareUpdate; BP-S6 a settings row's request to its plugin's method, serve;
    // MK-D9 the pegboard's switch, pegboard; MK-S2 the packs' pictures, pictures
    expect(Object.keys(port).sort()).toEqual([
      "catalog",
      "commit",
      "desktops",
      "disable",
      "discard",
      "enable",
      "grant",
      "pegboard",
      "pictures",
      "prepare",
      "prepareUpdate",
      "refresh",
      "serve",
      "settingsGet",
      "settingsReset",
      "settingsSet",
      "uninstall",
    ]);
  });
});

describe("a setting's way back on its page (MK-4c2c; James's click, 2026-11-14 08:19:36Z)", () => {
  it("a kept setting has Back to default, a kept secret Remove the saved secret…, and one at its default none", async () => {
    await openPage(fixture(), BRASS_GLASS);
    expect(actsOf(FRAME).map((b) => b.textContent)).toEqual([words.SETTINGS_WORDS.toDefault]);
    expect(actsOf(UNITS).map((b) => b.textContent)).toEqual([words.SETTINGS_WORDS.toDefault]);
    expect(actsOf(TOKEN).map((b) => b.textContent)).toEqual([words.SETTINGS_WORDS.forget]);
    for (const title of [RATE, CAPTION, "Calibrations"]) {
      expect(actsOf(title)).toEqual([]);
    }
  });

  it("Back to default sends the reset once, with the plugin and the key, takes no second press while it is out, and reads the setting again", async () => {
    const { port, sent } = recording(fixture());
    await openPage(port, BRASS_GLASS);
    const back = actOf(UNITS, words.SETTINGS_WORDS.toDefault);
    act(() => {
      back?.click();
      back?.click();
    });
    await settle();
    expect(resets(sent)).toEqual([{ what: "reset", id: BRASS_GLASS, key: "units" }]);
    expect(gets(sent, "units")).toBe(2);
    // nothing is kept now: the menu shows the declared default, and the act is gone
    expect(menuOf(UNITS)?.value).toBe("");
    expect(actsOf(UNITS)).toEqual([]);
  });

  it("while it is out, the act takes no press", async () => {
    const { port, sent } = recording(fixture("pending"));
    await openPage(port, BRASS_GLASS);
    await press(actOf(FRAME, words.SETTINGS_WORDS.toDefault));
    expect(actOf(FRAME, words.SETTINGS_WORDS.toDefault)?.disabled).toBe(true);
    expect(switchOf(FRAME)?.disabled).toBe(true);
    await press(actOf(FRAME, words.SETTINGS_WORDS.toDefault));
    expect(resets(sent)).toEqual([{ what: "reset", id: BRASS_GLASS, key: "showFrame" }]);
  });

  it("Remove the saved secret… asks first, in place: its line, Cancel leading and holding the keyboard, Remove in the danger ink; Cancel sends nothing", async () => {
    const { port, sent } = recording(fixture());
    await openPage(port, BRASS_GLASS);
    await press(actOf(TOKEN, words.SETTINGS_WORDS.forget));
    const ask = row(TOKEN)?.querySelector("[data-setting-ask]");
    expect(ask?.querySelector(".vf-plugins-card-line")?.textContent).toBe(
      words.SETTINGS_WORDS.forgetLine,
    );
    const buttons = [...(ask?.querySelectorAll("button") ?? [])];
    expect(buttons.map((b) => b.textContent)).toEqual([
      words.REMOVE_WORDS.cancel,
      words.REMOVE_WORDS.confirm,
    ]);
    expect(document.activeElement === buttons[0]).toBe(true);
    expect(buttons[1]?.getAttribute("data-tone")).toBe("danger");
    expect(resets(sent)).toEqual([]);
    await press(buttons[0] ?? null);
    expect(row(TOKEN)?.querySelector("[data-setting-ask]")).toBeNull();
    expect(actsOf(TOKEN).map((b) => b.textContent)).toEqual([words.SETTINGS_WORDS.forget]);
    expect(resets(sent)).toEqual([]);
  });

  it("Remove deletes the kept secret through the same door, and the page learns only whether one is kept, before and after", async () => {
    const { port, sent } = recording(fixture());
    // every answer the page is given for the secret, as the port hands it over
    const answers: object[] = [];
    const watched: PluginsPort = {
      ...port,
      settingsGet: async (id, key) => {
        const answer = await port.settingsGet(id, key);
        if (key === "token") answers.push(answer);
        return answer;
      },
    };
    await openPage(watched, BRASS_GLASS);
    await press(actOf(TOKEN, words.SETTINGS_WORDS.forget));
    const asked = row(TOKEN)?.querySelectorAll<HTMLButtonElement>("[data-setting-ask] button");
    await press(asked?.[1] ?? null);
    expect(resets(sent)).toEqual([{ what: "reset", id: BRASS_GLASS, key: "token" }]);
    expect(sets(sent)).toEqual([]);
    // nothing kept: the field says nothing is saved, and the act is gone
    expect(fieldOf(TOKEN)?.placeholder ?? "").toBe("");
    expect(actsOf(TOKEN)).toEqual([]);
    // the custody line: two answers, each whether one is kept, and no value in either
    expect(answers.map((a) => Object.keys(a).sort())).toEqual([
      ["isSet", "secret"],
      ["isSet", "secret"],
    ]);
    expect(answers.map((a) => (a as { isSet: boolean }).isSet)).toEqual([true, false]);
  });

  it("a refused way back says §9's words under the setting, never the error's own text, and keeps its act", async () => {
    await openPage(fixture("refuses"), BRASS_GLASS);
    await press(actOf(FRAME, words.SETTINGS_WORDS.toDefault));
    expect(refusedLine(FRAME)).toBe(words.SETTINGS_WORDS.refused);
    expect(document.body.textContent?.includes(PLUGINS_FIXTURE_REFUSAL)).toBe(false);
    expect(actsOf(FRAME).map((b) => b.textContent)).toEqual([words.SETTINGS_WORDS.toDefault]);
  });

  it("while fieldd isn't answering, no act stands: nothing was read", async () => {
    const { port, sent } = recording(fixture());
    await openPage(port, BRASS_GLASS, true);
    for (const title of [FRAME, UNITS, TOKEN]) expect(actsOf(title)).toEqual([]);
    expect(sent).toEqual([]);
  });
});
