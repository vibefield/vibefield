// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ComposeSparksHistoryResult, type SparkSummary } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SparksSettings } from "../src/panels/SparksSettings";
import {
  lastActiveWords,
  refusalWords,
  SPARKS_WORDS,
  sparksAskAfter,
  sparksPageOf,
} from "../src/panels/sparks-settings-model";

// HR-V4 (track HR; HR-D17, HR-D18, HR-D27 ruled 2026-11-26; DESIGN.md §8 "Settings → Sparks"; SEAMS S16 items
// 7 and 8): the sparks' own page lists each spark with its conversations, last activity and (where History says it
// without a scan, Q12) size, the last active first, three shown and the rest folded; the sparks you deleted on one
// row; and Clear spark history…, asked once in the page, which empties every thread and keeps every spark.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HERE = dirname(fileURLToPath(import.meta.url));
const NOW = new Date("2026-11-26T15:00:00").getTime();
const MIN = 60_000;
const DAY = 86_400_000;

const summary = (id: string, name: string, live = false): SparkSummary =>
  ({
    id,
    name,
    face: { seed: 1000 + id.length },
    agent: "claude",
    profiles: ["native"],
    thinksUnder: "native",
    folder: `/Users/you/sparks/${name.toLowerCase()}`,
    createdAt: "2026-10-29T11:02:10.118Z",
    updatedAt: "2026-10-29T11:02:10.118Z",
    session: { runtimeRunId: `run-${id}`, live },
  }) as SparkSummary;

const SPARKS = [
  summary("sp-vela0001", "Vela", true),
  summary("sp-lyra0002", "Lyra"),
  summary("sp-orion003", "Orion"),
  summary("sp-atlas004", "Atlas"),
  summary("sp-nova0005", "Nova"),
];

const HISTORY = ComposeSparksHistoryResult.parse({
  state: "kept",
  sparks: [
    { id: "sp-lyra0002", conversations: 12, lastActiveAt: NOW - 3 * 60 * MIN, bytes: 51_000_000 },
    { id: "sp-vela0001", conversations: 96, lastActiveAt: NOW - 10 * MIN, bytes: 310_000_000 },
    { id: "sp-orion003", conversations: 1, lastActiveAt: NOW - DAY, bytes: 4_000_000 },
    { id: "sp-atlas004", conversations: 40, lastActiveAt: NOW - 6 * DAY, bytes: null },
    { id: "sp-nova0005", conversations: 11, lastActiveAt: NOW - 9 * DAY, bytes: 9_000_000 },
  ],
  deleted: { sparks: 3, conversations: 52, bytes: 120_000_000 },
  total: { sparks: 5, conversations: 212, bytes: 671_088_640 },
  clearedAt: null,
});

