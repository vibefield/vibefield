// @vitest-environment happy-dom
/** HOW A CARD READS ITS RUN: as it opens, and again when the row's own figure moves, one read at a time and never sooner than its rest. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Read, useRead } from "../src/godview/pane-header/use-read";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REST_MS = 2_000;
let root: Root;
let said: Read<string>;
let asked: { answer(what: string): void; fail(): void }[];

function Reader({ of }: { of: unknown }): null {
  said = useRead(
    () =>
      new Promise<string>((answer, fail) => {
        asked.push({ answer, fail: () => fail(new Error("no")) });
      }),
    of,
    REST_MS,
  );
  return null;
}
const draw = (of: unknown): void => act(() => root.render(<Reader of={of} />));
const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const answers = (at: number, what: string): Promise<void> =>
  act(async () => asked[at]?.answer(what));

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

it("reads as it opens, and no more while nothing moves", async () => {
  draw(23);
  await pass(0);
  expect(asked).toHaveLength(1);
  expect(said.answer).toBeUndefined();
  await answers(0, "first");
  expect(said.answer).toBe("first");
  draw(23);
  await pass(60_000);
  expect(asked).toHaveLength(1);
});

it("never waits less than nothing: a browser counts a wait far below zero as weeks", async () => {
  const waits = vi.spyOn(globalThis, "setTimeout");
  draw(23);
  await pass(0);
  await answers(0, "first");
  await pass(60_000);
  draw(24);
  expect(waits.mock.calls.map(([, ms]) => ms)).toEqual([0, 0]);
});

it("reads again when the figure moves, once for all that moved, its rest after the last began", async () => {
  draw(23);
  await pass(0);
  await answers(0, "first");
  await pass(500);
  for (const of of [24, 25, 26]) draw(of);
  await pass(REST_MS - 501);
  expect(asked).toHaveLength(1);
  expect(said.answer).toBe("first");
  await pass(1);
  expect(asked).toHaveLength(2);
  await answers(1, "second");
  expect(said.answer).toBe("second");
  await pass(60_000);
  expect(asked).toHaveLength(2);
  // rested long since: at once
  draw(27);
  await pass(0);
  expect(asked).toHaveLength(3);
});

it("has one read under way, and what moved meanwhile is read after it", async () => {
  draw(23);
  await pass(0);
  draw(24);
  await pass(60_000);
  expect(asked).toHaveLength(1);
  await answers(0, "slow");
  expect(said.answer).toBe("slow");
  await pass(0);
  expect(asked).toHaveLength(2);
});

it("keeps what it read when a later read fails, and says that it did", async () => {
  draw(23);
  await pass(0);
  await act(async () => asked[0]?.fail());
  expect(said).toMatchObject({ failed: true });
  expect(said.answer).toBeUndefined();
  draw(24);
  await pass(REST_MS);
  await answers(1, "read");
  expect(said.answer).toBe("read");
  expect(said.failed).toBeFalsy();
  draw(25);
  await pass(REST_MS);
  await act(async () => asked[2]?.fail());
  expect(said).toMatchObject({ answer: "read", failed: true });
});

it("asks nothing once its card has closed", async () => {
  draw(23);
  await pass(0);
  await answers(0, "first");
  draw(24);
  act(() => root.unmount());
  await pass(60_000);
  expect(asked).toHaveLength(1);
});
