// @vitest-environment happy-dom

/**
 * HB-D1…HB-D4 (a), ruled 2026-12-17 — THE CONVERSATION'S FOOT (DESIGN.md §8 "History", the conversation's foot;
 * `HistoryFoot.tsx`): the row ④ wears as the session's Godview pane wears it.
 *
 *   1. the middle (HB-D2 (a)): Godview with the hop badge while it runs here, Resume once it has ended, the reason
 *      in the act's place when neither
 *   2. the right (HB-D4 (a)): the objects the session's run holds, from the window's at-work feed, as a pane's; none
 *      while it does not run here; read off the desk in a part of its own (`HistoryFootHeld.tsx`), which History's
 *      own code loads only while the session runs here
 *   3. its sheet: the piles on the measure's edges 14 up, the act 12 up in the middle, in tokens
 *
 * What it made (the left) is session-stack.test's; which session gets which foot is history-host.test's; the room's
 * slot (R12) is room-host-inputs.test's.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ObjectPresence } from "@vibefield/contracts";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { publishPresence } from "../src/field/desk/agent/presence-store";
import {
  HISTORY_FOOT_PX,
  HISTORY_FOOT_WORDS,
  HistoryFoot,
  type HistoryFootAct,
  type HistoryFootProps,
} from "../src/history/HistoryFoot";

const showOnDesk = vi.hoisted(() => vi.fn(async (_place: { docId: string; key: string }) => true));
vi.mock("../src/field/desk/look-at-object", () => ({ showOnDesk }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CSS = readFileSync(join(PACKAGE_ROOT, "src/history/history-foot.css"), "utf8");

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  publishPresence([]);
  showOnDesk.mockClear();
});

function mount(element: ReactElement): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(element));
  return container;
}

/** A foot whose session runs here loads what it holds (`HistoryFootHeld.tsx`) as a part of its own: mount it, then
 * let that part land. */
async function mountRunning(element: ReactElement): Promise<HTMLDivElement> {
  const el = mount(element);
  await settleHeld();
  return el;
}

