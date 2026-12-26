// @vitest-environment happy-dom
/**
 * SA-7 — a spark's chat over any view, drawn (DESIGN.md §8 "A spark's chat, over any view"; §9 "The sparks' row's
 * words"): its head, the name over the status word, then Pin or Unpin, Open in Chat and Minimize, and no star; what an
 * act answers in the status's place; and the thread's own body under it. What it looks like is the catalog's to show
 * (`SmallChatPreview`). What it does is `small-chat.test.tsx`'s.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_CATALOG, type AgentFieldRow, type SparkSummary } from "@vibefield/contracts";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SmallChatView, type SmallChatViewProps } from "../src/chat/SmallChatView";
import { pinsFullWords } from "../src/chat/spark-pins";
import { type SparkEntry, sparkEntriesOf } from "../src/chat/spark-status";
import { classRules } from "./css-class-rules";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AT = "2026-12-24T09:00:00.000Z";
const AGENT = AGENT_CATALOG[0];

const VELA_RECORD: SparkSummary = {
  id: "sp-vela0001",
  name: "Vela",
  face: { seed: 41 },
  agent: AGENT.id,
  profiles: ["this-mac"],
  thinksUnder: "this-mac",
  folder: "/f/Vela",
  createdAt: AT,
  updatedAt: AT,
  session: { runtimeRunId: "run-Vela", live: true },
};

/** Vela as Chat reads it, her own run's row on the board. */
function vela(over: Partial<AgentFieldRow> = {}): SparkEntry {
  const row: AgentFieldRow = {
    runtimeRunId: "run-Vela",
    spark: VELA_RECORD.id,
    revision: 1,
    kind: AGENT.id,
    label: AGENT.label,
    tier: "managed",
    device: "dev-1",
    status: "idle",
    statusSince: AT,
    stateChangedAt: AT,
    createdAt: AT,
    alive: true,
    blockers: [],
    ...over,
  };
  const [entry] = sparkEntriesOf([VELA_RECORD], [row]);
  if (entry === undefined) throw new Error("no spark");
  return entry;
}

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const nothing = (): void => undefined;

function draw(over: Partial<SmallChatViewProps> = {}): void {
  if (root === null) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  }
  const view: ReactElement = (
    <SmallChatView
      entry={vela()}
      pinned={false}
      says={null}
      onPin={nothing}
      onOpenInChat={nothing}
      onMinimize={nothing}
      flow={<div data-flow="">what was said</div>}
      items={[]}
      onAnswer={undefined}
      onShowAsk={undefined}
      cardRef={undefined}
      composer={<div data-composer="" />}
      {...over}
    />
  );
  act(() => root?.render(view));
}

const $ = (selector: string): HTMLElement => {
  const found = host?.querySelector<HTMLElement>(selector) ?? null;
  if (found === null) throw new Error(`nothing is ${selector}`);
  return found;
};
const words = (): string => $(".vf-small-chat-words").textContent ?? "";
const acts = (): HTMLButtonElement[] => [
  ...(host?.querySelectorAll<HTMLButtonElement>(".vf-small-chat-acts button") ?? []),
];
const names = (): (string | null)[] => acts().map((button) => button.getAttribute("aria-label"));
const pressAct = (name: string): void =>
  act(() => {
    acts()
      .find((button) => button.getAttribute("aria-label") === name)
      ?.click();
  });

const chatCss = (sheet: string): string =>
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/chat", sheet), "utf8");
const rule = (sheet: string, selector: string): ReadonlyMap<string, string> => {
  const found = classRules(sheet, chatCss(sheet)).find((each) => each.name === selector);
  if (found === undefined) throw new Error(`${sheet} has no ${selector}`);
  return found.declarations;
};

