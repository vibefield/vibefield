// @vitest-environment happy-dom
/**
 * CF-6 — THE PAPER CARD (DESIGN.md §13 "the paper card"; JC-D6 (a); CF, 2026-12-16): Make a card's button wears the card
 * it makes, in that card's stock. A named stock is its two tokens; an agent's and a terminal's film and a spark's night
 * are the stylesheet's, the night dealt from its seed by the kit's engine and flat until then; on a pane's band it stands
 * at 0.82. Nothing of it is read aloud.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadSparklings } from "@vibefield/design-kit/spark-face";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { CardStock } from "../src/frame/cards/card-maker";
import { PAPER_CARD_BAND, PaperCard } from "../src/frame/cards/PaperCard";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const drawn: { root: Root; host: HTMLElement }[] = [];

afterEach(() => {
  for (const { root, host } of drawn.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
});

function draw(stock: CardStock, size?: "full" | "band"): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  drawn.push({ root, host });
  act(() => root.render(<PaperCard stock={stock} {...(size === undefined ? {} : { size })} />));
  const paper = host.querySelector<HTMLElement>(".vf-paper-card");
  if (paper === null) throw new Error("no paper card drawn");
  return paper;
}

const css = readFileSync(join(import.meta.dirname, "../src/frame/cards/paper-card.css"), "utf8");
/** One rule's body, by its selector as written. */
const rule = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule ${selector}`);
  return css.slice(at, css.indexOf("}", at));
};

describe("the paper card wears the stock of the card it makes (§13; CF, 2026-12-16)", () => {
  it("prints a named stock in its paper and its one ink, by token, with the live mark at 9 and nothing read aloud", () => {
    const paper = draw({ name: "note" });
    expect(paper.dataset.stock).toBe("note");
    expect(paper.style.getPropertyValue("--vf-paper-card-paper")).toBe("var(--vf-stock-note)");
    expect(paper.style.getPropertyValue("--vf-paper-card-ink")).toBe("var(--vf-stock-note-ink)");
    expect(paper.getAttribute("aria-hidden")).toBe("true");
    const mark = paper.querySelector("svg");
    expect(mark?.getAttribute("data-glyph")).toBe("type-ref");
    expect(mark?.getAttribute("width")).toBe("9");
    expect(paper.hasAttribute("data-size")).toBe(false);
  });

  it("stands at 0.82 of its size on a pane's band, its mark with it", () => {
    const paper = draw({ name: "black" }, "band");
    expect(paper.dataset.size).toBe("band");
    expect(PAPER_CARD_BAND).toBe(0.82);
    expect(paper.querySelector("svg")?.getAttribute("width")).toBe(String(9 * 0.82));
    expect(rule('.vf-paper-card[data-size="band"]')).toContain("--vf-paper-card-k: 0.82;");
    // every measure of it is its size times that: 13.5 × 19, corners 2.4
    const base = rule(".vf-paper-card");
    for (const measure of [
      "width: calc(13.5px * var(--vf-paper-card-k));",
      "height: calc(19px * var(--vf-paper-card-k));",
      "border-radius: calc(2.4px * var(--vf-paper-card-k));",
      "transform: rotate(-7deg);",
      "transition: transform 180ms var(--vf-ease-pop);",
    ])
      expect(base).toContain(measure);
  });

  it("draws the film's stocks from the stylesheet: an agent's pearl all over, a terminal's black on its edge", () => {
    for (const name of ["holo", "black"] as const) {
      const paper = draw({ name });
      expect(paper.dataset.stock).toBe(name);
      // no stock tokens of its own: its look is the stylesheet's
      expect(paper.getAttribute("style")).toBeNull();
    }
    expect(rule('.vf-paper-card[data-stock="holo"]')).toContain(
      "background: var(--vf-paper-card-film);",
    );
    const black = rule('.vf-paper-card[data-stock="black"]');
    expect(black).toContain(
      "linear-gradient(var(--vf-stock-black), var(--vf-stock-black)) padding-box",
    );
    expect(black).toContain("var(--vf-paper-card-film) border-box");
    // the film is one still sweep, in the spectrum's tokens over the pearl
    expect(rule(".vf-paper-card")).toMatch(/--vf-paper-card-film: linear-gradient\(\s*135deg,/u);
    expect(css).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(/iu);
  });

  it("deals a spark's night from its seed: flat until the kit's engine loads, then its palette's two deep hues", async () => {
    const engine = await loadSparklings();
    const seed = 7;
    const [top, bottom] = engine.PALETTES[engine.agentDNA(seed).palette]?.deep ?? [];
    const paper = draw({ name: "night", seed });
    expect(paper.dataset.stock).toBe("night");
    expect(paper.getAttribute("style"), "flat before the engine answers").toBeNull();
    // the engine is the one the face loaded: its answer reaches the card it was asked for first
    await act(async () => {
      await loadSparklings();
    });
    expect(paper.style.getPropertyValue("--vf-paper-card-deep")).toBe(String(top));
    expect(paper.style.getPropertyValue("--vf-paper-card-deep-2")).toBe(String(bottom));
    // its ground is the night's own, which stands alone until both hues are there
    const night = rule('.vf-paper-card[data-stock="night"]');
    expect(night).toContain("background-color: var(--vf-spark-night);");
    expect(night).toContain("--vf-paper-card-ink: var(--vf-stock-night-ink);");
  });

  it("turns and rises under the pointer on any of its three buttons, and keeps still under reduced motion", () => {
    expect(rule("button:hover > .vf-paper-card")).toContain(
      "transform: rotate(-11deg) translateY(-1.5px);",
    );
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toContain("transition: none;");
    expect(reduced).toContain("transform: rotate(-7deg);");
  });
});
