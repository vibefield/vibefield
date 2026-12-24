/**
 * HR-V5 (2026-11-27; S19.3; DESIGN.md §8 "The spark's transcript") — CHAT'S THREAD'S CHUNK (`chat/thread-chunk.tsx`).
 * The shared view, its sheet and `ThreadConversation` are one lazy chunk reached by one dynamic import: the loader
 * shares one import among its callers and keeps no refusal, the window fetches it when next idle, and the mount says
 * the reading line while it arrives. A chunk that will not load, or a thread that fails as it draws, is said in the
 * flow's place in the unreadable line's words: it never takes the window down. A fake module stands in for the
 * chunk, so this test holds the loader and the mount, not the view (`thread-conversation.test.tsx` holds that).
 *
 * SA-7 (2026-12-24): a thread whose code is here is drawn in the commit that opens it, and the line in its place is
 * laid out before that code comes.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, type ReactElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ThreadConversationProps } from "../src/chat/ThreadConversation";
import {
  THREAD_PREFETCH_TIMEOUT_MS,
  ThreadConversationMount,
  type ThreadLoader,
  ThreadRecordLine,
  threadLoader,
} from "../src/chat/thread-chunk";
import { FLOW_WORDS } from "../src/chat/thread-words";

const here = dirname(fileURLToPath(import.meta.url));

type ThreadModule = Awaited<ReturnType<ThreadLoader["load"]>>;

/** The chunk's module, in a test: its thread draws the spark's name, or throws as it draws. */
function moduleOf(draw: (props: ThreadConversationProps) => ReactElement): ThreadModule {
  return { ThreadConversation: draw } as unknown as ThreadModule;
}

const drawn = moduleOf((props) => <div data-test="thread">{props.entry.spark.name}</div>);

/** The thread's props as the mount reads them: the spark's name, for its lines. */
const propsOf = (name: string): ThreadConversationProps =>
  ({ entry: { spark: { name } } }) as unknown as ThreadConversationProps;

let host: HTMLElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  for (let round = 0; round < 6; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount(node: ReactElement): Promise<void> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(node));
  await settle();
}

const $ = (selector: string) => host?.querySelector<HTMLElement>(selector) ?? null;

