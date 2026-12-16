// @vitest-environment happy-dom
/**
 * The hand's prints (CF, 2026-12-16; DESIGN.md §5 "The stock is printed, once — the press"): one a stock, light, density
 * and size, however many cards wear it, made the first time one asks, kept while one wears it and let go when none does;
 * and what a card wears while its own is being made. The press itself is card-press.test's; here it answers when told.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardStock } from "../src/frame/cards/card-maker";
import { useCardPrint } from "../src/frame/cards/press/card-print";
import type { Press, PrintSpec } from "../src/frame/cards/press/press";
import { markCardLight, markCardPrint } from "../src/frame/cards/press/print-light";
import { createPrints, type Prints, usePrint } from "../src/frame/cards/press/prints";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// the hand's own press, which `useCardPrint` asks
const print = vi.hoisted(() => vi.fn(async (_spec: PrintSpec): Promise<string | null> => null));
vi.mock("../src/frame/cards/press/press", async (load) => ({
  ...(await load<typeof import("../src/frame/cards/press/press")>()),
  createPress: () => ({ print }),
}));

/** A press that prints when it is let: `run` answers everything asked so far. */
function standIn() {
  const asked: Array<{ spec: PrintSpec; done: (url: string | null) => void }> = [];
  const said: string[] = [];
  const name = ({ of, density, night }: PrintSpec): string =>
    `${of === "back" ? of : of.name}@${density}:${night ? "night" : "day"}`;
  const press: Press = {
    print: (spec) => {
      said.push(name(spec));
      return new Promise((done) => asked.push({ spec, done }));
    },
  };
  const run = async (refuse = false): Promise<void> => {
    await act(async () => {
      for (const { spec, done } of asked.splice(0)) done(refuse ? null : `blob:${name(spec)}`);
    });
  };
  return { press, said, run };
}

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

/** A card that wears a print and says which. */
function mount() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  return { host, draw: (node: React.ReactNode) => act(() => root.render(node)) };
}

const spec = (stock: CardStock["name"], night = false, density = 2): PrintSpec => ({
  of: { name: stock } as CardStock,
  density,
  night,
});

function Wearer({
  prints,
  asks,
  meanwhile = null,
}: {
  readonly prints: Prints;
  readonly asks: PrintSpec | null;
  readonly meanwhile?: PrintSpec | null;
}) {
  return <p>{usePrint(asks, meanwhile, prints) ?? "flat"}</p>;
}

describe("one print, however many wear it", () => {
  it("is asked of the press once, and worn by all", async () => {
    const { press, said, run } = standIn();
    const prints = createPrints(press, vi.fn());
    const { host, draw } = mount();
    draw(["a", "b", "c"].map((id) => <Wearer key={id} prints={prints} asks={spec("note")} />));
    expect(host.textContent).toBe("flatflatflat");
    await run();
    expect(said).toEqual(["note@2:day"]);
    expect(host.textContent).toBe("blob:note@2:day".repeat(3));
  });

  it("stands until its last wearer goes; then the last four let go are kept and the rest are revoked", async () => {
    const { press, said, run } = standIn();
    const revoke = vi.fn();
    const prints = createPrints(press, revoke);
    const { draw } = mount();
    const stocks = ["note", "house", "kraft", "mat", "sage", "clay"] as const;
    const hand = (from: number) =>
      stocks.slice(from).map((name) => <Wearer key={name} prints={prints} asks={spec(name)} />);
    draw(hand(0));
    await run();
    // one at a time, in the hand's order
    for (let gone = 1; gone <= stocks.length; gone += 1) await act(async () => draw(hand(gone)));
    expect(revoke.mock.calls.flat()).toEqual(["blob:note@2:day", "blob:house@2:day"]);
    // one kept is worn again with no print made; one revoked is printed again
    draw([<Wearer key="clay" prints={prints} asks={spec("clay")} />]);
    expect(said).toHaveLength(stocks.length);
    draw([<Wearer key="note" prints={prints} asks={spec("note")} />]);
    expect(said).toHaveLength(stocks.length + 1);
  });

  it("is not revoked as one card lets it go and another takes it up in the same stroke", async () => {
    const { press, said, run } = standIn();
    const revoke = vi.fn();
    const prints = createPrints(press, revoke);
    const { host, draw } = mount();
    const hand = (key: string) =>
      (["note", "house", "kraft", "mat", "sage", "clay"] as const).map((name) => (
        <Wearer key={`${key}-${name}`} prints={prints} asks={spec(name)} />
      ));
    draw(hand("one"));
    await run();
    await act(async () => draw(hand("two")));
    expect(revoke).not.toHaveBeenCalled();
    expect(said).toHaveLength(6);
    expect(host.textContent).not.toContain("flat");
  });

  it("refused is the flat stock, and the next card that asks asks the press again", async () => {
    const { press, said, run } = standIn();
    const revoke = vi.fn();
    const prints = createPrints(press, revoke);
    const { host, draw } = mount();
    draw(<Wearer key="first" prints={prints} asks={spec("note")} />);
    await run(true);
    expect(host.textContent).toBe("flat");
    draw(<Wearer key="second" prints={prints} asks={spec("note")} />);
    await run();
    expect(said).toEqual(["note@2:day", "note@2:day"]);
    expect(host.textContent).toBe("blob:note@2:day");
    expect(revoke).not.toHaveBeenCalled();
  });
});

