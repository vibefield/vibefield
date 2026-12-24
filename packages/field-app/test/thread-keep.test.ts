/**
 * SA-7 (2026-12-24) — WHAT A THREAD KEEPS, and its Wake over it (`chat/thread-keep.ts`, `chat/thread-acts.ts`; DESIGN.md
 * §8 "Chat's thread", "Chat's composer"). A spark has one thread wherever it is drawn, so the message being written, the
 * act that runs in it and what was asked of it are held once for the window. Send and the starters over the same store
 * are held where they are pressed (`chat-view`, `chat-composer`, `chat-thread-items`).
 */
import type { SparkSummary } from "@vibefield/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { type AgentChip, type DraftPart, draftAfterSend } from "../src/chat/composer-draft";
import type { SparkOpener } from "../src/chat/sparks-feed";
import { wakeThread } from "../src/chat/thread-acts";
import {
  askWhole,
  freeThread,
  holdThread,
  parkDraft,
  resetThreadKeepForTest,
  type ThreadKept,
  useThreadKept,
} from "../src/chat/thread-keep";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VELA = "sp-vela0001";
const LYRA = "sp-lyra0001";

let roots: Root[] = [];

afterEach(() => {
  act(() => {
    for (const root of roots) root.unmount();
  });
  roots = [];
  resetThreadKeepForTest();
});

/** A place `spark`'s thread is drawn in: what it reads at each draw, the last one last. */
function place(spark: string): ThreadKept[] {
  const drawn: ThreadKept[] = [];
  function Place() {
    drawn.push(useThreadKept(spark));
    return null;
  }
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() => root.render(createElement(Place)));
  return drawn;
}

const words = (text: string): readonly DraftPart[] => [{ kind: "text", text }];
const textOf = (parts: readonly DraftPart[] | undefined): string =>
  (parts ?? []).map((part) => (part.kind === "text" ? part.text : "@")).join("");

describe("the message being written", () => {
  it("is the very one its composer parked, in every place the thread is drawn, and still there when none is", () => {
    const chat = place(VELA);
    const written = words("carry it over");
    act(() => parkDraft(VELA, written));
    // a composer follows any draft it did not park itself: a copy would redraw it under the caret at each key
    expect(chat.at(-1)?.draft).toBe(written);
    expect(place(VELA).at(-1)?.draft).toBe(written);
    act(() => {
      for (const root of roots) root.unmount();
    });
    roots = [];
    expect(place(VELA).at(-1)?.draft).toBe(written);
  });

  it("is changed by other words and by another chip, never by the same message parked again", () => {
    const chat = place(VELA);
    const agent: AgentChip = {
      id: "chip-1",
      kind: "agent",
      agent: "claude",
      label: "Claude Code",
      profile: { id: "this-mac", name: "This Mac" },
      named: false,
      model: null,
    };
    const asking = (chip: AgentChip): readonly DraftPart[] => [
      { kind: "text", text: "ask " },
      { kind: "chip", chip },
    ];
    const written = asking(agent);
    act(() => parkDraft(VELA, written));
    const drawn = chat.length;
    // a composer drawn for the thread parks a copy of what it was handed: nothing is new, and nothing is drawn again
    act(() => parkDraft(VELA, asking(agent)));
    expect(chat).toHaveLength(drawn);
    expect(chat.at(-1)?.draft).toBe(written);
    // its model chosen, the chip is another
    const chosen = asking({ ...agent, named: true });
    act(() => parkDraft(VELA, chosen));
    expect(chat.at(-1)?.draft).toBe(chosen);
  });

  it("loses only what a send took: what was typed while it ran stays", () => {
    const chat = place(VELA);
    const sent = words("start two agents");
    act(() => parkDraft(VELA, sent));
    act(() => parkDraft(VELA, words("start two agents and watch them")));
    // the send is queued now: it clears the draft as the thread holds it, not as it stood at the press
    act(() => parkDraft(VELA, (now) => draftAfterSend(sent, now)));
    expect(textOf(chat.at(-1)?.draft)).toBe("and watch them");
  });

  it("draws nothing again for a change in another thread", () => {
    const chat = place(VELA);
    act(() => {
      parkDraft(LYRA, words("hers"));
      askWhole(LYRA);
      holdThread(LYRA);
    });
    expect(chat).toHaveLength(1);
    expect(place(LYRA).at(-1)).toMatchObject({ whole: true, held: true });
  });
});

describe("one act at a time into a thread", () => {
  it("turns a second away until the first lets go, whatever another thread is doing", () => {
    expect(holdThread(VELA)).toBe(true);
    expect(holdThread(VELA)).toBe(false);
    expect(holdThread(LYRA)).toBe(true);
    freeThread(LYRA);
    expect(holdThread(VELA)).toBe(false);
    freeThread(VELA);
    expect(holdThread(VELA)).toBe(true);
  });

  it("asks for a wake once however often it is pressed, and a refusal is its own thread's until its next one", async () => {
    const [vela, lyra] = [place(VELA), place(LYRA)];
    const asked: string[] = [];
    let answer: (refusal: string | null) => void = () => undefined;
    const open: SparkOpener = (spark) => {
      asked.push(spark);
      return new Promise((resolve, reject) => {
        answer = (refusal) =>
          refusal === null ? resolve({} as SparkSummary) : reject(new Error(refusal));
      });
    };
    const settle = (refusal: string | null) => act(async () => answer(refusal));

    act(() => {
      void wakeThread(VELA, open);
      void wakeThread(VELA, open);
    });
    expect(asked).toEqual([VELA]);
    expect(vela.at(-1)).toMatchObject({ held: true, act: { state: "busy" } });
    await settle("no agent profile");
    expect(vela.at(-1)).toMatchObject({
      held: false,
      act: { state: "refused", reason: "no agent profile" },
    });

    // Lyra wakes: what Vela's Wake came to still stands in hers, and Lyra's says nothing of it
    act(() => void wakeThread(LYRA, open));
    expect(lyra.at(-1)?.act).toEqual({ state: "busy" });
    await settle(null);
    expect(lyra.at(-1)).toMatchObject({ held: false, act: { state: "idle" } });
    expect(vela.at(-1)?.act).toEqual({ state: "refused", reason: "no agent profile" });

    // pressed again, the refusal goes
    act(() => void wakeThread(VELA, open));
    expect(vela.at(-1)?.act).toEqual({ state: "busy" });
    await settle(null);
    expect(vela.at(-1)?.act).toEqual({ state: "idle" });
  });
});
