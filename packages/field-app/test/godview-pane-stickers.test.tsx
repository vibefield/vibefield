// @vitest-environment happy-dom
/**
 * OB-D16 (2026-11-25; DESIGN.md §8 "At work, in the pane") — THE OBJECTS A PANE'S AGENT HOLDS, AS THEIR STICKERS:
 *
 *   1. the model: a pane's run matched to the at-work feed's rows, its waits from `waiters`, first held first, past
 *      three the first two and a count, the words, its own angle
 *   2. the art: the window keeps none of its own (MK-S1, 2026-12-16): every kind's arrives through `plugins.stickers`,
 *      the Essential pack's as any plugin's (its contracts fixture, parsed here too), each object an agent can hold with
 *      its own, sound; the slots painted from the object's props on a parsed copy, drawn only as an image; a sticker
 *      named from where its row keeps an agent's title
 *   3. the view: one button a sticker, its state on it, its words on pointing and on focus, the count, a click that
 *      goes to the desk
 *   4. the door to the desk: Canvas asked for, then the object centred and selected; nothing for a board not mounted
 *   5. its stylesheet: the two loops argued into Godview (GT-D15.1), held still under reduced motion and with Godview's
 *      animations off
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineQuery, Not, Position, PrefabId, Size, Specimen } from "@vibecook/ice";
import { MINIMAT_TYPE } from "@vibecook/ice/desk/objects";
import {
  ENGINE_OBJECTS,
  ESSENTIAL_OBJECTS,
  ESSENTIAL_PACK,
  type ObjectPresence,
  PluginStickersResult,
  stickerArtProblems,
} from "@vibefield/contracts";
import * as essential from "@vibefield/plugin-essential";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPresence, publishPresence } from "../src/field/desk/agent/presence-store";
import type { MountedDesk } from "../src/field/desk/desk-door";
import { lookAtObject, showOnDesk } from "../src/field/desk/look-at-object";
import { buildRegistry, createFieldEngine } from "../src/field-engine";
import { stickerFace } from "../src/godview/pane-stickers/PaneToolStickers";
import {
  type PaneStickerFace,
  PaneToolStickersView,
} from "../src/godview/pane-stickers/PaneToolStickersView";
import {
  paneStickerItems,
  shownStickers,
  stateWords,
  stickerAngle,
} from "../src/godview/pane-stickers/pane-stickers-model";
import {
  connectStickerArt,
  resetStickerArtForTests,
  type StickerArt,
  stickerArtOf,
  stickerArtUrl,
  stickerFills,
} from "../src/godview/pane-stickers/sticker-art";
import { objectBindingsFrom } from "../src/plugin-host/build-widget";

const here = dirname(fileURLToPath(import.meta.url));

const OBJECTS = defineQuery([Position, Size, PrefabId, Not(Specimen)]);

/** What fieldd serves of the Essential pack (`plugins.stickers`): each row's declared sticker, its art read from the pack. */
const essentialStickers = () =>
  (essential.essentialManifest.contributes?.objects ?? []).flatMap((row) =>
    row.sticker === undefined
      ? []
      : [
          {
            plugin: ESSENTIAL_PACK,
            kind: row.type,
            svg: readFileSync(join(here, "../../../plugins/essential", row.sticker.art), "utf8"),
            radius: row.sticker.radius,
          },
        ],
  );
const RUN = "run-claude";

const row = (
  ref: string,
  agents: Array<{
    run: string;
    state: ObjectPresence["agents"][number]["state"];
    since?: number;
    label?: string;
  }>,
  extra: Partial<ObjectPresence> = {},
): ObjectPresence =>
  ({
    ref,
    docId: "doc-1",
    key: `key-${ref}`,
    agents: agents.map((agent) => ({
      run: agent.run,
      handle: agent.run === RUN ? "Claude Code" : "Codex",
      agent: agent.run === RUN ? "claude" : "codex",
      state: agent.state,
      since: agent.since ?? 0,
      ...(agent.label !== undefined ? { lastChange: { label: agent.label } } : {}),
    })),
    ...extra,
  }) as ObjectPresence;

