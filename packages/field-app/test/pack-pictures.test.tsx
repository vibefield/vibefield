// @vitest-environment happy-dom
// THE PACKS' PICTURES, IN THE WINDOW (PK-8; MK-S2, 2026-12-16; src/frame/plugins/pack-pictures.ts): the reader asks the
// popup's port when the popup opens, and again when the registry's generation moves while it stands — never while it is
// closed; an answer that lands after the popup closed, or after a newer read began, is dropped; a read that fails keeps
// the last answer; a port that reads no pictures answers none. The port parses `plugins.pictures` as it parses every
// answer. The theme picks the day's file or the night's. The catalog's fixture names the files the Essential pack carries.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ESSENTIAL_PACK, type PluginPicturesResult } from "@vibefield/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PACK_PICTURES_FIXTURE } from "../src/design-system/pack-pictures-fixtures";
import {
  type PackPictures,
  packPicturesOf,
  packPictureUrl,
  usePackPictures,
} from "../src/frame/plugins/pack-pictures";
import { type PluginsPort, pluginsPortOver } from "../src/frame/plugins/plugins-port";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const url = (n: number) => `vibefield-plugin://${n.toString(16).padStart(32, "0")}`;
const answer = (generation: number, ids: readonly string[]): PluginPicturesResult => ({
  generation,
  pictures: ids.map((pluginId, i) => ({
    pluginId,
    mat: { day: url(generation * 100 + i * 2), night: url(generation * 100 + i * 2 + 1) },
  })),
});

/** A port whose reads the test answers by hand, in any order. */
function heldPort() {
  const reads: { resolve(r: PluginPicturesResult): void; reject(e: unknown): void }[] = [];
  const pictures = vi.fn(
    () =>
      new Promise<PluginPicturesResult>((resolve, reject) => {
        reads.push({ resolve, reject });
      }),
  );
  return { port: { pictures } satisfies Pick<PluginsPort, "pictures">, pictures, reads };
}

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

/** Mount the reader; answers what it holds after each render. */
function mount(port: Pick<PluginsPort, "pictures">, open: boolean, generation: number | null) {
  let seen: PackPictures = new Map();
  function Probe(props: { open: boolean; generation: number | null }) {
    seen = usePackPictures(port, props.open, props.generation);
    return null;
  }
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const render = (o: boolean, g: number | null) =>
    act(() => root?.render(<Probe open={o} generation={g} />));
  render(open, generation);
  return { render, held: () => seen };
}

describe("usePackPictures", () => {
  it("reads when the popup opens, and never while it is closed", async () => {
    const { port, pictures, reads } = heldPort();
    const probe = mount(port, false, 3);
    expect(pictures).not.toHaveBeenCalled();
    probe.render(true, 3);
    expect(pictures).toHaveBeenCalledTimes(1);
    await act(async () => reads[0]?.resolve(answer(3, [ESSENTIAL_PACK, "vibefield.browser-pane"])));
    expect([...probe.held().keys()]).toEqual([ESSENTIAL_PACK, "vibefield.browser-pane"]);
  });

  it("reads again as the registry's generation moves while it stands, the newest read winning", async () => {
    const { port, pictures, reads } = heldPort();
    const probe = mount(port, true, 3);
    probe.render(true, 4);
    expect(pictures).toHaveBeenCalledTimes(2);
    // the newer read lands first; the older one, landing after, is dropped
    await act(async () => reads[1]?.resolve(answer(4, ["vibefield.simulator"])));
    await act(async () => reads[0]?.resolve(answer(3, [ESSENTIAL_PACK])));
    expect([...probe.held().keys()]).toEqual(["vibefield.simulator"]);
    // the same generation asks nothing more
    probe.render(true, 4);
    expect(pictures).toHaveBeenCalledTimes(2);
  });

  it("drops an answer that lands after the popup closed, and reads afresh at the next opening", async () => {
    const { port, pictures, reads } = heldPort();
    const probe = mount(port, true, 1);
    probe.render(false, 1);
    await act(async () => reads[0]?.resolve(answer(1, [ESSENTIAL_PACK])));
    expect(probe.held().size).toBe(0);
    probe.render(true, 1);
    expect(pictures).toHaveBeenCalledTimes(2);
  });

  it("keeps the last answer when a read fails", async () => {
    const { port, reads } = heldPort();
    const probe = mount(port, true, 1);
    await act(async () => reads[0]?.resolve(answer(1, [ESSENTIAL_PACK])));
    probe.render(true, 2);
    await act(async () => reads[1]?.reject(new Error("fieldd is away")));
    expect([...probe.held().keys()]).toEqual([ESSENTIAL_PACK]);
  });

  it("answers none through a port that reads no pictures", () => {
    const probe = mount({}, true, 1);
    expect(probe.held().size).toBe(0);
  });
});

describe("a pack's picture by theme", () => {
  it("is the day's file in the light and the night's in the dark, and none for a pack without one", () => {
    const pictures = packPicturesOf({
      generation: 1,
      pictures: [
        {
          pluginId: "p",
          mat: { day: url(1), night: url(2) },
          page: { day: url(3), night: url(4) },
        },
      ],
    });
    expect(packPictureUrl(pictures, "p", "mat", "light")).toBe(url(1));
    expect(packPictureUrl(pictures, "p", "mat", "dark")).toBe(url(2));
    expect(packPictureUrl(pictures, "p", "page", "dark")).toBe(url(4));
    expect(packPictureUrl(pictures, "q", "mat", "light")).toBeUndefined();
    const matOnly = packPicturesOf(answer(1, ["e"]));
    expect(packPictureUrl(matOnly, "e", "page", "light")).toBeUndefined();
  });
});

describe("the port's read", () => {
  it("asks fieldd for `plugins.pictures` and parses what it answers", async () => {
    const request = vi.fn(async () => answer(7, [ESSENTIAL_PACK]));
    const port = pluginsPortOver({ request });
    expect(await port.pictures?.()).toEqual(answer(7, [ESSENTIAL_PACK]));
    expect(request).toHaveBeenCalledWith("plugins.pictures", {});
    const refused = pluginsPortOver({ request: async () => ({ generation: 1, pictures: [{}] }) });
    await expect(refused.pictures?.()).rejects.toThrow();
  });
});

describe("the catalog's fixture", () => {
  it("names the files the Essential pack carries, each one there", () => {
    const [essential] = PACK_PICTURES_FIXTURE.pictures;
    expect(essential?.pluginId).toBe(ESSENTIAL_PACK);
    for (const theme of ["day", "night"] as const) {
      const href = essential?.mat[theme] ?? "";
      expect(href).toMatch(new RegExp(`/plugins/essential/assets/picture/mat-${theme}\\.webp$`));
      // a file: URL in Node, the file's own path under Vite's dev server (`/@fs/…`)
      const url = new URL(href);
      const path =
        url.protocol === "file:"
          ? fileURLToPath(url)
          : decodeURIComponent(url.pathname).replace(/^\/@fs/, "");
      expect(existsSync(path), href).toBe(true);
    }
  });
});
