import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BROWSER_PROFILE_PROP,
  BROWSER_PROFILE_REF_PATTERN,
  stickerArtProblems,
  stickerViewBox,
  validatePluginManifest,
} from "@vibefield/contracts";
import { canonicalJson } from "@vibefield/plugin-build";
import { DESK_OBJECT, isObjectKind } from "@vibefield/plugin-sdk/desk";
import {
  activateWithMockHost,
  defaultProps,
  validateStateProps,
} from "@vibefield/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import {
  BROWSER_PANE_TYPE,
  browserPaneManifest,
  browserPaneRenderer,
  DEVICE_IDS,
  deviceById,
  PANE_FINISHES,
  PANE_MIN_SIZE,
  PANE_SCHEMES,
  PANE_SIZE,
  PANE_STAYS,
  SAMPLE_URL,
  viewportOf,
} from "../src";
import * as rendererModule from "../src/renderer";

// The pane's contract in miniature (PT-1): its manifest V1-validates and is committed as its own canonical emission; its
// one OBJECT row names an export of the renderer module whose kind the host will take — a desk kind whose registry name
// IS the row's type, NOT the Artifacts panel's (`vibefield.browser`, untouched); it lies on the desk by the SDK's key and
// goes into no mini mat yet; its size is a laptop's page and its floor the smallest viewport; no `viewport` prop (the
// viewport is derived from the size); core resizes it; it hangs on a shelf, with its pack; and its
// activation binds nothing (the kind is a static export).
describe("vibefield.browser-pane", () => {
  const row = browserPaneManifest.contributes?.objects?.[0];

  it("declares one object and no widget, bound by name to the renderer module's export — a desk kind named by its type, not the Artifacts panel's", () => {
    expect(browserPaneManifest.contributes?.widgets).toBeUndefined();
    expect(browserPaneManifest.contributes?.objects).toHaveLength(1);
    expect(row?.type).toBe(BROWSER_PANE_TYPE);
    expect(browserPaneManifest.id).toBe("vibefield.browser-pane");
    expect(browserPaneManifest.id).not.toBe("vibefield.browser");
    // the host reads a row's kind off the module's NAMESPACE by its binding name (spec §12.8)
    const exported = (rendererModule as unknown as Record<string, { kind?: unknown }>)[
      row?.binding.kind ?? ""
    ];
    const kind = exported?.kind;
    expect(isObjectKind(kind)).toBe(true);
    expect(isObjectKind(kind) ? kind.name : undefined).toBe(row?.type);
  });

  // decided 2026-11-19: the browser has one name everywhere a person reads it, and its listing
  // says what a person gets, in their words
  it("is called Browser everywhere and describes itself in a person's words", () => {
    expect(browserPaneManifest.title).toBe("Browser");
    expect(browserPaneManifest.description).toBe(
      "Live web pages on your desk: browse them, sign in, and choose the device they're shown at. No account needed.",
    );
    expect(row?.title).toBe("Browser");
    expect(row?.tray?.label).toBe("Browser");
    expect(row?.description).toBe(
      "A live web page at any screen size. Each profile keeps its own sign-ins.",
    );
  });

  it("is a pack of this one object, so its mat takes one column and places nothing (MK-S2)", () => {
    expect(browserPaneManifest.picture).toEqual({ columns: 1 });
    expect(browserPaneManifest.contributes?.objects).toHaveLength(1);
  });

  it("lies on the desk by the SDK's key — and goes into no mini mat yet (it has no chip)", () => {
    expect(row?.provides).toEqual([BROWSER_PANE_TYPE, DESK_OBJECT]);
  });

  it("keeps the address, the device, the glass and the scheme — never a viewport: Size is the truth and the viewport its derivation", () => {
    expect(Object.keys(row?.props ?? {}).sort()).toEqual([
      "agentRun",
      "device",
      "deviceScaleFactor",
      "finish",
      "inputMode",
      "muted",
      "navigatorPlatform",
      "profile",
      "runAddress",
      "scheme",
      "url",
      "userAgent",
      "userAgentMode",
    ]);
    const device = row?.props.device;
    expect(device?.kind === "enum" ? [device.options, device.default] : undefined).toEqual([
      [...DEVICE_IDS],
      "laptop",
    ]);
    const finish = row?.props.finish;
    expect(finish?.kind === "enum" ? [finish.options, finish.default] : undefined).toEqual([
      [...PANE_FINISHES],
      "low-iron",
    ]);
    const scheme = row?.props.scheme;
    expect(scheme?.kind === "enum" ? [scheme.options, scheme.default] : undefined).toEqual([
      [...PANE_SCHEMES],
      "desk",
    ]);
    expect(row?.props.url?.kind === "string" ? row.props.url.default : undefined).toBe(SAMPLE_URL);
    // the url in a cell of its own (PT-3 ruling 9): an undo of the props' cell never re-asserts an old address
    // PI-1 (2026-11-24): a run's pane's address beside it, in the same cell
    expect(row?.groups).toEqual({ page: ["url", "runAddress"] });
  });

  it("is a laptop's page in size, resized by core's handles down to the smallest viewport at the finest density", () => {
    expect(row?.size).toEqual(PANE_SIZE);
    expect(row?.minSize).toEqual(PANE_MIN_SIZE);
    const laptop = deviceById("laptop");
    const phone = deviceById("phone");
    if (laptop === undefined || phone === undefined) throw new Error("devices");
    expect(viewportOf(PANE_SIZE, laptop)).toEqual([1280, 800]);
    expect(viewportOf(PANE_MIN_SIZE, phone)).toEqual([320, 240]);
    expect(row?.interaction).toEqual({
      selectable: true,
      movable: true,
      resizable: true,
      snap: "both",
    });
  });

  it("hangs on the pegboard on a SHELF, at its own aspect, its specimen with its desk state — and names no group: it hangs with its pack (MK-S1)", () => {
    const tray = row?.tray;
    expect(tray?.category).toBeUndefined();
    expect(tray?.label).toBe("Browser");
    expect(tray?.hang.accessory).toBe("shelf");
    expect((tray?.hang.w ?? 0) / PANE_SIZE.w).toBeCloseTo((tray?.hang.h ?? 0) / PANE_SIZE.h, 4);
    expect(tray?.local).toBe(true);
  });

  it("asks for a live page's two scopes — the desk's LIVE service opens a page only for an object whose plugin holds both (PT-2)", () => {
    expect([...browserPaneManifest.capabilities].sort()).toEqual([
      "surface.attach",
      "surface.browser",
    ]);
  });

  it("activates as any plugin does, binding no command, surface or behavior — its kind is its export", async () => {
    const session = await activateWithMockHost(browserPaneRenderer, {
      id: browserPaneManifest.id,
      version: browserPaneManifest.version,
    });
    expect([...session.commands.keys()]).toEqual([]);
    expect([...session.surfaces.keys()]).toEqual([]);
    await session.close();
  });

  it("EY-2: names the run a pane was made for in a prop VibeField alone sets, '' for no run, a run id's length at most", () => {
    const agentRun = row?.props.agentRun;
    expect(agentRun).toEqual({ kind: "string", default: "", maxLength: 128 });
    if (row === undefined) throw new Error("row");
    expect(defaultProps(row).agentRun).toBe("");
    expect(validateStateProps(row, "made", { agentRun: "run-1" })).toBeNull();
    expect(validateStateProps(row, "too-long", { agentRun: "r".repeat(129) })).not.toBeNull();
  });

  it("EY-2: a pane saved before the prop reads no run: its props still stand, and the default fills the rest", () => {
    if (row === undefined) throw new Error("row");
    const saved = { url: SAMPLE_URL, device: "laptop", finish: "low-iron", scheme: "desk" };
    expect(validateStateProps(row, "saved-before", saved)).toBeNull();
    const read: Readonly<Record<string, unknown>> = { ...defaultProps(row), ...saved };
    expect(read.agentRun).toBe("");
  });

  it("EY-2: an agent can be handed a page and works it through the pages room's rows: no tools of its own, never placed by one", () => {
    expect(row?.agent).toEqual({
      summary:
        "A web page on the desk. Work it with the browser tools; you can work only the pages you opened with them, not the user's.",
      says: "Your agents can open pages of their own and work them. They never touch yours.",
      concurrency: "many",
      // CF (2026-12-16): Live alone; the desk deals its Picture in its place until a page can be handed to an agent
      faces: [{ type: "ref", label: "Live" }],
      tools: [],
      room: "pages",
    });
    // many runs may hold a page at once: the person's hand, not a lease, keeps it
    expect(row?.agent?.concurrency).not.toBe("one");
  });

  it("CF: its card is printed on low-iron, the tint of its default glass", () => {
    expect(row?.card).toEqual({ stock: "low-iron" });
    expect(PANE_FINISHES[0]).toBe("low-iron");
  });

  // WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop", WO-D1 A and WO-D2 A)
  it("WO-5: lives where it is made, drawing its own covered body elsewhere; its shape travels, its page stays — and the law holds it to declared props", () => {
    expect(row?.lives).toBe("where-made");
    expect(row?.elsewhere).toBe("own");
    expect(row?.travels).toEqual(["device", "deviceScaleFactor", "finish", "scheme"]);
    // what stays on its Mac: every other prop it declares
    expect(
      Object.keys(row?.props ?? {})
        .filter((name) => !(row?.travels ?? []).includes(name))
        .sort(),
    ).toEqual([
      "agentRun",
      "inputMode",
      "muted",
      "navigatorPlatform",
      "profile",
      "runAddress",
      "url",
      "userAgent",
      "userAgentMode",
    ]);
    if (row === undefined) throw new Error("row");
    const good = validatePluginManifest(browserPaneManifest);
    expect(good.ok, good.ok ? "" : good.issues.join(" · ")).toBe(true);
    // the manifests' law: `travels` names only declared props
    const bad = validatePluginManifest({
      ...browserPaneManifest,
      contributes: { objects: [{ ...row, travels: [...(row.travels ?? []), "viewport"] }] },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issues.join(" · ")).toMatch(/travels/);
  });

  // BP-S4 (2026-11-28; DESIGN.md §8 "A pane's browser profile", BP-D10 A, BP-D17 B; WO-D2 A)
  it("BP-S4: a pane's browser profile is a prop it declares by the host's name, and it stays on its Mac — never on the board", () => {
    const profile = row?.props[BROWSER_PROFILE_PROP];
    expect(profile).toEqual({ kind: "string", default: "", maxLength: 34 });
    // the longest id the host mints or reads fits: `p-` and 32
    expect(`p-${"a".repeat(32)}`).toMatch(BROWSER_PROFILE_REF_PATTERN);
    expect(`p-${"a".repeat(32)}`.length).toBe(34);
    // it never travels, so it is kept in this desktop's store (home.ts), and the board's ⌘Z never reaches it
    expect(row?.travels ?? []).not.toContain(BROWSER_PROFILE_PROP);
    expect(Object.hasOwn(PANE_STAYS, BROWSER_PROFILE_PROP)).toBe(true);
    expect(PANE_STAYS[BROWSER_PROFILE_PROP]).toBe("");
    // and in the cell of the props, never the url's (the page's own cell)
    expect(row?.groups?.page ?? []).not.toContain(BROWSER_PROFILE_PROP);
  });

  // BP-S6 (2026-11-27; BP-D19 A, BP-D21 A; DESIGN.md §8 "The Browser's rows", §9's words): the Browser's settings are
  // its own, on its page in Plugins…: no value it keeps, and two rows that keep none, which the host serves for the power
  // it asks for — this Mac's browser profiles, and Clear all browsing data
  it("BP-S6: declares this Mac's browser profiles and Clear all browsing data on its page, served by the host for surface.browser", () => {
    const settings = browserPaneManifest.contributes?.settings;
    expect(settings?.properties).toEqual({});
    const [profiles, clearAll] = settings?.rows ?? [];
    expect([profiles?.kind, profiles?.id, profiles?.servedBy]).toEqual([
      "list",
      "profiles",
      { power: "surface.browser", source: "profiles" },
    ]);
    expect([profiles?.title, profiles?.description]).toEqual([
      "Browser profiles",
      "Each keeps its own sign-ins and site data, on this Mac.",
    ]);
    if (profiles?.kind !== "list") throw new Error("the profiles' row is a list");
    expect(
      (profiles.itemActs ?? []).map((act) => [
        act.id,
        act.act,
        act.ask.confirm,
        act.destroys,
        act.removes ?? false,
      ]),
    ).toEqual([
      ["clear", "Clear data…", "Clear data", true, false],
      ["delete", "Delete…", "Delete", true, true],
    ]);
    expect(profiles.itemActs?.[0]?.ask.line).toBe(
      "This signs {name} out of every site and deletes what its sites stored on this Mac. Its open pages reload.",
    );
    expect(profiles.itemActs?.[1]?.ask.line).toBe(
      "This deletes {name} and what its sites stored on this Mac. Its panes stay on your desk and ask for another profile.",
    );
    expect(profiles.add).toEqual({ act: "New browser profile…", confirm: "Create" });
    if (clearAll?.kind !== "act") throw new Error("Clear all is an act");
    expect([
      clearAll.id,
      clearAll.title,
      clearAll.description,
      clearAll.act,
      clearAll.ask,
      clearAll.destroys,
      clearAll.servedBy,
    ]).toEqual([
      "clear-all",
      "Clear all browsing data",
      "Signs every profile out of every site, open or not.",
      "Clear all data…",
      {
        line: "This signs every browser profile out of every site and deletes what their sites stored on this Mac, open or not. Open pages reload.",
        confirm: "Clear all data",
      },
      true,
      { power: "surface.browser", source: "clear-all" },
    ]);
    // it reads no value from code, so it asks for no storage power to hold one
    expect(browserPaneManifest.capabilities).not.toContain("storage.self");
  });

  it("PK-3: its sticker is the start page in small — the glass, the dark page, the kit's white globe — and sound art", () => {
    const sticker = browserPaneManifest.contributes?.objects?.[0]?.sticker;
    expect(sticker?.art).toBe("./assets/sticker.svg");
    const art = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "sticker.svg"),
      "utf8",
    );
    expect(stickerArtProblems(art)).toEqual([]);
    expect(stickerViewBox(art)).toEqual({ x: 0, y: 0, width: 44, height: 32 });
    // the kit's globe, stroked white with round ends, over a dark page
    expect(art).toContain('<circle cx="12" cy="12" r="8.5"/>');
    expect(art).toContain('d="M3.5 12h17M12 3.5a13 13 0 0 1 0 17M12 3.5a13 13 0 0 0 0 17"');
    expect(art).toMatch(/stroke="#ffffff"[^>]*stroke-linecap="round"/);
    expect(art).toContain('fill="#212225"');
  });

  it("keeps the committed manifest byte-identical to its validated canonical emission", () => {
    const result = validatePluginManifest(browserPaneManifest);
    if (!result.ok) throw new Error(result.issues.join(" · "));
    const artifact = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "vibefield.plugin.json"),
      "utf8",
    );
    expect(artifact).toBe(canonicalJson(result.manifest));
  });
});
