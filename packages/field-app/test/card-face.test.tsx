// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SparkFaceProps } from "@vibefield/design-kit/spark-face";
import type { CardDrawing } from "@vibefield/plugin-sdk/desk";
import { AGENT_MARK_PROVIDERS } from "@vibefield/puppeteer-view-sdk/toolkit";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_FIXTURES } from "../src/design-system/CardsPreview";
import { CardFace } from "../src/frame/cards/CardFace";
import { type CardStock, stockOf } from "../src/frame/cards/card-maker";
import {
  type AgentSession,
  CARD_W,
  type Card,
  type CardObject,
  type CardStub,
  type Face,
  fileCardOf,
  messageCardOf,
  pictureCardOf,
  sessionCardOf,
  termCardOf,
  textCardOf,
  wordsShowOf,
} from "../src/frame/cards/cards-model";
import { cardName, WAITING_WORDS } from "../src/frame/cards/cards-words";
import { PIPS, pipAt } from "../src/frame/cards/face/mark-row";
import { MIDDLE } from "../src/frame/cards/face/middle";
import { TYPE_GLYPH } from "../src/frame/cards/type-glyphs";

/**
 * A card of the hand (CF, 2026-12-16; DESIGN.md §5 "The stock book", §8 "A card"): its maker's stock, its marks and its
 * maker's preview, and nothing else on it: no name, no window, no state. What stands in is only what a page has and this
 * DOM has not: the press's print, the desk's hand, and the faces' stage.
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stand = vi.hoisted(() => ({
  print: null as string | null,
  asked: [] as Array<{ stock: unknown; held: boolean }>,
  stars: [] as unknown[],
  reduced: false,
  hand: null as null | { landed: boolean; heard: Set<() => void> },
}));

vi.mock("../src/frame/cards/press/card-print", () => ({
  useCardPrint: (ask: { stock: unknown; held: boolean }) => {
    stand.asked.push(ask);
    return stand.print;
  },
}));

vi.mock("../src/field/desk/bar/bar-motion", async (load) => ({
  ...(await load<typeof import("../src/field/desk/bar/bar-motion")>()),
  useReducedMotion: () => stand.reduced,
}));

vi.mock("../src/field/desk/desk-assets", () => {
  const metrics = { ascent: 0.96, descent: 0.3, advance: () => 0.4 };
  return {
    deskText: () => ({
      onVersion(changed: () => void) {
        stand.hand?.heard.add(changed);
        return () => stand.hand?.heard.delete(changed);
      },
      metrics: () => (stand.hand?.landed === true ? metrics : undefined),
    }),
  };
});

vi.mock("@vibefield/design-kit/spark-face", async (load) => {
  const kit = await load<typeof import("@vibefield/design-kit/spark-face")>();
  return {
    ...kit,
    SparkFace: (props: SparkFaceProps) => {
      stand.stars.push(props);
      return <span className={props.className} data-star="" data-live={String(props.live)} />;
    },
    // two palettes by their deep hues, and a seed's own
    useSparklings: (wanted: boolean) =>
      wanted
        ? {
            agentDNA: (seed: number) => ({ palette: seed % 2 }),
            PALETTES: [{ deep: ["deep-a", "foot-a"] }, { deep: ["deep-b", "foot-b"] }],
          }
        : null,
  };
});

const CARD_CSS = readFileSync(join(process.cwd(), "src/frame/cards/card.css"), "utf8");
const TOKENS = readFileSync(join(process.cwd(), "../design-kit/src/tokens.css"), "utf8");

const mounted: Array<{ root: Root; container: HTMLElement }> = [];

beforeEach(() => {
  stand.print = null;
  stand.asked = [];
  stand.stars = [];
  stand.reduced = false;
  stand.hand = null;
});

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.unstubAllGlobals();
});

function mount(node: ReactElement): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  mounted.push({ root, container });
  return container;
}

/** A card, drawn. */
function drawn(card: Card, props: { held?: boolean } = {}): HTMLElement {
  const el = mount(<CardFace card={card} {...props} />).querySelector<HTMLElement>(".vf-card");
  if (el === null) throw new Error("no card");
  return el;
}

