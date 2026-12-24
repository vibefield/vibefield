// @vitest-environment happy-dom
/**
 * SA-2 (2026-12-24) — THE DOOR TO A SPARK'S CHAT (frame/spark-chat-door.ts): the one verb every star calls and the one
 * way in the frame publishes while it stands. The door reads the star's own box at the press, so a star that leaves a
 * moment later has already given its place; and it opens nothing for a spark Chat's list does not hold.
 */
import type { SparkSummary } from "@vibefield/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type SparksPort, sparkEntryNow, startSparksFeed } from "../src/chat/sparks-feed";
import {
  openSparkChat,
  publishSparkChatDoor,
  resetSparkChatDoorForTest,
  type SparkChatOpener,
} from "../src/frame/spark-chat-door";

const AT = "2026-12-24T05:00:00.000Z";
const VELA = "sp-vela0001";
const vela: SparkSummary = {
  id: VELA,
  name: "Vela",
  face: { seed: 7 },
  agent: "claude",
  profiles: ["this-mac"],
  thinksUnder: "this-mac",
  folder: "/f/vela",
  createdAt: AT,
  updatedAt: AT,
};

const never = (): Promise<never> => Promise.reject(new Error("the door asks fieldd nothing"));
/** The window's one feed, holding Vela. */
const port: SparksPort = {
  list: async () => [vela],
  watch: async (onFrame) => {
    onFrame({ revision: 1, rows: [] }, "snapshot");
    return () => undefined;
  },
  watchNeeds: async (onItems) => {
    onItems([]);
    return () => undefined;
  },
  onReconnected: () => () => undefined,
  answer: never,
  say: never,
  pause: never,
  terminate: never,
  open: never,
  pin: never,
  watchSparks: async () => () => undefined,
};

let stop: (() => void) | null = null;
/** Chat's list read, holding Vela alone. */
async function readList(): Promise<void> {
  stop = startSparksFeed(port);
  await vi.waitFor(() => expect(sparkEntryNow(VELA)).not.toBeNull());
}

/** An element whose box is `at`, as the window lays it out. */
function boxed(tag: string, at: readonly [number, number, number, number]): HTMLElement {
  const element = document.createElement(tag);
  const box = vi.spyOn(element, "getBoundingClientRect");
  box.mockReturnValue(new DOMRect(...at));
  return element;
}

afterEach(() => {
  stop?.();
  stop = null;
  resetSparkChatDoorForTest();
  document.body.replaceChildren();
});

describe("a star asks the frame for its spark's chat", () => {
  beforeEach(readList);

  it("hands the frame the box of the star pressed, not that of the words beside it, nor another star's", () => {
    const asked = vi.fn<SparkChatOpener>();
    publishSparkChatDoor(asked);
    const starAt = (left: number): HTMLElement => {
      const button = boxed("button", [left, 40, 130, 32]);
      const face = boxed("span", [left + 4, 47, 18, 18]);
      face.className = "vf-spark-face";
      button.append(face, "Vela needs you");
      document.body.append(button);
      return button;
    };
    starAt(20);
    const pressed = starAt(200);

    expect(openSparkChat(VELA, pressed)).toBe(true);
    // read at the press: the star may go a moment later, and its chat still grows from where it was
    pressed.remove();
    expect(asked.mock.calls).toEqual([[VELA, { x: 204, y: 47, width: 18, height: 18 }]]);
  });

  it("hands what was pressed where no star is drawn in it, and no place where nothing was", () => {
    const asked = vi.fn<SparkChatOpener>();
    publishSparkChatDoor(asked);
    expect(openSparkChat(VELA, boxed("button", [10, 20, 60, 24]))).toBe(true);
    expect(openSparkChat(VELA, null)).toBe(true);
    expect(asked.mock.calls).toEqual([
      [VELA, { x: 10, y: 20, width: 60, height: 24 }],
      [VELA, null],
    ]);
  });

  it("opens nothing while no frame has published its way in", () => {
    expect(openSparkChat(VELA, null)).toBe(false);
  });

  it("opens nothing for a spark the list does not hold", () => {
    const asked = vi.fn<SparkChatOpener>();
    publishSparkChatDoor(asked);
    expect(openSparkChat("sp-gone0001", null)).toBe(false);
    expect(asked).not.toHaveBeenCalled();
  });

  it("is taken back by the frame that published it, and never by one that stood before it", () => {
    const first = vi.fn<SparkChatOpener>();
    const second = vi.fn<SparkChatOpener>();
    const takeFirstBack = publishSparkChatDoor(first);
    const takeSecondBack = publishSparkChatDoor(second);
    takeFirstBack();
    expect(openSparkChat(VELA, null)).toBe(true);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    takeSecondBack();
    expect(openSparkChat(VELA, null)).toBe(false);
    expect(second).toHaveBeenCalledTimes(1);
  });
});

it("opens nothing before Chat's list is read", () => {
  const asked = vi.fn<SparkChatOpener>();
  publishSparkChatDoor(asked);
  expect(openSparkChat(VELA, null)).toBe(false);
  expect(asked).not.toHaveBeenCalled();
});
