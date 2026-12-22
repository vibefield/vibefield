// @vitest-environment happy-dom
/** A FILE THE CONTEXT CARD NAMES (DESIGN.md §8 "The pane header's cards"): opened from its row, in the viewer, over the card. */
import type { AgentContextResult } from "@vibefield/contracts";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { headerPortOver } from "../src/godview/pane-header/header-port";
import { createPaneHeader } from "../src/godview/pane-header/header-store";
import {
  type DeckFacts,
  golden,
  headerRun,
  mountPaneHeader,
  quietPort,
  StillResizeObserver,
  scriptedChrome,
  unmountHeaders,
} from "./pane-header-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await import("../src/history/HistoryRoomView");
}, 60_000);
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
  vi.useFakeTimers();
});
afterEach(() => {
  unmountHeaders();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Lets time pass, and then a turn for what that drew: the dialog listens for a press outside it from the turn after. */
const pass = async (ms = 0): Promise<void> => {
  for (const turn of [ms, 1]) await act(() => vi.advanceTimersByTimeAsync(turn));
};
const viewer = () => document.querySelector<HTMLElement>("body > .vf-file-layer [role=dialog]");
const fire = async (at: Element | null | undefined, event: Event): Promise<void> => {
  act(() => void at?.dispatchEvent(event));
  await pass();
};
/** A press, the first or the second of a double-click: which it is, the browser says by the time and the place alone. */
const press = async (at: Element, detail: 1 | 2): Promise<void> => {
  for (const type of detail === 1 ? ["click"] : ["click", "dblclick"]) {
    await fire(at, new MouseEvent(type, { bubbles: true, cancelable: true, detail }));
  }
};
const twice = async (at: Element): Promise<void> => {
  await press(at, 1);
  await press(at, 2);
};
const key = (name: string): Promise<void> =>
  fire(
    document.activeElement,
    new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
  );

const SKILL = "/Users/kai/.claude/skills/find-skills/SKILL.md";
/** The golden's answer, with the file of the person's own skill. */
const answer = (): AgentContextResult => {
  const { parts, ...rest } = golden("agent-context.valid") as AgentContextResult;
  const holds = [{ name: "find-skills", path: SKILL }];
  return {
    ...rest,
    parts: parts?.map((part) => ({
      ...part,
      rows: part.rows.map((row) => (row.name === "Yours" ? { ...row, holds } : row)),
    })),
  };
};

/** The card open at the agent's instructions, or at what else is said, over a deck of one pane. */
async function mount(into: readonly string[] = ["instructions"]) {
  const run = headerRun();
  const read = vi.fn(async (_file: { path: string | null }, _signal: AbortSignal) =>
    new TextEncoder().encode("Say hello."),
  );
  const header = createPaneHeader({
    ...quietPort(),
    context: async () => answer(),
    files: { read },
  });
  header.follow(scriptedChrome(run));
  const deck = mountPaneHeader(header, run);
  act(() => deck.button("context")?.click());
  await pass();
  for (const step of into) act(() => header.enter(step));
  const rows = () => [...(deck.card()?.querySelectorAll<HTMLElement>("[data-header-row]") ?? [])];
  const [row] = rows();
  if (row === undefined) throw new Error("no row stands");
  act(() => row.focus());
  await pass(200);
  return {
    ...deck,
    run,
    read,
    header,
    rows,
    row,
    render: (facts: DeckFacts) => deck.render(run, facts),
  };
}

it.each([
  ["an instruction file", ["instructions"], "/Users/kai/code/vibe-field/CLAUDE.md"],
  ["a skill, one step further in,", ["skills", "Yours"], SKILL],
])("%s opens at a double-click on its row, over the card", async (_what, into, path) => {
  const { row, read, card } = await mount(into);
  // the first press was on what brought the row here
  await press(row, 2);
  expect(viewer()).toBeNull();
  await press(row, 1);
  expect(viewer()).toBeNull();

  await press(row, 2);
  expect(viewer()?.textContent).toContain(path.split("/").at(-1));
  expect(viewer()?.textContent).toContain("Say hello.");
  expect(read.mock.calls.map(([file]) => file.path)).toEqual([path]);
  expect(card()?.contains(row)).toBe(true);
});

it("has the keyboard until it closes, and then it is the row's again", async () => {
  const { row, card, rows, input, heard } = await mount();
  await key("Enter");
  expect(viewer()?.contains(document.activeElement)).toBe(true);
  await key("ArrowDown");
  expect(viewer()?.contains(document.activeElement)).toBe(true);

  await key("Escape");
  expect(viewer()).toBeNull();
  expect(card()?.contains(row)).toBe(true);
  expect(rows().indexOf(document.activeElement as HTMLElement)).toBe(0);
  expect(heard).toEqual([]);

  // and the card hears its own keys again
  await key("Escape");
  await key("Escape");
  expect(card()).toBeNull();
  expect(document.activeElement).toBe(input);
});

it("takes a press outside it for itself: the card stays", async () => {
  const { row, card } = await mount();
  await twice(row);
  expect(viewer()).not.toBeNull();
  for (const type of ["pointerdown", "click"]) {
    await fire(
      document.querySelector("[data-ah-fileview]"),
      new MouseEvent(type, { bubbles: true }),
    );
  }
  expect(viewer()).toBeNull();
  expect(card()?.contains(row)).toBe(true);
});

it("goes with its card", async () => {
  const { row, render } = await mount();
  await twice(row);
  expect(viewer()).not.toBeNull();
  render({ active: false });
  await pass();
  expect(viewer()).toBeNull();
});

it("says how in the bubble's last line, and opens nothing where no file is named", async () => {
  const { row, header, rows } = await mount();
  const bubble = () => document.querySelector("[role=tooltip]");
  expect(bubble()?.textContent).toBe("/Users/kai/code/vibe-field/CLAUDE.mdDouble-click to open");
  expect(row.getAttribute("aria-description")).toBe("/Users/kai/code/vibe-field/CLAUDE.md");

  act(() => header.back());
  act(() => header.enter("mcp"));
  act(() => rows()[0]?.focus());
  await pass(200);
  expect(bubble()?.textContent).not.toContain("Double-click");
  await twice(rows()[0] as HTMLElement);
  await key("Enter");
  expect(viewer()).toBeNull();
});

it("is read through fieldd's files door", async () => {
  vi.useRealTimers();
  const request = vi.fn(async () => ({ roots: [], clipped: false }));
  const { files } = headerPortOver({ request } as never);
  const path = "/Volumes/other/CLAUDE.md";
  await expect(
    files.read({ key: path, name: "CLAUDE.md", path, size: -1 }, new AbortController().signal),
  ).rejects.toThrow("VibeField can't open files in this folder.");
  expect(request).toHaveBeenCalledWith("workspace.roots", {});
});