describe("what a pane's stickers say", () => {
  it("matches the pane's run to the feed's rows, its waits from the waiters, first held first", () => {
    const objects = [
      row("vf:obj/note0001", [{ run: RUN, state: "reading", since: 20 }]),
      row("vf:obj/page0001", [
        { run: RUN, state: "needs-you", since: 10 },
        { run: "run-codex", state: "open" },
      ]),
      row("vf:obj/phone001", [{ run: "run-codex", state: "acting" }], {
        holder: "run-codex",
        waiters: [RUN],
      }),
      row("vf:obj/other001", [{ run: "run-codex", state: "open" }]),
    ];
    const items = paneStickerItems(objects, RUN);
    expect(items.map((item) => [item.ref, item.state])).toEqual([
      ["vf:obj/page0001", "needs"],
      ["vf:obj/note0001", "reading"],
      ["vf:obj/phone001", "waiting"],
    ]);
    expect(items[2]?.holder).toBe("run-codex");
    expect(paneStickerItems(objects, undefined)).toEqual([]);
  });

  it("shows three, and past three the first two and a count", () => {
    const items = paneStickerItems(
      ["a", "b", "c", "d"].map((x, i) =>
        row(`vf:obj/${x}0000001`, [{ run: RUN, state: "open", since: i }]),
      ),
      RUN,
    );
    expect(shownStickers(items.slice(0, 3))).toMatchObject({ more: 0 });
    const { shown, more } = shownStickers(items);
    expect(shown).toHaveLength(2);
    expect(more).toBe(2);
  });

  it("says the state in the mat's words, and keeps its own angle within six degrees", () => {
    expect(stateWords("acting")).toBe("changing it");
    expect(stateWords("needs")).toBe("needs you");
    expect(stateWords("waiting", "Codex")).toBe("waiting: Codex has it");
    expect(stateWords("waiting")).toBe("waiting for it");
    for (const ref of ["vf:obj/a", "vf:obj/b", "vf:obj/c"]) {
      const angle = stickerAngle(ref, RUN);
      expect(Math.abs(angle)).toBeLessThanOrEqual(6);
      expect(stickerAngle(ref, RUN)).toBe(angle);
    }
  });

  it("is fed by the desk's applier into the window's store", () => {
    const objects = [row("vf:obj/note0001", [{ run: RUN, state: "open" }])];
    publishPresence(objects);
    expect(getPresence()).toBe(objects);
    publishPresence([]);
    expect(getPresence()).toEqual([]);
  });
});

