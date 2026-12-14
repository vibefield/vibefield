// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IndexBulksResult } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_HISTORY_KEPT_STATUS } from "../src/design-system/account-fixtures";
import { type FieldHost, setHost } from "../src/host";
import { HistorySettings, HistorySettingsView } from "../src/panels/HistorySettings";
import { openHistorySettings } from "../src/panels/history-settings-focus";
import {
  clearRefusalWords,
  HISTORY_SETTINGS_WORDS,
  historySettingsOf,
} from "../src/panels/history-settings-model";
import { historyKeptOf } from "../src/panels/history-space";

// HR-V3, HR-V4 (track HR; HR-D8, HR-D14, HR-D15, HR-D17, HR-D24, HR-D25 ruled 2026-11-26; DESIGN.md §8
// "Settings → History"; SEAMS S16 items 1 to 4): the page lists each kind of history, measures it and clears it on
// its own. This Mac: each agent's two kinds, Ran in VibeField and From outside VibeField, Bring in once and then only
// Clear…; Agent Profiles, one row each; Sparks listed with no clear; On this Mac, what History keeps and Clear all of
// History…, never the sparks. Each Clear… asks once, in the page, under its row. It replaces AO-3's switches (HD-2)
// and HD-1's one Clear History….

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HERE = dirname(fileURLToPath(import.meta.url));
/** The day after the census's newest file (the fixture's 2025-11-25), so its last use reads "yesterday". */
const NOW = new Date("2025-11-26T12:00:00").getTime();

/** SEAMS S16 item 1's example: the bulks of one Mac, `keptBytes` the defined sum as amended (vf-clear.1
 * corrects the fixture's one figure; this test holds either way). */
const BULKS = IndexBulksResult.parse({
  ...(JSON.parse(
    readFileSync(join(HERE, "../../contracts/fixtures/history-bulks.valid.json"), "utf8"),
  ) as object),
  keptBytes: 6_802_322_226,
});
const LABELS: ReadonlyMap<string, string> = new Map([
  ["claude", "Claude Code"],
  ["codex", "Codex"],
  ["grok", "Grok"],
]);
const KEPT = historyKeptOf(FIXTURE_HISTORY_KEPT_STATUS);
const BROUGHT_IN_DAY = new Date("2026-11-26T05:31:00Z").toLocaleDateString("en-US", {
  month: "short",
  day: "numeric",
});

const noopLogger: FieldHost["logger"] = {
  child: () => noopLogger,
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  isLevelEnabled: () => false,
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

const text = (): string => container?.textContent ?? "";
const buttons = (label: string): HTMLButtonElement[] =>
  Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? []).filter(
    (b) => b.textContent?.trim() === label,
  );
