// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BROWSER_PROFILES_NAMED_MAX,
  type BrowserProfilesRefusal,
  type DesktopBrowserSignIns,
  type PluginRecord,
} from "@vibefield/contracts";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PluginsPlate } from "../src/design-system/PluginsPreview";
import {
  BROWSER_SETTINGS_ROWS,
  type BrowserProfilesFixture,
  browserProfilesFixtureHost,
  CATALOG_FIXTURES,
  PLUGINS_FIXTURE_BROWSER_SNAPSHOT,
  PLUGINS_FIXTURE_NOW,
  pluginsFixturePort,
} from "../src/design-system/plugins-fixtures";
import { Plugins } from "../src/frame/plugins/Plugins";
import { hostRows } from "../src/frame/plugins/plugins-host-rows";
import { BROWSER_ROW_WORDS, SETTINGS_WORDS } from "../src/frame/plugins/plugins-words";
import type { FieldBrowserProfilesHost } from "../src/host";

// BP-S6 (2026-11-27; DESIGN.md §8 "Its settings", "Two more kinds of row" and "The Browser's rows"; BP-D19 A, BP-D21 A)
// — the Browser's page in Plugins… on the shipping controller, over a fixture port and main's door as the catalog's
// fixture host answers it: a list of this Mac's browser profiles, each with its badge and its acts, New browser
// profile…, and Clear all browsing data; every act asks first, in place, Cancel leading and holding the keyboard; main's
// counts said and never more, each refusal in DESIGN.md's words; BP-1c's honest state over the rows. No real main, no
// fieldd, no network.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BROWSER = "vibefield.browser-pane";
const NO_REGISTRY = {
  catalog: CATALOG_FIXTURES.unconfigured,
  refresh: CATALOG_FIXTURES.unconfigured,
};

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

async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

interface Open {
  readonly main?: FieldBrowserProfilesHost;
  readonly signIns?: DesktopBrowserSignIns;
  readonly record?: PluginRecord;
  readonly away?: boolean;
}

function Page({ main, signIns, record, away = false }: Open): ReactElement {
  const browser = PLUGINS_FIXTURE_BROWSER_SNAPSHOT.plugins.find((plugin) => plugin.id === BROWSER);
  const snapshot =
    record === undefined
      ? PLUGINS_FIXTURE_BROWSER_SNAPSHOT
      : {
          ...PLUGINS_FIXTURE_BROWSER_SNAPSHOT,
          plugins: PLUGINS_FIXTURE_BROWSER_SNAPSHOT.plugins.map((plugin) =>
            plugin === browser ? record : plugin,
          ),
        };
  return (
    <Plugins
      surface="plugins"
      onSurfaceChange={() => undefined}
      port={pluginsFixturePort(NO_REGISTRY)}
      snapshot={snapshot}
      hostRows={hostRows({ browserProfiles: main ?? browserProfilesFixtureHost() }, signIns)}
      initialPage={BROWSER}
      away={away}
      now={() => PLUGINS_FIXTURE_NOW}
    />
  );
}

async function open(props: Open = {}): Promise<HTMLElement> {
  act(() => root.render(<Page {...props} />));
  await settle();
  const settings = document.body.querySelector<HTMLElement>(".vf-plugins-settings");
  if (settings === null) throw new Error("the Browser's page has no Settings section");
  return settings;
}

function fixtureMain(fixture: BrowserProfilesFixture = {}) {
  const main = browserProfilesFixtureHost(fixture);
  return {
    main,
    clear: vi.spyOn(main, "clear"),
    create: vi.spyOn(main, "create"),
    recolor: vi.spyOn(main, "recolor"),
    deleted: vi.spyOn(main, "delete"),
  };
}

