import type { FrameView, PluginRegistrySnapshot } from "@vibefield/contracts";
import { act, type ReactElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CATALOG_FIXTURES,
  CATALOG_LISTED,
  CATALOG_SHELF,
  CATALOG_UPDATES,
  PACKS_FIXTURE_REMOVED_SNAPSHOT,
  PACKS_FIXTURE_SNAPSHOT,
  PLUGINS_FIXTURE_HELD_SNAPSHOT,
  PLUGINS_FIXTURE_NOW,
  PLUGINS_FIXTURE_OUTDATED_SNAPSHOT,
  PLUGINS_FIXTURE_REFUSAL,
  PLUGINS_FIXTURE_SNAPSHOT,
  type PluginsFixtureActs,
  type PluginsFixtureInstall,
  type PluginsFixtureRead,
  pluginsFixturePort,
  withPacks,
} from "../src/design-system/plugins-fixtures";
import type { MountedDesk } from "../src/field/desk/desk-door";
import type { FrameSurface } from "../src/frame/frame-surface";
import { Plugins } from "../src/frame/plugins/Plugins";
import { takeCarry } from "../src/frame/plugins/plugins-carry";
import type { LayDoors } from "../src/frame/plugins/plugins-lay";
import type { PluginsPort } from "../src/frame/plugins/plugins-port";
import * as words from "../src/frame/plugins/plugins-words";

// THE PLUGINS POPUP, ONE PAGE OF MATS (MK-S1…MK-S7, 2026-12-16; DESIGN.md §8 "Plugins — the frame's second popup", "In
// packs") — the shipping controller over a fixture port: the read on open and the list's line; the mats in their held
// order; the pick, the keys and search; the band's act (Put one on the desk through its doors), On the pegboard and
// Details; a pack's page and Remove this pack…'s question; Install, one request for a pack whose files are here and the
// install card for one from the list; an update from a mat's pill and its card; a pack that isn't working and its Try
// again; the community tile; Esc, nearest first; and the note the window keeps as an install is sent.

let host: HTMLDivElement;
let root: Root;
let setSurface: (next: FrameSurface | null) => void = () => undefined;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  sessionStorage.clear();
});