/** Everything a card prints, as one line of words. */
const printed = (el: HTMLElement): string =>
  (el.querySelector(".vf-card-face")?.textContent ?? "").replace(/\s+/gu, " ").trim();

/** A rule's body in the card's stylesheet. */
function rule(selector: string): string {
  const from = CARD_CSS.indexOf(`${selector} {`);
  return from < 0 ? "" : CARD_CSS.slice(from, CARD_CSS.indexOf("}", from));
}

const base = (id: string): CardStub => ({ id, origin: { view: "godview", how: "copy" }, at: 0 });
const TEXT = textCardOf("Never drop a paste unsaid. Say its size.", base("text"));
const STILL = { src: "blob:vibefield/still", width: 400, height: 300 } as const;
const LIVE: Face = {
  id: "live",
  type: "ref",
  label: "Live",
  ref: "vf:obj/7hk2qx4m",
  kindName: "Mind map",
  title: "Q3 plan",
  still: STILL,
};
const OUTLINE: Face = {
  id: "outline",
  type: "text",
  label: "Outline",
  format: "markdown",
  text: "- Q3 plan",
  show: wordsShowOf("- Q3 plan"),
};
const objectCard = (object: Partial<CardObject>, faces: Card["faces"] = [LIVE]): Card => ({
  ...base("object"),
  title: "Q3 plan",
  object: {
    kind: "vibefield.mind-map",
    title: "Mind map",
    stock: "ivory",
    preview: { as: "still", corner: 0.05 },
    ...object,
  },
  faces,
});

describe('a card says three things (DESIGN.md §8 "A card")', () => {
  it("is printed on its maker's stock, its paper and its one ink by the stock's name", () => {
    const makers = CARD_FIXTURES.map((card) => {
      const el = drawn(card);
      const { name } = stockOf(card);
      expect(el.dataset.stock, card.id).toBe(name);
      if (name !== "night") {
        expect(el.style.getPropertyValue("--card-stock")).toBe(`var(--vf-stock-${name})`);
        expect(el.style.getPropertyValue("--card-ink")).toBe(`var(--vf-stock-${name}-ink)`);
        expect(TOKENS).toMatch(new RegExp(`--vf-stock-${name}: [^;]+;`, "u"));
        expect(TOKENS).toMatch(new RegExp(`--vf-stock-${name}-ink: [^;]+;`, "u"));
      }
      return el.dataset.maker;
    });
    // the catalog holds one of every maker
    expect(new Set(makers)).toEqual(
      new Set(["words", "file", "object", "agent", "terminal", "spark", "picture"]),
    );
  });

  it("wears its marks along its top, one a face in their order, each where the inspect's lines leave from", () => {
    const el = drawn(
      objectCard({}, [LIVE, OUTLINE, { id: "picture", type: "image", label: "Picture", ...STILL }]),
    );
    const pips = [...el.querySelectorAll<HTMLElement>(".vf-card-pip")];
    expect(pips.map((pip) => pip.dataset.pip)).toEqual(["live", "outline", "picture"]);
    expect(
      pips.map((pip) => pip.querySelector("[data-glyph]")?.getAttribute("data-glyph")),
    ).toEqual([TYPE_GLYPH.ref, TYPE_GLYPH.text, TYPE_GLYPH.image]);
    pips.forEach((pip, index) => {
      const [left, top, size] = [pip.style.left, pip.style.top, pip.style.width].map(
        Number.parseFloat,
      ) as [number, number, number];
      expect({ x: left + size / 2, y: top + size / 2 }).toEqual(pipAt(index, pips.length));
      expect(size).toBe(PIPS.size);
    });
    // the first is solid by standing first, with nothing before it on the face
    expect(pips[0]?.matches(":first-child")).toBe(true);
  });

  it("keeps a long row on the card: 21 from one to the next up to five, closer past that, the last 7 inside the edge", () => {
    for (let count = 1; count <= 8; count += 1) {
      const last = pipAt(count - 1, count);
      expect(last.x + PIPS.size / 2, `${count}`).toBeLessThanOrEqual(CARD_W - PIPS.inset + 1e-9);
      expect(pipAt(0, count)).toEqual({ x: 14.5, y: 14.5 });
      if (count > 1)
        expect(pipAt(1, count).x - 14.5, `${count}`).toBeCloseTo(
          count <= 5 ? 21 : 91 / (count - 1),
          9,
        );
    }
  });

  it("marks a session by the live thing it is, never as a session", () => {
    for (const id of ["fx-agent", "fx-shell", "fx-vela"]) {
      const card = CARD_FIXTURES.find((one) => one.id === id);
      if (card === undefined) throw new Error(id);
      const pips = [...drawn(card).querySelectorAll(".vf-card-pip [data-glyph]")];
      expect(pips.map((pip) => pip.getAttribute("data-glyph"))).toEqual(["type-ref"]);
    }
  });

  it("prints no name of its own and where it came from nowhere, and is drawn for the eye alone", () => {
    const snapshot = pictureCardOf({ title: "Snapshot", ...STILL }, base("pict"));
    expect(printed(drawn(snapshot))).toBe("");
    expect(printed(drawn(objectCard({})))).toBe("");
    const message = messageCardOf(
      { speaker: "Vela", time: "14:09", words: "Hold the push." },
      base("msg"),
    );
    expect(printed(drawn(message))).toBe("Hold the push.");
    for (const card of CARD_FIXTURES) {
      const el = drawn(card);
      expect(el.querySelector(".vf-card-face")?.getAttribute("aria-hidden")).toBe("true");
      expect([...el.children].every((part) => part.getAttribute("aria-hidden") === "true")).toBe(
        true,
      );
    }
  });
});