describe("the art", () => {
  afterEach(() => resetStickerArtForTests());

  it("keeps no art of its own (MK-S1): before the door answers, the engine's objects have none either", () => {
    for (const type of ENGINE_OBJECTS) expect(stickerArtOf(type), type).toBeUndefined();
  });

  it("takes the Essential pack's art through plugins.stickers as any plugin's: each object an agent can hold, its own and sound", async () => {
    const stickers = essentialStickers();
    expect(stickers.map((sticker) => sticker.kind).sort()).toEqual([...ESSENTIAL_OBJECTS].sort());
    for (const sticker of stickers)
      expect(stickerArtProblems(sticker.svg), sticker.kind).toEqual([]);
    connectStickerArt({ request: async () => ({ stickers }) });
    await vi.waitFor(() => expect(stickerArtOf(MINIMAT_TYPE)).toBeDefined());
    for (const sticker of stickers)
      expect(stickerArtOf(sticker.kind)?.width, sticker.kind).toBeGreaterThan(0);
  });

  it("takes a plugin's art through plugins.stickers", async () => {
    const fixture = JSON.parse(
      readFileSync(join(here, "../../contracts/fixtures/plugins-stickers.valid.json"), "utf8"),
    );
    expect(PluginStickersResult.safeParse(fixture).success).toBe(true);
    const request = vi.fn(async () => fixture);
    connectStickerArt({ request });
    await vi.waitFor(() => expect(stickerArtOf("vibefield.simulator.phone")).toBeDefined());
    expect(request).toHaveBeenCalledWith("plugins.stickers", {});
    expect(stickerArtOf("vibefield.browser-pane.pane")).toMatchObject({
      width: 44,
      height: 32,
      radius: 6,
      name: "url",
    });
  });

  it("paints each slot from the object's prop, else its fallback, on the art's root, drawn as an image", async () => {
    const fixture = JSON.parse(
      readFileSync(join(here, "../../contracts/fixtures/plugins-stickers.valid.json"), "utf8"),
    );
    connectStickerArt({ request: async () => fixture });
    await vi.waitFor(() => expect(stickerArtOf("vibefield.simulator.phone")).toBeDefined());
    const phone = stickerArtOf("vibefield.simulator.phone");
    if (phone === undefined) throw new Error("no phone art");
    expect(stickerFills(phone, { finish: "deep-blue" })).toEqual([["--finish", "#2b3c5c"]]);
    expect(stickerFills(phone, { finish: "unknown" })).toEqual([["--finish", "#e0692a"]]);
    const url = stickerArtUrl(phone, { finish: "deep-blue" });
    expect(url.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    const svg = decodeURIComponent(url.slice(url.indexOf(",") + 1));
    expect(svg).toMatch(/<svg[^>]*style="--finish:#2b3c5c"/);
    expect(stickerArtUrl(phone, { finish: "deep-blue" })).toBe(url);
  });
});

describe("a sticker's face", () => {
  it("names a mini mat from where its pack's row keeps an agent's title (MK-S1), its sticker naming no prop", () => {
    const rows = essential.essentialManifest.contributes?.objects ?? [];
    const ce = createFieldEngine(
      buildRegistry({
        generation: -1,
        staged: [],
        bundled: [
          {
            manifest: essential.essentialManifest,
            mod: essential.essentialRenderer,
            objectBindings: objectBindingsFrom(essential, rows),
          },
        ],
      }),
    );
    ce.docs.create();
    ce.ops.spawnWidget(MINIMAT_TYPE, {
      x: 0,
      y: 0,
      w: 640,
      h: 480,
      props: { name: "Inbox" },
      undoable: false,
    });
    ce.world.sync();
    const store = ce.docs.current()?.store;
    let key: string | undefined;
    ce.world.query(OBJECTS).each((batch) => {
      for (const at of batch) {
        const e = batch.entity(at);
        if (ce.world.get(e, PrefabId)?.id === MINIMAT_TYPE)
          key ??= store?.keyOf(e) as string | undefined;
      }
    });
    if (key === undefined) throw new Error("no mat was laid");
    const desk = { engine: ce, docId: "doc-1" } as MountedDesk;
    const art: StickerArt = { kind: MINIMAT_TYPE, svg: "", radius: 2, width: 40, height: 30 };
    const face = stickerFace(
      { ref: `vf:obj/${key}`, docId: "doc-1", key, state: "open", since: 0 },
      RUN,
      desk,
      new Map([[MINIMAT_TYPE, art]]),
      [],
    );
    expect(face.name).toBe("Inbox");
    ce.dispose();
  });
});

describe("the view", () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = null;
    host = null;
  });

  const face = (
    ref: string,
    state: PaneStickerFace["item"]["state"],
    extra: Partial<PaneStickerFace> = {},
  ): PaneStickerFace => ({
    item: { ref, docId: "doc-1", key: `key-${ref}`, state, since: 0 },
    url: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
    w: 1,
    h: 0.73,
    r: 0.14,
    angle: -3.2,
    kind: "Browser",
    name: "localhost:5173",
    words: stateWords(state),
    ...extra,
  });

  const mount = (faces: PaneStickerFace[], more = 0, onShow = vi.fn()) => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(<PaneToolStickersView faces={faces} more={more} onShow={onShow} />));
    return onShow;
  };

  it("draws one button a sticker, its state on it, named for a screen reader", () => {
    mount([
      face("vf:obj/page0001", "acting"),
      face("vf:obj/note0001", "waiting", { kind: "Note", name: undefined }),
    ]);
    const buttons = [...(host?.querySelectorAll("button.vf-pane-sticker") ?? [])];
    expect(buttons.map((button) => button.getAttribute("data-state"))).toEqual([
      "acting",
      "waiting",
    ]);
    expect(buttons[0]?.getAttribute("aria-label")).toBe(
      "Browser “localhost:5173”, changing it. Show it on the desk",
    );
    expect(buttons[1]?.getAttribute("aria-label")).toBe(
      "Note, waiting for it. Show it on the desk",
    );
    expect(host?.querySelector("img.vf-pane-sticker__art")?.getAttribute("alt")).toBe("");
  });

  it("says its words when pointed at or focused, and goes to the desk on a click", () => {
    const onShow = mount([face("vf:obj/page0001", "acting")]);
    const button = host?.querySelector<HTMLButtonElement>("button.vf-pane-sticker");
    expect(host?.querySelector(".vf-pane-sticker-chip")).toBeNull();
    act(() => button?.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    act(() => button?.focus());
    expect(host?.querySelector(".vf-pane-sticker-chip")?.textContent).toBe(
      "Browser·localhost:5173·changing it↗",
    );
    act(() => button?.click());
    expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ ref: "vf:obj/page0001" }));
  });

  it("counts what stands behind the first two", () => {
    mount([face("vf:obj/a0000001", "open"), face("vf:obj/b0000001", "open")], 3);
    expect(host?.querySelector(".vf-pane-sticker--more")?.textContent).toBe("+3");
  });

  it("wears its paper alone when no art was served", () => {
    mount([face("vf:obj/a0000001", "open", { url: undefined })]);
    expect(host?.querySelector(".vf-pane-sticker__paper")?.hasAttribute("data-blank")).toBe(true);
    expect(host?.querySelector("img")).toBeNull();
  });
});