describe("the head", () => {
  it("says the spark's name over its status's word, the name the way to its profile", () => {
    draw();
    expect(words()).toBe("VelaReady");
    act(() => $(".vf-small-chat-words button").click());
    expect($('[role="dialog"]').getAttribute("aria-label")).toBe("Vela's profile");
  });

  it("says the word of a spark that needs you in the attention ink, and tells no reader what it only draws", () => {
    draw({
      entry: vela({ status: "blocked", blockers: [{ id: "q-1", kind: "question", since: AT }] }),
    });
    expect(words()).toBe("VelaAsking you");
    expect($(".vf-small-chat-status").dataset.tone).toBe("attention");
    expect($('[role="status"]').textContent).toBe("");
    draw();
    expect($(".vf-small-chat-status").dataset.tone).toBeUndefined();
  });

  it("ends in its three acts, each by its name, and wears no star: the one you pressed stands in the row", () => {
    const pressed = vi.fn<(name: string) => void>();
    draw({
      onPin: () => pressed("pin"),
      onOpenInChat: () => pressed("chat"),
      onMinimize: () => pressed("minimize"),
    });
    expect(names()).toEqual(["Pin", "Open in Chat", "Minimize"]);
    expect(acts().map((button) => button.title)).toEqual(names());
    for (const name of names()) pressAct(name ?? "");
    expect(pressed.mock.calls).toEqual([["pin"], ["chat"], ["minimize"]]);
    // the head's pictures are the three acts' and no other
    expect($(".vf-small-chat-head").querySelectorAll("svg, canvas")).toHaveLength(3);
  });

  it("turns Pin to Unpin, filled, while the spark is pinned", () => {
    draw({ pinned: true });
    expect(names()).toEqual(["Unpin", "Open in Chat", "Minimize"]);
    expect(acts().map((button) => button.dataset.on)).toEqual(["", undefined, undefined]);
  });

  it("draws no Pin where the window keeps no sparks to pin", () => {
    draw({ onPin: undefined });
    expect(names()).toEqual(["Open in Chat", "Minimize"]);
  });

  it("says what an act came to in the status's place, to a reader too, until the next one", () => {
    draw();
    // the place a reader listens to stands before the words come, or they are never heard
    const heard = $('[role="status"]');
    draw({ says: pinsFullWords("Vela") });
    expect(words()).toBe("VelaFive sparks are pinned. Unpin one to pin Vela.");
    expect($('[role="status"]')).toBe(heard);
    expect(heard.textContent).toBe("Five sparks are pinned. Unpin one to pin Vela.");
    expect($(".vf-small-chat-status").dataset.tone).toBe("attention");
    // cut where the head has no room, and whole under the pointer
    expect($(".vf-small-chat-status").title).toBe("Five sparks are pinned. Unpin one to pin Vela.");
    draw();
    expect(words()).toBe("VelaReady");
    expect(heard.textContent).toBe("");
  });

  it("takes no focus with a pointer's press on an act, so the message keeps the caret", () => {
    draw({ composer: <input data-composer="" /> });
    act(() => $("[data-composer]").focus());
    for (const button of acts()) {
      const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      act(() => {
        button.dispatchEvent(press);
      });
      expect(press.defaultPrevented, button.title).toBe(true);
    }
    // the keyboard reaches each one all the same
    for (const button of acts()) expect(button.tabIndex, button.title).toBe(0);
  });

  it("holds the profile's card whole: hung from its words, cut by nothing", () => {
    expect(rule("small-chat.css", ".vf-small-chat-words").get("position")).toBe("relative");
    for (const box of [".vf-small-chat", ".vf-small-chat-head", ".vf-small-chat-words"])
      expect(
        [...rule("small-chat.css", box).keys()].filter((property) =>
          property.startsWith("overflow"),
        ),
        box,
      ).toEqual([]);
  });

  it("cuts a long word along its line alone, never the marks over it", () => {
    // the sentence holds the spark's name. With its line's own height for a box, a Thai one loses its tone marks and is
    // another word: "น้ำ", water, reads "นำ", to lead
    const status = rule("small-chat.css", ".vf-small-chat-status");
    expect(status.get("overflow-x")).toBe("clip");
    expect(status.get("text-overflow")).toBe("ellipsis");
    expect([...status.keys()].filter((property) => property.startsWith("overflow"))).toEqual([
      "overflow-x",
    ]);
  });
});

describe("under the head", () => {
  it("stands the thread's own body: the conversation, then its foot with the message field", () => {
    draw();
    const chat = $(".vf-small-chat");
    expect([...chat.children].map((child) => child.className || child.tagName)).toEqual([
      "vf-small-chat-head",
      "DIV",
      "vf-chat-foot",
    ]);
    expect(chat.children[1]?.textContent).toBe("what was said");
    expect($(".vf-chat-foot").querySelector("[data-composer]")).not.toBeNull();
  });
});

describe('its own sizes in 440 (DESIGN.md §8 "A spark\'s chat, over any view")', () => {
  let sheet: HTMLStyleElement | null = null;
  afterEach(() => {
    sheet?.remove();
    sheet = null;
  });
  /** What the page gives the element at `selector` of each property, with the chat's own sheet in it. */
  const given = (selector: string, ...properties: string[]): string[] => {
    if (sheet === null) {
      sheet = document.createElement("style");
      sheet.textContent = chatCss("small-chat.css");
      document.head.append(sheet);
    }
    const style = getComputedStyle($(selector));
    return properties.map((property) => style.getPropertyValue(property));
  };

  it("stands a head of 52, its three acts 28 wide and 4 apart, and fills a pinned spark's pin", () => {
    draw({ pinned: true });
    expect(given(".vf-small-chat-head", "height")).toEqual(["52px"]);
    expect(given(".vf-small-chat-acts", "display", "gap")).toEqual(["flex", "4px"]);
    for (const { title } of acts())
      expect(given(`[title="${title}"]`, "width", "height"), title).toEqual(["28px", "28px"]);
    expect(given('[title="Unpin"] path', "fill")).toEqual(["currentColor"]);
    expect(given('[title="Minimize"] path', "fill")).not.toEqual(["currentColor"]);
  });

  it("draws the product's ring around an act the keyboard is on", () => {
    expect(chatCss("small-chat.css")).toMatch(
      /^\.vf-small-chat-act:focus-visible \{\s*outline: 2px solid var\(--vf-select\);/mu,
    );
  });

  it("scrolls @'s list under the head in a low window, takes a long starter to a second line, and pads the conversation in its own scroll", () => {
    draw({
      flow: (
        <div className="vf-chat-flow vf-chat-conv">
          <button type="button" className="vf-ui-button vf-chat-starter" />
        </div>
      ),
      composer: <div className="vf-chat-at" />,
    });
    expect(given(".vf-chat-at", "max-height", "overflow-y")).toEqual([
      "calc(100cqh - 128px)",
      "auto",
    ]);
    expect(given(".vf-chat-starter", "white-space", "height", "min-height")).toEqual([
      "normal",
      "auto",
      "34px",
    ]);
    // the conversation reads its padding from the token, and scrolls inside it
    expect(given(".vf-chat-conv", "padding-left", "--tr-conv-pad")).toEqual([
      "0px",
      "4px 20px 14px",
    ]);
    // and fades out over 14 under the head, which draws no line; the composer stands 12 in and 12 over the chat's foot
    expect(chatCss("small-chat.css")).toContain(
      "mask-image: linear-gradient(transparent, black 14px);",
    );
    expect(given(".vf-chat-foot", "width", "margin-bottom")).toEqual(["calc(100% - 24px)", "12px"]);
  });
});
