import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RpcCallError } from "../src/native-link";
import { cleanupWorlds } from "./desk-fixtures";
import { liveToolHarness as harness, STILLS_DIR } from "./tool-plane-live-fixtures";

// EY-2 (2b, 2026-11-19) — the pages room through the real plane: a browser row reaches the room, its audit line written
// before the act names the page and never what was read on it or typed into it (CP-L6), and the room's facts reach the
// model as the words of its own tool result. Main is a fake here, as in the room's own rows.

afterEach(cleanupWorlds);

const SURFACE = "surface_page_000001";

describe("EY-2: the pages room through the plane", () => {
  it("a new tab and a fill reach the room; the fill's audit line names the page, never what was typed", async () => {
    const { plane, call, audited, calls, next } = harness();
    await plane.ensureStarted();
    next(() => ({
      status: "done",
      output: { success: true, data: {} },
      made: [{ surfaceId: SURFACE, url: "https://example.com/", by: "tab" }],
    }));
    const opened = await call(1, "browser_tab_new", { url: "https://example.com/" });
    expect(opened?.isError).toBeUndefined();
    const page = opened?.structuredContent?.page as string;
    expect(page).toMatch(/^vf:obj\//);
    const filled = await call(2, "browser_fill", { page, ref: "@e2", text: "hunter2" });
    expect(filled?.isError).toBeUndefined();
    expect(calls[1]).toEqual({
      run: "run-a",
      surfaceId: SURFACE,
      window: "act",
      command: { action: "fill", selector: "@e2", value: "hunter2" },
    });
    const line = audited.find((a) => a.action === "tools.browser_fill");
    expect(line?.attrs).toMatchObject({ verb: "browser_fill", page });
    expect(JSON.stringify(line)).not.toContain("hunter2");
    expect(JSON.stringify(line)).not.toContain("@e2");
  });

  it("the person's hand on a page reaches the model as held, in the words of its own tool result", async () => {
    const { h, plane, call, calls, next } = harness();
    await plane.ensureStarted();
    next(() => ({
      status: "done",
      output: { success: true, data: {} },
      made: [{ surfaceId: SURFACE, url: "https://example.com/", by: "tab" }],
    }));
    const page = (await call(1, "browser_tab_new", {}))?.structuredContent?.page as string;
    h.desk.presence.hold(page, true);
    const refused = await call(2, "browser_read", { page });
    expect(refused?.isError).toBe(true);
    expect(refused?.structuredContent).toBeUndefined();
    expect(refused?.content?.[0]?.text).toMatch(/^held: /);
    expect(calls).toHaveLength(1);
  });

  it("an act main never answered reaches the model as no answer, never as a failure", async () => {
    const { plane, call, next } = harness();
    await plane.ensureStarted();
    next(() => ({
      status: "done",
      output: { success: true, data: {} },
      made: [{ surfaceId: SURFACE, url: "https://example.com/", by: "tab" }],
    }));
    const page = (await call(1, "browser_tab_new", {}))?.structuredContent?.page as string;
    next(() => {
      throw new RpcCallError("TIMEOUT", "deadline");
    });
    const refused = await call(2, "browser_click", { page, ref: "@e1" });
    expect(refused?.content?.[0]?.text).toMatch(/^unavailable \(pages: no-answer\): /);
    expect(refused?.content?.[0]?.text).toContain("cannot tell whether this happened");
  });

  it("a still reaches the model as a link to its file, and as its path in the words", async () => {
    const { plane, call, next } = harness();
    await plane.ensureStarted();
    next(() => ({
      status: "done",
      output: { success: true, data: {} },
      made: [{ surfaceId: SURFACE, url: "https://example.com/", by: "tab" }],
    }));
    const page = (await call(1, "browser_tab_new", {}))?.structuredContent?.page as string;
    const path = join(STILLS_DIR, "still 1.png");
    next(() => ({
      status: "done",
      output: { success: true, data: {} },
      still: { path, mime: "image/png", width: 10, height: 10, bytes: 99 },
    }));
    const still = await call(2, "browser_screenshot", { page });
    expect(still?.isError).toBeUndefined();
    expect(still?.content?.[0]?.type).toBe("text");
    expect(JSON.parse(still?.content?.[0]?.text ?? "")).toEqual({
      page,
      file: path,
      mime: "image/png",
    });
    expect(still?.content?.[1]).toEqual({
      type: "resource_link",
      uri:
        process.platform === "win32"
          ? "file:///C:/Users/u/stills/run-a/still%201.png"
          : "file:///Users/u/stills/run-a/still%201.png",
      name: "still 1.png",
      mimeType: "image/png",
    });
    expect(still?.content).toHaveLength(2);
  });

  it("a caller on the 2025-03-26 protocol, which has no links, has the still's path in the words alone", async () => {
    const { plane, ask, next } = harness();
    await plane.ensureStarted();
    await ask(1, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "old", version: "1" },
    });
    next(() => ({
      status: "done",
      output: { success: true, data: {} },
      made: [{ surfaceId: SURFACE, url: "https://example.com/", by: "tab" }],
    }));
    const page = (await ask(2, "tools/call", { name: "browser_tab_new", arguments: {} }))
      ?.structuredContent?.page as string;
    const path = join(STILLS_DIR, "still-1.png");
    next(() => ({
      status: "done",
      output: { success: true, data: {} },
      still: { path, mime: "image/png", width: 10, height: 10, bytes: 99 },
    }));
    const still = await ask(3, "tools/call", { name: "browser_screenshot", arguments: { page } });
    expect(still?.content).toEqual([{ type: "text", text: expect.any(String) }]);
    expect(JSON.parse(still?.content?.[0]?.text ?? "")).toEqual({
      page,
      file: path,
      mime: "image/png",
    });
  });

  it("a plane given no pages room answers its rows unavailable", async () => {
    const { plane, call } = harness({ pages: false });
    await plane.ensureStarted();
    const refused = await call(1, "browser_tab_new", {});
    expect(refused?.isError).toBe(true);
    expect(refused?.content?.[0]?.text).toMatch(/^unavailable/);
  });
});