/** Every request the port is sent, in order. */
function recording(inner: PluginsPort): { port: PluginsPort; sent: string[] } {
  const sent: string[] = [];
  const say =
    <A extends unknown[], R>(name: string, call: (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> => {
      sent.push([name, ...args.map(String)].join(" "));
      return call(...args);
    };
  return {
    sent,
    port: {
      ...inner,
      catalog: say("catalog", inner.catalog),
      refresh: say("refresh", inner.refresh),
      enable: say("enable", inner.enable),
      disable: say("disable", inner.disable),
      grant: say("grant", inner.grant),
      prepare: say("prepare", inner.prepare),
      prepareUpdate: say("prepareUpdate", inner.prepareUpdate),
      commit: say("commit", inner.commit),
      discard: say("discard", inner.discard),
      uninstall: say("uninstall", inner.uninstall),
      pegboard: say("pegboard", inner.pegboard),
    },
  };
}

const NONE: PluginsFixtureRead = {
  catalog: CATALOG_FIXTURES.unconfigured,
  refresh: CATALOG_FIXTURES.unconfigured,
};
const SHELF: PluginsFixtureRead = { catalog: CATALOG_SHELF, refresh: CATALOG_SHELF };

/** Put one on the desk's doors over a fixture desk: what it laid, and what the status line was told. */
function layDoors(view: FrameView = "canvas", readOnly = false) {
  const laid: string[] = [];
  const said: string[] = [];
  let now = view;
  const desk = {
    engine: {
      world: { getResource: () => ({ x: 0, y: 0, w: 1180, h: 780, zoom: 1 }) },
      docs: { current: () => ({ readOnly }) },
      catalog: { widget: () => ({ defaultSize: { w: 200, h: 200 } }) },
      ops: {
        spawnWidget: (type: string) => {
          laid.push(type);
          return laid.length;
        },
        setSelection: () => undefined,
      },
    },
  } as unknown as MountedDesk;
  const doors: LayDoors = {
    view: () => now,
    toCanvas: async () => {
      now = "canvas";
    },
    desk: () => desk,
    say: (words) => said.push(words),
  };
  return { doors, laid, said };
}

interface Mounted {
  readonly sent: string[];
  readonly surface: () => FrameSurface | null;
}

function Window(props: {
  port: PluginsPort;
  snapshot: PluginRegistrySnapshot | null;
  extra: Partial<Parameters<typeof Plugins>[0]>;
  seen: { surface: FrameSurface | null };
}): ReactElement {
  const [surface, set] = useState<FrameSurface | null>("plugins");
  setSurface = set;
  props.seen.surface = surface;
  return (
    <>
      <button type="button" id="before">
        before
      </button>
      <Plugins
        surface={surface}
        onSurfaceChange={set}
        port={props.port}
        snapshot={props.snapshot}
        now={() => PLUGINS_FIXTURE_NOW}
        {...props.extra}
      />
    </>
  );
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
}

async function mount(
  options: {
    read?: PluginsFixtureRead;
    snapshot?: PluginRegistrySnapshot | null;
    acts?: PluginsFixtureActs;
    install?: PluginsFixtureInstall;
    extra?: Partial<Parameters<typeof Plugins>[0]>;
  } = {},
): Promise<Mounted> {
  const { port, sent } = recording(
    pluginsFixturePort(options.read ?? NONE, options.acts ?? "answers", {}, options.install ?? {}),
  );
  const seen = { surface: null as FrameSurface | null };
  act(() =>
    root.render(
      <Window
        port={port}
        snapshot={options.snapshot === undefined ? PACKS_FIXTURE_SNAPSHOT : options.snapshot}
        extra={{ lay: layDoors().doors, ...options.extra }}
        seen={seen}
      />,
    ),
  );
  await settle();
  return { sent, surface: () => seen.surface };
}

const $ = <T extends Element = HTMLElement>(selector: string): T | null =>
  document.body.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string): T[] => [
  ...document.body.querySelectorAll<T>(selector),
];
const input = (): HTMLInputElement => {
  const field = $<HTMLInputElement>(".vf-plugins-field input");
  if (field === null) throw new Error("no field");
  return field;
};
const matNames = (): string[] =>
  $$(".vf-pack-slot .vf-pack-name").map((name) => name.textContent ?? "");
const slot = (pack: string): HTMLElement | null => $(`.vf-pack-slot[data-pack="${pack}"]`);
const bandName = (): string => $(".vf-pack-band-name")?.textContent ?? "";
const bandText = (): string => $(".vf-pack-band")?.textContent ?? "";
const button = (text: string, within: ParentNode = document.body): HTMLButtonElement | null =>
  [...within.querySelectorAll<HTMLButtonElement>("button")].find(
    (one) => one.textContent?.trim() === text,
  ) ?? null;
async function press(target: HTMLElement | null): Promise<void> {
  if (target === null) throw new Error("nothing to press");
  act(() => target.click());
  await settle();
}
async function key(name: string, target: HTMLElement = input()): Promise<void> {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  });
  await settle();
}
async function type(words: string): Promise<void> {
  const field = input();
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    set?.call(field, words);
    field.setSelectionRange(words.length, words.length);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}
async function pressEscape(): Promise<void> {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  await settle();
}
async function pick(object: string): Promise<void> {
  const thing = $$(".vf-pack-object").find((one) => one.textContent === object);
  await press(thing ?? $(`.vf-pack-slot[data-pack="${object}"] .vf-pack-mat`));
}

describe("the read on open (MK-D5) and the list's line", () => {
  it("reads the list held and the fresh one once per opening, never on a re-render", async () => {
    const { sent } = await mount({ read: SHELF });
    expect(sent.filter((one) => one === "catalog" || one === "refresh")).toEqual([
      "catalog",
      "refresh",
    ]);
    await type("note");
    expect(sent.filter((one) => one === "catalog" || one === "refresh")).toHaveLength(2);
    act(() => setSurface(null));
    act(() => setSurface("plugins"));
    await settle();
    expect(sent.filter((one) => one === "catalog" || one === "refresh")).toHaveLength(4);
  });

  it("says nothing after the mats while no list is configured, which is every build today", async () => {
    await mount();
    expect($(".vf-pack-list-line")).toBeNull();
  });

  it("says what a held list holds and when after the last mat, and Check again reads it once per press", async () => {
    const { sent } = await mount({ read: SHELF });
    expect($(".vf-pack-list-line")?.textContent).toContain("checked");
    await press(button(words.UPDATE_WORDS.again));
    expect(sent.filter((one) => one === "refresh")).toHaveLength(2);
  });

  it("where neither door answers, says so after the mats and reads again on Try again", async () => {
    const { sent } = await mount({ read: { catalog: "fails", refresh: "fails" } });
    expect($(".vf-pack-list-line")?.textContent).toContain(words.PLUGINS_AWAY);
    await press(button(words.INSTALL_WORDS.tryAgain, $(".vf-pack-list-line") ?? document.body));
    expect(sent.filter((one) => one === "catalog" || one === "refresh")).toHaveLength(4);
  });

  it("says this desktop's plugins aren't read yet instead of a blank, and that they aren't available while away", async () => {
    await mount({ snapshot: null });
    expect($(".vf-pack-waiting")?.textContent).toBe(words.READING_YOURS);
    act(() => root.unmount());
    root = createRoot(host);
    await mount({ snapshot: null, extra: { away: true } });
    expect($(".vf-pack-waiting")?.textContent).toBe(words.PLUGINS_AWAY);
  });
});

