// @vitest-environment happy-dom
/** THE CONTEXT CARD (DESIGN.md §8 "Context"): one bar for the whole window, the list that is its legend, and what is in a part. */
import { type AgentContextResult, NATIVE_PROFILE_SET_ID } from "@vibefield/contracts";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HeaderWays } from "../src/godview/pane-header/HeaderWay";
import { headerPortOver } from "../src/godview/pane-header/header-port";
import { createPaneHeader } from "../src/godview/pane-header/header-store";
import {
  golden,
  headerRun,
  laidLonger,
  mountPaneHeader,
  quietPort,
  type RunFacts,
  StillResizeObserver,
  scriptedChrome,
  unmountHeaders,
} from "./pane-header-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
  vi.useFakeTimers();
});
afterEach(() => {
  unmountHeaders();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms = 0): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const read = (name: string): AgentContextResult => golden(name) as AgentContextResult;

interface Asked {
  runtimeRunId: string;
  answer(result: AgentContextResult): Promise<void>;
  fail(): Promise<void>;
}

/** The context card of one run, open, with fieldd's answers in the test's hands. */
async function mount(facts: RunFacts = {}, ways: HeaderWays = {}) {
  const row = (more: RunFacts = {}) =>
    headerRun({
      usedPercent: 20.463,
      usedTokens: 81_852,
      windowTokens: 400_000,
      ...facts,
      ...more,
    });
  const chrome = scriptedChrome(row());
  const asked: Asked[] = [];
  const header = createPaneHeader({
    ...quietPort(),
    context: (runtimeRunId) =>
      new Promise((answer, fail) => {
        asked.push({
          runtimeRunId,
          answer: (result) => act(async () => answer(result)),
          fail: () => act(async () => fail(new Error("no"))),
        });
      }),
  });
  header.follow(chrome);
  const deck = mountPaneHeader(header, row(), { ways });
  act(() => deck.button("context")?.click());
  await pass();
  const card = (): HTMLElement => {
    const now = deck.card();
    if (now === null) throw new Error("no card stands");
    return now;
  };
  const all = (what: string): HTMLElement[] => [...card().querySelectorAll<HTMLElement>(what)];
  const rows = (): HTMLElement[] => all("[data-header-row]");
  const named = (name: string): HTMLElement => {
    const row = rows().find((one) => one.querySelector(".vf-header-name")?.textContent === name);
    if (row === undefined) throw new Error(`no row says ${name}`);
    return row;
  };
  return {
    ...deck,
    header,
    asked,
    says: (more: RunFacts) => act(() => chrome.publish(row(more))),
    head: () => card().querySelector(".vf-header-head")?.textContent,
    rows,
    /** each row's words, its name and count first */
    list: () =>
      rows().map((row) => [...row.children].map((one) => one.textContent).filter(Boolean)),
    named,
    pieces: () => all(".vf-context-piece"),
    bar: () => card().querySelector(".vf-context-bar"),
    lit: () => all("[data-lit]").map((one) => one.dataset.piece),
    lines: () => all(".vf-header-line").map((line) => line.textContent),
    bubble: () => document.querySelector<HTMLElement>("[role=tooltip]"),
  };
}
/** the pieces a name may be broken between */
const piecesOf = (at: Element | null): (string | null)[] =>
  [...(at?.querySelectorAll(".vf-header-piece") ?? [])].map((piece) => piece.textContent);
const press = (at: Element | null | undefined): void => act(() => (at as HTMLElement)?.click());
/** a press of the pointer: the first of a double-click, or its second */
const click = (at: Element | null | undefined, detail: 1 | 2): void =>
  act(() => void at?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })));
const over = (at: Element | null | undefined, type = "pointerover"): void =>
  act(() => void at?.dispatchEvent(new MouseEvent(type, { bubbles: true })));
const key = (name: string): void =>
  act(
    () =>
      void document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
      ),
  );

