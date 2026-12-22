// @vitest-environment happy-dom
// A file opened over another view: the room's own viewer through the room's chunk, with no room around it, in a layer
// of its own on the document's body.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { cardsStore } from "../src/frame/cards/cards-store";
import { hearLineSays } from "../src/frame/line-door";
import { FileViewMount, historyRoomLoader } from "../src/history/room-chunk";
import { type FieldHost, setHost } from "../src/host";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PATH = "/Users/ada/.claude/skills/hello/SKILL.md";
const layer = () => document.querySelector<HTMLElement>("body > .vf-file-layer");
const words = () => layer()?.textContent ?? "";
const copyText = vi.fn(async (_text: string) => {});
let root: Root;
let row: HTMLElement;

beforeAll(async () => {
  await import("../src/history/HistoryRoomView");
}, 60_000);
beforeEach(() => {
  setHost({ diagnostics: { copyText } } as unknown as FieldHost);
  row = document.body.appendChild(document.createElement("button"));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  row.focus();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  setHost(null as unknown as FieldHost);
  vi.restoreAllMocks();
});
async function open(read: () => Promise<Uint8Array>, onClose = vi.fn()) {
  await act(async () =>
    root.render(<FileViewMount path={PATH} source={{ read }} tint="#7c7ff5" onClose={onClose} />),
  );
  await vi.waitFor(() => act(async () => expect(words()).not.toBe("")));
  return onClose;
}

it("shows the file over everything, and gives the keyboard back to the row", async () => {
  const onClose = await open(async () => new TextEncoder().encode("# Hello\n\nSay hello.\n"));
  await vi.waitFor(() => act(async () => expect(words()).toContain("Say hello.")));
  expect(words()).toContain("SKILL.md");
  expect(layer()?.contains(document.activeElement)).toBe(true);

  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  expect(onClose).toHaveBeenCalledOnce();
  act(() => root.render(null));
  await vi.waitFor(() => expect(document.activeElement).toBe(row));
  expect(layer()).toBeNull();
});

it("says what the read said when it can't be read", async () => {
  await open(async () => {
    throw new Error("There is no file at this path.");
  });
  await vi.waitFor(() =>
    act(async () => expect(words()).toContain("There is no file at this path.")),
  );
});

it("copies the path by the window's copy door, as a card in the hand", async () => {
  await open(async () => new TextEncoder().encode("# Hello\n"));
  const held = cardsStore.snapshot().cards.length;
  await act(async () => layer()?.querySelector<HTMLElement>('[aria-label="Copy path"]')?.click());
  expect(copyText).toHaveBeenCalledExactlyOnceWith(PATH);
  await vi.waitFor(() => expect(cardsStore.snapshot().cards).toHaveLength(held + 1));
});

it("says on the line that a copy was refused", async () => {
  const heard = vi.fn();
  onTestFinished(hearLineSays(heard));
  copyText.mockRejectedValueOnce(new Error("no"));
  await open(async () => new TextEncoder().encode("# Hello\n"));
  await act(async () => layer()?.querySelector<HTMLElement>('[aria-label="Copy path"]')?.click());
  await vi.waitFor(() =>
    expect(heard).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^Not copied/), "said"),
  );
});

it.each([
  ["load", () => Promise.reject(new Error("gone"))],
  [
    "draw",
    async () => ({
      FileView: () => {
        throw new Error("broken");
      },
    }),
  ],
])("closes again when the viewer can't %s", async (_what, room) => {
  const onClose = vi.fn();
  vi.spyOn(console, "error").mockImplementation(() => {});
  await act(async () =>
    root.render(
      <FileViewMount
        path={PATH}
        source={{ read: vi.fn() }}
        tint={null}
        onClose={onClose}
        loader={historyRoomLoader(room as never)}
      />,
    ),
  );
  expect(onClose).toHaveBeenCalledOnce();
  expect(layer()).toBeNull();
});
