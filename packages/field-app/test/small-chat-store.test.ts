// @vitest-environment happy-dom
/**
 * SA-6 (2026-12-24) — WHICH SPARK'S CHAT STANDS OVER THE WINDOW (frame/sparks/small-chat.ts; DESIGN.md §8 "A spark's
 * chat"): one at a time. A press on a star opens it, the same star folds it, another swaps it, and once Chat has taken
 * the thread nothing stands. The row reads it here, and so does Chat's own view, in its render.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { StarBox } from "../src/frame/spark-chat-door";
import {
  foldSmallChat,
  letGoSmallChat,
  openSmallChat,
  resetSmallChatForTest,
  type SmallChatNow,
  smallChatNow,
  smallChatOpenings,
  useSmallChat,
} from "../src/frame/sparks/small-chat";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VELA = "sp-vela0001";
const LYRA = "sp-lyra0001";
/** Where a star stood as it was pressed: in the row, and in a pane's header. */
const IN_THE_ROW: StarBox = { x: 1229, y: 13, width: 30, height: 30 };
const IN_A_PANE: StarBox = { x: 412, y: 220, width: 18, height: 18 };

/** Every value a reader in React has drawn, in order: what the row and Chat's view would each have been handed. */
function reader(): { readonly drawn: readonly (SmallChatNow | null)[]; leave(): void } {
  const drawn: (SmallChatNow | null)[] = [];
  function Reader(): null {
    drawn.push(useSmallChat());
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Reader)));
  return { drawn, leave: () => act(() => root.unmount()) };
}

afterEach(() => resetSmallChatForTest());

describe("which spark's chat stands", () => {
  it("nothing stands until a star is pressed; then its spark's chat, open, from where the star was", () => {
    expect(smallChatNow()).toBeNull();
    openSmallChat(VELA, IN_A_PANE);
    expect(smallChatNow()).toMatchObject({ spark: VELA, open: true, from: IN_A_PANE });
  });

  it("the same star folds it, and the thread is still that spark's; pressed again it opens from the new place", () => {
    openSmallChat(VELA, IN_A_PANE);
    openSmallChat(VELA, IN_THE_ROW);
    // folded: the half-written message stays where it is, so the store still names the spark
    expect(smallChatNow()).toMatchObject({ spark: VELA, open: false });
    openSmallChat(VELA, IN_THE_ROW);
    expect(smallChatNow()).toMatchObject({ spark: VELA, open: true, from: IN_THE_ROW });
  });

  it("another star swaps it in place: one change, from one spark open to the other", () => {
    openSmallChat(VELA, IN_THE_ROW);
    const { drawn, leave } = reader();
    act(() => openSmallChat(LYRA, IN_A_PANE));
    leave();
    expect(drawn.map((now) => [now?.spark, now?.open])).toEqual([
      [VELA, true],
      [LYRA, true],
    ]);
    expect(smallChatNow()?.from).toEqual(IN_A_PANE);
  });

  it("a key opens it from no place on the screen", () => {
    openSmallChat(VELA, null);
    expect(smallChatNow()).toMatchObject({ spark: VELA, open: true, from: null });
  });

  it("it is counted at each opening and at nothing else, so the draft takes the caret once an opening", () => {
    const counts: (number | undefined)[] = [];
    const read = (): void => void counts.push(smallChatNow()?.seq);
    openSmallChat(VELA, IN_THE_ROW);
    read(); // opened
    foldSmallChat();
    read(); // folded: the same count
    openSmallChat(VELA, IN_THE_ROW);
    read(); // opened again
    openSmallChat(LYRA, IN_THE_ROW);
    read(); // another's
    letGoSmallChat();
    openSmallChat(LYRA, IN_THE_ROW);
    read(); // after nothing stood: a count no opening had before
    const [opened, folded, again, another, afterNothing] = counts as [
      number,
      number,
      number,
      number,
      number,
    ];
    expect(folded).toBe(opened);
    expect(again).toBeGreaterThan(folded);
    expect(another).toBeGreaterThan(again);
    expect(afterNothing).toBeGreaterThan(another);
  });

  it("asked for from under something that folded for it, an open one stays, and is counted: the draft takes the caret", () => {
    openSmallChat(VELA, IN_THE_ROW);
    const opened = smallChatNow()?.seq ?? 0;
    openSmallChat(VELA, null, true);
    expect(smallChatNow()).toMatchObject({ spark: VELA, open: true });
    expect(smallChatNow()?.seq).toBeGreaterThan(opened);
    // with nothing over it the same press folds it
    openSmallChat(VELA, null, false);
    expect(smallChatNow()).toMatchObject({ spark: VELA, open: false });
  });

  it("let go, nothing stands: neither open nor folded", () => {
    openSmallChat(VELA, IN_THE_ROW);
    letGoSmallChat();
    expect(smallChatNow()).toBeNull();
    openSmallChat(VELA, IN_THE_ROW);
    foldSmallChat();
    letGoSmallChat();
    expect(smallChatNow()).toBeNull();
  });

  it("the count can be read while nothing stands too", () => {
    const before = smallChatOpenings();
    openSmallChat(VELA, IN_THE_ROW);
    expect(smallChatOpenings()).toBe(before + 1);
    foldSmallChat();
    letGoSmallChat();
    expect(smallChatOpenings()).toBe(before + 1);
  });
});

describe("who reads it is told once a change, and of nothing else", () => {
  it("the row and Chat's view are each drawn at an opening, a fold and a letting go", () => {
    const row = reader();
    const chat = reader();
    act(() => openSmallChat(VELA, IN_THE_ROW));
    act(() => foldSmallChat());
    act(() => letGoSmallChat());
    row.leave();
    chat.leave();
    const said = [null, true, false, null];
    expect(row.drawn.map((now) => now?.open ?? null)).toEqual(said);
    expect(chat.drawn.map((now) => now?.open ?? null)).toEqual(said);
  });

  it("folding what is folded, or nothing, and letting go of nothing move nothing: it is the same object", () => {
    const { drawn, leave } = reader();
    act(() => foldSmallChat());
    act(() => letGoSmallChat());
    expect(drawn).toEqual([null]);
    act(() => openSmallChat(VELA, IN_THE_ROW));
    act(() => foldSmallChat());
    const folded = smallChatNow();
    act(() => foldSmallChat());
    expect(smallChatNow()).toBe(folded);
    expect(drawn).toHaveLength(3);
    leave();
  });

  it("one that mounts later reads what stands", () => {
    openSmallChat(LYRA, null);
    const { drawn, leave } = reader();
    leave();
    expect(drawn.map((now) => now?.spark)).toEqual([LYRA]);
  });
});