const button = (label: string): HTMLButtonElement => {
  const hit = buttons(label)[0];
  if (hit === undefined) throw new Error(`no button "${label}" in ${text()}`);
  return hit;
};
const tick = async (): Promise<void> => {
  await act(async () => {
    if (vi.isFakeTimers()) {
      for (let i = 0; i < 4; i++) await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
    } else await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe("Settings → History, its model", () => {
  const model = historySettingsOf(BULKS, LABELS, NOW);

  it("This Mac: each agent's two kinds, measured, Clear… on each kept, Bring in on the one waiting", () => {
    if (model.thisMac.kind !== "agents") throw new Error("no agents");
    expect(
      model.thisMac.blocks.map((block) => [
        block.label,
        block.root,
        block.kinds.map((row) => [row.name, row.facts, row.act?.kind ?? null]),
      ]),
    ).toEqual([
      [
        "Claude Code",
        "~/.claude",
        [
          ["Ran in VibeField", "312 sessions · 1.3 GB", "clear"],
          // the day the bring-in was, in this Mac's own time
          [
            "From outside VibeField",
            `1,842 sessions · 4.4 GB · brought in ${BROUGHT_IN_DAY}`,
            "clear",
          ],
        ],
      ],
      [
        "Codex",
        "~/.codex",
        [
          ["Ran in VibeField", "Nothing yet", null],
          ["From outside VibeField", "318.8 MB on this Mac · last used yesterday", "bring-in"],
        ],
      ],
    ]);
  });

  it("asks each clear in its own words, the figure the kind's own", () => {
    if (model.thisMac.kind !== "agents") throw new Error("no agents");
    const [ran, out] = model.thisMac.blocks[0]?.kinds ?? [];
    expect(ran?.act?.kind === "clear" ? ran.act.ask : null).toEqual({
      bulk: "ran:claude-code",
      lines: [
        "Clear the Claude Code sessions you ran in VibeField?",
        "History's copy of 312 sessions (1.3 GB) is removed. A session comes back, whole, the next time it runs here.",
        "Claude Code's own files stay where they are. Your phone drops its copies the next time it reaches this Mac.",
      ],
    });
    expect(out?.act?.kind === "clear" ? out.act.ask.lines : null).toEqual([
      "Clear Claude Code's sessions from outside VibeField?",
      "History's copy of 1,842 sessions (4.4 GB) is removed, and VibeField stops bringing new ones in. You can bring them in again later.",
      "Claude Code's own files stay where they are.",
    ]);
  });

  it("Agent Profiles, Sparks, and Clear all of History…, whose figure leaves the sparks out", () => {
    expect(model.profiles).toEqual([
      {
        bulk: "profile:work",
        label: "Work",
        line: "Claude Code and Codex · 88 sessions · 440.4 MB",
        ask: {
          bulk: "profile:work",
          lines: [
            "Clear Work's sessions?",
            "History's copy of 88 sessions (440.4 MB) is removed. A session comes back the next time it runs.",
            "Work keeps its sign-ins and its settings. The sparks that worked under Work keep their conversations.",
          ],
        },
      },
    ]);
    expect(model.sparks).toEqual({
      title: "14 sparks' conversations",
      line: "212 conversations · 671.1 MB",
      open: true,
    });
    // 6,802,322,226 less the sparks' 671,088,640
    expect(model.clearAll?.lines[1]).toBe(
      "Its copy of your sessions (6.1 GB) is removed, and the agents you brought in are no longer brought in. A session you run in VibeField comes back when it runs again.",
    );
  });

  it("says the states the page did not draw (Q7, Q33, the lead after Q33)", () => {
    const bulks = (over: Record<string, Record<string, unknown>>) =>
      IndexBulksResult.parse({
        ...BULKS,
        bulks: BULKS.bulks.map((bulk) => ({ ...bulk, ...(over[bulk.id] ?? {}) })),
      });
    const odd = historySettingsOf(
      bulks({
        "ran:claude-code": { state: "unavailable" },
        "out:claude-code": {
          state: "reading",
          sessions: null,
          bytes: null,
          readBytes: 188_000_000,
        },
        "profile:work": { deleted: true, state: "unavailable" },
        sparks: { state: "unavailable" },
      }),
      LABELS,
      NOW,
    );
    if (odd.thisMac.kind !== "agents") throw new Error("no agents");
    expect(odd.thisMac.blocks[0]?.kinds.map((row) => [row.facts, row.act])).toEqual([
      ["Not available right now.", null],
      // brought in and still read: Bringing in… until the agent is in
      ["Importing · 188 MB read", { kind: "bring-in", agentKind: "claude-code", running: true }],
    ]);
    expect(odd.profiles[0]).toMatchObject({
      label: "Work · deleted",
      line: "Not available right now.",
      ask: null,
    });
    expect(odd.sparks).toEqual({ title: "Sparks", line: "Not available right now.", open: false });
    const measuring = historySettingsOf(
      bulks({ "ran:claude-code": { sessions: null, bytes: null } }),
      LABELS,
      NOW,
    );
    if (measuring.thisMac.kind !== "agents") throw new Error("no agents");
    expect(measuring.thisMac.blocks[0]?.kinds[0]?.facts).toBe("Measuring…");
    // no agent at all, no profile, nothing to clear; and a History that cannot say
    const bare = historySettingsOf(
      IndexBulksResult.parse({ bulks: [], keptBytes: 0, legacy: null }),
      LABELS,
      NOW,
    );
    expect(bare.thisMac).toEqual({ kind: "none" });
    expect(bare.profiles).toEqual([]);
    expect(bare.clearAll).toBeNull();
    expect(historySettingsOf(null, LABELS, NOW).thisMac).toEqual({ kind: "unavailable" });
  });

  it("says a clear refused in the page's words", () => {
    const refused = (details: Record<string, unknown>) =>
      Object.assign(new Error("x"), { kind: "UNAVAILABLE", retryable: true, details });
    expect(clearRefusalWords(refused({ service: "index", state: "splitting" }))).toBe(
      "History is still reading this. You can clear it when it's done.",
    );
    expect(
      clearRefusalWords(refused({ service: "index", state: "sessions-running", remaining: 3 })),
    ).toBe("3 sessions are still running here. Stop them, then clear.");
    expect(clearRefusalWords(refused({ service: "index", state: "clear-failed" }))).toBe(
      "Couldn't clear. Nothing was removed.",
    );
  });

  // HR-V4, mend of 2026-11-28 (S16 items 2, 3 as amended): a clear that committed and did not finish
  it("a clear answered clearing is never the failed sentence: it is not refused at all", () => {
    const answered = Object.assign(new Error("x"), {
      kind: "UNAVAILABLE",
      retryable: false,
      details: { service: "index", state: "clearing" },
    });
    expect(clearRefusalWords(answered)).toBeNull();
    expect(clearRefusalWords(answered)).not.toBe(HISTORY_SETTINGS_WORDS.failed);
  });

  const clearingIn = (id: string) =>
    IndexBulksResult.parse({
      ...BULKS,
      bulks: BULKS.bulks.map((bulk) => (bulk.id === id ? { ...bulk, state: "clearing" } : bulk)),
    });

  it("a This Mac kind that is clearing keeps its figures and offers no act until it settles", () => {
    const ran = historySettingsOf(clearingIn("ran:claude-code"), LABELS, NOW);
    if (ran.thisMac.kind !== "agents") throw new Error("no agents");
    expect(ran.thisMac.blocks[0]?.kinds[0]).toMatchObject({
      facts: "312 sessions · 1.3 GB",
      act: null,
    });
  });

  it("an outside kind that is clearing keeps its figures and offers no act until it settles", () => {
    const out = historySettingsOf(clearingIn("out:claude-code"), LABELS, NOW);
    if (out.thisMac.kind !== "agents") throw new Error("no agents");
    expect(out.thisMac.blocks[0]?.kinds[1]).toMatchObject({
      facts: `1,842 sessions · 4.4 GB · brought in ${BROUGHT_IN_DAY}`,
      act: null,
    });
  });

  it("a profile that is clearing keeps its figures and asks nothing until it settles", () => {
    expect(historySettingsOf(clearingIn("profile:work"), LABELS, NOW).profiles[0]).toMatchObject({
      line: "Claude Code and Codex · 88 sessions · 440.4 MB",
      ask: null,
    });
  });

  // HR-V4, mend of 2026-11-27 (S16 item 1 as amended, `retired`)
  it("offers Clear all of History… also while retired stores no bulk names hold History's sessions", () => {
    const quiet = {
      bulks: [{ ...BULKS.bulks[4], sessions: 0, bytes: 0 }],
      keptBytes: 9_000_000,
      legacy: null,
    };
    expect(historySettingsOf(IndexBulksResult.parse(quiet), LABELS, NOW).clearAll).toBeNull();
    const retired = historySettingsOf(
      IndexBulksResult.parse({ ...quiet, retired: { stores: 1, bytes: 9_000_000 } }),
      LABELS,
      NOW,
    );
    expect(retired.clearAll?.lines[0]).toBe("Clear everything History keeps on this Mac?");
    // no store retired, or an older fieldd that sends no key: nothing more is offered
    expect(
      historySettingsOf(IndexBulksResult.parse({ ...quiet, retired: null }), LABELS, NOW).clearAll,
    ).toBeNull();
  });

  // HR-V4, mend of 2026-11-27 (ds-1b's third review)
  const sparksAs = (over: Record<string, unknown>) =>
    historySettingsOf(
      IndexBulksResult.parse({
        ...BULKS,
        bulks: BULKS.bulks.map((bulk) => (bulk.id === "sparks" ? { ...bulk, ...over } : bulk)),
      }),
      LABELS,
      NOW,
    ).sparks;

  it("the Sparks row says one spark's conversations in the singular", () => {
    expect(sparksAs({ sparks: 1, sessions: 1, bytes: 2_000_000 })).toEqual({
      title: "1 spark's conversations",
      line: "1 conversation · 2 MB",
      open: true,
    });
  });

  it("the Sparks row, with no spark conversation kept, says the page's own sentence and keeps Sparks settings", () => {
    expect(sparksAs({ sparks: 4, sessions: 0, bytes: 0 })).toEqual({
      title: "No spark conversations are kept on this Mac.",
      line: null,
      open: true,
    });
  });

  it("the Sparks row, with no spark left and deleted sparks' conversations kept, drops its count (the lean)", () => {
    expect(sparksAs({ sparks: 0, sessions: 52, bytes: 120_000_000 })).toEqual({
      title: "Deleted sparks' conversations",
      line: "52 conversations · 120 MB",
      open: true,
    });
  });

  // HR-V4, 2026-11-28: fieldd leaves `sparks` out when it cannot count the sparks (the contract's field is optional);
  // a count it could not take is not "no spark is left" (the tolerant reader)
  const uncountedAs = (over: Record<string, unknown>) =>
    historySettingsOf(
      IndexBulksResult.parse({
        ...BULKS,
        bulks: BULKS.bulks.map((bulk) =>
          bulk.id === "sparks"
            ? {
                ...Object.fromEntries(Object.entries(bulk).filter(([key]) => key !== "sparks")),
                ...over,
              }
            : bulk,
        ),
      }),
      LABELS,
      NOW,
    ).sparks;

  it.each([
    ["measured", { sessions: 52, bytes: 120_000_000 }, "52 conversations · 120 MB"],
    ["still measuring", { sessions: null, bytes: null }, "Measuring…"],
  ])(
    "the Sparks row whose sparks fieldd could not count, %s, keeps its name over its figures: never deleted sparks', never a count",
    (_state, over, line) => {
      const row = uncountedAs(over);
      expect(row).toEqual({ title: HISTORY_SETTINGS_WORDS.sparks, line, open: true });
      expect(row?.title).not.toBe(HISTORY_SETTINGS_WORDS.sparksDeleted);
    },
  );
});

/** fieldd as the page asks it. */
function fieldd(opts: {
  bulks?: () => unknown;
  clear?: () => unknown;
  enroll?: () => unknown;
}): FielddClient & { request: ReturnType<typeof vi.fn> } {
  const catalog = JSON.parse(
    readFileSync(join(HERE, "../../contracts/fixtures/agent-catalog.valid.json"), "utf8"),
  ) as unknown;
  return {
    status: "ready",
    onStatusChange: () => () => undefined,
    subscribe: vi.fn(async () => {
      throw new Error("no subscriptions here");
    }),
    request: vi.fn(async (method: string) => {
      if (method === "index.bulks") return (opts.bulks ?? (() => BULKS))();
      if (method === "agent.catalog") return catalog;
      if (method === "index.status") return FIXTURE_HISTORY_KEPT_STATUS;
      if (method === "index.discoveries") return { discoveries: [] };
      if (method === "index.enroll") return (opts.enroll ?? (() => ({ changed: true })))();
      if (method === "index.bulks.clear" || method === "index.clear")
        return (opts.clear ?? (() => ({ cleared: { sessions: 1, bytes: 1 } })))();
      if (method === "setup.answer" || method === "setup.moment") return { ok: true };
      throw new Error(`unexpected request: ${method}`);
    }),
  } as unknown as FielddClient & { request: ReturnType<typeof vi.fn> };
}

async function mountPage(client: FielddClient, onOpenSparks = vi.fn()): Promise<void> {
  setHost({
    logger: noopLogger,
    getConnection: async () => ({ port: 1, token: "test" }),
    onPrepareClose: () => () => undefined,
    completeClose: () => undefined,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      createElement(FielddProvider, { client }, createElement(HistorySettings, { onOpenSparks })),
    ),
  );
  for (let i = 0; i < 6; i++) await tick();
}

describe("Settings → History, the page", () => {
  it("shows available vault drive space separately from History, retaining each clear", async () => {
    await mountPage(
      fieldd({
        bulks: () => ({
          ...BULKS,
          vaultSpace: { free: 128_000_000, total: 500_000_000_000, low: true },
        }),
      }),
    );
    const row = container?.querySelector("[data-vault-space]");
    expect(row?.textContent).toContain("128 MB free of 500.0 GB");
    expect(row?.querySelector('[role="status"]')?.textContent).toBe(
      HISTORY_SETTINGS_WORDS.vaultLow,
    );
    expect(
      container?.querySelector(".vf-history-settings-space .vf-history-space-figures")?.textContent,
    ).toBe("Kept on disk5.4 GB");
    expect(buttons("Clear…").length).toBeGreaterThan(1);
    expect(container?.querySelector('[data-bulk="sparks"]')?.textContent).not.toContain("Clear…");
  });

  it("displays an unavailable drive reading separately from a full or unconfigured drive", () => {
    const page = (vaultSpace: IndexBulksResult["vaultSpace"]) =>
      historySettingsOf({ ...BULKS, vaultSpace }, LABELS, NOW).vault;
    expect(page(undefined)).toBeNull();
    expect(page(null)).toEqual({ summary: "Free space unavailable", low: false });
    expect(page({ free: 0, total: 20_000_000_000, low: true })).toEqual({
      summary: "0 bytes free of 20.0 GB",
      low: true,
    });
    expect(page({ free: 8_000_000_000, total: 20_000_000_000, low: false })).toEqual({
      summary: "8.0 GB free of 20.0 GB",
      low: false,
    });
  });
  it("draws its four sections in order, each agent's head and its two kinds, and no switch", async () => {
    await mountPage(fieldd({}));
    expect(
      Array.from(container?.querySelectorAll("section h3") ?? [], (h) => h.textContent),
    ).toEqual(["This Mac", "Agent Profiles", "Sparks", "On this Mac"]);
    expect(text()).toContain(HISTORY_SETTINGS_WORDS.thisMacLine);
    const claude = container?.querySelector('[data-agent="claude"]');
    expect(claude?.querySelector(".vf-history-settings-agent-root")?.textContent).toBe("~/.claude");
    expect(
      Array.from(
        claude?.querySelectorAll(".vf-history-settings-kind-name") ?? [],
        (n) => n.textContent,
      ),
    ).toEqual(["Ran in VibeField", "From outside VibeField"]);
    expect(
      container
        ?.querySelector('[data-agent="codex"] [data-kind="ran-here"]')
        ?.hasAttribute("data-quiet"),
    ).toBe(true);
    // the sign's own space under On this Mac
    expect(
      container?.querySelector(".vf-history-settings-space .vf-history-space-figures")?.textContent,
    ).toBe("Kept on disk5.4 GB");
    // bringing in is one act, standing until that kind is cleared: no switch anywhere
    expect(container?.querySelector('[role="switch"]')).toBeNull();
  });

  it("each Clear… asks in place, under its row, and sends its own bulk", async () => {
    const client = fieldd({});
    await mountPage(client);
    await act(async () => buttons("Clear…")[0]?.click());
    const ask = container?.querySelector(".vf-settings-ask");
    expect(ask?.hasAttribute("data-inset")).toBe(true);
    expect(ask?.querySelector(".vf-settings-ask-question")?.textContent).toBe(
      "Clear the Claude Code sessions you ran in VibeField?",
    );
    // one question at a time: every other act rests
    expect(buttons("Clear…").every((b) => b.disabled)).toBe(true);
    await act(async () => button("Clear").click());
    expect(client.request).toHaveBeenCalledWith("index.bulks.clear", { bulk: "ran:claude-code" });
  });

  it("Clear all of History… asks at the section's edge and clears all but the sparks", async () => {
    const client = fieldd({});
    await mountPage(client);
    await act(async () => button("Clear all of History…").click());
    expect(container?.querySelector(".vf-settings-ask")?.textContent).toContain(
      "Sparks' conversations stay: clear those in Settings → Sparks.",
    );
    await act(async () => button("Clear History").click());
    expect(client.request).toHaveBeenCalledWith("index.clear", {});
    expect(client.request).not.toHaveBeenCalledWith("index.bulks.clear", { bulk: "sparks" });
  });

  it.each(["one", "all"])(
    "keeps the reviewed %s clear token across a background refresh",
    async (scope) => {
      vi.useFakeTimers();
      try {
        const first = "a".repeat(64);
        let token = first;
        const read = vi.fn(() => ({
          ...BULKS,
          vaultSpace: null,
          clearAllToken: scope === "all" ? token : undefined,
          bulks: BULKS.bulks.map((row) =>
            row.id === "ran:claude-code" && scope === "one" ? { ...row, clearToken: token } : row,
          ),
        }));
        const client = fieldd({
          bulks: read,
          clear: () => {
            throw { kind: "PRECONDITION_FAILED", details: { reason: "stale-confirmation" } };
          },
        });
        await mountPage(client);
        await act(async () =>
          scope === "one" ? buttons("Clear…")[0]?.click() : button("Clear all of History…").click(),
        );
        token = "b".repeat(64);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5_000);
        });
        expect(read.mock.calls.length).toBeGreaterThan(1);
        await act(async () => button(scope === "one" ? "Clear" : "Clear History").click());
        if (scope === "one")
          expect(client.request).toHaveBeenCalledWith("index.bulks.clear", {
            bulk: "ran:claude-code",
            clearToken: first,
          });
        else expect(client.request).toHaveBeenCalledWith("index.clear", { clearToken: first });
        expect(text()).toContain("History changed. Review it again before clearing.");
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("a clear refused says why under its section, never fieldd's words", async () => {
    await mountPage(
      fieldd({
        clear: () => {
          throw Object.assign(new Error("index is splitting"), {
            kind: "UNAVAILABLE",
            details: { service: "index", state: "splitting" },
          });
        },
      }),
    );
    await act(async () => buttons("Clear…")[0]?.click());
    await act(async () => button("Clear").click());
    await tick();
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "History is still reading this. You can clear it when it's done.",
    );
    expect(text()).not.toContain("index is splitting");
  });

  it("a clear answered clearing keeps its pill's Clearing… across a read that still clears, and closes on the read that does not", async () => {
    // HR-V4, mend of 2026-11-28 (S16 items 2, 3 as amended): committed and finishing, never "Couldn't clear."
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let stage: "kept" | "clearing" | "done" = "kept";
      const client = fieldd({
        bulks: () =>
          stage === "kept"
            ? BULKS
            : {
                ...BULKS,
                bulks: BULKS.bulks.map((bulk) =>
                  bulk.id !== "ran:claude-code"
                    ? bulk
                    : stage === "clearing"
                      ? { ...bulk, state: "clearing" }
                      : { ...bulk, sessions: 0, bytes: 0 },
                ),
              },
        clear: () => {
          stage = "clearing";
          throw Object.assign(new Error("the publish failed after the tombs"), {
            kind: "UNAVAILABLE",
            retryable: false,
            details: { service: "index", state: "clearing" },
          });
        },
      });
      await mountPage(client);
      await act(async () => buttons("Clear…")[0]?.click());
      await act(async () => button("Clear").click());
      for (let i = 0; i < 4; i++) await tick();
      // the read asked after the answer says it still clears: the pill stays, nothing is said failed
      expect(button("Clearing…").hasAttribute("data-running")).toBe(true);
      expect(container?.querySelector('[role="alert"]')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      for (let i = 0; i < 4; i++) await tick();
      expect(button("Clearing…").hasAttribute("data-running")).toBe(true);
      stage = "done";
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      for (let i = 0; i < 4; i++) await tick();
      expect(container?.querySelector(".vf-settings-ask")).toBeNull();
      expect(buttons("Clearing…")).toHaveLength(0);
      expect(container?.querySelector('[role="alert"]')).toBeNull();
      expect(text()).not.toContain(HISTORY_SETTINGS_WORDS.failed);
      expect(
        container?.querySelector('[data-agent="claude"] [data-kind="ran-here"]')?.textContent,
      ).toContain("Nothing yet");
    } finally {
      vi.useRealTimers();
    }
  });

  it("Bring in brings that agent alone in, says Bringing in… while it runs, and a refusal in the act's words", async () => {
    let land: (() => void) | null = null;
    const client = fieldd({
      enroll: () =>
        new Promise((resolve) => {
          land = () => resolve({ changed: true });
        }),
    });
    await mountPage(client);
    await act(async () => button("Bring in").click());
    await tick();
    expect(client.request).toHaveBeenCalledWith("index.enroll", { kinds: ["codex"] });
    expect(button("Bringing in…").hasAttribute("data-running")).toBe(true);
    await act(async () => land?.());
    await act(async () => root?.unmount());
    container?.remove();
    await mountPage(
      fieldd({
        enroll: () => {
          throw new Error("the index refused the set");
        },
      }),
    );
    await act(async () => button("Bring in").click());
    for (let i = 0; i < 3; i++) await tick();
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't bring in your history.",
    );
  });

  it("Sparks settings opens the sparks' page; a History that cannot answer says so", async () => {
    const onOpenSparks = vi.fn();
    await mountPage(fieldd({}), onOpenSparks);
    await act(async () => button("Sparks settings").click());
    expect(onOpenSparks).toHaveBeenCalledTimes(1);
    await act(async () => root?.unmount());
    container?.remove();
    await mountPage(
      fieldd({
        bulks: () => {
          throw Object.assign(new Error("no such method"), { kind: "METHOD_NOT_FOUND" });
        },
      }),
    );
    expect(text()).toContain("History isn't available right now.");
    expect(button("Clear all of History…").disabled).toBe(true);
  });

  it("stands the agent a surface asked about in view", async () => {
    const seen: Element[] = [];
    const proto = Element.prototype as unknown as Record<string, unknown>;
    const before = proto.scrollIntoView;
    proto.scrollIntoView = function (this: Element) {
      seen.push(this);
    };
    try {
      openHistorySettings("codex");
      await mountPage(fieldd({}));
      expect(seen.map((element) => element.getAttribute("data-agent"))).toEqual(["codex"]);
    } finally {
      proto.scrollIntoView = before;
    }
  });

  it("the shipping view stands on a catalog's fixture reading, the sign's space drawn", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(HistorySettingsView, {
          model: historySettingsOf(BULKS, LABELS, NOW),
          kept: KEPT,
          asking: null,
          busy: null,
          refusal: null,
          onLookAgain: () => undefined,
          onBringIn: () => undefined,
          onAsk: () => undefined,
          onConfirm: () => undefined,
          onCancel: () => undefined,
        }),
      ),
    );
    expect(
      Array.from(container?.querySelectorAll(".vf-history-space-bar > i") ?? [], (part) =>
        part.getAttribute("data-part"),
      ),
    ).toEqual(["record", "archive", "search", "media"]);
    // no page to open: no Sparks settings
    expect(buttons("Sparks settings")).toHaveLength(0);
  });
});