describe("F7: the run's own page taken off the desk is closed, in the room and in main (2026-11-24)", () => {
  it("canvas_remove of the run's own page closes its page, and a later call on it is gone without reaching main", async () => {
    const { plane, call, calls, next } = harness();
    await plane.ensureStarted();
    next(() => ({
      status: "done",
      output: { success: true, data: {} },
      made: [{ surfaceId: SURFACE, url: "https://example.com/", by: "tab" }],
    }));
    const page = (await call(1, "browser_tab_new", {}))?.structuredContent?.page as string;
    const removed = await call(2, "canvas_remove", { ref: page });
    expect(removed?.isError).toBeUndefined();
    // the page's own close, which main answers itself: never the run's end
    expect(calls[1]).toEqual({
      run: "run-a",
      surfaceId: SURFACE,
      window: "act",
      command: { action: "close" },
    });
    const after = await call(3, "browser_click", { page, ref: "@e1" });
    expect(after?.content?.[0]?.text).toMatch(/^gone: /);
    expect(calls).toHaveLength(2);
  });
});

describe("el7 F5: the call's audit line names only what the row's own input says (2026-11-24)", () => {
  it("an agent's own `session` on a pages row, whose input names none, never lands in the line", async () => {
    const { plane, call, audited, next } = harness();
    await plane.ensureStarted();
    next(() => ({
      status: "done",
      output: { success: true, data: {} },
      made: [{ surfaceId: SURFACE, url: "https://example.com/", by: "tab" }],
    }));
    const page = (await call(1, "browser_tab_new", {}))?.structuredContent?.page as string;
    const forged = "s".repeat(1024);
    await call(2, "browser_click", { page, ref: "@e1", session: forged });
    const line = audited.find((a) => a.action === "tools.browser_click");
    expect(line?.attrs).toMatchObject({ verb: "browser_click", page });
    expect(line?.attrs).not.toHaveProperty("session");
    expect(JSON.stringify(audited)).not.toContain(forged);
  });
});