describe("the whole window", () => {
  it("is the ring's own percent and the total alone, until its parts are read", async () => {
    const { asked, head, button, pieces, rows, lines, bar } = await mount();
    expect(asked.map((one) => one.runtimeRunId)).toEqual(["run-1"]);
    expect(button("context")?.textContent).toBe("20%");
    expect(head()).toBe("20%82k of 400k");
    expect(pieces().map((piece) => piece.dataset.part)).toEqual([undefined]);
    expect(pieces()[0]?.style.getPropertyValue("--width")).toBe("20.463%");
    expect(bar()?.getAttribute("aria-label")).toBe("20% full");
    expect(rows()).toEqual([]);
    expect(lines()).toEqual([]);
  });

  it("then a colour for each part, and the list is their legend", async () => {
    const { asked, head, pieces, list, bar, rows } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    expect(head()).toBe("20%82k of 400k");
    expect(pieces().map((piece) => piece.dataset.part)).toEqual([
      "system",
      "mcp",
      "skills",
      "instructions",
      "conversation",
    ]);
    expect(list()).toEqual([
      ["System", "15k"],
      ["MCP servers3", "1.1k"],
      ["Skills5", "826"],
      ["Instructions3", "21k"],
      ["Conversation", "44k"],
    ]);
    // one stop for Tab, and the arrows walk the rest
    expect(rows().map((row) => row.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    expect(bar()?.getAttribute("role")).toBe("img");
    expect(bar()?.getAttribute("aria-label")).toBe(
      "System 15k, MCP servers 1.1k, Skills 826, Instructions 21k, Conversation 44k. Compacts at 367k",
    );
  });

  it("is hatched from where the agent makes room by itself, and says so; one that waits has none", async () => {
    const { asked, bar, bubble, says } = await mount();
    const { compactsAtTokens: _, ...waits } = read("agent-context.valid");
    await asked[0]?.answer(read("agent-context.valid"));
    const hatch = () => bar()?.querySelector<HTMLElement>(".vf-context-hatch");
    expect(hatch()?.style.left).toBe("91.75%");
    over(hatch());
    await pass(90);
    expect(bubble()?.textContent).toBe("Compacts here, at 367k");
    says({ usedPercent: 21 });
    await pass(2_000);
    await asked[1]?.answer(waits);
    expect(hatch()).toBeNull();
    expect(bar()?.getAttribute("aria-label")).not.toContain("Compacts");
  });

  it("says so where nobody can say what is in it, and stays silent while an answer may still come", async () => {
    const words = "What's in it can't be read here.";
    const total = read("agent-context.total");
    for (const [answer, lines] of [
      [total, [words]],
      [{ ...total, reason: "something-new" }, [words]],
      [{ ...total, reason: "unread" }, []],
    ] as const) {
      const card = await mount();
      await card.asked[0]?.answer(answer);
      expect(card.lines()).toEqual(lines);
      expect(card.rows()).toEqual([]);
      expect(card.pieces()).toHaveLength(1);
      unmountHeaders();
    }
    const card = await mount();
    await card.asked[0]?.fail();
    expect(card.lines()).toEqual([words]);
    expect(card.head()).toBe("20%82k of 400k");
  });

  it("says its percent alone where its row has no tokens, whatever the reading has", async () => {
    const { asked, head } = await mount({ usedTokens: undefined, windowTokens: undefined });
    await asked[0]?.answer(read("agent-context.valid"));
    expect(head()).toBe("20%");
  });

  it("reads again as the run's share moves, and what it read stands when that fails", async () => {
    const { asked, says, head, list, lines } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    says({ usedPercent: 12, usedTokens: 120_000, windowTokens: 1_000_000 });
    // its three figures are the row's, as the ring's is, and move at once
    expect(head()).toBe("12%120k of 1.0M");
    await pass(1_999);
    expect(asked).toHaveLength(1);
    await pass(1);
    expect(asked).toHaveLength(2);
    await asked[1]?.fail();
    expect(list()).toHaveLength(5);
    expect(lines()).toEqual([]);
  });

  it("an empty part is None and opens nothing; one that is counted and not named says its figures", async () => {
    const { asked, list, named, header, rows, pieces } = await mount();
    const { parts = [], ...counted } = read("agent-context.counted");
    // some count what is not there, and None says it
    await asked[0]?.answer({
      ...counted,
      parts: parts.map((part) =>
        part.id === "instructions" ? { ...part, count: 0, tokens: 0 } : part,
      ),
    });
    expect(list().slice(1, 4)).toEqual([
      ["MCP servers1", "114"],
      ["Skills3", "1.1k"],
      ["Instructions", "None"],
    ]);
    const opens = rows().map((row) => row.querySelector(".vf-glyph") !== null);
    expect(opens).toEqual([true, false, false, false, true]);
    expect(pieces().map((piece) => [piece.dataset.part, piece.dataset.opens])).toEqual([
      ["system", ""],
      ["mcp", undefined],
      ["skills", undefined],
      ["conversation", ""],
    ]);
    for (const name of ["MCP servers1", "Instructions"]) {
      press(named(name));
      expect(header.open()?.into).toEqual([]);
    }
  });

  it("where no part has a figure the bar stays the total, and the list wears marks, not colours", async () => {
    const { asked, pieces, list, rows } = await mount();
    const bare = read("agent-context.one-figure");
    await asked[0]?.answer({
      ...bare,
      parts: bare.parts
        ?.filter((part) => part.id === "skills")
        .map(({ tokens: _, ...rest }) => rest),
    });
    expect(pieces()).toHaveLength(1);
    expect(list()).toEqual([["Skills3"]]);
    expect(rows()[0]?.querySelector(".vf-context-swatch")).toBeNull();
  });
});

describe("what is in a part", () => {
  it("opens from the list and from the bar, and its name goes back", async () => {
    const { asked, named, head, pieces, list, card } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    act(() => named("System").focus());
    press(named("System"));
    expect(head()).toBe("System15k tokens");
    expect(list()).toEqual([
      ["Built-in tools", "12k"],
      ["System prompt", "2.4k"],
    ]);
    const back = card()?.querySelector("[data-header-back]");
    expect(document.activeElement).toBe(back);
    // the arrows go on from there
    key("ArrowDown");
    expect(document.activeElement).toBe(named("Built-in tools"));
    press(back);
    expect(head()).toBe("20%82k of 400k");
    expect(document.activeElement).toBe(named("System"));
    press(pieces()[3]);
    expect(head()).toBe("Instructions21k tokens");
    key("Escape");
    expect(document.activeElement).toBe(named("Instructions3"));
    key("Escape");
    expect(card()).toBeNull();
  });

  it("a server is gone into like a part, a step further: a row for each tool, and its name goes back to the part", async () => {
    const { asked, named, head, list, rows, card } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    const way = () => card()?.querySelector<HTMLElement>(".vf-header-opens")?.dataset.way;
    const back = () => card()?.querySelector("[data-header-back]");
    press(named("MCP servers3"));
    // linear names nothing it holds, and opens nothing
    expect(rows().map((row) => row.dataset.opens)).toEqual(["vibefield", "Claude Docs", undefined]);
    press(named("vibefield56"));
    expect(head()).toBe("vibefield635 tokens");
    expect(list()).toEqual([["canvas_list"], ["browser_open"], ["and 54 more"]]);
    expect(back()?.getAttribute("aria-label")).toBe("vibefield. Back to MCP servers");
    expect(document.activeElement).toBe(back());
    expect(way()).toBe("in");
    press(back());
    expect(head()).toBe("MCP servers1.1k tokens");
    expect(document.activeElement).toBe(named("vibefield56"));
    // it comes back from where it went, however far in it still is
    expect(way()).toBe("back");
    press(named("Claude Docs3"));
    expect(list()).toEqual([
      ["read", "182"],
      ["update", "171"],
      ["guide", "117"],
    ]);
    for (const row of ["Claude Docs3", "MCP servers3"]) {
      key("Escape");
      expect(document.activeElement).toBe(named(row));
    }
    key("Escape");
    expect(card()).toBeNull();
  });

  it("the second press of a double-click, which lands on what the first had opened, opens nothing", async () => {
    const { asked, named, head, pieces } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    click(named("Skills5"), 1);
    click(named("figma2"), 2);
    expect(head()).toBe("Skills826 tokens");
    click(pieces()[2]?.children[1], 2);
    expect(head()).toBe("Skills826 tokens");
    click(pieces()[2]?.children[1], 1);
    expect(head()).toBe("Claude Code334 tokens");
  });

  it("a tool or a skill says what its author says of it, or else where its file is, never both", async () => {
    const { asked, named, bubble } = await mount();
    const { parts = [], ...rest } = read("agent-context.valid");
    const about = "Find a skill and install it";
    const path = "/Users/kai/.claude/skills/find-skills/SKILL.md";
    const holds = [{ name: "find-skills", about, path }, { name: "standup", path }, { name: "x" }];
    await asked[0]?.answer({
      ...rest,
      parts: parts.map((part) => ({
        ...part,
        rows: part.rows.map((row) => (row.name === "Yours" ? { ...row, holds } : row)),
      })),
    });
    press(named("Skills5"));
    press(named("Yours1"));
    const says = async (name: string) => {
      over(named(name));
      await pass(90);
      return bubble()?.textContent;
    };
    expect(await says("find-skills")).toBe(`${about}Double-click to open`);
    expect(named("find-skills").getAttribute("aria-description")).toBe(about);
    expect(await says("standup")).toBe(`${path}Double-click to open`);
    expect(piecesOf(bubble()).at(-1)).toBe("SKILL.md");
    over(named("standup"), "pointerout");
    await pass(120);
    expect(await says("x")).toBeUndefined();
  });

  it("takes the whole bar, in a shade for each row that has a figure", async () => {
    const { asked, named, pieces, bar } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    press(named("MCP servers3"));
    expect(bar()?.hasAttribute("data-in")).toBe(true);
    expect(pieces().map((piece) => piece.dataset.opened)).toEqual([
      undefined,
      "",
      undefined,
      undefined,
      undefined,
    ]);
    // linear has no figure and no piece
    const shades = [...(pieces()[1]?.children ?? [])] as HTMLElement[];
    expect(shades.map((shade) => shade.dataset.piece)).toEqual(["0", "1"]);
    expect(shades.map((shade) => shade.style.getPropertyValue("--shade"))).toEqual(["1", "0.76"]);
    expect(bar()?.getAttribute("aria-label")).toBe("vibefield 635, Claude Docs 470");
  });

  it("and so does what is gone into, in shades of its own", async () => {
    const { asked, named, bar, lit } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    const inside = () => [...(bar()?.querySelectorAll<HTMLElement>("i[data-opened] > i") ?? [])];
    const shades = () => inside().map((one) => one.style.getPropertyValue("--shade"));
    press(named("MCP servers3"));
    expect(shades()).toEqual([]);
    press(named("Claude Docs3"));
    expect(shades()).toEqual(["1", "0.76", "0.56"]);
    expect(bar()?.getAttribute("aria-label")).toBe("read 182, update 171, guide 117");
    over(named("update"));
    expect(lit()).toEqual(["1", "1"]);
    over(inside()[2]);
    expect(lit()).toEqual(["2", "2"]);
  });

  it("lights a row and its piece of the bar together, from either", async () => {
    const { asked, named, pieces, lit, bar, card } = await mount();
    await asked[0]?.answer(read("agent-context.one-figure"));
    over(named("Skills3"));
    expect(lit()).toEqual(["2", "2"]);
    over(pieces()[0]);
    expect(lit()).toEqual(["0", "0"]);
    // a part with no piece dims nothing
    over(named("Instructions"));
    expect(bar()?.querySelector("[data-lit]")).toBeNull();
    act(() => named("System").focus());
    expect(lit()).toEqual(["0", "0"]);
    press(named("System"));
    over(named("System prompt"));
    expect(lit()).toEqual(["1", "1"]);
    act(
      () =>
        void card()
          ?.querySelector(".vf-header-context")
          ?.dispatchEvent(
            new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }),
          ),
    );
    expect(lit()).toEqual([]);
  });

  it("a server that can't be used is dim and says why", async () => {
    const { asked, named, list } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    press(named("MCP servers3"));
    expect(list()).toEqual([
      ["vibefield56", "635"],
      ["Claude Docs3", "470"],
      ["linear", "Not signed in"],
    ]);
    expect(named("linear").hasAttribute("data-off")).toBe(true);
    expect(named("vibefield56").hasAttribute("data-off")).toBe(false);
  });

  it("a source of skills wears its owner's mark, and what comes with the agent the agent's own", async () => {
    const { asked, named, rows } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    press(named("Skills5"));
    // a plugin's, Claude Code's own, yours
    const marks = rows().map((row) => row.firstElementChild);
    expect(marks.map((mark) => mark?.className === "vf-header-agent")).toEqual([
      false,
      true,
      false,
    ]);
    expect(marks[0]?.innerHTML).not.toBe(marks[2]?.innerHTML);
  });

  it("a file says its folder after its name, and its place in the bubble, which breaks at its folders", async () => {
    const { asked, named, list, bubble } = await mount();
    const { parts = [], ...rest } = read("agent-context.valid");
    const path = "/Users/kai/.claude/house_rules.md";
    await asked[0]?.answer({
      ...rest,
      parts: parts.map((part) => ({
        ...part,
        rows: part.rows.map((row) => (row.of === "yours" ? { ...row, path } : row)),
      })),
    });
    press(named("Instructions3"));
    expect(list()[0]).toEqual(["CLAUDE.mdvibe-field", "13k"]);
    over(named("CLAUDE.mdyours"));
    await pass(90);
    expect(bubble()?.textContent).toBe(`${path}Double-click to open`);
    expect(piecesOf(bubble())).toEqual(["/", "Users/", "kai/", ".claude/", "house_rules.md"]);
  });

  it("a server says its tools in the bubble's place, one to a line, and how many it can't name", async () => {
    const { asked, named, bubble, card } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    press(named("MCP servers3"));
    over(named("vibefield56"));
    await pass(90);
    const says = () => [...(bubble()?.querySelectorAll("li") ?? [])].map((one) => one.textContent);
    expect(bubble()?.querySelector("header")?.textContent).toBe("vibefield56 tools · 635 tokens");
    expect(says()).toEqual(["canvas_list", "browser_open", "and 54 more"]);
    expect(piecesOf(bubble())).toEqual(["canvas_", "list", "browser_", "open"]);
    expect(named("vibefield56").getAttribute("aria-description")).toBe(
      "canvas_list, browser_open, and 54 more",
    );
    // the pointer goes from the row into it, to read on
    over(named("vibefield56"), "pointerout");
    over(bubble());
    await pass(1_000);
    expect(says()).toHaveLength(3);
    over(bubble(), "pointerout");
    await pass(120);
    expect(bubble()).toBeNull();
    expect(card()).not.toBeNull();
    // one skill is one
    press(card()?.querySelector("[data-header-back]"));
    press(named("Skills5"));
    over(named("Yours1"));
    await pass(90);
    expect(bubble()?.querySelector("header")?.textContent).toBe("Yours1 skill · 91 tokens");
    expect(says()).toEqual(["find-skills"]);
  });

  it("a list longer than its place fades at its foot, and the arrows read it to its end before they go on", async () => {
    const { asked, named, bubble } = await mount();
    laidLonger("vf-header-held", 500, 200);
    await asked[0]?.answer(read("agent-context.valid"));
    press(named("MCP servers3"));
    act(() => named("vibefield56").focus());
    await pass(90);
    const held = () => bubble()?.querySelector(".vf-header-held");
    expect(held()?.hasAttribute("data-overflow")).toBe(true);
    const walked = ["ArrowDown", "ArrowDown", "ArrowUp", "ArrowDown", "ArrowDown"].map((name) => {
      key(name);
      return [document.activeElement?.textContent, held()?.scrollTop];
    });
    expect(walked).toEqual([
      ["vibefield56635", 160],
      ["vibefield56635", 300],
      ["vibefield56635", 140],
      ["vibefield56635", 300],
      ["Claude Docs3470", 300],
    ]);
    // another's list begins at its own start
    await pass(90);
    expect(bubble()?.querySelector("b")?.textContent).toBe("Claude Docs");
    expect(held()?.scrollTop).toBe(0);
    key("ArrowUp");
    expect(document.activeElement).toBe(named("vibefield56"));
  });

  it("the card's own list fades where it is longer than its room, and a row it brings into view still speaks", async () => {
    const { asked, named, bubble, card } = await mount();
    laidLonger("vf-header-rows", 500, 200);
    await asked[0]?.answer(read("agent-context.valid"));
    const list = () => card()?.querySelector(".vf-header-rows");
    const scrolls = () => act(() => void list()?.dispatchEvent(new Event("scroll")));
    const whole = list();
    expect(whole?.hasAttribute("data-overflow")).toBe(true);
    press(named("Instructions3"));
    // what is opened begins at its own start
    expect(list()).not.toBe(whole);
    act(() => named("CLAUDE.mdyours").focus());
    await pass(60);
    scrolls();
    await pass(60);
    expect(bubble()).toBeNull();
    await pass(30);
    expect(bubble()?.textContent).toContain(".claude");
    // what stands goes as its row moves, and comes again where that rests
    scrolls();
    expect(bubble()).toBeNull();
    await pass(90);
    expect(bubble()?.textContent).toContain(".claude");
    // and never for a row that is gone
    press(card()?.querySelector("[data-header-back]"));
    scrolls();
    await pass(90);
    expect(bubble()).toBeNull();
  });

  it("where what is gone into gives no figures there is no bar, and its head says its tokens or how many it holds", async () => {
    const { asked, named, head, bar, card } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    // it turned from the total to its colours once, and has them when one comes back to it
    expect(bar()?.hasAttribute("data-from-total")).toBe(true);
    press(named("MCP servers3"));
    press(named("vibefield56"));
    expect(bar()).toBeNull();
    expect(head()).toBe("vibefield635 tokens");
    press(card()?.querySelector("[data-header-back]"));
    expect(bar()?.getAttribute("aria-label")).toBe("vibefield 635, Claude Docs 470");
    expect(bar()?.hasAttribute("data-from-total")).toBe(false);
    unmountHeaders();
    const of = await mount();
    const bare = read("agent-context.one-figure");
    await of.asked[0]?.answer(bare);
    press(of.named("Skills3"));
    expect(of.bar()).toBeNull();
    expect(of.head()).toBe("Skills1.1k tokens");
    expect(of.list()).toEqual([["Grok2"], ["Yours1"]]);
    press(of.named("Grok2"));
    expect(of.bar()).toBeNull();
    expect(of.head()).toBe("Grok2 skills");
    unmountHeaders();
    const uncounted = await mount();
    await uncounted.asked[0]?.answer({
      ...bare,
      parts: bare.parts
        ?.filter((part) => part.id === "skills")
        .map(({ tokens: _, ...rest }) => rest),
    });
    press(uncounted.named("Skills3"));
    expect(uncounted.head()).toBe("Skills3");
  });

  it("a part that goes while it is open leaves the whole window, and the keyboard in the card", async () => {
    const { asked, named, head, says, header, card } = await mount();
    const { parts = [], ...rest } = read("agent-context.valid");
    await asked[0]?.answer({ ...rest, parts });
    press(named("Skills5"));
    press(named("Yours1"));
    says({ usedPercent: 4 });
    await pass(2_000);
    await asked[1]?.answer({ ...rest, parts: parts.filter((part) => part.id !== "skills") });
    expect(head()).toContain("4%");
    expect(header.open()).toMatchObject({ card: "context", into: [] });
    expect(document.activeElement).toBe(named("System"));
    press(named("System"));
    says({ usedPercent: 5 });
    await pass(2_000);
    await asked[2]?.answer({ ...read("agent-context.total"), reason: "unread" });
    expect(head()).toContain("5%");
    expect(document.activeElement).toBe(card());
  });

  it("the row one comes back to stands in the middle of its own list, however far down it was", async () => {
    const { asked, named, card } = await mount();
    const { parts = [], ...rest } = read("agent-context.valid");
    const rows = Array.from({ length: 20 }, (_, at) => ({
      name: `source ${at}`,
      holds: [{ name: "a skill" }],
    }));
    await asked[0]?.answer({
      ...rest,
      parts: parts.map((part) => (part.id === "skills" ? { ...part, rows } : part)),
    });
    press(named("Skills5"));
    // a list from 100 to 400, its rows 34 tall
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      return this.className === "vf-header-rows"
        ? new DOMRect(0, 100, 340, 300)
        : new DOMRect(0, 100 + 34 * Number((this as HTMLElement).dataset.piece), 340, 34);
    });
    press(named("source 15"));
    press(card()?.querySelector("[data-header-back]"));
    expect(document.activeElement).toBe(named("source 15"));
    expect(card()?.querySelector(".vf-header-rows")?.scrollTop).toBe(627 - 250);
  });

  it("what a row says stands beside the card, and a list takes no more than its place", async () => {
    const { asked, named, bar, bubble } = await mount();
    await asked[0]?.answer(read("agent-context.valid"));
    // a deck of 900 by 600, the card in it, and anything of the card a row
    const box = (element: Element): DOMRect =>
      element.className === "vf-header-cards"
        ? new DOMRect(0, 0, 900, 600)
        : element.className === "vf-header-card"
          ? new DOMRect(95, 27, 340, 300)
          : new DOMRect(101, 160, 328, 32);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      return box(this);
    });
    for (const [of, side] of [
      ["offsetWidth", "width"],
      ["offsetHeight", "height"],
    ] as const) {
      vi.spyOn(HTMLElement.prototype, of, "get").mockImplementation(function (this: HTMLElement) {
        return box(this)[side];
      });
    }
    over(bar()?.querySelector(".vf-context-hatch"));
    await pass(90);
    expect(bubble()?.style.left).toBe("441px");
    press(named("MCP servers3"));
    over(named("vibefield56"));
    await pass(90);
    expect(bubble()?.style.left).toBe("443px");
    expect(bubble()?.style.getPropertyValue("--room-width")).toBe("449px");
    expect(bubble()?.style.getPropertyValue("--room-height")).toBe("584px");
  });
});