describe("Settings → History, On this Mac's space (HD-1)", () => {
  it("reads rosetta's measure, and says a down or unmeasured index", () => {
    expect(KEPT).toMatchObject({ kind: "read", keptBytes: 5_396_000_000 });
    const base = FIXTURE_HISTORY_KEPT_STATUS;
    expect(historyKeptOf({ ...base, rosettad: { ...base.rosettad, phase: "restarting" } })).toEqual(
      { kind: "unavailable" },
    );
    const { storage: _storage, memory: _memory, ...unmeasured } = base;
    expect(historyKeptOf(unmeasured)).toEqual({ kind: "read", space: null, keptBytes: null });
  });
});

describe("the words are DESIGN.md's (S21)", () => {
  it("says every sentence of Settings → History as DESIGN.md writes it", () => {
    const design = readFileSync(join(HERE, "../../../DESIGN.md"), "utf8");
    for (const sentence of [
      HISTORY_SETTINGS_WORDS.description,
      HISTORY_SETTINGS_WORDS.thisMacLine,
      HISTORY_SETTINGS_WORDS.profilesLine,
      HISTORY_SETTINGS_WORDS.sparksLine,
      HISTORY_SETTINGS_WORDS.onThisMacLine,
      HISTORY_SETTINGS_WORDS.clearAll,
      HISTORY_SETTINGS_WORDS.sparksSettings,
      HISTORY_SETTINGS_WORDS.nothingYet,
      HISTORY_SETTINGS_WORDS.notAvailable,
      HISTORY_SETTINGS_WORDS.unavailable,
      HISTORY_SETTINGS_WORDS.none,
      HISTORY_SETTINGS_WORDS.failed,
      HISTORY_SETTINGS_WORDS.reading,
      "‹N› sessions are still running here. Stop them, then clear.",
      "Clear the Claude Code sessions you ran in VibeField?",
      "History's copy of 312 sessions (1.2 GB) is removed. A session comes back, whole, the next time it runs here.",
      "Claude Code's own files stay where they are. Your phone drops its copies the next time it reaches this Mac.",
      "Clear Claude Code's sessions from outside VibeField?",
      "History's copy of 1,842 sessions (4.1 GB) is removed, and VibeField stops bringing new ones in. You can bring them in again later.",
      "Clear Work's sessions?",
      "History's copy of 88 sessions (420 MB) is removed. A session comes back the next time it runs.",
      "Work keeps its sign-ins and its settings. The sparks that worked under Work keep their conversations.",
      "Clear everything History keeps on this Mac?",
      "Its copy of your sessions (6.3 GB) is removed, and the agents you brought in are no longer brought in. A session you run in VibeField comes back when it runs again.",
      "Sparks' conversations stay: clear those in Settings → Sparks. Your agents' own files stay where they are.",
      "Importing · 188 MB read",
      "Work · deleted",
      "From outside VibeField, not brought in",
      "‹N› sessions · ran in VibeField",
      HISTORY_SETTINGS_WORDS.sparksNone,
      HISTORY_SETTINGS_WORDS.sparksDeleted,
      "1 spark's conversations",
    ])
      expect(design, sentence).toContain(sentence);
  });
});