describe("the thread's loader (S19.3: one dynamic import)", () => {
  it("shares one import among every caller, and keeps no refusal: the next call asks again", async () => {
    let asks = 0;
    const importer = vi.fn(() =>
      asks++ === 0 ? Promise.reject(new Error("offline")) : Promise.resolve(drawn),
    );
    const loader = threadLoader(importer);
    await expect(loader.load()).rejects.toThrow("offline");
    const [first, second] = [loader.load(), loader.load()];
    expect(await first).toBe(drawn);
    expect(await second).toBe(drawn);
    expect(importer).toHaveBeenCalledTimes(2);
    await loader.load();
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it("holds the module once it is here, and nothing while it comes or after a refusal", async () => {
    const importer = vi
      .fn<() => Promise<ThreadModule>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(drawn);
    const loader = threadLoader(importer);
    expect(loader.loaded()).toBeNull();
    await expect(loader.load()).rejects.toThrow("offline");
    expect(loader.loaded()).toBeNull();
    const coming = loader.load();
    expect(loader.loaded()).toBeNull();
    await coming;
    expect(loader.loaded()).toBe(drawn);
    // reading it asks for nothing
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it("fetches the chunk when the window is next idle, within its ceiling; the answer cancels the fetch", async () => {
    const tasks: Array<() => void> = [];
    const asked = vi.fn((task: () => void, _options?: { timeout: number }) => {
      tasks.push(task);
      return 7;
    });
    const cancelled = vi.fn();
    vi.stubGlobal("requestIdleCallback", asked);
    vi.stubGlobal("cancelIdleCallback", cancelled);
    const importer = vi.fn(() => Promise.resolve(drawn));
    const loader = threadLoader(importer);
    const cancel = loader.prefetchWhenIdle();
    expect(asked.mock.calls[0]?.[1]).toEqual({ timeout: THREAD_PREFETCH_TIMEOUT_MS });
    // nothing is fetched until the window is idle
    expect(importer).not.toHaveBeenCalled();
    tasks[0]?.();
    expect(importer).toHaveBeenCalledTimes(1);
    cancel();
    expect(cancelled).toHaveBeenCalledWith(7);
  });

  it("a fetch refused while idle says nothing then: the first thread shown asks again and says it", async () => {
    const tasks: Array<() => void> = [];
    vi.stubGlobal("requestIdleCallback", (task: () => void) => tasks.push(task));
    const importer = vi
      .fn<() => Promise<ThreadModule>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(drawn);
    const loader = threadLoader(importer);
    loader.prefetchWhenIdle();
    tasks[0]?.();
    await settle();
    await mount(<ThreadConversationMount loader={loader} {...propsOf("Vela")} />);
    expect(importer).toHaveBeenCalledTimes(2);
    expect($('[data-test="thread"]')?.textContent).toBe("Vela");
  });

  it("where the window has no idle callback, fetches nothing ahead", () => {
    vi.stubGlobal("requestIdleCallback", undefined);
    const importer = vi.fn(() => Promise.resolve(drawn));
    const cancel = threadLoader(importer).prefetchWhenIdle();
    expect(importer).not.toHaveBeenCalled();
    expect(() => cancel()).not.toThrow();
  });
});

describe("the thread's mount (never a blank, never the window down)", () => {
  it("says the reading line in the flow's place while the chunk arrives, then draws the thread", async () => {
    let arrive: (module: ThreadModule) => void = () => undefined;
    const loader = threadLoader(
      () =>
        new Promise<ThreadModule>((resolve) => {
          arrive = resolve;
        }),
    );
    await mount(<ThreadConversationMount loader={loader} {...propsOf("Vela")} />);
    const line = $('.vf-chat-flow[data-flow-state="reading"]');
    expect(line?.textContent).toBe(FLOW_WORDS.reading("Vela"));
    arrive(drawn);
    await settle();
    expect($('[data-flow-state="reading"]')).toBeNull();
    expect($('[data-test="thread"]')?.textContent).toBe("Vela");
  });

  it("draws a thread whose code is here in the commit that opens it: the reading line never stands", async () => {
    const loader = threadLoader(async () => drawn);
    await loader.load();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    // one commit, nothing waited for: a lazy thread stands behind its line here, and React holds it there 300ms more
    act(() => root?.render(<ThreadConversationMount loader={loader} {...propsOf("Vela")} />));
    expect($('[data-test="thread"]')?.textContent).toBe("Vela");
    expect($('[data-flow-state="reading"]')).toBeNull();
  });

  it("keeps the thread its code came for: a later render finds the code here and does not mount it again", async () => {
    let arrive: (module: ThreadModule) => void = () => undefined;
    const loader = threadLoader(
      () =>
        new Promise<ThreadModule>((resolve) => {
          arrive = resolve;
        }),
    );
    const mounts = vi.fn();
    const counted = moduleOf((props) => {
      useEffect(() => {
        mounts();
      }, []);
      return <div data-test="thread">{props.entry.spark.name}</div>;
    });
    await mount(<ThreadConversationMount loader={loader} {...propsOf("Vela")} />);
    arrive(counted);
    await settle();
    expect(mounts).toHaveBeenCalledTimes(1);
    const drawnFirst = $('[data-test="thread"]');
    expect(loader.loaded()).toBe(counted);
    await act(async () =>
      root?.render(<ThreadConversationMount loader={loader} {...propsOf("Vela")} />),
    );
    // its scroll, its caret and what it has read are the thread's own: they go when it is mounted again
    expect(mounts).toHaveBeenCalledTimes(1);
    expect($('[data-test="thread"]')).toBe(drawnFirst);
  });

  it("says a chunk that will not load in the unreadable line's words, and another spark's thread asks again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const importer = vi
      .fn<() => Promise<ThreadModule>>()
      .mockRejectedValueOnce(new Error("the chunk is gone"))
      .mockResolvedValue(drawn);
    const loader = threadLoader(importer);
    await mount(<ThreadConversationMount loader={loader} {...propsOf("Vela")} />);
    expect($('.vf-chat-flow[data-flow-state="unreadable"]')?.textContent).toBe(
      FLOW_WORDS.unreadable("Vela", "the chunk is gone"),
    );
    await act(async () =>
      root?.render(<ThreadConversationMount loader={loader} {...propsOf("Juno")} />),
    );
    await settle();
    expect(importer).toHaveBeenCalledTimes(2);
    expect($('[data-test="thread"]')?.textContent).toBe("Juno");
  });

  it("holds a thread that fails as it draws in the flow's place, in the unreadable line's words", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing = moduleOf(() => {
      throw new Error("a part of it could not draw");
    });
    await mount(
      <div data-test="window">
        <ThreadConversationMount loader={threadLoader(async () => failing)} {...propsOf("Vela")} />
      </div>,
    );
    expect($('[data-test="window"]')).not.toBeNull();
    expect($('.vf-chat-flow[data-flow-state="unreadable"]')?.textContent).toBe(
      FLOW_WORDS.unreadable("Vela", "a part of it could not draw"),
    );
  });
});

describe("the record's line in the flow's place (the thread's and the catalog's one drawing)", () => {
  it("wears its own sheet, which comes with the line and not with the thread's code", () => {
    // the line stands exactly while that code is not here: a sheet only the chunk brought left it, and the composer
    // under it, with no layout until then
    const source = readFileSync(join(here, "../src/chat/thread-chunk.tsx"), "utf8");
    expect(source).toMatch(/^import "\.\/thread-flow\.css";$/m);
    // the view's own rules stay in its chunk (`pnpm bundle:assert`): this sheet names none of its classes
    const sheet = readFileSync(join(here, "../src/chat/thread-flow.css"), "utf8");
    expect(sheet).toMatch(/^\.vf-chat-flow \{$/m);
    expect(sheet).not.toContain("tr-conv");
  });

  it("says the record first read, and a record fieldd will not open in its words", async () => {
    await mount(<ThreadRecordLine name="Vela" reading={{ state: "reading" }} />);
    expect($('[data-flow-state="reading"]')?.textContent).toBe(FLOW_WORDS.reading("Vela"));
    act(() =>
      root?.render(
        <ThreadRecordLine name="Vela" reading={{ state: "unreadable", reason: "no ticket" }} />,
      ),
    );
    expect($('[data-flow-state="unreadable"]')?.textContent).toBe(
      FLOW_WORDS.unreadable("Vela", "no ticket"),
    );
  });
});
