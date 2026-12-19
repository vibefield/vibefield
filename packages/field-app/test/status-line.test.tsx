/**
 * DK-3 — the status line, minimal (DESIGN.md §8 "The status line", §10; R12, R16, R18): the frame's
 * one line for the desk's notices under the head. One notice at a time, each said ONCE — an id
 * already standing is not said again, never per frame; a plain notice stands 2.4s and goes; one
 * with an act (the degraded desk's Reload) HOLDS until it is withdrawn, and a passing notice is
 * the latest word over it. The view carries the act as a text button at the notice's end. Since CP-3 (CP3-D5 A) an
 * agent's notify is said here too: on one line, cut at the line's width, and shed per teller so one agent's notices
 * never hold back another's (PF4's watermark).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StatusLine, StatusLineView } from "../src/frame/StatusLine";
import {
  getStatusNotice,
  resetStatusLineForTest,
  STATUS_SHED_WAITING,
  STATUS_STAND_MS,
  sayStatus,
  statusLineSaid,
  withdrawStatus,
} from "../src/frame/status-line";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.useFakeTimers();
  resetStatusLineForTest();
});

afterEach(() => {
  resetStatusLineForTest();
  vi.useRealTimers();
});

describe("the status line", () => {
  it("says a plain notice once, for 2.4s, then it goes", () => {
    sayStatus({ id: "remount", text: "Note · reload to draw it" });
    expect(getStatusNotice()?.text).toBe("Note · reload to draw it");
    vi.advanceTimersByTime(STATUS_STAND_MS - 1);
    sayStatus({ id: "remount", text: "Note · reload to draw it" }); // said again: nothing
    vi.advanceTimersByTime(1);
    expect(getStatusNotice()).toBeNull();
    expect(STATUS_STAND_MS).toBe(2400);
  });

  it("holds a notice with an act until it is withdrawn; a passing notice stands over it", () => {
    const run = vi.fn();
    sayStatus({
      id: "desk-degraded",
      text: "an uncaptured GPU error",
      act: { label: "Reload", run },
    });
    vi.advanceTimersByTime(STATUS_STAND_MS * 3);
    expect(getStatusNotice()?.id).toBe("desk-degraded"); // held
    sayStatus({ id: "capture", text: "The desk lost its graphics device" });
    expect(getStatusNotice()?.id).toBe("capture");
    vi.advanceTimersByTime(STATUS_STAND_MS);
    expect(getStatusNotice()?.id).toBe("desk-degraded"); // back to the held one
    withdrawStatus("desk-degraded");
    expect(getStatusNotice()).toBeNull();
  });

  it("draws the notice under the head with its act at the end", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<StatusLine />));
    expect(host.querySelector(".vf-status-line")).toBeNull();
    const run = vi.fn();
    act(() =>
      sayStatus({ id: "desk-degraded", text: "a GPU error", act: { label: "Reload", run } }),
    );
    const line = host.querySelector(".vf-status-line");
    expect(line?.getAttribute("role")).toBe("status");
    expect(line?.querySelector(".vf-status-line__text")?.textContent).toBe("a GPU error");
    const reload = line?.querySelector("button");
    if (reload == null) throw new Error("no act on the line");
    act(() => reload.click());
    expect(run).toHaveBeenCalledTimes(1);
    act(() => withdrawStatus("desk-degraded"));
    expect(host.querySelector(".vf-status-line")).toBeNull();
    act(() => root.unmount());
  });

  it("draws a second act after the first, in the same ink (a low drive's Open Storage after its Clear cache)", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<StatusLine />));
    const first = vi.fn();
    const second = vi.fn();
    act(() =>
      sayStatus({
        id: "storage:low:profile",
        text: "Macintosh HD is almost full: 1.8 GB free.",
        act: { label: "Clear cache · 9.5 GB", run: first },
        secondAct: { label: "Open Storage", run: second },
      }),
    );
    const acts = [...host.querySelectorAll<HTMLButtonElement>(".vf-status-line__act")];
    expect(acts.map((button) => button.textContent)).toEqual([
      "Clear cache · 9.5 GB",
      "Open Storage",
    ]);
    act(() => acts[1]?.click());
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
    act(() => withdrawStatus("storage:low:profile"));
    act(() => root.unmount());
  });

  it("DK-11: says two plain notices said together one after the other, each for its 2.4s — one at a time, neither lost", () => {
    sayStatus({ id: "missing:a", text: "Clock · plugin off" });
    sayStatus({ id: "missing:b", text: "Dial · plugin gone" });
    sayStatus({ id: "missing:b", text: "Dial · plugin gone" }); // waiting its turn: not said twice
    expect(getStatusNotice()?.text).toBe("Clock · plugin off");
    vi.advanceTimersByTime(STATUS_STAND_MS);
    expect(getStatusNotice()?.text).toBe("Dial · plugin gone");
    vi.advanceTimersByTime(STATUS_STAND_MS);
    expect(getStatusNotice()).toBeNull();
    // the log says what was said, in order, each once
    expect(statusLineSaid()).toEqual([
      { id: "missing:a", text: "Clock · plugin off" },
      { id: "missing:b", text: "Dial · plugin gone" },
    ]);
  });

  it("DK-11: a waiting notice withdrawn before its turn is never said", () => {
    sayStatus({ id: "a", text: "first" });
    sayStatus({ id: "b", text: "second" });
    withdrawStatus("b");
    vi.advanceTimersByTime(STATUS_STAND_MS);
    expect(getStatusNotice()).toBeNull();
    expect(statusLineSaid().map((n) => n.id)).toEqual(["a"]);
  });

  it("DK-17: carries a detail on a row of its own under the words — the degraded desk's ICE message, verbatim", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const detail = "an uncaptured GPU error — GPUValidationError: Buffer usages must not be 0.";
    act(() =>
      root.render(
        <StatusLineView
          notice={{
            id: "desk-degraded",
            text: "The graphics device reported an error. The desk is still drawing — Reload restarts it.",
            detail,
            act: { label: "Reload", run: () => undefined },
          }}
        />,
      ),
    );
    const line = host.querySelector(".vf-status-line");
    expect(line?.hasAttribute("data-detail")).toBe(true);
    // the words, then the act, then the detail — VibeField's sentence first, the renderer's after it
    expect(Array.from(line?.children ?? []).map((el) => el.className)).toEqual([
      "vf-status-line__text",
      "vf-status-line__act",
      "vf-status-line__detail",
    ]);
    expect(line?.querySelector(".vf-status-line__detail")?.textContent).toBe(detail);
    // a notice with no detail draws no detail row
    act(() =>
      root.render(<StatusLineView notice={{ id: "missing", text: "Clock · plugin off" }} />),
    );
    expect(host.querySelector(".vf-status-line")?.hasAttribute("data-detail")).toBe(false);
    expect(host.querySelector(".vf-status-line__detail")).toBeNull();
    act(() => root.unmount());
  });

  it("DK-11: stands under the tools in hand (y 112) while an object is held, under the head otherwise (R12)", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const notice = { id: "n", text: "Clock · plugin off" };
    act(() => root.render(<StatusLineView notice={notice} />));
    expect(host.querySelector(".vf-status-line")?.hasAttribute("data-held")).toBe(false);
    act(() => root.render(<StatusLineView notice={notice} held />));
    expect(host.querySelector(".vf-status-line")?.hasAttribute("data-held")).toBe(true);
    act(() => root.unmount());
  });
});

describe('CP-3 — an agent\'s notify on the line (DESIGN.md §8 "The status line", amended 2026-10-31)', () => {
  it("draws a one-line notice on one line, cut with an ellipsis at the line's width and never wrapped", () => {
    // the product's stylesheet, in the document, so the line computes as it does in the window (happy-dom lays
    // nothing out: the cut is the text's own terms, and the pixels are James's eye at the landing)
    const sheet = document.createElement("style");
    sheet.textContent = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../src/frame/status-line.css"),
      "utf8",
    );
    document.head.appendChild(sheet);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      const words = `Vela — ${"the build is green and every package passed its tests ".repeat(3)}`;
      act(() =>
        root.render(<StatusLineView notice={{ id: "notify:nt-1", text: words, oneLine: true }} />),
      );
      const line = host.querySelector(".vf-status-line");
      expect(line?.hasAttribute("data-one-line")).toBe(true);
      const text = line?.querySelector<HTMLElement>(".vf-status-line__text");
      if (text == null) throw new Error("no words on the line");
      const style = getComputedStyle(text);
      expect([style.whiteSpace, style.textOverflow, style.overflow]).toEqual([
        "nowrap",
        "ellipsis",
        "hidden",
      ]);
      // the line cuts where it draws, never the words: they stand whole for a reader of the line
      expect(text.textContent).toBe(words);
      // a plain notice still wraps, as the desk's do
      act(() =>
        root.render(<StatusLineView notice={{ id: "missing", text: "Clock · plugin off" }} />),
      );
      expect(host.querySelector(".vf-status-line")?.hasAttribute("data-one-line")).toBe(false);
      const plain = host.querySelector<HTMLElement>(".vf-status-line__text");
      if (plain == null) throw new Error("no words on the line");
      expect(getComputedStyle(plain).whiteSpace).not.toBe("nowrap");
    } finally {
      act(() => root.unmount());
      host.remove();
      sheet.remove();
    }
  });

  it("sheds a third waiting notice's group's oldest, never the one standing, nor another group's, nor a plain one", () => {
    expect(STATUS_SHED_WAITING).toBe(2);
    const vela = (n: number) => ({ id: `v${n}`, text: `Vela — ${n}`, shed: "notify:run-12" });
    sayStatus(vela(1)); // stands
    sayStatus({ id: "c1", text: "claude·2 — 1", shed: "notify:run-31" });
    sayStatus({ id: "plain", text: "Clock · plugin off" });
    sayStatus(vela(2));
    sayStatus(vela(3)); // two of Vela's wait
    sayStatus(vela(4)); // a third: Vela's oldest waiting one (v2) is shed
    sayStatus(vela(5)); // and again (v3)
    // the one standing stands its whole 2.4s
    vi.advanceTimersByTime(STATUS_STAND_MS - 1);
    expect(getStatusNotice()?.id).toBe("v1");
    vi.advanceTimersByTime(STATUS_STAND_MS * 8);
    expect(getStatusNotice()).toBeNull();
    // claude·2's notice and the plain one were never held back by Vela's
    expect(statusLineSaid().map((n) => n.id)).toEqual(["v1", "c1", "plain", "v4", "v5"]);
  });

  it("a shed notice is gone: said again later, it is said as new", () => {
    const vela = (n: number) => ({ id: `v${n}`, text: `Vela — ${n}`, shed: "notify:run-12" });
    sayStatus(vela(1));
    sayStatus(vela(2));
    sayStatus(vela(3));
    sayStatus(vela(4)); // sheds v2
    sayStatus(vela(2)); // not waiting any more: it waits again, and sheds v3
    vi.advanceTimersByTime(STATUS_STAND_MS * 4);
    expect(statusLineSaid().map((n) => n.id)).toEqual(["v1", "v4", "v2"]);
  });
});