const buttons = (within: Element): HTMLButtonElement[] => [...within.querySelectorAll("button")];
const buttonOf = (within: Element, words: string): HTMLButtonElement => {
  const found = buttons(within).find((button) => button.textContent?.trim() === words);
  if (found === undefined) throw new Error(`no button "${words}" in: ${within.textContent}`);
  return found;
};
const itemOf = (within: Element, id: string): HTMLElement => {
  const found = within.querySelector<HTMLElement>(`[data-item="${id}"]`);
  if (found === null) throw new Error(`no item ${id}`);
  return found;
};
const rowOf = (within: Element, key: string): HTMLElement => {
  const found = within.querySelector<HTMLElement>(`[data-row="${key}"]`);
  if (found === null) throw new Error(`no row ${key}`);
  return found;
};
const press = async (button: HTMLButtonElement): Promise<void> => {
  await act(async () => {
    button.click();
  });
  await settle();
};
const type = async (field: HTMLInputElement, value: string): Promise<void> => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const WORK = `p-${"w".repeat(24)}`;

describe("the Browser's page in Plugins… (BP-S6; DESIGN.md §8 'The Browser's rows')", () => {
  it("shows this Mac's browser profiles, each with its badge and its acts, New browser profile…, Clear all browsing data, and its foot", async () => {
    const settings = await open();
    const list = rowOf(settings, "profiles");
    expect(list.querySelector(".vf-plugins-setting-title")?.textContent).toBe("Browser profiles");
    expect(list.textContent).toContain("Each keeps its own sign-ins and site data, on this Mac.");
    const items = [...list.querySelectorAll<HTMLElement>("[data-item]")];
    expect(items.map((item) => item.querySelector(".vf-plugins-badge-name")?.textContent)).toEqual([
      "Default",
      "Work",
      "Personal",
    ]);
    // Default stands unlit, with no light; each other profile lit, its light its own
    const badges = items.map((item) => item.querySelector<HTMLElement>(".vf-plugins-badge"));
    expect(badges.map((badge) => badge?.dataset.lit)).toEqual(["false", "true", "true"]);
    expect(
      items.map(
        (item) => item.querySelector<HTMLElement>(".vf-plugins-badge-light")?.dataset.light,
      ),
    ).toEqual([undefined, "violet", "aqua"]);
    // Default carries Clear data… alone; Work Clear data… and Delete…, the second in the danger ink
    const actsOf = (item: HTMLElement) =>
      [...item.querySelectorAll<HTMLButtonElement>(".vf-plugins-entry-acts button")].map((b) => [
        b.textContent,
        b.dataset.tone ?? null,
      ]);
    expect(actsOf(itemOf(list, "desk"))).toEqual([["Clear data…", null]]);
    expect(actsOf(itemOf(list, WORK))).toEqual([
      ["Clear data…", null],
      ["Delete…", "danger"],
    ]);
    expect(buttonOf(list, "New browser profile…").className).toBe("vf-plugins-card-cancel");
    const clearAll = rowOf(settings, "clear-all");
    expect(clearAll.querySelector(".vf-plugins-setting-title")?.textContent).toBe(
      "Clear all browsing data",
    );
    expect(clearAll.textContent).toContain("Signs every profile out of every site, open or not.");
    // its act at the row's end on the ready fill
    expect(buttonOf(clearAll, "Clear all data…").className).toBe("vf-plugins-act");
    expect(settings.querySelector(".vf-plugins-settings-foot")?.textContent).toBe(
      "These settings stay on this desktop.",
    );
    // no count is said: nothing on this Mac counts a profile's panes or sites yet, and "signed in" is never claimed
    expect(settings.textContent).not.toMatch(/signed in to|\d+ panes?/);
  });

  it("an act asks before it acts: its line, Cancel leading and holding the keyboard, the act trailing in the danger ink; Cancel sends nothing", async () => {
    const { main, clear } = fixtureMain();
    const settings = await open({ main });
    const row = rowOf(settings, "clear-all");
    await press(buttonOf(row, "Clear all data…"));
    const ask = row.querySelector<HTMLElement>("[data-setting-ask]");
    expect(ask?.querySelector(".vf-plugins-card-line")?.textContent).toBe(
      "This signs every browser profile out of every site and deletes what their sites stored on this Mac, open or not. Open pages reload.",
    );
    const [cancel, confirm] = buttons(ask ?? row);
    expect([cancel?.textContent, confirm?.textContent]).toEqual(["Cancel", "Clear all data"]);
    expect(document.activeElement).toBe(cancel);
    expect(confirm?.dataset.tone).toBe("danger");
    expect(clear).not.toHaveBeenCalled();
    if (cancel === undefined) throw new Error("Cancel");
    await press(cancel);
    expect(row.querySelector("[data-setting-ask]")).toBeNull();
    expect(clear).not.toHaveBeenCalled();
    expect(buttonOf(row, "Clear all data…")).toBeDefined();
  });

  it("a second press while the act is under way sends nothing, and nothing takes a press until it is answered", async () => {
    const { main, clear } = fixtureMain({ acts: "pending" });
    const settings = await open({ main });
    const row = rowOf(settings, "clear-all");
    await press(buttonOf(row, "Clear all data…"));
    const confirm = buttonOf(row, "Clear all data");
    await act(async () => {
      confirm.click();
      confirm.click();
    });
    await settle();
    expect(clear).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledWith({ all: true });
    expect(buttons(row).every((button) => button.disabled)).toBe(true);
  });

  it("says main's counts under the row once done: Clear all, and one profile's Clear data… asked under its item", async () => {
    const { main, clear } = fixtureMain();
    const settings = await open({ main });
    const work = itemOf(settings, WORK);
    await press(buttonOf(work, "Clear data…"));
    expect(work.querySelector(".vf-plugins-card-line")?.textContent).toBe(
      "This signs Work out of every site and deletes what its sites stored on this Mac. Its open pages reload.",
    );
    expect(document.activeElement?.textContent).toBe("Cancel");
    await press(buttonOf(work, "Clear data"));
    expect(clear).toHaveBeenCalledWith({ profile: WORK });
    expect(itemOf(settings, WORK).querySelector('[role="status"]')?.textContent).toBe(
      "Cleared: Work is signed out of every site · 1 open page reloaded.",
    );
    const row = rowOf(settings, "clear-all");
    await press(buttonOf(row, "Clear all data…"));
    await press(buttonOf(row, "Clear all data"));
    expect(row.querySelector('[role="status"]')?.textContent).toBe(
      "Cleared: every browser profile is signed out of every site · 2 open pages reloaded.",
    );
  });

  it("says each refusal from main in DESIGN.md's words, in the attention ink — never the error's own text", async () => {
    const reasons: readonly BrowserProfilesRefusal[] = [
      "unreadable",
      "unwritable",
      "full",
      "not-listed",
    ];
    for (const refusal of reasons) {
      const { main } = fixtureMain({ acts: "refuses", refusal });
      const settings = await open({ main });
      const row = rowOf(settings, "clear-all");
      await press(buttonOf(row, "Clear all data…"));
      await press(buttonOf(row, "Clear all data"));
      const line = row.querySelector(".vf-plugins-page-refused");
      expect(line?.textContent, refusal).toBe(BROWSER_ROW_WORDS.clearRefused);
      const work = itemOf(settings, WORK);
      await press(buttonOf(work, "Delete…"));
      await press(buttonOf(work, "Delete"));
      expect(itemOf(settings, WORK).querySelector(".vf-plugins-page-refused")?.textContent).toBe(
        BROWSER_ROW_WORDS.deleteRefused,
      );
      expect(settings.textContent).not.toContain(refusal);
      act(() => root.render(<div />));
    }
  });

  it("Delete… asks under its item, in the danger ink; once done the profile leaves the list", async () => {
    const { main, clear, deleted } = fixtureMain();
    const settings = await open({ main });
    const work = itemOf(settings, WORK);
    await press(buttonOf(work, "Delete…"));
    expect(work.querySelector(".vf-plugins-card-line")?.textContent).toBe(
      "This deletes Work and what its sites stored on this Mac. Its panes stay on your desk and ask for another profile.",
    );
    expect(buttonOf(work, "Delete").dataset.tone).toBe("danger");
    await press(buttonOf(work, "Delete"));
    // BP-S7 (2026-11-27): main's delete door, once; main clears it at once and ends its pages itself
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(deleted).toHaveBeenCalledWith({ id: WORK });
    expect(clear).not.toHaveBeenCalled();
    expect(settings.querySelector(`[data-item="${WORK}"]`)).toBeNull();
    expect(
      [...settings.querySelectorAll(".vf-plugins-badge-name")].map((name) => name.textContent),
    ).toEqual(["Default", "Personal"]);
  });

  it("New browser profile… asks for a Name and says Create; the new profile joins the list in the next free light", async () => {
    const { main, create } = fixtureMain();
    const settings = await open({ main });
    const list = rowOf(settings, "profiles");
    await press(buttonOf(list, "New browser profile…"));
    const field = list.querySelector<HTMLInputElement>("[data-add] input");
    expect(field?.getAttribute("aria-label") ?? field?.labels?.[0]?.textContent).toContain("Name");
    expect(document.activeElement).toBe(field);
    if (field === null) throw new Error("the Name field");
    // BP mend 3 (2026-11-28; §9): a name holds at most 40, as main holds a create to it (it took 64)
    expect(field.maxLength).toBe(40);
    // Create waits until a name is typed
    expect(buttonOf(list, "Create").disabled).toBe(true);
    await type(field, "Travel");
    await press(buttonOf(list, "Create"));
    expect(create).toHaveBeenCalledWith({ label: "Travel", color: "rose" });
    const names = [...list.querySelectorAll<HTMLElement>("[data-item]")].map((item) => [
      item.querySelector(".vf-plugins-badge-name")?.textContent,
      item.querySelector<HTMLElement>(".vf-plugins-badge-light")?.dataset.light,
    ]);
    expect(names).toEqual([
      ["Default", undefined],
      ["Work", "violet"],
      ["Personal", "aqua"],
      ["Travel", "rose"],
    ]);
    expect(list.querySelector("[data-add]")).toBeNull();
  });

  // BP-S7 (2026-11-27, the cap): main keeps at most 63 profiles besides Default, and refuses a 64th as
  // `full`; the fixture main holds the same rule (BROWSER_PROFILES_NAMED_MAX)
  it("a 64th named profile is refused under the field in the cap's own words, and nothing is made", async () => {
    const { main, create } = fixtureMain({ named: BROWSER_PROFILES_NAMED_MAX });
    const settings = await open({ main });
    const list = rowOf(settings, "profiles");
    expect(list.querySelectorAll("[data-item]")).toHaveLength(BROWSER_PROFILES_NAMED_MAX + 1);
    await press(buttonOf(list, "New browser profile…"));
    const field = list.querySelector<HTMLInputElement>("[data-add] input");
    if (field === null) throw new Error("the Name field");
    await type(field, "Travel");
    await press(buttonOf(list, "Create"));
    expect(create).toHaveBeenCalledTimes(1);
    expect(list.querySelector("[data-add] .vf-plugins-page-refused")?.textContent).toBe(
      "This Mac keeps at most 63 browser profiles besides Default. Delete one to make another.",
    );
    expect(list.querySelectorAll("[data-item]")).toHaveLength(BROWSER_PROFILES_NAMED_MAX + 1);
    expect(settings.textContent).not.toContain("Couldn't save that");
  });

  it("a name already on the list says so under the field, and nothing is made", async () => {
    const { main, create } = fixtureMain();
    const settings = await open({ main });
    const list = rowOf(settings, "profiles");
    await press(buttonOf(list, "New browser profile…"));
    const field = list.querySelector<HTMLInputElement>("[data-add] input");
    if (field === null) throw new Error("the Name field");
    await type(field, "work");
    await press(buttonOf(list, "Create"));
    expect(create).not.toHaveBeenCalled();
    expect(list.querySelector("[data-add]")?.textContent).toContain(
      "There's already a profile named Work.",
    );
  });

  it("a press on a profile's badge opens its name and the four lights, the current one ringed, with Done; Default's opens nothing", async () => {
    const { main, recolor } = fixtureMain();
    const settings = await open({ main });
    // Default's badge is no button: its name and its light are not its own to change
    expect(itemOf(settings, "desk").querySelector("button.vf-plugins-badge")).toBeNull();
    const work = itemOf(settings, WORK);
    const badge = work.querySelector<HTMLButtonElement>("button.vf-plugins-badge");
    if (badge === null) throw new Error("Work's badge");
    await press(badge);
    const edit = itemOf(settings, WORK).querySelector<HTMLElement>("[data-edit]");
    expect(edit?.querySelector<HTMLInputElement>("input")?.value).toBe("Work");
    const lights = [...(edit?.querySelectorAll<HTMLButtonElement>(".vf-plugins-light") ?? [])];
    expect(
      lights.map((light) => [light.getAttribute("aria-label"), light.getAttribute("aria-pressed")]),
    ).toEqual([
      ["Violet", "true"],
      ["Aqua", "false"],
      ["Rose", "false"],
      ["Lime", "false"],
    ]);
    const rose = lights[2];
    if (rose === undefined || edit === null) throw new Error("Rose");
    await press(rose);
    await press(buttonOf(edit, "Done"));
    expect(recolor).toHaveBeenCalledWith({ id: WORK, color: "rose" });
    expect(
      itemOf(settings, WORK).querySelector<HTMLElement>(".vf-plugins-badge-light")?.dataset.light,
    ).toBe("rose");
    expect(itemOf(settings, WORK).querySelector("[data-edit]")).toBeNull();
  });

  it("a list main can't read says so under its row, in the form's words, and offers nothing", async () => {
    const { main } = fixtureMain({ unreadable: true });
    const settings = await open({ main });
    const list = rowOf(settings, "profiles");
    expect(list.querySelector(".vf-plugins-page-refused")?.textContent).toBe(SETTINGS_WORDS.unread);
    expect(list.querySelectorAll("[data-item]")).toHaveLength(0);
    expect(buttons(list)).toEqual([]);
  });

  it("BP-1c: where this Mac's browser can't keep sign-ins, the page says so over the rows, in the card's words", async () => {
    const settings = await open({ signIns: "until-quit" });
    const state = settings.querySelector(".vf-ui-unavailable-state");
    expect(state?.querySelector("strong")?.textContent).toBe(
      "The desk browser can't keep sign-ins here",
    );
    expect(state?.textContent).toContain("only until VibeField quits");
    // over the rows
    const rows = settings.querySelector(".vf-plugins-settings-rows");
    expect(
      state !== null && rows !== null
        ? state.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_FOLLOWING
        : 0,
    ).toBeTruthy();
    act(() => root.render(<div />));
    const kept = await open({ signIns: "kept" });
    expect(kept.querySelector(".vf-ui-unavailable-state")).toBeNull();
  });

  // BP mend 3 (2026-11-28; DESIGN.md §8 "Its settings", ‹draft›): the Browser's rows are the host's (main's browser profiles,
  // main's Clear), so they stay live while its plugin is off, failed or denied its power: they took no press, and with
  // Settings › General's card gone that left no Clear anywhere
  it("while the plugin is off, failed or denied its power, its host-served rows show and take presses, and no line says to turn it on", async () => {
    const browser = PLUGINS_FIXTURE_BROWSER_SNAPSHOT.plugins.find(
      (plugin) => plugin.id === BROWSER,
    );
    if (browser === undefined) throw new Error("the Browser");
    for (const record of [
      { ...browser, enabled: false, state: "disabled", grantedCapabilities: [] },
      { ...browser, state: "failed" },
      {
        ...browser,
        grantedCapabilities: ["surface.attach"],
        deniedCapabilities: [{ capability: "surface.browser", reason: "revoked" }],
      },
    ] as PluginRecord[]) {
      const settings = await open({ record });
      expect(settings.textContent, record.state).not.toContain(SETTINGS_WORDS.off);
      expect(settings.querySelectorAll("[data-item]")).toHaveLength(3);
      expect(buttons(settings).length).toBeGreaterThan(0);
      expect(
        buttons(settings).every((button) => !button.disabled),
        record.state,
      ).toBe(true);
      act(() => root.unmount());
      for (const node of document.body.querySelectorAll(".vf-plugins")) node.remove();
      root = createRoot(host);
    }
  });

  it("while fieldd isn't answering, nothing takes a press", async () => {
    const settings = await open({ away: true });
    expect(buttons(settings).length).toBeGreaterThan(0);
    expect(buttons(settings).every((button) => button.disabled)).toBe(true);
  });

  it("a power the plugin never asks for gives no rows: its page has no Settings section", async () => {
    const browser = PLUGINS_FIXTURE_BROWSER_SNAPSHOT.plugins.find(
      (plugin) => plugin.id === BROWSER,
    );
    if (browser === undefined) throw new Error("the Browser");
    // (BP mend 3: one DENIED the power keeps its host-served rows, above; one that never asks for it has none)
    const unasked: PluginRecord = {
      ...browser,
      requestedCapabilities: ["surface.attach"],
      grantedCapabilities: ["surface.attach"],
    };
    act(() => root.render(<Page record={unasked} />));
    await settle();
    expect(document.body.querySelector(".vf-pack-page")).not.toBeNull();
    expect(document.body.querySelector(".vf-plugins-settings")).toBeNull();
  });

  it("follows main's list while the page stands: a profile made elsewhere joins it", async () => {
    const { main } = fixtureMain();
    const settings = await open({ main });
    await act(async () => {
      await main.create({ label: "Elsewhere", color: "lime" });
    });
    await settle();
    expect(
      [...rowOf(settings, "profiles").querySelectorAll(".vf-plugins-badge-name")].map(
        (name) => name.textContent,
      ),
    ).toEqual(["Default", "Work", "Personal", "Elsewhere"]);
  });
});