describe("the mats (§8 'One page', 'Each pack is a mat', 'The order')", () => {
  it("lays the Essential pack first, Always installed, then the packs you have by name", async () => {
    await mount();
    expect(matNames()).toEqual(["Essential pack", "Browser", "iOS Simulator"]);
    expect(slot("vibefield.essential")?.textContent).toContain(words.PACK_WORDS.always);
    expect($(".vf-pack-grid")?.getAttribute("aria-label")).toBe(words.PACK_WORDS.body);
  });

  it("names each object on a mat of several under it, and a pack you don't have as not installed", async () => {
    await mount({ snapshot: PACKS_FIXTURE_REMOVED_SNAPSHOT });
    expect($$(".vf-pack-object-name").map((name) => name.textContent)).toEqual([
      "Image",
      "Note",
      "Comment pad",
      "Whiteboard",
      "Mini mat",
    ]);
    expect(
      slot("vibefield.browser-pane")?.querySelector(".vf-pack-mat")?.getAttribute("aria-label"),
    ).toBe(`Browser${words.PACK_WORDS.notInstalled}`);
  });

  it("adds the packs you could add after the ones you have once the list is read, then the community tile", async () => {
    await mount({ read: SHELF, extra: { community: false } });
    const names = matNames();
    expect(names.slice(0, 3)).toEqual(["Essential pack", "Browser", "iOS Simulator"]);
    expect(names.length).toBeGreaterThan(3);
    const grid = $(".vf-pack-grid");
    expect(grid?.lastElementChild?.getAttribute("data-community-tile")).toBe("true");
  });

  it("keeps a mat where it was while the popup stands, the next opening settling afresh", async () => {
    const { sent } = await mount({ snapshot: PACKS_FIXTURE_REMOVED_SNAPSHOT });
    const before = matNames();
    // the Browser installed while it stands: it stays third, not second
    expect(before).toEqual(["Essential pack", "iOS Simulator", "Browser"]);
    const port = pluginsFixturePort(NONE);
    const seen = { surface: null as FrameSurface | null };
    act(() =>
      root.render(
        <Window
          port={port}
          snapshot={PACKS_FIXTURE_SNAPSHOT}
          extra={{ lay: layDoors().doors }}
          seen={seen}
        />,
      ),
    );
    await settle();
    expect(matNames()).toEqual(before);
    act(() => setSurface(null));
    act(() => setSurface("plugins"));
    await settle();
    expect(matNames()).toEqual(["Essential pack", "Browser", "iOS Simulator"]);
    expect(sent.length).toBeGreaterThan(0);
  });
});