async function settleHeld(): Promise<void> {
  await act(async () => {
    await import("../src/history/HistoryFootHeld");
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const foot = (props: Partial<HistoryFootProps>): ReactElement => (
  <HistoryFoot act={null} made={null} run={undefined} door={null} {...props} />
);

const RUN = "run-here";

const row = (
  ref: string,
  run: string,
  state: ObjectPresence["agents"][number]["state"],
  since = 0,
) =>
  ({
    ref,
    docId: "doc-1",
    key: `key-${ref}`,
    agents: [{ run, handle: "Claude Code", agent: "claude", state, since }],
  }) as ObjectPresence;

// ── 1. the middle ───────────────────────────────────────────────────────────────────────────────

describe("the middle: the way back into the session, or why there is none (HB-D2 (a))", () => {
  it("is Godview, Godview's glyph wearing the hop badge, while it runs here; pressed, it goes there", () => {
    const onPress = vi.fn();
    const el = mount(foot({ act: { kind: "jump", onPress } }));
    const group = el.querySelector(".vf-history-foot");
    expect(group?.getAttribute("role")).toBe("group");
    expect(group?.getAttribute("aria-label")).toBe(HISTORY_FOOT_WORDS.group);
    const go = el.querySelector<HTMLButtonElement>('.vf-history-foot__go[data-act="jump"]');
    expect(go?.textContent).toBe("Godview");
    expect(go?.getAttribute("aria-label")).toBe("Jump to this session in Godview");
    expect(go?.getAttribute("title")).toBe("Jump to this session in Godview");
    const glyph = go?.querySelector("svg");
    expect(glyph?.getAttribute("data-glyph")).toBe("session");
    expect(glyph?.getAttribute("data-badge")).toBe("hop");
    expect(glyph?.getAttribute("width")).toBe("16");
    act(() => go?.click());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("is Resume once it has ended, with no badge", () => {
    const onPress = vi.fn();
    const el = mount(foot({ act: { kind: "resume", onPress } }));
    const go = el.querySelector<HTMLButtonElement>('.vf-history-foot__go[data-act="resume"]');
    expect(go?.textContent).toBe("Resume");
    expect(go?.getAttribute("aria-label")).toBe("Resume this session");
    expect(go?.querySelector("svg")?.getAttribute("data-glyph")).toBe("resume");
    expect(go?.querySelector("svg")?.hasAttribute("data-badge")).toBe(false);
    act(() => go?.click());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["folder missing", "Folder missing"],
    ["ran on Studio", "Ran on Studio"],
    ["Studio is asleep", "Studio is asleep"],
  ])(
    "is the reason, quiet, in the act's place when neither: the row's %j as a sentence of its own",
    (reason, said) => {
      const why: HistoryFootAct = { kind: "reason", reasons: [reason] };
      const el = mount(foot({ act: why }));
      expect(el.querySelector(".vf-history-foot__go")).toBeNull();
      expect(el.querySelector(".vf-history-foot__act .vf-history-foot__reason")?.textContent).toBe(
        said,
      );
    },
  );

  it("says every missing thing of a stale conversation, each a sentence of its own, and offers nothing", () => {
    const stale: HistoryFootAct = {
      kind: "reason",
      reasons: ["folder missing", "agent session missing"],
    };
    const el = mount(foot({ act: stale }));
    expect(
      [...el.querySelectorAll(".vf-history-foot__act .vf-history-foot__reason")].map(
        (said) => said.textContent,
      ),
    ).toEqual(["Folder missing", "Agent session missing"]);
    expect(el.querySelector(".vf-history-foot button")).toBeNull();
  });

  it("stands nothing in the middle for a session the model does not hold", () => {
    const el = mount(foot({ act: null }));
    expect(el.querySelector(".vf-history-foot__act")).toBeNull();
  });
});

// ── 2. the right ────────────────────────────────────────────────────────────────────────────────

describe("the right: what the session holds, while it runs here (HB-D4 (a))", () => {
  it("wears its run's objects from the window's at-work feed, first held first, never another run's", async () => {
    publishPresence([
      row("vf:obj/note0001", RUN, "reading", 20),
      row("vf:obj/page0001", RUN, "needs-you", 10),
      row("vf:obj/other001", "run-else", "acting"),
    ]);
    const el = await mountRunning(foot({ act: { kind: "jump", onPress: vi.fn() }, run: RUN }));
    const stickers = [...el.querySelectorAll(".vf-history-foot .vf-pane-sticker")];
    expect(stickers.map((one) => one.getAttribute("data-state"))).toEqual(["needs", "reading"]);
  });

  it("follows the feed as it moves, and past three wears the first two and a count", async () => {
    const el = await mountRunning(foot({ run: RUN }));
    expect(el.querySelector(".vf-pane-stickers")).toBeNull();
    act(() =>
      publishPresence(
        ["a", "b", "c", "d"].map((x, i) => row(`vf:obj/${x}0000001`, RUN, "open", i)),
      ),
    );
    expect(el.querySelectorAll(".vf-pane-sticker[data-state]")).toHaveLength(2);
    expect(el.querySelector(".vf-pane-sticker--more")?.textContent).toBe("+2");
  });

  it("stands nothing on the right while the session does not run here, whatever the feed holds", () => {
    publishPresence([row("vf:obj/note0001", RUN, "acting")]);
    const el = mount(foot({ act: { kind: "resume", onPress: vi.fn() }, run: undefined }));
    expect(el.querySelector(".vf-pane-stickers")).toBeNull();
  });

  it("takes a sticker's click to the object on the desk, as a pane's does", async () => {
    publishPresence([row("vf:obj/note0001", RUN, "open")]);
    const el = await mountRunning(foot({ run: RUN }));
    act(() => el.querySelector<HTMLButtonElement>(".vf-pane-sticker")?.click());
    expect(showOnDesk).toHaveBeenCalledTimes(1);
    expect(showOnDesk.mock.calls[0]?.[0]).toMatchObject({
      docId: "doc-1",
      key: "key-vf:obj/note0001",
    });
  });

  it("asks the window's door for the kinds' art once it has a run, and not before", async () => {
    const request = vi.fn(async () => ({ stickers: [] }));
    const door = { request };
    const el = mount(foot({ door }));
    expect(request).not.toHaveBeenCalled();
    await act(async () => {
      root?.render(foot({ door, run: RUN }));
    });
    await settleHeld();
    expect(el.querySelector(".vf-history-foot")).not.toBeNull();
    expect(request).toHaveBeenCalledWith("plugins.stickers", {});
  });

  it("reads the desk in a part of its own, loaded only while the session runs here: History's own code loads none", () => {
    const valueImports = (file: string): string[] =>
      [
        ...readFileSync(join(PACKAGE_ROOT, "src/history", file), "utf8").matchAll(
          /^import(?!\s+type\s)(?:[^;]*?\sfrom\s+)?"([^"]+)";/gmu,
        ),
      ].map((match) => match[1] ?? "");
    const desk = /\/field\/desk\/|@vibecook\/ice|\/PaneToolStickers$/u;
    expect(valueImports("HistoryFoot.tsx").filter((path) => desk.test(path))).toEqual([]);
    expect(valueImports("HistoryFootHeld.tsx").filter((path) => desk.test(path))).toEqual([
      "../field/desk/agent/presence-store",
      "../field/desk/desk-door",
      "../field/desk/look-at-object",
      "../godview/pane-stickers/PaneToolStickers",
    ]);
    expect(readFileSync(join(PACKAGE_ROOT, "src/history/HistoryFoot.tsx"), "utf8")).toContain(
      'import("./HistoryFootHeld")',
    );
  });
});

// ── 3. the sheet ────────────────────────────────────────────────────────────────────────────────

const rules = CSS.replace(/\/\*[\s\S]*?\*\//gu, "");
const rule = (selector: string): string => {
  const at = rules.indexOf(`\n${selector} {`);
  return at < 0 ? "" : rules.slice(at, rules.indexOf("\n}", at));
};

describe("the foot's form (history-foot.css; tokens only)", () => {
  it("is 42 tall in the room, its piles 14 up on the measure's edges and its act 12 up in the middle", () => {
    expect(HISTORY_FOOT_PX).toBe(42);
    expect(rule(".vf-history-foot .vf-session-stack")).toMatch(/left: 0;\s*bottom: 14px;/u);
    expect(rule(".vf-history-foot .vf-pane-stickers")).toMatch(/right: 0;\s*bottom: 14px;/u);
    const middle = rule(".vf-history-foot__act");
    // a stale conversation's reasons stand 14 apart
    expect(middle).toContain("gap: 14px;");
    expect(middle).toContain("left: 50%;");
    expect(middle).toContain("bottom: 12px;");
    expect(middle).toContain("transform: translateX(-50%);");
    expect(middle).toContain("pointer-events: auto;");
  });

  it("widens about the middle to 320 where the measure is narrower, never nearer than 12 to the column's sides", () => {
    expect(rule(".vf-history-foot")).toContain(
      "margin-inline: max(calc(12px - (100cqw - 100%) / 2), min(0px, calc((100% - 320px) / 2)));",
    );
  });

  it("draws the act as the session act on the floating controls' glass: 28 tall, 12 in, the word 12.5/500, its glyph then 6", () => {
    const go = rule(".vf-history-foot .vf-ui-button.vf-history-foot__go");
    for (const line of [
      "height: 28px;",
      "gap: 6px;",
      "padding: 0 12px;",
      "border-radius: 14px;",
      "background: var(--vf-chrome-surface);",
      "var(--vf-shadow-island);",
      "font-size: 12.5px;",
      "font-weight: 500;",
    ])
      expect(go).toContain(line);
    // painted, never a frost over the desk (DK-15)
    expect(rules).not.toMatch(/backdrop-filter/u);
  });

  it("says the piles' words in History's own capsule, and names no colour", () => {
    const chip = rule(
      ".vf-history-foot .vf-session-stack__chip,\n.vf-history-foot .vf-pane-sticker-chip",
    );
    expect(chip).toContain("background: var(--vf-chrome-solid);");
    expect(chip).toContain("font: 500 11px / 18px var(--vf-font-sans);");
    expect(CSS).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/iu);
  });
});