describe("what a card wears until its own print is there", () => {
  it("a theme turned: the print it wore, never the flat stock between the two", async () => {
    const { press, run } = standIn();
    const prints = createPrints(press, vi.fn());
    const { host, draw } = mount();
    draw(<Wearer prints={prints} asks={spec("note")} />);
    await run();
    draw(<Wearer prints={prints} asks={spec("note", true)} />);
    expect(host.textContent).toBe("blob:note@2:day");
    await run();
    expect(host.textContent).toBe("blob:note@2:night");
  });

  it("another stock: its own flat paper, never the last stock's print", async () => {
    const { press, run } = standIn();
    const prints = createPrints(press, vi.fn());
    const { host, draw } = mount();
    draw(<Wearer prints={prints} asks={spec("house")} />);
    await run();
    draw(<Wearer prints={prints} asks={spec("photo")} />);
    expect(host.textContent).toBe("flat");
    await run();
    expect(host.textContent).toBe("blob:photo@2:day");
  });

  it("picked up: the print it wore in the hand, and its held print once there is one", async () => {
    const { press, run } = standIn();
    const prints = createPrints(press, vi.fn());
    const { host, draw } = mount();
    draw(<Wearer key="hand" prints={prints} asks={spec("note")} />);
    await run();
    const held = spec("note", false, 4.8);
    draw(<Wearer key="held" prints={prints} asks={held} meanwhile={spec("note")} />);
    expect(host.textContent).toBe("blob:note@2:day");
    await run();
    expect(host.textContent).toBe("blob:note@4.8:day");
  });
});

describe("useCardPrint asks for the light and the density the hand says it stands in", () => {
  const html = document.documentElement;

  beforeEach(() => {
    for (const name of html.getAttributeNames()) html.removeAttribute(name);
    print.mockClear();
  });

  it("nothing while no hand has said it, then its stock at that density, and held at 2.4 times it", async () => {
    const Card = ({ held }: { readonly held: boolean }) => (
      <p>{useCardPrint({ stock: { name: "kraft" }, held })}</p>
    );
    const { draw } = mount();
    draw(<Card held={false} />);
    expect(print).not.toHaveBeenCalled();
    await act(async () => markCardLight(html, true, 2));
    expect(print.mock.calls).toEqual([[{ of: { name: "kraft" }, density: 2, night: true }]]);
    // whether the back has printed is nothing to a front
    await act(async () => markCardPrint(html, true));
    expect(print).toHaveBeenCalledOnce();
    draw(<Card held />);
    expect(print.mock.lastCall).toEqual([{ of: { name: "kraft" }, density: 4.8, night: true }]);
  });
});