describe("the door to the desk", () => {
  const deskWith = (
    docId = "doc-1",
  ): {
    desk: MountedDesk;
    lookAt: ReturnType<typeof vi.fn>;
  } => {
    const entity = 7;
    // ICE's `ops.lookAt` answers false, with nothing changed, for what is not an object of the scene
    const lookAt = vi.fn((e: number) => e === entity);
    const engine = {
      docs: {
        current: () => ({
          store: { resolve: (key: string) => (key === "key-a" ? entity : undefined) },
        }),
      },
      ops: { lookAt },
    };
    return { desk: { engine, docId } as unknown as MountedDesk, lookAt };
  };

  it("asks for Canvas, then looks at the object: one `ops.lookAt`, at its defaults", async () => {
    const { desk, lookAt } = deskWith();
    let view = "godview";
    const requestView = vi.fn(async () => {
      view = "canvas";
    });
    const ok = await showOnDesk(
      { docId: "doc-1", key: "key-a" },
      { requestView, activeView: () => view as never, desk: () => desk, settle: async () => {} },
    );
    expect(ok).toBe(true);
    expect(requestView).toHaveBeenCalledWith("canvas");
    // the flight, the zoom and the selection are the op's own (ICE's `core/test/look-at.test.ts` holds them)
    expect(lookAt.mock.calls).toEqual([[7]]);
  });

  it("does nothing for a board this window has not mounted, or an object that is gone", async () => {
    const { desk, lookAt } = deskWith("doc-2");
    const deps = { activeView: () => "canvas" as never, desk: () => desk, settle: async () => {} };
    expect(await showOnDesk({ docId: "doc-1", key: "key-a" }, deps)).toBe(false);
    const mounted = deskWith();
    expect(
      await showOnDesk({ docId: "doc-1", key: "key-gone" }, { ...deps, desk: () => mounted.desk }),
    ).toBe(false);
    expect(mounted.lookAt).not.toHaveBeenCalled();
    expect(lookAtObject(mounted.desk, 99 as never)).toBe(false);
    expect(lookAt).not.toHaveBeenCalled();
  });
});

describe("its stylesheet", () => {
  const css = readFileSync(join(here, "../src/godview/pane-stickers/pane-stickers.css"), "utf8");
  const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]);

  it("animates two loops alone, each argued into Godview by name", () => {
    expect(keyframes).toEqual(["vf-pane-sticker-sheen", "vf-pane-sticker-ring"]);
  });

  it("holds them still under reduced motion and with Godview's animations off", () => {
    const still = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(still).toMatch(
      /\.vf-pane-sticker\[data-state\] \.vf-pane-sticker__sheen,\s*\.vf-pane-sticker\[data-state\] \.vf-pane-sticker__ring \{\s*animation: none;/,
    );
    expect(css).not.toContain("!important");
    expect(css).toContain('.vf-godview[data-godview-animations="off"] .vf-pane-sticker__sheen,');
    expect(css).toContain('.vf-godview[data-godview-animations="off"] .vf-pane-sticker__ring {');
  });

  it("says no state in a colour: the pane's own colour is the ring's alone", () => {
    expect(css).not.toMatch(/--vf-(orange|red|green|ink-attention)/);
    expect(css).toContain("var(--ghostty-pane-color");
  });
});
