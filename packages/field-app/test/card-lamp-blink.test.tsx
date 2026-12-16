// @vitest-environment happy-dom
/**
 * A plain terminal's cursor, held (CF, 2026-12-16; DESIGN.md §8 "A card"; §5 "The lamp, live"): it is printed in the
 * ground, so the ground blinks it, 530 ms on and 530 off, by the same frames that turn the card. The lamp itself is
 * card-lamp.test's; here it answers as a stand-in that says what it was asked.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CardsView } from "../src/frame/cards/CardsView";
import {
  CARDS_LINE_RIGHT,
  type Card,
  layoutCards,
  sessionCardOf,
  textCardOf,
} from "../src/frame/cards/cards-model";
import type { Lamp, LampSpec } from "../src/frame/cards/lamp/lamp";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What each lamp drew: whether its cursor was on. */
const drawn = vi.hoisted((): boolean[] => []);
vi.mock("../src/frame/cards/lamp/lamp", () => ({
  lightLamp: (_canvas: unknown, _spec: LampSpec): Lamp => {
    let on = true;
    const draw = (): void => void drawn.push(on);
    const cursor = (now: boolean): void => {
      on = now;
    };
    return { draw, clear: draw, cursor, release: () => undefined };
  },
}));

const WIN = { width: 1180, height: 780 } as const;
const base = { id: "a", origin: { view: "godview", how: "copy" }, at: 0 } as const;
const SHELL = sessionCardOf({ who: "terminal", folder: "vibe-field", terminal: "t1" }, base);
const NOTE = textCardOf("Words.", base);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  document.documentElement.setAttribute("data-vf-card-print", "ready");
  drawn.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute("data-vf-card-print");
});

/** The card held with the pointer still on its middle, its turn at rest; then what is drawn over `ms` more. */
function watch(card: Card, ms: number): boolean[] {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <CardsView
        cards={[card]}
        layout={layoutCards(1, WIN, CARDS_LINE_RIGHT)}
        lifts={[0]}
        reached={-1}
        raised={false}
        focus={-1}
        held={{ card, phase: "up" }}
        arriving={new Map()}
        carried={null}
        nudged={null}
        now={0}
        keys="mac"
        reducedMotion={false}
        win={WIN}
      />,
    ),
  );
  const layer = host.querySelector(".vf-cards-held") as HTMLElement;
  layer.getBoundingClientRect = () => ({ left: 0, top: 0, ...WIN }) as DOMRect;
  act(() => {
    const move = { bubbles: true, clientX: WIN.width, clientY: 0 };
    layer.dispatchEvent(new MouseEvent("pointermove", move));
    vi.advanceTimersByTime(3000);
  });
  drawn.length = 0;
  act(() => void vi.advanceTimersByTime(ms));
  const seen = [...drawn];
  act(() => root.unmount());
  host.remove();
  return seen;
}

it("draws a still card again for its cursor alone: on and off in turn, twice in 1060 ms", () => {
  const seen = watch(SHELL, 1060 * 3);
  expect(seen).toHaveLength(6);
  for (const [index, on] of seen.entries()) expect(on).toBe(index % 2 === 0 ? seen[0] : !seen[0]);
});

it("draws nothing while any other card stands still", () => {
  expect(watch(NOTE, 1060 * 3)).toEqual([]);
});