describe("what leads out of it", () => {
  const ways = () => ({ history: vi.fn(), settings: vi.fn(), spend: vi.fn() });
  const word = (card: HTMLElement | null) =>
    [...(card?.querySelectorAll(".vf-header-way") ?? [])].map((way) =>
      way.getAttribute("aria-label"),
    );

  it("is History at this conversation and the profile's page in Settings, and it closes behind", async () => {
    const lent = ways();
    const { card, button } = await mount({ profileSet: "work" }, lent);
    expect(word(card())).toEqual(["Open in History", "Settings"]);
    press(card()?.querySelector(".vf-header-way"));
    expect(lent.history).toHaveBeenCalledWith(expect.objectContaining({ runtimeRunId: "run-1" }));
    expect(card()).toBeNull();
    press(button("context"));
    press(card()?.querySelectorAll(".vf-header-way")[1]);
    expect(lent.settings).toHaveBeenCalledWith("work");
    expect(lent.spend).not.toHaveBeenCalled();
  });

  it("This Mac's profile for a run that names none, and no button for a way nobody lends", async () => {
    const lent = ways();
    const { card } = await mount({}, lent);
    press(card()?.querySelectorAll(".vf-header-way")[1]);
    expect(lent.settings).toHaveBeenCalledWith(NATIVE_PROFILE_SET_ID);
    unmountHeaders();
    expect(word((await mount({}, { settings: undefined })).card())).toEqual([]);
    unmountHeaders();
    // nothing is recorded of a run with no session yet
    expect(word((await mount({ native: "" }, lent)).card())).toEqual(["Settings"]);
  });
});

it("fieldd is asked by the run's id, and an answer this window can't read is a refusal", async () => {
  const request = vi.fn(async () => golden("agent-context.valid"));
  const port = headerPortOver({ request } as never);
  expect((await port.context("run-1")).parts).toHaveLength(5);
  expect(request).toHaveBeenCalledWith("agent.context", { runtimeRunId: "run-1" });
  request.mockResolvedValueOnce({ usedTokens: "many" });
  await expect(port.context("run-1")).rejects.toThrow();
});