describe('its stock (DESIGN.md §5 "The stock book", "the press")', () => {
  it("asks the press for its own stock's print at the size it stands in, and lays it", () => {
    stand.print = "blob:vibefield/print";
    const el = drawn(objectCard({ stock: "petrol" }), { held: true });
    expect(stand.asked.at(-1)).toEqual({ stock: { name: "petrol" }, held: true });
    const stock = el.querySelector<HTMLElement>(".vf-card-stock");
    expect(stock?.style.backgroundImage).toContain("blob:vibefield/print");
    expect(el.hasAttribute("data-printed")).toBe(true);
    expect(el.hasAttribute("data-held")).toBe(true);
    expect(rule(".vf-card[data-printed] .vf-card-stock::after")).toContain("display: none;");
  });

  it("is one stock for as long as the card is, so a print is asked for once", () => {
    const root = createRoot(document.createElement("div"));
    act(() => root.render(<CardFace card={TEXT} />));
    act(() => root.render(<CardFace card={TEXT} reached />));
    expect(stand.asked).toHaveLength(2);
    expect(stand.asked[1]?.stock).toBe(stand.asked[0]?.stock as CardStock);
    act(() => root.unmount());
  });

  it("is its flat paper until then, a spark's its own palette's two hues", () => {
    const el = drawn(TEXT);
    expect(el.hasAttribute("data-printed")).toBe(false);
    expect(el.querySelector<HTMLElement>(".vf-card-stock")?.style.backgroundImage).toBe("");
    const spark = (seed: number) =>
      drawn(sessionCardOf({ who: "spark", spark: "s", name: "Vela", seed }, base(`s${seed}`)));
    expect(spark(29).style.getPropertyValue("--card-deep")).toBe("deep-b");
    expect(spark(4).style.getPropertyValue("--card-deep")).toBe("deep-a");
    expect(spark(4).style.getPropertyValue("--card-deep-foot")).toBe("foot-a");
    // …and the night's own ground while they are not known, never a hole
    expect(rule('.vf-card[data-stock="night"]')).toContain(
      "var(--card-deep, var(--vf-spark-night))",
    );
  });

  it("reads its light and its edges from the stock, and writes no colour but light and shade", () => {
    const css = CARD_CSS.replace(/\/\*[\s\S]*?\*\//gu, "");
    expect(css).not.toMatch(/#[\da-f]{3,8}\b/iu);
    expect(css).not.toMatch(/(?<![\w-])(?:white|black)(?![\w-])/u);
    for (const literal of css.match(/\b(?:rgba?|hsla?|oklch|lab|lch)\([^)]*\)/gu) ?? [])
      expect(literal).toMatch(/^(?:rgb\((?:0 0 0|255 255 255)\b|oklch\(from var\(--card-stock\))/u);
    const card = rule(".vf-card");
    // a dark card's cut edge is its light ink, a light card's its dark one
    expect(card).toContain("--card-cut: color-mix(in srgb, var(--card-ink) 15%, transparent);");
    expect(card).toContain("--card-edge: color-mix(in srgb, var(--card-stock) 86%, rgb(0 0 0));");
    expect(card).toContain(
      "filter: brightness(max(var(--vf-card-light-floor), var(--vf-card-dim) * var(--vf-cards-lamp, 1)));",
    );
  });

  it("stands its lamp on its stock, under its face, so no light lies on its ink; and a picture's gloss on the picture", () => {
    const ground: { current: HTMLElement | null } = { current: null };
    const el = mount(<CardFace card={TEXT} held ground={ground} />);
    expect(ground.current?.closest(".vf-card-stock")).not.toBeNull();
    expect(
      (el.querySelector(".vf-card-face") as Element).compareDocumentPosition(
        ground.current as Element,
      ) & Node.DOCUMENT_POSITION_PRECEDING,
    ).not.toBe(0);
    expect(drawn(TEXT).querySelector(".vf-card-lamp, .vf-card-ground")).toBeNull();
    // the picture is cut to its outline, and the gloss with it: as large as the card, where the card is
    const lamp: { current: HTMLElement | null } = { current: null };
    const picture = pictureCardOf({ title: "Snapshot", ...STILL }, base("pict"));
    mount(<CardFace card={picture} held lamp={lamp} />);
    expect(lamp.current?.parentElement?.className).toBe("vf-card-picture");
    expect(lamp.current?.style.left).toBe("-6.5px");
    expect(lamp.current?.style.top).toBe("-6.5px");
    expect(rule(".vf-card-picture > .vf-card-lamp")).toMatch(/width: 120px;\s*height: 168px;/u);
  });
});

describe("a card of words", () => {
  const words = (card: Card) => drawn(card).querySelector<HTMLElement>(".vf-card-words");

  it("prints the words as they were copied, and nothing beside them", () => {
    expect(words(TEXT)?.textContent).toBe("Never drop a paste unsaid. Say its size.");
    const list = words(textCardOf("Shopping\n- tape\n\nCall Dana.\n", base("list")));
    expect(list?.textContent).toBe("Shopping\n- tape\n\nCall Dana.");
    expect(rule(".vf-card-words")).toContain("white-space: pre-line;");
  });

  it("breaks a path, a URL or an id anywhere, and prose between its words", () => {
    expect(words(textCardOf("/usr/local/share/a.ts", base("path")))?.dataset.run).toBe("");
    expect(words(TEXT)?.dataset.run).toBeUndefined();
    expect(words(textCardOf("四時に会いましょう", base("cjk")))?.dataset.run).toBeUndefined();
    expect(rule(".vf-card-words[data-run]")).toContain("word-break: break-all;");
    expect(rule(".vf-card-words")).toContain("overflow-wrap: anywhere;");
  });

  it("ends its last line in …: nine lines of 13.6 from the marks' foot", () => {
    const css = rule(".vf-card-words");
    expect(css).toContain("-webkit-line-clamp: 9;");
    expect(css).toContain("line-height: 13.6px;");
    const top = Number.parseFloat(/top: ([\d.]+)px;/u.exec(css)?.[1] ?? "");
    expect(top).toBeGreaterThanOrEqual(PIPS.foot);
    expect(top + 9 * 13.6).toBeLessThan(160);
  });

  it("prints what it was told of words not read yet, and a link by its title", () => {
    const late: Card = {
      ...objectCard({}),
      ...base("late"),
      faces: [{ ...OUTLINE, text: "", show: { as: "words", title: "A", body: "b", bare: true } }],
    };
    const { object: _made, ...plain } = late;
    expect(words(plain)?.textContent).toBe("A\nb");
    const link: Card = {
      ...base("link"),
      title: "VibeField",
      faces: [
        { id: "link", type: "link", label: "Link", url: "https://a.example/", title: "A page" },
      ],
    };
    expect(words(link)?.textContent).toBe("A page");
  });

  it("prints a terminal's copy as it stood, in no colour of its own", () => {
    const el = drawn(termCardOf("$ pnpm test\n ✓ a.test.ts (3)\n", base("term")));
    expect(el.querySelector(".vf-card-console")?.textContent).toBe("$ pnpm test\n ✓ a.test.ts (3)");
    expect(el.querySelector(".vf-card-console *")).toBeNull();
    expect(rule(".vf-card-console")).toContain("white-space: pre;");
  });
});

describe("a card of a file", () => {
  const FILE = fileCardOf(
    { name: "routes.ts", lines: "/** The routes. */\nexport const ROUTES = {};\n\n" },
    base("file"),
  );

  it("prints its name with its extension quieter, over its first lines", () => {
    const el = drawn(FILE);
    expect(el.querySelector(".vf-card-file")?.textContent).toBe("routes.ts");
    expect(el.querySelector(".vf-card-file span")?.textContent).toBe(".ts");
    const lines = [...el.querySelectorAll<HTMLElement>(".vf-card-lines > div")];
    expect(lines.map((line) => line.textContent)).toEqual([
      "/** The routes. */",
      "export const ROUTES = {};",
    ]);
    expect(lines.map((line) => line.dataset.quiet)).toEqual(["", undefined]);
  });

  it("is its name alone when it is not words", () => {
    const el = drawn(fileCardOf({ name: "report.pdf", facts: "PDF · 2.4 MB" }, base("pdf")));
    expect(el.querySelector(".vf-card-lines")).toBeNull();
    expect(printed(el)).toBe("report.pdf");
  });
});

describe("a card of a picture", () => {
  it("fills its outline with the picture, cut round as many marks as it wears", () => {
    const el = drawn(pictureCardOf({ title: "Snapshot", ...STILL }, base("pict")));
    const window = el.querySelector<HTMLElement>(".vf-card-picture");
    expect(window?.querySelector("img")?.getAttribute("src")).toBe(STILL.src);
    expect(window?.style.clipPath).toMatch(/^path\(/u);
  });

  it("shows its ground in place of a picture that will not load, never a broken one", () => {
    const el = drawn(pictureCardOf({ title: "Snapshot", ...STILL }, base("pict")));
    act(() => {
      el.querySelector("img")?.dispatchEvent(new Event("error"));
    });
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector(".vf-card-picture")).not.toBeNull();
    expect(rule(".vf-card-picture")).toContain("background: var(--vf-card-photo);");
  });
});

describe("a card of something on the desk", () => {
  it("lays its still on its stock, cut to its own corner", () => {
    const el = drawn(objectCard({ preview: { as: "still", corner: 0.05 } }));
    const still = el.querySelector<HTMLElement>(".vf-card-still");
    expect(still?.querySelector("img")?.getAttribute("src")).toBe(STILL.src);
    expect(Number.parseFloat(still?.style.width ?? "")).toBeCloseTo(106, 6);
    expect(Number.parseFloat(still?.style.borderRadius ?? "")).toBeCloseTo(5.3, 6);
    // a kind with no live half deals its Picture alone: that is its still
    const picture: Face = { id: "picture", type: "image", label: "Picture", ...STILL };
    expect(
      drawn(objectCard({}, [picture]))
        .querySelector(".vf-card-still img")
        ?.getAttribute("src"),
    ).toBe(STILL.src);
  });

  it("writes a note's words in the desk's hand, and is blank until that hand has landed", () => {
    vi.stubGlobal("FontFace", class {});
    stand.hand = { landed: false, heard: new Set() };
    const el = drawn(
      objectCard({ stock: "note", preview: { as: "hand", words: "big print" } }, [LIVE, OUTLINE]),
    );
    expect(el.querySelector(".vf-card-still")).toBeNull();
    expect(printed(el)).toBe("");
    stand.hand.landed = true;
    act(() => {
      for (const changed of stand.hand?.heard ?? []) changed();
    });
    expect(printed(el)).toBe("bigprint");
    const hand = el.querySelector(".vf-hand-words");
    expect(hand?.getAttribute("font-family")).toBe("Caveat");
    expect((hand as SVGElement | null)?.style.color).toBe("var(--card-ink)");
  });
});

describe("a card its object's kind draws (CF-D8 (c))", () => {
  const MAP: CardObject["preview"] = {
    as: "drawn",
    drawing: {
      marks: [
        {
          as: "words",
          text: "big print",
          x: 60,
          y: 55,
          size: 10,
          ink: [
            [0, 0, 1],
            [1, 0, 0],
          ],
        },
        {
          as: "stroke",
          points: [
            [70, 50],
            [80, 40],
          ],
          width: 0.5,
          ink: [0, 1, 0],
        },
      ],
      bloom: { x: 60, y: 52, hues: [{ angle: 0, colour: [1, 0.5, 0] }] },
    },
  };
  const landed = () => {
    vi.stubGlobal("FontFace", class {});
    stand.hand = { landed: true, heard: new Set() };
  };
  const hand = (el: HTMLElement) => el.querySelector<SVGElement>(".vf-card-drawing");

  it("is its marks in the card's units, each letter in its ink, in place of the still", () => {
    landed();
    const el = drawn(objectCard({ preview: MAP }));
    expect(el.querySelector(".vf-card-still")).toBeNull();
    expect(hand(el)?.getAttribute("viewBox")).toBe("0 0 120 168");
    expect(printed(el)).toBe("bigprint");
    const letters = [...(hand(el)?.querySelectorAll<SVGElement>("text") ?? [])];
    expect(letters[0]?.style.color).toMatch(/^rgb\(\d{1,2} 0 2\d\d\)$/u);
    expect(letters.at(-1)?.style.color).toMatch(/^rgb\(2\d\d 0 \d{1,2}\)$/u);
    expect(letters[0]?.closest("g")?.getAttribute("transform")).toBe("translate(60 55)");
    expect(hand(el)?.querySelector("path")?.getAttribute("d")).toBe("M70 50L80 40");
  });

  it("blooms on its paper, under its marks and its writing, and only where its kind says so", () => {
    const el = drawn(objectCard({ preview: MAP }));
    const bloom = el.querySelector<HTMLElement>(".vf-card-drawn-bloom");
    expect(bloom?.previousElementSibling?.className).toBe("vf-card-stock");
    expect(bloom?.nextElementSibling?.className).toBe("vf-card-face");
    expect(bloom?.style.getPropertyValue("--bloom-x")).toBe("60px");
    const { bloom: _none, ...plain } = (MAP as { drawing: CardDrawing }).drawing;
    const still = drawn(objectCard({ preview: { as: "drawn", drawing: plain } }));
    expect(still.querySelector(".vf-card-drawn-bloom")).toBeNull();
    expect(drawn(objectCard({})).querySelector(".vf-card-drawn-bloom")).toBeNull();
  });

  it("is written again only when held, by the stylesheet alone, and never under reduced motion", () => {
    landed();
    const writing = (el: HTMLElement) => hand(el)?.hasAttribute("data-writing");
    expect(writing(drawn(objectCard({ preview: MAP })))).toBe(false);
    const held = drawn(objectCard({ preview: MAP }), { held: true });
    expect(writing(held)).toBe(true);
    const text = hand(held)?.querySelector("text");
    expect(text?.style.getPropertyValue("--pen-at")).toBe("0.000s");
    for (const part of ["text", "path"])
      expect(rule(`.vf-card-drawing[data-writing] ${part}`)).toMatch(
        /animation: vf-card-\w+ var\(--pen-for\) linear var\(--pen-at\) backwards;/u,
      );
    // at rest nothing in the stylesheet moves it
    expect(CARD_CSS.match(/\.vf-card-drawing[^{]*\{[^}]*animation/gu)).toHaveLength(2);
    stand.reduced = true;
    const stood = drawn(objectCard({ preview: MAP }), { held: true });
    expect(writing(stood)).toBe(false);
    expect(printed(stood)).toBe("bigprint");
  });
});

describe("a card of a live session says what it is, never what it is doing", () => {
  const AGENT: AgentSession = {
    who: "agent",
    handle: "claude·2",
    run: "run-1",
    title: "Redraw the hand's cards",
    project: "vibe-field",
    model: "Opus 5.5",
    effort: "High",
  };
  /** The middle's lines and the baseline each stands on. */
  const lines = (el: HTMLElement): ReadonlyArray<readonly [string | null, number]> =>
    [...el.querySelectorAll<HTMLElement>(".vf-card-line")].map((line) => [
      line.textContent,
      168 - Number.parseFloat(line.style.bottom),
    ]);

  it("an agent: its title, its project, its model and effort, under its mark", () => {
    const el = drawn(sessionCardOf(AGENT, base("agent")));
    const at = lines(el);
    expect(at.map(([text]) => text)).toEqual([
      "Redraw the hand's cards",
      "vibe-field",
      "opus 5.5 · high",
    ]);
    [MIDDLE.name, MIDDLE.place, MIDDLE.run].forEach((baseline, index) => {
      expect(at[index]?.[1]).toBeCloseTo(baseline, 6);
    });
  });

  it("an agent: its handle where it has no title, and no gap where it has no project", () => {
    const el = drawn(
      sessionCardOf(
        { who: "agent", handle: "claude·2", run: "run-2", model: "opus 5.5" },
        base("bare"),
      ),
    );
    const at = lines(el);
    expect(at.map(([text]) => text)).toEqual(["claude·2", "opus 5.5"]);
    expect(at[1]?.[1]).toBeCloseTo(MIDDLE.place, 6);
  });

  it("an agent: its maker's own mark, or the kit's agents where it has none", () => {
    const [marked] = AGENT_MARK_PROVIDERS;
    if (marked === undefined) throw new Error("the toolkit has no mark");
    const mark = (agent: string) =>
      drawn(sessionCardOf({ ...AGENT, agent }, base("m"))).querySelector(".vf-card-mark");
    expect(mark(marked)?.querySelector("svg")).not.toBeNull();
    expect(mark(marked)?.querySelector("[data-glyph]")).toBeNull();
    const none = mark("no-such-agent")?.querySelector("[data-glyph]");
    expect(none?.getAttribute("data-glyph")).toBe("agents");
    expect(none?.getAttribute("width")).toBe(String(MIDDLE.agent));
  });

  const SHELL = sessionCardOf(
    { who: "terminal", terminal: "t1", folder: "vibe-field", desktop: "Mac mini", shell: "zsh" },
    base("shell"),
  );

  it("a plain terminal: Godview's mark for a shell, its folder, its desktop and its shell", () => {
    const el = drawn(SHELL);
    expect(lines(el).map(([text]) => text)).toEqual(["vibe-field", "Mac mini", "zsh"]);
    const mark = el.querySelector(".vf-card-terminal");
    // the kit's own glyph in its three parts: a window, its prompt, its cursor
    expect(mark?.querySelector("rect")?.getAttribute("width")).toBe("18");
    expect([...(mark?.querySelectorAll("path") ?? [])].map((p) => p.getAttribute("d"))).toEqual([
      "M7 9.5l3 2.5-3 2.5",
      "M12 15h4.5",
    ]);
    expect(mark?.querySelector(".vf-card-cursor")?.getAttribute("d")).toBe("M12 15h4.5");
  });

  it("a plain terminal: its cursor is the press's where it is printed; flat it is its own, and blinks only when held, and never reduced", () => {
    expect(rule(".vf-card[data-printed] .vf-card-cursor")).toContain("display: none;");
    expect(rule(".vf-card[data-held] .vf-card-cursor")).toContain(
      "animation: vf-card-blink 1060ms steps(1, end) infinite;",
    );
    const reduced = CARD_CSS.slice(CARD_CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.vf-card\[data-held\] \.vf-card-cursor \{\s*animation: none;/u);
  });

  const VELA = sessionCardOf(
    { who: "spark", spark: "s1", name: "Vela", seed: 29, run: "r1" },
    base("vela"),
  );
  const stars = () => stand.stars as SparkFaceProps[];

  it("a spark: its star at rest and free of its disc, a still in the hand, and its name", () => {
    const el = drawn(VELA);
    expect(printed(el)).toBe("Vela");
    expect(stars()).toHaveLength(1);
    expect(stars()[0]).toMatchObject({ seed: 29, status: "calm", size: 64, framed: false });
    expect(stars()[0]?.live).not.toBe(true);
    const star = el.querySelector<HTMLElement>(".vf-card-star");
    expect(Number.parseFloat(star?.style.top ?? "") + 32).toBe(MIDDLE.star);
  });

  it("a spark held: its star alive at the held card's size, still at rest, over the hand's still", () => {
    drawn(VELA, { held: true });
    const [alive, still] = stars();
    expect(alive).toMatchObject({ status: "calm", framed: false, live: true });
    expect(alive?.size).toBeCloseTo(64 * 2.4, 6);
    expect(still).toMatchObject({ status: "calm", size: 64 });
    expect(still?.live).not.toBe(true);
  });

  it("a spark held under reduced motion: a still there too", () => {
    stand.reduced = true;
    drawn(VELA, { held: true });
    expect(stars().map((star) => star.live === true)).toEqual([false, false]);
  });
});

describe("a card still on its way in from another app (HN-D2)", () => {
  const wait: CardStub = { ...base("w"), waiting: true };

  it("wears its mark and says what is coming, and no more", () => {
    const text = drawn(textCardOf("", wait));
    expect(text.hasAttribute("data-waiting")).toBe(true);
    expect(text.querySelectorAll(".vf-card-pip")).toHaveLength(1);
    expect(printed(text)).toBe("Text from another app");
    const picture = drawn(pictureCardOf({ title: "", width: 0, height: 0, src: "" }, wait));
    expect(printed(picture)).toBe("An image");
    expect(picture.querySelector(".vf-card-picture")).toBeNull();
    expect(printed(drawn(fileCardOf({ name: "" }, wait)))).toBe("Let go to see it");
    expect(printed(drawn(fileCardOf({ name: WAITING_WORDS.files(3) }, wait)))).toBe("3 files");
  });
});

describe("the chip's words", () => {
  it("names its × by the card's name, one line and cut at 60 code points, never a whole message (R-D 19)", () => {
    const long = messageCardOf(
      {
        speaker: "Vela",
        time: "14:09",
        words:
          "codex·2 wants to push to main.\nclaude·2 is still writing the LANDED entry, so I'd hold.",
      },
      base("msg"),
    );
    const name = cardName(long);
    expect(name).toBe("Vela: codex·2 wants to push to main. claude·2 is still writi…");
    expect(Array.from(name)).toHaveLength(61);
    const x = mount(<CardFace card={long} reached />).querySelector(".vf-card-x");
    expect(x?.getAttribute("aria-label")).toBe(`Remove ${name}`);
    const wide = textCardOf("🂡".repeat(70), base("wide"));
    expect(cardName(wide)).toBe(`${"🂡".repeat(60)}…`);
  });

  it("shows its × only on a card reached, and a press on it never picks the card up", () => {
    expect(mount(<CardFace card={TEXT} />).querySelector(".vf-card-x")).toBeNull();
    const onRemove = vi.fn();
    const onPress = vi.fn();
    const el = mount(
      <div onPointerDown={onPress}>
        <CardFace card={TEXT} reached onRemove={onRemove} />
      </div>,
    );
    const x = el.querySelector<HTMLButtonElement>(".vf-card-x");
    expect(x?.title).toBe("Remove  ⌫");
    expect(x?.getAttribute("aria-label")).toBe("Remove Never drop a paste unsaid.");
    expect(x?.getAttribute("aria-keyshortcuts")).toBe("Backspace");
    act(() => {
      x?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
      x?.click();
    });
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });
});