describe("the catalog's plate of the Browser's page (BP-S6; docs/UI_SYSTEM.md, Catalog fidelity)", () => {
  // BP mend 3 (2026-11-28; docs/UI_SYSTEM.md: a visual constant is DESIGN.md's first) — every browser profile token
  // tokens.css carries is named in DESIGN.md with its value: the four lights (§2.11) and the chrome badge's four (§8)
  it("DESIGN.md names every browser profile token tokens.css carries, with its value", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
    const tokens = readFileSync(join(root, "packages/design-kit/src/tokens.css"), "utf8");
    const design = readFileSync(join(root, "DESIGN.md"), "utf8").replace(/\s+/gu, " ");
    const named = [...tokens.matchAll(/(--vf-profile-[a-z-]+):\s*([^;]+);/gu)];
    expect(named.map(([, token]) => token)).toEqual([
      "--vf-profile-violet",
      "--vf-profile-aqua",
      "--vf-profile-rose",
      "--vf-profile-lime",
      "--vf-profile-badge",
      "--vf-profile-badge-name",
      "--vf-profile-badge-ring-in",
      "--vf-profile-badge-ring-out",
    ]);
    // its value beside it, in prose or in §2.11's table
    for (const [, token, value] of named) {
      const said = new RegExp(
        `\`${token}\`[ |]*\`${(value ?? "").replace(/[()/]/gu, "\\$&")}\``,
        "u",
      );
      expect(said.test(design), token).toBe(true);
    }
  });

  it("draws the Browser's rows as its manifest declares them", () => {
    const manifest = JSON.parse(
      readFileSync(
        join(
          dirname(fileURLToPath(import.meta.url)),
          "../../../plugins/browser-pane/vibefield.plugin.json",
        ),
        "utf8",
      ),
    ) as { contributes: { settings: unknown } };
    expect(manifest.contributes.settings).toEqual({ properties: {}, rows: BROWSER_SETTINGS_ROWS });
  });

  it("mounts the shipping controller over the fixture adapter, the page's rows drawn as they ship", async () => {
    act(() => root.render(<PluginsPlate state="browser" />));
    await settle();
    const settings = host.querySelector(".vf-plugins-settings");
    expect(
      [...(settings?.querySelectorAll(".vf-plugins-badge-name") ?? [])].map((n) => n.textContent),
    ).toEqual(["Default", "Work", "Personal"]);
    expect(settings?.textContent).toContain("Clear all browsing data");
    expect(settings?.querySelector(".vf-ui-unavailable-state")).toBeNull();
    // a plate of its own, as the catalog draws each
    act(() => root.render(<PluginsPlate key="until-quit" state="browser-until-quit" />));
    await settle();
    expect(host.querySelector(".vf-plugins-settings .vf-ui-unavailable-state")).not.toBeNull();
  });
});
