// @vitest-environment happy-dom
/**
 * Item 403 — the press in the catalog (DESIGN.md §5 "the press"; docs/UI_SYSTEM.md, the fixture adapter): the shipping
 * hook says the page's own theme as the hand's light, handed to it as a host hands the product its own, and puts the one
 * back on the root for it, at the window's pixel density and at a held card's 2.4×; and where the press prints nothing
 * (WebGL2 refused), a back is its flat field. A front is its card's to ask for (card-press-prints.test). The press itself
 * is card-press.test's; here it answers as a stand-in.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardsPress } from "../src/design-system/CardsPreview";
import type { PrintSpec } from "../src/frame/cards/press/press";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const print = vi.hoisted(() => vi.fn<(spec: PrintSpec) => Promise<string | null>>());
vi.mock("../src/frame/cards/press/press", async (load) => ({
  ...(await load<typeof import("../src/frame/cards/press/press")>()),
  createPress: () => ({ print }),
}));

/** The two prints the hook puts on the root. */
const PROPS = ["--vf-card-print-back", "--vf-card-print-back-held"] as const;

const mounted: Root[] = [];

beforeEach(() => {
  print.mockImplementation(
    async ({ of, density, night }) =>
      `blob:${of === "back" ? of : of.name}@${density}:${night ? "night" : "day"}`,
  );
});

afterEach(() => {
  for (const root of mounted.splice(0)) act(() => root.unmount());
  print.mockReset();
});

function mount(dark: boolean): Root {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<CardsPress dark={dark} />));
  mounted.push(root);
  return root;
}

const back = (density: number, night: boolean): PrintSpec => ({ of: "back", density, night });
const html = document.documentElement;
const density = window.devicePixelRatio || 1;

describe("the catalog's cards stand in the page's light, over the press's one back (item 403)", () => {
  // the rows share the hand's prints, as the page does: each asks a light no row before it left a print of
  it("keeps the flat back where the press prints nothing — WebGL2 refused", async () => {
    print.mockResolvedValue(null);
    mount(true);
    await vi.waitFor(() => expect(print).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(html.dataset.vfCardPrint).toBeUndefined();
    for (const name of PROPS) expect(html.style.getPropertyValue(name)).toBe("");
  });

  it("says the page's theme and the window's density, and prints the back for them, at rest and at a held card's 2.4×", async () => {
    mount(true);
    expect(html.dataset.vfCardLight).toBe("night");
    expect(html.dataset.vfCardDensity).toBe(String(density));
    await vi.waitFor(() => expect(html.dataset.vfCardPrint).toBe("ready"));
    expect(print.mock.calls.map(([asked]) => asked)).toEqual([
      back(density, true),
      back(density * 2.4, true),
    ]);
    expect(PROPS.map((name) => html.style.getPropertyValue(name))).toEqual([
      `url("blob:back@${density}:night")`,
      `url("blob:back@${density * 2.4}:night")`,
    ]);
  });

  it("prints again when the page's theme turns, the page's, never the app's; and the old back stands until then", async () => {
    const root = mount(true);
    await vi.waitFor(() => expect(html.dataset.vfCardPrint).toBe("ready"));
    let printed = (): void => undefined;
    print.mockImplementation(
      ({ density: at }) =>
        new Promise((done) => {
          const before = printed;
          printed = () => {
            before();
            done(`blob:back@${at}:day`);
          };
        }),
    );
    act(() => root.render(<CardsPress dark={false} />));
    expect(html.dataset.vfCardLight).toBe("day");
    expect(html.style.getPropertyValue(PROPS[0])).toMatch(/:night"\)$/u);
    await act(async () => printed());
    expect(html.style.getPropertyValue(PROPS[0])).toMatch(/:day"\)$/u);
    expect(html.dataset.vfCardPrint).toBe("ready");
  });

  it("takes its prints off the root as it goes", async () => {
    const root = mount(false);
    await vi.waitFor(() => expect(html.dataset.vfCardPrint).toBe("ready"));
    act(() => root.render(null));
    expect(html.dataset.vfCardPrint).toBeUndefined();
    for (const name of PROPS) expect(html.style.getPropertyValue(name)).toBe("");
  });
});