describe("what is picked, the keys and search (§8 'The ring', 'Keys', 'Search')", () => {
  it("picks the first thing that can be put on a desk, and the band says it", async () => {
    await mount();
    expect(bandName()).toBe("Note");
    expect(bandText()).toContain("A sticky note. Tap it and write.");
    expect(bandText()).toContain(
      "Your agents can read it, write on it, mark its words and lay new ones.",
    );
    expect(button(`${words.PACK_WORDS.lay}↵`)).not.toBeNull();
  });

  it("picks what is pressed, and its mat or object wears the ring", async () => {
    await mount();
    await pick("vibefield.browser-pane");
    expect(bandName()).toBe("Browser");
    expect(
      slot("vibefield.browser-pane")?.querySelector(".vf-pack-mat")?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(document.activeElement).toBe(input());
  });

  it("walks to the nearest thing with the arrows, across mats", async () => {
    await mount();
    await key("ArrowRight");
    expect(bandName()).toBe("Comment pad");
    // the nearest thing below the comment pad is the phone, not the browser further left
    await key("ArrowDown");
    expect(bandName()).toBe("iOS Simulator");
    await key("ArrowLeft");
    expect(bandName()).toBe("Browser");
    await key("ArrowUp");
    expect(bandName()).toBe("Image");
  });

  it("says how one comes for an object that hangs nowhere, with no act and no switch, and no Details on the Essential pack", async () => {
    await mount();
    await pick("Image");
    expect(bandText()).toContain("Drop or paste a picture on the desk.");
    expect(button(`${words.PACK_WORDS.lay}↵`)).toBeNull();
    expect($(".vf-pack-band .vf-plugins-switch")).toBeNull();
    expect(button(words.PACK_WORDS.details)).toBeNull();
  });

  it("dims what doesn't match the typed words, moves nothing, and picks the first that does", async () => {
    await mount();
    await type("draw");
    expect(matNames()).toEqual(["Essential pack", "Browser", "iOS Simulator"]);
    expect(bandName()).toBe("Whiteboard");
    const dimmed = $$(".vf-pack-object").filter((one) => one.dataset.dim === "true");
    expect(dimmed.map((one) => one.textContent)).toEqual([
      "Image",
      "Note",
      "Comment pad",
      "Mini mat",
    ]);
    await type("nothing like it");
    expect(bandText()).toBe(words.PACK_WORDS.noMatch("nothing like it"));
  });

  it("acts on the first match with ↵", async () => {
    const lay = layDoors();
    await mount({ extra: { lay: lay.doors } });
    await type("sticky");
    await key("Enter");
    expect(lay.laid).toEqual(["desk.note"]);
  });
});

describe("Put one on the desk (§8 'The act')", () => {
  it("lays one and folds the popup, on ↵ or a press", async () => {
    const lay = layDoors();
    const mounted = await mount({ extra: { lay: lay.doors } });
    await key("Enter");
    expect(lay.laid).toEqual(["desk.note"]);
    expect(mounted.surface()).toBeNull();
  });

  it("keeps the popup standing and says why on the band when the desk takes nothing", async () => {
    const lay = layDoors("canvas", true);
    const mounted = await mount({ extra: { lay: lay.doors } });
    await press(button(`${words.PACK_WORDS.lay}↵`));
    expect(mounted.surface()).toBe("plugins");
    expect(bandText()).toContain("This board is read-only");
  });

  it("under another view folds first and lays one once the frame turns to Canvas", async () => {
    const lay = layDoors("godview");
    const mounted = await mount({ extra: { lay: lay.doors } });
    await pick("vibefield.browser-pane");
    await key("Enter");
    expect(mounted.surface()).toBeNull();
    expect(lay.laid).toEqual(["vibefield.browser-pane"]);
  });
});

describe("On the pegboard (MK-D9)", () => {
  it("shows the snapshot's set and sends the press, moving only when the snapshot does", async () => {
    const off = { ...PACKS_FIXTURE_SNAPSHOT, offPegboard: ["desk.note"] };
    const { sent } = await mount({ snapshot: off });
    const toggle = $<HTMLButtonElement>(".vf-pack-band .vf-plugins-switch");
    expect(toggle?.getAttribute("aria-checked")).toBe("false");
    await press(toggle);
    expect(sent).toContain("pegboard desk.note true");
    expect($(".vf-pack-band .vf-plugins-switch")?.getAttribute("aria-checked")).toBe("false");
  });

  it("draws no switch over an older fieldd's snapshot, which keeps no such set", async () => {
    const { offPegboard: _, ...older } = PACKS_FIXTURE_SNAPSHOT;
    await mount({ snapshot: older as PluginRegistrySnapshot });
    expect($(".vf-pack-band .vf-plugins-switch")).toBeNull();
  });
});

describe("Install and Remove of a pack that came with VibeField (§8 'Remove'; PA-31)", () => {
  it("installs with one request from its mat's pill, which says Installing… while it is out", async () => {
    const { sent } = await mount({ snapshot: PACKS_FIXTURE_REMOVED_SNAPSHOT, acts: "pending" });
    await press(
      slot("vibefield.browser-pane")?.querySelector<HTMLButtonElement>("button.vf-pack-pill") ??
        null,
    );
    expect(sent).toContain("enable vibefield.browser-pane");
    expect(slot("vibefield.browser-pane")?.querySelector(".vf-pack-pill")?.textContent).toBe(
      words.PACK_WORDS.installing,
    );
    expect(bandName()).toBe("Browser");
  });

  it("says an install fieldd refused on the band, never its text", async () => {
    await mount({ snapshot: PACKS_FIXTURE_REMOVED_SNAPSHOT, acts: "refuses" });
    await pick("vibefield.browser-pane");
    await key("Enter");
    expect(bandText()).toContain(words.INSTALL_WORDS.failed("Browser"));
    expect(bandText()).not.toContain(PLUGINS_FIXTURE_REFUSAL);
  });

  it("asks once on its page, Cancel holding the keyboard, and Remove turns it off until the snapshot says so", async () => {
    const { sent } = await mount({ extra: { initialPage: "vibefield.browser-pane" } });
    await press(button(words.REMOVE_WORDS.act));
    expect($(".vf-pack-sure")?.textContent).toContain(
      "Remove Browser? It goes from all your desktops.",
    );
    expect(document.activeElement?.textContent).toBe(words.REMOVE_WORDS.cancel);
    await press(button(words.REMOVE_WORDS.confirm, $(".vf-pack-sure") ?? document.body));
    expect(sent).toContain("disable vibefield.browser-pane");
    // the question stands until the snapshot no longer holds it installed
    expect($(".vf-pack-sure")).not.toBeNull();
    const port = pluginsFixturePort(NONE);
    act(() =>
      root.render(
        <Window
          port={port}
          snapshot={PACKS_FIXTURE_REMOVED_SNAPSHOT}
          extra={{ lay: layDoors().doors, initialPage: "vibefield.browser-pane" }}
          seen={{ surface: null }}
        />,
      ),
    );
    await settle();
    expect($(".vf-pack-page")).toBeNull();
    expect(matNames()).toEqual(["Essential pack", "Browser", "iOS Simulator"]);
  });

  it("goes back from the question on Cancel or Esc, and from the page on Esc, then folds", async () => {
    const mounted = await mount({ extra: { initialPage: "vibefield.browser-pane" } });
    await press(button(words.REMOVE_WORDS.act));
    await pressEscape();
    expect($(".vf-pack-sure")).toBeNull();
    expect($(".vf-pack-page")).not.toBeNull();
    await pressEscape();
    expect($(".vf-pack-page")).toBeNull();
    await type("note");
    await pressEscape();
    expect(input().value).toBe("");
    expect(mounted.surface()).toBe("plugins");
    await pressEscape();
    expect(mounted.surface()).toBeNull();
  });

  it("offers no Remove on the Essential pack, which has no page", async () => {
    await mount({ extra: { initialPage: "vibefield.essential" } });
    expect(button(words.REMOVE_WORDS.act)).toBeNull();
  });
});

describe("a pack's page (§8 'Details')", () => {
  it("turns the body and the band to the pack, with its powers' switches, and All packs goes back", async () => {
    const { sent } = await mount();
    await pick("vibefield.simulator");
    await press(button(words.PACK_WORDS.details));
    expect($(".vf-pack-page-name")?.textContent).toBe("iOS Simulator");
    expect($(".vf-pack-band")).toBeNull();
    const powers = $$(".vf-pack-power .vf-plugins-switch");
    expect(powers.length).toBe(2);
    await press(powers[0] ?? null);
    expect(sent.some((one) => one.startsWith("grant vibefield.simulator"))).toBe(true);
    await press(button(words.PACK_WORDS.back));
    expect($(".vf-pack-page")).toBeNull();
    expect(bandName()).toBe("iOS Simulator");
  });

  it("goes back to the mats when words are typed on it", async () => {
    await mount({ extra: { initialPage: "vibefield.browser-pane" } });
    await type("note");
    expect($(".vf-pack-page")).toBeNull();
  });
});

describe("a pack from the plugin list (O2-C; MK-O3D)", () => {
  it("downloads on its pill's Install, its card standing on its page, and the card's Install commits and keeps a note", async () => {
    const { sent } = await mount({ read: SHELF, extra: { community: true } });
    await press(
      slot("vibefield.desk-things")?.querySelector<HTMLButtonElement>("button.vf-pack-pill") ??
        null,
    );
    expect(sent).toContain("prepare vibefield.desk-things");
    expect($(".vf-pack-page")).not.toBeNull();
    expect($(".vf-plugins-card")).not.toBeNull();
    // the pill went with the mats, and the field took the keyboard from it, so ↵ is the card's Install
    expect(document.activeElement).toBe(input());
    await key("Enter");
    expect(sent.some((one) => one.startsWith("commit"))).toBe(true);
    expect(takeCarry()).toEqual({ page: "vibefield.desk-things" });
  });

  it("throws the download away on the card's Cancel, Esc or leaving the page", async () => {
    const { sent } = await mount({
      read: SHELF,
      extra: { community: true, initialPage: "vibefield.desk-things" },
    });
    await press(button(`${words.PACK_WORDS.install}↵`, $(".vf-pack-page") ?? document.body));
    expect($(".vf-plugins-card")).not.toBeNull();
    await pressEscape();
    expect($(".vf-plugins-card")).toBeNull();
    expect(sent.some((one) => one.startsWith("discard"))).toBe(true);
  });

  it("says a download that failed by its kind, with Try again", async () => {
    await mount({
      read: SHELF,
      install: { prepare: "refuses" },
      extra: { community: true, initialPage: "vibefield.desk-things", initialInstall: true },
    });
    expect($(".vf-pack-page")?.textContent).toContain(words.INSTALL_WORDS.failed("Desk things"));
    expect(button(`${words.INSTALL_WORDS.tryAgain}↵`)).not.toBeNull();
  });
});

describe("an update (MK-UC; §8 'What a mat needs')", () => {
  it("says Update on its mat, and one that asks first stands its card on the pack's page", async () => {
    const { sent } = await mount({
      read: { catalog: CATALOG_UPDATES, refresh: CATALOG_UPDATES },
      snapshot: withPacks(PLUGINS_FIXTURE_OUTDATED_SNAPSHOT),
    });
    const pill =
      slot("vibefield.notes")?.querySelector<HTMLButtonElement>("button.vf-pack-pill") ?? null;
    expect(pill?.textContent).toBe(words.PACK_WORDS.update);
    await press(pill);
    expect(sent.some((one) => one.startsWith("prepareUpdate vibefield.notes"))).toBe(true);
    expect($(".vf-pack-page")).not.toBeNull();
    expect($(".vf-plugins-card")?.textContent).toContain("Update");
  });
});

describe("a pack that isn't working (MK-5b), and one held (MK-O3D)", () => {
  it("says so on its band in its row's words, its mat's name dotted, and Try again turns it off and on", async () => {
    const { sent } = await mount({ extra: { failed: new Set(["vibefield.simulator"]) } });
    expect(slot("vibefield.simulator")?.querySelector(".vf-pack-dot")).not.toBeNull();
    await pick("vibefield.simulator");
    expect(bandText()).toContain("iOS Simulator isn't working right now");
    await key("Enter");
    expect(sent.filter((one) => one.endsWith("vibefield.simulator"))).toEqual([
      "disable vibefield.simulator",
      "enable vibefield.simulator",
    ]);
  });

  it("says a held pack is off while community plugins are off, with nothing to press", async () => {
    await mount({
      read: { catalog: CATALOG_LISTED, refresh: CATALOG_LISTED },
      snapshot: withPacks(PLUGINS_FIXTURE_HELD_SNAPSHOT),
      extra: { community: false, initialPack: "acme.kanban" },
    });
    expect(bandText()).toContain(words.HELD_LINE.bare);
    expect($(".vf-pack-band .vf-pack-act")).toBeNull();
  });

  it("lays a development plugin with nothing to lay as a mat of its own, its band with Details and no act", async () => {
    await mount({
      snapshot: withPacks(PLUGINS_FIXTURE_SNAPSHOT),
      extra: { initialPack: "example.kv-service" },
    });
    expect(bandName()).toBe("Key-value store");
    expect($(".vf-pack-band .vf-pack-act")).toBeNull();
    expect(button(words.PACK_WORDS.details)).not.toBeNull();
  });
});

describe("the community tile (MK-O3D)", () => {
  it("asks once in place, and Esc takes the ask back before it folds the popup", async () => {
    const mounted = await mount({
      read: SHELF,
      extra: { community: false, onCommunity: async () => undefined },
    });
    const toggle = $<HTMLButtonElement>("[data-community-tile] .vf-plugins-switch");
    await press(toggle);
    expect($(".vf-plugins-community-ask")).not.toBeNull();
    await pressEscape();
    expect($(".vf-plugins-community-ask")).toBeNull();
    expect(mounted.surface()).toBe("plugins");
  });
});