describe("Settings → Sparks, its model", () => {
  it("lists the last active first, three shown and the rest folded, each with its words and its size", () => {
    const page = sparksPageOf(HISTORY, SPARKS, NOW);
    expect(page.total).toBe("5 sparks · 212 conversations · 671.1 MB");
    expect(page.shown.map((row) => [row.name, row.line, row.size])).toEqual([
      // Vela is at work: "now", whatever its last line's time
      ["Vela", "96 conversations · last active now", "310 MB"],
      ["Lyra", "12 conversations · last active today", "51 MB"],
      ["Orion", "1 conversation · last active yesterday", "4 MB"],
    ]);
    // the rest fold under one row; their size together only where every one is said (Atlas's is not: Q12)
    expect(page.folded?.title).toBe("2 more sparks");
    expect(page.folded?.size).toBeNull();
    expect(page.folded?.rows.map((row) => [row.name, row.line, row.size])).toEqual([
      ["Atlas", "40 conversations · last active Nov 20", null],
      ["Nova", "11 conversations · last active Nov 17", "9 MB"],
    ]);
    expect(page.deleted).toEqual({
      title: "3 sparks you deleted",
      line: "52 conversations, kept until you clear spark history",
      size: "120 MB",
    });
    expect(page.empty).toBe(false);
  });

  it("asks its question with the figures, and says the sparks at work stop first only while one is", () => {
    expect(sparksPageOf(HISTORY, SPARKS, NOW).question).toEqual([
      "Clear every spark's conversations?",
      "All 212 conversations (671.1 MB) leave VibeField, the ones from sparks you deleted included.",
      "Your 5 sparks stay, with their names, faces and folders. Each starts a new conversation the next time you message it. Your agents' own files stay where they are.",
      "Sparks at work stop first.",
    ]);
    const asleep = SPARKS.map((spark) => ({ ...spark, session: undefined }));
    const quiet = sparksPageOf(
      { ...HISTORY, total: { ...HISTORY.total, bytes: null } },
      asleep,
      NOW,
    );
    expect(quiet.question.slice(1)).toEqual([
      "All 212 conversations leave VibeField, the ones from sparks you deleted included.",
      "Your 5 sparks stay, with their names, faces and folders. Each starts a new conversation the next time you message it. Your agents' own files stay where they are.",
    ]);
    // no size at all: the total says count and conversations alone
    expect(quiet.total).toBe("5 sparks · 212 conversations");
  });

  it("says Measuring… while History reads, and nothing kept when it keeps no conversation", () => {
    expect(sparksPageOf({ ...HISTORY, state: "reading" }, SPARKS, NOW).total).toBe("Measuring…");
    const none = sparksPageOf(
      {
        ...HISTORY,
        sparks: [],
        deleted: { sparks: 0, conversations: 0, bytes: null },
        total: { sparks: 5, conversations: 0, bytes: 0 },
      },
      SPARKS,
      NOW,
    );
    expect(none.empty).toBe(true);
    expect(none.deleted).toBeNull();
  });

  it("cuts now from today a minute after the last line (Q33), and names older days as Settings does", () => {
    expect(lastActiveWords(NOW - 30_000, false, NOW)).toBe("now");
    expect(lastActiveWords(NOW - 61_000, false, NOW)).toBe("today");
    expect(lastActiveWords(NOW - 5 * DAY, true, NOW)).toBe("now");
    expect(lastActiveWords(NOW - DAY, false, NOW)).toBe("yesterday");
    expect(lastActiveWords(NOW - 6 * DAY, false, NOW)).toBe("Nov 20");
  });

  it("says a clear refused in the page's words", () => {
    const refused = (details: Record<string, unknown>) =>
      Object.assign(new Error("refused"), { kind: "UNAVAILABLE", retryable: true, details });
    expect(
      refusalWords(refused({ service: "compose", state: "sparks-running", remaining: 2 })),
    ).toBe("Couldn't stop 2 sparks. Nothing was removed.");
    expect(
      refusalWords(refused({ service: "compose", state: "sparks-running", remaining: 1 })),
    ).toBe("Couldn't stop 1 spark. Nothing was removed.");
    expect(refusalWords(refused({ service: "index", state: "splitting" }))).toBe(
      "History is still reading this. You can clear it when it's done.",
    );
    expect(refusalWords(refused({ service: "index", state: "reading" }))).toBe(
      "History is still reading this. You can clear it when it's done.",
    );
    expect(refusalWords(new Error("anything else"))).toBe("Couldn't clear. Nothing was removed.");
  });

  // HR-V4, mend of 2026-11-27 (S16 item 8 as amended): ‹N› counts the sparks, `remaining` the runs
  it("counts the sparks that would not stop, and the runs only from a fieldd that sends no sparks' count", () => {
    const refused = (details: Record<string, unknown>) =>
      Object.assign(new Error("refused"), { kind: "UNAVAILABLE", retryable: true, details });
    expect(
      refusalWords(
        refused({ service: "compose", state: "sparks-running", remaining: 5, sparks: 2 }),
      ),
    ).toBe("Couldn't stop 2 sparks. Nothing was removed.");
    expect(
      refusalWords(
        refused({ service: "compose", state: "sparks-running", remaining: 3, sparks: 1 }),
      ),
    ).toBe("Couldn't stop 1 spark. Nothing was removed.");
    expect(
      refusalWords(refused({ service: "compose", state: "sparks-running", remaining: 3 })),
    ).toBe("Couldn't stop 3 sparks. Nothing was removed.");
  });

  // HR-V4, mend of 2026-11-28 (S16 item 8 as amended): a clear that committed and did not finish
  it("a clear answered clearing is never the failed sentence: it is not refused at all", () => {
    const answered = Object.assign(new Error("x"), {
      kind: "UNAVAILABLE",
      retryable: false,
      details: { service: "index", state: "clearing" },
    });
    expect(refusalWords(answered)).toBeNull();
    expect(refusalWords(answered)).not.toBe(SPARKS_WORDS.failed);
  });

  it("reads again soon while History reads or finishes a clear, else at the page's pace", () => {
    expect(sparksAskAfter("reading")).toBe(2_000);
    expect(sparksAskAfter("clearing")).toBe(2_000);
    expect(sparksAskAfter("kept")).toBe(5_000);
    expect(sparksAskAfter(null)).toBe(5_000);
  });

  // HR-V4, mend of 2026-11-27 (ds-1b's third review): the empty line keys on what is kept, never on the sparks
  it("with no spark left and deleted sparks' conversations kept, the rows and the act stand", () => {
    const page = sparksPageOf(
      {
        ...HISTORY,
        sparks: [],
        deleted: { sparks: 3, conversations: 52, bytes: 120_000_000 },
        total: { sparks: 0, conversations: 52, bytes: 120_000_000 },
      },
      [],
      NOW,
    );
    expect(page.empty).toBe(false);
    expect(page.shown).toEqual([]);
    expect(page.deleted).toEqual({
      title: "3 sparks you deleted",
      line: "52 conversations, kept until you clear spark history",
      size: "120 MB",
    });
  });
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

async function settled(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      if (vi.isFakeTimers()) {
        for (let j = 0; j < 4; j++) await Promise.resolve();
        await vi.advanceTimersByTimeAsync(0);
      } else await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const text = (): string => container?.textContent ?? "";
const button = (label: string): HTMLButtonElement => {
  const hit = Array.from(container?.querySelectorAll("button") ?? []).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (hit === undefined) throw new Error(`no button "${label}" in ${text()}`);
  return hit;
};

/** fieldd as Settings → Sparks asks it: the history, the list, and the clear's answer. */
function fieldd(opts: {
  history?: () => unknown;
  clear?: () => unknown;
}): FielddClient & { request: ReturnType<typeof vi.fn> } {
  let cleared = false;
  return {
    status: "ready",
    onStatusChange: () => () => undefined,
    subscribe: vi.fn(async () => {
      throw new Error("no subscriptions here");
    }),
    request: vi.fn(async (method: string) => {
      if (method === "compose.sparks.list") return { sparks: SPARKS };
      if (method === "compose.sparks.history") {
        if (opts.history !== undefined) return opts.history();
        return cleared
          ? {
              ...HISTORY,
              sparks: [],
              deleted: { sparks: 0, conversations: 0, bytes: null },
              total: { sparks: 5, conversations: 0, bytes: 0 },
              clearedAt: NOW,
            }
          : HISTORY;
      }
      if (method === "compose.sparks.history.clear") {
        if (opts.clear !== undefined) return opts.clear();
        cleared = true;
        return { cleared: { conversations: 212, bytes: 671_088_640 }, sparks: 5, stopped: 1 };
      }
      throw new Error(`unexpected request: ${method}`);
    }),
  } as unknown as FielddClient & { request: ReturnType<typeof vi.fn> };
}

async function mountPage(client: FielddClient): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(createElement(FielddProvider, { client }, createElement(SparksSettings))),
  );
  await settled();
}

const names = (): string[] =>
  Array.from(
    container?.querySelectorAll(".vf-sparks-settings-row .vf-sparks-settings-name") ?? [],
    (name) => name.textContent ?? "",
  );

describe("Settings → Sparks, the page", () => {
  it("draws the rows with their faces, unfolds the rest on a press, and keeps the deleted sparks on one row", async () => {
    await mountPage(fieldd({}));
    expect(text()).toContain(SPARKS_WORDS.line);
    expect(text()).toContain("5 sparks · 212 conversations · 671.1 MB");
    expect(names()).toEqual(["Vela", "Lyra", "Orion", "2 more sparks", "3 sparks you deleted"]);
    // each spark's own row wears its face at 24, in the marks' column
    expect(container?.querySelectorAll(".vf-sparks-settings-row[data-spark]")).toHaveLength(3);
    expect(container?.querySelector('[data-row="deleted"] [data-glyph="sparkle"]')).not.toBeNull();
    expect(container?.querySelector('[data-row="more"] [data-glyph="chevron"]')).not.toBeNull();
    expect(text()).toContain(SPARKS_WORDS.note);
    await act(async () => button("2 more sparks").click());
    expect(names()).toEqual(["Vela", "Lyra", "Orion", "Atlas", "Nova", "3 sparks you deleted"]);
  });

  it("asks once in the page, clears, and then says nothing is kept, its act off", async () => {
    const client = fieldd({});
    await mountPage(client);
    await act(async () => button("Clear spark history…").click());
    const ask = container?.querySelector(".vf-settings-ask");
    expect(ask?.querySelector(".vf-settings-ask-question")?.textContent).toBe(
      "Clear every spark's conversations?",
    );
    expect(ask?.textContent).toContain("Sparks at work stop first.");
    expect(button("Clear spark history…").disabled).toBe(true);
    await act(async () => button("Clear spark history").click());
    await settled();
    expect(client.request).toHaveBeenCalledWith("compose.sparks.history.clear", {});
    expect(text()).toContain("No spark conversations are kept on this Mac.");
    expect(container?.querySelector(".vf-settings-ask")).toBeNull();
    expect(button("Clear spark history…").disabled).toBe(true);
  });

  it("keeps the reviewed Sparks generation across a background refresh", async () => {
    vi.useFakeTimers();
    try {
      const first = "a".repeat(64);
      let token = first;
      const read = vi.fn(() => ({ ...HISTORY, clearToken: token }));
      const client = fieldd({
        history: read,
        clear: () => {
          throw { kind: "PRECONDITION_FAILED", details: { reason: "stale-confirmation" } };
        },
      });
      await mountPage(client);
      await act(async () => button("Clear spark history…").click());
      token = "b".repeat(64);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(read.mock.calls.length).toBeGreaterThan(1);
      await act(async () => button("Clear spark history").click());
      expect(client.request).toHaveBeenCalledWith("compose.sparks.history.clear", {
        clearToken: first,
      });
      expect(text()).toContain("History changed. Review it again before clearing.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says Clearing… while the clear runs, and Cancel leaves the question", async () => {
    let land: ((value: unknown) => void) | null = null;
    await mountPage(
      fieldd({
        clear: () =>
          new Promise((resolve) => {
            land = resolve;
          }),
      }),
    );
    await act(async () => button("Clear spark history…").click());
    await act(async () => button("Clear spark history").click());
    expect(button("Clearing…").hasAttribute("data-running")).toBe(true);
    expect(button("Cancel").disabled).toBe(true);
    await act(async () =>
      land?.({ cleared: { conversations: 0, bytes: 0 }, sparks: 5, stopped: 0 }),
    );
    await settled();
    await act(async () => button("Clear spark history…").click());
    await act(async () => button("Cancel").click());
    expect(container?.querySelector(".vf-settings-ask")).toBeNull();
  });

  it("refused because a spark would not stop, says so under the section, and nothing was removed", async () => {
    await mountPage(
      fieldd({
        clear: () => {
          throw Object.assign(new Error("a spark would not stop"), {
            kind: "UNAVAILABLE",
            retryable: true,
            details: { service: "compose", state: "sparks-running", remaining: 1 },
          });
        },
      }),
    );
    await act(async () => button("Clear spark history…").click());
    await act(async () => button("Clear spark history").click());
    await settled();
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't stop 1 spark. Nothing was removed.",
    );
    expect(text()).not.toContain("a spark would not stop");
    // the rows stand: nothing was removed
    expect(names()).toContain("Vela");
  });

  // HR-V4, mend of 2026-11-28 (the review of vf-ui.1, finding 1): the page reads again while it is open
  it("reads again while History reads: Measuring… turns into the total with no remount", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let reads = 0;
      await mountPage(
        fieldd({
          history: () => {
            reads += 1;
            return reads === 1 ? { ...HISTORY, state: "reading" } : HISTORY;
          },
        }),
      );
      expect(text()).toContain("Measuring…");
      expect(text()).not.toContain("5 sparks · 212 conversations");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      await settled();
      expect(reads).toBe(2);
      expect(text()).toContain("5 sparks · 212 conversations · 671.1 MB");
      expect(text()).not.toContain("Measuring…");
      // then at the page's own pace, five seconds
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });
      await settled();
      expect(reads).toBe(2);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      await settled();
      expect(reads).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  // HR-V4, mend of 2026-11-28 (S16 item 8 as amended): committed and finishing, never "Couldn't clear."
  it("a clear answered clearing keeps its pill's Clearing… across a read that still clears, and closes on the read that does not", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let stage: "kept" | "clearing" | "done" = "kept";
      await mountPage(
        fieldd({
          history: () =>
            stage === "kept"
              ? HISTORY
              : stage === "clearing"
                ? { ...HISTORY, state: "clearing" }
                : {
                    ...HISTORY,
                    sparks: [],
                    deleted: { sparks: 0, conversations: 0, bytes: null },
                    total: { sparks: 5, conversations: 0, bytes: 0 },
                  },
          clear: () => {
            stage = "clearing";
            throw Object.assign(new Error("a spark's record was not written"), {
              kind: "UNAVAILABLE",
              retryable: false,
              details: { service: "index", state: "clearing" },
            });
          },
        }),
      );
      await act(async () => button("Clear spark history…").click());
      await act(async () => button("Clear spark history").click());
      await settled();
      expect(button("Clearing…").hasAttribute("data-running")).toBe(true);
      expect(container?.querySelector('[role="alert"]')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      await settled();
      expect(button("Clearing…").hasAttribute("data-running")).toBe(true);
      stage = "done";
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      await settled();
      expect(container?.querySelector(".vf-settings-ask")).toBeNull();
      expect(container?.querySelector('[role="alert"]')).toBeNull();
      expect(text()).not.toContain(SPARKS_WORDS.failed);
      expect(text()).toContain("No spark conversations are kept on this Mac.");
    } finally {
      vi.useRealTimers();
    }
  });

  // HR-V4, mend of 2026-11-27 (ds-1b's third review): no spark left, deleted sparks' conversations kept
  it("with no spark left and deleted sparks' conversations kept, draws their row and offers the clear", async () => {
    await mountPage(
      fieldd({
        history: () => ({
          ...HISTORY,
          sparks: [],
          deleted: { sparks: 3, conversations: 52, bytes: 120_000_000 },
          total: { sparks: 0, conversations: 52, bytes: 120_000_000 },
        }),
      }),
    );
    expect(text()).not.toContain(SPARKS_WORDS.empty);
    expect(names()).toEqual(["3 sparks you deleted"]);
    expect(button("Clear spark history…").disabled).toBe(false);
  });

  it("says it could not read, with its act off and nothing said beside it", async () => {
    await mountPage(
      fieldd({
        history: () => {
          throw Object.assign(new Error("no such method"), { kind: "METHOD_NOT_FOUND" });
        },
      }),
    );
    expect(text()).toContain("Couldn't read spark history.");
    expect(button("Clear spark history…").disabled).toBe(true);
    expect(container?.querySelector('[role="alert"]')).toBeNull();
  });
});

describe("the words are DESIGN.md's (S21)", () => {
  it("says every sentence of Settings → Sparks as DESIGN.md writes it", () => {
    const design = readFileSync(join(HERE, "../../../DESIGN.md"), "utf8");
    for (const sentence of [
      "Your sparks, and the conversations VibeField keeps for them.",
      // Settings → History's own line, beside it in the rail's pages
      "What History keeps on this Mac, and what it brings in.",
      SPARKS_WORDS.line,
      SPARKS_WORDS.act,
      SPARKS_WORDS.note,
      SPARKS_WORDS.empty,
      SPARKS_WORDS.unread,
      SPARKS_WORDS.atWork,
      SPARKS_WORDS.failed,
      SPARKS_WORDS.reading,
      SPARKS_WORDS.wouldNotStop(1),
      "Couldn't stop ‹N› sparks. Nothing was removed.",
      "Clear every spark's conversations?",
      "All 212 conversations (640 MB) leave VibeField, the ones from sparks you deleted included.",
      "Your 14 sparks stay, with their names, faces and folders. Each starts a new conversation the next time you message it. Your agents' own files stay where they are.",
      "52 conversations, kept until you clear spark history",
      "3 sparks you deleted",
      "96 conversations · last active now",
      "14 sparks · 212 conversations · 640 MB",
      "11 more sparks",
    ])
      expect(design, sentence).toContain(sentence);
  });
});
